const mongoose = require("mongoose");
const { CommissionIncome } = require("../models/commission.model");
const { IncomeModel } = require("../models/income.model");
const { PackageModel } = require("../models/package.model");
const { RewardModel } = require("../models/reward.model");
const { TransactionModel } = require("../models/transaction.model");
const { UserModel } = require("../models/user.model");
const { generateCustomId } = require("./generator.uniqueid");
const { getDownlineArray, getDirectPartnersDownlines, calculateWeeklyTeamsABC } = require("./getteams.downline");
const { NumberFixed } = require("./NumberFixed");
const cron = require("node-cron");




const getCurrentMonthDays = (month=null)=>{
    const today = new Date();
    const currentMonth = month == null ? (month || (today.getMonth() + 1)) : month || 0;
    const year = today.getFullYear();
    const daysInCurrentMonth = new Date(year, currentMonth, 0).getDate();
    return daysInCurrentMonth;
}

//  ------------------------ 1.TRADING PROFIT NODE-CRON START --------------------------------- 
const tradingProfitCalculate = async (userId) => {
    try {

        console.log(`🔄 Calculating Trading Profit for User: ${userId}`);
        const user = await UserModel.findById(userId);
        if (!user) return;
        
        // Check if trading profit already collected today
        if (user.todayRoiCollected) {
            console.log(`❌ Trading Profit already collected today for ${user.username}.`);
            return;
        }
        
        const incomeDetails = await IncomeModel.findById(user.incomeDetails);
        if (!incomeDetails) return;
        
        // Check overall income limit (5x total investment)
        const totalInvestment = user.investment || 0;
        const maxOverallIncome = totalInvestment * 5;
        const currentTotalIncome = incomeDetails.income.totalIncome || 0;
        const remainingOverallLimit = maxOverallIncome - currentTotalIncome;
        
        if (remainingOverallLimit <= 0) {
            console.log(`🔁 Skipping: User ${user._id} has reached 5X overall income cap (Total Investment: ${totalInvestment}, Current Income: ${currentTotalIncome})`);
            // Mark as collected even if limit reached to prevent retry
            user.todayRoiCollected = true;
            await user.save();
            return;
        }
        
        const transactions = await TransactionModel.find({ type: "Deposit", user: user._id, status: "Completed" });
        let totalCommission = 0;
        const commissionRecords = []; // Store records to save in transaction
        
        for (const transaction of transactions) {
            const package = await PackageModel.findById(transaction.package);
            if (!package || package.title === 'LIVE AC') continue;
            const tradingReports = await CommissionIncome.aggregate([
                { $match: { package: package._id, type: "Trading Profit Income", user: user._id } },
                { $group: { _id: null, totalIncome: { $sum: "$income" } } }
            ]);
            const totalTradingAmount = tradingReports?.[0]?.totalIncome || 0;
            // Per investment limit: 2x (changed from 3x)
            const maxAllowed = transaction.investment * 2;
            const remaining = maxAllowed - totalTradingAmount;
            if (remaining <= 0) {
                // console.log(`🔁 Skipping: User ${user._id} has reached 2X cap for transaction ${transaction._id}`);
                continue;
            }
            // Fixed 1% daily trading profit for all packages
            const dailyPercentage = 1; // Fixed 1% per day
            const rawIncome = transaction.investment * (dailyPercentage / 100);
            // Apply both limits: per investment (2x) and overall (5x)
            const income = Math.min(rawIncome, remaining, remainingOverallLimit - totalCommission); // prevent over-crediting    
            if (income <= 0) {
                console.log(`🔁 Skipping: Income would exceed limits for transaction ${transaction._id}`);
                continue;
            }
            // ✅ FIX: Set createdAt to 5:30 AM IST (00:00 UTC) of today's date in IST
            // Get today's date in IST, then set to 00:00 UTC (which is 5:30 AM IST)
            const now = new Date();
            const istOffset = 5.5 * 60 * 60 * 1000; // IST is UTC+5:30
            const istNow = new Date(now.getTime() + istOffset);
            // Get date components in IST
            const year = istNow.getUTCFullYear();
            const month = istNow.getUTCMonth();
            const day = istNow.getUTCDate();
            // Create date at 00:00 UTC (which is 5:30 AM IST of the same date)
            const createdAtDate = new Date(Date.UTC(year, month, day, 0, 0, 0, 0));
            
            const id = generateCustomId({ prefix: 'XPEO-TD', max: 14, min: 14 });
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
                createdAt: createdAtDate // Explicitly set to 5:30 AM IST
            });
            incomeDetails.monthlyIncome.history.push(newMonthly._id);
            totalCommission += income;
            commissionRecords.push(newMonthly); // Store for transaction save
        }
        if (totalCommission > 0 && commissionRecords.length > 0) {
            // Use transaction to ensure atomicity - all or nothing
            const session = await mongoose.startSession();
            session.startTransaction();

            try {
                // Save all commission records first
                for (const record of commissionRecords) {
                    await record.save({ session });
                }
                
                // Update income details
                incomeDetails.monthlyIncome.income = NumberFixed(incomeDetails.monthlyIncome.income, totalCommission);
                incomeDetails.income.totalIncome = NumberFixed(incomeDetails.income.totalIncome, totalCommission);
                incomeDetails.income.currentIncome = NumberFixed(incomeDetails.income.currentIncome, totalCommission);
                await incomeDetails.save({ session });
                
                // Mark as collected for today - only after all records are saved
                // Use transaction to ensure flag is set atomically
                user.todayRoiCollected = true;
                await user.save({ session });
                
                // Commit transaction - ensures all records and flag are saved together
                await session.commitTransaction();
                
                // ✅ ISSUE 5 FIX: Group trading profit (Level Income) should only generate on cron, not immediately
                // Level income is now generated via cron in daily.cron.js, not here
                // This ensures it only happens after trade profit is generated via cron
                // await levelIncomeCalculate({ userId: user._id, amount: Number(totalCommission) });
                
                console.log(`✅ Trading Profit Income Added Successfully: ₹${totalCommission.toFixed(2)} (${commissionRecords.length} records)`);
                console.log(`ℹ️  Level Income (Group Trading) will be generated via daily cron after trade profit`);
            } catch (error) {
                // Rollback transaction on error - ensures data consistency
                await session.abortTransaction();
                console.error(`❌ Error processing Trading Profit for user ${user._id}:`, error.message);
                console.error("Stack trace:", error.stack);
                // Don't set flag if transaction failed - allows retry
                throw error; // Re-throw to allow error tracking in caller
            } finally {
                session.endSession();
            }
        } else {
            // No commission generated but user might still be eligible
            // Check if user should be marked as processed
            if (transactions.length === 0) {
                // No transactions - mark as collected to prevent retry
                user.todayRoiCollected = true;
                await user.save();
            }
        }
    } catch (error) {
        console.error("❌ Error in Trading Profit Income Calculation:", error.message);
    }
};
let isTradingProcessing = false;
const tradingNodeCron = async () => {
    if (isTradingProcessing) {
        console.log("⚠️ Trading Node Cron already running, skipping...");
        return { processed: 0, skipped: 0, errors: 0 };
    }
    
    isTradingProcessing = true;
    let processed = 0;
    let skipped = 0;
    let errors = 0;
    
    try {
        // Get only eligible users who haven't collected today
        // Trading Profit minimum: ₹10 (changed from ₹50)
        const users = await UserModel.find({ 
            'active.isActive': true, 
            'active.isVerified': true,
            'active.isBlocked': false,
            todayRoiCollected: false,
            investment: { $gte: 10 }
        });
        
        console.log(`📊 Processing ${users.length} eligible users for transaction-based trading profit...`);
        
        for (let user of users) {
            try {
                // Double check conditions
                if (!user || !user.active?.isActive || !user.active?.isVerified || user.active?.isBlocked) {
                    skipped++;
                    continue;
                }

                // ✅ CRITICAL: Check if user's ROI is blocked by admin
                if (user.active?.isRoiBlocked) {
                    console.log(`🔒 Skipping: User ${user.username || user.id} ROI is blocked by admin`);
                    skipped++;
                    user.todayRoiCollected = true; // Mark as collected to avoid retry
                    await user.save();
                    continue;
                }
                
                if (user.todayRoiCollected) {
                    skipped++;
                    continue;
                }
                
                // ✅ CRITICAL FIX: Trading profit should NOT generate on activation date
                // User must be active BEFORE today (not on today)
                // Trading profit starts from NEXT DAY after activation
                if (user.active?.activeDate) {
                    const activeDate = new Date(user.active.activeDate);
                    const today = new Date();
                    today.setHours(0, 0, 0, 0);
                    activeDate.setHours(0, 0, 0, 0);
                    
                    // If user was activated today, skip (profit should start from tomorrow)
                    if (activeDate.getTime() === today.getTime()) {
                        skipped++;
                        continue;
                    }
                    
                    // If user was activated after today (shouldn't happen, but safety check)
                    if (activeDate > today) {
                        skipped++;
                        continue;
                    }
                }
                
                await tradingProfitCalculate(user._id);
                processed++;
            } catch (error) {
                errors++;
                console.error(`❌ Error processing user ${user._id}:`, error.message);
                // Continue processing other users even if one fails
            }
        }
        
        console.log(`✅ Trading Node Cron completed: ${processed} processed, ${skipped} skipped, ${errors} errors`);
        return { processed, skipped, errors };
    } catch (error) {
        console.error("❌ Error in scheduled task:", error);
        console.error("Stack trace:", error.stack);
        return { processed, skipped, errors };
    } finally {
        isTradingProcessing = false;
    }
}
// Trading profit cron is now handled in cron/daily.cron.js to ensure proper order
// cron.schedule('0 0 * * *', tradingNodeCron);
// setInterval(tradingNodeCron, 6000000)
//  ------------------------ 1.TRADING PROFIT NODE-CRON END --------------------------------- 







