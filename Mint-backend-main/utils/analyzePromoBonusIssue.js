const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { CommissionIncome } = require('../models/commission.model');
const { UserModel } = require('../models/user.model');
const { TransactionModel } = require('../models/transaction.model');

/**
 * Analyze why promotion bonus is not generating for user 55763504
 */
async function analyzePromoBonusIssue(userIdString) {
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
    console.log(`📊 PROMOTION BONUS ISSUE ANALYSIS FOR USER: ${userIdString}`);
    console.log('='.repeat(80));
    
    console.log(`\n👤 User: ${user.username} (${user.id})`);
    console.log(`   Investment: $${user.investment || 0}`);
    console.log(`   Active: ${user.active?.isActive ? 'Yes' : 'No'}`);

    // Get all direct partners
    const directPartners = await UserModel.find({ sponsor: user._id });
    console.log(`\n👥 Direct Partners: ${directPartners.length} total`);

    let activeWithTopup = 0;
    let activeWithTradeProfit = 0;
    let promoBonusGenerated = 0;

    for (const partner of directPartners) {
      const isActive = partner.active?.isActive && !partner.active?.isBlocked;
      
      // Check if partner has topup
      const topups = await TransactionModel.find({
        user: partner._id,
        type: "Deposit",
        status: "Completed"
      });

      // Check if partner has trade profit
      const tradeProfit = await CommissionIncome.findOne({
        user: partner._id,
        type: "Trading Profit Income",
        status: "Completed"
      });

      // Check if promotion bonus was generated for this user from this partner
      const promoBonus = await CommissionIncome.findOne({
        user: user._id,
        fromUser: partner._id,
        type: "Referral Income",
        status: "Completed"
      });

      console.log(`\n📋 Partner: ${partner.username} (${partner.id})`);
      console.log(`   Active: ${isActive ? '✅ Yes' : '❌ No'}`);
      console.log(`   Topups: ${topups.length > 0 ? `✅ Yes (${topups.length})` : '❌ No'}`);
      if (topups.length > 0) {
        const totalTopup = topups.reduce((sum, t) => sum + (Number(t.investment) || 0), 0);
        console.log(`   Total Topup Amount: $${totalTopup.toFixed(2)}`);
        topups.forEach((t, i) => {
          console.log(`     ${i + 1}. $${t.investment} on ${t.createdAt}`);
        });
      }
      console.log(`   Trade Profit: ${tradeProfit ? `✅ Yes ($${tradeProfit.income})` : '❌ No'}`);
      console.log(`   Promotion Bonus Generated: ${promoBonus ? `✅ Yes ($${promoBonus.income}, Level ${promoBonus.level})` : '❌ No'}`);

      if (isActive && topups.length > 0) {
        activeWithTopup++;
        if (tradeProfit) {
          activeWithTradeProfit++;
          if (promoBonus) {
            promoBonusGenerated++;
          } else {
            console.log(`   ⚠️  ISSUE: Has topup + trade profit but NO promotion bonus generated!`);
          }
        } else {
          console.log(`   ⚠️  ISSUE: Has topup but NO trade profit (required for promotion bonus)`);
        }
      }
    }

    console.log(`\n` + '='.repeat(80));
    console.log(`📊 SUMMARY`);
    console.log('='.repeat(80));
    console.log(`Total Direct Partners: ${directPartners.length}`);
    console.log(`Active Partners with Topup: ${activeWithTopup}`);
    console.log(`Active Partners with Topup + Trade Profit: ${activeWithTradeProfit}`);
    console.log(`Promotion Bonus Generated: ${promoBonusGenerated}`);

    if (activeWithTopup > promoBonusGenerated) {
      console.log(`\n❌ ISSUE FOUND:`);
      console.log(`   ${activeWithTopup - activeWithTradeProfit} partners have topup but no trade profit`);
      console.log(`   ${activeWithTradeProfit - promoBonusGenerated} partners have topup + trade profit but no promotion bonus generated`);
    }

    // Check user's level unlocking
    const activeDirects = directPartners.filter(p => p.active?.isActive && !p.active?.isBlocked).length;
    const unlockedDirects = Math.min(activeDirects, 9);
    const maxUnlockedLevel = unlockedDirects * 2;
    
    console.log(`\n📊 Level Unlocking:`);
    console.log(`   Active Directs: ${activeDirects}`);
    console.log(`   Unlocked Levels: ${maxUnlockedLevel}`);
    console.log(`   Promotion Bonus Level: Level 1 (direct referral)`);
    console.log(`   Can Generate Level 1: ${maxUnlockedLevel >= 1 ? '✅ Yes' : '❌ No'}`);

    await mongoose.disconnect();
  } catch (error) {
    console.error('❌ Error:', error);
    await mongoose.disconnect();
    process.exit(1);
  }
}

if (require.main === module) {
  const userId = process.argv[2] || "55763504";
  console.log(`🚀 Analyzing Promotion Bonus Issue for User: ${userId}\n`);
  analyzePromoBonusIssue(userId)
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}

module.exports = { analyzePromoBonusIssue };



