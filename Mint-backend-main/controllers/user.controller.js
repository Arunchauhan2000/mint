const mongoose = require("mongoose");
const { TransactionModel } = require("../models/transaction.model");
const { UserModel } = require("../models/user.model");
const { RewardModel } = require("../models/reward.model");
const { CommissionIncome } = require("../models/commission.model");
const {
  getDownlineArray,
  getDirectPartnersDownlines,
  getDownlineTree,
  calculateWeeklyTeamsABC,
} = require("../utils/getteams.downline");
const ethers = require("ethers");
const ROIHistory = require("../models/roiHistory");
const {
  calculateDailyROIForUser,
  distributeGenerationROI,
} = require("../controllers/roi.controller");
const generationHistory = require("../models/generation.model");
const { IncomeModel } = require("../models/income.model");
const { levelIncomeCalculate } = require("../utils/levelIncome.calculation");

exports.getUser = async (req, res) => {
  try {
    const user = await UserModel.findById(req.user._id)
      .populate({ path: "incomeDetails", select: "income" })
      .populate({ path: "sponsor", select: "id username email -_id" });
    if (!user)
      return res
        .status(500)
        .json({ success: false, message: "User not found." });
    const activeUsers = await UserModel.countDocuments({
      sponsor: user._id,
      "active.isActive": true,
    });
    res.status(200).json({
      success: true,
      data: { ...user._doc, activeUsers },
      role: user.role,
      token: user.token.token,
      message: "Get Profile successfully.",
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.ProfilePictureUpdate = async (req, res) => {
  try {
    const { picture } = req.body;
    const user = await UserModel.findById(req.user._id);
    if (!user)
      return res
        .status(500)
        .json({ success: false, message: "User not found." });
    if (user.picture != picture) {
      user.picture = await uploadToImageKit(picture, "Profiles");
      await user.save();
    }
    res
      .status(200)
      .json({ success: true, message: "Profile Picture update successfully." });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.getDirectPartners = async (req, res) => {
  const userId = req.user._id;
  try {
    const partners = await UserModel.find({ sponsor: userId })
      .populate("partners")
      .sort({ createdAt: -1 });
    console.log(partners);
    res.status(200).json({
      success: true,
      data: partners,
      message: "Get Partners successfully.",
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.getTradingProfitIncomes = async (req, res) => {
  try {
    const userId = req.user._id;
    
    // Find all trading profit incomes for the user
    const history = await CommissionIncome.find({
      user: userId,
      type: "Trading Profit Income",
    })
      .populate({
        path: "user",
        select: "id username email",
        strictPopulate: false
      })
      .populate({
        path: "package",
        select: "-users",
        strictPopulate: false
      })
      .populate({
        path: "tx",
        select: "createdAt id investment",
        strictPopulate: false
      })
      .sort({ createdAt: -1 }); // Sort by newest first
    
    // Calculate total income
    const totalIncome = history.reduce(
      (sum, investment) => sum + (Number(investment.income) || 0),
      0
    );
    
    // Calculate today's income
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayLevelIncome = history.filter(
      (investment) => {
        if (!investment.createdAt) return false;
        const investmentDate = new Date(investment.createdAt);
        return investmentDate >= startOfToday;
      }
    );
    const todayTotal = todayLevelIncome.reduce(
      (sum, investment) => sum + (Number(investment.income) || 0),
      0
    );
    
    res.status(200).json({
      success: true,
      message: "Trading Profit Incomes Reports",
      data: { 
        history: history || [], 
        totalIncome: totalIncome || 0, 
        todayTotal: todayTotal || 0 
      },
    });
  } catch (error) {
    console.error("Error in getTradingProfitIncomes:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};
exports.getLevelIncomes = async (req, res) => {
  try {
    const history = await CommissionIncome.find({
      user: req.user._id,
      type: "Level Income",
    }).populate({ path: "user fromUser", select: "id account username" });
    const totalIncome = history.reduce(
      (sum, investment) => sum + investment.income,
      0
    );
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayLevelIncome = history.filter(
      (investment) => investment.createdAt >= startOfToday
    );
    const todayTotal = todayLevelIncome.reduce(
      (sum, investment) => sum + investment.income,
      0
    );
    res.status(200).json({
      success: true,
      message: "Level Incomes Reports",
      data: { history, totalIncome, todayTotal },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
exports.getMatchingIncomes = async (req, res) => {
  try {
    const history = await CommissionIncome.find({
      user: req.user._id,
      type: "Matching Income",
    });
    const totalIncome = history.reduce(
      (sum, investment) => sum + investment.income,
      0
    );
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayLevelIncome = history.filter(
      (investment) => investment.createdAt >= startOfToday
    );
    const todayTotal = todayLevelIncome.reduce(
      (sum, investment) => sum + investment.income,
      0
    );
    res.status(200).json({
      success: true,
      message: "Matching Income Reports",
      data: { history, totalIncome, todayTotal },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
exports.getGlobalAchieverIncomes = async (req, res) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({
        success: false,
        message: "User not authenticated",
      });
    }
    const history = await CommissionIncome.find({
      user: req.user._id,
      type: "Global Archive Reward",
    })
      .populate("user")
      .populate([{ path: "reward", select: "title investment" }]);
    const totalIncome = history.reduce(
      (sum, investment) => sum + investment.income,
      0
    );
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayLevelIncome = history.filter(
      (investment) => investment.createdAt >= startOfToday
    );
    const todayTotal = todayLevelIncome.reduce(
      (sum, investment) => sum + investment.income,
      0
    );
    res.status(200).json({
      success: true,
      message: "Global Archive Reward Reports",
      data: { history, totalIncome, todayTotal },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
exports.getRankRewardIncomes = async (req, res) => {
  try {
    const userId = req.user._id;
    
    // Get user's current team business
    const teamsData = await calculateWeeklyTeamsABC(userId);
    const currentTeamA = teamsData.teamABusiness || 0;
    const currentTeamB = teamsData.teamBBusiness || 0;
    const currentTeamC = teamsData.teamCBusiness || 0;
    
    // Get all ranks sorted by rankNumber
    const allRanks = await RewardModel.find({
      type: "Rank Reward",
      status: true,
      rankNumber: { $ne: null } // Ensure rankNumber exists
    }).sort({ rankNumber: 1 }).lean();
    
    // Debug: Log if no ranks found
    if (allRanks.length === 0) {
      console.log(`⚠️ No ranks found for user ${userId} - checking all ranks in DB`);
      const allRanksCheck = await RewardModel.find({ type: "Rank Reward" }).lean();
      console.log(`Total ranks in DB: ${allRanksCheck.length}, Active: ${allRanksCheck.filter(r => r.status === true).length}`);
    }
    
    // Get rank reward history
    const history = await CommissionIncome.find({
      user: userId,
      type: "Rank Reward",
    })
      .populate({ 
        path: "reward", 
        select: "id title investment rewardAmount rankNumber type status",
        strictPopulate: false 
      })
      .select('id amount income reward package tx user fromUser percentage rewardPaid legBreakdown totalWeeks weeklyDistribution currentWeek type status createdAt updatedAt')
      .sort({ createdAt: -1 })
      .lean();
    
    // Create a map of achieved ranks by rankNumber
    const achievedRanksMap = new Map();
    history.forEach((reward) => {
      if (reward.reward && reward.reward.rankNumber) {
        achievedRanksMap.set(reward.reward.rankNumber, reward);
      }
    });
    
    // Calculate totals
    const totalIncome = history.reduce((sum, reward) => sum + (Number(reward.income) || 0), 0);
    const totalRewards = history.length;
    
    // Calculate rank-wise carry-forward
    let cumulativeCarryForwardA = 0;
    let cumulativeCarryForwardB = 0;
    let cumulativeCarryForwardC = 0;
    
    // Track the highest achieved rank to know where to start adding current business
    const achievedRankNumbers = Array.from(achievedRanksMap.keys()).sort((a, b) => b - a);
    const highestAchievedRank = achievedRankNumbers.length > 0 ? achievedRankNumbers[0] : 0;
    
    // Flag to track if we've added current business for unachieved ranks
    let currentBusinessAdded = false;
    
    const rankWiseData = allRanks.map((rank) => {
      // Calculate required business for this rank (50:25:25)
      const requiredTeamA = rank.investment * 0.50;
      const requiredTeamB = rank.investment * 0.25;
      const requiredTeamC = rank.investment * 0.25;
      
      // Check if user achieved this rank
      const achievedReward = achievedRanksMap.get(rank.rankNumber);
      const isAchieved = !!achievedReward;
      
      let usedTeamA = 0;
      let usedTeamB = 0;
      let usedTeamC = 0;
      let availableTeamA = 0;
      let availableTeamB = 0;
      let availableTeamC = 0;
      let carryForwardA = 0;
      let carryForwardB = 0;
      let carryForwardC = 0;
      
      if (isAchieved) {
        // Get actual data from history for achieved ranks
        const teamBreakdown = achievedReward.legBreakdown || [];
        const teamA = teamBreakdown.find(t => t.team === 'A');
        const teamB = teamBreakdown.find(t => t.team === 'B');
        const teamC = teamBreakdown.find(t => t.team === 'C');
        
        usedTeamA = teamA?.usedBusiness || requiredTeamA;
        usedTeamB = teamB?.usedBusiness || requiredTeamB;
        usedTeamC = teamC?.usedBusiness || requiredTeamC;
        
        availableTeamA = teamA?.availableBusiness || 0;
        availableTeamB = teamB?.availableBusiness || 0;
        availableTeamC = teamC?.availableBusiness || 0;
        
        // ✅ FIXED: Carry forward calculation for achieved ranks - NO CASCADING
        // Each team's excess goes to SAME team in next rank
        // - Team A excessBusiness -> Next rank's Team A
        // - Team B excessBusiness -> Next rank's Team B
        // - Team C excessBusiness -> Next rank's Team C
        carryForwardA = Math.max(0, teamA?.excessBusiness || 0); // Team A excess -> Next rank's Team A
        carryForwardB = Math.max(0, teamB?.excessBusiness || 0); // Team B excess -> Next rank's Team B
        carryForwardC = Math.max(0, teamC?.excessBusiness || 0); // Team C excess -> Next rank's Team C
      } else {
        // Not achieved - calculate what would be available
        if (highestAchievedRank === 0) {
          // No ranks achieved yet - use current business directly for first rank
          if (rank.rankNumber === 1) {
            availableTeamA = currentTeamA;
            availableTeamB = currentTeamB;
            availableTeamC = currentTeamC;
            currentBusinessAdded = true;
          } else {
            // For subsequent ranks, use carry-forward from previous rank
            availableTeamA = cumulativeCarryForwardA;
            availableTeamB = cumulativeCarryForwardB;
            availableTeamC = cumulativeCarryForwardC;
          }
        } else if (rank.rankNumber > highestAchievedRank && !currentBusinessAdded) {
          // This is the first unachieved rank after highest achieved rank
          // Available = carry-forward from previous ranks + current business
          availableTeamA = cumulativeCarryForwardA + currentTeamA;
          availableTeamB = cumulativeCarryForwardB + currentTeamB;
          availableTeamC = cumulativeCarryForwardC + currentTeamC;
          currentBusinessAdded = true;
        } else {
          // For subsequent unachieved ranks, only use carry-forward from previous rank
          availableTeamA = cumulativeCarryForwardA;
          availableTeamB = cumulativeCarryForwardB;
          availableTeamC = cumulativeCarryForwardC;
        }
        
        // ✅ FIXED: NO CASCADING - Each team's excess goes to SAME team in next rank
        // Team A excess -> Next rank's Team A
        // Team B excess -> Next rank's Team B
        // Team C excess -> Next rank's Team C
        carryForwardA = Math.max(0, availableTeamA - requiredTeamA); // Team A excess -> Next rank's Team A
        carryForwardB = Math.max(0, availableTeamB - requiredTeamB); // Team B excess -> Next rank's Team B
        carryForwardC = Math.max(0, availableTeamC - requiredTeamC); // Team C excess -> Next rank's Team C
      }
      
      // Update cumulative carry-forward for next rank
      cumulativeCarryForwardA = carryForwardA;
      cumulativeCarryForwardB = carryForwardB;
      cumulativeCarryForwardC = carryForwardC;
      
      return {
        rankNumber: rank.rankNumber,
        title: rank.title,
        investment: rank.investment,
        rewardAmount: rank.rewardAmount,
        isAchieved: isAchieved,
        requiredBusiness: {
          teamA: requiredTeamA,
          teamB: requiredTeamB,
          teamC: requiredTeamC,
          total: rank.investment
        },
        availableBusiness: {
          teamA: availableTeamA,
          teamB: availableTeamB,
          teamC: availableTeamC,
          total: availableTeamA + availableTeamB + availableTeamC
        },
        usedBusiness: isAchieved ? {
          teamA: usedTeamA,
          teamB: usedTeamB,
          teamC: usedTeamC,
          total: usedTeamA + usedTeamB + usedTeamC
        } : null,
        carryForward: {
          teamA: carryForwardA,
          teamB: carryForwardB,
          teamC: carryForwardC,
          total: carryForwardA + carryForwardB + carryForwardC
        }
      };
    });
    
    // Get the latest carry-forward (from the last rank processed)
    let latestCarryForward = { teamA: 0, teamB: 0, teamC: 0 };
    
    if (rankWiseData.length > 0) {
      // Use carry-forward from the last rank
      latestCarryForward = rankWiseData[rankWiseData.length - 1].carryForward;
      console.log(`✅ Using carry-forward from rankWiseData:`, latestCarryForward);
    } else {
      // No rank data calculated - need to calculate carry-forward
      if (allRanks.length === 0) {
        // No ranks found in database - calculate carry-forward for first rank based on current business
        // Assuming first rank would require $1,250 (625, 312.50, 312.50) as per image
        const firstRankTarget = 1250; // Default first rank target
        const requiredTeamA = firstRankTarget * 0.50;
        const requiredTeamB = firstRankTarget * 0.25;
        const requiredTeamC = firstRankTarget * 0.25;
        
        latestCarryForward = {
          teamA: Math.max(0, currentTeamA - requiredTeamA),
          teamB: Math.max(0, currentTeamB - requiredTeamB),
          teamC: Math.max(0, currentTeamC - requiredTeamC)
        };
        console.log(`⚠️ No ranks in DB - calculated carry-forward for default rank 1:`, latestCarryForward);
      } else {
        // Ranks exist but rankWiseData is empty (shouldn't happen, but handle it)
        // Calculate for first rank
        const firstRank = allRanks[0];
        if (firstRank && firstRank.investment) {
          const requiredTeamA = firstRank.investment * 0.50;
          const requiredTeamB = firstRank.investment * 0.25;
          const requiredTeamC = firstRank.investment * 0.25;
          
          latestCarryForward = {
            teamA: Math.max(0, currentTeamA - requiredTeamA),
            teamB: Math.max(0, currentTeamB - requiredTeamB),
            teamC: Math.max(0, currentTeamC - requiredTeamC)
          };
          console.log(`⚠️ Ranks exist but rankWiseData empty - calculated for first rank:`, latestCarryForward);
        } else {
          console.log(`⚠️ First rank missing investment data`);
        }
      }
    }
    
    // Format history with Team A, B, C breakdown
    const formattedHistory = history.map((reward) => {
      // legBreakdown contains Team A, B, C data
      const teamBreakdown = reward.legBreakdown || [];
      const teamA = teamBreakdown.find(t => t.team === 'A') || null;
      const teamB = teamBreakdown.find(t => t.team === 'B') || null;
      const teamC = teamBreakdown.find(t => t.team === 'C') || null;
      
      // Calculate payment statistics
      const paidWeeks = reward.weeklyDistribution?.filter(w => w.status === 'Paid').length || 0;
      const pendingWeeks = reward.weeklyDistribution?.filter(w => w.status === 'Pending').length || 0;
      const cancelledWeeks = reward.weeklyDistribution?.filter(w => w.status === 'Cancelled').length || 0;
      const totalPaid = reward.weeklyDistribution?.filter(w => w.status === 'Paid')
        .reduce((sum, w) => sum + (Number(w.amount) || 0), 0) || 0;
      const totalPending = reward.weeklyDistribution?.filter(w => w.status === 'Pending')
        .reduce((sum, w) => sum + (Number(w.amount) || 0), 0) || 0;
      
      return {
        id: reward.id,
        reward: reward.reward ? {
          id: reward.reward.id || null,
          title: reward.reward.title || null,
          rankNumber: reward.reward.rankNumber || null,
          investment: reward.reward.investment || null,
          rewardAmount: reward.reward.rewardAmount || null
        } : null,
        amount: reward.amount, // Total business used for this rank
        income: reward.income, // Total income received so far
        rewardPaid: reward.rewardPaid, // 'Pending' | 'Completed' | 'Rejected'
        status: reward.status,
        // Team A, B, C Breakdown
        teamBreakdown: {
          teamA: teamA ? {
            availableBusiness: teamA.availableBusiness || 0,
            usedBusiness: teamA.usedBusiness || 0,
            excessBusiness: teamA.excessBusiness || 0,
            percentage: teamA.percentage || 0
          } : null,
          teamB: teamB ? {
            availableBusiness: teamB.availableBusiness || 0,
            usedBusiness: teamB.usedBusiness || 0,
            excessBusiness: teamB.excessBusiness || 0,
            percentage: teamB.percentage || 0
          } : null,
          teamC: teamC ? {
            availableBusiness: teamC.availableBusiness || 0,
            usedBusiness: teamC.usedBusiness || 0,
            excessBusiness: teamC.excessBusiness || 0,
            percentage: teamC.percentage || 0
          } : null
        },
        // Weekly Distribution Details
        weeklyDistribution: {
          totalWeeks: reward.totalWeeks || 0,
          currentWeek: reward.currentWeek || 0,
          paidWeeks: paidWeeks,
          pendingWeeks: pendingWeeks,
          cancelledWeeks: cancelledWeeks,
          totalPaid: totalPaid,
          totalPending: totalPending,
          weeks: reward.weeklyDistribution || []
        },
        createdAt: reward.createdAt,
        updatedAt: reward.updatedAt
      };
    });
    
    res.status(200).json({
      success: true,
      message: "Rank Reward History",
      data: { 
        history: formattedHistory,
        totalIncome: totalIncome,
        totalRewards: totalRewards,
        // Current Team Business
        currentTeamBusiness: {
          teamA: currentTeamA,
          teamB: currentTeamB,
          teamC: currentTeamC,
          total: currentTeamA + currentTeamB + currentTeamC
        },
        // Rank-wise data with carry-forward
        rankWiseData: rankWiseData,
        // Current Carry-Forward (from latest rank calculation)
        carryForward: {
          teamA: latestCarryForward.teamA || 0,
          teamB: latestCarryForward.teamB || 0,
          teamC: latestCarryForward.teamC || 0
        },
        // Available Business for Next Rank (Current + Carry-Forward)
        availableForNextRank: {
          teamA: currentTeamA + (latestCarryForward.teamA || 0),
          teamB: currentTeamB + (latestCarryForward.teamB || 0),
          teamC: currentTeamC + (latestCarryForward.teamC || 0),
          total: (currentTeamA + (latestCarryForward.teamA || 0)) +
                 (currentTeamB + (latestCarryForward.teamB || 0)) +
                 (currentTeamC + (latestCarryForward.teamC || 0))
        }
      },
    });
  } catch (error) {
    console.error("❌ Error in getRankRewardIncomes:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};
exports.getReferralIncomes = async (req, res) => {
  try {
    const history = await CommissionIncome.find({
      user: req.user._id,
      type: "Referral Income",
    }).populate([{ path: "user fromUser", select: "id account username" }]);
    const totalIncome = history.reduce(
      (sum, investment) => sum + investment.income,
      0
    );
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayReferralIncome = history.filter(
      (investment) => investment.createdAt >= startOfToday
    );
    const todayTotal = todayReferralIncome.reduce(
      (sum, investment) => sum + investment.income,
      0
    );
    res.status(200).json({
      success: true,
      message: "Referral Incomes Reports",
      data: { history, totalIncome, todayTotal },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
exports.getInvestmentReports = async (req, res) => {
  try {
    const history = await TransactionModel.find({
      user: req.user._id,
      type: "Deposit",
    }).sort({ createdAt: -1 });
    const totalIncome = history.reduce(
      (total, investment) => total + investment.investment,
      0
    );
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayInvestments = history.filter(
      (txn) => txn.createdAt >= startOfToday
    );
    const todayTotal = todayInvestments.reduce(
      (sum, txn) => sum + txn.investment,
      0
    );
    res.status(200).json({
      success: true,
      message: "Wallet Recharge Investment Reports",
      data: { history, totalIncome, todayTotal },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.getWithdrawalReports = async (req, res) => {
  try {
    const history = await TransactionModel.find({
      user: req.user._id,
      type: "Withdrawal",
    })
    .populate("user", "id username email")
    .sort({ createdAt: -1 });
    const totalIncome = history.reduce(
      (total, investment) => total + investment.investment,
      0
    );
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayInvestments = history.filter(
      (txn) => txn.createdAt >= startOfToday
    );
    const todayTotal = todayInvestments.reduce(
      (sum, txn) => sum + txn.investment,
      0
    );
    res.status(200).json({
      success: true,
      message: "Withdrawal History",
      data: { history, totalIncome, todayTotal },
    });
  } catch (error) {
    console.log(error);
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.getIncomeSummary = async (req, res) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({
        success: false,
        message: "User not authenticated",
      });
    }
    const userId = new mongoose.Types.ObjectId(req.user._id);

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const todayEnd = new Date();
    todayEnd.setHours(23, 59, 59, 999);

    const capitalize = (str) => str.charAt(0).toUpperCase() + str.slice(1);
    const partners = await UserModel.countDocuments({ sponsor: userId });
    const partnerActive = await UserModel.countDocuments({
      sponsor: userId,
      "active.isActive": true,
    });
    const partnerInactive = await UserModel.countDocuments({
      sponsor: userId,
      "active.isActive": false,
    });

    const incomeSources = {
      liveTrading: {
        model: CommissionIncome,
        field: "income",
        match: { type: "Live Trading Income" },
      },
      trading: {
        model: CommissionIncome,
        field: "income",
        match: { type: "Trading Profit Income" },
      },
      level: {
        model: CommissionIncome,
        field: "income",
        match: { type: "Level Income" },
      },
      globalAchiever: {
        model: CommissionIncome,
        field: "income",
        match: { type: "Global Archive Reward" },
      },
      matching: {
        model: CommissionIncome,
        field: "income",
        match: { type: "Matching Income" },
      },
      rankReward: {
        model: CommissionIncome,
        field: "income",
        match: { type: "Rank Reward" },
      },
      referral: {
        model: CommissionIncome,
        field: "income",
        match: { type: "Referral Income" },
      },
      transaction: {
        model: TransactionModel,
        field: "investment",
        match: { type: "Deposit" },
      },
      withdraw: {
        model: TransactionModel,
        field: "investment",
        match: { type: "Withdrawal" },
      },
  
    };
    const results = {};
    let totalIncome = 0;
    let todayIncome = 0;

    const promises = [];

    for (const key in incomeSources) {
      const { model, field, match = {} } = incomeSources[key];
      const baseMatch = { user: userId, ...match };

      // Total income per source
      promises.push(
        model.aggregate([
          { $match: baseMatch },
          { $group: { _id: null, total: { $sum: `$${field}` } } },
        ])
      );
      // Today's income per source
      promises.push(
        model.aggregate([
          {
            $match: {
              ...baseMatch,
              createdAt: { $gte: todayStart, $lte: todayEnd },
            },
          },
          { $group: { _id: null, total: { $sum: `$${field}` } } },
        ])
      );
    }

    const allResults = await Promise.all(promises);

    Object.keys(incomeSources).forEach((key, i) => {
      const total = allResults[i * 2]?.[0]?.total || 0;
      const today = allResults[i * 2 + 1]?.[0]?.total || 0;

      results[`total${capitalize(key)}`] = total;
      results[`today${capitalize(key)}`] = today;

      if (
        ["trading", "level", "matching", "globalAchiever", "referral"].includes(
          key
        )
      ) {
        totalIncome += total;
        todayIncome += today;
      }
    });
    
    // Store the calculated totalIncome sum in results for frontend "Group Trading" display
    // This is the sum of trading+level+matching+globalAchiever+referral
    // Note: We use totalIncomeSum to avoid conflict with results.totalIncome which gets overwritten later
    results.totalIncomeSum = totalIncome;
    
    // Also store it as totalIncomeGroupTrading for clarity (this is what frontend uses for "Group Trading")
    results.totalIncomeGroupTrading = totalIncome;
    const directPartnersData = await getDirectPartnersDownlines({ userId }) || {};
    const { powerLagBusiness = 0, weakerLagBusiness = 0 } = directPartnersData;
    const leftTotal = powerLagBusiness || 0;
    const rightTotal = weakerLagBusiness || 0;
    const maxSideBussiness = Math.min(leftTotal, rightTotal);
    const minSideBussiness = Math.max(leftTotal, rightTotal);
    const totalGlobalBussiness = Number(maxSideBussiness + minSideBussiness);
    const totalRankBussiness = Math.min(leftTotal, rightTotal);

    const downlineData = await getDownlineArray({
      userId,
      listShow: false,
    }) || {};
    const { downlineUserIds = [] } = downlineData;
    const totalTeamTransaction = (downlineUserIds && downlineUserIds.length > 0) ? (await TransactionModel.aggregate([
      {
        $match: {
          user: { $in: downlineUserIds },
          type: "Deposit",
          status: "Completed",
        },
      },
      { $group: { _id: null, total: { $sum: "$investment" } } },
    ]))?.[0]?.total || 0 : 0;

    const todayTeamTransaction = (downlineUserIds && downlineUserIds.length > 0) ? (await TransactionModel.aggregate([
      {
        $match: {
          user: { $in: downlineUserIds },
          createdAt: { $gte: todayStart, $lte: todayEnd },
          type: "Deposit",
          status: "Completed",
        },
      },
      { $group: { _id: null, total: { $sum: "$investment" } } },
    ]))?.[0]?.total || 0 : 0;
    
    // Get user and income details
    const user = await UserModel.findById(userId).select("incomeDetails");
    let currentIncome = 0;
    let totalIncomeFromDB = 0;
    let availableBalance = 0;
    let actualTotalIncome = 0;
    
    // Calculate total income same as frontend "All Type of Income" calculation
    // Frontend shows: Trading Profit + Group Trading + Promo Bonus + Global Profit
    // This matches what user sees in the dashboard ($13.61)
    const tradingIncome = Number(results.totalTrading || 0);
    
    // Group Trading = totalLevel (level income only)
    // This is what frontend uses for "Group Trading" display
    const groupTradingIncome = Number(results.totalLevel || 0);
    
    const promoBonusIncome = Number(results.totalReferral || 0);
    const globalProfitIncome = Number(results.totalGlobalAchiever || 0);
    
    // Calculate total income same as frontend (matching "All Type of Income" display)
    // Formula: Trading + Group Trading + Promo Bonus + Global Profit
    // This gives us the $13.61 that user sees on dashboard
    const calculatedTotalIncome = tradingIncome + groupTradingIncome + promoBonusIncome + globalProfitIncome;
    
    // Use calculated total (this is what user sees on dashboard)
    actualTotalIncome = calculatedTotalIncome;
    
    // Get user income details for reference (if available)
    if (user && user.incomeDetails) {
      const incomeDetail = await IncomeModel.findById(user.incomeDetails).select("income.currentIncome income.totalIncome");
      if (incomeDetail) {
        currentIncome = Number(incomeDetail.income.currentIncome) || 0;
        totalIncomeFromDB = Number(incomeDetail.income.totalIncome) || 0;
      }
    }
    
    // ALWAYS calculate availableBalance from actualTotalIncome and withdrawals
    // This ensures consistency regardless of whether user/incomeDetails exists
    // Get all withdrawals (completed + processing) to calculate available balance
    const allWithdrawals = await TransactionModel.find({
      user: userId,
      type: "Withdrawal",
      status: { $in: ["Completed", "Processing"] }
    });
    
    const totalAllWithdrawals = allWithdrawals.reduce(
      (sum, w) => sum + (Number(w.investment) || 0),
      0
    );
    
    // ✅ Get only Completed withdrawals for "Total Withdrawal" card display
    const completedWithdrawals = await TransactionModel.find({
      user: userId,
      type: "Withdrawal",
      status: "Completed"
    });
    
    const totalCompletedWithdrawals = completedWithdrawals.reduce(
      (sum, w) => sum + (Number(w.investment) || 0),
      0
    );
    
    // Available balance = Total Income Earned (all 4 income types) - All Withdrawals (completed + processing)
    // This shows the user exactly what they can withdraw from their total income
    // Formula: Trading + Group Trading (Level) + Promo Bonus + Global Profit - Withdrawals
    availableBalance = Math.max(0, actualTotalIncome - totalAllWithdrawals);
    
    // Update results.totalWithdraw to include processing withdrawals for frontend
    // This ensures frontend can calculate available balance correctly
    results.totalWithdraw = totalAllWithdrawals;
    // ✅ Add totalCompletedWithdraw for "Total Withdrawal" card (only completed withdrawals)
    results.totalCompletedWithdraw = totalCompletedWithdrawals;
    
    // Debug log to verify calculation
    console.log('Income Summary Calculation:', {
      userId: userId.toString(),
      tradingIncome: Number(results.totalTrading || 0),
      groupTradingIncome: Number(results.totalLevel || 0),
      promoBonusIncome: Number(results.totalReferral || 0),
      globalProfitIncome: Number(results.totalGlobalAchiever || 0),
      totalIncomeEarned: actualTotalIncome,
      totalWithdrawals: results.totalWithdraw || 0,
      availableBalance: availableBalance,
      breakdown: {
        totalTrading: results.totalTrading,
        totalLevel: results.totalLevel,
        totalMatching: results.totalMatching,
        totalGlobalAchiever: results.totalGlobalAchiever,
        totalReferral: results.totalReferral,
        totalIncomeSum: results.totalIncomeSum || totalIncome,
        groupTradingIncome: Number(results.totalIncomeSum || totalIncome || 0),
        calculatedTotal: actualTotalIncome
      }
    });
    
    // Before returning, ensure totalIncome in results is preserved for frontend "Group Trading" display
    // The totalIncome variable (line 767 sum) should be available as totalIncomeSum
    // But frontend expects results.totalIncome for "Group Trading", so we need to preserve it
    // However, we're also setting totalIncome in response which might conflict
    // Solution: Keep totalIncomeSum in results, and frontend can use it or totalIncome
    
    return res
      .status(200)
      .json({
        success: true,
        message: "Get User Income Summary",
        data: {
          ...results,
          totalIncome, // This is the sum variable (trading+level+matching+global+referral) for "Group Trading"
          todayIncome,
          partners,
          partnerActive,
          partnerInactive,
          totalGlobalBussiness,
          totalRankBussiness,
          todayTeamTransaction,
          totalTeamTransaction,
          totalDownlineUsers: (downlineUserIds && downlineUserIds.length > 0) ? downlineUserIds.length - 1 : 0,
          currentIncome, // Current income from DB (for reference)
          totalIncomeEarned: actualTotalIncome, // Total income earned (Trading + Group Trading + Promo Bonus + Global Profit) = $13.61
          availableBalance, // Available balance for withdrawal = Total Income - All Withdrawals
          totalCompletedWithdraw: totalCompletedWithdrawals, // ✅ Total completed withdrawals (for "Total Withdrawal" card)
        },
      });
  } catch (error) {
    console.error("Get Income Summary Error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal Server Error",
    });
  }
};

// exports.getIncomeSummary = async (req, res) => {
//   try {
//     const userId = req.user._id;

//     // Recursive helper to get all downline IDs
//     const getDownlineIds = async (ids) => {
//       if (!ids.length) return [];

//       const users = await UserModel.find({ _id: { $in: ids } })
//         .select("leftChild rightChild")
//         .lean();

//       const nextLevelIds = [];
//       users.forEach((user) => {
//         if (user.leftChild) nextLevelIds.push(user.leftChild);
//         if (user.rightChild) nextLevelIds.push(user.rightChild);
//       });

//       const deeperIds = await getDownlineIds(nextLevelIds);
//       return [...nextLevelIds, ...deeperIds];
//     };

//     // Get all downlines
//     const downlineIds = await getDownlineIds([userId]);
//     const totalDownlines = downlineIds.length;

//     // Get user and partners
//     const user = await UserModel.findById(userId).populate("partners").lean();
//     const totalPartners = user.partners.length;
//     const activePartners = user.partners.filter(
//       (p) => p.active?.isActive
//     ).length;
//     const inactivePartners = totalPartners - activePartners;

//     // Time for filtering today's data
//     const todayStart = new Date();
//     todayStart.setHours(0, 0, 0, 0);

//     // Get all transactions
//     const allTransactions = await TransactionModel.find({
//       user: userId,
//       status: "Completed",
//     }).lean();

//     // Withdrawals
//     const withdrawalTransactions = allTransactions.filter(
//       (t) => t.type === "Withdrawal"
//     );
//     const totalWithdrawal = withdrawalTransactions.reduce(
//       (sum, t) => sum + (t.investment || 0),
//       0
//     );
//     const todayWithdrawal = withdrawalTransactions
//       .filter((t) => new Date(t.createdAt) >= todayStart)
//       .reduce((sum, t) => sum + (t.investment || 0), 0);

//     // Investments
//     const depositTransactions = allTransactions.filter(
//       (t) => t.type === "Deposit"
//     );
//     const totalInvestment = depositTransactions.reduce(
//       (sum, t) => sum + (t.investment || 0),
//       0
//     );
//     const todayInvestment = depositTransactions
//       .filter((t) => new Date(t.createdAt) >= todayStart)
//       .reduce((sum, t) => sum + (t.investment || 0), 0);

//     // Fetch income details with commission history
//     const incomeDoc = await IncomeModel.findOne({ user: userId }).populate([
//       { path: "referralIncome.history", model: "Commission" },
//       { path: "levelIncome.history", model: "Commission" },
//       { path: "matchingIncome.history", model: "Commission" },
//       { path: "monthlyIncome.history", model: "Commission" },
//       { path: "globalAchieverIncome.history", model: "Commission" },
//       { path: "liveIncome.history", model: "Commission" },
//       { path: "rankRewardIncome.history", model: "Commission" },
//       { path: "withdrawal.history", model: "Transaction" },
//     ]);

//     if (!incomeDoc) {
//       return res.status(404).json({
//         success: false,
//         message: "Income data not found.",
//       });
//     }

//     // Helpers
//     const isToday = (date) =>
//       new Date(date).toDateString() === new Date().toDateString();

//     const calculateTodayIncome = (history = []) =>
//       history
//         .filter((item) => isToday(item.createdAt))
//         .reduce((sum, item) => sum + (item.amount || item.investment || 0), 0);

//     // Calculate today's income for each category
//     const referralToday = calculateTodayIncome(
//       incomeDoc.referralIncome?.history
//     );
//     const levelToday = calculateTodayIncome(incomeDoc.levelIncome?.history);
//     const matchingToday = calculateTodayIncome(
//       incomeDoc.matchingIncome?.history
//     );
//     const monthlyToday = calculateTodayIncome(incomeDoc.monthlyIncome?.history);
//     const globalToday = calculateTodayIncome(
//       incomeDoc.globalAchieverIncome?.history
//     );
//     const liveToday = calculateTodayIncome(incomeDoc.liveIncome?.history);
//     const rankToday = calculateTodayIncome(incomeDoc.rankRewardIncome?.history);

//     // Combine all to get today's total current income
//     const todayCurrentIncome =
//       referralToday +
//       levelToday +
//       matchingToday +
//       monthlyToday +
//       globalToday +
//       liveToday +
//       rankToday;

//     // Final response
//     const response = {
//       currentIncome: incomeDoc.income?.currentIncome || 0,
//       currentIncomeToday: todayCurrentIncome, // ✅ NEW FIELD
//       totalIncome: incomeDoc.income?.totalIncome || 0,
//       depositWallet: incomeDoc.income?.depositWallet || 0,

//       referralIncomeTotal: incomeDoc.referralIncome?.income || 0,
//       referralIncomeToday: referralToday,

//       levelIncomeTotal: incomeDoc.levelIncome?.income || 0,
//       levelIncomeToday: levelToday,

//       matchingIncomeTotal: incomeDoc.matchingIncome?.income || 0,
//       matchingIncomeToday: matchingToday,
//       matchingIncomeNextPayoutDate:
//         incomeDoc.matchingIncome?.nextPayoutDate || null,

//       monthlyIncomeTotal: incomeDoc.monthlyIncome?.income || 0,
//       monthlyIncomeToday: monthlyToday,

//       globalAchieverIncomeTotal: incomeDoc.globalAchieverIncome?.income || 0,
//       globalAchieverIncomeToday: globalToday,

//       liveIncomeTotal: incomeDoc.liveIncome?.income || 0,
//       liveIncomeToday: liveToday,

//       rankRewardIncomeTotal: incomeDoc.rankRewardIncome?.income || 0,
//       rankRewardIncomeToday: rankToday,

//       withdrawalTotal: totalWithdrawal,
//       withdrawalToday: todayWithdrawal,

//       totalInvestment,
//       todayInvestment,

//       totalPartners,
//       activePartners,
//       inactivePartners,
//       totalDownlines,
//     };

//     return res.json({
//       success: true,
//       message: "Income summary fetched successfully",
//       data: response,
//     });
//   } catch (err) {
//     console.error("Error fetching income summary:", err);
//     return res.status(500).json({
//       success: false,
//       message: err.message || "Internal server error",
//     });
//   }
// };

exports.getRecentTransactions = async (req, res) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({
        success: false,
        message: "User not authenticated",
      });
    }
    const { _id: userId } = req.user;
    const transactions = await TransactionModel.find({ user: userId, type: "Deposit" })
      .sort({ createdAt: -1 })
      .limit(10);
    return res.status(200).json({
      success: true,
      data: transactions,
    });
  } catch (err) {
    console.error("❌ API Error:", err.message);
    return res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

exports.getIncomeHistory = async (req, res) => {
  try {
    const { _id: userId } = req.user;
    
    if (!userId) {
      console.error("❌ No userId found in req.user");
      return res.status(400).json({
        success: false,
        message: "User ID not found",
        data: []
      });
    }
    
    console.log(`🔍 Fetching Level Income for user: ${userId}`);
    
    // ✅ For Group Trading Profit page: Only return Level Income type
    // Other income types (Trading Profit, Referral Income, etc.) are filtered out
    const transactions = await CommissionIncome.find({ 
      user: userId,
      type: "Level Income" // ✅ Only Level Income for Group Trading Profit page
      // ✅ Removed status filter - show all Level Income records (Completed, Pending, etc.)
    })
      .select('id amount income reward package tx user fromUser percentage leftBusiness rightBusiness level days rewardPaid legBreakdown totalWeeks weeklyDistribution currentWeek type status createdAt updatedAt')
      .populate({ path: 'user', select: 'id username email', strictPopulate: false })
      .populate({ path: 'fromUser', select: 'id username email', strictPopulate: false })
      .populate({ path: 'package', select: 'title', strictPopulate: false })
      .populate({ path: 'reward', select: 'title', strictPopulate: false })
      .sort({ createdAt: -1 })
      .lean(); // ✅ Removed .limit(10) to show all Level Income records
    
    console.log(`📊 Level Income records found for user ${userId}: ${transactions.length}`);
    
    // Debug: Check if any records exist at all for this user
    const allUserRecords = await CommissionIncome.countDocuments({ user: userId });
    const levelIncomeCount = await CommissionIncome.countDocuments({ user: userId, type: "Level Income" });
    console.log(`📈 Total CommissionIncome records for user: ${allUserRecords}, Level Income: ${levelIncomeCount}`);
    
    if (transactions.length === 0) {
      console.log(`⚠️ No Level Income records found for user ${userId}. Checking all income types...`);
      const incomeTypes = await CommissionIncome.distinct('type', { user: userId });
      console.log(`📋 Available income types for this user:`, incomeTypes);
    }
    
    // Format transactions to ensure custom id is included and user/fromUser have custom id
    const formattedTransactions = transactions.map(transaction => {
      const formatted = {
        ...transaction,
        id: transaction.id || null, // Ensure custom id is included
      };
      
      // Replace user _id with custom id if user is populated
      if (transaction.user && typeof transaction.user === 'object') {
        formatted.user = {
          id: transaction.user.id || null,
          username: transaction.user.username || null,
          email: transaction.user.email || null,
        };
      } else if (!transaction.user) {
        formatted.user = {
          id: null,
          username: null,
          email: null,
        };
      }
      
      // Replace fromUser _id with custom id if fromUser is populated
      if (transaction.fromUser && typeof transaction.fromUser === 'object') {
        formatted.fromUser = {
          id: transaction.fromUser.id || null,
          username: transaction.fromUser.username || null,
          email: transaction.fromUser.email || null,
        };
      } else if (!transaction.fromUser) {
        formatted.fromUser = {
          id: null,
          username: null,
          email: null,
        };
      }
      
      return formatted;
    });
    
    console.log(`✅ Returning ${formattedTransactions.length} Level Income records`);
    
    return res.status(200).json({
      success: true,
      data: formattedTransactions,
      message: formattedTransactions.length > 0 
        ? `Found ${formattedTransactions.length} Level Income records` 
        : "No Level Income records found"
    });
  } catch (err) {
    console.error("❌ API Error:", err.message);
    return res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
}
exports.GlobalAchieverLeaderBoard = async (req, res) => {
  try {
    const user = await UserModel.findById(req.user._id, {
      _id: 1,
      investment: 1,
    });
    const rewards = await RewardModel.find(
      { status: true, type: "Global Archive Reward" },
      { reward: 0, picture: 0, updatedAt: 0 }
    );
    const { powerLagBusiness, weakerLagBusiness } =
      await getDirectPartnersDownlines({ userId: user._id });
    // const { left, right } = await getDownlineArray({ userId: user._id });
    // const leftTotal = left.reduce((total, partner) => total + Number(partner.investment || 0), 0);
    // const rightTotal = right.reduce((total, partner) => total + Number(partner.investment || 0), 0);
    const leftTotal = powerLagBusiness;
    const rightTotal = weakerLagBusiness;

    // console.log({ leftTotal, rightTotal })
    const maxSideBussiness = Math.min(leftTotal, rightTotal);
    const minSideBussiness = Math.max(leftTotal, rightTotal);
    // const isValid4060 = maxSideBussiness * 1.5 >= minSideBussiness;
    const totalBussiness = Number(maxSideBussiness + minSideBussiness);
    let filterReward = [];
    for (const reward of rewards) {
      const rewardAchieve = await CommissionIncome.findOne({
        type: "Global Archive Reward",
        reward: reward._id,
        user: user._id,
      });
      const isAchieved =
        reward.users.includes(user._id) && totalBussiness >= reward.investment;
      filterReward.push({
        ...reward._doc,
        totalBussiness,
        leftSideBussiness: leftTotal,
        rightSideBussiness: rightTotal,
        users: null,
        createdAt: rewardAchieve?.createdAt || null,
        status: isAchieved ? "Achieved" : "Waiting",
      });
    }
    res.json({
      success: true,
      message: "Global achiever leaderboard fetched successfully",
      data: filterReward,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.RankRewardLeaderBoard = async (req, res) => {
  try {
    const user = await UserModel.findById(req.user._id, {
      _id: 1,
      investment: 1,
    });
    const rewards = await RewardModel.find(
      { status: true, type: "Rank Reward" },
      { percentage: 0, picture: 0, updatedAt: 0 }
    );
    // const { downlineUserIds } = await getDownlineArray({ userId: user._id });

    // // Calculate total downline sales
    // const [totalBussinessInvestment] = await TransactionModel.aggregate([
    //     { $match: { user: { $in: downlineUserIds }, type: "Deposit", status: "Completed" } },
    //     { $group: { _id: null, total: { $sum: "$investment" } } }
    // ]);
    // const totalBussiness = totalBussinessInvestment?.total || 0;

    const { powerLagBusiness, weakerLagBusiness } =
      await getDirectPartnersDownlines({ userId: user._id });
    const leftTotal = powerLagBusiness;
    const rightTotal = weakerLagBusiness;
    const totalBussiness = Math.min(leftTotal, rightTotal);

    let filterReward = [];
    for (const reward of rewards) {
      const rewardAchieve = await CommissionIncome.findOne({
        type: "Rank Reward",
        reward: reward._id,
        user: user._id,
      }).sort({ investment: 1 });
      const isAchieved =
        reward.users.includes(user._id) && totalBussiness >= reward.investment;
      filterReward.push({
        ...reward._doc,
        users: null,
        totalBussiness,
        powerLagBusiness,
        weakerLagBusiness,
        payType: rewardAchieve?.rewardPaid
          ? rewardAchieve?.rewardPaid == "Pending"
            ? rewardAchieve?.rewardPaid
            : rewardAchieve?.rewardPaid == "Processing"
            ? rewardAchieve?.rewardPaid
            : "Completed"
          : "Not Applied",
        createdAt: rewardAchieve?.createdAt || null,
        status: isAchieved ? "Achieved" : "Waiting",
      });
    }
    filterReward.sort((a, b) => a.investment - b.investment);
    res.json({
      success: true,
      message: "Rank leaderboard fetched successfully",
      data: filterReward,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.getDownlineTree = async (req, res) => {
  try {
    const { downline } = await getDownlineArray({
      userId: req.user._id,
      listShow: true,
    });
    return res
      .status(200)
      .json({ success: true, message: "Get Downline", data: downline });
  } catch (error) {
    console.log(error);
    res.status(500).json({ success: false, message: error.message });
  }
};

const COMPANY_WALLET = process.env.WALLET_ADDRESS;

console.log("Company Wallet Address", COMPANY_WALLET);

// ✅ Blockchain provider (Infura/Alchemy RPC URL)
const provider = new ethers.JsonRpcProvider(process.env.BSC_RPC);
exports.PackageInvestment = async (req, res) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const userId = req.user._id;
    const { amount, txnHash, fromWalletAddress, toWalletAddress } = req.body;

    if (!amount || amount <= 0) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid amount" });
    }

    if (!txnHash || !fromWalletAddress) {
      return res.status(400).json({
        success: false,
        message: "Transaction hash & wallet address required",
      });
    }

    const user = await UserModel.findById(userId).session(session);
    if (!user) {
      return res
        .status(404)
        .json({ success: false, message: "User not found" });
    }

    // Blockchain verification
    const tx = await provider.getTransaction(txnHash);
    if (!tx)
      return res.status(400).json({
        success: false,
        message: "Transaction not found on blockchain",
      });

    const receipt = await provider.getTransactionReceipt(txnHash);
    if (!receipt || receipt.status !== 1) {
      return res.status(400).json({
        success: false,
        message: "Transaction failed or not confirmed yet",
      });
    }

    if (tx.from.toLowerCase() !== fromWalletAddress.toLowerCase()) {
      return res
        .status(400)
        .json({ success: false, message: "Transaction sender mismatch" });
    }

    // ✅ Update user investment
    user.investment = (user.investment || 0) + amount;
    
    // ✅ Activate user if not already active
    if (!user.active.isActive) {
      user.active.isActive = true;
      const activeDate = new Date();
      user.active.activeDate = activeDate;
      
      // Set rank deadlines: Rank 1 = 30 days, Rank 2 = 45 days from activation
      if (!user.rankEligibility) {
        user.rankEligibility = {
          isEligible: true,
          rank1Achieved: false,
          rank2Achieved: false,
          rank1Deadline: null,
          rank2Deadline: null
        };
      }
      user.rankEligibility.rank1Deadline = new Date(activeDate);
      user.rankEligibility.rank1Deadline.setDate(activeDate.getDate() + 30);
      
      user.rankEligibility.rank2Deadline = new Date(activeDate);
      user.rankEligibility.rank2Deadline.setDate(activeDate.getDate() + 45);
    }
    
    await user.save({ session });

    // ✅ Save transaction
    await TransactionModel.create(
      [
        {
          user: user._id,
          investment: amount,
          type: "Deposit",
          status: "Completed",
          clientAddress: fromWalletAddress,
          mainAddress: toWalletAddress,
          hash: txnHash,
          role: "USER",
        },
      ],
      { session }
    );

    await session.commitTransaction();
    session.endSession();

    // ✅ Promotion bonus generates immediately on every topup
    // Level 1: 3%, Level 2: 2%, Level 3: 1% - Only 3 levels get promo bonus
    // No trade profit requirement - generates immediately when referral topups
    if (user.sponsor) {
      try {
        const { levelIncomeCalculate } = require("../utils/levelIncome.calculation");
        await levelIncomeCalculate({
          userId: user._id,
          amount: Number(amount),
          levelPercentages: [0.03, 0.02, 0.01], // Only 3 levels - Level 1: 3%, Level 2: 2%, Level 3: 1%
          levelActive: false, // false = Promotion Bonus (Referral Income)
        });
        
        // ✅ Verify promo bonus was generated
        const { CommissionIncome } = require("../models/commission.model");
        const generatedBonuses = await CommissionIncome.find({
          fromUser: user._id,
          type: "Referral Income",
          amount: Number(amount),
          status: "Completed",
          createdAt: { $gte: new Date(Date.now() - 10000) } // Within last 10 seconds
        }).countDocuments();
        
        if (generatedBonuses > 0) {
          console.log(`✅ Promotion Bonus generated for topup (User: ${user.id || user._id}, Amount: ₹${amount}) - ${generatedBonuses} bonus(es) created`);
        } else {
          console.warn(`⚠️  WARNING: Promotion Bonus generation completed but no bonuses found for User: ${user.id || user._id}, Amount: ₹${amount}`);
        }
      } catch (error) {
        // ✅ FIX: Log error but don't fail the transaction since it's already committed
        console.error(`❌ ERROR: Failed to generate Promotion Bonus for User: ${user.id || user._id}, Amount: ₹${amount}`, error.message);
        console.error("Stack trace:", error.stack);
        // Note: Transaction is already committed, so we log the error for manual review
      }
    }

    return res.status(200).json({
      success: true,
      message: "Investment successful via blockchain wallet",
      data: { investment: user.investment },
    });
  } catch (err) {
    await session.abortTransaction();
    session.endSession();
    console.error("❌ PackageInvestment Error:", err);
    return res.status(500).json({
      success: false,
      message: "Internal Server Error",
      error: err.message,
    });
  }
};

// GET direct partners
exports.getPartners = async (req, res) => {
  try {
    const userId = req.user._id;

    const user = await UserModel.findById(userId)
      .populate(
        "partners",
        "id username email mobile account investment active createdAt"
      )
      .lean();

    const partnersCount = user?.partners?.length || 0;

    return res.status(200).json({
      success: true,
      data: {
        partners: user.partners || [],
        totalPartners: partnersCount,
      },
    });
  } catch (err) {
    console.error("❌ getPartners Error:", err.message);
    return res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

// GET full team (binary tree)
// exports.getMyTeams = async (req, res) => {
//   try {
//     const userId = req.user._id;

//     const user = await UserModel.findById(userId)
//       .populate('leftChild rightChild', 'id username email account investment active createdAt')
//       .lean();

//     // Optionally, you can include leftChild & rightChild in an array as teamUsers
//     const teamUsers = [];
//     if (user.leftChild) teamUsers.push(user.leftChild);
//     if (user.rightChild) teamUsers.push(user.rightChild);

//     return res.status(200).json({
//       success: true,
//       data: {
//         teamUsers,
//         totalTeamUsers: teamUsers.length
//       }
//     });
//   } catch (err) {
//     console.error("❌ getMyTeams Error:", err.message);
//     return res.status(500).json({
//       success: false,
//       message: "Server error"
//     });
//   }
// };

exports.getMyTeams = async (req, res) => {
  try {
    const userId = req.user._id;

    // Use getDownlineArray which uses sponsor/partners structure (MLM system)
    const { downline, total, totalActive, totalInactive } = await getDownlineArray({ 
      userId, 
      listShow: true 
    });

    // Format downline data for response
    const formattedDownlines = downline.map(user => ({
      _id: user._id,
      id: user.id,
      username: user.username,
      email: user.email || null,
      mobile: user.mobile || null,
      account: user.account || null,
      referralLink: user.referralLink || null,
      investment: user.investment || 0,
      active: user.active || { isActive: false, isVerified: false },
      position: user.position || 'LEFT',
      createdAt: user.createdAt
    }));

    return res.status(200).json({
      success: true,
      message: "Team downlines fetched successfully",
      totalTeamUsers: total,
      totalActive: totalActive,
      totalInactive: totalInactive,
      allDownlines: formattedDownlines, // full list of all users under you
    });
  } catch (err) {
    console.error("❌ getMyTeams Error:", err.message);
    return res.status(500).json({
      success: false,
      message: "Server error",
      error: err.message
    });
  }
};

// GET all team members (direct + indirect referrals)
exports.getAllTeamMembers = async (req, res) => {
  try {
    const userId = req.user._id;

    // Get direct partners (direct referrals)
    const directPartners = await UserModel.find({ sponsor: userId })
      .select('id username email mobile account investment active createdAt position referralLink')
      .lean();

    // Get all downlines (indirect referrals) using getDownlineArray
    const { downline, total, totalActive, totalInactive } = await getDownlineArray({ 
      userId, 
      listShow: true 
    });

    // Get direct partner IDs to filter them out from downline
    const directPartnerIds = directPartners.map(p => p._id.toString());

    // Get current user info for sponsor ID
    const currentUser = await UserModel.findById(userId).select('id username').lean();
    
    // Format direct partners with selfInvestment and teamInvestment
    const formattedDirectPartners = await Promise.all(directPartners.map(async (partner) => {
      // Calculate team investment (downline investment)
      const partnerDownline = await UserModel.aggregate([
        {
          $match: { _id: partner._id }
        },
        {
          $graphLookup: {
            from: UserModel.collection.name,
            startWith: "$_id",
            connectFromField: "_id",
            connectToField: "sponsor",
            as: "downline",
            depthField: "level"
          }
        },
        {
          $project: {
            downline: {
              $map: {
                input: "$downline",
                as: "d",
                in: {
                  _id: "$$d._id",
                  investment: "$$d.investment"
                }
              }
            }
          }
        }
      ]);
      
      const selfInvestment = partner.investment || 0;
      const teamInvestment = partnerDownline[0]?.downline?.reduce(
        (sum, d) => sum + (d.investment || 0),
        0
      ) || 0;
      const totalBusiness = selfInvestment + teamInvestment;
      
      return {
        _id: partner._id,
        id: partner.id,
        username: partner.username,
        email: partner.email || null,
        mobile: partner.mobile || null,
        account: partner.account || null,
        referralLink: partner.referralLink || null,
        investment: partner.investment || 0,
        selfInvestment: selfInvestment,
        teamInvestment: teamInvestment,
        totalBusiness: totalBusiness,
        active: partner.active || { isActive: false, isVerified: false },
        position: partner.position || 'LEFT',
        createdAt: partner.createdAt,
        level: 1, // Direct partners are at level 1
        isDirect: true,
        sponsorId: currentUser?.id || null, // Direct partners' sponsor is current user
        sponsorUsername: currentUser?.username || null
      };
    }));

    // Filter out direct partners from downline to get only indirect referrals
    const indirectReferrals = downline.filter(user => {
      const userIdStr = user._id?.toString() || user._id;
      return !directPartnerIds.includes(userIdStr);
    });

    // Format indirect referrals (downlines excluding direct partners) with selfInvestment and teamInvestment
    const formattedIndirect = await Promise.all(indirectReferrals.map(async (user) => {
      // Get sponsor info for indirect referrals
      const sponsorUser = await UserModel.findById(user.sponsor).select('id username').lean();
      
      // Calculate team investment (downline investment)
      const userDownline = await UserModel.aggregate([
        {
          $match: { _id: user._id }
        },
        {
          $graphLookup: {
            from: UserModel.collection.name,
            startWith: "$_id",
            connectFromField: "_id",
            connectToField: "sponsor",
            as: "downline",
            depthField: "level"
          }
        },
        {
          $project: {
            downline: {
              $map: {
                input: "$downline",
                as: "d",
                in: {
                  _id: "$$d._id",
                  investment: "$$d.investment"
                }
              }
            }
          }
        }
      ]);
      
      const selfInvestment = user.investment || 0;
      const teamInvestment = userDownline[0]?.downline?.reduce(
        (sum, d) => sum + (d.investment || 0),
        0
      ) || 0;
      const totalBusiness = selfInvestment + teamInvestment;
      
      return {
        _id: user._id,
        id: user.id,
        username: user.username,
        email: user.email || null,
        mobile: user.mobile || null,
        account: user.account || null,
        referralLink: user.referralLink || null,
        investment: user.investment || 0,
        selfInvestment: selfInvestment,
        teamInvestment: teamInvestment,
        totalBusiness: totalBusiness,
        active: user.active || { isActive: false, isVerified: false },
        position: user.position || 'LEFT',
        createdAt: user.createdAt,
        level: user.level || null, // Level from downline
        isDirect: false,
        sponsorId: sponsorUser?.id || null, // Indirect referrals' sponsor ID
        sponsorUsername: sponsorUser?.username || null
      };
    }));

    // Combine all team members
    const allTeamMembers = [...formattedDirectPartners, ...formattedIndirect];

    // Calculate statistics
    const totalTeamMembers = allTeamMembers.length;
    const totalDirectPartners = formattedDirectPartners.length;
    const totalIndirectReferrals = formattedIndirect.length;
    const activeTeamMembers = allTeamMembers.filter(m => m.active?.isActive).length;
    const inactiveTeamMembers = totalTeamMembers - activeTeamMembers;

    return res.status(200).json({
      success: true,
      message: "All team members fetched successfully",
      data: {
        allTeamMembers,
        statistics: {
          totalTeamMembers,
          totalDirectPartners,
          totalIndirectReferrals,
          activeTeamMembers,
          inactiveTeamMembers,
          totalActive,
          totalInactive
        },
        directPartners: formattedDirectPartners,
        indirectReferrals: formattedIndirect
      }
    });
  } catch (err) {
    console.error("❌ getAllTeamMembers Error:", err.message);
    return res.status(500).json({
      success: false,
      message: "Server error",
      error: err.message
    });
  }
};

// GET Weekly Teams A, B, C
exports.getWeeklyTeamsABC = async (req, res) => {
  try {
    const userId = req.user._id;

    const teamsData = await calculateWeeklyTeamsABC(userId);

    return res.status(200).json({
      success: true,
      message: "Weekly Teams A, B, C calculated successfully",
      data: teamsData
    });
  } catch (err) {
    console.error("❌ getWeeklyTeamsABC Error:", err.message);
    return res.status(500).json({
      success: false,
      message: "Server error",
      error: err.message
    });
  }
};

exports.getTransaction = async (req, res) => {
  try {
    const userId = req.user._id;

    const transactions = await TransactionModel.find({ user: userId })
      .populate("user", "name email") // populate user name & email
      .populate("package", "name price") // populate package name & price
      .sort({ createdAt: -1 }); // latest first

    res.status(200).json({
      success: true,
      data: transactions,
    });
  } catch (error) {
    console.error("❌ Error in getTransaction:", error.message);
    res.status(500).json({
      success: false,
      message: "Failed to fetch transactions",
      error: error.message,
    });
  }
};

exports.getAllTransactions = async (req, res) => {
  try {
    const userId = req.user._id;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "User not authenticated",
      });
    }

    // Get all transactions for the logged-in user
    const transactions = await TransactionModel.find({ user: userId })
      .populate("user", "username email id") // populate user details
      .populate("package", "title percentage minAmount maxAmount") // populate package details
      .sort({ createdAt: -1 }); // latest first

    return res.status(200).json({
      success: true,
      message: "All transactions fetched successfully",
      data: transactions,
      count: transactions.length,
    });
  } catch (error) {
    console.error("❌ Error fetching all transactions:", error);
    return res.status(500).json({
      success: false,
      message: "Server error while fetching transactions",
      error: error.message,
    });
  }
};

exports.getTransactionOf7days = async (req, res) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({
        success: false,
        message: "User not authenticated",
      });
    }
    const userId = req.user._id; // authenticated user

    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6); // include today + last 6 days
    sevenDaysAgo.setHours(0, 0, 0, 0); // start of the day

    // Aggregation pipeline
    const transactions = await TransactionModel.aggregate([
      {
        $match: {
          user: userId,
          createdAt: { $gte: sevenDaysAgo },
        },
      },
      {
        $group: {
          _id: {
            $dateToString: { format: "%Y-%m-%d", date: "$createdAt" },
          },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } }, // sort by date ascending
    ]);

    // Fill missing days with count 0
    const result = [];
    for (let i = 0; i < 7; i++) {
      const date = new Date();
      date.setDate(date.getDate() - i);
      const dateStr = date.toISOString().split("T")[0];
      const found = transactions.find((t) => t._id === dateStr);
      result.unshift({ date: dateStr, count: found ? found.count : 0 });
    }

    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    console.error("❌ Error in getTransactionOf7days:", error.message);
    res.status(500).json({
      success: false,
      message: "Failed to fetch transaction counts",
      error: error.message,
    });
  }
};

exports.calculateUserROI = async (req, res) => {
  try {
    const userId = req.user._id;

    if (!userId) {
      return res.status(400).json({
        success: false,
        message: "User ID required",
      });
    }

    const result = await calculateDailyROIForUser(userId);
    if (result.success && result.amount > 0) {
      await distributeGenerationROI(userId, result.amount);
    }
    if (!result.success) {
      return res.status(400).json({
        success: false,
        message: result.error,
      });
    }

    return res.status(200).json({
      success: true,
      message: `ROI calculated successfully for user ${userId}`,
      data: result,
    });
  } catch (err) {
    console.error("❌ API Error:", err.message);
    return res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

exports.getROIHistory = async (req, res) => {
  try {
    const { userId } = req.body;

    if (!userId) {
      return res.status(400).json({
        success: false,
        message: "User ID required",
      });
    }

    const roiHistory = await ROIHistory.find({ user: userId });

    return res.status(200).json({
      success: true,
      data: roiHistory,
    });
  } catch (err) {
    console.error("❌ API Error:", err.message);
    return res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

exports.getGenerationROIHistory = async (req, res) => {
  try {
    // Optionally, you can filter by userId from auth
    const userId = req.user._id; // authenticated user
    // Example: fetch all records where user is either fromUser or toUser
    const query = {
      $or: [{ fromUser: userId }, { toUser: userId }],
    };

    const history = await GenerationROIHistory.find(query)
      .populate("fromUser", "name email") // populate fromUser's basic info
      .populate("toUser", "name email") // populate toUser's basic info
      .sort({ createdAt: -1 }); // latest first

    res.status(200).json({
      success: true,
      data: history,
    });
  } catch (error) {
    console.error("❌ Error in getGenerationHistory:", error.message);
    res.status(500).json({
      success: false,
      message: "Failed to fetch generation history",
      error: error.message,
    });
  }
};

exports.updateProfile = async (req, res) => {
  try {
    const { username } = req.body;
    const userId = req.user._id; // authenticated user

    const user = await UserModel.findByIdAndUpdate(
      userId,
      { username },
      { new: true }
    );
    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Profile updated successfully",
      data: user,
    });
  } catch (error) {
    console.error("❌ Error in updateProfile:", error.message);
    res.status(500).json({
      success: false,
      message: "Failed to update profile",
      error: error.message,
    });
  }
};

exports.getUserByUsername = async (req, res) => {
  const { username } = req.body;

  if (!username) {
    return res
      .status(400)
      .json({ success: false, message: "Username is required" });
  }

  try {
    const user = await UserModel.findOne({ username }).select(
      "name username account"
    ); // sirf name aur username fetch kare

    if (!user) {
      return res
        .status(404)
        .json({ success: false, message: "User not found" });
    }

    return res.status(200).json({
      success: true,
      data: {
        name: user.name,
        username: user.username,
        account: user.account,
      },
    });
  } catch (error) {
    console.error("❌ Error fetching user by username:", error);
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

// ✅ Get sponsor name by referral code (for registration page)
exports.getSponsorByReferralCode = async (req, res) => {
  const { referralCode } = req.body;

  if (!referralCode) {
    return res
      .status(400)
      .json({ success: false, message: "Referral code is required" });
  }

  try {
    // Trim and validate referral code
    const code = referralCode.trim();
    
    if (!code || code.length === 0) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid referral code" });
    }

    // Try to find sponsor by referralLink first, then by id (since referral code can be either)
    const sponsor = await UserModel.findOne({ 
      $or: [
        { referralLink: code },
        { id: code }
      ]
    }).select("id username email referralLink");

    if (!sponsor) {
      return res
        .status(404)
        .json({ success: false, message: "Referral code not found" });
    }

    return res.status(200).json({
      success: true,
      data: {
        sponsorId: sponsor.id,
        sponsorUsername: sponsor.username,
        sponsorEmail: sponsor.email || null,
        referralLink: sponsor.referralLink,
      },
      message: "Sponsor found successfully"
    });
  } catch (error) {
    console.error("❌ Error fetching sponsor by referral code:", error);
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

exports.getUserDashboardStats = async (req, res) => {
  try {
    const userId = req.user?._id;
    if (!userId)
      return res
        .status(400)
        .json({ success: false, message: "User not found" });

    const objectUserId = new mongoose.Types.ObjectId(userId); // ✅ Use once and reuse

    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    // --- User info
    const user = await UserModel.findById(userId)
      .select("username email mobile investment totalTeam active")
      .populate("sponsor", "username email")
      .populate("partners", "username email");

    // --- Commission incomes (all types)
    const incomes = await CommissionIncome.aggregate([
      {
        $match: {
          userId: objectUserId,
        },
      },
      {
        $group: {
          _id: "$type",
          total: { $sum: "$income" },
          todayTotal: {
            $sum: {
              $cond: [{ $gte: ["$createdAt", startOfDay] }, "$income", 0],
            },
          },
        },
      },
    ]);

    const incomeMap = {};
    incomes.forEach((item) => {
      incomeMap[item._id] = {
        total: item.total || 0,
        today: item.todayTotal || 0,
      };
    });

    // --- Withdrawals
    const withdrawals = await TransactionModel.aggregate([
      {
        $match: {
          user: objectUserId,
          type: "Withdrawal",
          status: "Completed",
        },
      },
      {
        $group: {
          _id: null,
          total: { $sum: "$investment" },
          todayTotal: {
            $sum: {
              $cond: [{ $gte: ["$createdAt", startOfDay] }, "$investment", 0],
            },
          },
        },
      },
    ]);

    const withdrawalTotal = withdrawals[0]?.total || 0;
    const withdrawalToday = withdrawals[0]?.todayTotal || 0;

    // --- Deposits
    const deposits = await TransactionModel.aggregate([
      {
        $match: {
          user: objectUserId,
          type: "Deposit",
        },
      },
      {
        $group: {
          _id: null,
          total: { $sum: "$investment" },
          todayTotal: {
            $sum: {
              $cond: [{ $gte: ["$createdAt", startOfDay] }, "$investment", 0],
            },
          },
        },
      },
    ]);

    const depositTotal = deposits[0]?.total || 0;
    const depositToday = deposits[0]?.todayTotal || 0;

    // --- Rewards / Achievements
    const todayGlobalAchiever = await RewardModel.countDocuments({
      userId: objectUserId,
      createdAt: { $gte: startOfDay },
    });

    const totalGlobalAchiever = await RewardModel.countDocuments({
      userId: objectUserId,
    });

    // --- Response
    return res.status(200).json({
      success: true,
      message: "User dashboard stats fetched successfully",
      user: {
        username: user.username,
        email: user.email,
        mobile: user.mobile,
        investment: user.investment,
        totalTeam: user.totalTeam,
        active: user.active,
      },
      incomes: {
        total: Object.values(incomeMap).reduce((a, b) => a + b.total, 0),
        today: Object.values(incomeMap).reduce((a, b) => a + b.today, 0),
        referral: incomeMap["Referral Income"] || { total: 0, today: 0 },
        level: incomeMap["Level Income"] || { total: 0, today: 0 },
        matching: incomeMap["Matching Income"] || { total: 0, today: 0 },
      },
      withdrawals: {
        total: withdrawalTotal,
        today: withdrawalToday,
      },
      deposits: {
        total: depositTotal,
        today: depositToday,
      },
      globalAchievements: {
        total: totalGlobalAchiever,
        today: todayGlobalAchiever,
      },
    });
  } catch (err) {
    console.error("❌ User dashboard stats error:", err.message);
    return res.status(500).json({
      success: false,
      message: "Server error",
      error: err.message,
    });
  }
};
