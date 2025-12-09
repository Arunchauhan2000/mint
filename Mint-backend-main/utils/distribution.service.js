const mongoose = require('mongoose'); 
const { UserModel: User } = require('../models/user.model');
const { TransactionModel: WalletTransaction } = require('../models/transaction.model');
const { FDRecord } = require('../models/fd-record.model');
const { InvestmentRecord } = require('../models/investment-record.model');
const { InvestmentTransaction } = require('../models/investment-transaction.model');
const { LevelIncomeTransaction } = require('../models/level-income-transaction.model');

const LEVEL_INCOME_PERCENTAGES = {
  1: 5, 2: 2.5, 3: 2.5, 4: 2.5, 5: 2.5, 6: 1.5, 7: 1, 8: 0.5, 9: 0.5, 10: 0.5,
  11: 0.4, 12: 0.4, 13: 0.4, 14: 0.4, 15: 0.4, 16: 0.4, 17: 0.4, 18: 0.4, 19: 0.4, 20: 0.4,
};

/**
 * FD (Fixed Deposit) transfer ko handle karne ka logic.
 */
exports.handleFdTransfer = async (userId, amount, transactionRef) => {
  const investmentDate = new Date();
  const maturityDate = new Date(investmentDate);
  maturityDate.setMonth(maturityDate.getMonth() + 8); // 8 mahine ka lock-in period

  await FDRecord.create({
    userId: new mongoose.Types.ObjectId(userId),
    principalAmount: amount,
    investmentDate: investmentDate,
    maturityDate: maturityDate,
    isMatured: false,
    reference: transactionRef,
  });
};

/**
 * Daily ROI (Return on Investment) calculate aur distribute karta hai.
 */
exports.calculateAndDistributeROI = async () => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);

  const batchId = `ROI_${today.toISOString().split('T')[0]}_${Date.now()}`;
  console.log(`🚀 Starting ROI distribution batch: ${batchId}`);

  const activeInvestments = await InvestmentRecord.find({ isActive: true }).lean();

  for (const investment of activeInvestments) {
    try {
      const existingROIToday = await InvestmentTransaction.findOne({
        userId: investment.userId,
        type: 'roi',
        reference: investment._id.toString(),
        createdAt: { $gte: today, $lt: tomorrow },
      });

      if (existingROIToday) {
        console.log(`⏭️ Skipping investment ${investment._id} - ROI already distributed today`);
        continue;
      }

      const lastROIDate = investment.lastROIDate ? new Date(investment.lastROIDate) : new Date(investment.investmentDate);
      let monthlyROIEarned = investment.monthlyROIEarned || 0;
      if (today.getMonth() !== lastROIDate.getMonth() || today.getFullYear() !== lastROIDate.getFullYear()) {
        monthlyROIEarned = 0; // Naye mahine ke liye reset
      }

      const dailyROI = (investment.principalAmount * 0.0049);
      const monthlyCap = (investment.principalAmount * 0.16);

      if (monthlyROIEarned >= monthlyCap) {
        console.log(`⏭️ Skipping investment ${investment._id} - Monthly cap reached`);
        await InvestmentRecord.findByIdAndUpdate(investment._id, { lastROIDate: today });
        continue;
      }

      let roiToDistribute = dailyROI;
      if (monthlyROIEarned + dailyROI > monthlyCap) {
        roiToDistribute = monthlyCap - monthlyROIEarned;
      }
      
      monthlyROIEarned += roiToDistribute;

      if (roiToDistribute > 0) {
        await User.findByIdAndUpdate(
          investment.userId, 
          { $inc: { 'wallets.withdrawalWallet': roiToDistribute, 'todayROI': roiToDistribute } }
        );

        await InvestmentRecord.findByIdAndUpdate(investment._id, {
          $inc: { totalROIEarned: roiToDistribute },
          $set: { monthlyROIEarned: monthlyROIEarned, lastROIDate: today }
        });

        const roiTransaction = await InvestmentTransaction.create({
          userId: investment.userId,
          amount: roiToDistribute,
          type: 'roi',
          reference: investment._id.toString(),
          description: 'Daily ROI Earning',
        });

        await WalletTransaction.create({
          userId: investment.userId,
          amount: roiToDistribute,
          type: 'Reward',
          walletType: 'withdrawalWallet',
          description: 'Daily ROI credit',
          reference: roiTransaction._id.toString(),
        });
      }
    } catch (error) {
      console.error(`❌ Error processing ROI for investment ${investment._id}:`, error);
    }
  }

  console.log(`✅ Finished ROI distribution batch: ${batchId}`);
  return { message: 'ROI distribution completed.' };
};

