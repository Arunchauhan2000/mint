const router = require("express").Router();
const UserController = require('../controllers/user.controller');
const WalletController = require('../controllers/wallet.controller');
const { isLoggedIn } = require("../middleware/authenticate.middleware");
const FundController = require("../controllers/fund.controller")
const RoiController = require("../controllers/roi.controller")

router.get('/get-user', isLoggedIn, UserController.getUser);
router.post("/update-profile", isLoggedIn, UserController.updateProfile);
// ----------------------- AUTH START -----------------------
router.post('/register', WalletController.WalletRegister);
router.post('/login', WalletController.WalletLogin);
// ----------------------- AUTH END -----------------------

router.get('/dashboard-stats', isLoggedIn, UserController.getUserDashboardStats);


// ------------  ALL INCOMES SUMMARY START ----------------
router.get('/get-income-summary', isLoggedIn, UserController.getIncomeSummary);
router.get('/get-transaction-history',isLoggedIn,UserController.getRecentTransactions)
// ------------  ALL INCOMES SUMMARY END ----------------

// ------------  ALL INCOMES SUMMARY END ----------------
router.get('/get-partners', isLoggedIn, UserController.getPartners);
router.get('/get-myteams' , isLoggedIn, UserController.getMyTeams);
router.get('/get-all-team-members', isLoggedIn, UserController.getAllTeamMembers);
router.get('/get-weekly-teams-abc', isLoggedIn, UserController.getWeeklyTeamsABC);
router.get('/get-investment-reports', isLoggedIn, UserController.getInvestmentReports);
router.get('/get-withdrawal-history', isLoggedIn, UserController.getWithdrawalReports);
router.post("/investment", isLoggedIn, UserController.PackageInvestment);

// ------------  FOUR TYPE INCOMES START ----------------
router.get("/get-income-history",isLoggedIn,UserController.getIncomeHistory);
router.get('/get-levelincome-history',isLoggedIn,UserController.getLevelIncomes);
router.get('/get-tradingprofit-history',isLoggedIn,UserController.getTradingProfitIncomes);
router.get('/get-globalachiever-history',isLoggedIn,UserController.getGlobalAchieverIncomes);
router.get('/get-matching-history',isLoggedIn,UserController.getMatchingIncomes);
router.get('/get-referralincome-history',isLoggedIn,UserController.getReferralIncomes);
router.get('/get-rankreward-history',isLoggedIn,UserController.getRankRewardIncomes);
// ------------  FOUR TYPE INCOMES END ----------------


// ------------ DOWNLINE TREE VIEW START ----------------
router.get('/get-global-achiever-leaderboard', isLoggedIn, UserController.GlobalAchieverLeaderBoard);
router.get('/get-rank-reward-leaderboard', isLoggedIn, UserController.RankRewardLeaderBoard);
router.get('/get-downline-tree', isLoggedIn, UserController.getDownlineTree);
// ------------ All transation ----------------
router.get("/get-transactions" , isLoggedIn , UserController.getTransaction) // Fixed typo: get-tansactions -> get-transactions
router.get("/all-transactions" , isLoggedIn , UserController.getAllTransactions) // New endpoint for user's all transactions
router.get("/7-days-history" , isLoggedIn , UserController.getTransactionOf7days)

//==============================ROI======================================//
router.get('/calculate-roi', isLoggedIn, RoiController.calculateDailyROIForAllUsers );
router.get('/roi-history', isLoggedIn, UserController.getROIHistory);
router.get('/generation-roi-history', isLoggedIn, UserController.getGenerationROIHistory);


//=================USER TO USER FUND ADD================================//
router.post("/add-fund" , isLoggedIn , FundController.createOnchainPaymentIntent)
router.post("/verify-otp" , isLoggedIn , FundController.verifyOtpAndPrepareUSDTTransfer)
router.post("/verify-transfer" , isLoggedIn , FundController.verifyOnchainPayment)
router.get("/addfund-history" , isLoggedIn , FundController.userTransferHistory)
router.post("/get-name-by-username" , isLoggedIn , UserController.getUserByUsername)
// ✅ Get sponsor by referral code (no auth required - for registration page)
router.post("/get-sponsor-by-referral" , UserController.getSponsorByReferralCode)
module.exports = router