const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { UserModel } = require('../models/user.model');
const { IncomeModel } = require('../models/income.model');
const { CommissionIncome } = require('../models/commission.model');
const { TransactionModel } = require('../models/transaction.model');

async function recalculateUserIncome(userIdString) {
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

    const income = typeof user.incomeDetails === 'object' 
      ? user.incomeDetails 
      : await IncomeModel.findById(user.incomeDetails);

    if (!income) {
      console.log(`❌ Income details not found`);
      return;
    }

    console.log(`\n💰 Current Income Details (Before):`);
    console.log(`   Current Income: ${income.income.currentIncome}`);
    console.log(`   Total Income: ${income.income.totalIncome}`);

    // Calculate from all commissions
    const allCommissions = await CommissionIncome.find({ user: user._id });
    const totalFromCommissions = allCommissions.reduce((sum, c) => sum + (Number(c.income) || 0), 0);
    
    // Calculate withdrawals
    const withdrawals = await TransactionModel.find({ 
      user: user._id, 
      type: "Withdrawal",
      status: "Completed"
    });
    const totalWithdrawn = withdrawals.reduce((sum, w) => sum + (Number(w.investment) || 0), 0);
    
    // Calculate correct values
    const correctTotalIncome = totalFromCommissions;
    const correctCurrentIncome = totalFromCommissions - totalWithdrawn;

    console.log(`\n📊 Recalculation:`);
    console.log(`   Total Commissions: ${totalFromCommissions.toFixed(4)}`);
    console.log(`   Total Withdrawn: ${totalWithdrawn.toFixed(4)}`);
    console.log(`   Correct Total Income: ${correctTotalIncome.toFixed(4)}`);
    console.log(`   Correct Current Income: ${correctCurrentIncome.toFixed(4)}`);

    // Update income
    const oldCurrentIncome = income.income.currentIncome;
    const oldTotalIncome = income.income.totalIncome;

    income.income.currentIncome = correctCurrentIncome;
    income.income.totalIncome = correctTotalIncome;
    await income.save();

    console.log(`\n✅ Income Updated:`);
    console.log(`   Old Current Income: ${oldCurrentIncome.toFixed(4)} → New: ${correctCurrentIncome.toFixed(4)}`);
    console.log(`   Old Total Income: ${oldTotalIncome.toFixed(4)} → New: ${correctTotalIncome.toFixed(4)}`);
    console.log(`   Difference Fixed: ${(oldCurrentIncome - correctCurrentIncome).toFixed(4)}`);

    await mongoose.disconnect();
    console.log('\n✅ Done');
  } catch (error) {
    console.error('❌ Error:', error.message);
    await mongoose.disconnect();
  }
}

const userId = process.argv[2] || '40215489';
recalculateUserIncome(userId);

