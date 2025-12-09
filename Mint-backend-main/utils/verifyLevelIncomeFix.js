const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const { UserModel } = require('../models/user.model');
const { CommissionIncome } = require('../models/commission.model');

// Get start and end of a specific date in IST
const getStartOfDayIST = (date) => {
    const d = new Date(date);
    d.setUTCHours(0, 0, 0, 0);
    const istOffset = 5.5 * 60 * 60 * 1000;
    return new Date(d.getTime() - istOffset);
};

const getEndOfDayIST = (date) => {
    const d = new Date(date);
    d.setUTCHours(23, 59, 59, 999);
    const istOffset = 5.5 * 60 * 60 * 1000;
    return new Date(d.getTime() - istOffset);
};

// Get daily trading profit for a user on a specific date
const getDailyTradingProfit = async (userId, targetDate) => {
    const startOfDay = getStartOfDayIST(targetDate);
    const endOfDay = getEndOfDayIST(targetDate);
    
    const dailyProfits = await CommissionIncome.find({
        user: userId,
        type: "Trading Profit Income",
        status: "Completed",
        createdAt: { $gte: startOfDay, $lte: endOfDay }
    });
    
    return dailyProfits.reduce((sum, record) => sum + (Number(record.income) || 0), 0);
};

// Level percentages
function getLevelPercent(level) {
  if (level === 1) return 20;
  if (level === 2) return 15;
  if (level === 3) return 10;
  if (level === 4) return 8;
  if (level === 5) return 7;
  if (level === 6) return 6;
  if (level === 7) return 5;
  if (level === 8) return 4;
  if (level === 9) return 3;
  if (level === 10) return 2;
  if (level === 11) return 1;
  if (level === 12) return 1;
  if (level === 13) return 2;
  if (level === 14) return 3;
  if (level === 15) return 3;
  if (level === 16) return 3;
  if (level === 17) return 3;
  if (level === 18) return 4;
  return 0;
}

async function verifyLevelIncomeFix() {
    try {
        console.log('🔍 Starting Level Income Verification...\n');
        
        // Connect to database
        const mongoUri = process.env.DATABASE_URL || process.env.MONGODB_URI || process.env.MONGO_URI;
        if (!mongoUri) {
            throw new Error('MongoDB URI not found in environment variables');
        }
        await mongoose.connect(mongoUri);
        console.log('✅ Connected to database\n');
        
        // Get all Level Income records
        console.log('📊 Fetching all Level Income records...');
        const allLevelIncomeRecords = await CommissionIncome.find({
            type: "Level Income",
            status: "Completed"
        }).populate('user', 'username id').populate('fromUser', 'username id').sort({ createdAt: -1 });
        
        console.log(`✅ Found ${allLevelIncomeRecords.length} Level Income records\n`);
        
        let correct = 0;
        let incorrect = 0;
        const incorrectRecords = [];
        
        console.log('='.repeat(80));
        console.log('🔍 Verifying Level Income Records...');
        console.log('='.repeat(80));
        
        // Group by user, fromUser, level, and date
        const recordsByKey = new Map();
        
        for (const record of allLevelIncomeRecords) {
            if (!record.user || !record.fromUser) continue;
            
            const recordDate = new Date(record.createdAt);
            const istOffset = 5.5 * 60 * 60 * 1000;
            const istDate = new Date(recordDate.getTime() + istOffset);
            const dateKey = istDate.toISOString().split('T')[0];
            
            const key = `${record.user._id}_${record.fromUser._id}_${record.level}_${dateKey}`;
            
            if (!recordsByKey.has(key)) {
                recordsByKey.set(key, []);
            }
            recordsByKey.get(key).push(record);
        }
        
        // Verify each group
        for (const [key, records] of recordsByKey.entries()) {
            const [userId, fromUserId, level, dateKey] = key.split('_');
            const targetDate = new Date(dateKey + 'T00:00:00');
            
            // Get daily trading profit
            const dailyTradingProfit = await getDailyTradingProfit(fromUserId, targetDate);
            
            // Calculate expected level income
            const percent = getLevelPercent(Number(level));
            const expectedLevelIncome = dailyTradingProfit > 0 ? (dailyTradingProfit * percent) / 100 : 0;
            
            // Sum actual level income
            const actualLevelIncome = records.reduce((sum, r) => sum + (Number(r.income) || 0), 0);
            
            const user = records[0].user;
            const fromUser = records[0].fromUser;
            const userName = user.username || user.id || 'Unknown';
            const fromUserName = fromUser.username || fromUser.id || 'Unknown';
            
            // Check if correct (allow small difference for rounding)
            const difference = Math.abs(expectedLevelIncome - actualLevelIncome);
            if (difference < 0.01 || (dailyTradingProfit === 0 && actualLevelIncome === 0)) {
                correct++;
            } else {
                incorrect++;
                incorrectRecords.push({
                    user: userName,
                    fromUser: fromUserName,
                    level: level,
                    date: dateKey,
                    dailyTradingProfit: dailyTradingProfit,
                    expectedIncome: expectedLevelIncome,
                    actualIncome: actualLevelIncome,
                    difference: difference
                });
                
                console.log(`❌ ${userName} (Level ${level} from ${fromUserName}) on ${dateKey}:`);
                console.log(`   Daily Trading Profit: $${dailyTradingProfit.toFixed(2)}`);
                console.log(`   Expected Level Income: $${expectedLevelIncome.toFixed(2)}`);
                console.log(`   Actual Level Income: $${actualLevelIncome.toFixed(2)}`);
                console.log(`   Difference: $${difference.toFixed(2)}\n`);
            }
        }
        
        // Summary
        console.log('='.repeat(80));
        console.log('📊 VERIFICATION SUMMARY');
        console.log('='.repeat(80));
        console.log(`Total records checked: ${recordsByKey.size}`);
        console.log(`✅ Correct: ${correct}`);
        console.log(`❌ Incorrect: ${incorrect}`);
        
        if (incorrectRecords.length > 0) {
            console.log('\n❌ Incorrect Records:');
            incorrectRecords.forEach((rec, index) => {
                console.log(`   ${index + 1}. ${rec.user} (Level ${rec.level} from ${rec.fromUser}) on ${rec.date}`);
            });
        } else {
            console.log('\n✅ All Level Income records are correct!');
        }
        
        console.log('\n✅ Verification completed!');
        await mongoose.disconnect();
        console.log('✅ Disconnected from database');
        
    } catch (error) {
        console.error('\n❌ Verification error:', error);
        await mongoose.disconnect();
        process.exit(1);
    }
}

// Run the script
if (require.main === module) {
    verifyLevelIncomeFix();
}

module.exports = { verifyLevelIncomeFix };



