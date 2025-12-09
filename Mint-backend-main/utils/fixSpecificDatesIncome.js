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

// Level percentages for level income calculation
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

// Calculate trading profit for a specific date with createdAt set to 5:30 AM IST
const calculateTradingProfitForDate = async (user, targetDate) => {
    try {
        // ✅ CRITICAL FIX: Trading profit should NOT generate on activation date
        // Check if user was active BEFORE target date (not on target date)
        // Trading profit starts from NEXT DAY after activation
        const activeDate = user.active?.activeDate ? new Date(user.active.activeDate) : null;
        if (activeDate) {
            const targetDateOnly = new Date(targetDate);
            targetDateOnly.setHours(0, 0, 0, 0);
            const activeDateOnly = new Date(activeDate);
            activeDateOnly.setHours(0, 0, 0, 0);
            
            // If target date is before or equal to activation date, skip
            // Profit should start from NEXT DAY after activation
            if (targetDateOnly <= activeDateOnly) {
                return { success: false, amount: 0, reason: 'Trading profit starts from next day after activation' };
            }
        }
        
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
            // Verify amount is correct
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
        // Only include transactions that were completed on or before target date
        const transactions = await TransactionModel.find({ 
            type: "Deposit", 
            user: user._id,
            status: "Completed",
            createdAt: { $lte: endOfDay }
        }).sort({ createdAt: 1 }).lean();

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

// Delete existing level income records for a specific user and date
const deleteExistingLevelIncomeForUserAndDate = async (userId, targetDate) => {
    try {
        const startOfDay = getStartOfDayIST(targetDate);
        const endOfDay = getEndOfDayIST(targetDate);
        
        // Find all level income records for this user on this date
        const existingRecords = await CommissionIncome.find({
            fromUser: userId,
            type: "Level Income",
            status: "Completed",
            createdAt: { $gte: startOfDay, $lte: endOfDay }
        });
        
        if (existingRecords.length > 0) {
            // Group by upline user to update their income details
            const recordsByUpline = new Map();
            existingRecords.forEach(record => {
                const uplineId = record.user.toString();
                if (!recordsByUpline.has(uplineId)) {
                    recordsByUpline.set(uplineId, []);
                }
                recordsByUpline.get(uplineId).push(record);
            });
            
            // Update income details for each upline user
            for (const [uplineId, records] of recordsByUpline.entries()) {
                const totalIncome = records.reduce((sum, r) => sum + (Number(r.income) || 0), 0);
                
                if (totalIncome > 0) {
                    const upline = await UserModel.findById(uplineId);
                    if (upline && upline.incomeDetails) {
                        const incomeDetails = await IncomeModel.findById(upline.incomeDetails);
                        if (incomeDetails) {
                            incomeDetails.income.currentIncome = NumberFixed(incomeDetails.income.currentIncome, -totalIncome);
                            incomeDetails.income.totalIncome = NumberFixed(incomeDetails.income.totalIncome, -totalIncome);
                            incomeDetails.levelIncome.income = NumberFixed(incomeDetails.levelIncome.income, -totalIncome);
                            
                            records.forEach(record => {
                                const index = incomeDetails.levelIncome.history.indexOf(record._id);
                                if (index > -1) {
                                    incomeDetails.levelIncome.history.splice(index, 1);
                                }
                            });
                            
                            await incomeDetails.save();
                        }
                    }
                }
            }
            
            // Delete all records
            await CommissionIncome.deleteMany({
                _id: { $in: existingRecords.map(r => r._id) }
            });
        }
    } catch (error) {
        console.error(`   ⚠️  Error deleting existing level income for user ${userId} on date ${targetDate}: ${error.message}`);
    }
};

// Distribute Level Income for a user on a specific date
const distributeLevelIncomeForUserAndDate = async (userId, dailyTradingProfit, targetDate) => {
    try {
        if (dailyTradingProfit <= 0) {
            return;
        }
        
        let currentUser = await UserModel.findById(userId).populate("sponsor");
        if (!currentUser) {
            throw new Error(`User ${userId} not found`);
        }
        
        let level = 1;
        const startOfDay = getStartOfDayIST(targetDate);
        const createdAtDate = new Date(startOfDay);
        createdAtDate.setUTCHours(0, 0, 0, 0); // 5:30 AM IST = 00:00 UTC
        
        while (currentUser && level <= 18) {
            const upline = await UserModel.findById(currentUser.sponsor).populate("partners");
            if (!upline) break;
            
            if (upline.active.isBlocked || !upline.active.isActive) {
                currentUser = upline;
                level++;
                continue;
            }
            
            // Upline must have investment >= ₹50
            if (upline.investment < 50) {
                currentUser = upline;
                level++;
                continue;
            }
            
            // Calculate max levels based on active direct partners
            const activeDirects = upline.partners.filter(p => p.active?.isActive).length;
            const unlockedDirects = Math.min(activeDirects, 9);
            const maxLevels = unlockedDirects * 2;
            
            if (level <= maxLevels) {
                // Check if downline user (currentUser) has trading profit on the target date
                const endOfDay = getEndOfDayIST(targetDate);
                const downlineTradingProfit = await CommissionIncome.findOne({
                    user: currentUser._id,
                    type: "Trading Profit Income",
                    status: "Completed",
                    createdAt: { $gte: startOfDay, $lte: endOfDay }
                });
                
                if (!downlineTradingProfit) {
                    currentUser = upline;
                    level++;
                    continue;
                }
                
                const percent = getLevelPercent(level);
                if (percent > 0) {
                    const expectedLevelIncome = (dailyTradingProfit * percent) / 100;
                    
                    // Get income details
                    let income = upline.incomeDetails;
                    if (!income) {
                        income = await IncomeModel.create({ user: upline._id });
                        upline.incomeDetails = income._id;
                        await upline.save();
                    } else {
                        income = await IncomeModel.findById(income);
                    }
                    
                    // Check 5x limit
                    const totalInvestment = upline.investment || 0;
                    const maxOverallIncome = totalInvestment * 5;
                    const currentTotalIncome = income.income.totalIncome || 0;
                    const remainingOverallLimit = maxOverallIncome - currentTotalIncome;
                    
                    if (remainingOverallLimit <= 0) {
                        currentUser = upline;
                        level++;
                        continue;
                    }
                    
                    const allowedLevelIncome = Math.min(expectedLevelIncome, remainingOverallLimit);
                    if (allowedLevelIncome <= 0) {
                        currentUser = upline;
                        level++;
                        continue;
                    }
                    
                    // Check if record already exists for this date
                    const existingRecord = await CommissionIncome.findOne({
                        user: upline._id,
                        fromUser: userId,
                        level: level,
                        type: "Level Income",
                        status: "Completed",
                        createdAt: { $gte: startOfDay, $lte: endOfDay }
                    });
                    
                    if (existingRecord) {
                        // Update existing record if amount differs
                        const difference = allowedLevelIncome - (Number(existingRecord.income) || 0);
                        if (Math.abs(difference) > 0.01) {
                            existingRecord.income = allowedLevelIncome;
                            await existingRecord.save();
                            
                            income.income.currentIncome = NumberFixed(income.income.currentIncome, difference);
                            income.income.totalIncome = NumberFixed(income.income.totalIncome, difference);
                            income.levelIncome.income = NumberFixed(income.levelIncome.income, difference);
                            await income.save();
                        }
                    } else {
                        // Create new record
                        const id = generateCustomId({ prefix: 'XPEO-LVL', max: 14, min: 14 });
                        const days = await CommissionIncome.countDocuments({
                            user: upline._id,
                            fromUser: userId,
                            type: "Level Income",
                            status: "Completed"
                        });
                        
                        const newLevel = new CommissionIncome({
                            id,
                            user: upline._id,
                            fromUser: userId,
                            level: level,
                            income: allowedLevelIncome,
                            percentage: percent,
                            amount: Number(dailyTradingProfit),
                            days: Number(days + 1),
                            type: "Level Income",
                            status: "Completed",
                            createdAt: createdAtDate
                        });
                        
                        await newLevel.save();
                        
                        income.levelIncome.history.push(newLevel._id);
                        income.levelIncome.income = NumberFixed(income.levelIncome.income, allowedLevelIncome);
                        income.income.currentIncome = NumberFixed(income.income.currentIncome, allowedLevelIncome);
                        income.income.totalIncome = NumberFixed(income.income.totalIncome, allowedLevelIncome);
                        await income.save();
                    }
                }
            }
            
            currentUser = upline;
            level++;
        }
    } catch (error) {
        throw error;
    }
};

// Main function to fix specific dates
async function fixSpecificDatesIncome() {
    try {
        // Connect to database
        await mongoose.connect(process.env.DATABASE_URL);
        console.log('✅ Connected to database\n');

        // Define dates: 16 November 2025 (IST) - Regenerating level income
        const datesToCheck = [
            { date: new Date('2025-11-16'), label: '16 November 2025' }
        ];
        
        // Get the latest date from datesToCheck for filtering users
        const latestTargetDate = datesToCheck[datesToCheck.length - 1].date;
        const latestDateStr = latestTargetDate.toISOString().split('T')[0]; // YYYY-MM-DD format

        console.log('='.repeat(80));
        console.log('🔧 FIXING INCOME FOR SPECIFIC DATES');
        console.log('='.repeat(80));
        console.log(`\n📅 Checking dates:`);
        datesToCheck.forEach(day => {
            console.log(`   - ${day.label}`);
        });

        // Pre-load all packages into cache for better performance
        console.log('\n📦 Loading packages into cache...');
        const allPackages = await PackageModel.find({});
        allPackages.forEach(pkg => {
            packageCache.set(pkg._id.toString(), pkg);
        });
        console.log(`✅ Loaded ${allPackages.length} packages into cache\n`);

        // Get all eligible users - check active date properly
        const eligibleUsers = await UserModel.find({ 
            'active.isActive': true, 
            'active.isVerified': true,
            'active.isBlocked': false,
            investment: { $gte: 50 },
            'active.activeDate': { $exists: true, $ne: null }
        }).populate('incomeDetails').lean();
        
        // Filter users who were active on or before the latest date we're checking
        const latestDate = new Date(latestTargetDate);
        latestDate.setHours(23, 59, 59, 999);
        const filteredEligibleUsers = eligibleUsers.filter(user => {
            if (!user.active?.activeDate) return false;
            const activeDate = new Date(user.active.activeDate);
            activeDate.setHours(0, 0, 0, 0);
            const latestDateOnly = new Date(latestDate);
            latestDateOnly.setHours(0, 0, 0, 0);
            return activeDate <= latestDateOnly;
        });
        
        console.log(`📊 Filtered ${filteredEligibleUsers.length} users who were active on or before ${latestDateStr}\n`);

        let totalTradingProfitGenerated = 0;
        let totalTradingProfitFixed = 0;
        let usersProcessed = 0;
        let usersWithIssues = 0;
        let levelIncomeFixed = 0;

        // Step 1: Skip Trading Profit - only processing Level Income for 16 November
        console.log('\n' + '='.repeat(80));
        console.log('⏭️  STEP 1: SKIPPING TRADING PROFIT (Only processing Level Income)');
        console.log('='.repeat(80));
        console.log('⚠️  Trading Profit already exists, proceeding to Level Income generation...\n');
        
        /* SKIP TRADING PROFIT - COMMENTED OUT
        // Step 1: Fix Trading Profit for all dates
        console.log('\n' + '='.repeat(80));
        console.log('📊 STEP 1: FIXING TRADING PROFIT');
        console.log('='.repeat(80));

        // Batch processing configuration
        const BATCH_SIZE = 5;

        for (const dayInfo of datesToCheck) {
            console.log(`\n📅 Processing ${dayInfo.label}...`);
            let dayGenerated = 0;
            let dayFixed = 0;

        // Process users in batches
        const totalUsers = filteredEligibleUsers.length;
        for (let i = 0; i < filteredEligibleUsers.length; i += BATCH_SIZE) {
            const batch = filteredEligibleUsers.slice(i, i + BATCH_SIZE);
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
                            // Check if user should have received income but didn't
                            if (result.reason === 'Already exists') {
                                // Verify the existing record is correct
                                const startOfDay = getStartOfDayIST(dayInfo.date);
                                const endOfDay = getEndOfDayIST(dayInfo.date);
                                const existing = await CommissionIncome.findOne({
                                    user: user._id,
                                    type: "Trading Profit Income",
                                    createdAt: { $gte: startOfDay, $lte: endOfDay }
                                });
                                
                                if (existing) {
                                    const expectedAmount = (user.investment * 1) / 100;
                                    const actualAmount = Number(existing.income) || 0;
                                    
                                    if (Math.abs(actualAmount - expectedAmount) > 0.01) {
                                        console.log(`   ⚠️  ${progress} ${user.username || user.id}: Amount mismatch detected (₹${actualAmount.toFixed(2)} vs expected ₹${expectedAmount.toFixed(2)}) - will be fixed`);
                                    }
                                }
                            } else if (result.reason === '5X cap reached' || result.reason === '2X limit reached') {
                                // Expected - user reached limit
                            } else if (result.reason === 'No transactions') {
                                // Expected for users without transactions before that date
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
            
            // Verification: Check for missing users
            const startOfDay = getStartOfDayIST(dayInfo.date);
            const endOfDay = getEndOfDayIST(dayInfo.date);
            
            const usersWithProfit = await CommissionIncome.distinct('user', {
                type: "Trading Profit Income",
                status: "Completed",
                createdAt: { $gte: startOfDay, $lte: endOfDay }
            });
            
            const missingUsers = filteredEligibleUsers.filter(u => {
                // Check if user was active on this date
                if (!u.active?.activeDate) return false;
                const activeDate = new Date(u.active.activeDate);
                activeDate.setHours(0, 0, 0, 0);
                const targetDateOnly = new Date(dayInfo.date);
                targetDateOnly.setHours(0, 0, 0, 0);
                
                // Only include if user was active on or before this date
                if (activeDate > targetDateOnly) return false;
                
                return !usersWithProfit.some(up => up.toString() === u._id.toString());
            });
            
            if (missingUsers.length > 0) {
                console.log(`\n   ⚠️  WARNING: ${missingUsers.length} eligible users missing trading profit for ${dayInfo.label}:`);
                missingUsers.forEach(mu => {
                    console.log(`      - ${mu.username || mu.id} (Investment: ₹${mu.investment})`);
                });
            } else {
                console.log(`\n   ✅ All eligible users have trading profit for ${dayInfo.label}`);
            }
        }
        */ // END OF SKIPPED TRADING PROFIT SECTION

        // Step 2: Fix Level Income for each date separately based on DAILY Trading Profit
        // NOTE: This step can be slow. Set SKIP_LEVEL_INCOME=true to skip it.
        const SKIP_LEVEL_INCOME = process.env.SKIP_LEVEL_INCOME === 'true';
        
        if (SKIP_LEVEL_INCOME) {
            console.log('\n' + '='.repeat(80));
            console.log('⏭️  STEP 2: SKIPPING LEVEL INCOME (SKIP_LEVEL_INCOME=true)');
            console.log('='.repeat(80));
            console.log('\n⚠️  Level Income processing skipped. Set SKIP_LEVEL_INCOME=false to process it.\n');
        } else {
            console.log('\n' + '='.repeat(80));
            console.log('📊 STEP 2: REGENERATING LEVEL INCOME (DAILY TRADING PROFIT PER DATE)');
            console.log('='.repeat(80));

            // Process each date separately
            let totalLevelIncomeProcessed = 0;
            let totalLevelIncomeErrors = 0;
            
            for (const dayInfo of datesToCheck) {
                // First, delete all existing level income records for this date
                console.log(`\n🗑️  Deleting existing Level Income records for ${dayInfo.label}...`);
                const startOfDay = getStartOfDayIST(dayInfo.date);
                const endOfDay = getEndOfDayIST(dayInfo.date);
                
                const existingLevelIncome = await CommissionIncome.find({
                    type: "Level Income",
                    status: "Completed",
                    createdAt: { $gte: startOfDay, $lte: endOfDay }
                });
                
                if (existingLevelIncome.length > 0) {
                    // Group by user to update income details
                    const recordsByUser = new Map();
                    existingLevelIncome.forEach(record => {
                        const userId = record.user.toString();
                        if (!recordsByUser.has(userId)) {
                            recordsByUser.set(userId, []);
                        }
                        recordsByUser.get(userId).push(record);
                    });
                    
                    // Update income details for each user
                    for (const [userId, records] of recordsByUser.entries()) {
                        const totalIncome = records.reduce((sum, r) => sum + (Number(r.income) || 0), 0);
                        
                        if (totalIncome > 0) {
                            const user = await UserModel.findById(userId);
                            if (user && user.incomeDetails) {
                                const incomeDetails = await IncomeModel.findById(user.incomeDetails);
                                if (incomeDetails) {
                                    incomeDetails.income.currentIncome = NumberFixed(incomeDetails.income.currentIncome, -totalIncome);
                                    incomeDetails.income.totalIncome = NumberFixed(incomeDetails.income.totalIncome, -totalIncome);
                                    incomeDetails.levelIncome.income = NumberFixed(incomeDetails.levelIncome.income, -totalIncome);
                                    
                                    records.forEach(record => {
                                        const index = incomeDetails.levelIncome.history.indexOf(record._id);
                                        if (index > -1) {
                                            incomeDetails.levelIncome.history.splice(index, 1);
                                        }
                                    });
                                    
                                    await incomeDetails.save();
                                }
                            }
                        }
                    }
                    
                    // Delete all records
                    await CommissionIncome.deleteMany({
                        _id: { $in: existingLevelIncome.map(r => r._id) }
                    });
                    
                    console.log(`   ✅ Deleted ${existingLevelIncome.length} existing Level Income records for ${dayInfo.label}`);
                } else {
                    console.log(`   ℹ️  No existing Level Income records found for ${dayInfo.label}`);
                }
                
                console.log(`\n📅 Processing Level Income for ${dayInfo.label}...`);
                
                // Get users who have Trading Profit on THIS specific date (reuse startOfDay and endOfDay)
                const dailyTradingProfits = await CommissionIncome.aggregate([
                    {
                        $match: {
                            type: "Trading Profit Income",
                            status: "Completed",
                            createdAt: { $gte: startOfDay, $lte: endOfDay }
                        }
                    },
                    {
                        $group: {
                            _id: "$user",
                            dailyTradingProfit: { $sum: "$income" }
                        }
                    }
                ]);
                
                console.log(`   📊 Found ${dailyTradingProfits.length} users with Trading Profit on ${dayInfo.label}`);
                
                if (dailyTradingProfits.length === 0) {
                    console.log(`   ⏭️  No users with trading profit on this date, skipping...\n`);
                    continue;
                }
                
                // Pre-fetch user names for better logging
                const userIds = dailyTradingProfits.map(tp => tp._id);
                const userNamesMap = new Map();
                const usersForNames = await UserModel.find({ _id: { $in: userIds } }).select('_id username id').lean();
                usersForNames.forEach(u => {
                    userNamesMap.set(u._id.toString(), u.username || u.id || u._id.toString());
                });
                
                // Process each user for this date
                const BATCH_SIZE = 5;
                for (let i = 0; i < dailyTradingProfits.length; i += BATCH_SIZE) {
                    const batch = dailyTradingProfits.slice(i, i + BATCH_SIZE);
                    const batchNumber = Math.floor(i / BATCH_SIZE) + 1;
                    const totalBatches = Math.ceil(dailyTradingProfits.length / BATCH_SIZE);
                    
                    console.log(`   📦 Processing batch ${batchNumber}/${totalBatches} (${batch.length} users)...`);
                    
                    for (const userData of batch) {
                        const userId = userData._id;
                        const dailyProfit = userData.dailyTradingProfit;
                        const userName = userNamesMap.get(userId.toString()) || userId.toString();
                        const progress = `[${i + batch.indexOf(userData) + 1}/${dailyTradingProfits.length}]`;
                        
                        try {
                            // Delete any existing level income for this user on this date first
                            await deleteExistingLevelIncomeForUserAndDate(userId, dayInfo.date);
                            
                            // Distribute level income for this specific date
                            await distributeLevelIncomeForUserAndDate(userId, dailyProfit, dayInfo.date);
                            
                            totalLevelIncomeProcessed++;
                            console.log(`   ✅ ${progress} ${userName}: Level income generated for ${dayInfo.label} (₹${dailyProfit.toFixed(2)} trading profit)`);
                            
                        } catch (error) {
                            totalLevelIncomeErrors++;
                            usersWithIssues++;
                            console.error(`   ❌ ${progress} Error processing ${userName} for ${dayInfo.label}: ${error.message}`);
                        }
                        
                        // Small delay to avoid conflicts
                        await new Promise(resolve => setTimeout(resolve, 100));
                    }
                }
                
                console.log(`   ✅ ${dayInfo.label} completed\n`);
            }
            
            // Get final counts for summary
            const finalLevelIncomeCount = await CommissionIncome.countDocuments({
                type: "Level Income",
                status: "Completed"
            });
            levelIncomeFixed = finalLevelIncomeCount;

            console.log(`\n✅ Level Income processing completed`);
            console.log(`   - Total users processed: ${totalLevelIncomeProcessed}`);
            console.log(`   - Total errors: ${totalLevelIncomeErrors}`);
        }

        // Final Summary
        console.log('\n' + '='.repeat(80));
        console.log('📊 FINAL SUMMARY');
        console.log('='.repeat(80));
        console.log(`✅ Trading Profit:`);
        console.log(`   - Generated: ${totalTradingProfitGenerated} new records`);
        console.log(`   - Fixed: ${totalTradingProfitFixed} existing records`);
        console.log(`   - Users Processed: ${usersProcessed}`);
        console.log(`✅ Level Income:`);
        if (!SKIP_LEVEL_INCOME) {
            console.log(`   - Total Level Income Records: ${levelIncomeFixed}`);
        }
        console.log(`⚠️  Users with Issues: ${usersWithIssues}`);
        console.log('\n✅ Script completed successfully!\n');

        await mongoose.disconnect();
        console.log('✅ Disconnected from database');
    } catch (error) {
        console.error('\n❌ Error in fixSpecificDatesIncome:', error);
        console.error('Stack trace:', error.stack);
        await mongoose.disconnect();
        process.exit(1);
    }
}

// Run the script
if (require.main === module) {
    fixSpecificDatesIncome();
}

module.exports = { fixSpecificDatesIncome };

