const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { UserModel } = require('../models/user.model');
const { IncomeModel } = require('../models/income.model');
const { CommissionIncome } = require('../models/commission.model');
const { generateCustomId } = require('./generator.uniqueid');
const { distributeGenerationROI } = require('../controllers/roi.controller');

async function fixUserTradingProfit(userIdString) {
  try {
    await mongoose.connect(process.env.DATABASE_URL);
    console.log('✅ Connected to database');

    const user = await UserModel.findOne({ id: userIdString }).populate('incomeDetails');
    
    if (!user) {
      console.log(`❌ User with ID ${userIdString} not found`);
      return;
    }

    console.log(`\n📊 User Details:`);
    console.log(`   ID: ${user.id}`);
    console.log(`   Username: ${user.username}`);
    console.log(`   Investment: ${user.investment}`);
    console.log(`   todayRoiCollected: ${user.todayRoiCollected}`);

    // Check if user already has today's trading profit
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    
    const todayTradingProfit = await CommissionIncome.findOne({
      user: user._id,
      type: "Trading Profit Income",
      createdAt: { $gte: startOfToday }
    });

    if (todayTradingProfit) {
      console.log(`\n✅ User already has trading profit for today!`);
      console.log(`   Amount: ${todayTradingProfit.income}`);
      await mongoose.disconnect();
      return;
    }

    // Calculate ROI
    if (user.investment < 50) {
      console.log(`\n❌ Minimum ₹50 investment required`);
      await mongoose.disconnect();
      return;
    }

    let roiPercent = 0;
    if (user.investment >= 50 && user.investment <= 1000) roiPercent = 0.26;
    else if (user.investment >= 1010 && user.investment <= 5000) roiPercent = 0.33;
    else if (user.investment >= 5100) roiPercent = 0.4;

    if (roiPercent === 0) {
      console.log(`\n❌ No ROI slab matched`);
      await mongoose.disconnect();
      return;
    }

    const finalROI = (user.investment * roiPercent) / 100;

    let income = user.incomeDetails;
    if (!income) {
      income = await IncomeModel.create({ user: user._id });
      user.incomeDetails = income._id;
      await user.save();
    } else if (typeof income === 'string') {
      income = await IncomeModel.findById(income);
    }

    // Check overall income limit (5x total investment)
    const totalInvestment = user.investment || 0;
    const maxOverallIncome = totalInvestment * 5;
    const currentTotalIncome = income.income.totalIncome || 0;
    const remainingOverallLimit = maxOverallIncome - currentTotalIncome;
    
    if (remainingOverallLimit <= 0) {
      console.log(`\n❌ User has reached 5X overall income cap`);
      await mongoose.disconnect();
      return;
    }

    const allowedROI = Math.min(finalROI, remainingOverallLimit);
    if (allowedROI <= 0) {
      console.log(`\n❌ ROI would exceed 5X limit`);
      await mongoose.disconnect();
      return;
    }

    console.log(`\n💰 Calculating Trading Profit:`);
    console.log(`   ROI Percent: ${roiPercent}%`);
    console.log(`   Final ROI: ${finalROI.toFixed(2)}`);
    console.log(`   Allowed ROI: ${allowedROI.toFixed(2)}`);

    // Use transaction to ensure atomicity
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      // Update income
      income.income.currentIncome += allowedROI;
      income.income.totalIncome += allowedROI;
      await income.save({ session });
      
      // Create commission income record
      const id = generateCustomId({ prefix: 'XPEO-TD', max: 14, min: 14 });
      const newMonthly = new CommissionIncome({ 
        id, 
        user: user._id, 
        income: allowedROI, 
        percentage: roiPercent, 
        amount: Number(user.investment), 
        type: "Trading Profit Income", 
        status: "Completed"
      });
      
      // Save commission income
      await newMonthly.save({ session });
      
      // Mark user as collected (only after record is saved)
      user.todayRoiCollected = true;
      await user.save({ session });
      
      // Commit transaction
      await session.commitTransaction();
      console.log(`\n✅ Trading Profit saved successfully!`);
      console.log(`   Commission ID: ${id}`);
      console.log(`   Amount: ${allowedROI.toFixed(2)}`);
      
      // Distribute generation ROI (outside transaction)
      await distributeGenerationROI(user._id, allowedROI);
      console.log(`✅ Generation ROI distributed`);
      
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }

    await mongoose.disconnect();
    console.log('\n✅ Done');
  } catch (error) {
    console.error('❌ Error:', error.message);
    await mongoose.disconnect();
  }
}

const userId = process.argv[2] || '40215489';
fixUserTradingProfit(userId);

