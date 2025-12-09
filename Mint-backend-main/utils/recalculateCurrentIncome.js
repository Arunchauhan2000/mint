const { CommissionIncome } = require("../models/commission.model");
const { TransactionModel } = require("../models/transaction.model");
const { IncomeModel } = require("../models/income.model");

/**
 * Recalculate current income based on all commissions and withdrawals
 * This ensures data consistency
 */
exports.recalculateCurrentIncome = async (userId) => {
  try {
    // Get all commission incomes
    const allCommissions = await CommissionIncome.find({ 
      user: userId,
      status: "Completed"
    });
    
    // Calculate total from all commissions
    const totalFromCommissions = allCommissions.reduce(
      (sum, c) => sum + (Number(c.income) || 0), 
      0
    );
    
    // Get all completed withdrawals
    const withdrawals = await TransactionModel.find({ 
      user: userId, 
      type: "Withdrawal",
      status: "Completed"
    });
    
    // Calculate total withdrawn
    const totalWithdrawn = withdrawals.reduce(
      (sum, w) => sum + (Number(w.investment) || 0), 
      0
    );
    
    // Calculate correct values
    const correctTotalIncome = totalFromCommissions;
    const correctCurrentIncome = totalFromCommissions - totalWithdrawn;
    
    // Get income details
    const incomeDetails = await IncomeModel.findOne({ user: userId });
    if (!incomeDetails) {
      return { totalIncome: correctTotalIncome, currentIncome: correctCurrentIncome };
    }
    
    // Update if different
    const needsUpdate = 
      Math.abs(incomeDetails.income.currentIncome - correctCurrentIncome) > 0.01 ||
      Math.abs(incomeDetails.income.totalIncome - correctTotalIncome) > 0.01;
    
    if (needsUpdate) {
      incomeDetails.income.currentIncome = correctCurrentIncome;
      incomeDetails.income.totalIncome = correctTotalIncome;
      await incomeDetails.save();
      
      return {
        updated: true,
        oldCurrentIncome: incomeDetails.income.currentIncome,
        newCurrentIncome: correctCurrentIncome,
        oldTotalIncome: incomeDetails.income.totalIncome,
        newTotalIncome: correctTotalIncome,
        totalIncome: correctTotalIncome,
        currentIncome: correctCurrentIncome
      };
    }
    
    return {
      updated: false,
      totalIncome: correctTotalIncome,
      currentIncome: correctCurrentIncome
    };
  } catch (error) {
    console.error("Error recalculating current income:", error.message);
    throw error;
  }
};

