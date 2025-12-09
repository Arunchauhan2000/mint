const { AdminModel } = require("../models/admin.model");
const { CommissionIncome } = require("../models/commission.model");
const { PackageModel } = require("../models/package.model");
const { TransactionModel } = require("../models/transaction.model");
const { UserModel } = require("../models/user.model");
const { generateCustomId } = require("../utils/generator.uniqueid");
const { getComparePassword, getHashPassword } = require("../utils/getpassword.password");
const { getDirectPartnersDownlines } = require("../utils/getteams.downline");
const { getToken } = require("../utils/token.generator");
const { RewardModel } = require("../models/reward.model");
const { IncomeModel } = require("../models/income.model");
const { encryptData } = require("../utils/encrypt.data")

exports.AdminProfile = async (req, res) => {
    try {
        const user = await AdminModel.findById(req.admin._id);
        return res.status(201).json({ success: true, message: "Admin Dashboard", data: user, role: user.role, token: user.token });

    } catch (error) {

        return res.status(500).json({ success: false, message: error.message });
    }
}

exports.AdminLogin = async (req, res) => {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ success: false, message: "Email and password are required." });
    try {
        const admin = await AdminModel.findOne({ email });
        if (!admin) return res.status(400).json({ success: false, message: "Invalid email or password." });

        const isMatch = await getComparePassword(admin, password);
        if (!isMatch) return res.status(400).json({ success: false, message: "Invalid email or password." });
        const token = await getToken(admin);
        admin.token = token;
        await admin.save();
        res.cookie('ymk_admin', token, { httpOnly: true, maxAge: 30 * 24 * 60 * 60 * 1000 });
        return res.status(200).json({ success: true, message: "Logged in successfully.", data: admin, role: admin.role, token });
    } catch (error) {
        console.log(error)
        return res.status(500).json({ success: false, message: error.message });
    }
}

exports.ChangePassword = async (req, res) => {
    const { oldPassword, newPassword } = req.body;
    if (!oldPassword || !newPassword) return res.status(400).json({ success: false, message: 'Both old and new passwords are required.' });
    try {
        const user = await AdminModel.findById(req.admin._id);
        if (!user) return res.status(404).json({ success: false, message: 'Admin not found' });
        const isMatch = await getComparePassword(user, oldPassword);
        if (!isMatch) return res.status(400).json({ success: false, message: 'Old password is incorrect' });
        const hashPassword = await getHashPassword(newPassword)
        user.password = hashPassword;
        await user.save();
        res.status(200).json({ success: true, message: 'Password changed successfully' });
    } catch (error) {

        res.status(500).json({ success: false, message: 'Server error' });
    }
}

exports.AdminLogout = async (req, res) => {
    try {
        const admin = await AdminModel.findById(req.admin._id);
        if (admin) {
            admin.token = null;
            admin.tokenBlock.push(req.cookies.ymk_admin);
            await admin.save();
        }
        res.clearCookie('wallet_coin_admin', { httpOnly: true, secure: true });
        return res.status(200).json({ success: true, message: 'Admin Logout successful' });
    } catch (error) {

        return res.status(500).json({ success: false, message: 'Server error', error: error.message });
    }
}

exports.AdminCreate = async (req, res) => {
    try {
        const { email, mobile, password, role } = req.body;
        if (!email || !mobile || !password || !role) return res.status(500).json({ success: false, message: "All field are required." });
        const adminFind = await AdminModel.findOne({ email });
        if (adminFind) return res.status(500).json({ success: false, message: "Admin already exist." });
        const newPassword = await getHashPassword(password);
        const id = await generateCustomId({ prefix: "XIO-ADMIN", min: 5, max: 5 })
        const newAdmin = new AdminModel({ id, email, mobile, password: newPassword, role });
        await newAdmin.save();
        return res.status(201).json({ success: true, message: "Admin created successfully." });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message })
    }
}
exports.AdminUpdate = async (req, res) => {
    try {
        const { email, mobile, password, role } = req.body;
        const adminFind = await AdminModel.findOne(req.params.id);
        if (!adminFind) return res.status(500).json({ success: false, message: "Admin already exist." });
        const newPassword = await getHashPassword(password);
        if (password) adminFind.password = newPassword;
        if (email) adminFind.email = email;
        if (mobile) adminFind.mobile = mobile;
        if (role) adminFind.role = role;
        await adminFind.save()
        return res.status(201).json({ success: true, message: "Admin updated successfully." });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message })
    }
}
exports.AdminDelete = async (req, res) => {
    try {
        const adminFind = await AdminModel.findByIdAndDelete(req.params.id);
        if (!adminFind) return res.status(500).json({ success: false, message: "Admin already exist." });
        return res.status(201).json({ success: true, message: "Admin deleted successfully." });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message })
    }
}


