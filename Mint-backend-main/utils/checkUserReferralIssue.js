const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { UserModel } = require('../models/user.model');
const { CommissionIncome } = require('../models/commission.model');
const { IncomeModel } = require('../models/income.model');

async function checkUserReferralIssue(userIdString) {
  try {
    await mongoose.connect(process.env.DATABASE_URL);
    console.log('✅ Connected to database');

    const user = await UserModel.findOne({ id: userIdString })
      .populate('sponsor', 'id username')
      .populate('partners', 'id username createdAt investment active');
    
    if (!user) {
      console.log(`❌ User with ID ${userIdString} not found`);
      return;
    }

    console.log(`\n📊 User Details:`);
    console.log(`   ID: ${user.id}`);
    console.log(`   Username: ${user.username}`);
    console.log(`   Email: ${user.email || 'N/A'}`);
    console.log(`   Investment: ${user.investment}`);
    console.log(`   Sponsor: ${user.sponsor ? user.sponsor.username : 'None'}`);

    // Check direct partners (referrals)
    console.log(`\n👥 Direct Partners (Referrals):`);
    console.log(`   Total Partners: ${user.partners.length}`);
    
    if (user.partners.length > 0) {
      user.partners.forEach((partner, index) => {
        console.log(`\n   Partner ${index + 1}:`);
        console.log(`      ID: ${partner.id}`);
        console.log(`      Username: ${partner.username}`);
        console.log(`      Investment: ${partner.investment}`);
        console.log(`      Active: ${partner.active?.isActive ? 'Yes' : 'No'}`);
        console.log(`      Verified: ${partner.active?.isVerified ? 'Yes' : 'No'}`);
        console.log(`      Created: ${new Date(partner.createdAt).toLocaleString()}`);
      });
    } else {
      console.log(`   No direct partners found`);
    }

    // Check referral income records
    console.log(`\n💰 Referral Income Records:`);
    const referralIncomes = await CommissionIncome.find({ 
      user: user._id,
      type: "Referral Income"
    }).sort({ createdAt: -1 });

    console.log(`   Total Referral Income Records: ${referralIncomes.length}`);

    if (referralIncomes.length > 0) {
      const byLevel = {};
      let totalIncome = 0;
      
      referralIncomes.forEach((income, index) => {
        const level = income.level || 'Unknown';
        if (!byLevel[level]) byLevel[level] = [];
        byLevel[level].push(income);
        totalIncome += (income.income || 0);
        
        if (index < 20) { // Show first 20 records
          console.log(`\n   Record ${index + 1}:`);
          console.log(`      Transaction ID: ${income.id}`);
          console.log(`      Level: ${level}`);
          console.log(`      Income: $${income.income}`);
          console.log(`      Amount: $${income.amount}`);
          console.log(`      Percentage: ${income.percentage}%`);
          console.log(`      From User: ${income.fromUser || 'N/A'}`);
          console.log(`      Created: ${new Date(income.createdAt).toLocaleString()}`);
        }
      });

      console.log(`\n📊 Referral Income by Level:`);
      Object.keys(byLevel).sort().forEach(level => {
        const levelTotal = byLevel[level].reduce((sum, i) => sum + (i.income || 0), 0);
        console.log(`   Level ${level}: ${byLevel[level].length} records, Total: $${levelTotal.toFixed(2)}`);
      });

      console.log(`\n💰 Total Referral Income: $${totalIncome.toFixed(2)}`);
    } else {
      console.log(`   No referral income records found`);
    }

    // Check income details
    const incomeDetails = await IncomeModel.findById(user.incomeDetails);
    if (incomeDetails) {
      console.log(`\n💵 Income Summary:`);
      console.log(`   Referral Income: $${incomeDetails.referralIncome.income || 0}`);
      console.log(`   Total Income: $${incomeDetails.income.totalIncome || 0}`);
      console.log(`   Current Income: $${incomeDetails.income.currentIncome || 0}`);
    }

    // Check level unlocking logic
    console.log(`\n🔓 Level Unlocking Analysis:`);
    console.log(`   Direct Partners: ${user.partners.length}`);
    console.log(`   Expected Levels: ${user.partners.length * 2} (2 levels per direct partner)`);
    
    // Check if there are any referral income records for levels beyond expected
    const maxLevel = referralIncomes.length > 0 
      ? Math.max(...referralIncomes.map(r => r.level || 0))
      : 0;
    
    console.log(`   Maximum Level with Income: ${maxLevel}`);
    
    if (maxLevel > user.partners.length * 2) {
      console.log(`\n⚠️  ISSUE DETECTED:`);
      console.log(`   User has ${user.partners.length} direct partner(s)`);
      console.log(`   Should unlock: ${user.partners.length * 2} levels`);
      console.log(`   But has income at level: ${maxLevel}`);
      console.log(`   This is ${maxLevel - (user.partners.length * 2)} level(s) more than expected!`);
    }

    // Check fromUser details for referral incomes
    if (referralIncomes.length > 0) {
      console.log(`\n🔍 Checking From User Details:`);
      const fromUserIds = [...new Set(referralIncomes.map(r => r.fromUser).filter(Boolean))];
      
      for (const fromUserId of fromUserIds) {
        const fromUser = await UserModel.findById(fromUserId).select('id username sponsor');
        if (fromUser) {
          const fromUserIncomes = referralIncomes.filter(r => r.fromUser?.toString() === fromUserId.toString());
          const levels = [...new Set(fromUserIncomes.map(r => r.level))];
          console.log(`\n   From User: ${fromUser.username} (${fromUser.id})`);
          console.log(`      Referral Income Records: ${fromUserIncomes.length}`);
          console.log(`      Levels: ${levels.sort().join(', ')}`);
          
          // Check if this fromUser is a direct partner
          const isDirectPartner = user.partners.some(p => p._id.toString() === fromUserId.toString());
          console.log(`      Is Direct Partner: ${isDirectPartner ? 'Yes' : 'No'}`);
          
          if (!isDirectPartner) {
            // Check sponsor chain
            let currentUser = fromUser;
            let level = 0;
            while (currentUser && currentUser.sponsor && level < 10) {
              level++;
              currentUser = await UserModel.findById(currentUser.sponsor).select('id username sponsor');
              if (currentUser && currentUser._id.toString() === user._id.toString()) {
                console.log(`      Relationship: ${level} level(s) down in downline`);
                break;
              }
            }
          }
        }
      }
    }

    await mongoose.disconnect();
    console.log('\n✅ Done');
  } catch (error) {
    console.error('❌ Error:', error.message);
    console.error(error.stack);
    await mongoose.disconnect();
  }
}

const userId = process.argv[2] || '55980468';
checkUserReferralIssue(userId);


