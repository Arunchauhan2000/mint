const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { UserModel } = require('../models/user.model');
const { TransactionModel } = require('../models/transaction.model');
const { IncomeModel } = require('../models/income.model');

async function checkUserStatus(username) {
  try {
    await mongoose.connect(process.env.DATABASE_URL);
    console.log('✅ Connected to database');

    const user = await UserModel.findOne({ username: new RegExp(username, 'i') })
      .populate('sponsor', 'id username')
      .populate('partners', 'id username')
      .populate('transactions');
    
    if (!user) {
      console.log(`❌ User with username "${username}" not found`);
      // Try searching by ID if username not found
      const users = await UserModel.find({ username: { $regex: username, $options: 'i' } });
      if (users.length > 0) {
        console.log(`\n🔍 Found ${users.length} similar users:`);
        users.forEach(u => console.log(`   - ${u.username} (ID: ${u.id})`));
      }
      return;
    }

    console.log(`\n📊 User Details:`);
    console.log(`   ID: ${user.id}`);
    console.log(`   Username: ${user.username}`);
    console.log(`   Email: ${user.email || 'N/A'}`);
    console.log(`   Mobile: ${user.mobile || 'N/A'}`);
    console.log(`   Investment: ${user.investment || 0}`);
    console.log(`   Created: ${new Date(user.createdAt).toLocaleString()}`);

    console.log(`\n🔐 Active Status:`);
    console.log(`   isActive: ${user.active?.isActive ? '✅ Yes' : '❌ No'}`);
    console.log(`   isVerified: ${user.active?.isVerified ? '✅ Yes' : '❌ No'}`);
    console.log(`   isBlocked: ${user.active?.isBlocked ? '❌ Yes' : '✅ No'}`);
    console.log(`   isRoiBlocked: ${user.active?.isRoiBlocked ? '❌ Yes' : '✅ No'}`);
    console.log(`   isCurrentIncomeHold: ${user.active?.isCurrentIncomeHold ? '❌ Yes' : '✅ No'}`);
    console.log(`   isFA: ${user.active?.isFA || 'N/A'}`);
    console.log(`   activeDate: ${user.active?.activeDate ? new Date(user.active.activeDate).toLocaleString() : 'N/A'}`);

    // Check transactions
    console.log(`\n💳 Transactions:`);
    const transactions = await TransactionModel.find({ user: user._id }).sort({ createdAt: -1 });
    console.log(`   Total Transactions: ${transactions.length}`);
    
    if (transactions.length > 0) {
      const deposits = transactions.filter(t => t.type === 'Deposit' && t.status === 'Completed');
      const withdrawals = transactions.filter(t => t.type === 'Withdrawal');
      
      console.log(`   Completed Deposits: ${deposits.length}`);
      console.log(`   Withdrawals: ${withdrawals.length}`);
      
      if (deposits.length > 0) {
        console.log(`\n   Deposit Details:`);
        deposits.forEach((tx, index) => {
          console.log(`      ${index + 1}. Amount: $${tx.investment}, Status: ${tx.status}, Date: ${new Date(tx.createdAt).toLocaleString()}`);
        });
      }
      
      const totalDeposited = deposits.reduce((sum, t) => sum + (t.investment || 0), 0);
      console.log(`   Total Deposited: $${totalDeposited}`);
    } else {
      console.log(`   No transactions found`);
    }

    // Check investment vs active status
    console.log(`\n🔍 Analysis:`);
    console.log(`   User Investment: $${user.investment || 0}`);
    console.log(`   isActive Status: ${user.active?.isActive ? 'Active' : 'Inactive'}`);
    
    if (user.investment > 0 && !user.active?.isActive) {
      console.log(`\n⚠️  ISSUE DETECTED:`);
      console.log(`   User has investment of $${user.investment} but status is INACTIVE!`);
      console.log(`   This should not happen - user should be active if they have investment.`);
    } else if (user.investment === 0 && user.active?.isActive) {
      console.log(`\n⚠️  WARNING:`);
      console.log(`   User is active but has no investment.`);
    } else if (user.investment > 0 && user.active?.isActive) {
      console.log(`\n✅ Status is correct - User is active with investment.`);
    } else {
      console.log(`\n✅ Status is correct - User is inactive with no investment.`);
    }

    // Check income details
    const incomeDetails = await IncomeModel.findById(user.incomeDetails);
    if (incomeDetails) {
      console.log(`\n💰 Income Details:`);
      console.log(`   Total Income: $${incomeDetails.income.totalIncome || 0}`);
      console.log(`   Current Income: $${incomeDetails.income.currentIncome || 0}`);
    }

    // Check if user is verified
    if (!user.active?.isVerified) {
      console.log(`\n⚠️  User is NOT VERIFIED`);
      console.log(`   This might be why user is inactive.`);
    }

    await mongoose.disconnect();
    console.log('\n✅ Done');
  } catch (error) {
    console.error('❌ Error:', error.message);
    console.error(error.stack);
    await mongoose.disconnect();
  }
}

const username = process.argv[2] || 'BISWAJIT PATRA';
checkUserStatus(username);


