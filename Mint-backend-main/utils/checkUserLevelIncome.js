const mongoose = require('mongoose');
require('dotenv').config();

const { CommissionIncome } = require('../models/commission.model');
const { UserModel } = require('../models/user.model');

async function checkUserLevelIncome(userIdString) {
  try {
    // Connect to MongoDB - use same connection string as app.js
    const mongoUri = process.env.DATABASE_URL || process.env.MONGODB_URI || process.env.MONGO_URI || 'mongodb://localhost:27017/xpeo';
    console.log(`🔌 Connecting to MongoDB...`);
    if (!mongoUri.includes('localhost')) {
      console.log(`   Using: ${mongoUri.substring(0, 20)}...`);
    }
    await mongoose.connect(mongoUri);
    console.log('✅ Connected to MongoDB\n');
    
    // Check total users in database
    const totalUsers = await UserModel.countDocuments();
    console.log(`📊 Total users in database: ${totalUsers}\n`);

    // Try to find user by custom id first
    let user = await UserModel.findOne({ id: userIdString }).select('_id id username email active');
    
    // If not found, try by MongoDB _id
    if (!user && mongoose.Types.ObjectId.isValid(userIdString)) {
      user = await UserModel.findById(userIdString).select('_id id username email active');
    }
    
    // If still not found, try searching by username
    if (!user) {
      user = await UserModel.findOne({ username: userIdString }).select('_id id username email active');
    }
    
    if (!user) {
      console.log(`❌ User not found with ID/Username: ${userIdString}`);
      console.log(`\n💡 Trying to find any user with similar ID...`);
      
      // Try partial match
      const similarUsers = await UserModel.find({ 
        $or: [
          { id: { $regex: userIdString, $options: 'i' } },
          { username: { $regex: userIdString, $options: 'i' } }
        ]
      }).select('_id id username email').limit(5).lean();
      
      if (similarUsers.length > 0) {
        console.log(`\n📋 Found ${similarUsers.length} similar users:`);
        similarUsers.forEach((u, i) => {
          console.log(`   ${i + 1}. ID: ${u.id}, Username: ${u.username || 'N/A'}, _id: ${u._id}`);
        });
      } else {
        // Get first 5 users to show format
        const sampleUsers = await UserModel.find().select('_id id username email').limit(5).lean();
        if (sampleUsers.length > 0) {
          console.log(`\n📋 Sample users in database (showing format):`);
          sampleUsers.forEach((u, i) => {
            console.log(`   ${i + 1}. ID: ${u.id || 'N/A'}, Username: ${u.username || 'N/A'}, _id: ${u._id}`);
          });
        }
      }
      
      await mongoose.disconnect();
      return;
    }

    console.log(`🔍 User Found:`);
    console.log(`   - Custom ID: ${user.id}`);
    console.log(`   - Username: ${user.username || 'N/A'}`);
    console.log(`   - Email: ${user.email || 'N/A'}`);
    console.log(`   - MongoDB _id: ${user._id}`);
    console.log(`   - Active: ${user.active?.isActive ? 'Yes' : 'No'}`);
    console.log(`   - Verified: ${user.active?.isVerified ? 'Yes' : 'No'}\n`);

    // Check total CommissionIncome records for this user
    const totalRecords = await CommissionIncome.countDocuments({ user: user._id });
    console.log(`📊 Total CommissionIncome records: ${totalRecords}`);

    // Check Level Income records
    const levelIncomeCount = await CommissionIncome.countDocuments({ 
      user: user._id, 
      type: "Level Income" 
    });
    console.log(`📈 Level Income records: ${levelIncomeCount}\n`);

    // Get all income types for this user with counts
    const incomeTypes = await CommissionIncome.aggregate([
      { $match: { user: user._id } },
      { $group: { _id: "$type", count: { $sum: 1 }, totalIncome: { $sum: "$income" } } },
      { $sort: { count: -1 } }
    ]);
    
    console.log(`📋 Income Types Breakdown:`);
    incomeTypes.forEach(type => {
      console.log(`   - ${type._id}: ${type.count} records, Total: $${(type.totalIncome || 0).toFixed(2)}`);
    });
    console.log('');

    // Get all Level Income records
    const levelIncomeRecords = await CommissionIncome.find({ 
      user: user._id, 
      type: "Level Income" 
    })
      .select('id amount income level type status createdAt fromUser percentage')
      .populate({ path: 'fromUser', select: 'id username', strictPopulate: false })
      .sort({ createdAt: -1 })
      .lean();

    console.log(`\n📝 Level Income Records (${levelIncomeRecords.length}):`);
    if (levelIncomeRecords.length === 0) {
      console.log('   ⚠️ No Level Income records found');
      console.log('\n💡 Possible reasons:');
      console.log('   1. User has no downline with trade profit');
      console.log('   2. Level Income not yet generated (cron job may not have run)');
      console.log('   3. User\'s downline have not generated trade profit');
    } else {
      let totalIncome = 0;
      levelIncomeRecords.forEach((record, index) => {
        totalIncome += record.income || 0;
        console.log(`\n   Record ${index + 1}:`);
        console.log(`   - Transaction ID: ${record.id || 'N/A'}`);
        console.log(`   - Amount: $${(record.amount || 0).toFixed(2)}`);
        console.log(`   - Income: $${(record.income || 0).toFixed(2)}`);
        console.log(`   - Percentage: ${record.percentage || 0}%`);
        console.log(`   - Level: ${record.level || 'N/A'}`);
        console.log(`   - Status: ${record.status || 'N/A'}`);
        console.log(`   - From User: ${record.fromUser?.username || record.fromUser?.id || 'N/A'}`);
        console.log(`   - Created: ${record.createdAt ? new Date(record.createdAt).toLocaleString() : 'N/A'}`);
      });
      console.log(`\n💰 Total Level Income: $${totalIncome.toFixed(2)}`);
    }

    // Test the exact query used in getIncomeHistory
    console.log(`\n🔬 Testing exact query from getIncomeHistory API...`);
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
      console.log(`\n📄 First record sample:`);
      const firstRecord = testQuery[0];
      console.log(`   - ID: ${firstRecord.id || 'N/A'}`);
      console.log(`   - Amount: $${(firstRecord.amount || 0).toFixed(2)}`);
      console.log(`   - Income: $${(firstRecord.income || 0).toFixed(2)}`);
      console.log(`   - Level: ${firstRecord.level || 'N/A'}`);
      console.log(`   - From User: ${firstRecord.fromUser?.username || firstRecord.fromUser?.id || 'N/A'}`);
      console.log(`   - User: ${firstRecord.user?.username || firstRecord.user?.id || 'N/A'}`);
      console.log(`   - Status: ${firstRecord.status || 'N/A'}`);
      console.log(`   - Created: ${firstRecord.createdAt ? new Date(firstRecord.createdAt).toLocaleString() : 'N/A'}`);
    }

    // Check if user has downline
    const directReferrals = await UserModel.countDocuments({ sponsor: user._id });
    console.log(`\n👥 Direct Referrals: ${directReferrals}`);

    // Check if user has any downline with trade profit
    const downlineWithTradeProfit = await CommissionIncome.distinct('fromUser', {
      user: user._id,
      type: "Level Income"
    });
    console.log(`📊 Unique downline users who generated Level Income: ${downlineWithTradeProfit.length}`);

    await mongoose.disconnect();
    console.log('\n✅ Check completed');
  } catch (error) {
    console.error('❌ Error:', error);
    await mongoose.disconnect();
  }
}

// Get user ID from command line argument or use default
const userId = process.argv[2] || '55763504';
console.log(`🔍 Checking Level Income for User ID: ${userId}\n`);
checkUserLevelIncome(userId);

