const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { UserModel } = require('../models/user.model');
const { TransactionModel } = require('../models/transaction.model');

async function fixUserActiveStatus(username) {
  try {
    await mongoose.connect(process.env.DATABASE_URL);
    console.log('✅ Connected to database');

    const user = await UserModel.findOne({ username: new RegExp(username, 'i') });
    
    if (!user) {
      console.log(`❌ User with username "${username}" not found`);
      return;
    }

    console.log(`\n📊 User Details (Before):`);
    console.log(`   ID: ${user.id}`);
    console.log(`   Username: ${user.username}`);
    console.log(`   Investment: ${user.investment || 0}`);
    console.log(`   isActive: ${user.active?.isActive ? 'Yes' : 'No'}`);
    console.log(`   activeDate: ${user.active?.activeDate ? new Date(user.active.activeDate).toLocaleString() : 'N/A'}`);

    // Check if user has investment but is inactive
    if (user.investment > 0 && !user.active?.isActive) {
      console.log(`\n⚠️  Issue Found: User has investment but is inactive!`);
      
      // Check if there's a completed deposit transaction
      const deposits = await TransactionModel.find({ 
        user: user._id, 
        type: "Deposit",
        status: "Completed"
      }).sort({ createdAt: 1 });

      if (deposits.length > 0) {
        const firstDeposit = deposits[0];
        console.log(`\n💰 First Deposit Found:`);
        console.log(`   Amount: $${firstDeposit.investment}`);
        console.log(`   Date: ${new Date(firstDeposit.createdAt).toLocaleString()}`);

        // Activate user
        user.active.isActive = true;
        user.active.activeDate = firstDeposit.createdAt || new Date();
        
        // Set rank deadlines if not already set
        if (!user.rankEligibility) {
          user.rankEligibility = {
            isEligible: true,
            rank1Achieved: false,
            rank2Achieved: false,
            rank1Deadline: null,
            rank2Deadline: null
          };
        }
        
        if (!user.rankEligibility.rank1Deadline) {
          const activeDate = user.active.activeDate;
          user.rankEligibility.rank1Deadline = new Date(activeDate);
          user.rankEligibility.rank1Deadline.setDate(activeDate.getDate() + 30);
          
          user.rankEligibility.rank2Deadline = new Date(activeDate);
          user.rankEligibility.rank2Deadline.setDate(activeDate.getDate() + 45);
        }

        await user.save();

        console.log(`\n✅ User Activated Successfully!`);
        console.log(`\n📊 User Details (After):`);
        console.log(`   isActive: ${user.active.isActive ? 'Yes' : 'No'}`);
        console.log(`   activeDate: ${new Date(user.active.activeDate).toLocaleString()}`);
        console.log(`   Rank 1 Deadline: ${user.rankEligibility.rank1Deadline ? new Date(user.rankEligibility.rank1Deadline).toLocaleString() : 'N/A'}`);
        console.log(`   Rank 2 Deadline: ${user.rankEligibility.rank2Deadline ? new Date(user.rankEligibility.rank2Deadline).toLocaleString() : 'N/A'}`);
      } else {
        console.log(`\n⚠️  No completed deposit transactions found.`);
        console.log(`   Cannot determine activation date.`);
      }
    } else if (user.investment > 0 && user.active?.isActive) {
      console.log(`\n✅ User is already active - no fix needed.`);
    } else if (user.investment === 0) {
      console.log(`\n⚠️  User has no investment - cannot activate.`);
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
console.log(`\n🔧 Fixing active status for user: ${username}\n`);
fixUserActiveStatus(username);