exports.getAllPartners = async (req, res) => {
    try {
        const history = await UserModel.find({}, { sponsor: 1, account: 1, username: 1, createdAt: 1, active: 1, id: 1, referralLink: 1, investment: 1, partners: 1 })
        .populate("username email mobile country countryCode")
        .populate([{ path: "sponsor", select: "id username email mobile country countryCode -_id" }])
        .sort({ createdAt: 1 });
        res.status(200).json({ success: true, data: history, message: "Get All Partners successfully." })
    } catch (error) {
        res.status(500).json({ success: false, message: error.message })
    }
}

exports.getUser = async (req, res) => {
    try {
        const { username } = req.body;
        if (!username) res.status(500).json({ success: false, message: "username is required." });
        const user = await UserModel.findOne({ id: username });
        if (!user) res.status(500).json({ success: false, data: user, message: "User not found." });
        const packageFind = await PackageModel.findOne({ title: "LIVE AC" });
        if (!packageFind) return res.status(500).json({ success: false, message: "Package not found." });
        const tx = await TransactionModel.aggregate([
            { $match: { user: user._id, package: packageFind._id, type: "Deposit" } },
            { $group: { _id: null, totalInvestment: { $sum: "$investment" }, transactions: { $push: "$$ROOT" } } }
        ]);
        const totalInvestment = tx[0]?.totalInvestment || 0;
        res.status(200).json({ success: true, data: { ...user._doc, totalLivetrade: totalInvestment }, message: "Get User successfully." })
    } catch (error) {
        console.log(error);
        res.status(500).json({ success: false, message: error.message })
    }
}

//  ----------------- USER BLOCK START --------------------------------
exports.UserBlock = async (req, res) => {
    try {
        const { id } = req.params;
        if (!id) res.status(500).json({ success: false, message: "ID is required." });
        const history = await UserModel.findById(id);
        if (!history) res.status(500).json({ success: true, data: history, message: "User not found." });
        history.active.isBlocked = !history.active.isBlocked;
        await history.save();
        const message = history.active.isBlocked ? 'block' : 'unblock';
        res.status(200).json({ success: true, data: history, message: `User ${message}ed successfully.` })
    } catch (error) {
        res.status(500).json({ success: false, message: error.message })
    }
}
//  ----------------- USER BLOCK END --------------------------------

exports.UserROIBlock = async (req, res) => {
    try {
        const { id } = req.params;
        if (!id) res.status(500).json({ success: false, message: "ID is required." });
        const history = await UserModel.findById(id);
        if (!history) res.status(500).json({ success: true, data: history, message: "User not found." });
        history.active.isRoiBlocked = !history.active.isRoiBlocked;
        await history.save();
        const message = history.active.isRoiBlocked ? 'block' : 'unblock';
        res.status(200).json({ success: true, data: history, message: `User Roi ${message}ed successfully.` })
    } catch (error) {
        res.status(500).json({ success: false, message: error.message })
    }
}

exports.UserCurrentIncomeHold = async (req, res) => {
    try {
        const { id } = req.params;
        if (!id) res.status(500).json({ success: false, message: "ID is required." });
        const history = await UserModel.findById(id);
        if (!history) res.status(500).json({ success: true, data: history, message: "User not found." });
        history.active.isCurrentIncomeHold = !history.active.isCurrentIncomeHold;
        await history.save();
        const message = history.active.isCurrentIncomeHold ? 'block' : 'unblock';
        res.status(200).json({ success: true, data: history, message: `User Capital ${message}ed successfully.` })
    } catch (error) {
        res.status(500).json({ success: false, message: error.message })
    }
}

exports.updateUserInfo = async (req, res) => {
    try {
        const { id } = req.params;
        const { account, username, email, mobile, country, countryCode, password } = req.body;

        if (!id)
            return res.status(400).json({ success: false, message: "User ID is required." });

        const user = await UserModel.findById(id);
        if (!user)
            return res.status(404).json({ success: false, message: "User not found." });

        // Update only provided fields
        if (account) user.account = account;
        if (username) user.username = username;
        if (email) user.email = email;
        if (mobile) user.mobile = mobile;
        if (country) user.country = country;
        if (countryCode) user.countryCode = countryCode;

        // Encrypt password only if non-empty string is provided
        if (typeof password === 'string' && password.trim() !== '') {
            user.password = await encryptData(password.trim());
        }

        await user.save();

        // Don't return password in response
        const userObj = user.toObject();
        delete userObj.password;

        res.status(200).json({
            success: true,
            data: userObj,
            message: password ? "User info and password updated successfully." : "User info updated successfully.",
        });
    } catch (error) {
        console.error("Error in updateUserInfo:", error);
        res.status(500).json({ success: false, message: error.message });
    }
};

