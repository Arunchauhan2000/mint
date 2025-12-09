const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { TransactionModel } = require('../models/transaction.model');
const { CommissionIncome } = require('../models/commission.model');

/**
 * Check withdrawal calculation for admin panel
 */
async function checkWithdrawalCalculation() {
  try {
    await mongoose.connect(process.env.DATABASE_URL);
    console.log('✅ Connected to database\n');

    console.log('='.repeat(80));
    console.log('📊 WITHDRAWAL CALCULATION ANALYSIS');
    console.log('='.repeat(80));

    // Get all withdrawals grouped by status
    const withdrawalsByStatus = await TransactionModel.aggregate([
      {
        $match: { type: "Withdrawal" }
      },
      {
        $group: {
          _id: "$status",
          count: { $sum: 1 },
          totalAmount: { $sum: "$investment" }
        }
      }
    ]);

    console.log('\n📋 Withdrawals by Status:');
    withdrawalsByStatus.forEach(item => {
      console.log(`   ${item._id || 'No Status'}: ${item.count} withdrawals, Total: ₹${(item.totalAmount || 0).toFixed(2)}`);
    });

    // Get Completed withdrawals (current admin calculation)
    const completedWithdrawals = await TransactionModel.aggregate([
      {
        $match: { 
          type: "Withdrawal",
          status: "Completed"
        }
      },
      {
        $group: {
          _id: null,
          total: { $sum: "$investment" }
        }
      }
    ]);

    const totalCompleted = completedWithdrawals[0]?.total || 0;
    console.log(`\n✅ Current Admin Calculation (Only Completed):`);
    console.log(`   Total Completed Withdrawals: ₹${totalCompleted.toFixed(2)}`);

    // Get Completed + Processing withdrawals (should be used)
    const completedAndProcessing = await TransactionModel.aggregate([
      {
        $match: { 
          type: "Withdrawal",
          status: { $in: ["Completed", "Processing"] }
        }
      },
      {
        $group: {
          _id: null,
          total: { $sum: "$investment" }
        }
      }
    ]);

    const totalCompletedAndProcessing = completedAndProcessing[0]?.total || 0;
    console.log(`\n⚠️  Should Include (Completed + Processing):`);
    console.log(`   Total Completed + Processing: ₹${totalCompletedAndProcessing.toFixed(2)}`);

    // Get only Processing withdrawals
    const processingWithdrawals = await TransactionModel.aggregate([
      {
        $match: { 
          type: "Withdrawal",
          status: "Processing"
        }
      },
      {
        $group: {
          _id: null,
          total: { $sum: "$investment" },
          count: { $sum: 1 }
        }
      }
    ]);

    const totalProcessing = processingWithdrawals[0]?.total || 0;
    const countProcessing = processingWithdrawals[0]?.count || 0;
    console.log(`\n📊 Processing Withdrawals Only:`);
    console.log(`   Count: ${countProcessing}`);
    console.log(`   Total Amount: ₹${totalProcessing.toFixed(2)}`);

    // Calculate difference
    const difference = totalCompletedAndProcessing - totalCompleted;
    console.log(`\n🔍 Analysis:`);
    console.log(`   Difference (Processing amount not included): ₹${difference.toFixed(2)}`);
    
    if (difference > 0) {
      console.log(`\n⚠️  ISSUE FOUND:`);
      console.log(`   Admin panel's "Available to Withdraw" is ₹${difference.toFixed(2)} HIGHER than it should be!`);
      console.log(`   Processing withdrawals (₹${totalProcessing.toFixed(2)}) are NOT being deducted from available balance.`);
      console.log(`\n✅ FIX NEEDED:`);
      console.log(`   Admin panel should include Processing withdrawals in totalWithdraw calculation.`);
    } else {
      console.log(`\n✅ No Processing withdrawals found - calculation is correct.`);
    }

    // Calculate total income for reference
    const totalIncomeAgg = await CommissionIncome.aggregate([
      {
        $match: {
          type: { 
            $in: [
              "Trading Profit Income",
              "Level Income", 
              "Referral Income",
              "Global Archive Reward",
              "Rank Reward"
            ]
          },
          status: "Completed"
        }
      },
      {
        $group: {
          _id: null,
          total: { $sum: "$income" }
        }
      }
    ]);

    const totalIncome = totalIncomeAgg[0]?.total || 0;
    console.log(`\n💰 Total Income (All Types): ₹${totalIncome.toFixed(2)}`);

    // Calculate available balance with current logic (only completed)
    const availableBalanceCurrent = Math.max(0, totalIncome - totalCompleted);
    console.log(`\n📊 Available Balance (Current - Only Completed):`);
    console.log(`   = Total Income - Completed Withdrawals`);
    console.log(`   = ₹${totalIncome.toFixed(2)} - ₹${totalCompleted.toFixed(2)}`);
    console.log(`   = ₹${availableBalanceCurrent.toFixed(2)}`);

    // Calculate available balance with correct logic (completed + processing)
    const availableBalanceCorrect = Math.max(0, totalIncome - totalCompletedAndProcessing);
    console.log(`\n✅ Available Balance (Correct - Completed + Processing):`);
    console.log(`   = Total Income - (Completed + Processing Withdrawals)`);
    console.log(`   = ₹${totalIncome.toFixed(2)} - ₹${totalCompletedAndProcessing.toFixed(2)}`);
    console.log(`   = ₹${availableBalanceCorrect.toFixed(2)}`);

    if (difference > 0) {
      console.log(`\n🔴 IMPACT:`);
      console.log(`   Current Available Balance shows: ₹${availableBalanceCurrent.toFixed(2)}`);
      console.log(`   Should show: ₹${availableBalanceCorrect.toFixed(2)}`);
      console.log(`   Overestimation: ₹${difference.toFixed(2)}`);
    }

    await mongoose.disconnect();
  } catch (error) {
    console.error('❌ Error:', error);
    await mongoose.disconnect();
    process.exit(1);
  }
}

if (require.main === module) {
  console.log(`🚀 Checking Withdrawal Calculation\n`);
  checkWithdrawalCalculation()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}

module.exports = { checkWithdrawalCalculation };

