const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { UserModel } = require('../models/user.model');
const { TransactionModel } = require('../models/transaction.model');
const { PackageModel } = require('../models/package.model');

async function checkTransactionPackage(userIdString) {
  try {
    await mongoose.connect(process.env.DATABASE_URL);
    console.log('✅ Connected to database\n');

    const user = await UserModel.findOne({ id: userIdString });
    if (!user) {
      console.log(`❌ User not found`);
      await mongoose.disconnect();
      return;
    }

    console.log(`User: ${user.username} (ID: ${user.id})\n`);
    
    const transactions = await TransactionModel.find({ type: "Deposit", user: user._id });
    console.log(`Total Deposit Transactions: ${transactions.length}\n`);

    for (let i = 0; i < transactions.length; i++) {
      const tx = transactions[i];
      console.log(`Transaction ${i + 1}:`);
      console.log(`  _id: ${tx._id}`);
      console.log(`  id: ${tx.id || 'N/A'}`);
      console.log(`  investment: ₹${tx.investment}`);
      console.log(`  package (ObjectId): ${tx.package || 'NULL'}`);
      console.log(`  type: ${tx.type}`);
      console.log(`  status: ${tx.status}`);
      
      if (tx.package) {
        const package = await PackageModel.findById(tx.package);
        if (package) {
          console.log(`  ✅ Package Found:`);
          console.log(`     Title: ${package.title}`);
          console.log(`     Percentage: ${package.percentage}%`);
          console.log(`     Status: ${package.status ? 'Active' : 'Inactive'}`);
        } else {
          console.log(`  ❌ Package NOT FOUND in database!`);
          console.log(`     The package reference exists but the document is missing.`);
          console.log(`     This is why trading profit is not generating.`);
        }
      } else {
        console.log(`  ❌ Transaction has no package reference!`);
      }
      console.log('');
    }

    await mongoose.disconnect();
    console.log('✅ Done');
  } catch (error) {
    console.error('❌ Error:', error.message);
    await mongoose.disconnect();
  }
}

const userId = process.argv[2] || '55426747';
checkTransactionPackage(userId);

