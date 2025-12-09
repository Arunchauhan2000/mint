const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { CommissionIncome } = require('../models/commission.model');
const { IncomeModel } = require('../models/income.model');
const { UserModel } = require('../models/user.model');
const { NumberFixed } = require('./NumberFixed');

async function removeTodayDuplicateLevelIncome() {
  try {
    await mongoose.connect(process.env.DATABASE_URL);
    console.log('✅ Connected to database\n');

    // Calculate today's date range in IST (for MongoDB queries which use UTC)
    const now = new Date();
    const istOffset = 5.5 * 60 * 60 * 1000; // IST is UTC+5:30
    const istNow = new Date(now.getTime() + istOffset);
    const year = istNow.getUTCFullYear();
    const month = istNow.getUTCMonth();
    const day = istNow.getUTCDate();
    const startOfToday = new Date(Date.UTC(year, month, day, 0, 0, 0, 0));
    const endOfToday = new Date(Date.UTC(year, month, day, 23, 59, 59, 999));

    console.log('='.repeat(80));
    console.log('🔍 CHECKING FOR DUPLICATE LEVEL INCOME RECORDS FOR TODAY');
    console.log('='.repeat(80));
    console.log(`📅 Date (IST): ${istNow.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}`);
    console.log(`📅 Date Range (UTC): ${startOfToday.toISOString()} to ${endOfToday.toISOString()}\n`);
    console.log('📋 Criteria: Same user + Same level + Same fromUser + Same date = Duplicate\n');

    // Find all Level Income records for today
    const todayLevelIncomes = await CommissionIncome.find({
      type: "Level Income",
      status: "Completed",
      createdAt: { $gte: startOfToday, $lte: endOfToday }
    })
    .populate('user', 'id username')
    .populate('fromUser', 'id username')
    .sort({ createdAt: 1 });

    console.log(`📊 Total Level Income Records for Today: ${todayLevelIncomes.length}\n`);

    if (todayLevelIncomes.length === 0) {
      console.log('✅ No level income records found for today.');
      await mongoose.disconnect();
      return;
    }

    // Group by user + level + fromUser to find duplicates (same date is already filtered)
    const duplicateMap = new Map();
    
    todayLevelIncomes.forEach(record => {
      if (!record.user || !record.fromUser || !record.level) return;
      
      // Key: user_fromUser_level (all on same date)
      const key = `${record.user._id}_${record.level}_${record.fromUser._id}`;
      
      if (!duplicateMap.has(key)) {
        duplicateMap.set(key, []);
      }
      duplicateMap.get(key).push(record);
    });

    // Find groups with duplicates (more than 1 record)
    const duplicatesToRemove = [];
    
    for (const [key, records] of duplicateMap.entries()) {
      if (records.length > 1) {
        const [userId, level, fromUserId] = key.split('_');
        const user = records[0].user;
        const fromUser = records[0].fromUser;
        
        duplicatesToRemove.push({
          key,
          userId,
          level: parseInt(level),
          fromUserId,
          user: user?.username || user?.id || 'Unknown',
          fromUser: fromUser?.username || fromUser?.id || 'Unknown',
          records: records.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt)) // Sort by oldest first
        });
      }
    }

    console.log(`🔍 Found ${duplicatesToRemove.length} duplicate groups\n`);

    if (duplicatesToRemove.length === 0) {
      console.log('✅ No duplicates found! All records for today are unique.');
      await mongoose.disconnect();
      return;
    }

    // Display duplicates
    console.log('📋 DUPLICATE GROUPS FOUND FOR TODAY:\n');
    duplicatesToRemove.forEach((group, index) => {
      console.log(`${index + 1}. User: ${group.user} | Level: ${group.level} | From User: ${group.fromUser}`);
      console.log(`   Total Records: ${group.records.length}`);
      group.records.forEach((record, idx) => {
        console.log(`   ${idx + 1}. ID: ${record.id || record._id} | Income: ₹${record.income} | Created: ${new Date(record.createdAt).toISOString()}`);
      });
      console.log('');
    });

    // Calculate total duplicates to remove
    const totalDuplicatesToRemove = duplicatesToRemove.reduce((sum, g) => sum + (g.records.length - 1), 0);
    
    console.log('='.repeat(80));
    console.log('⚠️  REMOVAL PLAN:');
    console.log('='.repeat(80));
    console.log('   Strategy: Keep the FIRST (oldest) record, remove the rest');
    console.log(`   Total Duplicate Records to Remove: ${totalDuplicatesToRemove}`);
    console.log('='.repeat(80));

    let totalRemoved = 0;
    let totalIncomeDeducted = 0;
    const session = await mongoose.startSession();

    try {
      session.startTransaction();

      for (const group of duplicatesToRemove) {
        // Keep the first (oldest) record, remove the rest
        const recordToKeep = group.records[0];
        const recordsToRemove = group.records.slice(1);

        console.log(`\n👤 Processing: ${group.user} - Level ${group.level} from ${group.fromUser}`);
        console.log(`   ✅ Keeping: ${recordToKeep.id || recordToKeep._id} (Created: ${new Date(recordToKeep.createdAt).toISOString()}, Income: ₹${recordToKeep.income})`);

        // Get user's incomeDetails
        const user = await UserModel.findById(group.userId).select('incomeDetails').session(session);
        let incomeDetails = null;
        if (user && user.incomeDetails) {
          incomeDetails = await IncomeModel.findById(user.incomeDetails).session(session);
        }

        if (!incomeDetails) {
          console.log(`   ⚠️  Warning: Income details not found for user ${group.userId}`);
          continue;
        }

        let userIncomeDeducted = 0;

        for (const record of recordsToRemove) {
          console.log(`   ❌ Removing: ${record.id || record._id} (Created: ${new Date(record.createdAt).toISOString()}, Income: ₹${record.income})`);
          
          const recordIncome = Number(record.income || 0);
          userIncomeDeducted += recordIncome;
          totalIncomeDeducted += recordIncome;
          
          // Remove from incomeDetails history
          if (incomeDetails.levelIncome?.history) {
            const historyIndex = incomeDetails.levelIncome.history.indexOf(record._id);
            if (historyIndex > -1) {
              incomeDetails.levelIncome.history.splice(historyIndex, 1);
            }
          }
          
          // Delete the duplicate record
          await CommissionIncome.deleteOne({ _id: record._id }, { session });
          totalRemoved++;
        }

        // Update income totals (deduct duplicate amounts)
        if (userIncomeDeducted > 0) {
          incomeDetails.levelIncome.income = NumberFixed(incomeDetails.levelIncome.income, -userIncomeDeducted);
          incomeDetails.income.totalIncome = NumberFixed(incomeDetails.income.totalIncome, -userIncomeDeducted);
          incomeDetails.income.currentIncome = NumberFixed(incomeDetails.income.currentIncome, -userIncomeDeducted);
          
          await incomeDetails.save({ session });
          console.log(`   💰 Deducted: ₹${userIncomeDeducted.toFixed(2)} from user's income (duplicate amounts removed)`);
        }
      }

      await session.commitTransaction();
      console.log('\n' + '='.repeat(80));
      console.log('✅ REMOVAL COMPLETED');
      console.log('='.repeat(80));
      console.log(`   Total Duplicate Records Removed: ${totalRemoved}`);
      console.log(`   Total Income Deducted: ₹${totalIncomeDeducted.toFixed(2)}`);
      console.log('='.repeat(80));

    } catch (error) {
      await session.abortTransaction();
      console.error('\n❌ Error during removal:', error.message);
      console.error(error.stack);
      throw error;
    } finally {
      session.endSession();
    }

    // Final verification
    const remainingRecords = await CommissionIncome.countDocuments({
      type: "Level Income",
      status: "Completed",
      createdAt: { $gte: startOfToday, $lte: endOfToday }
    });

    console.log(`\n📊 Final Count: ${remainingRecords} Level Income records remaining for today`);
    console.log('✅ Done!');
    
    await mongoose.disconnect();
  } catch (error) {
    console.error('❌ Error:', error.message);
    console.error(error.stack);
    await mongoose.disconnect();
    process.exit(1);
  }
}

// Run the script
removeTodayDuplicateLevelIncome();















