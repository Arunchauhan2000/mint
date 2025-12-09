const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { UserModel } = require('../models/user.model');
const { CommissionIncome } = require('../models/commission.model');

// Level percentages
const levelIncomePercentages = [
    0.20, 0.15, 0.10, 0.08, 0.07, 0.06, 0.05, 0.04, 0.03, 0.02,
    0.01, 0.01, 0.02, 0.03, 0.03, 0.03, 0.03, 0.04
];

const referralPercentages = [0.03, 0.02, 0.01]; // Only 3 levels

async function analyzeLevelIncome(userIdString) {
  try {
    await mongoose.connect(process.env.DATABASE_URL);
    console.log('✅ Connected to database\n');

    const user = await UserModel.findOne({ id: userIdString }).populate('partners');
    if (!user) {
      console.log(`❌ User not found`);
      await mongoose.disconnect();
      return;
    }

    console.log('='.repeat(80));
    console.log(`📊 LEVEL INCOME ANALYSIS FOR USER: ${user.username} (${user.id})`);
    console.log('='.repeat(80));

    // Get active direct partners
    const activeDirects = user.partners.filter(p => p.active?.isActive).length;
    const unlockedDirects = Math.min(activeDirects, 9);
    const maxUnlockedLevel = unlockedDirects * 2;

    console.log(`\n👥 Direct Referrals:`);
    console.log(`   Total Partners: ${user.partners.length}`);
    console.log(`   Active Partners: ${activeDirects}`);
    console.log(`   Unlocked Directs: ${unlockedDirects} (max 9)`);
    console.log(`   Max Unlocked Levels: ${maxUnlockedLevel} (${unlockedDirects} × 2)`);

    console.log(`\n🔓 Level Unlocking Logic:`);
    console.log(`   Formula: maxUnlockedLevel = activeDirects × 2`);
    console.log(`   Example: 1 direct = 2 levels, 2 directs = 4 levels, etc.`);
    console.log(`   Maximum: 9 directs = 18 levels`);

    console.log(`\n📋 Unlocked Levels for This User:`);
    for (let i = 0; i < maxUnlockedLevel && i < 18; i++) {
      const levelNumber = i + 1;
      const percentage = levelIncomePercentages[i] * 100;
      console.log(`   Level ${levelNumber}: ${percentage}% ✅ UNLOCKED`);
    }
    if (maxUnlockedLevel < 18) {
      for (let i = maxUnlockedLevel; i < 18; i++) {
        const levelNumber = i + 1;
        const percentage = levelIncomePercentages[i] * 100;
        console.log(`   Level ${levelNumber}: ${percentage}% ❌ LOCKED`);
      }
    }

    // Check actual income received
    console.log(`\n💰 Level Income Received:`);
    const levelIncomes = await CommissionIncome.find({
      user: user._id,
      type: "Level Income"
    }).sort({ level: 1 });

    if (levelIncomes.length > 0) {
      const levelMap = {};
      levelIncomes.forEach(income => {
        if (!levelMap[income.level]) {
          levelMap[income.level] = [];
        }
        levelMap[income.level].push(income);
      });

      for (let level = 1; level <= 18; level++) {
        if (levelMap[level]) {
          const total = levelMap[level].reduce((sum, inc) => sum + (Number(inc.income) || 0), 0);
          const count = levelMap[level].length;
          const expectedPercent = levelIncomePercentages[level - 1] * 100;
          const isUnlocked = level <= maxUnlockedLevel;
          console.log(`   Level ${level}: ₹${total.toFixed(2)} (${count} records) - ${expectedPercent}% ${isUnlocked ? '✅' : '❌'}`);
        }
      }
    } else {
      console.log(`   No level income records found`);
    }

    // Check Referral Income
    console.log(`\n💰 Referral Income Received:`);
    const referralIncomes = await CommissionIncome.find({
      user: user._id,
      type: "Referral Income"
    }).sort({ level: 1 });

    if (referralIncomes.length > 0) {
      const levelMap = {};
      referralIncomes.forEach(income => {
        if (!levelMap[income.level]) {
          levelMap[income.level] = [];
        }
        levelMap[income.level].push(income);
      });

      for (let level = 1; level <= 3; level++) {
        if (levelMap[level]) {
          const total = levelMap[level].reduce((sum, inc) => sum + (Number(inc.income) || 0), 0);
          const count = levelMap[level].length;
          const expectedPercent = referralPercentages[level - 1] * 100;
          const isUnlocked = level <= maxUnlockedLevel;
          console.log(`   Level ${level}: ₹${total.toFixed(2)} (${count} records) - ${expectedPercent}% ${isUnlocked ? '✅' : '❌'}`);
        }
      }
    } else {
      console.log(`   No referral income records found`);
    }

    // Detailed Analysis
    console.log(`\n🔍 DETAILED ANALYSIS:`);
    console.log(`\n   When 1 Direct Referral Invests:`);
    console.log(`   ──────────────────────────────`);
    console.log(`   1. Level Unlocking:`);
    console.log(`      - activeDirects = 1`);
    console.log(`      - unlockedDirects = min(1, 9) = 1`);
    console.log(`      - maxUnlockedLevel = 1 × 2 = 2`);
    console.log(`      - Loop: level = 0 (Level 1) and level = 1 (Level 2)`);
    console.log(`      - Condition: level < 2`);
    console.log(`      - Level 0 < 2 ✅ (Level 1 income will be distributed)`);
    console.log(`      - Level 1 < 2 ✅ (Level 2 income will be distributed)`);
    console.log(`\n   2. Income Distribution:`);
    console.log(`      - Level 1 Income: ${levelIncomePercentages[0] * 100}% of amount ✅`);
    console.log(`      - Level 2 Income: ${levelIncomePercentages[1] * 100}% of amount ✅`);
    console.log(`      - Total: ${(levelIncomePercentages[0] + levelIncomePercentages[1]) * 100}% of amount`);
    console.log(`\n   3. Referral Income (when new user invests):`);
    console.log(`      - Level 1: ${referralPercentages[0] * 100}% ✅`);
    console.log(`      - Level 2: ${referralPercentages[1] * 100}% ✅`);
    console.log(`      - Level 3: ${referralPercentages[2] * 100}% ❌ (not unlocked with 1 direct)`);

    console.log(`\n   ⚠️  IMPORTANT:`);
    console.log(`   - Loop uses 0-indexed levels (level = 0, 1, 2...)`);
    console.log(`   - But stores as 1-indexed in database (Level 1, 2, 3...)`);
    console.log(`   - Condition: level < maxUnlockedLevel`);
    console.log(`   - So if maxUnlockedLevel = 2, then level 0 and 1 will get income`);
    console.log(`   - This means Level 1 AND Level 2 both get income!`);

    await mongoose.disconnect();
    console.log('\n✅ Analysis complete!');
  } catch (error) {
    console.error('❌ Error:', error.message);
    await mongoose.disconnect();
  }
}

const userId = process.argv[2];
if (!userId) {
  console.log('Usage: node utils/analyzeLevelIncome.js <userId>');
  process.exit(1);
}
analyzeLevelIncome(userId);

