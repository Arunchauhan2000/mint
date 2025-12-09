const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { CommissionIncome } = require('../models/commission.model');
const { UserModel } = require('../models/user.model');
const { distributeGenerationROI } = require('../controllers/roi.controller');

async function generateTodayLevelIncome() {
    try {
        await mongoose.connect(process.env.DATABASE_URL);
        console.log('✅ Connected to database\n');

        // Get today's date range in IST
        const now = new Date();
        const istOffset = 5.5 * 60 * 60 * 1000; // IST is UTC+5:30
        const istNow = new Date(now.getTime() + istOffset);
        
        // Get date components in IST
        const year = istNow.getUTCFullYear();
        const month = istNow.getUTCMonth();
        const day = istNow.getUTCDate();
        
        // Create date range for today (5:30 AM IST = 00:00 UTC to 5:29 AM IST next day = 23:59 UTC)
        const startOfToday = new Date(Date.UTC(year, month, day, 0, 0, 0, 0));
        const endOfToday = new Date(Date.UTC(year, month, day, 23, 59, 59, 999));
        
        // Create target date at 5:30 AM IST (00:00 UTC)
        const targetDate = new Date(Date.UTC(year, month, day, 0, 0, 0, 0));

        console.log('🔍 Finding users with Trading Profit but NO Level Income for today...');
        console.log(`   Date range: ${startOfToday.toISOString()} to ${endOfToday.toISOString()}`);
        console.log(`   Target date (5:30 AM IST): ${targetDate.toISOString()}\n`);

        // Step 1: Get all trading profit records for today
        const todayTradingProfits = await CommissionIncome.find({
            type: "Trading Profit Income",
            status: "Completed",
            createdAt: { $gte: startOfToday, $lte: endOfToday }
        }).populate('user', 'username id');

        console.log(`📊 Found ${todayTradingProfits.length} Trading Profit records for today\n`);

        if (todayTradingProfits.length === 0) {
            console.log('⚠️  No Trading Profit records found for today. Cannot generate Level Income.');
            await mongoose.disconnect();
            return;
        }

        // Step 2: Group trading profits by user
        const tradingProfitByUser = new Map();
        for (const tp of todayTradingProfits) {
            const userId = tp.user._id.toString();
            if (!tradingProfitByUser.has(userId)) {
                tradingProfitByUser.set(userId, {
                    user: tp.user,
                    totalProfit: 0,
                    records: []
                });
            }
            const userData = tradingProfitByUser.get(userId);
            userData.totalProfit += tp.income;
            userData.records.push(tp);
        }

        // Step 3: Check which users already have level income
        const todayLevelIncomes = await CommissionIncome.find({
            type: "Level Income",
            status: "Completed",
            createdAt: { $gte: startOfToday, $lte: endOfToday }
        });

        const usersWithLevelIncome = new Set();
        for (const li of todayLevelIncomes) {
            if (li.fromUser) {
                usersWithLevelIncome.add(li.fromUser.toString());
            }
        }

        // Step 4: Find users who need level income
        const usersToProcess = [];
        for (const [userId, userData] of tradingProfitByUser.entries()) {
            if (!usersWithLevelIncome.has(userId)) {
                usersToProcess.push({
                    userId: userData.user._id,
                    username: userData.user.username || userData.user.id,
                    tradingProfit: userData.totalProfit
                });
            }
        }

        console.log(`📊 Users to process: ${usersToProcess.length}`);
        console.log(`   Users with Trading Profit: ${tradingProfitByUser.size}`);
        console.log(`   Users already with Level Income: ${usersWithLevelIncome.size}`);
        console.log(`   Users needing Level Income: ${usersToProcess.length}\n`);

        if (usersToProcess.length === 0) {
            console.log('✅ All users with Trading Profit already have Level Income generated!');
            await mongoose.disconnect();
            return;
        }

        // Step 5: Generate level income for each user (sequential for stability, but optimized)
        console.log('🔄 Generating Level Income...\n');
        console.log('='.repeat(80));

        let successCount = 0;
        let errorCount = 0;
        const errors = [];

        // Process sequentially to avoid database locks and ensure stability
        for (let i = 0; i < usersToProcess.length; i++) {
            const userData = usersToProcess[i];
            try {
                if (i % 5 === 0) {
                    console.log(`\n📦 Progress: ${i}/${usersToProcess.length} users processed...`);
                }
                
                // Call distributeGenerationROI with targetDate to set createdAt to 5:30 AM IST
                await distributeGenerationROI(userData.userId, userData.tradingProfit, targetDate);
                
                successCount++;
                
                // Show progress every 5 users
                if ((i + 1) % 5 === 0 || i === usersToProcess.length - 1) {
                    console.log(`   ✅ Processed ${i + 1}/${usersToProcess.length} users`);
                }
            } catch (error) {
                console.log(`   ❌ ${userData.username}: ${error.message}`);
                errors.push({ user: userData.username, error: error.message });
                errorCount++;
                // Continue processing even if one fails
            }
        }

        console.log('\n' + '='.repeat(80));
        console.log(`\n📈 Summary:`);
        console.log(`   Total users processed: ${usersToProcess.length}`);
        console.log(`   ✅ Success: ${successCount}`);
        console.log(`   ❌ Errors: ${errorCount}`);

        if (errors.length > 0) {
            console.log(`\n❌ Errors Details:`);
            errors.forEach(err => {
                console.log(`   - ${err.user}: ${err.error}`);
            });
        }

        // Step 6: Verify level income was created
        const finalLevelIncomeCount = await CommissionIncome.countDocuments({
            type: "Level Income",
            status: "Completed",
            createdAt: { $gte: startOfToday, $lte: endOfToday }
        });

        console.log(`\n📊 Final Level Income records for today: ${finalLevelIncomeCount}`);
        console.log('='.repeat(80));

        await mongoose.disconnect();
        console.log('\n✅ Script completed!');
    } catch (error) {
        console.error('❌ Error:', error);
        await mongoose.disconnect();
        process.exit(1);
    }
}

// Run the script
generateTodayLevelIncome();

