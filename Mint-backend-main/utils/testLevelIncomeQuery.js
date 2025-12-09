const mongoose = require('mongoose');
require('dotenv').config();

const { CommissionIncome } = require('../models/commission.model');
const { UserModel } = require('../models/user.model');

async function testLevelIncomeQuery() {
  try {
    // Connect to MongoDB
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/xpeo', {
      useNewUrlParser: true,
      useUnifiedTopology: true,
    });
    console.log('✅ Connected to MongoDB');

    // Get first user
    const user = await UserModel.findOne().select('_id id username email');
    if (!user) {
      console.log('❌ No users found in database');
      await mongoose.disconnect();
      return;
    }

    console.log(`\n🔍 Testing for user: ${user.username} (${user.id})`);
    console.log(`   User ID: ${user._id}`);

    // Check total CommissionIncome records for this user
    const totalRecords = await CommissionIncome.countDocuments({ user: user._id });
    console.log(`\n📊 Total CommissionIncome records: ${totalRecords}`);

    // Check Level Income records
    const levelIncomeCount = await CommissionIncome.countDocuments({ 
      user: user._id, 
      type: "Level Income" 
    });
    console.log(`📈 Level Income records: ${levelIncomeCount}`);

    // Get all income types for this user
    const incomeTypes = await CommissionIncome.distinct('type', { user: user._id });
    console.log(`\n📋 Available income types:`, incomeTypes);

    // Get sample Level Income records
    const levelIncomeRecords = await CommissionIncome.find({ 
      user: user._id, 
      type: "Level Income" 
    })
      .select('id amount income level type status createdAt fromUser')
      .populate({ path: 'fromUser', select: 'id username', strictPopulate: false })
      .limit(5)
      .lean();

    console.log(`\n📝 Sample Level Income records (first 5):`);
    if (levelIncomeRecords.length === 0) {
      console.log('   ⚠️ No Level Income records found');
    } else {
      levelIncomeRecords.forEach((record, index) => {
        console.log(`\n   Record ${index + 1}:`);
        console.log(`   - ID: ${record.id || 'N/A'}`);
        console.log(`   - Amount: ${record.amount || 0}`);
        console.log(`   - Income: ${record.income || 0}`);
        console.log(`   - Level: ${record.level || 'N/A'}`);
        console.log(`   - Status: ${record.status || 'N/A'}`);
        console.log(`   - From User: ${record.fromUser?.username || record.fromUser?.id || 'N/A'}`);
        console.log(`   - Created: ${record.createdAt || 'N/A'}`);
      });
    }

    // Test the exact query used in getIncomeHistory
    console.log(`\n🔬 Testing exact query from getIncomeHistory...`);
    const testQuery = await CommissionIncome.find({ 
      user: user._id,
      type: "Level Income"
    })
      .select('id amount income reward package tx user fromUser percentage leftBusiness rightBusiness level days rewardPaid legBreakdown totalWeeks weeklyDistribution currentWeek type status createdAt updatedAt')
      .populate({ path: 'user', select: 'id username email', strictPopulate: false })
      .populate({ path: 'fromUser', select: 'id username email', strictPopulate: false })
      .populate({ path: 'package', select: 'title', strictPopulate: false })
      .populate({ path: 'reward', select: 'title', strictPopulate: false })
      .sort({ createdAt: -1 })
      .lean();

    console.log(`✅ Query returned ${testQuery.length} records`);
    if (testQuery.length > 0) {
      console.log(`\n📄 First record structure:`, JSON.stringify(testQuery[0], null, 2));
    }

    await mongoose.disconnect();
    console.log('\n✅ Test completed');
  } catch (error) {
    console.error('❌ Error:', error);
    await mongoose.disconnect();
  }
}

testLevelIncomeQuery();



