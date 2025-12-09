const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { UserModel } = require('../models/user.model');
const { TransactionModel } = require('../models/transaction.model');
const { PackageModel } = require('../models/package.model');
const { IncomeModel } = require('../models/income.model');
const { CommissionIncome } = require('../models/commission.model');
const { generateCustomId } = require('./generator.uniqueid');
const { NumberFixed } = require('./NumberFixed');
const { distributeGenerationROI } = require('../controllers/roi.controller');

// Cache for packages to avoid repeated queries
const packageCache = new Map();

// Get start and end of a specific date in IST
const getStartOfDayIST = (date) => {
    const d = new Date(date);
    d.setUTCHours(0, 0, 0, 0);
    // IST is UTC+5:30, so subtract 5.5 hours to get UTC equivalent
    const istOffset = 5.5 * 60 * 60 * 1000;
    return new Date(d.getTime() - istOffset);
};

const getEndOfDayIST = (date) => {
    const d = new Date(date);
    d.setUTCHours(23, 59, 59, 999);
    const istOffset = 5.5 * 60 * 60 * 1000;
    return new Date(d.getTime() - istOffset);
};

// Optimized version of distributeGenerationROI that uses pre-fetched data
const distributeGenerationROIOptimized = async (userId, totalProfit, userMap, tradingProfitMap) => {
    try {
        const user = userMap.get(userId.toString());
        if (!user) {
            // Fallback to original function if user not in cache
            return await distributeGenerationROI(userId, totalProfit);
        }

        let currentUser = user;
        let level = 1;
        const totalTradingProfitForLevelIncome = totalProfit;

        // Get user's trading profits from cache
        const userTradingProfits = tradingProfitMap.get(userId.toString()) || [];
        const latestTradingProfit = userTradingProfits.length > 0 
            ? userTradingProfits.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0]
            : null;

        while (currentUser && level <= 18) {
            const sponsorId = currentUser.sponsor?._id || currentUser.sponsor;
            if (!sponsorId) break;

            // Get upline from cache
            const upline = userMap.get(sponsorId.toString());
            if (!upline) {
                // If not in cache, fetch it (shouldn't happen but fallback)
                const fetchedUpline = await UserModel.findById(sponsorId).populate("partners");
                if (!fetchedUpline) break;
                if (fetchedUpline.active?.isBlocked || !fetchedUpline.active?.isActive) {
                    currentUser = fetchedUpline;
                    level++;
                    continue;
                }
                if (fetchedUpline.investment < 50) {
                    currentUser = fetchedUpline;
                    level++;
                    continue;
                }
            } else {
                if (upline.active?.isBlocked || !upline.active?.isActive) {
                    currentUser = upline;
                    level++;
                    continue;
                }
                if (upline.investment < 50) {
                    currentUser = upline;
                    level++;
                    continue;
                }
            }

            // Get upline document (fetch if not in cache)
            let uplineDoc;
            if (upline) {
                // If in cache, fetch as document for operations
                uplineDoc = await UserModel.findById(sponsorId).populate("partners");
            } else {
                uplineDoc = await UserModel.findById(sponsorId).populate("partners");
            }
            
            if (!uplineDoc) break;

            // Calculate max levels
            const activeDirects = (uplineDoc.partners || []).filter(p => p.active?.isActive).length;
            const unlockedDirects = Math.min(activeDirects, 9);
            const maxLevels = unlockedDirects * 2;

            if (level <= maxLevels) {
                // Check if downline has trading profit (from cache)
                const downlineTradingProfit = tradingProfitMap.get(currentUser._id.toString());
                if (!downlineTradingProfit || downlineTradingProfit.length === 0) {
                    currentUser = uplineDoc;
                    level++;
                    continue;
                }

                const percent = getLevelPercent(level);
                if (percent > 0) {
                    const expectedTotalLevelIncome = (totalTradingProfitForLevelIncome * percent) / 100;

                    // Get income details (single query)
                    let income = uplineDoc.incomeDetails;
                    if (!income) {
                        income = await IncomeModel.create({ user: uplineDoc._id });
                        uplineDoc.incomeDetails = income._id;
                        await uplineDoc.save();
                    } else {
                        income = await IncomeModel.findById(income);
                    }

                    // Check 5x limit
                    const totalInvestment = uplineDoc.investment || 0;
                    const maxOverallIncome = totalInvestment * 5;
                    const currentTotalIncome = income.income.totalIncome || 0;
                    const remainingOverallLimit = maxOverallIncome - currentTotalIncome;

                    if (remainingOverallLimit <= 0) {
                        currentUser = uplineDoc;
                        level++;
                        continue;
                    }

                    const allowedLevelIncome = Math.min(expectedTotalLevelIncome, remainingOverallLimit);
                    if (allowedLevelIncome <= 0) {
                        currentUser = uplineDoc;
                        level++;
                        continue;
                    }

                    // Check existing level income (single query)
                    const existingLevelIncome = await CommissionIncome.findOne({
                        user: uplineDoc._id,
                        fromUser: userId,
                        level: level,
                        type: "Level Income",
                        status: "Completed"
                    });

                    if (existingLevelIncome) {
                        const existingAmount = Number(existingLevelIncome.income) || 0;
                        const difference = allowedLevelIncome - existingAmount;

                        if (Math.abs(difference) > 0.01) {
                            income.income.currentIncome = NumberFixed(income.income.currentIncome, -existingAmount);
                            income.income.totalIncome = NumberFixed(income.income.totalIncome, -existingAmount);

                            existingLevelIncome.income = allowedLevelIncome;
                            existingLevelIncome.amount = totalTradingProfitForLevelIncome;
                            await existingLevelIncome.save();

                            income.income.currentIncome = NumberFixed(income.income.currentIncome, allowedLevelIncome);
                            income.income.totalIncome = NumberFixed(income.income.totalIncome, allowedLevelIncome);
                            await income.save();
                        }
                    } else {
                        const genIncome = allowedLevelIncome;

                        income.income.currentIncome = NumberFixed(income.income.currentIncome, genIncome);
                        income.income.totalIncome = NumberFixed(income.income.totalIncome, genIncome);
                        await income.save();

                        const id = generateCustomId({ prefix: 'XPEO-LVL', max: 14, min: 14 });
                        const days = await CommissionIncome.countDocuments({
                            user: uplineDoc._id,
                            fromUser: userId,
                            type: "Level Income",
                            status: "Completed"
                        });

                        const recordDate = latestTradingProfit ? latestTradingProfit.createdAt : new Date();

                        const newLevel = new CommissionIncome({
                            id,
                            user: uplineDoc._id,
                            fromUser: userId,
                            level: level,
                            income: genIncome,
                            percentage: percent,
                            amount: Number(totalTradingProfitForLevelIncome),
                            days: Number(days + 1),
                            type: "Level Income",
                            status: "Completed",
                            createdAt: recordDate
                        });

                        income.levelIncome.history.push(newLevel._id);
                        await newLevel.save();
                        await income.save();
                    }
                }
            }

            currentUser = uplineDoc;
            level++;
        }
    } catch (err) {
        // Fallback to original function on error
        return await distributeGenerationROI(userId, totalProfit);
    }
};

