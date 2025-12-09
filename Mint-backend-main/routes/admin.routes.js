const router = require("express").Router()
const AdminController = require("../controllers/admin.controller");
const { isAdminLoggedIn } = require("../middleware/authenticate.middleware");

router.post('/login', AdminController.AdminLogin);
router.post('/create', AdminController.AdminCreate);
router.put('/update/:id', AdminController.AdminUpdate);
router.delete('/delete/:id', AdminController.AdminDelete);
router.get('/profile', AdminController.AdminProfile);
router.put('/password-change',isAdminLoggedIn, AdminController.ChangePassword);
router.post('/logout', AdminController.AdminLogout);
router.get("/dashboard-stats", isAdminLoggedIn, AdminController.getAdminStats);

// REPORTS
router.get('/get-income-summary', isAdminLoggedIn, AdminController.getIncomeSummary);
router.get('/all-users',isAdminLoggedIn, AdminController.getAllPartners);
router.post('/get-user',isAdminLoggedIn, AdminController.getUser);
router.get('/user-block/:id', isAdminLoggedIn,AdminController.UserBlock);
router.get('/user-roi-block/:id',isAdminLoggedIn, AdminController.UserROIBlock);
router.get('/user-currentIncome-hold/:id',isAdminLoggedIn, AdminController.UserCurrentIncomeHold);
router.get('/get-investment-history',isAdminLoggedIn, AdminController.getInvestmentReports);
router.post("/update-user-info/:id",isAdminLoggedIn, AdminController.updateUserInfo);
router.get('/get-withdrawal-history', isAdminLoggedIn, AdminController.getWithdrawReports);
router.get('/get-approved-withdrawal-request', isAdminLoggedIn, AdminController.getApprovedWithdrawalRequests);
router.get('/get-rejected-withdrawal-request', isAdminLoggedIn, AdminController.getRejectedWithdrawalRequests);
router.get('/get-levelincome-history', AdminController.getLevelIncomes);
router.get('/get-tradingprofit-history', AdminController.getTradingProfitIncomes);
router.get('/get-globalachiever-history', AdminController.getGlobalAchieverIncomes);   
router.get('/get-matching-history', AdminController.getMatchingIncomes);
router.get('/get-referralincome-history', AdminController.getReferralIncomes);
router.get('/get-rankreward-history', AdminController.getRankRewardIncomes);
router.get('/get-direct-downline', AdminController.getDirectDownline);
router.post('/get-dashboard-access', AdminController.getAdminToDashboardUser);
router.get("/recent-transactions", isAdminLoggedIn, AdminController.getRecentTransactions)
router.get("/all-transactions", isAdminLoggedIn, AdminController.getAllTransactions)
router.get("/income-history", isAdminLoggedIn, AdminController.getIncomeHistory)
router.get("/user-income-by-status", isAdminLoggedIn, AdminController.getUserIncomeByStatus)

module.exports = router