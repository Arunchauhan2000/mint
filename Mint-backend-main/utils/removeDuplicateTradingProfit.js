const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { CommissionIncome } = require('../models/commission.model');
const { IncomeModel } = require('../models/income.model');
const { UserModel } = require('../models/user.model');
const connectDB = require('./config.db');

async function removeDuplicateTradingProfit() {
  try {
    // Connect to database
    await connectDB();
    console.log('✅ Connected to database\n');

    // Set date for 11/11/2025 (November 11, 2025)
    const targetDate = new Date('2025-11-11');
    // To use today's date instead, use: const targetDate = new Date();
    const startOfDay = new Date(targetDate);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(targetDate);
    endOfDay.setHours(23, 59, 59, 999);

    console.log(`📅 Looking for duplicate Trading Profit Income records on: ${targetDate.toLocaleDateString()}`);
    console.log(`   Date Range: ${startOfDay.toISOString()} to ${endOfDay.toISOString()}\n`);

    // Find all Trading Profit Income records for the target date
    const allRecords = await CommissionIncome.find({
      type: "Trading Profit Income",
      createdAt: {
        $gte: startOfDay,
        $lte: endOfDay
      }
    }).populate('user', 'id username').sort({ createdAt: 1 });

    console.log(`📊 Total Trading Profit Income records found for ${targetDate.toLocaleDateString()}: ${allRecords.length}\n`);

    if (allRecords.length === 0) {
      console.log('✅ No records found for this date. Nothing to remove.');
      await mongoose.disconnect();
      return;
    }

    // Group records by user to find duplicates
    const userRecordsMap = new Map();
    
    allRecords.forEach(record => {
      const userId = record.user?._id?.toString() || record.user?.toString();
      if (!userId) return;
      
      if (!userRecordsMap.has(userId)) {
        userRecordsMap.set(userId, []);
      }
      userRecordsMap.get(userId).push(record);
    });

    // Find users with duplicates (more than 1 record)
    const usersWithDuplicates = [];
    userRecordsMap.forEach((records, userId) => {
      if (records.length > 1) {
        usersWithDuplicates.push({
          userId,
          username: records[0].user?.username || 'Unknown',
          recordCount: records.length,
          records: records
        });
      }
    });

    console.log(`🔍 Users with duplicate records: ${usersWithDuplicates.length}\n`);

    if (usersWithDuplicates.length === 0) {
      console.log('✅ No duplicates found. All users have only one record for this date.');
      await mongoose.disconnect();
      return;
    }

    // Display summary
    console.log('📋 Summary of Duplicates:');
    usersWithDuplicates.forEach(({ userId, username, recordCount }) => {
      console.log(`   - ${username} (${userId}): ${recordCount} records`);
    });
    console.log('');

    // Process each user with duplicates
    let totalRemoved = 0;
    let totalIncomeDeducted = 0;
    const session = await mongoose.startSession();
    
    try {
      session.startTransaction();

      for (const { userId, username, records } of usersWithDuplicates) {
        // Keep the first record (oldest), remove the rest
        const recordToKeep = records[0];
        const recordsToRemove = records.slice(1);

        console.log(`\n👤 Processing: ${username}`);
        console.log(`   Keeping record: ${recordToKeep._id} (Created: ${recordToKeep.createdAt})`);
        console.log(`   Income to keep: ${recordToKeep.income}`);

        let userIncomeDeducted = 0;

        // Get user's incomeDetails
        const user = await UserModel.findById(userId).select('incomeDetails').session(session);
        let incomeDetails = null;
        if (user && user.incomeDetails) {
          incomeDetails = await IncomeModel.findById(user.incomeDetails).session(session);
        }

        for (const record of recordsToRemove) {
          console.log(`   ❌ Removing duplicate: ${record._id} (Created: ${record.createdAt}, Income: ${record.income})`);
          
          // Deduct income from user's total
          const recordIncome = record.income || 0;
          userIncomeDeducted += recordIncome;
          totalIncomeDeducted += recordIncome;
          
          // Remove from incomeDetails history if it exists
          if (incomeDetails && incomeDetails.monthlyIncome?.history) {
            const historyIndex = incomeDetails.monthlyIncome.history.indexOf(record._id);
            if (historyIndex > -1) {
              incomeDetails.monthlyIncome.history.splice(historyIndex, 1);
            }
          }
          
          // Delete the duplicate record
          await CommissionIncome.deleteOne({ _id: record._id }, { session });
          totalRemoved++;
        }

        // Update income totals after removing all duplicates for this user
        if (incomeDetails && userIncomeDeducted > 0) {
          incomeDetails.income.currentIncome = Math.max(0, (incomeDetails.income.currentIncome || 0) - userIncomeDeducted);
          incomeDetails.income.totalIncome = Math.max(0, (incomeDetails.income.totalIncome || 0) - userIncomeDeducted);
          incomeDetails.monthlyIncome.income = Math.max(0, (incomeDetails.monthlyIncome.income || 0) - userIncomeDeducted);
          await incomeDetails.save({ session });
        }

        if (userIncomeDeducted > 0) {
          console.log(`   💰 Total income deducted for this user: ${userIncomeDeducted.toFixed(2)}`);
        }
      }

      // Commit transaction
      await session.commitTransaction();
      console.log('\n✅ Transaction committed successfully!');

    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }

    // Final summary
    console.log('\n' + '='.repeat(60));
    console.log('📊 REMOVAL SUMMARY');
    console.log('='.repeat(60));
    console.log(`📅 Date: ${targetDate.toLocaleDateString()}`);
    console.log(`👥 Users with duplicates: ${usersWithDuplicates.length}`);
    console.log(`🗑️  Total duplicate records removed: ${totalRemoved}`);
    console.log(`💰 Total income deducted: ${totalIncomeDeducted.toFixed(2)}`);
    console.log('='.repeat(60));
    console.log('\n✅ Duplicate removal completed successfully!');

    await mongoose.disconnect();
    console.log('\n✅ Database connection closed.');

  } catch (error) {
    console.error('\n❌ Error removing duplicates:', error);
    await mongoose.disconnect();
    process.exit(1);
  }
}

// Run the script
console.log('🚀 Starting Duplicate Trading Profit Income Removal Script...\n');
removeDuplicateTradingProfit();

