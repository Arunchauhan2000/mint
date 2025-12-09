const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { UserModel } = require('../models/user.model');
const { CommissionIncome } = require('../models/commission.model');
const { IncomeModel } = require('../models/income.model');

async function removeIncorrectLevel3Income(userIdString) {
  try {
    await mongoose.connect(process.env.DATABASE_URL);
    console.log('✅ Connected to database');

    const user = await UserModel.findOne({ id: userIdString })
      .populate('partners', 'id username active');
    
    if (!user) {
      console.log(`❌ User with ID ${userIdString} not found`);
      return;
    }

    console.log(`\n📊 User Details:`);
    console.log(`   ID: ${user.id}`);
    console.log(`   Username: ${user.username}`);
    console.log(`   Direct Partners: ${user.partners.length}`);

    // Calculate expected max level
    const activeDirects = user.partners.filter(p => p.active?.isActive).length;
    const unlockedDirects = Math.min(activeDirects, 9);
    const maxUnlockedLevel = unlockedDirects * 2;
    
    console.log(`\n🔓 Level Unlocking Analysis:`);
    console.log(`   Active Direct Partners: ${activeDirects}`);
    console.log(`   Unlocked Directs: ${unlockedDirects}`);
    console.log(`   Maximum Unlocked Level: ${maxUnlockedLevel}`);
    console.log(`   Expected Levels: 1 to ${maxUnlockedLevel}`);

    // Find all referral income records for this user
    const referralIncomes = await CommissionIncome.find({ 
      user: user._id,
      type: "Referral Income"
    }).sort({ level: 1, createdAt: 1 });

    console.log(`\n💰 Referral Income Records Found: ${referralIncomes.length}`);

    // Find records that exceed the max unlocked level
    const incorrectRecords = referralIncomes.filter(income => {
      const level = income.level || 0;
      return level > maxUnlockedLevel;
    });

    if (incorrectRecords.length === 0) {
      console.log(`\n✅ No incorrect referral income records found!`);
      console.log(`   All levels are within the unlocked range (1-${maxUnlockedLevel})`);
      await mongoose.disconnect();
      return;
    }

    console.log(`\n⚠️  Incorrect Referral Income Records Found: ${incorrectRecords.length}`);
    
    let totalIncorrectIncome = 0;
    incorrectRecords.forEach((record, index) => {
      console.log(`\n   Record ${index + 1}:`);
      console.log(`      Transaction ID: ${record.id}`);
      console.log(`      Level: ${record.level} (Should be max ${maxUnlockedLevel})`);
      console.log(`      Income: $${record.income}`);
      console.log(`      Amount: $${record.amount}`);
      console.log(`      From User: ${record.fromUser}`);
      console.log(`      Created: ${new Date(record.createdAt).toLocaleString()}`);
      totalIncorrectIncome += (record.income || 0);
    });

    console.log(`\n💰 Total Incorrect Income to Remove: $${totalIncorrectIncome.toFixed(2)}`);

    // Get income details
    const incomeDetails = await IncomeModel.findById(user.incomeDetails);
    if (!incomeDetails) {
      console.log(`\n❌ Income details not found for user`);
      await mongoose.disconnect();
      return;
    }

    console.log(`\n📊 Current Income Details (Before):`);
    console.log(`   Referral Income: $${incomeDetails.referralIncome.income || 0}`);
    console.log(`   Total Income: $${incomeDetails.income.totalIncome || 0}`);
    console.log(`   Current Income: $${incomeDetails.income.currentIncome || 0}`);

    // Confirm removal
    console.log(`\n🗑️  Removing incorrect records...`);

    // Remove records from database
    const recordIds = incorrectRecords.map(r => r._id);
    await CommissionIncome.deleteMany({ _id: { $in: recordIds } });

    // Remove from income details history
    incomeDetails.referralIncome.history = incomeDetails.referralIncome.history.filter(
      id => !recordIds.some(rid => rid.toString() === id.toString())
    );

    // Recalculate referral income from remaining records
    const remainingReferralIncomes = await CommissionIncome.find({ 
      user: user._id,
      type: "Referral Income"
    });
    const correctReferralIncome = remainingReferralIncomes.reduce(
      (sum, r) => sum + (r.income || 0), 
      0
    );

    // Update income details
    const oldReferralIncome = incomeDetails.referralIncome.income || 0;
    const oldTotalIncome = incomeDetails.income.totalIncome || 0;
    const oldCurrentIncome = incomeDetails.income.currentIncome || 0;

    incomeDetails.referralIncome.income = correctReferralIncome;
    incomeDetails.income.totalIncome = oldTotalIncome - totalIncorrectIncome;
    incomeDetails.income.currentIncome = oldCurrentIncome - totalIncorrectIncome;

    await incomeDetails.save();

    console.log(`\n✅ Records Removed Successfully!`);
    console.log(`\n📊 Updated Income Details (After):`);
    console.log(`   Referral Income: $${oldReferralIncome.toFixed(2)} → $${correctReferralIncome.toFixed(2)}`);
    console.log(`   Total Income: $${oldTotalIncome.toFixed(2)} → $${incomeDetails.income.totalIncome.toFixed(2)}`);
    console.log(`   Current Income: $${oldCurrentIncome.toFixed(2)} → $${incomeDetails.income.currentIncome.toFixed(2)}`);
    console.log(`   Removed: $${totalIncorrectIncome.toFixed(2)}`);

    // Verify
    const verifyRecords = await CommissionIncome.find({ 
      user: user._id,
      type: "Referral Income"
    });
    const maxLevel = verifyRecords.length > 0 
      ? Math.max(...verifyRecords.map(r => r.level || 0))
      : 0;
    
    console.log(`\n✅ Verification:`);
    console.log(`   Remaining Referral Income Records: ${verifyRecords.length}`);
    console.log(`   Maximum Level: ${maxLevel} (Should be <= ${maxUnlockedLevel})`);
    
    if (maxLevel <= maxUnlockedLevel) {
      console.log(`   ✅ All remaining levels are correct!`);
    } else {
      console.log(`   ⚠️  Warning: Still found level ${maxLevel} which exceeds max ${maxUnlockedLevel}`);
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
console.log(`\n🔍 Removing incorrect Level 3 income for user: ${userId}\n`);
removeIncorrectLevel3Income(userId);