exports.getTradingProfitIncomes = async (req, res) => {
    try {
        const history = await CommissionIncome.find({ type: "Trading Profit Income" }).populate([{ path: "user", select: 'id username -_id' }, { path: "package", select: "title -_id" }])
        const totalIncome = history.reduce((sum, investment) => sum + investment.income, 0);
        const startOfToday = new Date();
        startOfToday.setHours(0, 0, 0, 0);
        const todayLevelIncome = history.filter(investment => investment.createdAt >= startOfToday);
        const todayTotal = todayLevelIncome.reduce((sum, investment) => sum + investment.income, 0);
        res.status(200).json({ success: true, message: "Trading Profit Incomes Reports", data: { history, totalIncome, todayTotal } })
    } catch (error) {
        res.status(500).json({ success: false, message: error.message })
    }
}
exports.getLevelIncomes = async (req, res) => {
    try {
        const history = await CommissionIncome.find({ type: "Level Income" }).populate({ path: "user fromUser", select: 'id username -_id' })
        const totalIncome = history.reduce((sum, investment) => sum + investment.income, 0);
        const startOfToday = new Date();
        startOfToday.setHours(0, 0, 0, 0);
        const todayLevelIncome = history.filter(investment => investment.createdAt >= startOfToday);
        const todayTotal = todayLevelIncome.reduce((sum, investment) => sum + investment.income, 0);
        res.status(200).json({ success: true, message: "Level Incomes Reports", data: { history, totalIncome, todayTotal } })
    } catch (error) {
        res.status(500).json({ success: false, message: error.message })
    }
}
exports.getMatchingIncomes = async (req, res) => {
    try {
        const history = await CommissionIncome.find({ type: "Matching Income" }).populate({ path: "user", select: 'id username -_id' })
        const totalIncome = history.reduce((sum, investment) => sum + investment.income, 0);
        const startOfToday = new Date();
        startOfToday.setHours(0, 0, 0, 0);
        const todayLevelIncome = history.filter(investment => investment.createdAt >= startOfToday);
        const todayTotal = todayLevelIncome.reduce((sum, investment) => sum + investment.income, 0);
        res.status(200).json({ success: true, message: "Matching Income Reports", data: { history, totalIncome, todayTotal } })
    } catch (error) {
        res.status(500).json({ success: false, message: error.message })
    }
}
exports.getGlobalAchieverIncomes = async (req, res) => {
    try {
        const history = await CommissionIncome.find({ type: "Global Archive Reward" }).populate([{ path: "user", select: 'id username -_id' }, { path: "reward", select: '-users' }])
        const totalIncome = history.reduce((sum, investment) => sum + investment.income, 0);
        const startOfToday = new Date();
        startOfToday.setHours(0, 0, 0, 0);
        const todayLevelIncome = history.filter(investment => investment.createdAt >= startOfToday);
        const todayTotal = todayLevelIncome.reduce((sum, investment) => sum + investment.income, 0);
        res.status(200).json({ success: true, message: "Global Archive Reward Reports", data: { history, totalIncome, todayTotal } })
    } catch (error) {
        res.status(500).json({ success: false, message: error.message })
    }
}
exports.getRankRewardIncomes = async (req, res) => {
    try {
        const history = await CommissionIncome.find({ type: "Rank Reward" }).populate([{ path: "user", select: 'id username -_id' }, { path: "reward", select: '-users' }])
        res.status(200).json({ success: true, message: "Monthly Incomes Reports", data: { history } })
    } catch (error) {
        console.log(error)
        res.status(500).json({ success: false, message: error.message })
    }
};
exports.getLiveTradingIncomes = async (req, res) => {
    try {
        const history = await CommissionIncome.find({ type: "Live Trading Income" }).populate([{ path: "user", select: 'id username -_id' }, { path: "reward", select: '-users' }])
        res.status(200).json({ success: true, message: "Monthly Incomes Reports", data: { history } })
    } catch (error) {
        console.log(error)
        res.status(500).json({ success: false, message: error.message })
    }
};

