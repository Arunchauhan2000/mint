const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { UserModel } = require('../models/user.model');
const { IncomeModel } = require('../models/income.model');
const { CommissionIncome } = require('../models/commission.model');
const { TransactionModel } = require('../models/transaction.model');

async function checkUserAllIncome(userIdString) {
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

    console.log(`\n💰 Income Details from DB:`);
    console.log(`   Current Income: ${income.income.currentIncome}`);
    console.log(`   Total Income: ${income.income.totalIncome}`);
    console.log(`   Monthly Income: ${income.monthlyIncome.income}`);
    console.log(`   Referral Income: ${income.referralIncome.income}`);
    console.log(`   Level Income: ${income.levelIncome.income}`);

    // Get ALL commission incomes for this user
    const allCommissions = await CommissionIncome.find({ user: user._id }).sort({ createdAt: -1 });
    
    console.log(`\n📋 All Commission Records (${allCommissions.length}):`);
    
    const byType = {};
    let totalFromCommissions = 0;
    
    allCommissions.forEach((comm, index) => {
      if (!byType[comm.type]) byType[comm.type] = [];
      byType[comm.type].push(comm);
      totalFromCommissions += (comm.income || 0);
      
      if (index < 10) { // Show first 10 records
        console.log(`\n   ${index + 1}. ${comm.type}:`);
        console.log(`      Income: ${comm.income}`);
        console.log(`      Amount: ${comm.amount}`);
        console.log(`      Created: ${new Date(comm.createdAt).toLocaleString()}`);
        if (comm.fromUser) {
          console.log(`      From User: ${comm.fromUser}`);
        }
      }
    });

    console.log(`\n📊 Income Summary by Type:`);
    Object.keys(byType).forEach(type => {
      const total = byType[type].reduce((sum, c) => sum + (c.income || 0), 0);
      console.log(`   ${type}: ${byType[type].length} records, Total: ${total.toFixed(4)}`);
    });

    console.log(`\n💰 Total from All Commissions: ${totalFromCommissions.toFixed(4)}`);

    // Check withdrawals
    const withdrawals = await TransactionModel.find({ 
      user: user._id, 
      type: "Withdrawal",
      status: "Completed"
    });
    
    const totalWithdrawn = withdrawals.reduce((sum, w) => sum + (w.investment || 0), 0);
    console.log(`\n💸 Withdrawals:`);
    console.log(`   Total Withdrawn: ${totalWithdrawn.toFixed(4)}`);
    console.log(`   Withdrawal Records: ${withdrawals.length}`);

    // Calculate expected current income
    const expectedCurrentIncome = totalFromCommissions - totalWithdrawn;
    console.log(`\n🎯 Calculation:`);
    console.log(`   Total Commissions: ${totalFromCommissions.toFixed(4)}`);
    console.log(`   Total Withdrawn: ${totalWithdrawn.toFixed(4)}`);
    console.log(`   Expected Current Income: ${expectedCurrentIncome.toFixed(4)}`);
    console.log(`   Actual Current Income: ${income.income.currentIncome}`);
    console.log(`   Difference: ${(expectedCurrentIncome - income.income.currentIncome).toFixed(4)}`);

    // Check if there's a mismatch
    const difference = Math.abs(expectedCurrentIncome - income.income.currentIncome);
    if (difference > 0.01) {
      console.log(`\n⚠️  MISMATCH DETECTED!`);
      console.log(`   Difference: ${difference.toFixed(4)}`);
      console.log(`   This needs to be fixed!`);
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
checkUserAllIncome(userId);