// Helper function for level percent (same as in roi.controller.js)
function getLevelPercent(level) {
    if (level === 1) return 20;
    if (level === 2) return 15;
    if (level === 3) return 10;
    if (level === 4) return 8;
    if (level === 5) return 7;
    if (level === 6) return 6;
    if (level === 7) return 5;
    if (level === 8) return 4;
    if (level === 9) return 3;
    if (level === 10) return 2;
    if (level === 11) return 1;
    if (level === 12) return 1;
    if (level === 13) return 2;
    if (level === 14) return 3;
    if (level === 15) return 3;
    if (level === 16) return 3;
    if (level === 17) return 3;
    if (level === 18) return 4;
    return 0;
}

// Calculate trading profit for a specific date
const calculateTradingProfitForDate = async (user, targetDate) => {
    try {
        let incomeDetails = await IncomeModel.findById(user.incomeDetails);
        if (!incomeDetails) {
            incomeDetails = await IncomeModel.create({ user: user._id });
            user.incomeDetails = incomeDetails._id;
            await user.save();
        }

        const startOfDay = getStartOfDayIST(targetDate);
        const endOfDay = getEndOfDayIST(targetDate);
        
        // Check if trading profit already exists for this date
        const existingProfit = await CommissionIncome.findOne({
            user: user._id,
            type: "Trading Profit Income",
            createdAt: { $gte: startOfDay, $lte: endOfDay }
        });

        if (existingProfit) {
            // Check if amount is correct, if not, fix it
            const expectedAmount = (user.investment * 1) / 100; // 1% daily
            const existingAmount = Number(existingProfit.income) || 0;
            
            if (Math.abs(existingAmount - expectedAmount) > 0.01) {
                // Amount mismatch - fix it
                const difference = expectedAmount - existingAmount;
                const session = await mongoose.startSession();
                session.startTransaction();
                
                try {
                    // Update the record
                    existingProfit.income = expectedAmount;
                    await existingProfit.save({ session });
                    
                    // Update income details
                    if (difference > 0) {
                        incomeDetails.income.currentIncome = NumberFixed(incomeDetails.income.currentIncome, difference);
                        incomeDetails.income.totalIncome = NumberFixed(incomeDetails.income.totalIncome, difference);
                    } else {
                        incomeDetails.income.currentIncome = NumberFixed(incomeDetails.income.currentIncome, difference);
                        incomeDetails.income.totalIncome = NumberFixed(incomeDetails.income.totalIncome, difference);
                    }
                    await incomeDetails.save({ session });
                    
                    await session.commitTransaction();
                    
                    return {
                        success: true,
                        amount: expectedAmount,
                        records: 1,
                        fixed: true,
                        oldAmount: existingAmount
                    };
                } catch (error) {
                    await session.abortTransaction();
                    throw error;
                } finally {
                    session.endSession();
                }
            }
            
            return { 
                success: false, 
                amount: existingAmount, 
                reason: 'Already exists',
                existing: true
            };
        }

        // Check overall income limit (5x total investment)
        const totalInvestment = user.investment || 0;
        const maxOverallIncome = totalInvestment * 5;
        const currentTotalIncome = incomeDetails.income.totalIncome || 0;
        const remainingOverallLimit = maxOverallIncome - currentTotalIncome;

        if (remainingOverallLimit <= 0) {
            return { success: false, amount: 0, reason: '5X cap reached' };
        }

        // Get all completed deposit transactions up to target date
        const transactions = await TransactionModel.find({ 
            type: "Deposit", 
            user: user._id,
            status: "Completed",
            createdAt: { $lte: endOfDay } // Only transactions before or on target date
        }).sort({ createdAt: 1 });

        if (transactions.length === 0) {
            return { success: false, amount: 0, reason: 'No transactions' };
        }

        let totalCommission = 0;
        const commissionRecords = [];

        // Check if user has valid package transactions (with caching)
        let hasValidPackageTransaction = false;
        for (const transaction of transactions) {
            let package = packageCache.get(transaction.package?.toString());
            if (!package && transaction.package) {
                package = await PackageModel.findById(transaction.package);
                if (package) {
                    packageCache.set(transaction.package.toString(), package);
                }
            }
            if (package && package.title !== 'LIVE AC') {
                hasValidPackageTransaction = true;
                break;
            }
        }

        if (!hasValidPackageTransaction) {
            // Use investment-based calculation (like dailyRoi.js) - Fixed 1% daily
            const roiPercent = 1;
            const rawIncome = (user.investment * roiPercent) / 100;
            const allowedROI = Math.min(rawIncome, remainingOverallLimit);
            
            if (allowedROI <= 0) {
                return { success: false, amount: 0, reason: 'Would exceed 5X limit' };
            }

            // Check 2X per investment limit (optimized query)
            const allTradingProfit = await CommissionIncome.aggregate([
                {
                    $match: {
                        user: user._id,
                        type: "Trading Profit Income",
                        status: "Completed",
                        createdAt: { $lte: endOfDay }
                    }
                },
                { $group: { _id: null, totalIncome: { $sum: "$income" } } }
            ]);
            const totalTradingAmount = allTradingProfit?.[0]?.totalIncome || 0;
            const maxAllowed = user.investment * 2;
            const remaining = maxAllowed - totalTradingAmount;
            
            if (remaining <= 0) {
                return { success: false, amount: 0, reason: '2X limit reached' };
            }

            const finalIncome = Math.min(allowedROI, remaining);
            
            if (finalIncome > 0) {
                const id = generateCustomId({ prefix: 'XPEO-TD', max: 14, min: 14 });
                // Create date at 5:30 AM IST (00:00 UTC) for the target date
                const targetDateUTC = new Date(targetDate);
                targetDateUTC.setUTCHours(0, 0, 0, 0);
                
                const newMonthly = new CommissionIncome({ 
                    id, 
                    user: user._id, 
                    income: finalIncome, 
                    percentage: roiPercent, 
                    amount: Number(user.investment), 
                    type: "Trading Profit Income", 
                    status: "Completed",
                    createdAt: targetDateUTC
                });
                commissionRecords.push(newMonthly);
                totalCommission = finalIncome;
            }
        } else {
            // Use transaction-based calculation (like tradingProfitCalculate)
            for (const transaction of transactions) {
                const transactionDate = new Date(transaction.createdAt);
                if (transactionDate > endOfDay) {
                    continue; // Skip transactions after target date
                }

                // Use cache for package lookup
                let package = packageCache.get(transaction.package?.toString());
                if (!package && transaction.package) {
                    package = await PackageModel.findById(transaction.package);
                    if (package) {
                        packageCache.set(transaction.package.toString(), package);
                    }
                }
                if (!package || package.title === 'LIVE AC') continue;

                // Get total trading profit for this package up to target date
                const tradingReports = await CommissionIncome.aggregate([
                    { 
                        $match: { 
                            package: package._id, 
                            type: "Trading Profit Income", 
                            user: user._id,
                            createdAt: { $lte: endOfDay }
                        } 
                    },
                    { $group: { _id: null, totalIncome: { $sum: "$income" } } }
                ]);
                const totalTradingAmount = tradingReports?.[0]?.totalIncome || 0;
                
                // Per investment limit: 2x
                const maxAllowed = transaction.investment * 2;
                const remaining = maxAllowed - totalTradingAmount;
                
                if (remaining <= 0) {
                    continue;
                }

                // Fixed 1% daily trading profit
                const dailyPercentage = 1;
                const rawIncome = transaction.investment * (dailyPercentage / 100);
                
                // Apply both limits: per investment (2x) and overall (5x)
                const income = Math.min(rawIncome, remaining, remainingOverallLimit - totalCommission);
                
                if (income <= 0) {
                    continue;
                }

                const id = generateCustomId({ prefix: 'XPEO-TD', max: 14, min: 14 });
                // Create date at 5:30 AM IST (00:00 UTC) for the target date
                const targetDateUTC = new Date(targetDate);
                targetDateUTC.setUTCHours(0, 0, 0, 0);
                
                const newMonthly = new CommissionIncome({ 
                    id, 
                    user: user._id, 
                    income, 
                    percentage: dailyPercentage, 
                    amount: Number(transaction.investment), 
                    tx: transaction._id, 
                    type: "Trading Profit Income", 
                    status: "Completed", 
                    package: package._id,
                    createdAt: targetDateUTC
                });
                commissionRecords.push(newMonthly);
                totalCommission += income;
            }
        }

        if (totalCommission > 0 && commissionRecords.length > 0) {
            const session = await mongoose.startSession();
            session.startTransaction();

            try {
                // Save all commission records
                for (const record of commissionRecords) {
                    await record.save({ session });
                }
                
                // Update income details
                incomeDetails.income.currentIncome = NumberFixed(incomeDetails.income.currentIncome, totalCommission);
                incomeDetails.income.totalIncome = NumberFixed(incomeDetails.income.totalIncome, totalCommission);
                await incomeDetails.save({ session });
                
                await session.commitTransaction();
                
                return { 
                    success: true, 
                    amount: totalCommission, 
                    records: commissionRecords.length 
                };
            } catch (error) {
                await session.abortTransaction();
                throw error;
            } finally {
                session.endSession();
            }
        }

        return { success: false, amount: 0, reason: 'No income generated' };
    } catch (error) {
        console.error(`   ❌ Error calculating trading profit: ${error.message}`);
        return { success: false, amount: 0, reason: error.message };
    }
};

