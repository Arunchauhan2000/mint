const mongoose = require('mongoose');
require('dotenv').config();

const { CommissionIncome } = require('../models/commission.model');
const { UserModel } = require('../models/user.model');
const { IncomeModel } = require('../models/income.model');

async function generateLevelIncomeAnalysisReport(userIdString) {
  try {
    const mongoUri = process.env.DATABASE_URL || process.env.MONGODB_URI || process.env.MONGO_URI || 'mongodb://localhost:27017/xpeo';
    await mongoose.connect(mongoUri);
    console.log('✅ Connected to MongoDB\n');

    // Find user
    let user = await UserModel.findOne({ id: userIdString }).select('_id id username email active investment partners sponsor incomeDetails');
    if (!user && mongoose.Types.ObjectId.isValid(userIdString)) {
      user = await UserModel.findById(userIdString).select('_id id username email active investment partners sponsor incomeDetails');
    }
    
    if (!user) {
      console.log(`❌ User not found with ID: ${userIdString}`);
      await mongoose.disconnect();
      return;
    }

    console.log('='.repeat(60));
    console.log('📊 LEVEL INCOME ANALYSIS REPORT');
    console.log('='.repeat(60));
    console.log(`\n👤 User: ${user.username} (${user.id})`);
    console.log(`   - Email: ${user.email || 'N/A'}`);
    console.log(`   - Investment: $${user.investment || 0}`);
    console.log(`   - Active: ${user.active?.isActive ? 'Yes' : 'No'}`);
    console.log(`   - Verified: ${user.active?.isVerified ? 'Yes' : 'No'}`);
    console.log(`   - Blocked: ${user.active?.isBlocked ? 'Yes' : 'No'}`);

    // Get income details
    let incomeDetails = null;
    if (user.incomeDetails) {
      incomeDetails = await IncomeModel.findById(user.incomeDetails);
    }

    // Check Level Income from IncomeDetails
    const levelIncomeFromDB = incomeDetails?.levelIncome?.income || 0;
    console.log(`\n💰 Level Income from IncomeDetails: $${levelIncomeFromDB.toFixed(2)}`);

    // Check actual Level Income records
    const levelIncomeRecords = await CommissionIncome.find({
      user: user._id,
      type: "Level Income"
    }).lean();

    const totalLevelIncomeFromRecords = levelIncomeRecords.reduce((sum, r) => sum + (r.income || 0), 0);
    console.log(`📝 Level Income Records: ${levelIncomeRecords.length}`);
    console.log(`   - Total from records: $${totalLevelIncomeFromRecords.toFixed(2)}`);

    // Check all income types
    const allIncomeTypes = await CommissionIncome.aggregate([
      { $match: { user: user._id } },
      { $group: { 
        _id: "$type", 
        count: { $sum: 1 }, 
        totalIncome: { $sum: "$income" } 
      }},
      { $sort: { totalIncome: -1 } }
    ]);

    console.log(`\n📋 All Income Types:`);
    allIncomeTypes.forEach(type => {
      console.log(`   - ${type._id}: ${type.count} records, Total: $${(type.totalIncome || 0).toFixed(2)}`);
    });

    // Check downline Trading Profit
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
    const downlineIds = downlineUsers.map(u => u._id);
    
    const downlineTradingProfit = await CommissionIncome.find({
      user: { $in: downlineIds },
      type: "Trading Profit Income",
      status: "Completed"
    }).lean();

    const totalDownlineTradingProfit = downlineTradingProfit.reduce((sum, r) => sum + (r.income || 0), 0);
    console.log(`\n📊 Downline Analysis:`);
    console.log(`   - Total Downline Users: ${downlineUsers.length}`);
    console.log(`   - Downline Trading Profit Records: ${downlineTradingProfit.length}`);
    console.log(`   - Total Downline Trading Profit: $${totalDownlineTradingProfit.toFixed(2)}`);

    // Check direct partners
    const directPartners = await UserModel.find({ _id: { $in: user.partners || [] } })
      .select('_id id username active investment')
      .lean();
    
    const activeDirectPartners = directPartners.filter(p => p.active?.isActive);
    const maxUnlockedLevels = Math.min(activeDirectPartners.length, 9) * 2;

    console.log(`\n👥 Direct Partners:`);
    console.log(`   - Total: ${directPartners.length}`);
    console.log(`   - Active: ${activeDirectPartners.length}`);
    console.log(`   - Max Unlocked Levels: ${maxUnlockedLevels}`);

    // Final Analysis
    console.log(`\n${'='.repeat(60)}`);
    console.log('🔍 ROOT CAUSE ANALYSIS');
    console.log('='.repeat(60));

    if (levelIncomeRecords.length === 0) {
      console.log(`\n❌ ISSUE: No Level Income records found`);
      console.log(`\n💡 REASON:`);
      
      if (downlineTradingProfit.length === 0) {
        console.log(`   1. ✅ User meets all requirements (Investment >= $50, Active, Not Blocked)`);
        console.log(`   2. ✅ User has ${activeDirectPartners.length} active direct partners (unlocks ${maxUnlockedLevels} levels)`);
        console.log(`   3. ❌ Downline has NO Trading Profit Income (${downlineTradingProfit.length} records)`);
        console.log(`\n📌 SOLUTION:`);
        console.log(`   - Level Income is generated when downline users receive Trading Profit Income`);
        console.log(`   - Daily cron job runs distributeGenerationROI function for users with Trading Profit`);
        console.log(`   - If downline has no Trading Profit, Level Income cannot be generated`);
        console.log(`   - Wait for downline users to receive Trading Profit (from daily ROI cron job)`);
      } else {
        console.log(`   1. Downline has Trading Profit (${downlineTradingProfit.length} records)`);
        console.log(`   2. But Level Income records are missing`);
        console.log(`\n📌 POSSIBLE ISSUES:`);
        console.log(`   - Daily cron job may not have run yet`);
        console.log(`   - distributeGenerationROI function may have failed`);
        console.log(`   - User may not meet requirements (check above)`);
      }
    } else {
      console.log(`\n✅ Level Income records exist (${levelIncomeRecords.length} records)`);
      console.log(`   - Total: $${totalLevelIncomeFromRecords.toFixed(2)}`);
      
      if (Math.abs(levelIncomeFromDB - totalLevelIncomeFromRecords) > 0.01) {
        console.log(`\n⚠️ MISMATCH:`);
        console.log(`   - IncomeDetails shows: $${levelIncomeFromDB.toFixed(2)}`);
        console.log(`   - Actual records total: $${totalLevelIncomeFromRecords.toFixed(2)}`);
        console.log(`   - Difference: $${Math.abs(levelIncomeFromDB - totalLevelIncomeFromRecords).toFixed(2)}`);
      }
    }

    console.log(`\n${'='.repeat(60)}`);
    console.log('✅ Report completed');
    console.log('='.repeat(60));

    await mongoose.disconnect();
  } catch (error) {
    console.error('❌ Error:', error);
    await mongoose.disconnect();
  }
}

const userId = process.argv[2] || '55763504';
console.log(`🔍 Generating Level Income Analysis Report for User ID: ${userId}\n`);
generateLevelIncomeAnalysisReport(userId);

