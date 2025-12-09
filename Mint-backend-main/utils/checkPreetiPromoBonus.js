const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { CommissionIncome } = require('../models/commission.model');
const { UserModel } = require('../models/user.model');
const { TransactionModel } = require('../models/transaction.model');
const { IncomeModel } = require('../models/income.model');

/**
 * Check promo bonus (Referral Income) for Preeti Singh's topup
 */
async function checkPreetiPromoBonus() {
  try {
    await mongoose.connect(process.env.DATABASE_URL);
    console.log('✅ Connected to database\n');

    // Find Preeti Singh
    const user = await UserModel.findOne({ 
      $or: [
        { username: /preeti/i },
        { username: /Preeti/i }
      ]
    });

    if (!user) {
      console.log(`❌ Preeti Singh not found. Searching all users with "preeti" in name...`);
      const users = await UserModel.find({ 
        username: /preeti/i 
      }).select('id username email');
      
      if (users.length > 0) {
        console.log(`\nFound ${users.length} user(s) with "preeti" in name:`);
        users.forEach(u => {
          console.log(`   - ${u.username} (ID: ${u.id})`);
        });
      }
      await mongoose.disconnect();
      return;
    }

    console.log('='.repeat(80));
    console.log(`📊 PROMO BONUS CHECK FOR PREETI SINGH`);
    console.log('='.repeat(80));
    console.log(`\n👤 User Details:`);
    console.log(`   ID: ${user.id}`);
    console.log(`   Username: ${user.username}`);
    console.log(`   Email: ${user.email || 'N/A'}`);
    console.log(`   Investment: ₹${user.investment || 0}`);
    console.log(`   Sponsor: ${user.sponsor ? 'Has sponsor' : 'No sponsor'}`);
    console.log(`   Active: ${user.active?.isActive ? 'Yes' : 'No'}`);
    console.log(`   Blocked: ${user.active?.isBlocked ? 'Yes' : 'No'}`);

    // Get all topups
    const topups = await TransactionModel.find({
      user: user._id,
      type: "Deposit",
      status: "Completed"
    }).sort({ createdAt: 1 });

    console.log(`\n💳 Total Topups Found: ${topups.length}`);

    // Find ₹500 topup
    const topup500 = topups.find(t => Number(t.investment) === 500);
    
    if (!topup500) {
      console.log(`\n❌ ₹500 topup not found. All topups:`);
      topups.forEach((t, idx) => {
        console.log(`   ${idx + 1}. ₹${t.investment} on ${t.createdAt.toISOString()}`);
      });
      await mongoose.disconnect();
      return;
    }

    const topupAmount = Number(topup500.investment);
    const topupDate = topup500.createdAt;

    console.log(`\n✅ Found ₹500 topup:`);
    console.log(`   Date: ${topupDate.toISOString()}`);
    console.log(`   Transaction ID: ${topup500.id || topup500._id}`);

    // Get sponsor chain
    let sponsorChain = [];
    let currentUser = user;
    let level = 0;
    const maxLevels = 3;
    const promoBonusPercentages = [0.03, 0.02, 0.01]; // Level 1: 3%, Level 2: 2%, Level 3: 1%

    console.log(`\n👥 Building Sponsor Chain...`);

    while (currentUser.sponsor && level < maxLevels) {
      const sponsor = await UserModel.findById(currentUser.sponsor).populate('incomeDetails');
      if (!sponsor) break;
      
      const incomeDetails = sponsor.incomeDetails ? await IncomeModel.findById(sponsor.incomeDetails) : null;
      
      sponsorChain.push({
        level: level + 1,
        sponsor: sponsor,
        percentage: promoBonusPercentages[level],
        expectedBonus: topupAmount * promoBonusPercentages[level],
        incomeDetails: incomeDetails
      });
      
      console.log(`   Level ${level + 1}: ${sponsor.username} (${sponsor.id})`);
      currentUser = sponsor;
      level++;
    }

    if (sponsorChain.length === 0) {
      console.log(`\n❌ No sponsor chain found`);
      await mongoose.disconnect();
      return;
    }

    console.log(`\n${'='.repeat(80)}`);
    console.log(`📝 DETAILED ANALYSIS FOR ₹500 TOPUP`);
    console.log('='.repeat(80));

    for (const item of sponsorChain) {
      const sponsor = item.sponsor;
      const expectedBonus = item.expectedBonus;
      
      console.log(`\n${'-'.repeat(80)}`);
      console.log(`Level ${item.level} (${(item.percentage * 100)}%) - Expected: ₹${expectedBonus.toFixed(2)}`);
      console.log(`Sponsor: ${sponsor.username} (${sponsor.id})`);
      console.log(`Sponsor Investment: ₹${sponsor.investment || 0}`);
      console.log(`Sponsor Active: ${sponsor.active?.isActive ? '✅ Yes' : '❌ No'}`);
      console.log(`Sponsor Blocked: ${sponsor.active?.isBlocked ? '❌ Yes' : '✅ No'}`);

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
        console.log(`\n✅ PROMO BONUS RECEIVED:`);
        console.log(`   Amount: ₹${existingBonus.income.toFixed(2)}`);
        console.log(`   Date: ${existingBonus.createdAt.toISOString()}`);
        console.log(`   Commission ID: ${existingBonus.id || existingBonus._id}`);
      } else {
        console.log(`\n❌ PROMO BONUS NOT RECEIVED`);
        
        // Detailed reason analysis
        console.log(`\n📋 Checking Reasons:`);
        
        const reasons = [];
        
        // Check 1: Sponsor active status
        if (!sponsor.active.isActive) {
          reasons.push(`❌ Sponsor is NOT active`);
        } else {
          console.log(`   ✅ Sponsor is active`);
        }
        
        // Check 2: Sponsor blocked status
        if (sponsor.active.isBlocked) {
          reasons.push(`❌ Sponsor is BLOCKED`);
        } else {
          console.log(`   ✅ Sponsor is not blocked`);
        }
        
        // Check 3: Income details exists
        if (!item.incomeDetails) {
          reasons.push(`❌ Sponsor income details NOT FOUND`);
        } else {
          console.log(`   ✅ Sponsor income details found`);
          
          // Check 4: 5x income limit
          const totalInvestment = sponsor.investment || 0;
          const maxOverallIncome = totalInvestment * 5;
          const currentTotalIncome = item.incomeDetails.income.totalIncome || 0;
          const remainingOverallLimit = maxOverallIncome - currentTotalIncome;
          
          console.log(`   📊 Income Limit Check:`);
          console.log(`      Total Investment: ₹${totalInvestment}`);
          console.log(`      Max Allowed Income (5x): ₹${maxOverallIncome}`);
          console.log(`      Current Total Income: ₹${currentTotalIncome.toFixed(2)}`);
          console.log(`      Remaining Limit: ₹${remainingOverallLimit.toFixed(2)}`);
          console.log(`      Expected Bonus: ₹${expectedBonus.toFixed(2)}`);
          
          if (remainingOverallLimit <= 0) {
            reasons.push(`❌ 5x income limit REACHED (Investment: ₹${totalInvestment}, Income: ₹${currentTotalIncome.toFixed(2)})`);
          } else if (remainingOverallLimit < expectedBonus) {
            reasons.push(`❌ 5x income limit would be EXCEEDED (Remaining: ₹${remainingOverallLimit.toFixed(2)}, Needed: ₹${expectedBonus.toFixed(2)})`);
          } else {
            console.log(`      ✅ Income limit sufficient (Remaining: ₹${remainingOverallLimit.toFixed(2)} >= Needed: ₹${expectedBonus.toFixed(2)})`);
          }
        }
        
        // Check 5: User ROI blocked (should not affect promo bonus)
        if (user.active?.isRoiBlocked) {
          console.log(`   ⚠️  User ROI is blocked (but this shouldn't prevent promo bonus)`);
        }
        
        // Check 6: Any existing bonus from this user (different amount)
        const anyBonusFromUser = await CommissionIncome.findOne({
          user: sponsor._id,
          fromUser: user._id,
          type: "Referral Income",
          level: item.level,
          status: "Completed"
        });
        
        if (anyBonusFromUser) {
          console.log(`   ⚠️  Found existing promo bonus from this user but different amount:`);
          console.log(`      Amount: ₹${anyBonusFromUser.amount} (Expected: ₹${topupAmount})`);
          console.log(`      Income: ₹${anyBonusFromUser.income.toFixed(2)}`);
          console.log(`      Date: ${anyBonusFromUser.createdAt.toISOString()}`);
        }
        
        // Summary
        if (reasons.length > 0) {
          console.log(`\n🔴 REASONS FOR MISSING BONUS:`);
          reasons.forEach((reason, idx) => {
            console.log(`   ${idx + 1}. ${reason}`);
          });
        } else {
          console.log(`\n⚠️  NO OBVIOUS REASON FOUND - Promo bonus should have been generated!`);
          console.log(`   This might be a bug. Checking if bonus was generated but not saved...`);
        }
      }
    }

    // Check all promo bonuses from this user
    console.log(`\n${'='.repeat(80)}`);
    console.log(`📊 ALL PROMO BONUSES FROM PREETI SINGH`);
    console.log('='.repeat(80));
    
    const allPromoBonuses = await CommissionIncome.find({
      fromUser: user._id,
      type: "Referral Income",
      status: "Completed"
    })
    .populate('user', 'id username')
    .sort({ createdAt: 1 });

    console.log(`\nTotal Promo Bonuses Generated: ${allPromoBonuses.length}`);
    
    if (allPromoBonuses.length > 0) {
      console.log(`\nDetails:`);
      allPromoBonuses.forEach((bonus, idx) => {
        console.log(`\n${idx + 1}. Level ${bonus.level} (${bonus.percentage}%):`);
        console.log(`   To: ${bonus.user?.username || 'N/A'} (${bonus.user?.id || 'N/A'})`);
        console.log(`   Amount: ₹${bonus.amount} → Income: ₹${bonus.income.toFixed(2)}`);
        console.log(`   Date: ${bonus.createdAt.toISOString()}`);
      });
    }

    // Summary
    console.log(`\n${'='.repeat(80)}`);
    console.log(`📊 SUMMARY FOR ₹500 TOPUP`);
    console.log('='.repeat(80));
    
    let receivedCount = 0;
    let missingCount = 0;
    
    for (const item of sponsorChain) {
      const existingBonus = await CommissionIncome.findOne({
        user: item.sponsor._id,
        fromUser: user._id,
        type: "Referral Income",
        level: item.level,
        status: "Completed",
        amount: topupAmount
      });
      
      if (existingBonus) {
        receivedCount++;
      } else {
        missingCount++;
      }
    }
    
    console.log(`\nExpected Bonuses: ${sponsorChain.length}`);
    console.log(`Received Bonuses: ${receivedCount}`);
    console.log(`Missing Bonuses: ${missingCount}`);
    
    if (missingCount > 0) {
      console.log(`\n⚠️  WARNING: ${missingCount} promo bonus(es) are missing for ₹500 topup!`);
    } else {
      console.log(`\n✅ All promo bonuses have been received correctly!`);
    }

    await mongoose.disconnect();
  } catch (error) {
    console.error('❌ Error:', error);
    console.error('Stack trace:', error.stack);
    await mongoose.disconnect();
    process.exit(1);
  }
}

if (require.main === module) {
  console.log(`🚀 Checking Preeti Singh's Promo Bonus for ₹500 Topup\n`);
  checkPreetiPromoBonus()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}

module.exports = { checkPreetiPromoBonus };

