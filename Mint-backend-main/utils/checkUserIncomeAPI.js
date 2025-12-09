const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { CommissionIncome } = require('../models/commission.model');
const { UserModel } = require('../models/user.model');

/**
 * Script to check what income API returns for a specific user
 */
async function checkUserIncomeAPI(userIdString) {
  try {
    await mongoose.connect(process.env.DATABASE_URL);
    console.log('✅ Connected to database\n');

    const user = await UserModel.findOne({ id: userIdString });
    if (!user) {
      console.log(`❌ User with ID ${userIdString} not found`);
      await mongoose.disconnect();
      return;
    }

    console.log('='.repeat(80));
    console.log(`📊 INCOME API CHECK FOR USER: ${userIdString}`);
    console.log('='.repeat(80));
    
    console.log(`\n👤 User: ${user.username} (${user.id})`);
    console.log(`   User ID (MongoDB): ${user._id}`);

    const userId = user._id;
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayEnd = new Date();
    todayEnd.setHours(23, 59, 59, 999);

    // Check Referral Income (Promotion Bonus)
    console.log(`\n🎁 REFERRAL INCOME (Promotion Bonus) Check:`);
    
    // Total Referral Income
    const totalReferralAgg = await CommissionIncome.aggregate([
      {
        $match: {
          user: userId,
          type: "Referral Income",
          status: "Completed"
        }
      },
      {
        $group: {
          _id: null,
          total: { $sum: "$income" }
        }
      }
    ]);

    const totalReferral = totalReferralAgg[0]?.total || 0;
    console.log(`   Total Referral Income: $${totalReferral.toFixed(2)}`);

    // Today's Referral Income
    const todayReferralAgg = await CommissionIncome.aggregate([
      {
        $match: {
          user: userId,
          type: "Referral Income",
          status: "Completed",
          createdAt: { $gte: todayStart, $lte: todayEnd }
        }
      },
      {
        $group: {
          _id: null,
          total: { $sum: "$income" }
        }
      }
    ]);

    const todayReferral = todayReferralAgg[0]?.total || 0;
    console.log(`   Today Referral Income: $${todayReferral.toFixed(2)}`);

    // List all Referral Income records
    const allReferralIncome = await CommissionIncome.find({
      user: userId,
      type: "Referral Income",
      status: "Completed"
    }).populate('fromUser', 'id username').sort({ createdAt: -1 });

    console.log(`\n📋 All Referral Income Records (${allReferralIncome.length}):`);
    if (allReferralIncome.length === 0) {
      console.log(`   ❌ No Referral Income records found`);
    } else {
      allReferralIncome.forEach((record, index) => {
        console.log(`   ${index + 1}. Level ${record.level}: $${record.income} from ${record.fromUser?.username || 'N/A'} (${record.fromUser?.id || 'N/A'}) - ${record.createdAt}`);
      });
    }

    // Check if user is receiving or giving promotion bonus
    const receivingPromoBonus = await CommissionIncome.find({
      user: userId,
      type: "Referral Income",
      status: "Completed"
    });

    const givingPromoBonus = await CommissionIncome.find({
      fromUser: userId,
      type: "Referral Income",
      status: "Completed"
    });

    console.log(`\n📊 Promotion Bonus Summary:`);
    console.log(`   Receiving (as sponsor): ${receivingPromoBonus.length} records`);
    console.log(`   Giving (from topup): ${givingPromoBonus.length} records`);

    if (receivingPromoBonus.length > 0) {
      const totalReceiving = receivingPromoBonus.reduce((sum, r) => sum + (Number(r.income) || 0), 0);
      console.log(`   Total Receiving: $${totalReceiving.toFixed(2)}`);
    }

    if (givingPromoBonus.length > 0) {
      const totalGiving = givingPromoBonus.reduce((sum, r) => sum + (Number(r.income) || 0), 0);
      console.log(`   Total Giving: $${totalGiving.toFixed(2)}`);
    }

    console.log(`\n` + '='.repeat(80));
    console.log(`📋 API RESPONSE SIMULATION`);
    console.log('='.repeat(80));
    console.log(`   totalReferral: $${totalReferral.toFixed(2)}`);
    console.log(`   todayReferral: $${todayReferral.toFixed(2)}`);

    await mongoose.disconnect();
  } catch (error) {
    console.error('❌ Error:', error);
    await mongoose.disconnect();
    process.exit(1);
  }
}

if (require.main === module) {
  const userId = process.argv[2] || "55611711"; // Level 3 sponsor who should receive promotion bonus
  console.log(`🚀 Checking Income API for User: ${userId}\n`);
  checkUserIncomeAPI(userId)
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}

module.exports = { checkUserIncomeAPI };



