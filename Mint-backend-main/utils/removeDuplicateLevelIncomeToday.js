const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });

const { CommissionIncome } = require('../models/commission.model');
const { IncomeModel } = require('../models/income.model');
const { UserModel } = require('../models/user.model');

async function removeDuplicateLevelIncomeToday() {
  try {
    // Connect to MongoDB
    const mongoUri = process.env.DATABASE_URL;
    if (!mongoUri) {
      console.error('❌ ERROR: DATABASE_URL not found in .env file');
      process.exit(1);
    }
    
    console.log('🔌 Connecting to MongoDB...');
    await mongoose.connect(mongoUri);
    console.log('✅ Connected to MongoDB\n');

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
    console.log('📊 ANALYZING DUPLICATE LEVEL INCOME FOR TODAY');
    console.log('='.repeat(80));
    console.log(`📅 Current Date (IST): ${istNow.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}`);
    console.log(`📅 Date Range (UTC): ${startOfToday.toISOString()} to ${endOfToday.toISOString()}\n`);

    // Get all Level Income records for today
    console.log('📊 Step 1: Fetching all Level Income records for today...');
    const todayLevelIncomes = await CommissionIncome.find({
      type: 'Level Income',
      status: 'Completed',
      createdAt: { $gte: startOfToday, $lte: endOfToday }
    }).populate('user', 'username id').populate('fromUser', 'username id').sort({ createdAt: 1 });
    
    console.log(`✅ Found ${todayLevelIncomes.length} Level Income records for today\n`);

    // Group by user, fromUser, and level to find duplicates
    console.log('📊 Step 2: Analyzing duplicates...');
    const groupedRecords = {};
    
    todayLevelIncomes.forEach(record => {
      const key = `${record.user._id}_${record.fromUser._id}_${record.level}`;
      if (!groupedRecords[key]) {
        groupedRecords[key] = [];
      }
      groupedRecords[key].push(record);
    });

    // Find duplicates (more than 1 record for same user-fromUser-level combination)
    const duplicates = [];
    Object.keys(groupedRecords).forEach(key => {
      if (groupedRecords[key].length > 1) {
        duplicates.push({
          key,
          records: groupedRecords[key],
          count: groupedRecords[key].length
        });
      }
    });

    console.log(`⚠️  Found ${duplicates.length} duplicate groups\n`);

    if (duplicates.length === 0) {
      console.log('✅ No duplicates found! All Level Income records are unique.');
      await mongoose.disconnect();
      return;
    }

    // Display duplicates
    console.log('📋 DUPLICATE ANALYSIS:');
    console.log('='.repeat(80));
    duplicates.forEach((dup, index) => {
      const firstRecord = dup.records[0];
      const user = firstRecord.user;
      const fromUser = firstRecord.fromUser;
      console.log(`\n${index + 1}. User: ${user.username || user.id} (${user._id})`);
      console.log(`   From User: ${fromUser.username || fromUser.id} (${fromUser._id})`);
      console.log(`   Level: ${firstRecord.level}`);
      console.log(`   Duplicate Count: ${dup.count}`);
      console.log(`   Records:`);
      dup.records.forEach((rec, idx) => {
        console.log(`     ${idx + 1}. ID: ${rec.id}, Income: ₹${rec.income.toFixed(2)}, Created: ${rec.createdAt.toISOString()}`);
      });
    });

    // Remove duplicates - keep the first record, remove others
    console.log('\n' + '='.repeat(80));
    console.log('🗑️  REMOVING DUPLICATES...');
    console.log('='.repeat(80));

    let totalRemoved = 0;
    let totalIncomeDeducted = 0;
    const removedRecords = [];

    for (const dup of duplicates) {
      // Keep the first record (oldest), remove the rest
      const recordsToKeep = dup.records[0];
      const recordsToRemove = dup.records.slice(1);
      
      const user = recordsToKeep.user;
      const fromUser = recordsToKeep.fromUser;
      
      console.log(`\n📌 Processing: ${user.username || user.id} (Level ${recordsToKeep.level} from ${fromUser.username || fromUser.id})`);
      console.log(`   Keeping: ${recordsToKeep.id} (₹${recordsToKeep.income.toFixed(2)})`);
      
      for (const recordToRemove of recordsToRemove) {
        try {
          // Get user's income details
          const userDoc = await UserModel.findById(user._id).populate('incomeDetails');
          if (!userDoc || !userDoc.incomeDetails) {
            console.log(`   ⚠️  Warning: User ${user._id} has no income details, skipping income adjustment`);
          } else {
            const income = await IncomeModel.findById(userDoc.incomeDetails);
            if (income) {
              // Deduct the duplicate income from user's total
              const duplicateAmount = recordToRemove.income || 0;
              
              // Update income
              income.income.currentIncome = Math.max(0, (income.income.currentIncome || 0) - duplicateAmount);
              income.income.totalIncome = Math.max(0, (income.income.totalIncome || 0) - duplicateAmount);
              
              // Remove from levelIncome history
              income.levelIncome.history = income.levelIncome.history.filter(
                histId => histId.toString() !== recordToRemove._id.toString()
              );
              
              // Update levelIncome total
              income.levelIncome.income = Math.max(0, (income.levelIncome.income || 0) - duplicateAmount);
              
              await income.save();
              totalIncomeDeducted += duplicateAmount;
            }
          }
          
          // Delete the duplicate record
          await CommissionIncome.findByIdAndDelete(recordToRemove._id);
          totalRemoved++;
          removedRecords.push({
            id: recordToRemove.id,
            userId: user._id,
            username: user.username || user.id,
            level: recordToRemove.level,
            income: recordToRemove.income,
            fromUser: fromUser.username || fromUser.id
          });
          
          console.log(`   ❌ Removed: ${recordToRemove.id} (₹${recordToRemove.income.toFixed(2)})`);
        } catch (error) {
          console.error(`   ❌ Error removing record ${recordToRemove.id}:`, error.message);
        }
      }
    }

    // Final summary
    console.log('\n' + '='.repeat(80));
    console.log('✅ REMOVAL COMPLETE');
    console.log('='.repeat(80));
    console.log(`📊 Total duplicate records removed: ${totalRemoved}`);
    console.log(`💰 Total income deducted: ₹${totalIncomeDeducted.toFixed(2)}`);
    console.log(`\n📋 Removed Records Summary:`);
    removedRecords.forEach((rec, idx) => {
      console.log(`   ${idx + 1}. ${rec.username} (Level ${rec.level}) - ₹${rec.income.toFixed(2)} from ${rec.fromUser} - ID: ${rec.id}`);
    });

    // Final verification
    console.log('\n' + '='.repeat(80));
    console.log('🔍 FINAL VERIFICATION');
    console.log('='.repeat(80));
    
    const finalLevelIncomes = await CommissionIncome.find({
      type: 'Level Income',
      status: 'Completed',
      createdAt: { $gte: startOfToday, $lte: endOfToday }
    });
    
    // Check for remaining duplicates
    const finalGrouped = {};
    finalLevelIncomes.forEach(record => {
      const key = `${record.user}_${record.fromUser}_${record.level}`;
      if (!finalGrouped[key]) {
        finalGrouped[key] = [];
      }
      finalGrouped[key].push(record);
    });
    
    const remainingDuplicates = Object.keys(finalGrouped).filter(key => finalGrouped[key].length > 1);
    
    if (remainingDuplicates.length === 0) {
      console.log('✅ No duplicates remaining! All records are now unique.');
    } else {
      console.log(`⚠️  Warning: ${remainingDuplicates.length} duplicate groups still exist`);
    }
    
    console.log(`✅ Final Level Income records for today: ${finalLevelIncomes.length}`);
    
    const finalTotalIncome = finalLevelIncomes.reduce((sum, record) => sum + (record.income || 0), 0);
    console.log(`✅ Final total Level Income: ₹${finalTotalIncome.toFixed(2)}`);

    await mongoose.disconnect();
    console.log('\n✅ Done');
  } catch (error) {
    console.error('❌ Error:', error.message);
    console.error('Stack trace:', error.stack);
    await mongoose.disconnect();
    process.exit(1);
  }
}

// Run the script
removeDuplicateLevelIncomeToday();

