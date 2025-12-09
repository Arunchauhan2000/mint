const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { CommissionIncome } = require('../models/commission.model');
const { UserModel } = require('../models/user.model');
const { TransactionModel } = require('../models/transaction.model');
const { levelIncomeCalculate } = require('../utils/levelIncome.calculation');

/**
 * Script to manually generate promotion bonus for a specific user
 * This is useful when cron didn't process the topup or promotion bonus wasn't generated
 */
async function generatePromotionBonus(userIdString) {
  try {
    // Connect to database
    await mongoose.connect(process.env.DATABASE_URL);
    console.log('✅ Connected to database\n');

    // Find user by custom ID
    const user = await UserModel.findOne({ id: userIdString });
    
    if (!user) {
      console.log(`❌ User with ID ${userIdString} not found`);
      await mongoose.disconnect();
      return;
    }

    console.log('='.repeat(80));
    console.log(`🎁 GENERATING PROMOTION BONUS FOR USER: ${userIdString}`);
    console.log('='.repeat(80));
    
    console.log(`\n👤 User Details:`);
    console.log(`   ID: ${user.id}`);
    console.log(`   Username: ${user.username}`);
    console.log(`   Investment: $${user.investment || 0}`);

    // Check if user has sponsor
    if (!user.sponsor) {
      console.log(`\n❌ ERROR: User has NO SPONSOR`);
      console.log(`   Promotion bonus requires a sponsor to generate`);
      await mongoose.disconnect();
      return;
    }

    const sponsor = await UserModel.findById(user.sponsor);
    console.log(`\n👥 Sponsor: ${sponsor.username} (${sponsor.id})`);

    // ✅ NEW LOGIC: No trade profit requirement - promo bonus generates immediately on topup
    console.log(`\n✅ Promotion bonus generates immediately on topup (no trade profit required)`);

    // Get all topup transactions for this user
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

    console.log(`\n💳 Found ${topups.length} topup transaction(s):`);
    topups.forEach((topup, index) => {
      console.log(`   ${index + 1}. Amount: $${topup.investment}, Date: ${topup.createdAt}`);
    });

    // Check existing promotion bonus records
    const existingPromoBonus = await CommissionIncome.find({
      fromUser: user._id,
      type: "Referral Income",
      status: "Completed"
    }).populate('user', 'id username');

    console.log(`\n📊 Existing Promotion Bonus Records: ${existingPromoBonus.length}`);
    if (existingPromoBonus.length > 0) {
      existingPromoBonus.forEach((pb, index) => {
        console.log(`   ${index + 1}. Level ${pb.level}: $${pb.income} → ${pb.user?.username || 'N/A'} (${pb.user?.id || 'N/A'})`);
      });
    }

    // Generate promotion bonus for each topup
    console.log(`\n🚀 Generating Promotion Bonus...`);
    let generatedCount = 0;
    
    for (const topup of topups) {
      try {
        console.log(`\n📝 Processing topup: $${topup.investment} (${topup.createdAt})`);
        
        // Check if promotion bonus already exists for this topup amount
        // We'll generate for the total investment amount
        const topupAmount = Number(topup.investment);
        
        // Generate promotion bonus - Only Level 1, 2, 3 get promo bonus
        await levelIncomeCalculate({
          userId: user._id,
          amount: topupAmount,
          levelPercentages: [0.03, 0.02, 0.01], // Only 3 levels - Level 1: 3%, Level 2: 2%, Level 3: 1%
          levelActive: false, // false = Promotion Bonus (Referral Income)
        });
        
        generatedCount++;
        console.log(`   ✅ Promotion bonus generated for topup amount: $${topupAmount}`);
      } catch (error) {
        console.error(`   ❌ Error generating promotion bonus for topup ${topup._id}:`, error.message);
      }
    }

    // Verify new promotion bonus records
    const newPromoBonus = await CommissionIncome.find({
      fromUser: user._id,
      type: "Referral Income",
      status: "Completed"
    }).populate('user', 'id username').sort({ createdAt: -1 });

    console.log(`\n` + '='.repeat(80));
    console.log(`📊 FINAL RESULTS`);
    console.log('='.repeat(80));
    console.log(`Total Promotion Bonus Records: ${newPromoBonus.length}`);
    
    if (newPromoBonus.length > existingPromoBonus.length) {
      const newRecords = newPromoBonus.slice(0, newPromoBonus.length - existingPromoBonus.length);
      console.log(`\n✅ New Promotion Bonus Records Generated: ${newRecords.length}`);
      newRecords.forEach((pb, index) => {
        console.log(`   ${index + 1}. Level ${pb.level}: $${pb.income} → ${pb.user?.username || 'N/A'} (${pb.user?.id || 'N/A'})`);
      });
    } else {
      console.log(`\n⚠️  No new promotion bonus records generated`);
      console.log(`   This might mean:`);
      console.log(`   1. Promotion bonus already exists for all topups`);
      console.log(`   2. Level restrictions prevented generation (only level 3+ get promotion bonus)`);
      console.log(`   3. Sponsor level unlocking restrictions`);
    }

    console.log(`\n✅ Script completed!`);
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
  const userId = process.argv[2] || "55763504";
  console.log(`🚀 Starting Promotion Bonus Generation for User: ${userId}\n`);
  generatePromotionBonus(userId)
    .then(() => {
      console.log('\n✅ Script finished successfully');
      process.exit(0);
    })
    .catch((error) => {
      console.error('\n❌ Script failed:', error);
      process.exit(1);
    });
}

module.exports = { generatePromotionBonus };