// ----------------- 3. LEVEL INCOMES NOT NODE-CRON START -----------------
const levelIncomePercentages = [
    0.20,       // Level 1: 20%
    0.15,       // Level 2: 15%
    0.10,       // Level 3: 10%
    0.08,       // Level 4: 8%
    0.07,       // Level 5: 7%
    0.06,       // Level 6: 6%
    0.05,       // Level 7: 5%
    0.04,       // Level 8: 4%
    0.03,       // Level 9: 3%
    0.02,       // Level 10: 2%
    0.01,       // Level 11: 1%
    0.01,       // Level 12: 1%
    0.02,       // Level 13: 2%
    0.03,       // Level 14: 3%
    0.03,       // Level 15: 3%
    0.03,       // Level 16: 3%
    0.03,       // Level 17: 3%
    0.04        // Level 18: 4%
];

const levelIncomeCalculate = async ({ userId, amount, levelPercentages = levelIncomePercentages, levelActive = true }) => {
    try {
        const user = await UserModel.findById(userId);
        if (!user) return;

        // ✅ CRITICAL: Check if user's ROI is blocked by admin
        // If ROI is blocked, don't generate level income for upline
        if (user.active?.isRoiBlocked) {
            console.log(`🔒 Skipping Level Income for upline users - User ${user.username || userId} ROI is blocked by admin`);
            return;
        }

        let currentUser = user;
        for (let level = 0; level < levelPercentages.length; level++) {
            if (!currentUser.sponsor) break;
            const sponsor = await UserModel.findById(currentUser.sponsor);
            if (!sponsor) break;
            if (sponsor.active.isBlocked) break;
            
            if (levelActive) {
                // ✅ Check: Sponsor must have investment >= ₹50 to receive level income
                // NOTE: This check is ONLY for Level Income, NOT for Promo Bonus
                if (sponsor.investment < 50) {
                    // console.log(`🔒 Skipping Level Income for ${sponsor.username} - Investment ₹${sponsor.investment} < ₹50`);
                    currentUser = sponsor;
                    continue;
                }
                const activeDirects = await UserModel.countDocuments({ _id: { $in: sponsor.partners }, 'active.isActive': true });
                const unlockedDirects = Math.min(activeDirects, 9);
                const maxUnlockedLevel = unlockedDirects * 2;
                if (level < maxUnlockedLevel) { // level is 0-indexed, so use < to allow levels 0 to maxUnlockedLevel-1
                    if (sponsor.active.isActive && !sponsor.active.isBlocked) {
                        const incomeDetails = await IncomeModel.findById(sponsor.incomeDetails);
                        if (!incomeDetails) break;
                        
                        // ✅ CRITICAL FIX: Check 5x overall income limit before distributing Level Income
                        const totalInvestment = sponsor.investment || 0;
                        const maxOverallIncome = totalInvestment * 5;
                        const currentTotalIncome = incomeDetails.income.totalIncome || 0;
                        const remainingOverallLimit = maxOverallIncome - currentTotalIncome;
                        
                        if (remainingOverallLimit <= 0) {
                            console.log(`🔁 Skipping Level Income (Level ${level + 1}) for ${sponsor.username} - Reached 5X overall income cap`);
                            currentUser = sponsor;
                            continue;
                        }
                        
                        const percentage = levelPercentages[level];
                        if (!percentage) break;
                        const rawIncome = Number(amount * percentage);
                        
                        // Only distribute if there's remaining limit
                        const income = Math.min(rawIncome, remainingOverallLimit);
                        if (income <= 0) {
                            console.log(`🔁 Skipping Level Income (Level ${level + 1}) for ${sponsor.username} - Would exceed 5X limit`);
                            currentUser = sponsor;
                            continue;
                        }
                        
                        incomeDetails.levelIncome.income = NumberFixed(incomeDetails.levelIncome.income, income);
                        incomeDetails.income.totalIncome = NumberFixed(incomeDetails.income.totalIncome, income);
                        incomeDetails.income.currentIncome = NumberFixed(incomeDetails.income.currentIncome, income);

                        const id = generateCustomId({ prefix: 'XPEO-LVL', max: 14, min: 14 });
                        const days = await CommissionIncome.find({user:sponsor._id,fromUser: user._id,type: "Level Income",status: "Completed"})
                        const newLevel = new CommissionIncome({ id, user: sponsor._id, fromUser: user._id, level: level + 1, income: income, percentage: percentage * 100, amount: Number(amount),days:Number(days.length+1), type: "Level Income", status: "Completed" });

                        incomeDetails.levelIncome.history.push(newLevel._id);
                        await newLevel.save();
                        await incomeDetails.save();
                        console.log(`✅ Level ${level + 1} Income: ₹${income.toFixed(2)} (${(percentage * 100)}%) → Sponsor: ${sponsor.username}`);
                    }
                }
            } else {
                // PROMOTION BONUS (Referral Income)
                // ✅ NEW LOGIC: Only Level 1, 2, 3 get promo bonus
                // Level 1: 3%, Level 2: 2%, Level 3: 1%
                // Level 4+ get NO promo bonus
                // Generate immediately on topup - NO trade profit requirement
                
                // Stop after Level 3 (level index 0, 1, 2 = Level 1, 2, 3)
                if (level >= 3) {
                    // Level 4+ - No promo bonus, stop processing
                    break;
                }
                
                // ✅ FIX: Wrap each level in try-catch so one failure doesn't stop others
                try {
                    // All levels 1-3 generate immediately without any trade profit requirement
                    // Check sponsor requirements only
                    if (sponsor.active.isActive && !sponsor.active.isBlocked) {
                        const incomeDetails = await IncomeModel.findById(sponsor.incomeDetails);
                        
                        // ✅ FIX: Use continue instead of break - don't stop entire loop
                        if (!incomeDetails) {
                            console.log(`⚠️  Skipping Referral Income (Level ${level + 1}) for ${sponsor.username} - Income details not found`);
                            currentUser = sponsor;
                            continue;
                        }
                        
                        // ✅ FIX: Check for duplicate bonus before creating
                        const existingBonus = await CommissionIncome.findOne({
                            user: sponsor._id,
                            fromUser: user._id,
                            type: "Referral Income",
                            level: level + 1,
                            status: "Completed",
                            amount: Number(amount)
                        });
                        
                        if (existingBonus) {
                            console.log(`ℹ️  Promo Bonus (Level ${level + 1}) already exists for ${sponsor.username} - Amount: ₹${amount}, Bonus: ₹${existingBonus.income.toFixed(2)}`);
                            currentUser = sponsor;
                            continue;
                        }
                        
                        // ✅ CRITICAL FIX: Check 5x overall income limit before distributing Referral Income
                        const totalInvestment = sponsor.investment || 0;
                        const maxOverallIncome = totalInvestment * 5;
                        const currentTotalIncome = incomeDetails.income.totalIncome || 0;
                        const remainingOverallLimit = maxOverallIncome - currentTotalIncome;
                        
                        if (remainingOverallLimit <= 0) {
                            console.log(`🔁 Skipping Referral Income (Level ${level + 1}) for ${sponsor.username} - Reached 5X overall income cap (Investment: ₹${totalInvestment}, Income: ₹${currentTotalIncome.toFixed(2)})`);
                            currentUser = sponsor;
                            continue;
                        }
                        
                        const percentage = levelPercentages[level];
                        
                        // ✅ FIX: Use continue instead of break - don't stop entire loop
                        if (!percentage) {
                            console.log(`⚠️  Skipping Referral Income (Level ${level + 1}) - Invalid percentage`);
                            currentUser = sponsor;
                            continue;
                        }
                        
                        const rawIncome = Number(amount * percentage);
                        
                        // Only distribute if there's remaining limit
                        const income = Math.min(rawIncome, remainingOverallLimit);
                        if (income <= 0) {
                            console.log(`🔁 Skipping Referral Income (Level ${level + 1}) for ${sponsor.username} - Would exceed 5X limit (Remaining: ₹${remainingOverallLimit.toFixed(2)}, Needed: ₹${rawIncome.toFixed(2)})`);
                            currentUser = sponsor;
                            continue;
                        }
                        
                        // ✅ FIX: Use transaction to ensure atomicity (all or nothing for each level)
                        const session = await mongoose.startSession();
                        session.startTransaction();
                        
                        try {
                            incomeDetails.referralIncome.income = NumberFixed(incomeDetails.referralIncome.income || 0, income);
                            incomeDetails.income.totalIncome = NumberFixed(incomeDetails.income.totalIncome || 0, income);
                            incomeDetails.income.currentIncome = NumberFixed(incomeDetails.income.currentIncome || 0, income);

                            const id = generateCustomId({ prefix: 'XPEO-REF', max: 14, min: 14 });
                            const newLevel = new CommissionIncome({ 
                                id, 
                                user: sponsor._id, 
                                fromUser: user._id, 
                                level: level + 1, 
                                income: income, 
                                percentage: percentage * 100, 
                                amount: Number(amount), 
                                type: "Referral Income", 
                                status: "Completed" 
                            });
                            
                            incomeDetails.referralIncome.history.push(newLevel._id);
                            await newLevel.save({ session });
                            await incomeDetails.save({ session });
                            
                            await session.commitTransaction();
                            console.log(`✅ PROMO BONUS Level ${level + 1} Income: ₹${income.toFixed(2)} (${(percentage * 100)}%) → Sponsor: ${sponsor.username}`);
                        } catch (saveError) {
                            await session.abortTransaction();
                            throw saveError;
                        } finally {
                            session.endSession();
                        }
                    }
                } catch (levelError) {
                    // ✅ FIX: Log error but continue to next level
                    console.error(`❌ Error generating Promo Bonus Level ${level + 1} for ${sponsor?.username || 'Unknown'} (User: ${user.username || user.id}, Amount: ₹${amount}):`, levelError.message);
                    console.error(`   Stack trace:`, levelError.stack);
                    // Continue to next level instead of breaking
                }
            }
            currentUser = sponsor;
        }
    } catch (error) {
        // ✅ FIX: Log errors properly for debugging
        console.error("❌ Error in Level Income Calculation:", error.message);
        console.error("Stack trace:", error.stack);
        // Re-throw error so calling code knows it failed
        throw error;
    }
};
// ----------------- LEVEL INCOMES NOT NODE-CRON END -----------------





