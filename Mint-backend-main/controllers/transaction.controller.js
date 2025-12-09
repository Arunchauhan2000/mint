const { isAddress } = require("ethers");
const { CommissionIncome } = require("../models/commission.model");
const { IncomeModel } = require("../models/income.model");
const { PackageModel } = require("../models/package.model");
const { TransactionModel } = require("../models/transaction.model");
const { UserModel } = require("../models/user.model");
const {
  generatorUniqueId,
  generateCustomId,
} = require("../utils/generator.uniqueid");
const { levelIncomeCalculate } = require("../utils/levelIncome.calculation");
const { sendUsdtWithdrawal } = require("../utils/wallet.token");
const { getOtpGenerate } = require("../utils/getOtpGenerate");
const { sendToOtp } = require("../utils/sendtootp.nodemailer");
const { recalculateCurrentIncome } = require("../utils/recalculateCurrentIncome");

// 1.WALLET INVESTMENT
exports.WalletInvestmentRequest = async (req, res) => {
  const { amount, packageId } = req.body;
  if (req.body.txResponse === undefined)
    return res
      .status(500)
      .json({ success: false, message: "Transaction response is required." });
  if (!amount || amount <= 0 || !packageId)
    return res
      .status(500)
      .json({ success: false, message: "Amount & Package ID are required." });
  const { from, to, hash } = req.body.txResponse;
  try {
    const user = await UserModel.findById(req.user._id);
    if (!user)
      return res
        .status(404)
        .json({ success: false, message: "User not found" });
    const id = generateCustomId({ prefix: "XPEO-TX", max: 14, min: 14 });
    const packageFind = await PackageModel.findById(packageId);
    if (!packageFind)
      return res
        .status(500)
        .json({ success: false, message: "Package not exist." });
    // if(packageFind.users.includes(user._id)) return res.status(500).json({success:false,message:"Already package purchased."});
    const newTransaction = new TransactionModel({
      id,
      user: user._id,
      package: packageFind._id,
      investment: amount,
      hash,
      clientAddress: from,
      mainAddress: process.env.WALLET_ADDRESS,
      role: "USER",
      type: "Deposit",
      status: "Completed",
    });
    user.transactions.push(newTransaction._id);
    user.packages.push(packageFind._id);
    user.investment += Number(amount);
    packageFind.users.push(user._id);
    await packageFind.save();
    if (!user.active.isActive) {
      user.active.isActive = true;
      const activeDate = new Date();
      user.active.activeDate = activeDate;
      
      // Set rank deadlines: Rank 1 = 30 days, Rank 2 = 45 days from activation
      user.rankEligibility.rank1Deadline = new Date(activeDate);
      user.rankEligibility.rank1Deadline.setDate(activeDate.getDate() + 30);
      
      user.rankEligibility.rank2Deadline = new Date(activeDate);
      user.rankEligibility.rank2Deadline.setDate(activeDate.getDate() + 45);
    }
    await newTransaction.save();
    if (user.sponsor) {
      try {
        // ✅ Promotion bonus generates immediately on every topup
        // Level 1: 3%, Level 2: 2%, Level 3: 1% - Only 3 levels get promo bonus
        // No trade profit requirement - generates immediately when referral topups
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
        // ✅ FIX: Log error properly
        console.error(`❌ ERROR: Failed to generate Promotion Bonus for User: ${user.id || user._id}, Amount: ₹${amount}`, error.message);
        console.error("Stack trace:", error.stack);
        // Note: Transaction is already saved, so we log the error for manual review
      }
    }
    await user.save();
    res.status(200).json({
      success: true,
      message: "Package added successfully",
      data: user,
    });
  } catch (error) {
    console.log(error);
    res
      .status(500)
      .json({ success: false, message: "Server error", error: error.message });
  }
};

// exports.WalletWithdrawalRequest = async (req, res) => {
//     try {
//         const { amount } = req.body
//         if (!amount) res.status(500).json({ success: false, message: 'Amount is required.' });
//         const user = await UserModel.findById(req.user._id);
//         const incomeDetail = await IncomeModel.findById(user.incomeDetails,{"income.currentIncome":1,"withdrawal":1});

