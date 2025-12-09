/**
 * Manual Reset Daily Income Script
 * 
 * This script manually resets the todayRoiCollected flag for all users.
 * Use this when you need to reset before the scheduled cron (5:30 AM IST).
 * 
 * Usage: node utils/manualResetDailyIncome.js
 */

require('dotenv').config({ path: './.env' });
const mongoose = require('mongoose');
const { UserModel } = require('../models/user.model');
const connectDB = require('./config.db');

// Get current IST time
const getISTTime = () => {
  const now = new Date();
  return now.toLocaleString('en-IN', { 
    timeZone: 'Asia/Kolkata',
    dateStyle: 'full',
    timeStyle: 'long'
  });
};

// Main function to reset daily income
const manualResetDailyIncome = async () => {
  try {
    console.log('\n' + '='.repeat(80));
    console.log('🔄 MANUAL DAILY INCOME RESET SCRIPT');
    console.log('='.repeat(80));
    console.log(`📅 Current IST Time: ${getISTTime()}`);
    console.log('='.repeat(80) + '\n');

    // Connect to database
    console.log('🔌 Connecting to MongoDB...');
    await connectDB();
    console.log('✅ Database connected successfully\n');

    // Get total users count before reset
    const totalUsers = await UserModel.countDocuments({});
    const usersWithTrueFlag = await UserModel.countDocuments({ todayRoiCollected: true });
    const usersWithFalseFlag = await UserModel.countDocuments({ todayRoiCollected: false });

    console.log('📊 Current Status:');
    console.log(`   Total Users: ${totalUsers}`);
    console.log(`   Users with todayRoiCollected = true: ${usersWithTrueFlag}`);
    console.log(`   Users with todayRoiCollected = false: ${usersWithFalseFlag}\n`);

    // Reset all users' todayRoiCollected flag to false
    console.log('🔄 Resetting todayRoiCollected flag for all users...');
    const resetResult = await UserModel.updateMany(
      {}, 
      { $set: { todayRoiCollected: false } }
    );

    console.log('\n' + '='.repeat(80));
    console.log('✅ RESET COMPLETED SUCCESSFULLY!');
    console.log('='.repeat(80));
    console.log(`📊 Reset Statistics:`);
    console.log(`   Total Users: ${resetResult.matchedCount}`);
    console.log(`   Users Modified: ${resetResult.modifiedCount}`);
    console.log(`   Users Unchanged: ${resetResult.matchedCount - resetResult.modifiedCount}`);
    console.log('='.repeat(80));

    // Verify the reset
    const afterResetTrue = await UserModel.countDocuments({ todayRoiCollected: true });
    const afterResetFalse = await UserModel.countDocuments({ todayRoiCollected: false });

    console.log('\n🔍 Verification:');
    console.log(`   Users with todayRoiCollected = true: ${afterResetTrue}`);
    console.log(`   Users with todayRoiCollected = false: ${afterResetFalse}`);

    if (afterResetTrue === 0 && afterResetFalse === totalUsers) {
      console.log('\n✅ Verification Passed: All users have todayRoiCollected = false');
    } else {
      console.log('\n⚠️  Warning: Verification shows unexpected results');
    }

    console.log('\n' + '='.repeat(80));
    console.log(`📅 Reset completed at: ${getISTTime()}`);
    console.log('='.repeat(80) + '\n');

  } catch (error) {
    console.error('\n❌ ERROR: Failed to reset daily income');
    console.error('Error Details:', error.message);
    console.error('Stack Trace:', error.stack);
    process.exit(1);
  } finally {
    // Close database connection
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.close();
      console.log('🔌 Database connection closed');
    }
    process.exit(0);
  }
};

// Run the script
if (require.main === module) {
  manualResetDailyIncome();
}

module.exports = manualResetDailyIncome;

