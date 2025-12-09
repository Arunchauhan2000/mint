const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { UserModel } = require('../models/user.model');
const { IncomeModel } = require('../models/income.model');
const { CommissionIncome } = require('../models/commission.model');

async function checkUserIncomeDetails(userIdString) {
  try {
    await mongoose.connect(process.env.DATABASE_URL);
    console.log('✅ Connected to database');

    const user = await UserModel.findOne({ id: userIdString }).populate('incomeDetails');
    
    if (!user) {
      console.log(`❌ User with ID ${userIdString} not found`);
      return;
    }

    console.log(`\n📊 User Details:`);
    console.log(`   ID: ${user.id}`);
    console.log(`   Username: ${user.username}`);
    console.log(`   Investment: ${user.investment}`);
    console.log(`   todayRoiCollected: ${user.todayRoiCollected}`);

    if (user.incomeDetails) {
      const income = typeof user.incomeDetails === 'object' 
        ? user.incomeDetails 
        : await IncomeModel.findById(user.incomeDetails);

      console.log(`\n💰 Income Details:`);
      console.log(`   Current Income: ${income.income.currentIncome}`);
      console.log(`   Total Income: ${income.income.totalIncome}`);
      console.log(`   Monthly Income: ${income.monthlyIncome.income}`);
      console.log(`   Referral Income: ${income.referralIncome.income}`);
      console.log(`   Level Income: ${income.levelIncome.income}`);

      // Check 5x limit
      const maxAllowed = user.investment * 5;
      const remaining = maxAllowed - income.income.totalIncome;
      console.log(`\n📈 Income Limits:`);
      console.log(`   Max Allowed (5x): ${maxAllowed}`);
      console.log(`   Remaining: ${remaining}`);
      console.log(`   Status: ${remaining > 0 ? '✅ Can receive more' : '❌ Limit reached'}`);
    } else {
      console.log(`\n⚠️  No income details found!`);
    }

    // Check all commission incomes
    const allCommissions = await CommissionIncome.find({ user: user._id });
    console.log(`\n📋 All Commission Records: ${allCommissions.length}`);
    
    const byType = {};
    allCommissions.forEach(comm => {
      if (!byType[comm.type]) byType[comm.type] = [];
      byType[comm.type].push(comm);
    });

    Object.keys(byType).forEach(type => {
      const total = byType[type].reduce((sum, c) => sum + (c.income || 0), 0);
      console.log(`   ${type}: ${byType[type].length} records, Total: ${total}`);
    });

    // Expected ROI for today
    let roiPercent = 0;
    if (user.investment >= 50 && user.investment <= 1000) roiPercent = 0.26;
    else if (user.investment >= 1010 && user.investment <= 5000) roiPercent = 0.33;
    else if (user.investment >= 5100) roiPercent = 0.4;

    const expectedROI = (user.investment * roiPercent) / 100;
    console.log(`\n🎯 Expected Daily ROI:`);
    console.log(`   ROI Percent: ${roiPercent}%`);
    console.log(`   Expected Amount: ${expectedROI.toFixed(2)}`);

    await mongoose.disconnect();
    console.log('\n✅ Done');
  } catch (error) {
    console.error('❌ Error:', error.message);
    await mongoose.disconnect();
  }
}

const userId = process.argv[2] || '40215489';
checkUserIncomeDetails(userId);

