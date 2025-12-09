const mongoose = require('mongoose');
require('dotenv').config();

const { CommissionIncome } = require('../models/commission.model');
const { UserModel } = require('../models/user.model');

async function checkUserDownlineTradingProfit(userIdString) {
  try {
    // Connect to MongoDB
    const mongoUri = process.env.DATABASE_URL || process.env.MONGODB_URI || process.env.MONGO_URI || 'mongodb://localhost:27017/xpeo';
    await mongoose.connect(mongoUri);
    console.log('✅ Connected to MongoDB\n');

    // Find user
    let user = await UserModel.findOne({ id: userIdString }).select('_id id username email active investment partners sponsor');
    if (!user && mongoose.Types.ObjectId.isValid(userIdString)) {
      user = await UserModel.findById(userIdString).select('_id id username email active investment partners sponsor');
    }
    
    if (!user) {
      console.log(`❌ User not found with ID: ${userIdString}`);
      await mongoose.disconnect();
      return;
    }

    console.log(`🔍 User: ${user.username} (${user.id})`);
    console.log(`   - Investment: $${user.investment || 0}`);
    console.log(`   - Active: ${user.active?.isActive ? 'Yes' : 'No'}`);
    console.log(`   - Direct Partners: ${user.partners?.length || 0}\n`);

    // Get all downline users (recursive)
    const getDownlineUsers = async (userId) => {
      const directReferrals = await UserModel.find({ sponsor: userId })
        .select('_id id username email active investment')
        .lean();
      
      let allDownline = [...directReferrals];
      
      for (const referral of directReferrals) {
        const subDownline = await getDownlineUsers(referral._id);
        allDownline = [...allDownline, ...subDownline];
      }
      
      return allDownline;
    };

    const downlineUsers = await getDownlineUsers(user._id);
    console.log(`📊 Total Downline Users: ${downlineUsers.length}\n`);

    // Check which downline users have Trading Profit Income
    const downlineIds = downlineUsers.map(u => u._id);
    
    if (downlineIds.length === 0) {
      console.log('⚠️ No downline users found');
      await mongoose.disconnect();
      return;
    }

    const tradingProfitRecords = await CommissionIncome.find({
      user: { $in: downlineIds },
      type: "Trading Profit Income",
      status: "Completed"
    })
      .populate({ path: 'user', select: 'id username', strictPopulate: false })
      .sort({ createdAt: -1 })
      .lean();

    console.log(`💰 Downline Trading Profit Records: ${tradingProfitRecords.length}\n`);

    if (tradingProfitRecords.length === 0) {
      console.log('⚠️ No Trading Profit Income found in downline');
      console.log('\n💡 This means Level Income cannot be generated because:');
      console.log('   - Level Income is generated when downline users receive Trading Profit');
      console.log('   - If downline has no Trading Profit, no Level Income can be distributed\n');
    } else {
      console.log('📝 Trading Profit Records in Downline:');
      const groupedByUser = {};
      tradingProfitRecords.forEach(record => {
        const userId = record.user?._id?.toString() || 'unknown';
        if (!groupedByUser[userId]) {
          groupedByUser[userId] = {
            user: record.user,
            records: [],
            total: 0
          };
        }
        groupedByUser[userId].records.push(record);
        groupedByUser[userId].total += record.income || 0;
      });

      Object.values(groupedByUser).forEach((group, index) => {
        console.log(`\n   ${index + 1}. ${group.user?.username || group.user?.id || 'Unknown'}:`);
        console.log(`      - Total Trading Profit: $${group.total.toFixed(2)}`);
        console.log(`      - Records: ${group.records.length}`);
        console.log(`      - Latest: ${group.records[0]?.createdAt ? new Date(group.records[0].createdAt).toLocaleString() : 'N/A'}`);
      });

      console.log('\n💡 Level Income should be generated for this user when:');
      console.log('   1. Downline users receive Trading Profit Income');
      console.log('   2. User has active direct partners (to unlock levels)');
      console.log('   3. User has investment >= $50');
      console.log('   4. Daily cron job runs (distributeGenerationROI function)');
    }

    // Check user's direct partners
    const directPartners = await UserModel.find({ _id: { $in: user.partners || [] } })
      .select('_id id username active investment')
      .lean();
    
    const activeDirectPartners = directPartners.filter(p => p.active?.isActive);
    console.log(`\n👥 Direct Partners:`);
    console.log(`   - Total: ${directPartners.length}`);
    console.log(`   - Active: ${activeDirectPartners.length}`);
    console.log(`   - Max Unlocked Levels: ${Math.min(activeDirectPartners.length, 9) * 2}`);

    // Check if user meets requirements for Level Income
    console.log(`\n✅ User Requirements Check:`);
    console.log(`   - Investment >= $50: ${user.investment >= 50 ? '✅ Yes' : '❌ No'} ($${user.investment || 0})`);
    console.log(`   - Active: ${user.active?.isActive ? '✅ Yes' : '❌ No'}`);
    console.log(`   - Not Blocked: ${!user.active?.isBlocked ? '✅ Yes' : '❌ No'}`);
    console.log(`   - Active Direct Partners: ${activeDirectPartners.length} (unlocks ${Math.min(activeDirectPartners.length, 9) * 2} levels)`);

    await mongoose.disconnect();
    console.log('\n✅ Check completed');
  } catch (error) {
    console.error('❌ Error:', error);
    await mongoose.disconnect();
  }
}

const userId = process.argv[2] || '55763504';
console.log(`🔍 Checking Downline Trading Profit for User ID: ${userId}\n`);
checkUserDownlineTradingProfit(userId);



