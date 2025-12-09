const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { UserModel } = require('../models/user.model');
const { CommissionIncome } = require('../models/commission.model');
const { IncomeModel } = require('../models/income.model');

// Get start and end of a specific date
const getStartOfDay = (date) => {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    return d;
};

const getEndOfDay = (date) => {
    const d = new Date(date);
    d.setHours(23, 59, 59, 999);
    return d;
};

// Get date string in YYYY-MM-DD format
const getDateString = (date) => {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    return d.toISOString().split('T')[0];
};

// Set date to 5:30 AM IST (00:00 UTC)
const setTo530AMIST = (date) => {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    d.setUTCHours(0, 0, 0, 0); // 5:30 AM IST = 00:00 UTC
    return d;
};

async function fixLevelIncomeDatesForUser(userIdString) {
    try {
        await mongoose.connect(process.env.DATABASE_URL);
        console.log('✅ Connected to database\n');

        const user = await UserModel.findOne({ id: userIdString });
        if (!user) {
            console.log(`❌ User with ID ${userIdString} not found`);
            await mongoose.disconnect();
            return;
        }

        console.log('='.repeat(80));
        console.log(`📊 FIXING LEVEL INCOME DATES FOR USER`);
        console.log('='.repeat(80));
        console.log(`\n👤 User Details:`);
        console.log(`   ID: ${user.id}`);
        console.log(`   Username: ${user.username || 'N/A'}`);
        console.log(`   Investment: ₹${user.investment || 0}`);

        // Get all trading profit records for this user, sorted by date
        const tradingProfits = await CommissionIncome.find({
            user: user._id,
            type: "Trading Profit Income",
            status: "Completed"
        }).sort({ createdAt: 1 });

        if (tradingProfits.length === 0) {
            console.log(`\n⚠️  No trading profit records found for this user`);
            await mongoose.disconnect();
            return;
        }

        console.log(`\n📊 Found ${tradingProfits.length} trading profit records`);

        // Get all level income records generated from this user
        const levelIncomes = await CommissionIncome.find({
            fromUser: user._id,
            type: "Level Income",
            status: "Completed"
        }).sort({ createdAt: 1 });

        console.log(`📊 Found ${levelIncomes.length} level income records from this user`);

        if (levelIncomes.length === 0) {
            console.log(`\n⚠️  No level income records found`);
            await mongoose.disconnect();
            return;
        }

        // Group trading profits by date
        const tradingProfitByDate = [];
        const dateMap = new Map();
        
        for (const tp of tradingProfits) {
            const dateStr = getDateString(tp.createdAt);
            if (!dateMap.has(dateStr)) {
                dateMap.set(dateStr, []);
            }
            dateMap.get(dateStr).push(tp);
        }

        // Convert to array and sort
        for (const [dateStr, tps] of dateMap.entries()) {
            const total = tps.reduce((sum, tp) => sum + (Number(tp.income) || 0), 0);
            tradingProfitByDate.push({
                dateStr,
                date: new Date(tps[0].createdAt),
                total,
                records: tps
            });
        }
        tradingProfitByDate.sort((a, b) => a.date - b.date);

        console.log(`\n📅 Trading Profit by Date:`);
        tradingProfitByDate.forEach((tp, index) => {
            console.log(`   ${index + 1}. ${tp.dateStr}: ₹${tp.total.toFixed(2)} (${tp.records.length} records)`);
        });

        // Group level incomes by recipient user and level
        const levelIncomeByRecipient = new Map();
        for (const li of levelIncomes) {
            const key = `${li.user}_${li.level}`;
            if (!levelIncomeByRecipient.has(key)) {
                levelIncomeByRecipient.set(key, []);
            }
            levelIncomeByRecipient.get(key).push(li);
        }

        console.log(`\n🔄 Fixing level income dates...\n`);

        let fixedCount = 0;
        let errorCount = 0;
        let skippedCount = 0;

        // For each trading profit date, update corresponding level income records
        for (let i = 0; i < tradingProfitByDate.length; i++) {
            const tpData = tradingProfitByDate[i];
            const targetDate = setTo530AMIST(tpData.date);
            
            console.log(`\n📅 Processing Date: ${tpData.dateStr} (Trading Profit: ₹${tpData.total.toFixed(2)})`);
            
            // For each recipient and level combination
            for (const [key, lis] of levelIncomeByRecipient.entries()) {
                const [recipientUserId, level] = key.split('_');
                
                // Sort level income records by current createdAt
                const sortedLis = lis.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
                
                // Match by index: i-th trading profit date should match i-th level income record
                if (i < sortedLis.length) {
                    const li = sortedLis[i];
                    
                    // Check if date needs to be fixed
                    const liDateStr = getDateString(li.createdAt);
                    const expectedDateStr = tpData.dateStr;
                    
                    if (liDateStr !== expectedDateStr) {
                        try {
                            // Update the createdAt date
                            const oldDate = new Date(li.createdAt);
                            li.createdAt = targetDate;
                            await li.save();
                            
                            const recipient = await UserModel.findById(recipientUserId);
                            console.log(`   ✅ Fixed: Level ${level} for ${recipient?.username || recipientUserId}`);
                            console.log(`      Old Date: ${oldDate.toLocaleString()}`);
                            console.log(`      New Date: ${targetDate.toLocaleString()}`);
                            fixedCount++;
                        } catch (error) {
                            console.error(`   ❌ Error fixing Level ${level} for ${recipientUserId}: ${error.message}`);
                            errorCount++;
                        }
                    } else {
                        skippedCount++;
                    }
                }
            }
        }

        console.log(`\n${'='.repeat(80)}`);
        console.log(`📊 SUMMARY`);
        console.log('='.repeat(80));
        console.log(`   Total Trading Profit Records: ${tradingProfits.length}`);
        console.log(`   Total Trading Profit Dates: ${tradingProfitByDate.length}`);
        console.log(`   Total Level Income Records: ${levelIncomes.length}`);
        console.log(`   Fixed: ${fixedCount} records`);
        console.log(`   Already Correct: ${skippedCount} records`);
        console.log(`   Errors: ${errorCount} records`);
        console.log('='.repeat(80));

        await mongoose.disconnect();
        console.log('\n✅ Done!');
    } catch (error) {
        console.error('❌ Error:', error.message);
        console.error(error.stack);
        await mongoose.disconnect();
    }
}

// Run the script
const userId = process.argv[2] || '55835757';
fixLevelIncomeDatesForUser(userId);
