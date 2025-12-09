const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { UserModel } = require('../models/user.model');
const { CommissionIncome } = require('../models/commission.model');
const { IncomeModel } = require('../models/income.model');
const { NumberFixed } = require('./NumberFixed');

// Get start and end of a specific date in IST
const getStartOfDayIST = (date) => {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    // Convert to UTC (5:30 AM IST = 00:00 UTC)
    d.setUTCHours(0, 0, 0, 0);
    return d;
};

const getEndOfDayIST = (date) => {
    const d = new Date(date);
    d.setHours(23, 59, 59, 999);
    // Convert to UTC (11:59:59 PM IST = 18:29:59 UTC)
    const istOffset = 5.5 * 60 * 60 * 1000;
    const utcTime = d.getTime() - istOffset;
    const utcDate = new Date(utcTime);
    return utcDate;
};

// Get date string for comparison
const getDateString = (date) => {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    return d.toISOString().split('T')[0];
};

async function analyzeUsersWithRecordsOnActivationDate() {
    try {
        await mongoose.connect(process.env.DATABASE_URL);
        console.log('✅ Connected to database\n');

        console.log('='.repeat(80));
        console.log(`📊 ANALYZING USERS WITH RECORDS ON ACTIVATION DATE`);
        console.log('='.repeat(80));

        // Get all users with activation dates
        const users = await UserModel.find({
            'active.activeDate': { $exists: true, $ne: null },
            'active.isActive': true
        }).select('_id id username investment active');

        console.log(`\n📊 Found ${users.length} active users with activation dates`);

        const usersWithIssues = [];
        let totalTradingProfitRecords = 0;
        let totalLevelIncomeReceivedRecords = 0;
        let totalLevelIncomeGeneratedRecords = 0;

        console.log(`\n🔍 Analyzing each user...\n`);

        for (const user of users) {
            const activeDate = new Date(user.active.activeDate);
            const activeDateStr = getDateString(activeDate);
            
            const startOfDay = getStartOfDayIST(activeDate);
            const endOfDay = getEndOfDayIST(activeDate);

            // Check trading profit on activation date
            const tradingProfitsOnActivation = await CommissionIncome.find({
                user: user._id,
                type: "Trading Profit Income",
                status: "Completed",
                createdAt: { $gte: startOfDay, $lte: endOfDay }
            });

            // Check level income received on activation date
            const levelIncomeReceivedOnActivation = await CommissionIncome.find({
                user: user._id,
                type: "Level Income",
                status: "Completed",
                createdAt: { $gte: startOfDay, $lte: endOfDay }
            });

            // Check level income generated on activation date
            const levelIncomeGeneratedOnActivation = await CommissionIncome.find({
                fromUser: user._id,
                type: "Level Income",
                status: "Completed",
                createdAt: { $gte: startOfDay, $lte: endOfDay }
            });

            if (tradingProfitsOnActivation.length > 0 || 
                levelIncomeReceivedOnActivation.length > 0 || 
                levelIncomeGeneratedOnActivation.length > 0) {
                
                const issue = {
                    user: {
                        id: user.id,
                        username: user.username,
                        _id: user._id,
                        investment: user.investment,
                        activeDate: activeDateStr
                    },
                    tradingProfit: tradingProfitsOnActivation,
                    levelIncomeReceived: levelIncomeReceivedOnActivation,
                    levelIncomeGenerated: levelIncomeGeneratedOnActivation
                };

                usersWithIssues.push(issue);

                totalTradingProfitRecords += tradingProfitsOnActivation.length;
                totalLevelIncomeReceivedRecords += levelIncomeReceivedOnActivation.length;
                totalLevelIncomeGeneratedRecords += levelIncomeGeneratedOnActivation.length;

                console.log(`⚠️  ${user.username || user.id} (${user.id}):`);
                console.log(`   Activation Date: ${activeDateStr}`);
                console.log(`   Trading Profit: ${tradingProfitsOnActivation.length} records`);
                console.log(`   Level Income Received: ${levelIncomeReceivedOnActivation.length} records`);
                console.log(`   Level Income Generated: ${levelIncomeGeneratedOnActivation.length} records`);
            }
        }

        console.log(`\n${'='.repeat(80)}`);
        console.log(`📊 ANALYSIS SUMMARY`);
        console.log('='.repeat(80));
        console.log(`   Total Users Analyzed: ${users.length}`);
        console.log(`   Users with Records on Activation Date: ${usersWithIssues.length}`);
        console.log(`   Total Trading Profit Records to Remove: ${totalTradingProfitRecords}`);
        console.log(`   Total Level Income Received Records to Remove: ${totalLevelIncomeReceivedRecords}`);
        console.log(`   Total Level Income Generated Records to Remove: ${totalLevelIncomeGeneratedRecords}`);
        console.log(`   Total Records to Remove: ${totalTradingProfitRecords + totalLevelIncomeReceivedRecords + totalLevelIncomeGeneratedRecords}`);
        console.log('='.repeat(80));

        if (usersWithIssues.length === 0) {
            console.log(`\n✅ No users found with records on activation date.`);
            await mongoose.disconnect();
            return { usersWithIssues: [] };
        }

        // Show detailed breakdown
        console.log(`\n📋 Detailed Breakdown:\n`);
        usersWithIssues.forEach((issue, index) => {
            console.log(`${index + 1}. ${issue.user.username || issue.user.id} (${issue.user.id}):`);
            console.log(`   Activation: ${issue.user.activeDate}`);
            
            if (issue.tradingProfit.length > 0) {
                const total = issue.tradingProfit.reduce((sum, tp) => sum + (Number(tp.income) || 0), 0);
                console.log(`   Trading Profit: ${issue.tradingProfit.length} records (₹${total.toFixed(2)})`);
                issue.tradingProfit.forEach((tp, i) => {
                    console.log(`      ${i + 1}. ₹${tp.income} - ID: ${tp.id}`);
                });
            }
            
            if (issue.levelIncomeReceived.length > 0) {
                const total = issue.levelIncomeReceived.reduce((sum, li) => sum + (Number(li.income) || 0), 0);
                console.log(`   Level Income Received: ${issue.levelIncomeReceived.length} records (₹${total.toFixed(2)})`);
            }
            
            if (issue.levelIncomeGenerated.length > 0) {
                const total = issue.levelIncomeGenerated.reduce((sum, li) => sum + (Number(li.income) || 0), 0);
                console.log(`   Level Income Generated: ${issue.levelIncomeGenerated.length} records (₹${total.toFixed(2)})`);
            }
            console.log('');
        });

        await mongoose.disconnect();
        return { usersWithIssues };
    } catch (error) {
        console.error('❌ Error:', error.message);
        console.error(error.stack);
        await mongoose.disconnect();
        throw error;
    }
}

