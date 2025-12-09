const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { UserModel } = require('../models/user.model');
const { CommissionIncome } = require('../models/commission.model');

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

async function fixUplinesLevelIncomeDates(userIdString) {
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
        console.log(`📊 FIXING UPLINES LEVEL INCOME DATES`);
        console.log('='.repeat(80));
        console.log(`\n👤 User Details:`);
        console.log(`   ID: ${user.id}`);
        console.log(`   Username: ${user.username || 'N/A'}`);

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

        // Get all level income records generated FROM this user (to uplines)
        const levelIncomesFromUser = await CommissionIncome.find({
            fromUser: user._id,
            type: "Level Income",
            status: "Completed"
        }).sort({ createdAt: 1 });

        console.log(`📊 Found ${levelIncomesFromUser.length} level income records from this user to uplines`);

        if (levelIncomesFromUser.length === 0) {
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
            console.log(`   ${index + 1}. ${tp.dateStr}: ₹${tp.total.toFixed(2)}`);
        });

        // Group level incomes by recipient user and level
        const levelIncomeByRecipient = new Map();
        for (const li of levelIncomesFromUser) {
            const key = `${li.user}_${li.level}`;
            if (!levelIncomeByRecipient.has(key)) {
                levelIncomeByRecipient.set(key, []);
            }
            levelIncomeByRecipient.get(key).push(li);
        }

        console.log(`\n📊 Level Income by Recipient:`);
        for (const [key, lis] of levelIncomeByRecipient.entries()) {
            const [recipientUserId, level] = key.split('_');
            const recipient = await UserModel.findById(recipientUserId);
            console.log(`   ${recipient?.username || recipientUserId} - Level ${level}: ${lis.length} records`);
        }

        console.log(`\n🔄 Fixing level income dates for uplines...\n`);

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

        // Also check if there are any level income records that the uplines received from this user
        // that need to be fixed based on the trading profit dates
        console.log(`\n\n🔍 Checking all uplines who received level income from this user...`);
        
        // Get unique recipient user IDs
        const recipientUserIds = [...new Set(levelIncomesFromUser.map(li => li.user.toString()))];
        
        for (const recipientUserId of recipientUserIds) {
            const recipient = await UserModel.findById(recipientUserId);
            console.log(`\n👤 Checking ${recipient?.username || recipientUserId}...`);
            
            // Get all level income records this recipient received from the user
            const recipientLevelIncomes = await CommissionIncome.find({
                user: recipientUserId,
                fromUser: user._id,
                type: "Level Income",
                status: "Completed"
            }).sort({ createdAt: 1 });
            
            console.log(`   Found ${recipientLevelIncomes.length} level income records`);
            
            // Match each level income record with corresponding trading profit date
            for (let i = 0; i < Math.min(recipientLevelIncomes.length, tradingProfitByDate.length); i++) {
                const li = recipientLevelIncomes[i];
                const tpData = tradingProfitByDate[i];
                const targetDate = setTo530AMIST(tpData.date);
                
                const liDateStr = getDateString(li.createdAt);
                const expectedDateStr = tpData.dateStr;
                
                if (liDateStr !== expectedDateStr) {
                    try {
                        const oldDate = new Date(li.createdAt);
                        li.createdAt = targetDate;
                        await li.save();
                        
                        console.log(`   ✅ Fixed Level ${li.level}: ${oldDate.toLocaleString()} → ${targetDate.toLocaleString()}`);
                        fixedCount++;
                    } catch (error) {
                        console.error(`   ❌ Error: ${error.message}`);
                        errorCount++;
                    }
                }
            }
        }

        console.log(`\n${'='.repeat(80)}`);
        console.log(`📊 SUMMARY`);
        console.log('='.repeat(80));
        console.log(`   Total Trading Profit Records: ${tradingProfits.length}`);
        console.log(`   Total Trading Profit Dates: ${tradingProfitByDate.length}`);
        console.log(`   Total Level Income Records: ${levelIncomesFromUser.length}`);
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
fixUplinesLevelIncomeDates(userId);



