const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { UserModel } = require('../models/user.model');
const { CommissionIncome } = require('../models/commission.model');

/**
 * Script to check full sponsor chain and their directs for promotion bonus eligibility
 */
async function checkFullSponsorChain(userIdString) {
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
    console.log(`📊 FULL SPONSOR CHAIN ANALYSIS FOR USER: ${userIdString}`);
    console.log('='.repeat(80));
    
    console.log(`\n👤 User: ${user.username} (${user.id})`);
    console.log(`   Investment: $${user.investment || 0}`);
    
    // Check user's own directs
    const userDirects = await UserModel.find({ sponsor: user._id });
    const activeUserDirects = userDirects.filter(d => d.active?.isActive && !d.active?.isBlocked);
    console.log(`\n📋 User's Direct Partners: ${userDirects.length} total, ${activeUserDirects.length} active`);
    userDirects.forEach((direct, index) => {
      const isActive = direct.active?.isActive && !direct.active?.isBlocked;
      console.log(`   ${index + 1}. ${direct.username} (${direct.id}) - ${isActive ? '✅ Active' : '❌ Inactive'}`);
    });

    if (!user.sponsor) {
      console.log(`\n❌ User has no sponsor - cannot generate promotion bonus`);
      await mongoose.disconnect();
      return;
    }

    // Check trade profit
    const userTradingProfit = await CommissionIncome.findOne({
      user: user._id,
      type: "Trading Profit Income",
      status: "Completed"
    });

    console.log(`\n💰 User Trade Profit: ${userTradingProfit ? `✅ Yes ($${userTradingProfit.income})` : '❌ No'}`);

    // Traverse sponsor chain
    console.log(`\n🔗 SPONSOR CHAIN ANALYSIS:`);
    let currentUser = user;
    let level = 0;
    const maxLevels = 18;

    while (currentUser.sponsor && level < maxLevels) {
      level++;
      const sponsor = await UserModel.findById(currentUser.sponsor).populate('partners', 'id username active');
      
      if (!sponsor) break;

      // Count sponsor's active directs
      const sponsorDirects = sponsor.partners || [];
      const activeSponsorDirects = sponsorDirects.filter(p => 
        p.active?.isActive && !p.active?.isBlocked
      );
      const unlockedDirects = Math.min(activeSponsorDirects.length, 9);
      const maxUnlockedLevel = unlockedDirects * 2;

      // Check if promotion bonus should generate for this level
      const shouldGenerate = level >= 3 && level <= maxUnlockedLevel;
      
      // Check existing promotion bonus
      const existingPromo = await CommissionIncome.findOne({
        user: sponsor._id,
        fromUser: user._id,
        type: "Referral Income",
        level: level,
        status: "Completed"
      });

      console.log(`\n📊 Level ${level}: ${sponsor.username} (${sponsor.id})`);
      console.log(`   Active Directs: ${activeSponsorDirects.length}`);
      console.log(`   Unlocked Levels: ${maxUnlockedLevel}`);
      console.log(`   Promotion Bonus Eligible: ${shouldGenerate ? '✅ Yes' : '❌ No'}`);
      if (level < 3) {
        console.log(`   ⏭️  Skipped (below level 3)`);
      } else if (level > maxUnlockedLevel) {
        console.log(`   🔒 Blocked (level ${level} > ${maxUnlockedLevel} unlocked)`);
      }
      console.log(`   Existing Promotion Bonus: ${existingPromo ? `✅ Yes ($${existingPromo.income})` : '❌ No'}`);

      if (shouldGenerate && !existingPromo) {
        console.log(`   ⚠️  MISSING: Should have promotion bonus but doesn't exist!`);
      }

      // Show sponsor's directs
      if (sponsorDirects.length > 0) {
        console.log(`   Direct Partners:`);
        sponsorDirects.forEach((direct, index) => {
          const isActive = direct.active?.isActive && !direct.active?.isBlocked;
          console.log(`      ${index + 1}. ${direct.username} (${direct.id}) - ${isActive ? '✅' : '❌'}`);
        });
      }

      currentUser = sponsor;
    }

    // Summary
    console.log(`\n` + '='.repeat(80));
    console.log(`📋 SUMMARY`);
    console.log('='.repeat(80));
    
    if (!userTradingProfit) {
      console.log(`❌ User has no trade profit - promotion bonus cannot generate`);
    } else {
      console.log(`✅ User has trade profit - promotion bonus can generate`);
    }

    await mongoose.disconnect();
  } catch (error) {
    console.error('❌ Error:', error);
    await mongoose.disconnect();
    process.exit(1);
  }
}

if (require.main === module) {
  const userId = process.argv[2] || "55763504";
  checkFullSponsorChain(userId)
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}

module.exports = { checkFullSponsorChain };



