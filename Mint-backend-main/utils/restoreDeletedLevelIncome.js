const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { CommissionIncome } = require('../models/commission.model');
const { IncomeModel } = require('../models/income.model');
const { UserModel } = require('../models/user.model');
const { generateCustomId } = require('./generator.uniqueid');
const { NumberFixed } = require('./NumberFixed');

// Based on the deletion output, these are the records that were removed
// We'll recreate them based on the pattern
const recordsToRestore = [
  // Group 1: XPeo First - Level 1 from XPeo2 (2 records removed)
  { user: 'XPeo First', fromUser: 'XPeo2', level: 1, income: 0.052, date: '2025-11-10', time: '12:00:00' },
  { user: 'XPeo First', fromUser: 'XPeo2', level: 1, income: 0.052, date: '2025-11-11', time: '12:00:01' },
  
  // Group 2: XPeo2 - Level 1 from Ram Yadav (1 record removed)
  { user: 'XPeo2', fromUser: 'Ram Yadav', level: 1, income: 0.052, date: '2025-11-10', time: '12:00:01' },
  
  // Group 3: XPeo First - Level 2 from Ram Yadav (1 record removed)
  { user: 'XPeo First', fromUser: 'Ram Yadav', level: 2, income: 0.039, date: '2025-11-10', time: '12:00:01' },
  
  // Group 4: Ram Yadav - Level 1 from Ram Yadav (2 records removed - first group)
  { user: 'Ram Yadav', fromUser: 'Ram Yadav', level: 1, income: 0.052, date: '2025-11-10', time: '12:00:01' },
  { user: 'Ram Yadav', fromUser: 'Ram Yadav', level: 1, income: 0.052, date: '2025-11-11', time: '12:00:02' },
  
  // Group 5: XPeo2 - Level 2 from Ram Yadav (2 records removed)
  { user: 'XPeo2', fromUser: 'Ram Yadav', level: 2, income: 0.039, date: '2025-11-10', time: '12:00:01' },
  { user: 'XPeo2', fromUser: 'Ram Yadav', level: 2, income: 0.039, date: '2025-11-11', time: '12:00:03' },
  
  // Group 6: Ram Yadav - Level 1 from Ram Yadav (2 records removed - second group)
  { user: 'Ram Yadav', fromUser: 'Ram Yadav', level: 1, income: 0.052, date: '2025-11-10', time: '12:00:02' },
  { user: 'Ram Yadav', fromUser: 'Ram Yadav', level: 1, income: 0.052, date: '2025-11-11', time: '12:00:04' },
  
  // Group 7: Ram Yadav - Level 2 from Ram Yadav (1 record removed - first group)
  { user: 'Ram Yadav', fromUser: 'Ram Yadav', level: 2, income: 0.039, date: '2025-11-10', time: '12:00:02' },
  
  // Group 8: Ram Yadav - Level 1 from Ram Yadav (2 records removed - third group)
  { user: 'Ram Yadav', fromUser: 'Ram Yadav', level: 1, income: 0.052, date: '2025-11-10', time: '12:00:03' },
  { user: 'Ram Yadav', fromUser: 'Ram Yadav', level: 1, income: 0.052, date: '2025-11-11', time: '12:00:05' },
  
  // Group 9: Ram Yadav - Level 2 from Ram Yadav (1 record removed - second group)
  { user: 'Ram Yadav', fromUser: 'Ram Yadav', level: 2, income: 0.039, date: '2025-11-10', time: '12:00:03' },
  
  // Group 10: Ram Yadav - Level 1 from Ram Yadav (2 records removed - fourth group)
  { user: 'Ram Yadav', fromUser: 'Ram Yadav', level: 1, income: 0.052, date: '2025-11-10', time: '12:00:03' },
  { user: 'Ram Yadav', fromUser: 'Ram Yadav', level: 1, income: 0.052, date: '2025-11-11', time: '12:00:06' },
  
  // Group 11: Ram Yadav - Level 2 from Ram Yadav (1 record removed - third group)
  { user: 'Ram Yadav', fromUser: 'Ram Yadav', level: 2, income: 0.039, date: '2025-11-10', time: '12:00:03' },
  
  // Group 12: Ram Yadav - Level 1 from Ram Yadav (2 records removed - fifth group)
  { user: 'Ram Yadav', fromUser: 'Ram Yadav', level: 1, income: 0.0572, date: '2025-11-10', time: '12:00:03' },
  { user: 'Ram Yadav', fromUser: 'Ram Yadav', level: 1, income: 0.0572, date: '2025-11-11', time: '12:00:07' },
  
  // Group 13: Ram Yadav - Level 2 from Ram Yadav (1 record removed - fourth group)
  { user: 'Ram Yadav', fromUser: 'Ram Yadav', level: 2, income: 0.0429, date: '2025-11-10', time: '12:00:03' },
];

