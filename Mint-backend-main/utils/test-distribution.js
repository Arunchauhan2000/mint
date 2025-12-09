const mongoose = require('mongoose');
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });

const { UserModel: User } = require('../models/user.model');
const { InvestmentRecord } = require('../models/investment-record.model');
const {
  calculateAndDistributeROI,
  calculateAndDistributeLevelIncome,
  handleFdTransfer,
} = require('./distribution.service');

async function setupTestData() {
  console.log('🗑️  Cleaning up old test data...');
  await User.deleteMany({ username: { $regex: /^testuser/ } });
  await InvestmentRecord.deleteMany({});

  console.log('✨ Creating new test data...');

  // Level 0 (Sponsor)
  const sponsor = await User.create({
    username: 'testuser_sponsor',
    email: 'sponsor@test.com',
    password: 'password',
    wallets: { withdrawalWallet: 0 },
    todayROI: 0,
  });
  await InvestmentRecord.create({
    userId: sponsor._id,
    principalAmount: 5000,
    isActive: true,
  });

  // Level 1 (Direct referral of sponsor)
  const user1 = await User.create({
    username: 'testuser_level1',
    email: 'user1@test.com',
    password: 'password',
    sponsor: sponsor._id,
    wallets: { withdrawalWallet: 0 },
    todayROI: 0,
  });
  await InvestmentRecord.create({
    userId: user1._id,
    principalAmount: 10000, // 10,000 ka investment
    isActive: true,
  });

  // Level 2 (Direct referral of user1)
  const user2 = await User.create({
    username: 'testuser_level2',
    email: 'user2@test.com',
    password: 'password',
    sponsor: user1._id,
    wallets: { withdrawalWallet: 0 },
    todayROI: 0,
  });
  await InvestmentRecord.create({
    userId: user2._id,
    principalAmount: 2000,
    isActive: true,
  });

  console.log('✅ Test data created successfully!');
  return { sponsor, user1, user2 };
}

async function runTest() {
  try {
    await mongoose.connect(process.env.DATABASE_URL);
    console.log('✅ Connected to database\n');

    const { sponsor, user1, user2 } = await setupTestData();

    // --- Test 1: ROI Distribution ---
    console.log('\n' + '='.repeat(50));
    console.log('🧪 TEST 1: Running ROI Distribution...');
    console.log('='.repeat(50));
    await calculateAndDistributeROI();

    // Verify ROI
    const user1AfterROI = await User.findById(user1._id).lean();
    const expectedROI = 10000 * 0.0049; // 49
    console.log(`\n🔍 Verifying ROI for testuser_level1...`);
    console.log(`   - Expected Daily ROI: ₹${expectedROI.toFixed(2)}`);
    console.log(`   - Actual todayROI in DB: ₹${(user1AfterROI.todayROI || 0).toFixed(2)}`);
    console.log(`   - Actual withdrawalWallet in DB: ₹${(user1AfterROI.wallets.withdrawalWallet || 0).toFixed(2)}`);
    if (Math.abs(user1AfterROI.todayROI - expectedROI) < 0.01) {
      console.log('   ✅ ROI verification PASSED!');
    } else {
      console.log('   ❌ ROI verification FAILED!');
    }

    // ✅ FIXED: Get sponsor's wallet balance BEFORE Level Income (after ROI but before level income)
    const sponsorBeforeLevelIncome = await User.findById(sponsor._id).lean();
    const initialSponsorWallet = sponsorBeforeLevelIncome.wallets.withdrawalWallet || 0;
    console.log(`\n📊 Sponsor wallet BEFORE Level Income: ₹${initialSponsorWallet.toFixed(2)}`);

    // --- Test 2: Level Income Distribution ---
    console.log('\n' + '='.repeat(50));
    console.log('🧪 TEST 2: Running Level Income Distribution...');
    console.log('='.repeat(50));
    await calculateAndDistributeLevelIncome();
// Replace the Level Income verification section:
const sponsorAfterLevelIncome = await User.findById(sponsor._id).lean();
const expectedLevelIncome = (expectedROI * 0.05) + (2000 * 0.0049 * 0.025); // user1 L1 + user2 L2
const actualGain = (sponsorAfterLevelIncome.wallets.withdrawalWallet || 0) - initialSponsorWallet;

console.log(`\n🔍 Verifying Level Income for sponsor...`);
console.log(`   - user1 ROI (L1 5%): ₹${(expectedROI * 0.05).toFixed(2)}`);
console.log(`   - user2 ROI (L2 2.5%): ₹${(2000 * 0.0049 * 0.025).toFixed(2)}`);
console.log(`   - Expected TOTAL Level Income: ₹${expectedLevelIncome.toFixed(2)}`);
console.log(`   - Sponsor wallet BEFORE: ₹${initialSponsorWallet.toFixed(2)}`);
console.log(`   - Sponsor wallet AFTER: ₹${(sponsorAfterLevelIncome.wallets.withdrawalWallet || 0).toFixed(2)}`);
console.log(`   - Actual gain: ₹${actualGain.toFixed(2)}`);

if (Math.abs(actualGain - expectedLevelIncome) < 0.01) {
  console.log('   ✅ Level Income verification PASSED!');
} else {
  console.log('   ❌ Level Income verification FAILED!');
}


    // --- Test 3: FD Transfer ---
    console.log('\n' + '='.repeat(50));
    console.log('🧪 TEST 3: Running FD Transfer...');
    console.log('='.repeat(50));
    const fdAmount = 5000;
    const transactionRef = `FD_TEST_${Date.now()}`;
    await handleFdTransfer(user2._id.toString(), fdAmount, transactionRef);

    // Verify FD Record
    const { FDRecord } = require('../models/fd-record.model');
    const fdRecord = await FDRecord.findOne({ reference: transactionRef }).lean();
    console.log(`\n🔍 Verifying FD Record for testuser_level2...`);
    if (fdRecord) {
      console.log('   ✅ FD record created successfully!');
      console.log(`   - Principal Amount: ₹${fdRecord.principalAmount}`);
      console.log(`   - Maturity Date: ${fdRecord.maturityDate.toDateString()}`);
    } else {
      console.log('   ❌ FD record verification FAILED!');
    }

  } catch (error) {
    console.error('\n❌ An error occurred during testing:', error);
  } finally {
    await mongoose.disconnect();
    console.log('\n✅ Disconnected from database.');
  }
}

runTest();
