/**
 * Check Last Reset Time Script
 * 
 * This script checks when the last daily income reset happened
 * by analyzing when users' todayRoiCollected flag was last changed.
 * 
 * Usage: node utils/checkLastResetTime.js
 */

require('dotenv').config({ path: './.env' });
const mongoose = require('mongoose');
const { UserModel } = require('../models/user.model');
const { CommissionIncome } = require('../models/commission.model');
const connectDB = require('./config.db');

// Get current IST time
const getISTTime = (date = new Date()) => {
  return date.toLocaleString('en-IN', { 
    timeZone: 'Asia/Kolkata',
    dateStyle: 'full',
    timeStyle: 'long'
  });
};

// Convert UTC to IST (IST is UTC+5:30)
const utcToIST = (utcDate) => {
  // Create a new date object and format it in IST timezone
  return new Date(utcDate.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
};

// Get IST time string from UTC date
const getISTTimeString = (utcDate) => {
  return utcDate.toLocaleString('en-IN', { 
    timeZone: 'Asia/Kolkata',
    dateStyle: 'full',
    timeStyle: 'long'
  });
};

// Main function
const checkLastResetTime = async () => {
  try {
    console.log('\n' + '='.repeat(80));
    console.log('📊 CHECKING LAST RESET TIME');
    console.log('='.repeat(80));
    console.log(`📅 Current IST Time: ${getISTTime()}`);
    console.log('='.repeat(80) + '\n');

    // Connect to database
    console.log('🔌 Connecting to MongoDB...');
    await connectDB();
    console.log('✅ Database connected successfully\n');

    // Get current IST date
    const now = new Date();
    const istOffset = 5.5 * 60 * 60 * 1000;
    const istNow = new Date(now.getTime() + istOffset);
    const currentISTDate = `${istNow.getUTCFullYear()}-${String(istNow.getUTCMonth() + 1).padStart(2, '0')}-${String(istNow.getUTCDate()).padStart(2, '0')}`;
    
    console.log(`📅 Current IST Date: ${currentISTDate}`);
    console.log(`📅 Current IST Time: ${getISTTime()}\n`);

    // Check users' todayRoiCollected status
    const totalUsers = await UserModel.countDocuments({});
    const usersWithTrue = await UserModel.countDocuments({ todayRoiCollected: true });
    const usersWithFalse = await UserModel.countDocuments({ todayRoiCollected: false });

    console.log('📊 Current User Status:');
    console.log(`   Total Users: ${totalUsers}`);
    console.log(`   Users with todayRoiCollected = true: ${usersWithTrue}`);
    console.log(`   Users with todayRoiCollected = false: ${usersWithFalse}\n`);

    // Check today's trading profit records to determine when reset should have happened
    const year = istNow.getUTCFullYear();
    const month = istNow.getUTCMonth();
    const day = istNow.getUTCDate();
    const startOfToday = new Date(Date.UTC(year, month, day, 0, 0, 0, 0));
    const endOfToday = new Date(Date.UTC(year, month, day, 23, 59, 59, 999));

    console.log('🔍 Checking Today\'s Trading Profit Records:');
    console.log(`   Date Range (UTC): ${startOfToday.toISOString()} to ${endOfToday.toISOString()}`);
    
    const todayTradingProfits = await CommissionIncome.find({
      type: "Trading Profit Income",
      status: "Completed",
      createdAt: {
        $gte: startOfToday,
        $lte: endOfToday
      }
    }).sort({ createdAt: 1 }).limit(5);

    if (todayTradingProfits.length > 0) {
      const firstRecord = todayTradingProfits[0];
      console.log(`\n   ✅ Found ${todayTradingProfits.length} trading profit records today`);
      console.log(`   📅 First Record Created At (UTC): ${firstRecord.createdAt.toISOString()}`);
      console.log(`   📅 First Record Created At (IST): ${getISTTimeString(firstRecord.createdAt)}`);
      
      // Expected reset time: 5:30 AM IST = 00:00 UTC
      const expectedResetTime = new Date(Date.UTC(year, month, day, 0, 0, 0, 0));
      
      console.log(`\n   ⏰ Expected Reset Time (5:30 AM IST): ${getISTTimeString(expectedResetTime)}`);
      console.log(`   ⏰ Expected Reset Time (UTC): ${expectedResetTime.toISOString()}`);
      
      const timeDiff = Math.abs(firstRecord.createdAt.getTime() - expectedResetTime.getTime());
      const timeDiffMinutes = Math.floor(timeDiff / (1000 * 60));
      
      if (timeDiffMinutes <= 60) {
        console.log(`   ✅ Reset happened at correct time (within ${timeDiffMinutes} minutes of expected)`);
      } else {
        console.log(`   ⚠️  Reset happened ${timeDiffMinutes} minutes away from expected time!`);
      }
    } else {
      console.log(`   ⚠️  No trading profit records found for today`);
      console.log(`   This means either:`);
      console.log(`   1. Cron hasn't run yet today (should run at 5:30 AM IST)`);
      console.log(`   2. No eligible users for today`);
    }

    // Check yesterday's last record to see when reset happened
    const yesterday = new Date(istNow);
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    const yesterdayYear = yesterday.getUTCFullYear();
    const yesterdayMonth = yesterday.getUTCMonth();
    const yesterdayDay = yesterday.getUTCDate();
    const startOfYesterday = new Date(Date.UTC(yesterdayYear, yesterdayMonth, yesterdayDay, 0, 0, 0, 0));
    const endOfYesterday = new Date(Date.UTC(yesterdayYear, yesterdayMonth, yesterdayDay, 23, 59, 59, 999));

    console.log('\n🔍 Checking Yesterday\'s Last Trading Profit Record:');
    const yesterdayLastRecord = await CommissionIncome.findOne({
      type: "Trading Profit Income",
      status: "Completed",
      createdAt: {
        $gte: startOfYesterday,
        $lte: endOfYesterday
      }
    }).sort({ createdAt: -1 });

    if (yesterdayLastRecord) {
      console.log(`   📅 Last Record Yesterday (UTC): ${yesterdayLastRecord.createdAt.toISOString()}`);
      console.log(`   📅 Last Record Yesterday (IST): ${getISTTimeString(yesterdayLastRecord.createdAt)}`);
      
      // Calculate when reset should have happened (5:30 AM IST today = 00:00 UTC today)
      const todayResetTime = new Date(Date.UTC(year, month, day, 0, 0, 0, 0));
      
      console.log(`\n   ⏰ Today's Reset Should Happen At: ${getISTTimeString(todayResetTime)}`);
      
      const hoursSinceReset = (now.getTime() - todayResetTime.getTime()) / (1000 * 60 * 60);
      if (hoursSinceReset >= 0 && hoursSinceReset < 24) {
        console.log(`   ✅ Reset should have happened ${hoursSinceReset.toFixed(2)} hours ago`);
        if (hoursSinceReset < 0.5) {
          console.log(`   ⚠️  Reset just happened (or about to happen)`);
        }
      }
    }

    // Check if reset happened at wrong time (midnight IST instead of 5:30 AM IST)
    const midnightIST = new Date(Date.UTC(year, month, day - 1, 18, 30, 0, 0)); // Previous day 18:30 UTC = 00:00 IST
    const fiveThirtyAMIST = new Date(Date.UTC(year, month, day, 0, 0, 0, 0)); // 00:00 UTC = 5:30 AM IST
    
    console.log('\n🔍 Reset Time Analysis:');
    console.log(`   ⏰ Midnight IST (00:00 IST) = ${midnightIST.toISOString()} UTC`);
    console.log(`   ⏰ 5:30 AM IST = ${fiveThirtyAMIST.toISOString()} UTC`);
    console.log(`   ✅ Correct reset time: 5:30 AM IST (${fiveThirtyAMIST.toISOString()} UTC)`);
    console.log(`   ❌ Wrong reset time: 12:00 AM IST (${midnightIST.toISOString()} UTC)`);

    // Summary
    console.log('\n' + '='.repeat(80));
    console.log('📊 SUMMARY');
    console.log('='.repeat(80));
    console.log(`   Current IST Time: ${getISTTime()}`);
    console.log(`   Users with todayRoiCollected = true: ${usersWithTrue}`);
    console.log(`   Users with todayRoiCollected = false: ${usersWithFalse}`);
    
    if (usersWithTrue === 0 && usersWithFalse === totalUsers) {
      console.log(`   ✅ All users reset (ready for new day)`);
    } else if (usersWithTrue > 0) {
      console.log(`   ⚠️  ${usersWithTrue} users still have todayRoiCollected = true`);
      console.log(`   This means reset hasn't happened yet today, or some users collected income`);
    }
    
    console.log(`\n   Expected Next Reset: Tomorrow at 5:30 AM IST`);
    console.log('='.repeat(80) + '\n');

  } catch (error) {
    console.error('\n❌ ERROR:', error.message);
    console.error('Stack Trace:', error.stack);
    process.exit(1);
  } finally {
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.close();
      console.log('🔌 Database connection closed');
    }
    process.exit(0);
  }
};

// Run the script
if (require.main === module) {
  checkLastResetTime();
}

module.exports = checkLastResetTime;