async function restoreDeletedLevelIncome() {
  try {
    await mongoose.connect(process.env.DATABASE_URL);
    console.log('✅ Connected to database\n');

    console.log('='.repeat(80));
    console.log('🔄 RESTORING DELETED LEVEL INCOME RECORDS');
    console.log('='.repeat(80));
    console.log(`\n📋 Total Records to Restore: ${recordsToRestore.length}\n`);

    let totalRestored = 0;
    let totalSkipped = 0;
    let totalIncomeAdded = 0;
    const session = await mongoose.startSession();

    try {
      session.startTransaction();

      for (const record of recordsToRestore) {
        // Find user by username
        const user = await UserModel.findOne({
          username: record.user
        }).session(session);

        if (!user) {
          console.log(`⚠️  User not found: ${record.user}`);
          totalSkipped++;
          continue;
        }

        // Find fromUser
        const fromUser = await UserModel.findOne({
          username: record.fromUser
        }).session(session);

        if (!fromUser) {
          console.log(`⚠️  FromUser not found: ${record.fromUser}`);
          totalSkipped++;
          continue;
        }

        // Create record date with exact time
        const recordDate = new Date(`${record.date}T${record.time}.000Z`);
        
        // Check if exact record exists (same user, level, fromUser, date, and income)
        const existingRecord = await CommissionIncome.findOne({
          user: user._id,
          fromUser: fromUser._id,
          level: record.level,
          type: "Level Income",
          status: "Completed",
          income: record.income,
          createdAt: {
            $gte: new Date(recordDate.getTime() - 1000), // 1 second before
            $lte: new Date(recordDate.getTime() + 1000)  // 1 second after
          }
        }).session(session);

        if (existingRecord) {
          console.log(`⚠️  Exact record already exists: ${record.user} - Level ${record.level} from ${record.fromUser} on ${record.date}`);
          totalSkipped++;
          continue;
        }

        // Get income details
        let incomeDetails = null;
        if (user.incomeDetails) {
          incomeDetails = await IncomeModel.findById(user.incomeDetails).session(session);
        }

        if (!incomeDetails) {
          console.log(`⚠️  Income details not found for user: ${record.user}`);
          totalSkipped++;
          continue;
        }

        // Calculate percentage and amount based on level
        const levelPercentages = [0.20, 0.15, 0.10, 0.08, 0.07, 0.06, 0.05, 0.04, 0.03, 0.02, 0.01, 0.01, 0.02, 0.03, 0.03, 0.03, 0.03, 0.04];
        const percentage = levelPercentages[record.level - 1] || 0;
        const amount = percentage > 0 ? record.income / percentage : 0;

        // Get days count
        const days = await CommissionIncome.countDocuments({
          user: user._id,
          fromUser: fromUser._id,
          type: "Level Income",
          status: "Completed"
        }).session(session);

        // Create new record
        const id = generateCustomId({ prefix: 'XPEO-LVL', max: 14, min: 14 });
        const newRecord = new CommissionIncome({
          id,
          user: user._id,
          fromUser: fromUser._id,
          level: record.level,
          income: record.income,
          percentage: percentage * 100,
          amount: amount,
          days: days + 1,
          type: "Level Income",
          status: "Completed",
          createdAt: recordDate
        });

        await newRecord.save({ session });

        // Update income details
        incomeDetails.levelIncome.income = NumberFixed(incomeDetails.levelIncome.income, record.income);
        incomeDetails.income.totalIncome = NumberFixed(incomeDetails.income.totalIncome, record.income);
        incomeDetails.income.currentIncome = NumberFixed(incomeDetails.income.currentIncome, record.income);
        incomeDetails.levelIncome.history.push(newRecord._id);
        await incomeDetails.save({ session });

        totalRestored++;
        totalIncomeAdded += record.income;

        console.log(`✅ Restored: ${record.user} - Level ${record.level} from ${record.fromUser} - ₹${record.income.toFixed(4)} (${record.date})`);
      }

      await session.commitTransaction();
      console.log('\n' + '='.repeat(80));
      console.log('✅ RESTORATION COMPLETED');
      console.log('='.repeat(80));
      console.log(`   Total Records Restored: ${totalRestored}`);
      console.log(`   Total Records Skipped: ${totalSkipped}`);
      console.log(`   Total Income Added: ₹${totalIncomeAdded.toFixed(4)}`);
      console.log('='.repeat(80));

    } catch (error) {
      await session.abortTransaction();
      console.error('\n❌ Error during restoration:', error.message);
      console.error(error.stack);
      throw error;
    } finally {
      session.endSession();
    }

    await mongoose.disconnect();
    console.log('\n✅ Done!');
  } catch (error) {
    console.error('❌ Error:', error.message);
    console.error(error.stack);
    await mongoose.disconnect();
  }
}

// Run the script
restoreDeletedLevelIncome();
