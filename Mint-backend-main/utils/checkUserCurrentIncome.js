const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { UserModel } = require('../models/user.model');
const { IncomeModel } = require('../models/income.model');
const { CommissionIncome } = require('../models/commission.model');
const { TransactionModel } = require('../models/transaction.model');

async function checkUserCurrentIncome(userIdString) {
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

    const income = typeof user.incomeDetails === 'object' 
      ? user.incomeDetails 
      : await IncomeModel.findById(user.incomeDetails);

    console.log(`\n💰 Current Income Details:`);
    console.log(`   Current Income: ${income.income.currentIncome}`);
    console.log(`   Total Income: ${income.income.totalIncome}`);

    // Get all commission incomes
    const allCommissions = await CommissionIncome.find({ user: user._id });
    
    console.log(`\n📋 All Commission Records: ${allCommissions.length}`);
    
    const byType = {};
    let totalFromCommissions = 0;
    
    allCommissions.forEach(comm => {
      if (!byType[comm.type]) byType[comm.type] = [];
      byType[comm.type].push(comm);
      totalFromCommissions += (comm.income || 0);
    });

    console.log(`\n📊 Income by Type:`);
    Object.keys(byType).forEach(type => {
      const total = byType[type].reduce((sum, c) => sum + (c.income || 0), 0);
      console.log(`   ${type}: ${byType[type].length} records, Total: ${total.toFixed(2)}`);
    });

    console.log(`\n💰 Total from All Commissions: ${totalFromCommissions.toFixed(2)}`);
    console.log(`   Current Income in DB: ${income.income.currentIncome}`);
    console.log(`   Total Income in DB: ${income.income.totalIncome}`);

    // Check withdrawals
    const withdrawals = await TransactionModel.find({ 
      user: user._id, 
      type: "Withdrawal",
      status: "Completed"
    });
    
    const totalWithdrawn = withdrawals.reduce((sum, w) => sum + (w.investment || 0), 0);
    console.log(`\n💸 Withdrawals:`);
    console.log(`   Total Withdrawn: ${totalWithdrawn.toFixed(2)}`);
    console.log(`   Withdrawal Records: ${withdrawals.length}`);

    // Calculate expected current income
    const expectedCurrentIncome = totalFromCommissions - totalWithdrawn;
    console.log(`\n🎯 Expected Current Income Calculation:`);
    console.log(`   Total Commissions: ${totalFromCommissions.toFixed(2)}`);
    console.log(`   Total Withdrawn: ${totalWithdrawn.toFixed(2)}`);
    console.log(`   Expected Current Income: ${expectedCurrentIncome.toFixed(2)}`);
    console.log(`   Actual Current Income: ${income.income.currentIncome}`);
    console.log(`   Difference: ${(expectedCurrentIncome - income.income.currentIncome).toFixed(2)}`);

    // Check if there's a mismatch
    if (Math.abs(expectedCurrentIncome - income.income.currentIncome) > 0.01) {
      console.log(`\n⚠️  MISMATCH DETECTED!`);
      console.log(`   Current income calculation is incorrect!`);
    } else {
      console.log(`\n✅ Current income calculation is correct!`);
    }

    await mongoose.disconnect();
    console.log('\n✅ Done');
  } catch (error) {
    console.error('❌ Error:', error.message);
    await mongoose.disconnect();
  }
}

const userId = process.argv[2] || '40215489';
checkUserCurrentIncome(userId);