const getUplineChain = async (userId, maxLevels = 20) => {
  const uplineChain = [];
  let currentUserId = userId;
  let level = 1;

  while (level <= maxLevels) {
    const user = await User.findById(currentUserId).select('sponsor').lean();
    if (!user || !user.sponsor) break;
    uplineChain.push({ id: user.sponsor.toString(), level: level });
    currentUserId = user.sponsor.toString();
    level++;
  }
  return uplineChain;
};

/**
 * Daily Level Income on ROI distribute karta hai.
 */
exports.calculateAndDistributeLevelIncome = async () => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);

  console.log('🚀 Starting Level Income distribution on ROI...');

  const todayROITransactions = await InvestmentTransaction.find({
    type: 'roi',
    createdAt: { $gte: today, $lt: tomorrow },
  }).lean();

  for (const roiTransaction of todayROITransactions) {
    try {
      const sourceUserId = roiTransaction.userId.toString();
      const roiAmount = roiTransaction.amount;

      const existingLevelIncomeCount = await LevelIncomeTransaction.countDocuments({
        roiTransactionId: roiTransaction._id,
      });
      if (existingLevelIncomeCount > 0) continue;

      const uplineChain = await getUplineChain(sourceUserId, 20);

      for (const upline of uplineChain) {
        // ✅ FIXED: Skip if upline is the source user (no self-level-income)
        if (upline.id === sourceUserId) {
          console.log(`⏭️ Skipping self-level-income for ${sourceUserId}`);
          continue;
        }

        const percentage = LEVEL_INCOME_PERCENTAGES[upline.level] || 0;
        if (percentage <= 0) continue;

        const levelIncomeAmount = (roiAmount * percentage) / 100;
        if (levelIncomeAmount <= 0) continue;

        const uplineInvestments = await InvestmentRecord.countDocuments({
          userId: new mongoose.Types.ObjectId(upline.id),
          isActive: true,
        });
        if (uplineInvestments === 0) continue;

        console.log(`🎯 Distributing ₹${levelIncomeAmount.toFixed(2)} to upline ${upline.id} (level ${upline.level}) from source ${sourceUserId}`);

        await User.findByIdAndUpdate(
          upline.id, 
          { $inc: { 'wallets.withdrawalWallet': levelIncomeAmount } }
        );

        const levelTx = await LevelIncomeTransaction.create({
          userId: new mongoose.Types.ObjectId(upline.id),
          sourceUserId: new mongoose.Types.ObjectId(sourceUserId),
          roiTransactionId: roiTransaction._id,
          amount: levelIncomeAmount,
          level: upline.level,
        });

        await WalletTransaction.create({
          userId: new mongoose.Types.ObjectId(upline.id),
          amount: levelIncomeAmount,
          type: 'Reward',
          walletType: 'withdrawalWallet',
          description: `Level ${upline.level} income from user ${sourceUserId}`,
          reference: levelTx._id.toString(),
        });
      }
    } catch (error) {
      console.error(`❌ Error processing level income for ROI transaction ${roiTransaction._id}:`, error);
    }
  }
  console.log('✅ Finished Level Income distribution on ROI.');
  return { message: 'Level income distribution completed.' };
};