// ---------------- 4. MATCHING BONUS START -----------------
const bonusTable = [
    { business: 3000, bonusPerMonth: 50 },
    { business: 6000, bonusPerMonth: 100 },
    { business: 12000, bonusPerMonth: 150 },
    { business: 24000, bonusPerMonth: 300 },
    { business: 60000, bonusPerMonth: 1000 },
    { business: 120000, bonusPerMonth: 2000 },
    { business: 300000, bonusPerMonth: 3000 },
    { business: 500000, bonusPerMonth: 5000 },
    { business: 1200000, bonusPerMonth: 10000 },
    { business: 2500000, bonusPerMonth: 20000 },
    { business: 5000000, bonusPerMonth: 40000 },
    { business: 10000000, bonusPerMonth: 100000 },
    { business: 50000000, bonusPerMonth: 500000 },
];
const matchingBonusCalculate = async (userId) => {
    try {
        const user = await UserModel.findById(userId);
        if (!user) return;
        
        // ✅ Check: User must have investment >= ₹50 to receive matching bonus
        if (user.investment < 50) {
            // console.log(`🔒 Skipping Matching Bonus for ${user.username} - Investment ₹${user.investment} < ₹50`);
            return;
        }
        
        const incomeDetails = await IncomeModel.findById(user.incomeDetails);
        if (!incomeDetails) return;
        // const { left, right } = await getDownlineArray({ userId: user._id });
        // const leftTotal = left.reduce((total, partner) => total + Number(partner.investment || 0), 0);
        // const rightTotal = right.reduce((total, partner) => total + Number(partner.investment || 0), 0);
        const {powerLagBusiness,weakerLagBusiness} = await getDirectPartnersDownlines({userId: user._id})
        const leftTotal = powerLagBusiness;
        const rightTotal = weakerLagBusiness;

        const weakerBusiness = Math.min(leftTotal, rightTotal);

        const bonusEntry = bonusTable.findLast(b => weakerBusiness >= b.business) || false;
        if (!bonusEntry) {
            // console.log(`❌ No matching bonus for user: ${userId}`);
            return;
        }
        const matchingCommissionThisMonth = await CommissionIncome.findOne({ user: user._id, type: 'Matching Income', status: 'Completed', createdAt: { $gte: new Date(new Date().setDate(1)) } });
        if (matchingCommissionThisMonth) {
            // console.log(`❌ Matching bonus already paid for this month to user: ${userId}`);
            return
        }
        const matchingCommission = await CommissionIncome.countDocuments({ user: user._id, type: 'Matching Income', status: 'Completed', income: bonusEntry.bonusPerMonth });
        if (matchingCommission >= 5) {
            // console.log(`❌ Matching bonus already paid for this month to user: ${userId} (${matchingCommission.length})`);
            return
        }
        
        // ✅ CRITICAL FIX: Check 5x overall income limit before distributing Matching Income
        const totalInvestment = user.investment || 0;
        const maxOverallIncome = totalInvestment * 5;
        const currentTotalIncome = incomeDetails.income.totalIncome || 0;
        const remainingOverallLimit = maxOverallIncome - currentTotalIncome;
        
        if (remainingOverallLimit <= 0) {
            console.log(`🔁 Skipping Matching Income for ${user.username} - Reached 5X overall income cap (Investment: $${totalInvestment}, Current Income: $${currentTotalIncome})`);
            return;
        }
        
        // Only distribute if there's remaining limit
        const allowedMatchingIncome = Math.min(bonusEntry.bonusPerMonth, remainingOverallLimit);
        if (allowedMatchingIncome <= 0) {
            console.log(`🔁 Skipping Matching Income for ${user.username} - Would exceed 5X limit`);
            return;
        }
        
        // Update incomes
        const id = generateCustomId({ prefix: 'XPEO-MI', max: 14, min: 14 });
        const commission = new CommissionIncome({ id, user: user?._id, amount: bonusEntry?.business, income: allowedMatchingIncome, leftBusiness: leftTotal, rightBusiness: rightTotal, type: 'Matching Income', status: 'Completed' });
        incomeDetails.matchingIncome.income = NumberFixed(incomeDetails.matchingIncome.income, allowedMatchingIncome);
        incomeDetails.income.currentIncome = NumberFixed(incomeDetails.income.currentIncome, allowedMatchingIncome);
        incomeDetails.income.totalIncome = NumberFixed(incomeDetails.income.totalIncome, allowedMatchingIncome);
        incomeDetails.matchingIncome.history.push(commission._id);
        // Set nextPayoutDate to 1st of next month
        const now = new Date();
        const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
        incomeDetails.matchingIncome.nextPayoutDate = nextMonth;
        await commission.save();
        await incomeDetails.save();
        // console.log(`✅ Matching bonus distributed to ${user.username} ($${bonusEntry.bonusPerMonth})`);
    } catch (error) {
        // console.error("❌ Error in Matching Bonus Calculation:", error.message);
    }
};

