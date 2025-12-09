const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { CommissionIncome } = require('../models/commission.model');
const { UserModel } = require('../models/user.model');
const { IncomeModel } = require('../models/income.model');

/**
 * Script to fix trading profit percentage from 0.26% to 1% for records created on 15/11/25
 * This updates all Trading Profit Income records that were generated with 0.26% to 1%
 */
async function fixTradingProfitPercentage() {
  try {
    // Connect to database
    await mongoose.connect(process.env.DATABASE_URL);
    console.log('✅ Connected to database\n');

    // Set date range for 15/11/25 (November 15, 2025)
    const targetDate = new Date('2025-11-15');
    const startOfDay = new Date(targetDate);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(targetDate);
    endOfDay.setHours(23, 59, 59, 999);

    console.log('📅 Target Date: 15/11/2025');
    console.log(`   From: ${startOfDay.toISOString()}`);
    console.log(`   To: ${endOfDay.toISOString()}\n`);

    // Find all Trading Profit Income records created on 15/11/25 with percentage 0.26
    const tradingProfits = await CommissionIncome.find({
      type: "Trading Profit Income",
      percentage: 0.26,
      createdAt: {
        $gte: startOfDay,
        $lte: endOfDay
      },
      status: "Completed"
    }).populate('user', 'id username investment');

    console.log(`📊 Found ${tradingProfits.length} Trading Profit records with 0.26% on 15/11/25\n`);

    if (tradingProfits.length === 0) {
      console.log('✅ No records found to update. Exiting...');
      await mongoose.disconnect();
      return;
    }

    let updatedCount = 0;
    let totalIncomeDifference = 0;
    const errors = [];

    // Process each record
    for (const profit of tradingProfits) {
      try {
        const user = profit.user;
        if (!user) {
          console.log(`⚠️  Skipping record ${profit.id} - User not found`);
          continue;
        }

        const oldIncome = Number(profit.income) || 0;
        const oldPercentage = Number(profit.percentage) || 0;
        const investment = Number(profit.amount) || Number(user.investment) || 0;

        // Calculate new income with 1% (instead of 0.26%)
        const newPercentage = 1;
        const newIncome = (investment * newPercentage) / 100;

        // Calculate difference
        const incomeDifference = newIncome - oldIncome;

        console.log(`\n📝 Processing Record: ${profit.id}`);
        console.log(`   User: ${user.id} (${user.username})`);
        console.log(`   Investment: $${investment}`);
        console.log(`   Old: ${oldPercentage}% = $${oldIncome.toFixed(2)}`);
        console.log(`   New: ${newPercentage}% = $${newIncome.toFixed(2)}`);
        console.log(`   Difference: $${incomeDifference.toFixed(2)}`);

        // Update the commission income record
        profit.percentage = newPercentage;
        profit.income = newIncome;
        await profit.save();

        // Update user's income details
        const incomeDetails = await IncomeModel.findById(user.incomeDetails);
        if (incomeDetails) {
          // Adjust income totals
          const oldTotalIncome = Number(incomeDetails.income.totalIncome) || 0;
          const oldCurrentIncome = Number(incomeDetails.income.currentIncome) || 0;

          // Remove old income and add new income
          incomeDetails.income.totalIncome = oldTotalIncome - oldIncome + newIncome;
          incomeDetails.income.currentIncome = oldCurrentIncome - oldIncome + newIncome;

          await incomeDetails.save();
          console.log(`   ✅ Updated income details for user ${user.id}`);
        } else {
          console.log(`   ⚠️  Income details not found for user ${user.id}`);
        }

        updatedCount++;
        totalIncomeDifference += incomeDifference;

        console.log(`   ✅ Record ${profit.id} updated successfully`);

      } catch (error) {
        const errorMsg = `Error updating record ${profit.id}: ${error.message}`;
        console.error(`   ❌ ${errorMsg}`);
        errors.push(errorMsg);
      }
    }

    // Summary
    console.log('\n' + '='.repeat(80));
    console.log('📊 SUMMARY');
    console.log('='.repeat(80));
    console.log(`Total records found: ${tradingProfits.length}`);
    console.log(`Successfully updated: ${updatedCount}`);
    console.log(`Failed: ${errors.length}`);
    console.log(`Total income difference: $${totalIncomeDifference.toFixed(2)}`);
    
    if (errors.length > 0) {
      console.log('\n❌ Errors:');
      errors.forEach((error, index) => {
        console.log(`   ${index + 1}. ${error}`);
      });
    }

    console.log('\n✅ Script completed!');
    await mongoose.disconnect();
    console.log('✅ Disconnected from database');

  } catch (error) {
    console.error('❌ Script error:', error);
    await mongoose.disconnect();
    process.exit(1);
  }
}

// Run the script
if (require.main === module) {
  console.log('🚀 Starting Trading Profit Percentage Fix Script...\n');
  fixTradingProfitPercentage()
    .then(() => {
      console.log('\n✅ Script finished successfully');
      process.exit(0);
    })
    .catch((error) => {
      console.error('\n❌ Script failed:', error);
      process.exit(1);
    });
}

module.exports = { fixTradingProfitPercentage };



