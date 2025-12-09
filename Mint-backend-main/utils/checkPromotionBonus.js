const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { CommissionIncome } = require('../models/commission.model');
const { UserModel } = require('../models/user.model');
const { IncomeModel } = require('../models/income.model');

/**
 * Script to check why promotion bonus is not generating for a specific user
 */
async function checkPromotionBonus(userIdString) {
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
    console.log(`📊 PROMOTION BONUS DIAGNOSIS FOR USER: ${userIdString}`);
    console.log('='.repeat(80));
    
    console.log(`\n👤 User Details:`);
    console.log(`   ID: ${user.id}`);
    console.log(`   Username: ${user.username}`);
    console.log(`   Email: ${user.email}`);
    console.log(`   Mobile: ${user.mobile}`);
    console.log(`   Investment: $${user.investment || 0}`);
    console.log(`   Active: ${user.active?.isActive ? 'Yes' : 'No'}`);
    console.log(`   Verified: ${user.active?.isVerified ? 'Yes' : 'No'}`);
    console.log(`   Blocked: ${user.active?.isBlocked ? 'Yes' : 'No'}`);

    // Check if user has sponsor
    if (!user.sponsor) {
      console.log(`\n❌ ISSUE FOUND: User has NO SPONSOR`);
      console.log(`   Promotion bonus requires a sponsor to generate`);
      await mongoose.disconnect();
      return;
    }

    const sponsor = await UserModel.findById(user.sponsor);
    if (!sponsor) {
      console.log(`\n❌ ISSUE FOUND: Sponsor not found in database`);
      await mongoose.disconnect();
      return;
    }

    console.log(`\n👥 Sponsor Details:`);
    console.log(`   Sponsor ID: ${sponsor.id}`);
    console.log(`   Sponsor Username: ${sponsor.username}`);
    console.log(`   Sponsor Active: ${sponsor.active?.isActive ? 'Yes' : 'No'}`);
    console.log(`   Sponsor Blocked: ${sponsor.active?.isBlocked ? 'Yes' : 'No'}`);

    // Check if user has trade profit (REQUIRED for promotion bonus)
    const userTradingProfit = await CommissionIncome.findOne({
      user: user._id,
      type: "Trading Profit Income",
      status: "Completed"
    });

    console.log(`\n💰 Trade Profit Check:`);
    if (!userTradingProfit) {
      console.log(`   ❌ ISSUE FOUND: User has NO Trading Profit Income`);
      console.log(`   Promotion bonus only generates if user has trade profit`);
      console.log(`   This is the main reason why promotion bonus is not generating!`);
    } else {
      console.log(`   ✅ User has Trading Profit Income`);
      console.log(`   First Trade Profit: $${userTradingProfit.income} (Created: ${userTradingProfit.createdAt})`);
    }

    // Get all trading profit records
    const allTradingProfits = await CommissionIncome.find({
      user: user._id,
      type: "Trading Profit Income",
      status: "Completed"
    }).sort({ createdAt: 1 });

    console.log(`   Total Trading Profit Records: ${allTradingProfits.length}`);
    if (allTradingProfits.length > 0) {
      const totalTradingProfit = allTradingProfits.reduce((sum, tp) => sum + (Number(tp.income) || 0), 0);
      console.log(`   Total Trading Profit Amount: $${totalTradingProfit.toFixed(2)}`);
    }

    // Check existing promotion bonus records
    const existingPromoBonus = await CommissionIncome.find({
      fromUser: user._id,
      type: "Referral Income",
      status: "Completed"
    }).populate('user', 'id username');

    console.log(`\n🎁 Promotion Bonus Records:`);
    if (existingPromoBonus.length === 0) {
      console.log(`   ❌ No Promotion Bonus records found`);
    } else {
      console.log(`   ✅ Found ${existingPromoBonus.length} Promotion Bonus records:`);
      existingPromoBonus.forEach((pb, index) => {
        console.log(`   ${index + 1}. Level ${pb.level}: $${pb.income} → ${pb.user?.username || 'N/A'} (${pb.user?.id || 'N/A'})`);
      });
    }

    // Check user's transactions (topups)
    const userTransactions = await require('../models/transaction.model').TransactionModel.find({
      user: user._id,
      type: "Deposit",
      status: "Completed"
    }).sort({ createdAt: 1 });

    console.log(`\n💳 User Transactions (Topups):`);
    if (userTransactions.length === 0) {
      console.log(`   ❌ No topup transactions found`);
      console.log(`   Promotion bonus generates on every topup (if trade profit exists)`);
    } else {
      console.log(`   ✅ Found ${userTransactions.length} topup transaction(s):`);
      userTransactions.forEach((txn, index) => {
        console.log(`   ${index + 1}. Amount: $${txn.investment}, Date: ${txn.createdAt}`);
      });
    }

    // Check sponsor's level structure
    console.log(`\n📊 Sponsor Level Structure Check:`);
    let currentUser = sponsor;
    let level = 0;
    const maxLevels = 18;
    
    while (currentUser && level < maxLevels) {
      const sponsorForLevel = await UserModel.findById(currentUser.sponsor);
      if (!sponsorForLevel) break;
      
      level++;
      
      // Check if this level should get promotion bonus (level >= 3, i.e., level index >= 2)
      if (level >= 3) {
        const levelIncome = await CommissionIncome.findOne({
          user: sponsorForLevel._id,
          fromUser: user._id,
          type: "Referral Income",
          level: level,
          status: "Completed"
        });
        
        if (levelIncome) {
          console.log(`   ✅ Level ${level}: ${sponsorForLevel.username} (${sponsorForLevel.id}) - Has promotion bonus: $${levelIncome.income}`);
        } else {
          console.log(`   ❌ Level ${level}: ${sponsorForLevel.username} (${sponsorForLevel.id}) - NO promotion bonus`);
        }
      } else {
        console.log(`   ⏭️  Level ${level}: ${sponsorForLevel.username} (${sponsorForLevel.id}) - Skipped (below level 3)`);
      }
      
      currentUser = sponsorForLevel;
    }

    // Summary
    console.log(`\n` + '='.repeat(80));
    console.log(`📋 SUMMARY`);
    console.log('='.repeat(80));
    
    const issues = [];
    if (!user.sponsor) {
      issues.push("❌ User has no sponsor");
    }
    if (!userTradingProfit) {
      issues.push("❌ User has no Trading Profit Income (REQUIRED for promotion bonus)");
    }
    if (userTransactions.length === 0) {
      issues.push("❌ User has no topup transactions");
    }
    if (!sponsor.active?.isActive) {
      issues.push("❌ Sponsor is not active");
    }
    if (sponsor.active?.isBlocked) {
      issues.push("❌ Sponsor is blocked");
    }

    if (issues.length === 0) {
      console.log(`✅ All checks passed! Promotion bonus should generate.`);
      console.log(`\n💡 Possible reasons if still not generating:`);
      console.log(`   1. Cron job hasn't run yet (runs daily at 12:00 AM)`);
      console.log(`   2. Promotion bonus already generated (check existing records above)`);
      console.log(`   3. Level restrictions (only level 3+ get promotion bonus)`);
    } else {
      console.log(`❌ Issues Found:`);
      issues.forEach((issue, index) => {
        console.log(`   ${index + 1}. ${issue}`);
      });
    }

    console.log(`\n✅ Diagnosis completed!`);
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
  console.log(`🚀 Starting Promotion Bonus Diagnosis for User: ${userId}\n`);
  checkPromotionBonus(userId)
    .then(() => {
      console.log('\n✅ Script finished successfully');
      process.exit(0);
    })
    .catch((error) => {
      console.error('\n❌ Script failed:', error);
      process.exit(1);
    });
}

module.exports = { checkPromotionBonus };



