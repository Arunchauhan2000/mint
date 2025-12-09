const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { UserModel } = require('../models/user.model');
const { TransactionModel } = require('../models/transaction.model');
const { PackageModel } = require('../models/package.model');
const { IncomeModel } = require('../models/income.model');
const { CommissionIncome } = require('../models/commission.model');
const { generateCustomId } = require('./generator.uniqueid');
const { NumberFixed } = require('./NumberFixed');
const { levelIncomeCalculate } = require('./levelIncome.calculation');

// Get days in a specific month
const getDaysInMonth = (date) => {
    const year = date.getFullYear();
    const month = date.getMonth() + 1; // getMonth() returns 0-11
    return new Date(year, month, 0).getDate();
};

// Get start and end of a specific date
const getStartOfDay = (date) => {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    return d;
};

const getEndOfDay = (date) => {
    const d = new Date(date);
    d.setHours(23, 59, 59, 999);
    return d;
};

// Calculate trading profit for a specific date
const calculateTradingProfitForDate = async (user, targetDate) => {
    try {
        const incomeDetails = await IncomeModel.findById(user.incomeDetails);
        if (!incomeDetails) {
            console.log(`   ⚠️  No income details found`);
            return { success: false, amount: 0, reason: 'No income details' };
        }

        // Check if trading profit already exists for this date
        const startOfDay = getStartOfDay(targetDate);
        const endOfDay = getEndOfDay(targetDate);
        
        const existingProfit = await CommissionIncome.findOne({
            user: user._id,
            type: "Trading Profit Income",
            createdAt: { $gte: startOfDay, $lte: endOfDay }
        });

        if (existingProfit) {
            console.log(`   ✅ Already exists for ${targetDate.toLocaleDateString()} (₹${existingProfit.income})`);
            return { success: false, amount: 0, reason: 'Already exists', existing: existingProfit.income };
        }

        // Check overall income limit (5x total investment)
        const totalInvestment = user.investment || 0;
        const maxOverallIncome = totalInvestment * 5;
        const currentTotalIncome = incomeDetails.income.totalIncome || 0;
        const remainingOverallLimit = maxOverallIncome - currentTotalIncome;

        if (remainingOverallLimit <= 0) {
            console.log(`   ⚠️  Reached 5X overall income cap`);
            return { success: false, amount: 0, reason: '5X cap reached' };
        }

        const transactions = await TransactionModel.find({ 
            type: "Deposit", 
            user: user._id,
            status: "Completed"
        }).sort({ createdAt: 1 }); // Sort by creation date to process in order

        if (transactions.length === 0) {
            console.log(`   ⚠️  No deposit transactions found`);
            return { success: false, amount: 0, reason: 'No transactions' };
        }

        let totalCommission = 0;
        const commissionRecords = [];

        // Get days in the target month
        const daysInMonth = getDaysInMonth(targetDate);

        // Check if user has transactions with packages or needs investment-based calculation
        let hasValidPackageTransaction = false;
        
        for (const transaction of transactions) {
            const transactionDate = new Date(transaction.createdAt);
            if (transactionDate > targetDate) {
                continue;
            }
            const package = await PackageModel.findById(transaction.package);
            if (package && package.title !== 'LIVE AC') {
                hasValidPackageTransaction = true;
                break;
            }
        }

        // If no valid package transactions, use investment-based calculation (like dailyRoi.js)
        if (!hasValidPackageTransaction) {
            // Calculate ROI based on investment slabs (for users without packages)
            let roiPercent = 0;
            if (user.investment >= 50 && user.investment <= 1000) roiPercent = 0.26;
            else if (user.investment >= 1010 && user.investment <= 5000) roiPercent = 0.33;
            else if (user.investment >= 5100) roiPercent = 0.4;
            else if (user.investment < 50 && user.investment > 0) {
                // For investment < 50, use a default percentage (0.26% like minimum slab)
                roiPercent = 0.26;
            }

            if (roiPercent === 0) {
                return { success: false, amount: 0, reason: 'No ROI slab matched' };
            }

            // Check if trading profit already exists for this date
            const existingProfit = await CommissionIncome.findOne({
                user: user._id,
                type: "Trading Profit Income",
                createdAt: { $gte: startOfDay, $lte: endOfDay }
            });

            if (existingProfit) {
                return { success: false, amount: 0, reason: 'Already exists', existing: existingProfit.income };
            }

            // Calculate total trading profit received so far
            const allTradingProfit = await CommissionIncome.aggregate([
                {
                    $match: {
                        user: user._id,
                        type: "Trading Profit Income",
                        createdAt: { $lte: endOfDay }
                    }
                },
                { $group: { _id: null, totalIncome: { $sum: "$income" } } }
            ]);
            const totalTradingAmount = allTradingProfit?.[0]?.totalIncome || 0;

            // Check 2X limit (per investment)
            const maxAllowed = user.investment * 2;
            const remaining = maxAllowed - totalTradingAmount;

            if (remaining <= 0) {
                return { success: false, amount: 0, reason: '2X limit reached' };
            }

            const finalROI = (user.investment * roiPercent) / 100;
            const income = Math.min(finalROI, remaining, remainingOverallLimit);

            if (income <= 0) {
                return { success: false, amount: 0, reason: 'Income would be 0' };
            }

            const id = generateCustomId({ prefix: 'XPEO-TD', max: 14, min: 14 });
            const newMonthly = new CommissionIncome({
                id,
                user: user._id,
                income,
                percentage: roiPercent,
                amount: Number(user.investment),
                type: "Trading Profit Income",
                status: "Completed",
                createdAt: targetDate
            });

            totalCommission = income;
            commissionRecords.push(newMonthly);
        } else {
            // Original package-based calculation
            for (const transaction of transactions) {
                // Check if transaction was created before or on target date
                const transactionDate = new Date(transaction.createdAt);
                if (transactionDate > targetDate) {
                    // Transaction happened after target date, skip it
                    continue;
                }

                const package = await PackageModel.findById(transaction.package);
                if (!package || package.title === 'LIVE AC') {
                    continue;
                }

                // Calculate total trading profit for this transaction up to target date
                const tradingReports = await CommissionIncome.aggregate([
                    { 
                        $match: { 
                            package: package._id, 
                            type: "Trading Profit Income", 
                            user: user._id,
                            createdAt: { $lte: endOfDay } // Only count up to target date
                        } 
                    },
                    { $group: { _id: null, totalIncome: { $sum: "$income" } } }
                ]);
                
                const totalTradingAmount = tradingReports?.[0]?.totalIncome || 0;
                
                // Per investment limit: 2x
                const maxAllowed = transaction.investment * 2;
                const remaining = maxAllowed - totalTradingAmount;
                
                if (remaining <= 0) {
                    continue; // Already reached 2X limit
                }

                // Fixed 1% daily trading profit for all packages
                const dailyPercentage = 1; // Fixed 1% per day
                const rawIncome = transaction.investment * (dailyPercentage / 100);
                
                // Apply both limits: per investment (2x) and overall (5x)
                const income = Math.min(rawIncome, remaining, remainingOverallLimit - totalCommission);
                
                if (income <= 0) {
                    continue;
                }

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
                    createdAt: targetDate // Set the target date
                });
                
                totalCommission += income;
                commissionRecords.push(newMonthly);
            }
        }

        if (totalCommission > 0 && commissionRecords.length > 0) {
            // Use transaction to ensure atomicity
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

                // Commit transaction
                await session.commitTransaction();

                // Distribute level income (outside transaction) - only if user investment >= 50
                if (user.investment >= 50) {
                    await levelIncomeCalculate({ userId: user._id, amount: Number(totalCommission) });
                }

                console.log(`   ✅ Generated: ₹${totalCommission.toFixed(2)} (${commissionRecords.length} records)`);
                return { success: true, amount: totalCommission, records: commissionRecords.length };
            } catch (error) {
                await session.abortTransaction();
                console.error(`   ❌ Error: ${error.message}`);
                return { success: false, amount: 0, reason: error.message };
            } finally {
                session.endSession();
            }
        } else {
            console.log(`   ⚠️  No profit to generate (all limits reached or no valid transactions)`);
            return { success: false, amount: 0, reason: 'No profit to generate' };
        }
    } catch (error) {
        console.error(`   ❌ Error calculating profit: ${error.message}`);
        return { success: false, amount: 0, reason: error.message };
    }
};

