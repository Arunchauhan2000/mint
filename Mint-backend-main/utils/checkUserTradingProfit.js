const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { CommissionIncome } = require('../models/commission.model');
const { UserModel } = require('../models/user.model');

async function checkUserTradingProfit(userIdString) {
  try {
    // Connect to database
    await mongoose.connect(process.env.DATABASE_URL);
    console.log('✅ Connected to database');

    // Find user by custom ID
    const user = await UserModel.findOne({ id: userIdString });
    
    if (!user) {
      console.log(`❌ User with ID ${userIdString} not found`);
      return;
    }

    console.log(`\n📊 User Details:`);
    console.log(`   ID: ${user.id}`);
    console.log(`   Username: ${user.username}`);
    console.log(`   Email: ${user.email}`);
    console.log(`   Investment: ${user.investment}`);
    console.log(`   todayRoiCollected: ${user.todayRoiCollected}`);

    // Get today's date range
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);

    console.log(`\n📅 Checking Trading Profit for today (${startOfToday.toLocaleDateString()})...`);

    // Find all trading profit incomes for this user
    const allTradingProfit = await CommissionIncome.find({
      user: user._id,
      type: "Trading Profit Income",
    }).sort({ createdAt: -1 });

    // Filter today's income
    const todayTradingProfit = allTradingProfit.filter(
      (income) => {
        if (!income.createdAt) return false;
        const incomeDate = new Date(income.createdAt);
        return incomeDate >= startOfToday && incomeDate <= endOfToday;
      }
    );

    // Calculate totals
    const totalIncome = allTradingProfit.reduce(
      (sum, income) => sum + (Number(income.income) || 0),
      0
    );

    const todayTotal = todayTradingProfit.reduce(
      (sum, income) => sum + (Number(income.income) || 0),
      0
    );

    console.log(`\n💰 Trading Profit Summary:`);
    console.log(`   Total Trading Profit (All Time): ${totalIncome.toFixed(2)}`);
    console.log(`   Today's Trading Profit: ${todayTotal.toFixed(2)}`);
    console.log(`   Total Records (All Time): ${allTradingProfit.length}`);
    console.log(`   Today's Records: ${todayTradingProfit.length}`);

    if (todayTradingProfit.length > 0) {
      console.log(`\n📋 Today's Trading Profit Details:`);
      todayTradingProfit.forEach((income, index) => {
        console.log(`\n   ${index + 1}. Record:`);
        console.log(`      Income: ${income.income}`);
        console.log(`      Amount: ${income.amount}`);
        console.log(`      Percentage: ${income.percentage}%`);
        console.log(`      Created At: ${new Date(income.createdAt).toLocaleString()}`);
        console.log(`      Status: ${income.status}`);
        console.log(`      ID: ${income.id}`);
      });
    } else {
      console.log(`\n⚠️  No trading profit found for today!`);
      console.log(`\n🔍 Checking recent records (last 5):`);
      const recentRecords = allTradingProfit.slice(0, 5);
      if (recentRecords.length > 0) {
        recentRecords.forEach((income, index) => {
          console.log(`\n   ${index + 1}. Record:`);
          console.log(`      Income: ${income.income}`);
          console.log(`      Created At: ${new Date(income.createdAt).toLocaleString()}`);
          console.log(`      Days Ago: ${Math.floor((new Date() - new Date(income.createdAt)) / (1000 * 60 * 60 * 24))}`);
        });
      } else {
        console.log(`   No trading profit records found at all!`);
      }
    }

    // Check if user should have received trading profit today
    if (!user.todayRoiCollected && user.investment >= 50) {
      console.log(`\n⚠️  User should receive trading profit today but hasn't!`);
      console.log(`   - todayRoiCollected: ${user.todayRoiCollected}`);
      console.log(`   - Investment: ${user.investment} (>= 50 ✓)`);
    }

    await mongoose.disconnect();
    console.log('\n✅ Database disconnected');
  } catch (error) {
    console.error('❌ Error:', error.message);
    await mongoose.disconnect();
  }
}

// Run the check
const userId = process.argv[2] || '40215489';
checkUserTradingProfit(userId);