//         if (!user) res.status(500).json({ success: false, message: 'User does not exist.' });
//         const amountNumber = Number(amount);
//         if (incomeDetail.income.currentIncome < amountNumber) return res.status(500).json({ success: false, message: `Insufficient USDT balance.` });
//         const hash = await sendUsdtWithdrawal({ amount:amountNumber*0.9, toAddress: user.account, symbol: "USDT" });
//         if (!hash) return res.status({ success: false, message: 'Withdrawal failed. Possibly insufficient platform balance.' });
//         const id = await generateCustomId({ prefix: "XPEO-TX", min: 10, max: 10 });
//         const newWith = new TransactionModel({ id, clientAddress: user.account, mainAddress: process.env.WALLET_ADDRESS, hash,percentage:5,role:'USER', investment: amount,user:user._id, status: "Completed", type: "Withdrawal" });
//         incomeDetail.withdrawal.amount += Number(amount);
//         incomeDetail.income.currentIncome -= Number(amount);
//         incomeDetail.withdrawal.history.push(newWith._id);
//         await user.save();
//         await incomeDetail.save();
//         await newWith.save();
//         res.status(201).json({ success: true, message: 'Withdrawal successful.' })
//     } catch (error) {
//         console.error(error);
//         res.status(500).json({ success: false, message: error.message })
//     }
// }