async function removeRecordsOnActivationDate() {
    try {
        await mongoose.connect(process.env.DATABASE_URL);
        console.log('✅ Connected to database\n');

        console.log('='.repeat(80));
        console.log(`🗑️  REMOVING RECORDS ON ACTIVATION DATE`);
        console.log('='.repeat(80));

        // Get all users with activation dates
        const users = await UserModel.find({
            'active.activeDate': { $exists: true, $ne: null },
            'active.isActive': true
        }).select('_id id username investment active incomeDetails');

        console.log(`\n📊 Processing ${users.length} users...\n`);

        let totalTradingProfitRemoved = 0;
        let totalLevelIncomeReceivedRemoved = 0;
        let totalLevelIncomeGeneratedRemoved = 0;
        let usersProcessed = 0;

        for (const user of users) {
            const activeDate = new Date(user.active.activeDate);
            const startOfDay = getStartOfDayIST(activeDate);
            const endOfDay = getEndOfDayIST(activeDate);

            // Get records on activation date
            const tradingProfits = await CommissionIncome.find({
                user: user._id,
                type: "Trading Profit Income",
                status: "Completed",
                createdAt: { $gte: startOfDay, $lte: endOfDay }
            });

            const levelIncomeReceived = await CommissionIncome.find({
                user: user._id,
                type: "Level Income",
                status: "Completed",
                createdAt: { $gte: startOfDay, $lte: endOfDay }
            });

            const levelIncomeGenerated = await CommissionIncome.find({
                fromUser: user._id,
                type: "Level Income",
                status: "Completed",
                createdAt: { $gte: startOfDay, $lte: endOfDay }
            });

            if (tradingProfits.length === 0 && 
                levelIncomeReceived.length === 0 && 
                levelIncomeGenerated.length === 0) {
                continue; // Skip if no records
            }

            usersProcessed++;
            console.log(`\n👤 Processing: ${user.username || user.id} (${user.id})`);
            console.log(`   Activation Date: ${getDateString(activeDate)}`);

            const session = await mongoose.startSession();
            session.startTransaction();

            try {
                // Remove trading profit records
                if (tradingProfits.length > 0) {
                    const tradingProfitIds = tradingProfits.map(tp => tp._id);
                    const totalAmount = tradingProfits.reduce((sum, tp) => sum + (Number(tp.income) || 0), 0);

                    await CommissionIncome.deleteMany(
                        { _id: { $in: tradingProfitIds } },
                        { session }
                    );

                    // Update income details
                    if (user.incomeDetails) {
                        const incomeDetails = await IncomeModel.findById(user.incomeDetails);
                        if (incomeDetails) {
                            incomeDetails.income.totalIncome = NumberFixed(incomeDetails.income.totalIncome, -totalAmount);
                            incomeDetails.income.currentIncome = NumberFixed(incomeDetails.income.currentIncome, -totalAmount);
                            incomeDetails.monthlyIncome.income = NumberFixed(incomeDetails.monthlyIncome.income, -totalAmount);
                            incomeDetails.monthlyIncome.history = incomeDetails.monthlyIncome.history.filter(
                                id => !tradingProfitIds.some(tpId => tpId.toString() === id.toString())
                            );
                            await incomeDetails.save({ session });
                        }
                    }

                    totalTradingProfitRemoved += tradingProfits.length;
                    console.log(`   ✅ Removed ${tradingProfits.length} trading profit records (₹${totalAmount.toFixed(2)})`);
                }

                // Remove level income received records
                if (levelIncomeReceived.length > 0) {
                    const levelIncomeIds = levelIncomeReceived.map(li => li._id);
                    const totalAmount = levelIncomeReceived.reduce((sum, li) => sum + (Number(li.income) || 0), 0);

                    await CommissionIncome.deleteMany(
                        { _id: { $in: levelIncomeIds } },
                        { session }
                    );

                    // Update income details
                    if (user.incomeDetails) {
                        const incomeDetails = await IncomeModel.findById(user.incomeDetails);
                        if (incomeDetails) {
                            incomeDetails.income.totalIncome = NumberFixed(incomeDetails.income.totalIncome, -totalAmount);
                            incomeDetails.income.currentIncome = NumberFixed(incomeDetails.income.currentIncome, -totalAmount);
                            incomeDetails.levelIncome.income = NumberFixed(incomeDetails.levelIncome.income, -totalAmount);
                            incomeDetails.levelIncome.history = incomeDetails.levelIncome.history.filter(
                                id => !levelIncomeIds.some(liId => liId.toString() === id.toString())
                            );
                            await incomeDetails.save({ session });
                        }
                    }

                    totalLevelIncomeReceivedRemoved += levelIncomeReceived.length;
                    console.log(`   ✅ Removed ${levelIncomeReceived.length} level income received records (₹${totalAmount.toFixed(2)})`);
                }

                // Remove level income generated records
                if (levelIncomeGenerated.length > 0) {
                    const generatedIds = levelIncomeGenerated.map(li => li._id);

                    await CommissionIncome.deleteMany(
                        { _id: { $in: generatedIds } },
                        { session }
                    );

                    // Update each recipient's income details
                    const recipientMap = new Map();
                    for (const li of levelIncomeGenerated) {
                        if (!recipientMap.has(li.user.toString())) {
                            recipientMap.set(li.user.toString(), []);
                        }
                        recipientMap.get(li.user.toString()).push(li);
                    }

                    for (const [recipientId, records] of recipientMap.entries()) {
                        const recipient = await UserModel.findById(recipientId);
                        if (recipient && recipient.incomeDetails) {
                            const incomeDetails = await IncomeModel.findById(recipient.incomeDetails);
                            if (incomeDetails) {
                                const totalAmount = records.reduce((sum, li) => sum + (Number(li.income) || 0), 0);
                                const recordIds = records.map(r => r._id);

                                incomeDetails.income.totalIncome = NumberFixed(incomeDetails.income.totalIncome, -totalAmount);
                                incomeDetails.income.currentIncome = NumberFixed(incomeDetails.income.currentIncome, -totalAmount);
                                incomeDetails.levelIncome.income = NumberFixed(incomeDetails.levelIncome.income, -totalAmount);
                                incomeDetails.levelIncome.history = incomeDetails.levelIncome.history.filter(
                                    id => !recordIds.some(rId => rId.toString() === id.toString())
                                );
                                await incomeDetails.save({ session });
                            }
                        }
                    }

                    totalLevelIncomeGeneratedRemoved += levelIncomeGenerated.length;
                    console.log(`   ✅ Removed ${levelIncomeGenerated.length} level income generated records`);
                }

                await session.commitTransaction();
            } catch (error) {
                await session.abortTransaction();
                console.error(`   ❌ Error processing ${user.username || user.id}: ${error.message}`);
            } finally {
                session.endSession();
            }
        }

        console.log(`\n${'='.repeat(80)}`);
        console.log(`📊 REMOVAL SUMMARY`);
        console.log('='.repeat(80));
        console.log(`   Users Processed: ${usersProcessed}`);
        console.log(`   Trading Profit Records Removed: ${totalTradingProfitRemoved}`);
        console.log(`   Level Income Received Records Removed: ${totalLevelIncomeReceivedRemoved}`);
        console.log(`   Level Income Generated Records Removed: ${totalLevelIncomeGeneratedRemoved}`);
        console.log(`   Total Records Removed: ${totalTradingProfitRemoved + totalLevelIncomeReceivedRemoved + totalLevelIncomeGeneratedRemoved}`);
        console.log('='.repeat(80));

        await mongoose.disconnect();
        console.log('\n✅ Done!');
    } catch (error) {
        console.error('❌ Error:', error.message);
        console.error(error.stack);
        await mongoose.disconnect();
    }
}

// Run analysis first, then removal
async function main() {
    console.log('Step 1: Analyzing users...\n');
    await analyzeUsersWithRecordsOnActivationDate();
    
    console.log('\n\n');
    console.log('Step 2: Removing records...\n');
    await removeRecordsOnActivationDate();
}

main();


