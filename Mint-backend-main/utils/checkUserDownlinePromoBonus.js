const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { CommissionIncome } = require('../models/commission.model');
const { UserModel } = require('../models/user.model');

/**
 * Check if user receives promotion bonus from their downline's topups
 */
async function checkUserDownlinePromoBonus(userIdString) {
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
    console.log(`📊 DOWNLINE PROMOTION BONUS CHECK FOR USER: ${userIdString}`);
    console.log('='.repeat(80));
    
    console.log(`\n👤 User: ${user.username} (${user.id})`);

    // Get all referral income where this user is the recipient (sponsor)
    const promoBonusReceived = await CommissionIncome.find({
      user: user._id,
      type: "Referral Income",
      status: "Completed"
    }).populate('fromUser', 'id username').sort({ createdAt: -1 });

    console.log(`\n🎁 Promotion Bonus Received (as Sponsor):`);
    if (promoBonusReceived.length === 0) {
      console.log(`   ❌ No promotion bonus received`);
      console.log(`\n💡 This means:`);
      console.log(`   - User has no downline who made topups`);
      console.log(`   - OR downline don't have trade profit yet`);
      console.log(`   - OR level restrictions prevent generation`);
    } else {
      console.log(`   ✅ Found ${promoBonusReceived.length} promotion bonus records:`);
      const total = promoBonusReceived.reduce((sum, r) => sum + (Number(r.income) || 0), 0);
      promoBonusReceived.forEach((record, index) => {
        console.log(`   ${index + 1}. Level ${record.level}: $${record.income} from ${record.fromUser?.username || 'N/A'} (${record.fromUser?.id || 'N/A'})`);
      });
      console.log(`\n   Total Promotion Bonus Received: $${total.toFixed(2)}`);
    }

    // Check user's directs
    const directs = await UserModel.find({ sponsor: user._id });
    console.log(`\n👥 User's Direct Partners: ${directs.length}`);
    directs.forEach((direct, index) => {
      const isActive = direct.active?.isActive && !direct.active?.isBlocked;
      console.log(`   ${index + 1}. ${direct.username} (${direct.id}) - ${isActive ? '✅ Active' : '❌ Inactive'}`);
    });

    // Check if any direct has trade profit and topup
    console.log(`\n📊 Direct Partners Analysis:`);
    for (const direct of directs) {
      const directTradingProfit = await CommissionIncome.findOne({
        user: direct._id,
        type: "Trading Profit Income",
        status: "Completed"
      });
      
      const promoBonusFromDirect = await CommissionIncome.findOne({
        user: user._id,
        fromUser: direct._id,
        type: "Referral Income",
        status: "Completed"
      });

      if (directTradingProfit && !promoBonusFromDirect) {
        console.log(`   ⚠️  ${direct.username} (${direct.id}): Has trade profit but NO promotion bonus generated for you`);
      } else if (directTradingProfit && promoBonusFromDirect) {
        console.log(`   ✅ ${direct.username} (${direct.id}): Has trade profit and promotion bonus generated`);
      } else if (!directTradingProfit) {
        console.log(`   ⏳ ${direct.username} (${direct.id}): No trade profit yet`);
      }
    }

    await mongoose.disconnect();
  } catch (error) {
    console.error('❌ Error:', error);
    await mongoose.disconnect();
    process.exit(1);
  }
}

if (require.main === module) {
  const userId = process.argv[2] || "55763504";
  console.log(`🚀 Checking Downline Promotion Bonus for User: ${userId}\n`);
  checkUserDownlinePromoBonus(userId)
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}

module.exports = { checkUserDownlinePromoBonus };