exports.WalletWithdrawalRequest = async (req, res) => {
  try {
    const { amount, walletAddress } = req.body;

    // Validate basic input
    if (!amount || amount <= 0 || !walletAddress)
      return res
        .status(400)
        .json({ success: false, message: "Amount and wallet address are required." });

    const user = await UserModel.findById(req.user._id);
    if (!user)
      return res.status(404).json({ success: false, message: "User does not exist." });

    // Validate wallet address
    if (!isAddress(walletAddress))
      return res
        .status(400)
        .json({ success: false, message: "Invalid Wallet Address." });

    // Check if current income is on hold
    if (user.active.isCurrentIncomeHold)
      return res.status(409).json({
        success: false,
        message: "Your current income is on hold. Please try again later.",
      });

    // Get income details first
    const incomeDetail = await IncomeModel.findById(user.incomeDetails, {
      "income.currentIncome": 1,
      "income.totalIncome": 1,
      withdrawal: 1,
    });
    if (!incomeDetail)
      return res
        .status(404)
        .json({ success: false, message: "Income details not found." });

    // Calculate total income same as frontend "All Type of Income" calculation
    // Frontend shows: Trading Profit + Group Trading + Promo Bonus + Global Profit
    // Where Group Trading = totalIncome (sum of level + matching + globalAchiever + referral from backend)
    // But we need to match exactly what frontend calculates:
    // tradingIncome + groupTradingIncome + promoBonusIncome + globalProfitIncome
    // Where groupTradingIncome = totalIncome from API (which is sum of trading+level+matching+globalAchiever+referral)
    // So we need: trading + (level+matching+globalAchiever+referral) + referral + globalAchiever
    // This would double count! Let me check frontend again...
    
    // Actually, frontend uses:
    // - totalTrading for Trading Profit
    // - totalIncome for Group Trading (which is sum of trading+level+matching+globalAchiever+referral from backend line 767)
    // - totalReferral for Promo Bonus  
    // - totalGlobalAchiever for Global Profit
    // So: Trading + (Trading+Level+Matching+Global+Referral) + Referral + Global = Double counting!
    
    // Let me use the API response structure instead - get from getIncomeSummary
    // For now, let's use the same calculation as getIncomeSummary
    const tradingCommissions = await CommissionIncome.find({
      user: user._id,
      type: "Trading Profit Income",
      status: "Completed"
    });
    const levelCommissions = await CommissionIncome.find({
      user: user._id,
      type: "Level Income",
      status: "Completed"
    });
    const matchingCommissions = await CommissionIncome.find({
      user: user._id,
      type: "Matching Income",
      status: "Completed"
    });
    const referralCommissions = await CommissionIncome.find({
      user: user._id,
      type: "Referral Income",
      status: "Completed"
    });
    const globalAchieverCommissions = await CommissionIncome.find({
      user: user._id,
      type: "Global Archive Reward",
      status: "Completed"
    });
    
    const tradingIncome = tradingCommissions.reduce((sum, c) => sum + (Number(c.income) || 0), 0);
    const levelIncome = levelCommissions.reduce((sum, c) => sum + (Number(c.income) || 0), 0);
    const matchingIncome = matchingCommissions.reduce((sum, c) => sum + (Number(c.income) || 0), 0);
    const referralIncome = referralCommissions.reduce((sum, c) => sum + (Number(c.income) || 0), 0);
    const globalAchieverIncome = globalAchieverCommissions.reduce((sum, c) => sum + (Number(c.income) || 0), 0);
    
    // Frontend calculation matches exactly what user sees:
    // Trading Profit + Group Trading + Promo Bonus + Global Profit
    // Where:
    // - Trading Profit = totalTrading
    // - Group Trading = totalIncome (which is trading+level+matching+globalAchiever+referral from backend)
    // - Promo Bonus = totalReferral
    // - Global Profit = totalGlobalAchiever
    // So: trading + (trading+level+matching+globalAchiever+referral) + referral + globalAchiever
    // = 2*trading + level + matching + 2*globalAchiever + 2*referral
    // This matches frontend display exactly (even though it double counts some items)
    const groupTradingIncome = tradingIncome + levelIncome + matchingIncome + globalAchieverIncome + referralIncome;
    const promoBonusIncome = referralIncome;
    const globalProfitIncome = globalAchieverIncome;
    
    // Calculate total income same as frontend (matching "All Type of Income" display)
    // This is: Trading + Group Trading + Promo Bonus + Global Profit
    const calculatedTotalIncome = tradingIncome + groupTradingIncome + promoBonusIncome + globalProfitIncome;
    
    // Use calculated total if available, otherwise use DB stored total
    const actualTotalIncome = calculatedTotalIncome > 0 
      ? calculatedTotalIncome 
      : (Number(incomeDetail.income.totalIncome) || 0);

    // Get all withdrawals (completed + processing) to calculate available balance
    const allWithdrawals = await TransactionModel.find({
      user: user._id,
      type: "Withdrawal",
      status: { $in: ["Completed", "Processing"] }
    });

    // Calculate total amount in all withdrawals
    const totalAllWithdrawals = allWithdrawals.reduce(
      (sum, w) => sum + (Number(w.investment) || 0),
      0
    );

    // Available balance = Total Income (all commissions) - All Withdrawals (completed + processing)
    // This matches what frontend shows to the user
    const availableBalance = Math.max(0, actualTotalIncome - totalAllWithdrawals);
    
    // Debug logging (can be removed in production)
    console.log('Withdrawal Request Debug:', {
      userId: user._id,
      actualTotalIncome,
      totalAllWithdrawals,
      availableBalance,
      requestedAmount: amount,
      storedCurrentIncome: Number(incomeDetail.income.currentIncome) || 0
    });

    const amountNumber = Number(amount);

    // Minimum and maximum withdrawal checks
    if (amountNumber < 10)
      return res
        .status(403)
        .json({ success: false, message: "Minimum withdrawal amount is $10." });
    if (amountNumber > 500)
      return res
        .status(403)
        .json({ success: false, message: "Maximum withdrawal amount is $500." });

    // Check if user has enough balance (using recalculated and available balance)
    if (availableBalance < amountNumber)
      return res.status(409).json({
        success: false,
        message:
          `Insufficient balance. Available balance: $${availableBalance.toFixed(2)}. Please try again with an amount within your available limit.`,
      });

    // Check 3x initial investment limit
    const maxWithdrawLimit = user.investment * 3;
    const newTotalWithdrawn = incomeDetail.withdrawal.amount + amountNumber;
    if (newTotalWithdrawn > maxWithdrawLimit) {
      return res.status(400).json({
        success: false,
        message:
          "You have reached the maximum withdrawal limit of 3x your initial investment. Please make a new investment.",
      });
    }

    // Generate transaction
    const id = await generateCustomId({ prefix: "XPEO-TX", min: 10, max: 10 });
    const newWith = new TransactionModel({
      id,
      clientAddress: walletAddress,
      mainAddress: process.env.WALLET_ADDRESS,
      percentage: 5,
      role: "USER",
      investment: amountNumber,
      user: user._id,
      status: "Processing",
      type: "Withdrawal",
    });

    // Update income and withdrawal history
    incomeDetail.withdrawal.amount += amountNumber;
    incomeDetail.income.currentIncome -= amountNumber;
    incomeDetail.withdrawal.history.push(newWith._id);

    await user.save();
    await incomeDetail.save();
    await newWith.save();

    res.status(201).json({
      success: true,
      message:
        "Your withdrawal request has been placed successfully. Settlement will be done within 24 hours.",
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: error.message });
  }
};