let isMatchingProcessing = false
const matchingNodeCron = async () => {
    if (isMatchingProcessing) return;
    isMatchingProcessing = true;
    try {
        const users = await UserModel.find({ 'active.isActive': true, 'active.isVerified': true,'active.isBlocked': false });
        for (let user of users) {
            if (!user || !user.active.isActive || !user.active.isVerified) continue;
            await matchingBonusCalculate(user._id);
        }
    } catch (error) {
        console.error("Error in scheduled task:", error);
    } finally {
        isMatchingProcessing = false;
    }
}
// Matching bonus cron - runs once per month on the 1st at 5:48 AM IST
cron.schedule('48 5 1 * *', matchingNodeCron, {
  timezone: "Asia/Kolkata"
});
// setInterval(matchingNodeCron, 6000)

// ---------------- 4. MATCHING BONUS END -----------------







// ----------- 5. GLOBAL ACHIEVER CLUB START ------------------------
const globalAchieverCalculate = async (userId) => {
    try {
        const user = await UserModel.findById(userId, { _id: 1, username: 1, incomeDetails: 1, investment: 1 });
        if (!user) return;
        
        // ✅ Check: User must have investment >= ₹50 to receive global achiever reward
        if (user.investment < 50) {
            // console.log(`🔒 Skipping Global Achiever for ${user.username} - Investment ₹${user.investment} < ₹50`);
            return;
        }

        const incomeDetails = await IncomeModel.findById(user.incomeDetails);
        if (!incomeDetails) return;

        // const { left, right } = await getDownlineArray({ userId: user._id });
        // const leftTotal = left.reduce((total, partner) => total + Number(partner.investment || 0), 0);
        // const rightTotal = right.reduce((total, partner) => total + Number(partner.investment || 0), 0);

        const {powerLagBusiness,weakerLagBusiness} = await getDirectPartnersDownlines({userId: user._id})
        const leftTotal = powerLagBusiness;
        const rightTotal = weakerLagBusiness;
        // Apply 40:60 logic (minSide * 1.5 must be >= maxSide)
        const minSide = Math.min(leftTotal, rightTotal);
        const maxSide = Math.max(leftTotal, rightTotal);
        const isValid4060 = minSide * 1.5 >= maxSide;

        if (!isValid4060) {
            // console.log(`❌ Global Reward NOT eligible due to invalid 40:60 ratio: Left ₹${leftTotal}, Right ₹${rightTotal}`);
            return;
        }

        const totalBussiness = Number(minSide + maxSide);

        const rewards = await RewardModel.find({ status: true, type: "Global Archive Reward", users: { $ne: user._id } }).sort({ investment: 1 });
        for (const reward of rewards) {
            if (reward.users.includes(user._id)) {
                // console.log(`✅ Already Achived ${reward.title}`)
            } else {
                // console.log(totalBussiness, reward.investment)
                if (totalBussiness >= reward.investment) {
                    // ✅ ISSUE 6 FIX: Global profit sharing calculation
                    // income = reward.investment * reward.percentage / 100
                    // This ensures the actual reward amount (e.g., 720$) is calculated correctly
                    // NOT the team A business (e.g., 2800$)
                    const rawIncome = Number(reward.investment * reward.percentage / 100) || 0;
                    
                    // ✅ CRITICAL FIX: Check 5x overall income limit before distributing Global Achiever Reward
                    const totalInvestment = user.investment || 0;
                    const maxOverallIncome = totalInvestment * 5;
                    const currentTotalIncome = incomeDetails.income.totalIncome || 0;
                    const remainingOverallLimit = maxOverallIncome - currentTotalIncome;
                    
                    if (remainingOverallLimit <= 0) {
                        console.log(`🔁 Skipping Global Achiever Reward (${reward.title}) for ${user.username} - Reached 5X overall income cap`);
                        continue;
                    }
                    
                    // Only distribute if there's remaining limit
                    const income = Math.min(rawIncome, remainingOverallLimit);
                    if (income <= 0) {
                        console.log(`🔁 Skipping Global Achiever Reward (${reward.title}) for ${user.username} - Would exceed 5X limit`);
                        continue;
                    }
                    
                    const id = generateCustomId({ prefix: 'XPEO-GAR', max: 14, min: 14 });
                    // IMPORTANT: 'income' field stores the actual reward amount (720$)
                    // 'amount' field stores the reward.investment (2800$) for reference only
                    // Frontend should use 'income' field, NOT 'amount' field for display
                    const newReward = new CommissionIncome({ id, user: user._id, income: income, reward: reward._id, amount: reward.investment, percentage: reward.percentage, leftBusiness: minSide, rightBusiness: maxSide, type: "Global Archive Reward", status: "Completed" });
                    incomeDetails.globalAchieverIncome.income = NumberFixed(incomeDetails.globalAchieverIncome.income, income);
                    incomeDetails.income.totalIncome = NumberFixed(incomeDetails.income.totalIncome, income);
                    incomeDetails.income.currentIncome = NumberFixed(incomeDetails.income.currentIncome, income);

                    incomeDetails.globalAchieverIncome.history.push(newReward._id);
                    reward.users.push(user._id);
                    await Promise.all([newReward.save(), incomeDetails.save(), reward.save(), user.save()]);
                    // console.log(`✅ Global Archive Reward Distributed to ${user.username} (${reward.title}) - ₹${reward.reward}`);
                } else {
                    // console.log(`❌ Global Archive Reward Not Achieved for ${user.username} (${reward.title}) - Required: ₹${reward.investment}, Current: ₹${totalBussiness}`);
                }
            }
        }
    } catch (error) {
        console.log(error)
        console.error("❌ Error in Rank Reward Calculation:", error.message);
    }
};