exports.getReferralIncomes = async (req, res) => {
    try {
        const history = await CommissionIncome.find({ type: "Referral Income" }).populate([{ path: "user fromUser", select: "id username -_id" }])
        const totalIncome = history.reduce((sum, investment) => sum + investment.income, 0);
        const startOfToday = new Date();
        startOfToday.setHours(0, 0, 0, 0);
        const todayReferralIncome = history.filter(investment => investment.createdAt >= startOfToday);
        const todayTotal = todayReferralIncome.reduce((sum, investment) => sum + investment.income, 0);
        res.status(200).json({ success: true, message: "Referral Incomes Reports", data: { history, totalIncome, todayTotal } })
    } catch (error) {
        res.status(500).json({ success: false, message: error.message })
    }
}
exports.getInvestmentReports = async (req, res) => {
    try {
        const history = await TransactionModel.find({ type: "Deposit" }).populate({ path: "user", select: 'id username -_id' })
        const total = history.reduce((total, investment) => total + investment.investment, 0);
        const startOfToday = new Date();
        startOfToday.setHours(0, 0, 0, 0);
        const todayInvestments = history.filter(txn => txn.createdAt >= startOfToday);
        const todayTotal = todayInvestments.reduce((sum, txn) => sum + txn.investment, 0);
        res.status(200).json({ success: true, message: "Deposit Reports", data: { history, total, today: todayTotal } })
    } catch (error) {
        res.status(500).json({ success: false, message: error.message })
    }
};

// Helper function to format withdrawal history
const formatWithdrawalHistory = (history) => {
    return history.map(item => ({
        ...item.toObject(),
        name: item.user?.username || 'N/A',
        email: item.user?.email || 'N/A',
        username: item.user?.id || item.user?.username || 'N/A',
        amount: item.investment || 0,
        date: item.createdAt,
    }));
};

exports.getWithdrawReports = async (req, res) => {
    try {
        const history = await TransactionModel.find({ type: "Withdrawal" })
            .populate({ path: "user", select: 'id username email -_id' })
            .sort({ createdAt: -1 });
        
        // Format history to include name (using username if name not available) and other required fields
        const formattedHistory = formatWithdrawalHistory(history);
        
        const total = history.reduce((total, investment) => total + investment.investment, 0);
        const startOfToday = new Date();
        startOfToday.setHours(0, 0, 0, 0);
        const todayInvestments = history.filter(txn => txn.createdAt >= startOfToday);
        const todayTotal = todayInvestments.reduce((sum, txn) => sum + txn.investment, 0);
        // Return in both formats for backward compatibility
        // Frontend can access via response.data (array) or response.data.history (array)
        res.status(200).json({ 
            success: true, 
            message: "Withdrawal Reports", 
            data: {
                history: formattedHistory,  // Original structure for backward compatibility
                total, 
                today: todayTotal
            },
            // Also return as direct array for easier access
            history: formattedHistory
        })
    } catch (error) {
        res.status(500).json({ success: false, message: error.message })
    }
};

// Get approved withdrawals (status: "Completed")
exports.getApprovedWithdrawalRequests = async (req, res) => {
    try {
        const history = await TransactionModel.find({ 
            type: "Withdrawal",
            status: "Completed"
        })
            .populate({ path: "user", select: 'id username email -_id' })
            .sort({ createdAt: -1 });
        
        const formattedHistory = formatWithdrawalHistory(history);
        
        res.status(200).json({ 
            success: true, 
            message: "Approved Withdrawal Requests", 
            data: formattedHistory,
            history: formattedHistory
        })
    } catch (error) {
        res.status(500).json({ success: false, message: error.message })
    }
};

// Get rejected withdrawals (status: "Cancelled" or "rejected")
exports.getRejectedWithdrawalRequests = async (req, res) => {
    try {
        const history = await TransactionModel.find({ 
            type: "Withdrawal",
            status: { $in: ["Cancelled", "rejected", "Rejected"] }
        })
            .populate({ path: "user", select: 'id username email -_id' })
            .sort({ createdAt: -1 });
        
        const formattedHistory = formatWithdrawalHistory(history);
        
        res.status(200).json({ 
            success: true, 
            message: "Rejected Withdrawal Requests", 
            data: formattedHistory,
            history: formattedHistory
        })
    } catch (error) {
        res.status(500).json({ success: false, message: error.message })
    }
};