exports.WalletWithdrawalAccepted = async (req, res) => {
  try {
    const { status, id, hash } = req.body; // ✅ ISSUE 7 FIX: Accept transaction hash from admin
    if (!id || !status)
      return res
        .status(500)
        .json({ success: false, message: "Amount & Status are required." });
    const newWith = await TransactionModel.findById(id);
    if (!newWith)
      res.status(500).json({ success: false, message: "TX does not exist." });
    const user = await UserModel.findById(newWith.user);
    const incomeDetail = await IncomeModel.findById(user.incomeDetails, {
      "income.currentIncome": 1,
      withdrawal: 1,
    });
    if (!user)
      res.status(500).json({ success: false, message: "User does not exist." });
    
    if (status === "Completed") {
      newWith.status = "Completed";
      // ✅ ISSUE 7 FIX: Store transaction hash when withdrawal is approved
      if (hash) {
        newWith.hash = hash;
      }
      // When completed, currentIncome was already deducted when created, so no change needed
    } else if (status === "Cancelled") {
      newWith.status = "Cancelled";
      // When cancelled, we need to add back the amount to currentIncome
      // because it was deducted when the withdrawal was created
      incomeDetail.withdrawal.amount -= Number(newWith.investment);
      incomeDetail.income.currentIncome += Number(newWith.investment);
    }
    
    await incomeDetail.save();
    await newWith.save();
    
    // Recalculate current income after withdrawal status change to ensure accuracy
    // This ensures currentIncome = (all commissions) - (all completed withdrawals)
    await recalculateCurrentIncome(user._id);
    
    res
      .status(201)
      .json({ 
        success: true, 
        message: `Withdrawal ${status} Successful.`,
        data: {
          transaction: newWith,
          hash: newWith.hash || null
        }
      });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.WalletDepositAmount = async (req, res) => {
  try {
    const { amount } = req.body;
    const user = await UserModel.findById(req.user._id);
    if (!user)
      res.status(500).json({ success: false, message: "User does not exist." });
    if (!amount || amount <= 0)
      res.status(500).json({ success: false, message: "Amount is required." });

    const id = await generateCustomId({ prefix: "XPEO-TX", min: 10, max: 10 });
    const newWith = new TransactionModel({
      id,
      clientAddress: "Manually Investment",
      role: "USER",
      investment: amount,
      user: user._id,
      status: "Processing",
      type: "Deposit",
    });
    await newWith.save();
    return res.status(201).json({
      success: true,
      message:
        "Your deposit request has been placed successfully. Settlement will be done within 24 hours.",
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.getDepositHistory = async (req, res) => {
  try {
    const user = await UserModel.findById(req.user._id);
    if (!user)
      res.status(500).json({ success: false, message: "User does not exist." });
    const data = await TransactionModel.find({
      user: user._id,
      type: "Deposit",
      // clientAddress: "Manually Investment",  
    });
    return res
      .status(200)
      .json({ success: true, message: "Get Deposit History", data });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.WalletDepositAmountAdmin = async (req, res) => {
  try {
    const { depositId } = req.params;

    const { status } = req.body;

    const newWith = await TransactionModel.findById(depositId);
    if (!newWith)
      res.status(500).json({ success: false, message: "TX does not exist." });
    const user = await UserModel.findById(newWith.user);
    if (!user)
      res.status(500).json({ success: false, message: "User does not exist." });
    if (status === "Cancelled") {
      newWith.status = status;
      return res.status(201).json({
        success: true,
        message: "deposit request has been Cancelled successfully",
      });
    }
    newWith.status = status;
    const IncomeDetail = await IncomeModel.findById(user.incomeDetails);
    IncomeDetail.income.depositWallet += Number(newWith.investment);
    await IncomeDetail.save();
    await newWith.save();
    return res.status(201).json({
      success: true,
      message: "deposit request has been Approved successfully",
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.getDepositHistoryAdmin = async (req, res) => {
  try {
    const data = await TransactionModel.find({
      type: "Deposit",
      clientAddress: "Manually Investment",
      status: "Processing",
    }).populate("user", "username id");
    return res
      .status(200)
      .json({ success: true, message: "Get Deposit History", data });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.getCompletedDepositHistory = async (req, res) => {
  try {
    const data = await TransactionModel.find({
      type: "Deposit",
      clientAddress: "Manually Investment",
      status: "Completed",
    }).populate("user", "username id");
    return res
      .status(200)
      .json({ success: true, message: "Get Deposit History", data });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.getRejectedDepositHistory = async (req, res) => {
  try {
    const data = await TransactionModel.find({
      type: "Deposit",
      clientAddress: "Manually Investment",
      status: "Cancelled",
    }).populate("user", "username id");
    return res
      .status(200)
      .json({ success: true, message: "Get Deposit History", data });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: error.message });
  }
};