async function generateHistoricalTradingProfit(userIdString) {
    try {
        await mongoose.connect(process.env.DATABASE_URL);
        console.log('✅ Connected to database\n');

        const user = await UserModel.findOne({ id: userIdString });
        if (!user) {
            console.log(`❌ User with ID ${userIdString} not found`);
            await mongoose.disconnect();
            return;
        }

        console.log('='.repeat(80));
        console.log(`📊 GENERATING HISTORICAL TRADING PROFIT`);
        console.log('='.repeat(80));
        console.log(`\n👤 User Details:`);
        console.log(`   ID: ${user.id}`);
        console.log(`   Username: ${user.username || 'N/A'}`);
        console.log(`   Investment: ₹${user.investment || 0}`);
        console.log(`   Active Date: ${user.active?.activeDate ? new Date(user.active.activeDate).toLocaleDateString() : 'N/A'}`);

        if (!user.active?.activeDate) {
            console.log(`\n❌ User has no active date! Cannot generate historical profit.`);
            await mongoose.disconnect();
            return;
        }

        // Check if user has income details
        if (!user.incomeDetails) {
            const incomeDetails = await IncomeModel.create({ user: user._id });
            user.incomeDetails = incomeDetails._id;
            await user.save();
            console.log(`\n✅ Created income details for user`);
        }

        // Get active date
        const activeDate = new Date(user.active.activeDate);
        const today = new Date();
        today.setHours(23, 59, 59, 999); // End of today

        // ✅ CRITICAL FIX: Trading profit should start from NEXT DAY after activation
        // Not on the activation date itself
        const startDate = new Date(activeDate);
        startDate.setDate(startDate.getDate() + 1); // Add 1 day - start from next day

        console.log(`\n📅 Date Range:`);
        console.log(`   Activation Date: ${activeDate.toLocaleDateString()}`);
        console.log(`   Start Generating From: ${startDate.toLocaleDateString()} (Next Day)`);
        console.log(`   To: ${today.toLocaleDateString()}`);

        // Generate profit for each day from NEXT DAY after activation to today
        const currentDate = new Date(startDate);
        currentDate.setHours(12, 0, 0, 0); // Set to noon to avoid timezone issues

        let totalGenerated = 0;
        let totalDays = 0;
        let skippedDays = 0;
        let successDays = 0;

        console.log(`\n🔄 Generating trading profit for each day...\n`);

        while (currentDate <= today) {
            totalDays++;
            const dateStr = currentDate.toLocaleDateString();
            process.stdout.write(`   Day ${totalDays}: ${dateStr}... `);

            const result = await calculateTradingProfitForDate(user, new Date(currentDate));
            
            if (result.success) {
                totalGenerated += result.amount;
                successDays++;
            } else if (result.existing) {
                skippedDays++;
            } else {
                skippedDays++;
            }

            // Move to next day
            currentDate.setDate(currentDate.getDate() + 1);
        }

        console.log(`\n${'='.repeat(80)}`);
        console.log(`📊 SUMMARY`);
        console.log('='.repeat(80));
        console.log(`   Total Days Processed: ${totalDays}`);
        console.log(`   Successfully Generated: ${successDays} days`);
        console.log(`   Skipped (already exists or limits): ${skippedDays} days`);
        console.log(`   Total Amount Generated: ₹${totalGenerated.toFixed(2)}`);
        console.log('='.repeat(80));

        await mongoose.disconnect();
        console.log('\n✅ Done!');
    } catch (error) {
        console.error('❌ Error:', error.message);
        console.error(error.stack);
        await mongoose.disconnect();
    }
}

// Run the script
const userId = process.argv[2] || '55426747';
generateHistoricalTradingProfit(userId);