let isGlobalProcessing = false
const globalNodeCron = async () => {
    if (isGlobalProcessing) return;
    isGlobalProcessing = true;
    try {
        const users = await UserModel.find({ 'active.isActive': true, 'active.isVerified': true,'active.isBlocked': false });
        for (let user of users) {
            if (!user || !user.active.isActive || !user.active.isVerified) continue;
            await globalAchieverCalculate(user._id);
        }
    } catch (error) {
        console.error("Error in scheduled task:", error);
    } finally {
        isGlobalProcessing = false;
    }
}
// Run this every day at 5:53 AM IST
cron.schedule('53 5 * * *', globalNodeCron, {
  timezone: "Asia/Kolkata"
});
// setInterval(globalNodeCron, 6000)
// ----------- 5. GLOBAL ACHIEVER CLUB END ------------------------





// ----------- 6. RANK AND REWARD START ------------------------
const rankRewardCalculate = async (userId) => {
    try {
        const user = await UserModel.findById(userId);
        if (!user) return;
        
        // Check if user is active
        if (!user.active.isActive || !user.active.activeDate) {
            return;
        }
        
        // ✅ Check: User must have investment >= ₹50 to receive rank rewards
        if (user.investment < 50) {
            // console.log(`🔒 Skipping Rank Reward for ${user.username} - Investment ₹${user.investment} < ₹50`);
            return;
        }

        const incomeDetails = await IncomeModel.findById(user.incomeDetails, { _id: 1, rankRewardIncome: 1 });
        if (!incomeDetails) return;

        // Check if user is eligible for ranks (if they missed rank 1/2 deadlines, they are permanently ineligible)
        if (!user.rankEligibility || user.rankEligibility.isEligible === false) {
            // console.log(`❌ User ${user.username} is not eligible for rank rewards (missed rank 1/2 deadlines)`);
            return;
        }

        // Get Team A, B, C business from weekly calculation
        const teamsData = await calculateWeeklyTeamsABC(user._id);
        const teamABusiness = teamsData.teamABusiness || 0;
        const teamBBusiness = teamsData.teamBBusiness || 0;
        const teamCBusiness = teamsData.teamCBusiness || 0;
        const totalTeamBusiness = teamABusiness + teamBBusiness + teamCBusiness;
        
        if (totalTeamBusiness === 0) {
            // console.log(`❌ No team business found for user: ${user.username}`);
            return;
        }
        
        // Initialize carry-forward if not exists
        if (!user.rankEligibility.teamBusinessCarryForward) {
            user.rankEligibility.teamBusinessCarryForward = {
                teamA: 0,
                teamB: 0,
                teamC: 0
            };
        }
        
        // Get carry-forward amounts
        const carryForwardA = user.rankEligibility.teamBusinessCarryForward.teamA || 0;
        const carryForwardB = user.rankEligibility.teamBusinessCarryForward.teamB || 0;
        const carryForwardC = user.rankEligibility.teamBusinessCarryForward.teamC || 0;

        // Check time limits for Rank 1 and Rank 2
        const now = new Date();
        const activeDate = user.active.activeDate;
        
        // CRITICAL: Rank 1 MUST be achieved within 30 days from activation
        if (user.rankEligibility.rank1Deadline) {
            if (now > user.rankEligibility.rank1Deadline) {
                // Deadline has passed - check if Rank 1 was achieved
                if (!user.rankEligibility.rank1Achieved) {
                    // User missed Rank 1 deadline - permanently ineligible for ALL ranks
                    user.rankEligibility.isEligible = false;
                    await user.save();
                    console.log(`❌ User ${user.username} missed Rank 1 deadline (30 days) - permanently ineligible for all ranks`);
                    return;
                }
            }
        } else if (activeDate) {
            // If deadline not set but user is active, set it now (shouldn't happen, but safety check)
            const rank1Deadline = new Date(activeDate);
            rank1Deadline.setDate(activeDate.getDate() + 30);
            user.rankEligibility.rank1Deadline = rank1Deadline;
            await user.save();
        }
        
        // CRITICAL: Rank 2 MUST be achieved within 45 days from activation
        if (user.rankEligibility.rank2Deadline) {
            if (now > user.rankEligibility.rank2Deadline) {
                // Deadline has passed - check if Rank 2 was achieved
                if (!user.rankEligibility.rank2Achieved) {
                    // User missed Rank 2 deadline - permanently ineligible for ALL ranks
                    user.rankEligibility.isEligible = false;
                    await user.save();
                    console.log(`❌ User ${user.username} missed Rank 2 deadline (45 days) - permanently ineligible for all ranks`);
                    return;
                }
            }
        } else if (activeDate) {
            // If deadline not set but user is active, set it now (shouldn't happen, but safety check)
            const rank2Deadline = new Date(activeDate);
            rank2Deadline.setDate(activeDate.getDate() + 45);
            user.rankEligibility.rank2Deadline = rank2Deadline;
            await user.save();
        }

        // Check if user has achieved XPeo-1 and XPeo-2 (compulsory for other ranks)
        const rank1Reward = await RewardModel.findOne({ type: "Rank Reward", rankNumber: 1, status: true });
        const rank2Reward = await RewardModel.findOne({ type: "Rank Reward", rankNumber: 2, status: true });
        
        const hasRank1 = rank1Reward && rank1Reward.users.includes(user._id);
        const hasRank2 = rank2Reward && rank2Reward.users.includes(user._id);
        
        // Update rank achievement status
        if (hasRank1 && !user.rankEligibility.rank1Achieved) {
            user.rankEligibility.rank1Achieved = true;
            await user.save();
        }
        if (hasRank2 && !user.rankEligibility.rank2Achieved) {
            user.rankEligibility.rank2Achieved = true;
            await user.save();
        }
        
        // Get all active rank rewards sorted by rank number
        const rewards = await RewardModel.find({ 
            status: true, 
            type: "Rank Reward",
            users: { $ne: user._id } // Exclude already achieved
        }).sort({ rankNumber: 1 });

        for (const reward of rewards) {
            // Skip if already achieved
            if (reward.users.includes(user._id)) {
                console.log(`✅ Already Achieved ${reward.title}`);
                continue;
            }

            // CRITICAL: Time limit check for Rank 1 (30 days) - MUST be achieved within deadline
            if (reward.rankNumber === 1) {
                if (user.rankEligibility.rank1Deadline && now > user.rankEligibility.rank1Deadline) {
                    // Deadline passed - if not achieved, user is already marked ineligible above
                    // Skip this rank
                    console.log(`⏰ Rank 1 deadline passed for ${user.username} - skipping Rank 1`);
                    continue;
                }
            }

            // CRITICAL: Time limit check for Rank 2 (45 days) - MUST be achieved within deadline
            if (reward.rankNumber === 2) {
                if (user.rankEligibility.rank2Deadline && now > user.rankEligibility.rank2Deadline) {
                    // Deadline passed - if not achieved, user is already marked ineligible above
                    // Skip this rank
                    console.log(`⏰ Rank 2 deadline passed for ${user.username} - skipping Rank 2`);
                    continue;
                }
            }

            // Qualification Check: Rank 1 & 2 are compulsory for ranks 3-10
            if (reward.rankNumber && reward.rankNumber >= 3) {
                if (!hasRank1 || !hasRank2) {
                    // console.log(`❌ User ${user.username} must achieve XPeo-1 and XPeo-2 first to qualify for ${reward.title}`);
                    continue;
                }
            }

            // ========== RANK ELIGIBILITY CHECK START (Team A, B, C Based) ==========
            // Step 1: Add carry-forward to current team business
            const availableTeamA = teamABusiness + carryForwardA;
            const availableTeamB = teamBBusiness + carryForwardB;
            const availableTeamC = teamCBusiness + carryForwardC;
            const totalAvailableBusiness = availableTeamA + availableTeamB + availableTeamC;
            
            // Step 2: Check if user has minimum required business
            if (totalAvailableBusiness < reward.investment) {
                // console.log(`❌ ${user.username} - ${reward.title}: Total available business (${totalAvailableBusiness}) < Required (${reward.investment})`);
                continue;
            }

            // Step 3: Calculate actual ratios with available business
            const actualTeamARatio = (availableTeamA / totalAvailableBusiness) * 100;
            const actualTeamBRatio = (availableTeamB / totalAvailableBusiness) * 100;
            const actualTeamCRatio = (availableTeamC / totalAvailableBusiness) * 100;

            // Step 4: Check if ratios match required: 50%, 25%, 25% (with tolerance of ±5%)
            const ratioTolerance = 5;
            const teamARequired = 50;
            const teamBRequired = 25;
            const teamCRequired = 25;

            const isTeamAValid = Math.abs(actualTeamARatio - teamARequired) <= ratioTolerance;
            const isTeamBValid = Math.abs(actualTeamBRatio - teamBRequired) <= ratioTolerance;
            const isTeamCValid = Math.abs(actualTeamCRatio - teamCRequired) <= ratioTolerance;

            // Step 5: Ratio check - All teams must satisfy 50:25:25 ratio
            if (!isTeamAValid || !isTeamBValid || !isTeamCValid) {
                // console.log(`❌ ${user.username} - ${reward.title}: Team ratio mismatch. Required: 50%, 25%, 25%. Actual: ${actualTeamARatio.toFixed(2)}%, ${actualTeamBRatio.toFixed(2)}%, ${actualTeamCRatio.toFixed(2)}%`);
                continue;
            }

            // Step 6: Calculate required business for each team based on 50:25:25 ratio for rank target
            // For rank's business target, calculate what each team should contribute
            const requiredTeamA = reward.investment * 0.50; // 50% of rank target
            const requiredTeamB = reward.investment * 0.25; // 25% of rank target
            const requiredTeamC = reward.investment * 0.25; // 25% of rank target

            // Step 7: Calculate how much business will be used from each team for this rank
            // Since we've verified ratio is 50:25:25 and total >= target, we use the required amount
            // The required amount is exactly 50%, 25%, 25% of the rank target
            const usedTeamA = requiredTeamA; // 50% of rank target
            const usedTeamB = requiredTeamB; // 25% of rank target
            const usedTeamC = requiredTeamC; // 25% of rank target
            
            // Step 8: Calculate excess business - NO CASCADING
            // ✅ FIXED: Each team's excess goes to SAME team in next rank (not cascading)
            // Logic: Team A excess -> Next rank's Team A, Team B excess -> Next rank's Team B, Team C excess -> Next rank's Team C
            
            // Calculate excess for each team (no cascading)
            const excessTeamA = Math.max(0, availableTeamA - usedTeamA); // Team A excess goes to next rank's Team A
            const excessTeamB = Math.max(0, availableTeamB - usedTeamB); // Team B excess goes to next rank's Team B
            const excessTeamC = Math.max(0, availableTeamC - usedTeamC); // Team C excess goes to next rank's Team C

            // Step 9: Verify that used business meets the rank target (should always be true)
            const totalUsedBusiness = usedTeamA + usedTeamB + usedTeamC; // This equals reward.investment

            // Step 10: Update carry-forward for next rank (each team's excess goes to same team)
            // ✅ FIXED: Each team's excess carries forward to SAME team in next rank
            user.rankEligibility.teamBusinessCarryForward.teamA = excessTeamA; // Team A excess -> Next rank's Team A
            user.rankEligibility.teamBusinessCarryForward.teamB = excessTeamB; // Team B excess -> Next rank's Team B
            user.rankEligibility.teamBusinessCarryForward.teamC = excessTeamC; // Team C excess -> Next rank's Team C

            // ✅ All eligibility criteria met - User qualifies for this rank
            console.log(`✅ ${user.username} - ${reward.title}: Eligibility Check Passed - Total Available: ${totalAvailableBusiness}, Used: ${totalUsedBusiness.toFixed(2)}, Ratio: ${actualTeamARatio.toFixed(2)}%, ${actualTeamBRatio.toFixed(2)}%, ${actualTeamCRatio.toFixed(2)}%, Excess Carry-Forward (to same team in next rank): A=${excessTeamA.toFixed(2)}, B=${excessTeamB.toFixed(2)}, C=${excessTeamC.toFixed(2)}`);
            // ========== RANK ELIGIBILITY CHECK END ==========

            // All conditions met - user qualifies for this rank
            
            // Stop all previous rank rewards for this user when new rank is achieved
            const previousRankRewards = await CommissionIncome.find({
                user: user._id,
                type: "Rank Reward",
                status: { $ne: "Cancelled" }, // Only stop active rewards
                rewardPaid: { $nin: ['Completed', 'Rejected'] } // Only stop rewards that are still pending/processing
            }).populate('reward', 'rankNumber title');
            
            for (const prevReward of previousRankRewards) {
                // Only stop if previous reward has lower rank number
                if (prevReward.reward && prevReward.reward.rankNumber && 
                    prevReward.reward.rankNumber < reward.rankNumber) {
                    prevReward.status = "Cancelled";
                    prevReward.rewardPaid = "Rejected";
                    // Mark all pending weeks as cancelled
                    if (prevReward.weeklyDistribution && prevReward.weeklyDistribution.length > 0) {
                        prevReward.weeklyDistribution.forEach(week => {
                            if (week.status === 'Pending') {
                                week.status = 'Cancelled';
                            }
                        });
                    }
                    await prevReward.save();
                    console.log(`🛑 Stopped previous rank reward ${prevReward.reward.title || 'Rank ' + prevReward.reward.rankNumber} for ${user.username} as they achieved ${reward.title}`);
                }
            }
            
            // Set weeks based on rank: 20 weeks for rank 1-2, 24 weeks for rank 3-10
            const rewardWeeks = (reward.rankNumber <= 2) ? 20 : 24;
            
            // ✅ NOTE: Rank Reward has NO limit check - it can exceed 5x overall income limit
            // All other income types (Trading Profit, Level Income, Referral Income, Matching Income, Global Achiever) have 5x limit
            // But Rank Reward is unlimited
            
            // Reward amount directly to user (no leg distribution)
            // reward.rewardAmount should be total amount, calculate weekly from it
            // Image shows weekly amounts: Rank 1=5, Rank 2=15, Rank 3=25, Rank 4=50, etc.
            const totalRewardAmount = reward.rewardAmount || 0;
            const weeklyAmount = totalRewardAmount / rewardWeeks;
            
            // Verify weekly amount matches image requirements
            // Rank 1: 5 USDT/week, Rank 2: 15 USDT/week, Rank 3: 25 USDT/week, etc.
            // If reward.rewardAmount is stored as total, this calculation is correct
            // Expected: Rank 1 = 100/20 = 5, Rank 2 = 300/20 = 15, Rank 3 = 600/24 = 25
            
            // Team A, B, C breakdown for reference (not used for payment distribution)
            // ✅ FIXED: Store each team's excess separately (no cascading)
            // Each team's excess goes to SAME team in next rank
            const teamBreakdown = [
                {
                    team: 'A',
                    availableBusiness: availableTeamA,
                    usedBusiness: usedTeamA,
                    excessBusiness: excessTeamA, // Team A excess goes to next rank's Team A
                    percentage: actualTeamARatio
                },
                {
                    team: 'B',
                    availableBusiness: availableTeamB,
                    usedBusiness: usedTeamB,
                    excessBusiness: excessTeamB, // Team B excess goes to next rank's Team B
                    percentage: actualTeamBRatio
                },
                {
                    team: 'C',
                    availableBusiness: availableTeamC,
                    usedBusiness: usedTeamC,
                    excessBusiness: excessTeamC, // Team C excess goes to next rank's Team C
                    percentage: actualTeamCRatio
                }
            ];

            // Create weekly distribution array - simple weekly amount to user
            const weeklyDistribution = [];
            for (let week = 1; week <= rewardWeeks; week++) {
                weeklyDistribution.push({
                    week: week,
                    paidDate: null,
                    amount: weeklyAmount, // Direct weekly amount to user
                    status: 'Pending'
                });
            }

            // Create CommissionIncome entry
            const id = generateCustomId({ prefix: 'XPEO-RNK', max: 14, min: 14 });
            const newReward = new CommissionIncome({ 
                id, 
                user: user._id, 
                reward: reward._id, 
                amount: totalUsedBusiness, // Total business used at time of achievement
                income: 0, // Will be updated when weekly payments are made
                type: "Rank Reward",
                rewardPaid: "Pending",
                status: "Completed",
                legBreakdown: teamBreakdown, // Store team breakdown in legBreakdown field for backward compatibility
                totalWeeks: rewardWeeks,
                weeklyDistribution: weeklyDistribution,
                currentWeek: 0
            });

            incomeDetails.rankRewardIncome.history.push(newReward._id);
            await newReward.save();
            await incomeDetails.save();
            
            // Mark user as achieved this rank
            reward.users.push(user._id);
            await reward.save();
            
            // Update rank achievement status
            if (reward.rankNumber === 1) {
                user.rankEligibility.rank1Achieved = true;
            } else if (reward.rankNumber === 2) {
                user.rankEligibility.rank2Achieved = true;
            }
            await user.save();
            
            console.log(`✅ Rank Reward ${reward.title} achieved by ${user.username} - Weekly: ${weeklyAmount.toFixed(2)} USDT/week, Total: ${totalRewardAmount} USDT over ${rewardWeeks} weeks (${rewardWeeks === 20 ? '20 weeks for Rank 1-2' : '24 weeks for Rank 3-10'})`);
        }
    } catch (error) {
        console.log(error);
        console.error("❌ Error in Rank Reward Calculation:", error.message);
    }
};

