const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { CommissionIncome } = require('../models/commission.model');
const { IncomeModel } = require('../models/income.model');
const { UserModel } = require('../models/user.model');
const connectDB = require('./config.db');

// Map income types to their corresponding fields in IncomeModel
const incomeTypeToField = {
  'Trading Profit Income': 'monthlyIncome',
  'Referral Income': 'referralIncome',
  'Level Income': 'levelIncome',
  'Matching Income': 'matchingIncome',
  'Live Trading Income': 'liveIncome',
  'Global Archive Reward': 'globalAchieverIncome',
  'Rank Reward': 'rankRewardIncome'
};

async function removeDuplicateIncomes() {
  try {
    // Connect to database
    await connectDB();
    console.log('✅ Connected to database\n');

    // Get today's date range
    const today = new Date();
    const startOfDay = new Date(today);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(today);
    endOfDay.setHours(23, 59, 59, 999);

    console.log(`📅 Looking for duplicate income records on: ${today.toLocaleDateString()}`);
    console.log(`   Date Range: ${startOfDay.toISOString()} to ${endOfDay.toISOString()}\n`);

    // Find all income records for today
    const allRecords = await CommissionIncome.find({
      createdAt: {
        $gte: startOfDay,
        $lte: endOfDay
      }
    }).populate('user', 'id username incomeDetails').sort({ createdAt: 1 });

    console.log(`📊 Total income records found for today: ${allRecords.length}\n`);

    if (allRecords.length === 0) {
      console.log('✅ No records found for today. Nothing to remove.');
      await mongoose.disconnect();
      return;
    }

    // Group records by user + type to find duplicates
    const duplicateMap = new Map();
    
    allRecords.forEach(record => {
      const userId = record.user?._id?.toString() || record.user?.toString();
      const incomeType = record.type || 'Unknown';
      
      if (!userId) return;
      
      // Create unique key: userId + incomeType
      const key = `${userId}_${incomeType}`;
      
      if (!duplicateMap.has(key)) {
        duplicateMap.set(key, {
          userId,
          username: record.user?.username || 'Unknown',
          incomeType,
          records: []
        });
      }
      duplicateMap.get(key).records.push(record);
    });

    // Find groups with duplicates (more than 1 record)
    const duplicatesToRemove = [];
    duplicateMap.forEach((group, key) => {
      if (group.records.length > 1) {
        duplicatesToRemove.push(group);
      }
    });

    console.log(`🔍 Groups with duplicate records: ${duplicatesToRemove.length}\n`);

    if (duplicatesToRemove.length === 0) {
      console.log('✅ No duplicates found. All income records are unique for today.');
      await mongoose.disconnect();
      return;
    }

    // Display summary
    console.log('📋 Summary of Duplicates:');
    duplicatesToRemove.forEach(({ username, incomeType, records }) => {
      console.log(`   - ${username} (${incomeType}): ${records.length} records`);
    });
    console.log('');

    // Process each duplicate group
    let totalRemoved = 0;
    let totalIncomeDeducted = 0;
    const incomeDeductedByType = {};
    const session = await mongoose.startSession();
    
    try {
      session.startTransaction();

      for (const { userId, username, incomeType, records } of duplicatesToRemove) {
        // Keep the first record (oldest), remove the rest
        const recordToKeep = records[0];
        const recordsToRemove = records.slice(1);

        console.log(`\n👤 Processing: ${username} - ${incomeType}`);
        console.log(`   Keeping record: ${recordToKeep._id} (Created: ${recordToKeep.createdAt})`);
        console.log(`   Income to keep: ${recordToKeep.income}`);

        let userIncomeDeducted = 0;

        // Get user's incomeDetails
        const user = await UserModel.findById(userId).select('incomeDetails').session(session);
        let incomeDetails = null;
        if (user && user.incomeDetails) {
          incomeDetails = await IncomeModel.findById(user.incomeDetails).session(session);
        }

        // Get the field name for this income type
        const fieldName = incomeTypeToField[incomeType];
        
        for (const record of recordsToRemove) {
          console.log(`   ❌ Removing duplicate: ${record._id} (Created: ${record.createdAt}, Income: ${record.income})`);
          
          // Deduct income from user's total
          const recordIncome = record.income || 0;
          userIncomeDeducted += recordIncome;
          totalIncomeDeducted += recordIncome;
          
          // Track income deducted by type
          if (!incomeDeductedByType[incomeType]) {
            incomeDeductedByType[incomeType] = 0;
          }
          incomeDeductedByType[incomeType] += recordIncome;
          
          // Remove from incomeDetails history if it exists
          if (incomeDetails && fieldName && incomeDetails[fieldName]?.history) {
            const historyIndex = incomeDetails[fieldName].history.indexOf(record._id);
            if (historyIndex > -1) {
              incomeDetails[fieldName].history.splice(historyIndex, 1);
            }
          }
          
          // Delete the duplicate record
          await CommissionIncome.deleteOne({ _id: record._id }, { session });
          totalRemoved++;
        }

        // Update income totals after removing all duplicates for this user
        if (incomeDetails && userIncomeDeducted > 0 && fieldName) {
          // Update specific income type field
          if (incomeDetails[fieldName]) {
            incomeDetails[fieldName].income = Math.max(0, (incomeDetails[fieldName].income || 0) - userIncomeDeducted);
          }
          
          // Update overall income totals
          incomeDetails.income.currentIncome = Math.max(0, (incomeDetails.income.currentIncome || 0) - userIncomeDeducted);
          incomeDetails.income.totalIncome = Math.max(0, (incomeDetails.income.totalIncome || 0) - userIncomeDeducted);
          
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
    console.log(`📅 Date: ${today.toLocaleDateString()}`);
    console.log(`👥 Users/Groups with duplicates: ${duplicatesToRemove.length}`);
    console.log(`🗑️  Total duplicate records removed: ${totalRemoved}`);
    console.log(`💰 Total income deducted: ${totalIncomeDeducted.toFixed(2)}`);
    console.log('\n📊 Income Deducted by Type:');
    Object.keys(incomeDeductedByType).forEach(type => {
      console.log(`   - ${type}: ${incomeDeductedByType[type].toFixed(2)}`);
    });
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
console.log('🚀 Starting Duplicate Income Removal Script...\n');
removeDuplicateIncomes();

