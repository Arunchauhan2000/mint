/**
 * Check 25 November 2025 Income Records
 * 
 * This script checks if income records exist for 25-11-2025
 * 
 * Usage: node utils/check25NovIncome.js
 */

require('dotenv').config({ path: './.env' });
const mongoose = require('mongoose');
const { CommissionIncome } = require('../models/commission.model');
const { UserModel } = require('../models/user.model');
const connectDB = require('./config.db');

// Main function
const check25NovIncome = async () => {
  try {
    console.log('\n' + '='.repeat(80));
    console.log('📊 CHECKING 25 NOVEMBER 2025 INCOME RECORDS');
    console.log('='.repeat(80) + '\n');

    // Connect to database
    console.log('🔌 Connecting to MongoDB...');
    await connectDB();
    console.log('✅ Database connected successfully\n');

    // 25 November 2025 date range
    // Cron runs at 5:30 AM IST = 00:00 UTC
    // So 25 Nov IST records should have createdAt = 00:00 UTC on 25 Nov
    const startOf25Nov = new Date(Date.UTC(2025, 10, 25, 0, 0, 0, 0)); // Nov = month 10 (0-indexed)
    const endOf25Nov = new Date(Date.UTC(2025, 10, 25, 23, 59, 59, 999));

    console.log('📅 Date Range for 25 November 2025:');
    console.log(`   Start (UTC): ${startOf25Nov.toISOString()}`);
    console.log(`   End (UTC): ${endOf25Nov.toISOString()}\n`);

    // Check Trading Profit Income
    console.log('🔍 Checking Trading Profit Income for 25 Nov...');
    const trading25Nov = await CommissionIncome.find({
      type: "Trading Profit Income",
      createdAt: {
        $gte: startOf25Nov,
        $lte: endOf25Nov
      },
      status: "Completed"
    }).populate('user', 'id username investment').sort({ createdAt: 1 });

    const totalTrading25Nov = trading25Nov.reduce((sum, record) => sum + (record.income || 0), 0);
    console.log(`   Records Found: ${trading25Nov.length}`);
    console.log(`   Total Amount: $${totalTrading25Nov.toFixed(2)}\n`);

    if (trading25Nov.length > 0) {
      console.log('   Sample Records:');
      trading25Nov.slice(0, 5).forEach((record, index) => {
        console.log(`   ${index + 1}. User: ${record.user?.username || record.user?.id || 'Unknown'} | Income: $${record.income} | Created: ${record.createdAt.toISOString()}`);
      });
      if (trading25Nov.length > 5) {
        console.log(`   ... and ${trading25Nov.length - 5} more records`);
      }
    } else {
      console.log('   ⚠️  No Trading Profit records found for 25 Nov!\n');
    }

    // Check Level Income
    console.log('🔍 Checking Level Income (Group Trading) for 25 Nov...');
    const level25Nov = await CommissionIncome.find({
      type: "Level Income",
      createdAt: {
        $gte: startOf25Nov,
        $lte: endOf25Nov
      }
    }).populate('user fromUser', 'id username').sort({ createdAt: 1 });

    const totalLevel25Nov = level25Nov.reduce((sum, record) => sum + (record.income || 0), 0);
    console.log(`   Records Found: ${level25Nov.length}`);
    console.log(`   Total Amount: $${totalLevel25Nov.toFixed(2)}\n`);

    if (level25Nov.length > 0) {
      console.log('   Sample Records:');
      level25Nov.slice(0, 5).forEach((record, index) => {
        console.log(`   ${index + 1}. User: ${record.user?.username || record.user?.id || 'Unknown'} | Income: $${record.income} | Level: ${record.level || 'N/A'} | Created: ${record.createdAt.toISOString()}`);
      });
      if (level25Nov.length > 5) {
        console.log(`   ... and ${level25Nov.length - 5} more records`);
      }
    } else {
      console.log('   ⚠️  No Level Income records found for 25 Nov!\n');
    }

    // Check users who should have received income
    console.log('🔍 Checking Eligible Users for 25 Nov...');
    const eligibleUsers = await UserModel.find({
      investment: { $gte: 10 },
      'active.isActive': true,
      'active.isVerified': true,
      'active.isBlocked': false
    }).select('id username investment active.activeDate todayRoiCollected');

    console.log(`   Total Eligible Users: ${eligibleUsers.length}\n`);

    // Check if users have todayRoiCollected flag
    const usersWithTrueFlag = eligibleUsers.filter(u => u.todayRoiCollected === true).length;
    const usersWithFalseFlag = eligibleUsers.filter(u => u.todayRoiCollected === false).length;
    console.log(`   Users with todayRoiCollected = true: ${usersWithTrueFlag}`);
    console.log(`   Users with todayRoiCollected = false: ${usersWithFalseFlag}\n`);

    // Summary
    console.log('='.repeat(80));
    console.log('📊 SUMMARY FOR 25 NOVEMBER 2025');
    console.log('='.repeat(80));
    console.log(`   Trading Profit Records: ${trading25Nov.length}`);
    console.log(`   Trading Profit Total: $${totalTrading25Nov.toFixed(2)}`);
    console.log(`   Level Income Records: ${level25Nov.length}`);
    console.log(`   Level Income Total: $${totalLevel25Nov.toFixed(2)}`);
    console.log(`   Total Income for 25 Nov: $${(totalTrading25Nov + totalLevel25Nov).toFixed(2)}`);
    console.log(`   Eligible Users: ${eligibleUsers.length}`);
    console.log('='.repeat(80) + '\n');

    if (trading25Nov.length === 0 && level25Nov.length === 0) {
      console.log('⚠️  ISSUE DETECTED: No income records found for 25 November 2025!');
      console.log('   Possible reasons:');
      console.log('   1. Cron job did not run on 25 Nov at 5:30 AM IST');
      console.log('   2. All users already had todayRoiCollected = true (reset didn\'t happen)');
      console.log('   3. No eligible users on 25 Nov');
      console.log('   4. Database issue');
    }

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
  check25NovIncome();
}

module.exports = check25NovIncome;