exports.getIncomeSummary = async (req, res) => {
    try {
        // ✅ FIX: Calculate today's date range in IST timezone (matching cron job logic)
        // Cron runs at 5:30 AM IST = 00:00 UTC, so we need to use IST for "today" calculation
        const now = new Date();
        const istOffset = 5.5 * 60 * 60 * 1000; // IST is UTC+5:30
        const istNow = new Date(now.getTime() + istOffset);
        
        // Get date components in IST
        const year = istNow.getUTCFullYear();
        const month = istNow.getUTCMonth();
        const day = istNow.getUTCDate();
        
        // Start of today in IST = 00:00 UTC of current IST date
        const todayStart = new Date(Date.UTC(year, month, day, 0, 0, 0, 0));
        
        // End of today in IST = 23:59:59 UTC of current IST date
        const todayEnd = new Date(Date.UTC(year, month, day, 23, 59, 59, 999));

        const users = await UserModel.countDocuments();
        const userActive = await UserModel.countDocuments({ 'active.isActive': true });
        const userInactive = await UserModel.countDocuments({ 'active.isActive': false });

        const capitalize = (str) => str.charAt(0).toUpperCase() + str.slice(1);

        const incomeSources = {
            liveTrading: { model: CommissionIncome, field: "income", match: { type: "Live Trading Income" } },
            trading: { model: CommissionIncome, field: "income", match: { type: "Trading Profit Income" } },
            level: { model: CommissionIncome, field: "income", match: { type: "Level Income" } },
            globalAchiever: { model: CommissionIncome, field: "income", match: { type: "Global Archive Reward" } },
            matching: { model: CommissionIncome, field: "income", match: { type: "Matching Income" } },
            referral: { model: CommissionIncome, field: "income", match: { type: "Referral Income" } },
            transaction: { model: TransactionModel, field: "investment", match: { type: "Deposit" } },
            // ✅ FIX: Count "Completed" + "Processing" withdrawals, exclude "Cancelled" withdrawals
            // Processing withdrawals should be deducted because amount is already on hold
            // When withdrawal is cancelled, it should not reduce "Available to Withdraw"
            withdraw: { model: TransactionModel, field: "investment", match: { type: "Withdrawal", status: { $in: ["Completed", "Processing"] } } },
        };

        const results = {};
        let totalIncome = 0;
        let todayIncome = 0;

        const promises = [];

        for (const key in incomeSources) {
            const { model, field, match = {} } = incomeSources[key];

            // Total income
            promises.push(
                model.aggregate([
                    { $match: match },
                    { $group: { _id: null, total: { $sum: `$${field}` } } },
                ])
            );

            // Today's income
            promises.push(
                model.aggregate([
                    { 
                        $match: { 
                            ...match, 
                            createdAt: { 
                                $gte: todayStart, 
                                $lte: todayEnd 
                            } 
                        } 
                    },
                    { 
                        $group: { 
                            _id: null, 
                            total: { 
                                $sum: { 
                                    $ifNull: [`$${field}`, 0] 
                                } 
                            } 
                        } 
                    },
                ])
            );
        }

        const allResults = await Promise.all(promises);

        Object.keys(incomeSources).forEach((key, i) => {
            const total = allResults[i * 2]?.[0]?.total || 0;
            const today = allResults[i * 2 + 1]?.[0]?.total || 0;

            results[`total${capitalize(key)}`] = total;
            results[`today${capitalize(key)}`] = today;

            if (["liveTrading", "trading", "level", "matching", "globalAchiever", "referral"].includes(key)) {
                totalIncome += total;
                todayIncome += today;
            }
        });

        // ✅ Calculate Total Investment (only Completed deposits)
        const totalInvestmentAgg = await TransactionModel.aggregate([
            { 
                $match: { 
                    type: "Deposit",
                    status: "Completed"
                } 
            },
            { 
                $group: { 
                    _id: null, 
                    total: { 
                        $sum: { 
                            $ifNull: ["$investment", 0] 
                        } 
                    } 
                } 
            }
        ]);
        const todayInvestmentAgg = await TransactionModel.aggregate([
            { 
                $match: { 
                    type: "Deposit",
                    status: "Completed",
                    createdAt: { 
                        $gte: todayStart, 
                        $lte: todayEnd 
                    } 
                } 
            },
            { 
                $group: { 
                    _id: null, 
                    total: { 
                        $sum: { 
                            $ifNull: ["$investment", 0] 
                        } 
                    } 
                } 
            }
        ]);

        results.totalInvestment = Number(totalInvestmentAgg[0]?.total || 0);
        results.todayInvestment = Number(todayInvestmentAgg[0]?.total || 0);

        // ✅ Calculate Rank Reward Income (for "Available to Withdraw" calculation)
        const totalRankRewardAgg = await CommissionIncome.aggregate([
            { $match: { type: "Rank Reward", status: "Completed" } },
            { $group: { _id: null, total: { $sum: "$income" } } }
        ]);
        results.totalRankReward = Number(totalRankRewardAgg[0]?.total || 0);

        return res.status(200).json({ success: true, message: "Income Summary", data: { ...results, totalIncome, todayIncome, users, userActive, userInactive } });
    } catch (error) {
        console.error("Income Summary Error:", error);
        return res.status(500).json({ success: false, message: "Internal Server Error" });
    }
};


exports.getDirectDownline = async (req, res) => {
    try {
        const downline = await getDirectPartnersDownlines({ userId: req.params.id });
        res.status(200).json({ success: true, data: downline })
    } catch (error) {
        res.status(500).json({ success: false, message: error.message })
    }
}

