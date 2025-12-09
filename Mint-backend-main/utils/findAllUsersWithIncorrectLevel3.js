const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { UserModel } = require('../models/user.model');
const { CommissionIncome } = require('../models/commission.model');

async function findAllUsersWithIncorrectLevel3() {
  try {
    await mongoose.connect(process.env.DATABASE_URL);
    console.log('✅ Connected to database');

    // Get all users with referral income
    const usersWithReferralIncome = await CommissionIncome.distinct('user', {
      type: "Referral Income"
    });

    console.log(`\n🔍 Checking ${usersWithReferralIncome.length} users with referral income...\n`);

    const usersWithIssues = [];

    for (const userId of usersWithReferralIncome) {
      const user = await UserModel.findById(userId)
        .populate('partners', 'active');
      
      if (!user) continue;

      // Calculate expected max level
      const activeDirects = user.partners.filter(p => p.active?.isActive).length;
      const unlockedDirects = Math.min(activeDirects, 9);
      const maxUnlockedLevel = unlockedDirects * 2;

      // Get referral incomes for this user
      const referralIncomes = await CommissionIncome.find({
        user: userId,
        type: "Referral Income"
      });

      // Find records that exceed max unlocked level
      const incorrectRecords = referralIncomes.filter(income => {
        const level = income.level || 0;
        return level > maxUnlockedLevel;
      });

      if (incorrectRecords.length > 0) {
        const totalIncorrect = incorrectRecords.reduce((sum, r) => sum + (r.income || 0), 0);
        usersWithIssues.push({
          userId: user.id,
          username: user.username,
          directPartners: user.partners.length,
          activeDirects,
          maxUnlockedLevel,
          incorrectLevels: [...new Set(incorrectRecords.map(r => r.level))],
          incorrectRecordsCount: incorrectRecords.length,
          totalIncorrectIncome: totalIncorrect
        });
      }
    }

    if (usersWithIssues.length === 0) {
      console.log('✅ No users found with incorrect Level 3+ referral income!');
    } else {
      console.log(`\n⚠️  Found ${usersWithIssues.length} users with incorrect referral income:\n`);
      
      usersWithIssues.forEach((issue, index) => {
        console.log(`${index + 1}. User: ${issue.username} (ID: ${issue.userId})`);
        console.log(`   Direct Partners: ${issue.directPartners} (Active: ${issue.activeDirects})`);
        console.log(`   Max Unlocked Level: ${issue.maxUnlockedLevel}`);
        console.log(`   Incorrect Levels: ${issue.incorrectLevels.join(', ')}`);
        console.log(`   Incorrect Records: ${issue.incorrectRecordsCount}`);
        console.log(`   Total Incorrect Income: $${issue.totalIncorrectIncome.toFixed(2)}`);
        console.log(`   Fix Command: node utils/removeIncorrectLevel3Income.js ${issue.userId}\n`);
      });
    }

    await mongoose.disconnect();
    console.log('✅ Done');
  } catch (error) {
    console.error('❌ Error:', error.message);
    await mongoose.disconnect();
  }
}

findAllUsersWithIncorrectLevel3();


