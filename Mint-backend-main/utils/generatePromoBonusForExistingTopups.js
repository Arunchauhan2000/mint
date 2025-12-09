const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { CommissionIncome } = require('../models/commission.model');
const { UserModel } = require('../models/user.model');
const { TransactionModel } = require('../models/transaction.model');
const { levelIncomeCalculate } = require('../utils/levelIncome.calculation');

/**
 * Script to generate promotion bonus for existing topups that didn't get promotion bonus
 * This is for Level 1 (direct referral) which should generate immediately on topup
 */
async function generatePromoBonusForExistingTopups(userIdString) {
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
    console.log(`🎁 GENERATING PROMOTION BONUS FOR EXISTING TOPUPS - USER: ${userIdString}`);
    console.log('='.repeat(80));
    
    console.log(`\n👤 User: ${user.username} (${user.id})`);

    // Get all direct partners
    const directPartners = await UserModel.find({ sponsor: user._id });
    console.log(`\n👥 Direct Partners: ${directPartners.length} total`);

    let generatedCount = 0;

    for (const partner of directPartners) {
      const isActive = partner.active?.isActive && !partner.active?.isBlocked;
      
      if (!isActive) {
        console.log(`\n⏭️  Skipping ${partner.username} (${partner.id}) - Not active`);
        continue;
      }

      // Get all topups for this partner
      const topups = await TransactionModel.find({
        user: partner._id,
        type: "Deposit",
        status: "Completed"
      }).sort({ createdAt: 1 });

      if (topups.length === 0) {
        console.log(`\n⏭️  Skipping ${partner.username} (${partner.id}) - No topups`);
        continue;
      }

      console.log(`\n📋 Processing Partner: ${partner.username} (${partner.id})`);
      console.log(`   Topups: ${topups.length}`);

      // Check if Level 1 promotion bonus already exists
      const existingPromoBonus = await CommissionIncome.findOne({
        user: user._id,
        fromUser: partner._id,
        type: "Referral Income",
        level: 1,
        status: "Completed"
      });

      if (existingPromoBonus) {
        console.log(`   ✅ Level 1 promotion bonus already exists: $${existingPromoBonus.income}`);
        continue;
      }

      // Generate promotion bonus for each topup
      for (const topup of topups) {
        try {
          const topupAmount = Number(topup.investment);
          console.log(`   📝 Processing topup: $${topupAmount} (${topup.createdAt})`);

          // Generate promotion bonus - Only Level 1, 2, 3 get promo bonus
          await levelIncomeCalculate({
            userId: partner._id,
            amount: topupAmount,
            levelPercentages: [0.03, 0.02, 0.01], // Only 3 levels - Level 1: 3%, Level 2: 2%, Level 3: 1%
            levelActive: false, // false = Promotion Bonus (Referral Income)
          });

          generatedCount++;
          console.log(`   ✅ Promotion bonus generated for topup: $${topupAmount}`);
        } catch (error) {
          console.error(`   ❌ Error generating promotion bonus for topup ${topup._id}:`, error.message);
        }
      }
    }

    // Verify new promotion bonus records
    const newPromoBonus = await CommissionIncome.find({
      user: user._id,
      type: "Referral Income",
      level: 1,
      status: "Completed"
    }).populate('fromUser', 'id username').sort({ createdAt: -1 });

    console.log(`\n` + '='.repeat(80));
    console.log(`📊 FINAL RESULTS`);
    console.log('='.repeat(80));
    console.log(`Total Level 1 Promotion Bonus Records: ${newPromoBonus.length}`);
    
    if (newPromoBonus.length > 0) {
      const total = newPromoBonus.reduce((sum, pb) => sum + (Number(pb.income) || 0), 0);
      console.log(`Total Promotion Bonus Amount: $${total.toFixed(2)}`);
      console.log(`\n📋 Promotion Bonus Records:`);
      newPromoBonus.forEach((pb, index) => {
        console.log(`   ${index + 1}. $${pb.income} from ${pb.fromUser?.username || 'N/A'} (${pb.fromUser?.id || 'N/A'}) - ${pb.createdAt}`);
      });
    }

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
  console.log(`🚀 Generating Promotion Bonus for Existing Topups - User: ${userId}\n`);
  generatePromoBonusForExistingTopups(userId)
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}

module.exports = { generatePromoBonusForExistingTopups };

