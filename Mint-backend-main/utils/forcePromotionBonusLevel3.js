const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { CommissionIncome } = require('../models/commission.model');
const { UserModel } = require('../models/user.model');
const { IncomeModel } = require('../models/income.model');
const { TransactionModel } = require('../models/transaction.model');

/**
 * Script to force generate promotion bonus for level 3, bypassing level unlocking restrictions
 * This is for cases where user has 5 directs but level 3 sponsor only has 1 direct
 */
async function forcePromotionBonusLevel3(userIdString) {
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
    console.log(`🎁 FORCE GENERATING PROMOTION BONUS LEVEL 3 FOR USER: ${userIdString}`);
    console.log('='.repeat(80));
    
    console.log(`\n👤 User: ${user.username} (${user.id})`);
    console.log(`   Investment: $${user.investment || 0}`);

    // Check trade profit
    const userTradingProfit = await CommissionIncome.findOne({
      user: user._id,
      type: "Trading Profit Income",
      status: "Completed"
    });

    if (!userTradingProfit) {
      console.log(`\n❌ ERROR: User has NO Trading Profit Income`);
      console.log(`   Promotion bonus requires trade profit`);
      await mongoose.disconnect();
      return;
    }

    console.log(`\n✅ User has Trade Profit: $${userTradingProfit.income}`);

    // Get topup amount
    const topups = await TransactionModel.find({
      user: user._id,
      type: "Deposit",
      status: "Completed"
    }).sort({ createdAt: 1 });

    if (topups.length === 0) {
      console.log(`\n❌ ERROR: User has no topup transactions`);
      await mongoose.disconnect();
      return;
    }

    const topupAmount = Number(user.investment) || Number(topups[0].investment);
    console.log(`\n💳 Topup Amount: $${topupAmount}`);

    // Traverse to level 3
    if (!user.sponsor) {
      console.log(`\n❌ ERROR: User has no sponsor`);
      await mongoose.disconnect();
      return;
    }

    let currentUser = user;
    let level3Sponsor = null;
    let level = 0;

    // Go to level 3
    for (let i = 0; i < 3; i++) {
      if (!currentUser.sponsor) break;
      const sponsor = await UserModel.findById(currentUser.sponsor);
      if (!sponsor) break;
      level++;
      currentUser = sponsor;
      if (level === 3) {
        level3Sponsor = sponsor;
        break;
      }
    }

    if (!level3Sponsor) {
      console.log(`\n❌ ERROR: Level 3 sponsor not found`);
      await mongoose.disconnect();
      return;
    }

    console.log(`\n👥 Level 3 Sponsor: ${level3Sponsor.username} (${level3Sponsor.id})`);

    // Check if promotion bonus already exists
    const existingPromo = await CommissionIncome.findOne({
      user: level3Sponsor._id,
      fromUser: user._id,
      type: "Referral Income",
      level: 3,
      status: "Completed"
    });

    if (existingPromo) {
      console.log(`\n⚠️  Promotion Bonus already exists for Level 3:`);
      console.log(`   Amount: $${existingPromo.income}`);
      console.log(`   Created: ${existingPromo.createdAt}`);
      await mongoose.disconnect();
      return;
    }

    // Check if sponsor is active
    if (!level3Sponsor.active?.isActive || level3Sponsor.active?.isBlocked) {
      console.log(`\n❌ ERROR: Level 3 sponsor is not active or is blocked`);
      await mongoose.disconnect();
      return;
    }

    // Level 3 percentage (0-indexed level 2 = Level 3)
    const levelPercentages = [0.20, 0.15, 0.10, 0.08, 0.07, 0.06, 0.05, 0.04, 0.03, 0.02, 0.01, 0.01, 0.02, 0.03, 0.03, 0.03, 0.03, 0.04];
    const percentage = levelPercentages[2]; // Level 3 (0-indexed: 2)
    const income = Number(topupAmount * percentage);

    console.log(`\n💰 Promotion Bonus Calculation:`);
    console.log(`   Topup Amount: $${topupAmount}`);
    console.log(`   Level 3 Percentage: ${(percentage * 100).toFixed(2)}%`);
    console.log(`   Promotion Bonus Amount: $${income.toFixed(2)}`);

    // Generate promotion bonus
    const incomeDetails = await IncomeModel.findById(level3Sponsor.incomeDetails);
    if (!incomeDetails) {
      console.log(`\n❌ ERROR: Level 3 sponsor has no income details`);
      await mongoose.disconnect();
      return;
    }

    // Update income details
    const NumberFixed = (a, b) => Number((Number(a) + Number(b)).toFixed(2));
    incomeDetails.referralIncome.income = NumberFixed(incomeDetails.referralIncome.income, income);
    incomeDetails.income.totalIncome = NumberFixed(incomeDetails.income.totalIncome, income);
    incomeDetails.income.currentIncome = NumberFixed(incomeDetails.income.currentIncome, income);

    // Create commission income record
    const generateCustomId = ({ prefix, max, min }) => {
      const random = Math.floor(Math.random() * Math.pow(10, max - min)) + Math.pow(10, min - 1);
      return `${prefix}${random}`;
    };

    const id = generateCustomId({ prefix: 'XPEO-REF', max: 14, min: 14 });
    const newPromoBonus = new CommissionIncome({
      id,
      user: level3Sponsor._id,
      fromUser: user._id,
      level: 3,
      income: income,
      percentage: percentage * 100,
      amount: Number(topupAmount),
      type: "Referral Income",
      status: "Completed"
    });

    incomeDetails.referralIncome.history.push(newPromoBonus._id);
    await newPromoBonus.save();
    await incomeDetails.save();

    console.log(`\n✅ Promotion Bonus Generated Successfully!`);
    console.log(`   Level 3: $${income.toFixed(2)} → ${level3Sponsor.username} (${level3Sponsor.id})`);
    console.log(`   Commission ID: ${id}`);

    await mongoose.disconnect();
    console.log('\n✅ Script completed!');
  } catch (error) {
    console.error('❌ Script error:', error);
    await mongoose.disconnect();
    process.exit(1);
  }
}

if (require.main === module) {
  const userId = process.argv[2] || "55763504";
  console.log(`🚀 Force Generating Promotion Bonus Level 3 for User: ${userId}\n`);
  forcePromotionBonusLevel3(userId)
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}

module.exports = { forcePromotionBonusLevel3 };