let isRewardProcessing = false
const rewardNodeCron = async () => {
    if (isRewardProcessing) return;
    isRewardProcessing = true;
    try {
        const users = await UserModel.find({ 'active.isActive': true, 'active.isVerified': true,'active.isBlocked': false });
        for (let user of users) {
            if (!user || !user.active.isActive || !user.active.isVerified) continue;
            await rankRewardCalculate(user._id);
        }
    } catch (error) {
        console.error("Error in scheduled task:", error);
    } finally {
        isRewardProcessing = false;
    }

}
// Run this every day at 6:13 AM IST
cron.schedule('13 6 * * *', rewardNodeCron, {
  timezone: "Asia/Kolkata"
});
// setInterval(rewardNodeCron, 6000);

// ----------- 7. WEEKLY RANK REWARD PAYMENT DISTRIBUTION START ------------------------
const distributeWeeklyRankRewards = async () => {
    try {
        console.log('🔄 Starting Weekly Rank Reward Distribution...');
        
        // Find all active rank rewards that have pending weeks
        const activeRankRewards = await CommissionIncome.find({
            type: "Rank Reward",
            status: { $ne: "Cancelled" },
            rewardPaid: { $nin: ['Completed', 'Rejected'] }
        }).populate('user', 'active').populate('reward', 'title rankNumber');

        let totalDistributed = 0;
        let totalAmount = 0;

        for (const rankReward of activeRankRewards) {
            try {
                // Check if user is still active
                if (!rankReward.user || !rankReward.user.active || 
                    !rankReward.user.active.isActive || 
                    rankReward.user.active.isBlocked) {
                    continue;
                }

                if (!rankReward.weeklyDistribution || rankReward.weeklyDistribution.length === 0) {
                    continue;
                }

                // Calculate which week should be paid based on reward creation date
                // Week 1 should be paid in the first week (0-6 days after creation)
                // Week 2 should be paid in the second week (7-13 days after creation), etc.
                const rewardCreatedDate = new Date(rankReward.createdAt);
                const now = new Date();
                const daysSinceCreation = Math.floor((now - rewardCreatedDate) / (1000 * 60 * 60 * 24));
                
                // Calculate which week number should be paid (1-based)
                // If reward was created 0-6 days ago, pay week 1
                // If reward was created 7-13 days ago, pay week 2, etc.
                const currentWeekNumber = Math.floor(daysSinceCreation / 7) + 1;

                // Find the week that should be paid this week (current week or any missed week)
                let weekToPayFinal = rankReward.weeklyDistribution.find(
                    week => week.week === currentWeekNumber && week.status === 'Pending'
                );

                // If current week is not found, check for missed weeks (pay them first)
                if (!weekToPayFinal) {
                    weekToPayFinal = rankReward.weeklyDistribution.find(
                        week => week.week < currentWeekNumber && week.status === 'Pending'
                    );
                }

                // If still no week to pay, check if all weeks are done
                if (!weekToPayFinal) {
                    // All weeks are paid or cancelled
                    if (rankReward.weeklyDistribution.every(w => w.status === 'Paid' || w.status === 'Cancelled')) {
                        rankReward.rewardPaid = 'Completed';
                        await rankReward.save();
                    }
                    continue;
                }

                // Get the income details
                const incomeDetails = await IncomeModel.findById(rankReward.user.incomeDetails);
                if (!incomeDetails) {
                    console.log(`❌ Income details not found for user ${rankReward.user._id}`);
                    continue;
                }

                // Calculate weekly payment amount - directly from weeklyDistribution
                const weeklyAmount = weekToPayFinal.amount || 0;

                if (weeklyAmount <= 0) {
                    continue;
                }

                // Mark week as paid
                weekToPayFinal.status = 'Paid';
                weekToPayFinal.paidDate = new Date();
                weekToPayFinal.amount = weeklyAmount;

                // Update current week
                rankReward.currentWeek = Math.max(rankReward.currentWeek, weekToPayFinal.week);

                // ✅ NOTE: Rank Reward has NO limit check - it can exceed 5x overall income limit
                // All other income types have 5x limit, but Rank Reward is unlimited
                
                // Update income (no limit check for Rank Reward)
                rankReward.income = (rankReward.income || 0) + weeklyAmount;
                incomeDetails.rankRewardIncome.income = NumberFixed(incomeDetails.rankRewardIncome.income || 0, weeklyAmount);
                incomeDetails.income.totalIncome = NumberFixed(incomeDetails.income.totalIncome || 0, weeklyAmount);
                incomeDetails.income.currentIncome = NumberFixed(incomeDetails.income.currentIncome || 0, weeklyAmount);

                // Check if all weeks are paid
                const allWeeksPaid = rankReward.weeklyDistribution.every(
                    w => w.status === 'Paid' || w.status === 'Cancelled'
                );
                if (allWeeksPaid) {
                    rankReward.rewardPaid = 'Completed';
                } else {
                    rankReward.rewardPaid = 'Pending'; // Keep as pending if more weeks remain
                }

                await rankReward.save();
                await incomeDetails.save();

                totalDistributed++;
                totalAmount += weeklyAmount;

                console.log(`✅ Weekly payment distributed: ${rankReward.reward?.title || 'Rank Reward'} - Week ${weekToPayFinal.week} - Amount: ${weeklyAmount} USDT for user ${rankReward.user._id}`);

            } catch (error) {
                console.error(`❌ Error processing rank reward ${rankReward._id}:`, error.message);
                continue;
            }
        }

        console.log(`✅ Weekly Rank Reward Distribution Completed: ${totalDistributed} rewards distributed, Total Amount: ${totalAmount} USDT`);
    } catch (error) {
        console.error("❌ Error in Weekly Rank Reward Distribution:", error.message);
    }
};

let isWeeklyPaymentProcessing = false;
const weeklyRankRewardCron = async () => {
    if (isWeeklyPaymentProcessing) return;
    isWeeklyPaymentProcessing = true;
    try {
        await distributeWeeklyRankRewards();
    } catch (error) {
        console.error("Error in weekly rank reward cron:", error);
    } finally {
        isWeeklyPaymentProcessing = false;
    }
};

// Run every Monday at 6:25 AM IST - Weekly payment distribution
// You can change to any day: 0=Sunday, 1=Monday, 2=Tuesday, etc.
cron.schedule('25 6 * * 1', weeklyRankRewardCron, {
  timezone: "Asia/Kolkata"
});
// For testing, you can use: cron.schedule('0 0 * * *', weeklyRankRewardCron); // Every day at midnight
// setInterval(weeklyRankRewardCron, 60000); // For testing: every minute
// ----------- 7. WEEKLY RANK REWARD PAYMENT DISTRIBUTION END ------------------------
// ----------- 6. RANK AND REWARD END ------------------------




module.exports = { levelIncomeCalculate,rewardNodeCron,globalNodeCron,matchingNodeCron,tradingNodeCron,weeklyRankRewardCron,distributeWeeklyRankRewards,rankRewardCalculate };