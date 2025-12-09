const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { CommissionIncome } = require('../models/commission.model');
const { UserModel } = require('../models/user.model');
const { TransactionModel } = require('../models/transaction.model');

/**
 * Check promo bonus (Referral Income) for a specific user's topups
 */
async function checkUserPromoBonus(userIdString) {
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
    console.log(`📊 PROMO BONUS CHECK FOR USER: ${userIdString}`);
    console.log('='.repeat(80));
    console.log(`\n👤 User Details:`);
    console.log(`   ID: ${user.id}`);
    console.log(`   Username: ${user.username}`);
    console.log(`   Investment: ₹${user.investment || 0}`);
    console.log(`   Sponsor: ${user.sponsor ? 'Has sponsor' : 'No sponsor'}`);

    // Get all topups
    const topups = await TransactionModel.find({
      user: user._id,
      type: "Deposit",
      status: "Completed"
    }).sort({ createdAt: 1 });

    console.log(`\n💳 Topups Found: ${topups.length}`);

    if (topups.length === 0) {
      console.log(`   ❌ No topups found`);
      await mongoose.disconnect();
      return;
    }

    // Get sponsor chain
    let sponsorChain = [];
    let currentUser = user;
    let level = 0;
    const maxLevels = 3;

    while (currentUser.sponsor && level < maxLevels) {
      const sponsor = await UserModel.findById(currentUser.sponsor);
      if (!sponsor) break;
      sponsorChain.push({
        level: level + 1,
        sponsor: sponsor,
        percentage: [0.03, 0.02, 0.01][level]
      });
      currentUser = sponsor;
      level++;
    }

    console.log(`\n👥 Sponsor Chain (Level 1-3):`);
    sponsorChain.forEach((item, idx) => {
      console.log(`   Level ${item.level} (${(item.percentage * 100)}%): ${item.sponsor.username} (${item.sponsor.id}) - Investment: ₹${item.sponsor.investment || 0}, Active: ${item.sponsor.active.isActive ? 'Yes' : 'No'}`);
    });

    // Check each topup
    for (const topup of topups) {
      const topupAmount = Number(topup.investment);
      const topupDate = topup.createdAt;

      console.log(`\n${'='.repeat(80)}`);
      console.log(`📝 Topup: ₹${topupAmount} on ${topupDate.toISOString()}`);
      console.log('='.repeat(80));

      for (const item of sponsorChain) {
        const sponsor = item.sponsor;
        const expectedBonus = topupAmount * item.percentage;

        // Check if promo bonus exists
        const existingBonus = await CommissionIncome.findOne({
          user: sponsor._id,
          fromUser: user._id,
          type: "Referral Income",
          level: item.level,
          status: "Completed",
          amount: topupAmount
        });

        if (existingBonus) {
          console.log(`\n✅ Level ${item.level} (${(item.percentage * 100)}%):`);
          console.log(`   Sponsor: ${sponsor.username} (${sponsor.id})`);
          console.log(`   Expected: ₹${expectedBonus.toFixed(2)}`);
          console.log(`   Received: ₹${existingBonus.income.toFixed(2)}`);
          console.log(`   Status: ✅ BONUS RECEIVED`);
          console.log(`   Date: ${existingBonus.createdAt.toISOString()}`);
        } else {
          // Check why it's missing
          console.log(`\n❌ Level ${item.level} (${(item.percentage * 100)}%):`);
          console.log(`   Sponsor: ${sponsor.username} (${sponsor.id})`);
          console.log(`   Expected: ₹${expectedBonus.toFixed(2)}`);
          console.log(`   Received: ₹0.00`);
          console.log(`   Status: ❌ BONUS NOT RECEIVED`);

          // Check reasons
          let reasons = [];
          if (sponsor.active.isBlocked) {
            reasons.push('Sponsor is blocked');
          }
          if (!sponsor.active.isActive) {
            reasons.push('Sponsor is not active');
          }

          // Check 5x limit
          const { IncomeModel } = require('../models/income.model');
          const sponsorIncomeDetails = await IncomeModel.findById(sponsor.incomeDetails);
          if (sponsorIncomeDetails) {
            const totalInvestment = sponsor.investment || 0;
            const maxOverallIncome = totalInvestment * 5;
            const currentTotalIncome = sponsorIncomeDetails.income.totalIncome || 0;
            const remainingOverallLimit = maxOverallIncome - currentTotalIncome;

            if (remainingOverallLimit <= 0) {
              reasons.push(`5x income limit reached (Investment: ₹${totalInvestment}, Income: ₹${currentTotalIncome.toFixed(2)})`);
            } else if (remainingOverallLimit < expectedBonus) {
              reasons.push(`5x income limit would be exceeded (Remaining: ₹${remainingOverallLimit.toFixed(2)}, Expected: ₹${expectedBonus.toFixed(2)})`);
            }
          } else {
            reasons.push('Sponsor income details not found');
          }

          if (reasons.length > 0) {
            console.log(`   Reasons: ${reasons.join('; ')}`);
          } else {
            console.log(`   Reason: Promo bonus was not generated (possible bug)`);
          }
        }
      }
    }

    // Summary
    console.log(`\n${'='.repeat(80)}`);
    console.log(`📊 SUMMARY`);
    console.log('='.repeat(80));

    let totalTopups = topups.length;
    let totalExpectedBonuses = 0;
    let totalReceivedBonuses = 0;
    let missingBonuses = 0;

    for (const topup of topups) {
      const topupAmount = Number(topup.investment);
      for (const item of sponsorChain) {
        const expectedBonus = topupAmount * item.percentage;
        totalExpectedBonuses++;

        const existingBonus = await CommissionIncome.findOne({
          user: item.sponsor._id,
          fromUser: user._id,
          type: "Referral Income",
          level: item.level,
          status: "Completed",
          amount: topupAmount
        });

        if (existingBonus) {
          totalReceivedBonuses++;
        } else {
          missingBonuses++;
        }
      }
    }

    console.log(`Total Topups: ${totalTopups}`);
    console.log(`Total Expected Bonuses: ${totalExpectedBonuses}`);
    console.log(`Total Received Bonuses: ${totalReceivedBonuses}`);
    console.log(`Missing Bonuses: ${missingBonuses}`);

    if (missingBonuses > 0) {
      console.log(`\n⚠️  WARNING: ${missingBonuses} promo bonus(es) are missing!`);
    } else {
      console.log(`\n✅ All promo bonuses have been received correctly!`);
    }

    await mongoose.disconnect();
  } catch (error) {
    console.error('❌ Error:', error);
    await mongoose.disconnect();
    process.exit(1);
  }
}

if (require.main === module) {
  const userId = process.argv[2] || "55260487";
  console.log(`🚀 Checking Promo Bonus for User: ${userId}\n`);
  checkUserPromoBonus(userId)
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}

module.exports = { checkUserPromoBonus };