exports.getAdminToDashboardUser = async (req, res) => {
    try {
        const { id } = req.body;
        if (!id) return res.status(500).json({ success: false, message: "username is required." });
        const [userDoc, adminDoc] = await Promise.all([
            UserModel.findById(id).populate('incomeDetails', 'income').populate("sponsor"),
            AdminModel.findById(id)
        ]);

        const account = userDoc || adminDoc;
        const accountType = userDoc ? 'user' : adminDoc ? 'admin' : null;

        if (!account) {
            return res.status(404).json({ success: false, message: 'User not found.' });
        }
        //     if (account.active.isBlocked) return res.status(400).json({ success: false, message: 'Your account has been blocked. Please contact the admin.' });
        const token = await getToken(account);
        if (!token) return res.status(500).json({
            success: false, message:
                "Token generation failed."
        });
        account.token.token = token;
        await account.save();
        res.cookie('hts', token, { httpOnly: true, secure: true, sameSite: 'Strict', path: '/', maxAge: 30 * 24 * 60 * 60 * 1000 });
        return res.status(200).json({ success: true, message: `Login successfully.`, token, data: account, role: account.role, admin: 'back' });
    } catch (error) {
        console.log(error);
        return res.status(500).json({ success: false, message: error.message });
    }
}
exports.getAdminStats = async (req, res) => {
    try {
        // ✅ FIX: Calculate today's date range in IST timezone (matching cron job logic)
        // Cron runs at 5:30 AM IST = 00:00 UTC, so we need to use IST for "today" calculation
        const now = new Date();
        const istOffset = 5.5 * 60 * 60 * 1000; // IST is UTC+5:30
        const istNow = new Date(now.getTime() + istOffset);
        
        // Get date components in IST
        const year = istNow.getUTCFullYear();
        const month = istNow.getUTCMonth();
        const day = istNow.getUTCDate();
        
        // Start of today in IST = 00:00 IST = previous day 18:30 UTC
        // But cron creates records at 00:00 UTC, so we use 00:00 UTC of current IST date
        const startOfDay = new Date(Date.UTC(year, month, day, 0, 0, 0, 0));
        
        // End of today in IST = 23:59:59 IST = next day 18:29:59 UTC
        // But we want to include all records created today, so use 23:59:59 UTC of current IST date
        const endOfDay = new Date(Date.UTC(year, month, day, 23, 59, 59, 999));

        // Users
        const users = await UserModel.countDocuments();
        const userActive = await UserModel.countDocuments({ 'active.isActive': true });
        const userInactive = await UserModel.countDocuments({ 'active.isActive': false });

        // Incomes (today + total) from Commission table
        const todayIncomeAgg = await CommissionIncome.aggregate([
            { 
                $match: { 
                    createdAt: { 
                        $gte: startOfDay,
                        $lte: endOfDay
                    } 
                } 
            },
            { 
                $group: { 
                    _id: null, 
                    total: { 
                        $sum: { 
                            $ifNull: ["$income", 0] 
                        } 
                    } 
                } 
            }
        ]);
        const totalIncomeAgg = await CommissionIncome.aggregate([
            { $group: { _id: null, total: { $sum: "$income" } } }
        ]);

        // Referral Income
        const todayReferralAgg = await CommissionIncome.aggregate([
            { 
                $match: { 
                    type: "Referral Income", 
                    createdAt: { 
                        $gte: startOfDay,
                        $lte: endOfDay
                    } 
                } 
            },
            { 
                $group: { 
                    _id: null, 
                    total: { 
                        $sum: { 
                            $ifNull: ["$income", 0] 
                        } 
                    } 
                } 
            }
        ]);
        const totalReferralAgg = await CommissionIncome.aggregate([
            { $match: { type: "Referral Income" } },
            { $group: { _id: null, total: { $sum: "$income" } } }
        ]);

        // Level Income
        const todayLevelAgg = await CommissionIncome.aggregate([
            { 
                $match: { 
                    type: "Level Income", 
                    createdAt: { 
                        $gte: startOfDay,
                        $lte: endOfDay
                    } 
                } 
            },
            { 
                $group: { 
                    _id: null, 
                    total: { 
                        $sum: { 
                            $ifNull: ["$income", 0] 
                        } 
                    } 
                } 
            }
        ]);
        const totalLevelAgg = await CommissionIncome.aggregate([
            { $match: { type: "Level Income" } },
            { $group: { _id: null, total: { $sum: "$income" } } }
        ]);

        // Matching Income
        const todayMatchingAgg = await CommissionIncome.aggregate([
            { 
                $match: { 
                    type: "Matching Income", 
                    createdAt: { 
                        $gte: startOfDay,
                        $lte: endOfDay
                    } 
                } 
            },
            { 
                $group: { 
                    _id: null, 
                    total: { 
                        $sum: { 
                            $ifNull: ["$income", 0] 
                        } 
                    } 
                } 
            }
        ]);
        const totalMatchingAgg = await CommissionIncome.aggregate([
            { $match: { type: "Matching Income" } },
            { $group: { _id: null, total: { $sum: "$income" } } }
        ]);

        //Rank Reward Income
        const totalRankAgg = await CommissionIncome.aggregate([
            { $match: { type: "Rank Reward", } },
            { $group: { _id: null, total: { $sum: "$income" } } }
        ]);

        // Withdrawals
        const todayWithdrawAgg = await TransactionModel.aggregate([
            { 
                $match: { 
                    type: "Withdrawal", 
                    createdAt: { 
                        $gte: startOfDay,
                        $lte: endOfDay
                    }, 
                    status: "Completed" 
                } 
            },
            { 
                $group: { 
                    _id: null, 
                    total: { 
                        $sum: { 
                            $ifNull: ["$investment", 0] 
                        } 
                    } 
                } 
            }
        ]);
        const totalWithdrawAgg = await TransactionModel.aggregate([
            { $match: { type: "Withdrawal", status: "Completed" } },
            { $group: { _id: null, total: { $sum: "$investment" } } }
        ]);

        // Global Achievers (Reward model)
        const todayGlobalAchiever = await RewardModel.countDocuments({
            createdAt: { 
                $gte: startOfDay,
                $lte: endOfDay
            }
        });
        const totalGlobalAchiever = await RewardModel.countDocuments();

        // ✅ FIX: Trading Profit Income (from CommissionIncome, not Transaction deposits)
        // Trading Profit Income is the actual profit earned, not the deposit amount
        // ✅ FIX: Use both start and end of day for accurate date range
        const todayTradingAgg = await CommissionIncome.aggregate([
            { 
                $match: { 
                    type: "Trading Profit Income", 
                    createdAt: { 
                        $gte: startOfDay,
                        $lte: endOfDay
                    }, 
                    status: "Completed" 
                } 
            },
            { 
                $group: { 
                    _id: null, 
                    total: { 
                        $sum: { 
                            $ifNull: ["$income", 0] 
                        } 
                    } 
                } 
            }
        ]);
        
        // ✅ DEBUG: Log today's trading profit calculation
        console.log('📊 Today Trading Profit Calculation:', {
            startOfDay: startOfDay.toISOString(),
            endOfDay: endOfDay.toISOString(),
            todayTradingResult: todayTradingAgg[0]?.total || 0,
            todayTradingFinal: Number(todayTradingAgg[0]?.total || 0)
        });
        const totalTradingAgg = await CommissionIncome.aggregate([
            { $match: { type: "Trading Profit Income", status: "Completed" } },
            { $group: { _id: null, total: { $sum: "$income" } } }
        ]);

        // Transaction (all)
        const todayTransactionAgg = await TransactionModel.aggregate([
            { 
                $match: { 
                    createdAt: { 
                        $gte: startOfDay,
                        $lte: endOfDay
                    } 
                } 
            },
            { 
                $group: { 
                    _id: null, 
                    total: { 
                        $sum: { 
                            $ifNull: ["$investment", 0] 
                        } 
                    } 
                } 
            }
        ]);
        const totalTransactionAgg = await TransactionModel.aggregate([
            { $group: { _id: null, total: { $sum: "$investment" } } }
        ]);

        // Total Investment (sum of all deposits from all users)
        const todayInvestmentAgg = await TransactionModel.aggregate([
            { 
                $match: { 
                    type: "Deposit",
                    status: "Completed",
                    createdAt: { 
                        $gte: startOfDay,
                        $lte: endOfDay
                    } 
                } 
            },
            { 
                $group: { 
                    _id: null, 
                    total: { 
                        $sum: { 
                            $ifNull: ["$investment", 0] 
                        } 
                    } 
                } 
            }
        ]);
        const totalInvestmentAgg = await TransactionModel.aggregate([
            { 
                $match: { 
                    type: "Deposit",
                    status: "Completed"
                } 
            },
            { 
                $group: { 
                    _id: null, 
                    total: { 
                        $sum: { 
                            $ifNull: ["$investment", 0] 
                        } 
                    } 
                } 
            }
        ]);


        return res.json({
            users,
            userActive,
            userInactive,
            todayIncome: todayIncomeAgg[0]?.total || 0,
            totalIncome: totalIncomeAgg[0]?.total || 0,
            todayReferral: todayReferralAgg[0]?.total || 0,
            totalReferral: totalReferralAgg[0]?.total || 0,
            todayLevel: todayLevelAgg[0]?.total || 0,
            totalLevel: totalLevelAgg[0]?.total || 0,
            todayMatching: todayMatchingAgg[0]?.total || 0,
            totalMatching: totalMatchingAgg[0]?.total || 0,
            todayWithdraw: todayWithdrawAgg[0]?.total || 0,
            totalWithdraw: totalWithdrawAgg[0]?.total || 0,
            todayGlobalAchiever,
            totalGlobalAchiever,
            totalRankReward: totalRankAgg[0]?.total || 0,
            todayTransaction: Number(todayTransactionAgg[0]?.total || 0),
            totalTransaction: Number(totalTransactionAgg[0]?.total || 0),
            todayTrading: Number(todayTradingAgg[0]?.total || 0),
            totalTrading: Number(totalTradingAgg[0]?.total || 0),
            todayInvestment: Number(todayInvestmentAgg[0]?.total || 0),
            totalInvestment: Number(totalInvestmentAgg[0]?.total || 0),
            success: true,
            message: "Admin stats fetched successfully"
        });
    } catch (err) {
        console.error("❌ Admin stats error:", err.message);
        res.status(500).json({ error: "Server error", success: false, message: err.message });
    }
};