// Main function to fix previous 2 days
async function fixPrevious2DaysIncome() {
    try {
        // Connect to database
        await mongoose.connect(process.env.DATABASE_URL);
        console.log('✅ Connected to database\n');

        // Get previous 2 days (IST)
        const now = new Date();
        const istOffset = 5.5 * 60 * 60 * 1000;
        const istNow = new Date(now.getTime() + istOffset);
        
        const yesterday = new Date(istNow);
        yesterday.setUTCDate(yesterday.getUTCDate() - 1);
        yesterday.setUTCHours(0, 0, 0, 0);
        
        const dayBeforeYesterday = new Date(istNow);
        dayBeforeYesterday.setUTCDate(dayBeforeYesterday.getUTCDate() - 2);
        dayBeforeYesterday.setUTCHours(0, 0, 0, 0);

        const daysToCheck = [
            { date: yesterday, label: 'Yesterday' },
            { date: dayBeforeYesterday, label: 'Day Before Yesterday' }
        ];

        console.log('='.repeat(80));
        console.log('🔧 FIXING PREVIOUS 2 DAYS INCOME');
        console.log('='.repeat(80));
        console.log(`\n📅 Checking dates:`);
        console.log(`   ${daysToCheck[0].label}: ${yesterday.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}`);
        console.log(`   ${daysToCheck[1].label}: ${dayBeforeYesterday.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}`);

        // Pre-load all packages into cache for better performance
        console.log('📦 Loading packages into cache...');
        const allPackages = await PackageModel.find({});
        allPackages.forEach(pkg => {
            packageCache.set(pkg._id.toString(), pkg);
        });
        console.log(`✅ Loaded ${allPackages.length} packages into cache\n`);

        // Get all eligible users
        const eligibleUsers = await UserModel.find({ 
            'active.isActive': true, 
            'active.isVerified': true,
            'active.isBlocked': false,
            investment: { $gte: 50 }
        }).populate('incomeDetails').lean();

        console.log(`\n👥 Found ${eligibleUsers.length} eligible users\n`);

        let totalTradingProfitGenerated = 0;
        let totalTradingProfitFixed = 0;
        let usersProcessed = 0;
        let usersWithIssues = 0;

        // Step 1: Fix Trading Profit for previous 2 days
        console.log('\n' + '='.repeat(80));
        console.log('📊 STEP 1: FIXING TRADING PROFIT');
        console.log('='.repeat(80));

        // Batch processing configuration
        const BATCH_SIZE = 5; // Process 5 users in parallel

        for (const dayInfo of daysToCheck) {
            console.log(`\n📅 Processing ${dayInfo.label} (${dayInfo.date.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })})...`);
            let dayGenerated = 0;
            let dayFixed = 0;

            // Process users in batches
            const totalUsers = eligibleUsers.length;
            for (let i = 0; i < eligibleUsers.length; i += BATCH_SIZE) {
                const batch = eligibleUsers.slice(i, i + BATCH_SIZE);
                const batchNumber = Math.floor(i / BATCH_SIZE) + 1;
                const totalBatches = Math.ceil(totalUsers / BATCH_SIZE);
                
                console.log(`\n   📦 Processing Batch ${batchNumber}/${totalBatches} (${batch.length} users)...`);

                // Process batch in parallel
                const batchPromises = batch.map(async (user, batchIndex) => {
                    const globalIndex = i + batchIndex + 1;
                    const progress = `[${globalIndex}/${totalUsers}]`;
                    
                    try {
                        // Convert lean user back to document for operations that need it
                        const userDoc = await UserModel.findById(user._id).populate('incomeDetails');
                        const result = await calculateTradingProfitForDate(userDoc, dayInfo.date);
                        
                        if (result.success) {
                            if (result.fixed) {
                                dayFixed++;
                                totalTradingProfitFixed++;
                                console.log(`   🔧 ${progress} ${user.username || user.id}: Fixed ₹${result.oldAmount.toFixed(2)} → ₹${result.amount.toFixed(2)}`);
                            } else {
                                dayGenerated++;
                                totalTradingProfitGenerated++;
                                console.log(`   ✅ ${progress} ${user.username || user.id}: Generated ₹${result.amount.toFixed(2)} (${result.records} records)`);
                            }
                        } else {
                            // Log all reasons for debugging
                            if (result.reason === 'Already exists') {
                                console.log(`   ✓ ${progress} ${user.username || user.id}: Already exists (₹${result.amount.toFixed(2)})`);
                            } else if (result.reason === '5X cap reached') {
                                console.log(`   ⏸️  ${progress} ${user.username || user.id}: 5X cap reached`);
                            } else if (result.reason === '2X limit reached') {
                                console.log(`   ⏸️  ${progress} ${user.username || user.id}: 2X limit reached`);
                            } else if (result.reason === 'No transactions') {
                                console.log(`   ⚠️  ${progress} ${user.username || user.id}: No transactions found`);
                            } else {
                                console.log(`   ⚠️  ${progress} ${user.username || user.id}: ${result.reason}`);
                            }
                        }
                        
                        usersProcessed++;
                        return { success: true, user: user.username || user.id };
                    } catch (error) {
                        console.error(`   ❌ ${progress} Error processing ${user.username || user.id}: ${error.message}`);
                        usersWithIssues++;
                        return { success: false, user: user.username || user.id, error: error.message };
                    }
                });

                // Wait for batch to complete
                await Promise.all(batchPromises);
                console.log(`   ✅ Batch ${batchNumber} completed`);
            }

            console.log(`\n   📊 ${dayInfo.label} Summary: Generated ${dayGenerated} new, Fixed ${dayFixed} existing`);
        }

        // Step 2: Fix Level Income for all users based on total cumulative Trading Profit
        console.log('\n' + '='.repeat(80));
        console.log('📊 STEP 2: FIXING LEVEL INCOME (GROUP TRADING PROFIT)');
        console.log('='.repeat(80));

        // Get all users who have Trading Profit
        const allTradingProfits = await CommissionIncome.aggregate([
            {
                $match: {
                    type: "Trading Profit Income",
                    status: "Completed"
                }
            },
            {
                $group: {
                    _id: "$user",
                    totalTradingProfit: { $sum: "$income" }
                }
            }
        ]);

        console.log(`\n📊 Found ${allTradingProfits.length} users with Trading Profit to process...\n`);

        let levelIncomeFixed = 0;
        let levelIncomeUpdated = 0;
        let levelIncomeCreated = 0;

        // OPTIMIZATION: Pre-fetch all user data and trading profits to reduce queries
        console.log('\n   ⚡ Pre-fetching user data for optimization...');
        const userIds = allTradingProfits.map(u => u._id);
        
        // Pre-fetch all users with sponsor chains in one query
        const usersWithSponsors = await UserModel.find({ _id: { $in: userIds } })
            .populate('sponsor')
            .populate('partners')
            .lean();
        
        const userMap = new Map();
        usersWithSponsors.forEach(u => userMap.set(u._id.toString(), u));
        
        // Pre-fetch all trading profits for all users in one query
        const allTradingProfitRecords = await CommissionIncome.find({
            user: { $in: userIds },
            type: "Trading Profit Income",
            status: "Completed"
        }).lean();
        
        // Group trading profits by user
        const tradingProfitMap = new Map();
        allTradingProfitRecords.forEach(record => {
            const userId = record.user.toString();
            if (!tradingProfitMap.has(userId)) {
                tradingProfitMap.set(userId, []);
            }
            tradingProfitMap.get(userId).push(record);
        });
        
        console.log(`   ✅ Pre-fetched data for ${usersWithSponsors.length} users\n`);

        // Process with batch processing - increased batch size since we pre-fetched data
        const LEVEL_INCOME_BATCH_SIZE = 5; // Increased batch size since queries are optimized
        
        for (let i = 0; i < allTradingProfits.length; i += LEVEL_INCOME_BATCH_SIZE) {
            const batch = allTradingProfits.slice(i, i + LEVEL_INCOME_BATCH_SIZE);
            const batchNumber = Math.floor(i / LEVEL_INCOME_BATCH_SIZE) + 1;
            const totalBatches = Math.ceil(allTradingProfits.length / LEVEL_INCOME_BATCH_SIZE);
            
            console.log(`   📦 Processing Level Income Batch ${batchNumber}/${totalBatches} (${batch.length} users)...`);

            // Process batch in parallel
            const batchPromises = batch.map(async (userData, batchIndex) => {
                const globalIndex = i + batchIndex + 1;
                const progress = `[${globalIndex}/${allTradingProfits.length}]`;
                
                try {
                    const userId = userData._id;
                    const totalProfit = userData.totalTradingProfit;
                    
                    // Get user info from pre-fetched data
                    const user = userMap.get(userId.toString());
                    const userName = user?.username || user?.id || userId.toString();
                    
                    // Get count before (single query)
                    const levelIncomeBefore = await CommissionIncome.countDocuments({
                        type: "Level Income",
                        fromUser: userId,
                        status: "Completed"
                    });
                    
                    // OPTIMIZED: Pass pre-fetched data to reduce queries
                    // We'll create an optimized version that uses cached data
                    await distributeGenerationROIOptimized(userId, totalProfit, userMap, tradingProfitMap);
                    
                    // Get count after
                    const levelIncomeAfter = await CommissionIncome.countDocuments({
                        type: "Level Income",
                        fromUser: userId,
                        status: "Completed"
                    });

                    if (levelIncomeAfter > levelIncomeBefore) {
                        const created = levelIncomeAfter - levelIncomeBefore;
                        levelIncomeCreated += created;
                        console.log(`   ✅ ${progress} ${userName}: Created ${created} new level income records`);
                    } else if (levelIncomeAfter > 0) {
                        levelIncomeUpdated += levelIncomeAfter;
                        console.log(`   ✅ ${progress} ${userName}: Updated ${levelIncomeAfter} level income records`);
                    } else {
                        // Only log if there was a change
                        if (levelIncomeBefore === 0) {
                            console.log(`   ℹ️  ${progress} ${userName}: No level income (no eligible uplines)`);
                        }
                    }
                    
                    levelIncomeFixed += levelIncomeAfter;
                    
                    return { success: true, user: userName };
                } catch (error) {
                    console.error(`   ❌ ${progress} Error fixing level income for user ${userData._id}: ${error.message}`);
                    usersWithIssues++;
                    return { success: false, user: userData._id, error: error.message };
                }
            });

            // Wait for batch to complete
            await Promise.all(batchPromises);
            console.log(`   ✅ Level Income Batch ${batchNumber} completed`);
        }

        console.log(`\n✅ Level Income processing completed`);

        // Final Summary
        console.log('\n' + '='.repeat(80));
        console.log('📊 FINAL SUMMARY');
        console.log('='.repeat(80));
        console.log(`✅ Trading Profit:`);
        console.log(`   - Generated: ${totalTradingProfitGenerated} new records`);
        console.log(`   - Fixed: ${totalTradingProfitFixed} existing records`);
        console.log(`   - Users Processed: ${usersProcessed}`);
        console.log(`✅ Level Income:`);
        console.log(`   - Total Records: ${levelIncomeFixed}`);
        console.log(`   - Created: ${levelIncomeCreated} new`);
        console.log(`   - Updated: ${levelIncomeUpdated} existing`);
        console.log(`⚠️  Users with Issues: ${usersWithIssues}`);
        console.log('\n✅ Script completed successfully!\n');

        await mongoose.disconnect();
        console.log('✅ Disconnected from database');
    } catch (error) {
        console.error('\n❌ Error in fixPrevious2DaysIncome:', error);
        await mongoose.disconnect();
        process.exit(1);
    }
}

// Run the script
if (require.main === module) {
    fixPrevious2DaysIncome();
}

module.exports = { fixPrevious2DaysIncome };

