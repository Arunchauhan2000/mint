const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { CommissionIncome } = require('../models/commission.model');
const { UserModel } = require('../models/user.model');
const { IncomeModel } = require('../models/income.model');

/**
 * Script to fix existing promotion bonus records with correct percentages
 * Old: Level 1: 20%, Level 2: 15%, Level 3: 10%
 * New: Level 1: 3%, Level 2: 2%, Level 3: 1%
 */
async function fixExistingPromoBonus(userIdString) {
  try {
    await mongoose.connect(process.env.DATABASE_URL);
    console.log('✅ Connected to database\n');

    const user = await UserModel.findOne({ id: userIdString });
    if (!user) {
      console.log(`❌ User with ID ${userIdString} not found`);
      await mongoose.disconnect();
      return;
    }

    console.log('='.repeat(80));
    console.log(`🔧 FIXING EXISTING PROMOTION BONUS FOR USER: ${userIdString}`);
    console.log('='.repeat(80));
    
    console.log(`\n👤 User: ${user.username} (${user.id})`);

    // New percentages
    const newPercentages = {
      1: 0.03,  // 3%
      2: 0.02,  // 2%
      3: 0.01   // 1%
    };

    // Get all promotion bonus records where this user is the recipient (sponsor)
    const promoBonusRecords = await CommissionIncome.find({
      user: user._id,
      type: "Referral Income",
      status: "Completed",
      level: { $in: [1, 2, 3] } // Only fix Level 1, 2, 3
    }).populate('fromUser', 'id username').sort({ createdAt: 1 });

    console.log(`\n📋 Found ${promoBonusRecords.length} promotion bonus records to fix`);

    if (promoBonusRecords.length === 0) {
      console.log(`\n✅ No promotion bonus records found to fix`);
      await mongoose.disconnect();
      return;
    }

    let fixedCount = 0;
    let totalDifference = 0;
    const incomeDetails = await IncomeModel.findById(user.incomeDetails);

    if (!incomeDetails) {
      console.log(`\n❌ ERROR: User has no income details`);
      await mongoose.disconnect();
      return;
    }

    const NumberFixed = (a, b) => Number((Number(a) + Number(b)).toFixed(2));

    for (const record of promoBonusRecords) {
      try {
        const level = record.level;
        const oldIncome = Number(record.income) || 0;
        const amount = Number(record.amount) || 0;
        
        // Get new percentage for this level
        const newPercentage = newPercentages[level];
        if (!newPercentage) {
          console.log(`\n⏭️  Skipping Level ${level} - Not in fix list (Level 1-3 only)`);
          continue;
        }

        // Calculate new income
        const newIncome = Number(amount * newPercentage);
        const difference = newIncome - oldIncome;

        console.log(`\n📝 Fixing Record: ${record.id}`);
        console.log(`   Level: ${level}`);
        console.log(`   From User: ${record.fromUser?.username || 'N/A'} (${record.fromUser?.id || 'N/A'})`);
        console.log(`   Topup Amount: $${amount}`);
        console.log(`   Old Income: $${oldIncome.toFixed(2)} (Old Percentage: ${(oldIncome / amount * 100).toFixed(2)}%)`);
        console.log(`   New Income: $${newIncome.toFixed(2)} (New Percentage: ${(newPercentage * 100).toFixed(2)}%)`);
        console.log(`   Difference: $${difference.toFixed(2)}`);

        // Update the record
        const oldRecordIncome = record.income;
        record.income = newIncome;
        record.percentage = newPercentage * 100;
        await record.save();

        // Update income details
        const incomeDiff = newIncome - oldRecordIncome;
        incomeDetails.referralIncome.income = NumberFixed(incomeDetails.referralIncome.income, incomeDiff);
        incomeDetails.income.totalIncome = NumberFixed(incomeDetails.income.totalIncome, incomeDiff);
        incomeDetails.income.currentIncome = NumberFixed(incomeDetails.income.currentIncome, incomeDiff);

        fixedCount++;
        totalDifference += difference;

        console.log(`   ✅ Record fixed successfully`);
      } catch (error) {
        console.error(`   ❌ Error fixing record ${record.id}:`, error.message);
      }
    }

    // Save income details
    await incomeDetails.save();

    // Summary
    console.log(`\n` + '='.repeat(80));
    console.log(`📊 SUMMARY`);
    console.log('='.repeat(80));
    console.log(`Total records found: ${promoBonusRecords.length}`);
    console.log(`Successfully fixed: ${fixedCount}`);
    console.log(`Total income difference: $${totalDifference.toFixed(2)}`);

    // Verify final amounts
    const finalPromoBonus = await CommissionIncome.find({
      user: user._id,
      type: "Referral Income",
      status: "Completed",
      level: { $in: [1, 2, 3] }
    });

    const finalTotal = finalPromoBonus.reduce((sum, r) => sum + (Number(r.income) || 0), 0);
    console.log(`\n💰 Final Promotion Bonus Total: $${finalTotal.toFixed(2)}`);
    console.log(`   Updated Income Details:`);
    console.log(`   - Referral Income: $${incomeDetails.referralIncome.income.toFixed(2)}`);
    console.log(`   - Total Income: $${incomeDetails.income.totalIncome.toFixed(2)}`);
    console.log(`   - Current Income: $${incomeDetails.income.currentIncome.toFixed(2)}`);

    console.log(`\n✅ Script completed!`);
    await mongoose.disconnect();
  } catch (error) {
    console.error('❌ Script error:', error);
    await mongoose.disconnect();
    process.exit(1);
  }
}

if (require.main === module) {
  const userId = process.argv[2] || "55763504";
  console.log(`🚀 Fixing Existing Promotion Bonus for User: ${userId}\n`);
  fixExistingPromoBonus(userId)
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}

module.exports = { fixExistingPromoBonus };