exports.getUserIncomeByStatus = async (req, res) => {
    try {
        // Get all blocked users
        const blockedUsers = await UserModel.find({ 'active.isBlocked': true }).select('_id');
        const blockedUserIds = blockedUsers.map(user => user._id);

        // Get all active users (active and not blocked)
        const activeUsers = await UserModel.find({ 
            'active.isActive': true,
            'active.isBlocked': false 
        }).select('_id');
        const activeUserIds = activeUsers.map(user => user._id);

        // Calculate total income for blocked users
        const blockedIncomeAgg = await CommissionIncome.aggregate([
            {
                $match: {
                    user: { $in: blockedUserIds }
                }
            },
            {
                $group: {
                    _id: null,
                    total: { $sum: { $ifNull: ["$income", 0] } }
                }
            }
        ]);
        const blockedUsersIncome = Number(blockedIncomeAgg[0]?.total || 0);

        // Calculate total income for active users
        const activeIncomeAgg = await CommissionIncome.aggregate([
            {
                $match: {
                    user: { $in: activeUserIds }
                }
            },
            {
                $group: {
                    _id: null,
                    total: { $sum: { $ifNull: ["$income", 0] } }
                }
            }
        ]);
        const activeUsersIncome = Number(activeIncomeAgg[0]?.total || 0);

        return res.status(200).json({
            success: true,
            message: "User income by status fetched successfully",
            data: {
                blockedUsersIncome,
                activeUsersIncome
            }
        });
    } catch (error) {
        console.error("❌ Error fetching user income by status:", error);
        return res.status(500).json({
            success: false,
            message: "Server error while fetching user income by status",
            error: error.message,
        });
    }
};

