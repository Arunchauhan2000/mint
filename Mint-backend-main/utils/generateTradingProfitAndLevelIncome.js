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

// Calculate trading profit for a specific date and distribute level income
const calculateTradingProfitAndLevelIncome = async (user, targetDate) => {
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
            // Even if exists, distribute level income if not already done
            const existingLevelIncome = await CommissionIncome.findOne({
                fromUser: user._id,
                type: "Level Income",
                createdAt: { $gte: startOfDay, $lte: endOfDay }
            });
            if (!existingLevelIncome) {
                console.log(`   🔄 Distributing level income for existing trading profit...`);
                await distributeGenerationROI(user._id, existingProfit.income);
            }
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

        // Fixed 1% daily trading profit (for users with ₹10+ investment)
        const dailyPercentage = 1; // Fixed 1% per day
        const finalROI = (user.investment * dailyPercentage) / 100;
        
        // Apply the limit to finalROI
        const allowedROI = Math.min(finalROI, remainingOverallLimit);
        
        if (allowedROI <= 0) {
            console.log(`   ⚠️  ROI would be 0 (limits reached)`);
            return { success: false, amount: 0, reason: 'Income would be 0' };
        }

        // Check 2X limit (per investment)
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
        const maxAllowed = user.investment * 2;
        const remaining = maxAllowed - totalTradingAmount;
        
        if (remaining <= 0) {
            console.log(`   ⚠️  Reached 2X per-investment limit`);
            return { success: false, amount: 0, reason: '2X limit reached' };
        }

        const income = Math.min(allowedROI, remaining);
        if (income <= 0) {
            return { success: false, amount: 0, reason: 'Income would be 0' };
        }

        // Use transaction to ensure atomicity
        const session = await mongoose.startSession();
        session.startTransaction();

        try {
            // Create and save commission income record
            const id = generateCustomId({ prefix: 'XPEO-TD', max: 14, min: 14 });
            const newMonthly = new CommissionIncome({
                id,
                user: user._id,
                income,
                percentage: dailyPercentage,
                amount: Number(user.investment),
                type: "Trading Profit Income",
                status: "Completed",
                createdAt: targetDate // Set the target date
            });
            
            await newMonthly.save({ session });

            // Update income details
            incomeDetails.monthlyIncome.income = NumberFixed(incomeDetails.monthlyIncome.income, income);
            incomeDetails.income.totalIncome = NumberFixed(incomeDetails.income.totalIncome, income);
            incomeDetails.income.currentIncome = NumberFixed(incomeDetails.income.currentIncome, income);
            incomeDetails.monthlyIncome.history.push(newMonthly._id);
            await incomeDetails.save({ session });

            // Commit transaction
            await session.commitTransaction();

            // Distribute level income to uplines (outside transaction)
            // This will check upline requirements (₹50+ investment) automatically
            // Pass targetDate so level income records have same date as trading profit
            console.log(`   💰 Distributing level income to uplines...`);
            await distributeGenerationROI(user._id, income, targetDate);

            console.log(`   ✅ Generated: ₹${income.toFixed(2)}`);
            return { success: true, amount: income, records: 1 };
        } catch (error) {
            await session.abortTransaction();
            console.error(`   ❌ Error: ${error.message}`);
            return { success: false, amount: 0, reason: error.message };
        } finally {
            session.endSession();
        }
    } catch (error) {
        console.error(`   ❌ Error calculating profit: ${error.message}`);
        return { success: false, amount: 0, reason: error.message };
    }
};

async function generateTradingProfitAndLevelIncome(userIdString) {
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
        console.log(`📊 GENERATING TRADING PROFIT & LEVEL INCOME`);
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

        console.log(`\n🔄 Generating trading profit and level income for each day...\n`);

        while (currentDate <= today) {
            totalDays++;
            const dateStr = currentDate.toLocaleDateString();
            process.stdout.write(`   Day ${totalDays}: ${dateStr}... `);

            const result = await calculateTradingProfitAndLevelIncome(user, new Date(currentDate));
            
            if (result.success) {
                totalGenerated += result.amount;
                successDays++;
                console.log(`✅`);
            } else if (result.existing) {
                skippedDays++;
                console.log(`⏭️  (already exists)`);
            } else {
                skippedDays++;
                console.log(`⏭️  (${result.reason})`);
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
        console.log(`   Total Trading Profit Generated: ₹${totalGenerated.toFixed(2)}`);
        console.log(`   Level Income distributed to uplines for each day's trading profit`);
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
const userId = process.argv[2] || '55835757';
generateTradingProfitAndLevelIncome(userId);

