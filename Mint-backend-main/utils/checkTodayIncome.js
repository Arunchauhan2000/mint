/**
 * Check Today's Income Records Script
 * 
 * This script checks if income records exist for today (IST date)
 * and shows what the dashboard API would return.
 * 
 * Usage: node utils/checkTodayIncome.js
 */

require('dotenv').config({ path: './.env' });
const mongoose = require('mongoose');
const { CommissionIncome } = require('../models/commission.model');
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

// Calculate today's date range in IST (matching dashboard API logic)
const getTodayDateRange = () => {
  const now = new Date();
  const istOffset = 5.5 * 60 * 60 * 1000; // IST is UTC+5:30
  const istNow = new Date(now.getTime() + istOffset);
  
  // Get date components in IST
  const year = istNow.getUTCFullYear();
  const month = istNow.getUTCMonth();
  const day = istNow.getUTCDate();
  
  // Start of today in IST = 00:00 UTC of current IST date
  const startOfDay = new Date(Date.UTC(year, month, day, 0, 0, 0, 0));
  
  // End of today in IST = 23:59:59 UTC of current IST date
  const endOfDay = new Date(Date.UTC(year, month, day, 23, 59, 59, 999));
  
  return { startOfDay, endOfDay, istDate: `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}` };
};

// Main function to check today's income
const checkTodayIncome = async () => {
  try {
    console.log('\n' + '='.repeat(80));
    console.log('📊 CHECKING TODAY\'S INCOME RECORDS');
    console.log('='.repeat(80));
    console.log(`📅 Current IST Time: ${getISTTime()}`);
    console.log('='.repeat(80) + '\n');

    // Connect to database
    console.log('🔌 Connecting to MongoDB...');
    await connectDB();
    console.log('✅ Database connected successfully\n');

    // Get today's date range
    const { startOfDay, endOfDay, istDate } = getTodayDateRange();
    
    console.log('📅 Date Range Calculation:');
    console.log(`   IST Date: ${istDate}`);
    console.log(`   Start of Day (UTC): ${startOfDay.toISOString()}`);
    console.log(`   End of Day (UTC): ${endOfDay.toISOString()}\n`);

    // Check Trading Profit Income
    console.log('🔍 Checking Trading Profit Income...');
    const todayTradingAgg = await CommissionIncome.aggregate([
      { 
        $match: { 
          type: "Trading Profit Income", 
          createdAt: { 
            $gte: startOfDay,
            $lte: endOfDay
          }, 
          status: "Completed" 
        } 
      },
      { 
        $group: { 
          _id: null, 
          total: { 
            $sum: { 
              $ifNull: ["$income", 0] 
            } 
          },
          count: { $sum: 1 }
        } 
      }
    ]);

    const todayTrading = todayTradingAgg[0]?.total || 0;
    const todayTradingCount = todayTradingAgg[0]?.count || 0;

    console.log(`   Today's Trading Profit: $${todayTrading.toFixed(2)}`);
    console.log(`   Records Count: ${todayTradingCount}\n`);

    // Check Level Income (Group Trading Profit)
    console.log('🔍 Checking Level Income (Group Trading Profit)...');
    const todayLevelAgg = await CommissionIncome.aggregate([
      { 
        $match: { 
          type: "Level Income", 
          createdAt: { 
            $gte: startOfDay,
            $lte: endOfDay
          } 
        } 
      },
      { 
        $group: { 
          _id: null, 
          total: { 
            $sum: { 
              $ifNull: ["$income", 0] 
            } 
          },
          count: { $sum: 1 }
        } 
      }
    ]);

    const todayLevel = todayLevelAgg[0]?.total || 0;
    const todayLevelCount = todayLevelAgg[0]?.count || 0;

    console.log(`   Today's Level Income: $${todayLevel.toFixed(2)}`);
    console.log(`   Records Count: ${todayLevelCount}\n`);

    // Check all records in date range (for debugging)
    console.log('🔍 Sample Records in Date Range:');
    const sampleRecords = await CommissionIncome.find({
      createdAt: { 
        $gte: startOfDay,
        $lte: endOfDay
      }
    }).limit(5).sort({ createdAt: -1 }).select('type income createdAt status');

    if (sampleRecords.length > 0) {
      console.log(`   Found ${sampleRecords.length} sample records:`);
      sampleRecords.forEach((record, index) => {
        console.log(`   ${index + 1}. ${record.type}: $${record.income} | Created: ${record.createdAt.toISOString()} | Status: ${record.status}`);
      });
    } else {
      console.log('   ⚠️  No records found in today\'s date range');
    }

    // Check if there are any records created at exactly 00:00 UTC (when cron runs)
    console.log('\n🔍 Checking Records Created at 00:00 UTC (Cron Time)...');
    const cronTimeRecords = await CommissionIncome.find({
      type: "Trading Profit Income",
      createdAt: {
        $gte: startOfDay,
        $lt: new Date(startOfDay.getTime() + 60 * 60 * 1000) // First hour of day
      }
    }).limit(5).select('type income createdAt status user');

    console.log(`   Records in first hour (00:00-01:00 UTC): ${cronTimeRecords.length}`);
    if (cronTimeRecords.length > 0) {
      cronTimeRecords.forEach((record, index) => {
        console.log(`   ${index + 1}. Income: $${record.income} | Created: ${record.createdAt.toISOString()}`);
      });
    }

    // Summary
    console.log('\n' + '='.repeat(80));
    console.log('📊 SUMMARY');
    console.log('='.repeat(80));
    console.log(`   Today's Trading Profit: $${todayTrading.toFixed(2)} (${todayTradingCount} records)`);
    console.log(`   Today's Level Income: $${todayLevel.toFixed(2)} (${todayLevelCount} records)`);
    console.log(`   Total Today's Income: $${(todayTrading + todayLevel).toFixed(2)}`);
    console.log('='.repeat(80) + '\n');

    if (todayTrading === 0 && todayLevel === 0) {
      console.log('⚠️  WARNING: No income records found for today!');
      console.log('   This could mean:');
      console.log('   1. Cron job hasn\'t run yet today (runs at 5:30 AM IST)');
      console.log('   2. No eligible users for today');
      console.log('   3. Date range calculation issue');
    }

  } catch (error) {
    console.error('\n❌ ERROR: Failed to check today\'s income');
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
  checkTodayIncome();
}

module.exports = checkTodayIncome;