exports.getRecentTransactions = async (req, res) => {
    try {
        const transactions = await TransactionModel.find()
            .populate("user", "id username email")
            .populate("package", "title")
            .sort({ createdAt: -1 })
            .limit(10);

        return res.status(200).json({
            success: true,
            message: "Recent transactions fetched successfully",
            data: transactions
        });
    } catch (error) {
        console.error("❌ Error fetching recent transactions:", error);
        return res.status(500).json({
            success: false,
            message: "Server error while fetching transactions",
            error: error.message,
        });
    }
};

exports.getAllTransactions = async (req, res) => {
    try {
        const transactions = await TransactionModel.find()
            .populate("user", "id username email") // populate user details including id
            .populate("package", "title")       // populate package details
            .sort({ createdAt: -1 });           // latest first

        return res.status(200).json({
            success: true,
            message: "All transactions fetched successfully",
            data: transactions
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

exports.getIncomeHistory = async (req, res) => {
    try {
        // ✅ For Group Trading Profit page: Only return Level Income type
        // Other income types (Trading Profit, Referral Income, etc.) are filtered out
        const history = await CommissionIncome.find({ 
            type: "Level Income" // ✅ Only Level Income for Group Trading Profit page
        })
            .select('id amount income reward package tx user fromUser percentage leftBusiness rightBusiness level days rewardPaid legBreakdown totalWeeks weeklyDistribution currentWeek type status createdAt updatedAt')
            .populate({ path: 'user', select: 'id username email', strictPopulate: false })
            .populate({ path: 'fromUser', select: 'id username email', strictPopulate: false })
            .populate({ path: 'package', select: 'title', strictPopulate: false })
            .populate({ path: 'reward', select: 'title', strictPopulate: false })
            .sort({ createdAt: -1 })
            .lean();

        console.log(`📊 Admin Level Income records found: ${history.length}`);

        // Format transactions to ensure custom id is included and user/fromUser have custom id
        const formattedHistory = history.map(transaction => {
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

        return res.status(200).json({
            success: true,
            message: 'Admin Income History (Level Income only)',
            data: formattedHistory,
        });
    } catch (error) {
        console.error('Admin Income History Error:', error);
        return res.status(500).json({
            success: false,
            message: 'Internal Server Error'
        });
    }
};


