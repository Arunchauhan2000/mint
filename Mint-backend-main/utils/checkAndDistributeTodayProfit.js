const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });

const { calculateDailyROIForUsers } = require('../services/dailyRoi');
const { distributeGenerationROI } = require('../controllers/roi.controller');
const { CommissionIncome } = require('../models/commission.model');
const { UserModel } = require('../models/user.model');
const { TransactionModel } = require('../models/transaction.model');

async function checkAndDistributeTodayProfit() {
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
    console.log('📊 CHECKING TODAY\'S TRADING PROFIT DISTRIBUTION');
    console.log('='.repeat(80));
    console.log(`📅 Current Date (IST): ${istNow.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}`);
    console.log(`📅 Current Time (IST): ${istNow.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })}`);
    console.log(`📅 Date Range (UTC): ${startOfToday.toISOString()} to ${endOfToday.toISOString()}\n`);

    // Step 1: Check eligible users
    console.log('📊 Step 1: Checking eligible users...');
    const totalEligibleUsers = await UserModel.countDocuments({
      investment: { $gte: 10 },
      'active.isActive': true,
      'active.isVerified': true,
      'active.isBlocked': false
    });
    console.log(`   Total eligible users (min ₹10 investment): ${totalEligibleUsers}`);

    // Step 2: Check how many users received trading profit today
    console.log('\n📊 Step 2: Checking today\'s trading profit records...');
    const todayTradingProfits = await CommissionIncome.find({
      type: 'Trading Profit Income',
      status: 'Completed',
      createdAt: { $gte: startOfToday, $lte: endOfToday }
    });
    
    const usersWithProfitToday = todayTradingProfits.length;
    const totalProfitAmount = todayTradingProfits.reduce((sum, record) => sum + (record.income || 0), 0);
    
    console.log(`   Users who received trading profit today: ${usersWithProfitToday}`);
    console.log(`   Total trading profit distributed: ₹${totalProfitAmount.toFixed(2)}`);
    
    if (usersWithProfitToday === 0) {
      console.log('   ⚠️  WARNING: No users received trading profit today!');
    } else if (usersWithProfitToday < totalEligibleUsers) {
      console.log(`   ⚠️  WARNING: Only ${usersWithProfitToday}/${totalEligibleUsers} eligible users received profit!`);
    }

    // Step 3: Check users who should have received but didn't
    console.log('\n📊 Step 3: Checking users who should receive but didn\'t...');
    const usersWithoutProfit = await UserModel.find({
      investment: { $gte: 10 },
      'active.isActive': true,
      'active.isVerified': true,
      'active.isBlocked': false,
      todayRoiCollected: false
    }).select('_id id username investment active todayRoiCollected');
    
    console.log(`   Users who haven't received profit today: ${usersWithoutProfit.length}`);
    
    if (usersWithoutProfit.length > 0) {
      console.log('\n   Users missing trading profit:');
      usersWithoutProfit.slice(0, 10).forEach((user, index) => {
        const activeDate = user.active?.activeDate ? new Date(user.active.activeDate).toLocaleDateString('en-IN') : 'N/A';
        console.log(`   ${index + 1}. ${user.username || user.id} - Investment: ₹${user.investment}, Active Date: ${activeDate}, todayRoiCollected: ${user.todayRoiCollected}`);
      });
      if (usersWithoutProfit.length > 10) {
        console.log(`   ... and ${usersWithoutProfit.length - 10} more users`);
      }
    }

    // Step 4: Check users who already received (todayRoiCollected = true)
    console.log('\n📊 Step 4: Checking users who already received profit...');
    const usersWithFlag = await UserModel.countDocuments({
      todayRoiCollected: true
    });
    console.log(`   Users with todayRoiCollected = true: ${usersWithFlag}`);

    // Step 5: Check Level Income distribution
    console.log('\n📊 Step 5: Checking Level Income distribution for today...');
    const todayLevelIncomes = await CommissionIncome.find({
      type: 'Level Income',
      status: 'Completed',
      createdAt: { $gte: startOfToday, $lte: endOfToday }
    });
    
    const levelIncomeUsers = new Set(todayLevelIncomes.map(li => li.user.toString())).size;
    const totalLevelIncome = todayLevelIncomes.reduce((sum, record) => sum + (record.income || 0), 0);
    
    console.log(`   Users who received level income today: ${levelIncomeUsers}`);
    console.log(`   Total level income distributed: ₹${totalLevelIncome.toFixed(2)}`);
    console.log(`   Total level income records: ${todayLevelIncomes.length}`);

    // Step 6: Summary
    console.log('\n' + '='.repeat(80));
    console.log('📋 SUMMARY');
    console.log('='.repeat(80));
    console.log(`✅ Eligible users: ${totalEligibleUsers}`);
    console.log(`${usersWithProfitToday > 0 ? '✅' : '❌'} Trading profit distributed: ${usersWithProfitToday}/${totalEligibleUsers} users (₹${totalProfitAmount.toFixed(2)})`);
    console.log(`${usersWithoutProfit.length === 0 ? '✅' : '⚠️ '} Missing users: ${usersWithoutProfit.length}`);
    console.log(`${levelIncomeUsers > 0 ? '✅' : '❌'} Level income distributed: ${levelIncomeUsers} users (₹${totalLevelIncome.toFixed(2)})`);
    
    // Step 7: Ask if user wants to run distribution
    if (usersWithoutProfit.length > 0 || usersWithProfitToday === 0) {
      console.log('\n' + '='.repeat(80));
      console.log('🚀 RUNNING DISTRIBUTION NOW...');
      console.log('='.repeat(80));
      
      // Reset flags first
      console.log('\n🔄 Resetting todayRoiCollected flags...');
      const resetResult = await UserModel.updateMany({}, { todayRoiCollected: false });
      console.log(`✅ Reset ${resetResult.modifiedCount} users' flags\n`);
      
      // Step 1: Calculate Trading Profit
      console.log('📊 Step 1: Calculating Daily Trading Profit (1%)...');
      const step1Result = await calculateDailyROIForUsers();
      console.log(`✅ Step 1 completed: ${step1Result?.processed || 0} processed, ${step1Result?.skipped || 0} skipped, ${step1Result?.errors || 0} errors\n`);
      
      // Step 2: Get today's trading profits again after distribution
      const updatedTodayTradingProfits = await CommissionIncome.aggregate([
        {
          $match: {
            type: 'Trading Profit Income',
            status: 'Completed',
            createdAt: { $gte: startOfToday, $lte: endOfToday }
          }
        },
        {
          $group: {
            _id: '$user',
            dailyTradingProfit: { $sum: '$income' }
          }
        }
      ]);
      
      console.log(`📊 Found ${updatedTodayTradingProfits.length} users with Trading Profit TODAY to process for Level Income...`);
      
      // Step 3: Distribute Level Income
      if (updatedTodayTradingProfits.length > 0) {
        console.log('\n📊 Step 2: Distributing Level Income (Group Trading Profit)...');
        
        let levelIncomeProcessed = 0;
        let levelIncomeErrors = 0;
        const BATCH_SIZE = 10;
        
        for (let i = 0; i < updatedTodayTradingProfits.length; i += BATCH_SIZE) {
          const batch = updatedTodayTradingProfits.slice(i, i + BATCH_SIZE);
          const batchNumber = Math.floor(i / BATCH_SIZE) + 1;
          const totalBatches = Math.ceil(updatedTodayTradingProfits.length / BATCH_SIZE);
          
          console.log(`   📦 Processing Level Income Batch ${batchNumber}/${totalBatches} (${batch.length} users)...`);
          
          const batchPromises = batch.map(async (userData) => {
            try {
              await distributeGenerationROI(userData._id, userData.dailyTradingProfit, startOfToday);
              levelIncomeProcessed++;
              return { success: true, userId: userData._id };
            } catch (error) {
              levelIncomeErrors++;
              console.error(`   ❌ Error distributing level income for user ${userData._id}:`, error.message);
              return { success: false, userId: userData._id, error: error.message };
            }
          });
          
          await Promise.all(batchPromises);
          console.log(`   ✅ Batch ${batchNumber} completed`);
        }
        
        console.log(`\n✅ Step 2 completed: ${levelIncomeProcessed} users processed, ${levelIncomeErrors} errors`);
      }
      
      // Final verification
      console.log('\n' + '='.repeat(80));
      console.log('🔍 FINAL VERIFICATION');
      console.log('='.repeat(80));
      
      const finalTradingProfits = await CommissionIncome.countDocuments({
        type: 'Trading Profit Income',
        status: 'Completed',
        createdAt: { $gte: startOfToday, $lte: endOfToday }
      });
      
      const finalLevelIncomes = await CommissionIncome.countDocuments({
        type: 'Level Income',
        status: 'Completed',
        createdAt: { $gte: startOfToday, $lte: endOfToday }
      });
      
      console.log(`✅ Trading Profit records created: ${finalTradingProfits}`);
      console.log(`✅ Level Income records created: ${finalLevelIncomes}`);
      console.log('\n✅ Distribution completed successfully!');
    } else {
      console.log('\n✅ All eligible users have already received trading profit today!');
    }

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
checkAndDistributeTodayProfit();

