const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { UserModel } = require('../models/user.model');
const { IncomeModel } = require('../models/income.model');
const { CommissionIncome } = require('../models/commission.model');
const { TransactionModel } = require('../models/transaction.model');

// Level Income Percentages (same as in levelIncome.calculation.js)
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

// Get level percentage (same as in roi.controller.js)
// roi.controller.js returns percentage as whole number (20, 15, etc.)
// Calculation: (roiAmount * percent) / 100
const getLevelPercent = (level) => {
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
};

async function verifyGroupTradingProfit() {
    try {
        await mongoose.connect(process.env.DATABASE_URL);
        console.log('✅ Connected to database\n');

        console.log('🔍 VERIFYING GROUP TRADING PROFIT DISTRIBUTION\n');
        console.log('='.repeat(80));

        // Step 1: Get all users who have Trading Profit Income
        console.log('\n📊 Step 1: Finding all users with Trading Profit Income...');
        const usersWithTradingProfit = await CommissionIncome.aggregate([
            {
                $match: {
                    type: "Trading Profit Income",
                    status: "Completed"
                }
            },
            {
                $group: {
                    _id: "$user",
                    totalTradingProfit: { $sum: "$income" },
                    records: { $push: "$$ROOT" }
                }
            }
        ]);

        console.log(`✅ Found ${usersWithTradingProfit.length} users with Trading Profit Income\n`);

        if (usersWithTradingProfit.length === 0) {
            console.log('⚠️  No users with Trading Profit found. Cannot verify Level Income distribution.');
            return;
        }

        let totalIssues = 0;
        let totalVerified = 0;
        let totalMissing = 0;
        let totalIncorrect = 0;

        // Step 2: For each user with Trading Profit, verify their uplines received Level Income
        for (const userData of usersWithTradingProfit) {
            const userId = userData._id;
            const totalTradingProfit = userData.totalTradingProfit;
            const records = userData.records;

            // Get user details
            const user = await UserModel.findById(userId).populate('sponsor');
            if (!user) {
                console.log(`\n❌ User ${userId} not found`);
                totalIssues++;
                continue;
            }

            console.log(`\n${'='.repeat(80)}`);
            console.log(`👤 User: ${user.username} (${user.id})`);
            console.log(`💰 Total Trading Profit: $${totalTradingProfit.toFixed(2)}`);
            console.log(`📝 Trading Profit Records: ${records.length}`);

            // Group trading profit by date to check daily distribution
            const tradingProfitByDate = {};
            records.forEach(record => {
                const date = new Date(record.createdAt).toISOString().split('T')[0];
                if (!tradingProfitByDate[date]) {
                    tradingProfitByDate[date] = 0;
                }
                tradingProfitByDate[date] += Number(record.income) || 0;
            });

            console.log(`\n📅 Trading Profit by Date:`);
            Object.keys(tradingProfitByDate).sort().forEach(date => {
                console.log(`   ${date}: $${tradingProfitByDate[date].toFixed(2)}`);
            });

            // Step 3: Check upline chain and verify Level Income
            let currentUser = user;
            let level = 1;
            let hasIssues = false;

            while (currentUser && currentUser.sponsor && level <= 18) {
                const uplineId = currentUser.sponsor;
                const upline = await UserModel.findById(uplineId).populate('partners');
                
                if (!upline) {
                    console.log(`\n   ⚠️  Level ${level}: Upline not found (ID: ${uplineId})`);
                    break;
                }

                // Check if upline should receive Level Income
                const shouldReceive = 
                    upline.active.isActive && 
                    !upline.active.isBlocked && 
                    (upline.investment || 0) >= 50;

                // Calculate max unlocked levels
                const activeDirects = upline.partners.filter(p => p.active?.isActive).length;
                const unlockedDirects = Math.min(activeDirects, 9);
                const maxUnlockedLevel = unlockedDirects * 2;
                const isLevelUnlocked = level <= maxUnlockedLevel;

                // Check if downline has Trading Profit (required for Level Income)
                const downlineHasTradingProfit = records.length > 0;

                const shouldGetLevelIncome = shouldReceive && isLevelUnlocked && downlineHasTradingProfit;
                const expectedPercentage = getLevelPercent(level); // Returns as whole number (20, 15, etc.)
                // Calculation matches roi.controller.js: (roiAmount * percent) / 100
                const expectedAmount = (totalTradingProfit * expectedPercentage) / 100;

                // Get actual Level Income records for this upline from this downline
                const actualLevelIncome = await CommissionIncome.find({
                    user: uplineId,
                    fromUser: userId,
                    type: "Level Income",
                    status: "Completed"
                });

                const actualTotal = actualLevelIncome.reduce((sum, record) => sum + (Number(record.income) || 0), 0);

                // Verify
                if (shouldGetLevelIncome) {
                    if (actualLevelIncome.length === 0) {
                        console.log(`\n   ❌ Level ${level}: ${upline.username} (${upline.id})`);
                        console.log(`      Expected: $${expectedAmount.toFixed(2)} (${expectedPercentage}%)`);
                        console.log(`      Actual: MISSING ❌`);
                        console.log(`      Status: Active=${upline.active.isActive}, Blocked=${upline.active.isBlocked}, Investment=$${upline.investment || 0}`);
                        console.log(`      Active Directs: ${activeDirects}, Max Unlocked: ${maxUnlockedLevel}`);
                        hasIssues = true;
                        totalMissing++;
                    } else {
                        // Check if amount is correct (with tolerance for rounding)
                        const difference = Math.abs(actualTotal - expectedAmount);
                        const tolerance = 0.01; // $0.01 tolerance

                        if (difference > tolerance) {
                            console.log(`\n   ⚠️  Level ${level}: ${upline.username} (${upline.id})`);
                            console.log(`      Expected: $${expectedAmount.toFixed(2)} (${expectedPercentage}%)`);
                            console.log(`      Actual: $${actualTotal.toFixed(2)} (${actualLevelIncome.length} records)`);
                            console.log(`      Difference: $${difference.toFixed(2)} ⚠️`);
                            hasIssues = true;
                            totalIncorrect++;
                        } else {
                            console.log(`\n   ✅ Level ${level}: ${upline.username} (${upline.id})`);
                            console.log(`      Amount: $${actualTotal.toFixed(2)} (${expectedPercentage}%)`);
                            console.log(`      Records: ${actualLevelIncome.length}`);
                            totalVerified++;
                        }

                        // Check individual records
                        if (actualLevelIncome.length > 0) {
                            console.log(`      Records Details:`);
                            actualLevelIncome.forEach((record, idx) => {
                                const recordDate = new Date(record.createdAt).toISOString().split('T')[0];
                                const recordPercentage = ((Number(record.income) / Number(record.amount)) * 100).toFixed(2);
                                console.log(`         ${idx + 1}. $${Number(record.income).toFixed(2)} from $${Number(record.amount).toFixed(2)} (${recordPercentage}%) on ${recordDate}`);
                            });
                        }
                    }
                } else {
                    // Should not receive Level Income - verify no records exist
                    if (actualLevelIncome.length > 0) {
                        console.log(`\n   ⚠️  Level ${level}: ${upline.username} (${upline.id})`);
                        console.log(`      Should NOT receive Level Income but has ${actualLevelIncome.length} records`);
                        console.log(`      Status: Active=${upline.active.isActive}, Blocked=${upline.active.isBlocked}, Investment=$${upline.investment || 0}`);
                        console.log(`      Active Directs: ${activeDirects}, Max Unlocked: ${maxUnlockedLevel}, Level: ${level}`);
                        hasIssues = true;
                        totalIncorrect++;
                    } else {
                        let reason = '';
                        if (!upline.active.isActive) reason = 'Not Active';
                        else if (upline.active.isBlocked) reason = 'Blocked';
                        else if ((upline.investment || 0) < 50) reason = `Investment < $50 ($${upline.investment || 0})`;
                        else if (!isLevelUnlocked) reason = `Level not unlocked (${activeDirects} directs = ${maxUnlockedLevel} max levels)`;
                        else if (!downlineHasTradingProfit) reason = 'Downline has no Trading Profit';
                        
                        console.log(`\n   ⏭️  Level ${level}: ${upline.username} (${upline.id}) - Skipped (${reason})`);
                    }
                }

                // Move to next level
                currentUser = upline;
                level++;
            }

            if (hasIssues) {
                totalIssues++;
            }
        }

        // Step 4: Summary
        console.log(`\n${'='.repeat(80)}`);
        console.log(`\n📊 VERIFICATION SUMMARY`);
        console.log(`${'='.repeat(80)}`);
        console.log(`✅ Correctly Distributed: ${totalVerified}`);
        console.log(`❌ Missing Level Income: ${totalMissing}`);
        console.log(`⚠️  Incorrect Amounts: ${totalIncorrect}`);
        console.log(`📝 Users with Issues: ${totalIssues} out of ${usersWithTradingProfit.length}`);
        console.log(`\n${totalIssues === 0 ? '✅ All distributions are correct!' : '⚠️  Some issues found. Please review above.'}`);

        // Step 5: Check for orphaned Level Income records (records without corresponding Trading Profit)
        console.log(`\n${'='.repeat(80)}`);
        console.log(`\n🔍 Checking for orphaned Level Income records...`);
        
        const allLevelIncome = await CommissionIncome.find({
            type: "Level Income",
            status: "Completed"
        });

        let orphanedCount = 0;
        for (const levelIncome of allLevelIncome) {
            const fromUser = levelIncome.fromUser;
            const tradingProfit = await CommissionIncome.findOne({
                user: fromUser,
                type: "Trading Profit Income",
                status: "Completed"
            });

            if (!tradingProfit) {
                orphanedCount++;
                if (orphanedCount <= 5) { // Show first 5 examples
                    console.log(`\n   ⚠️  Orphaned Level Income: Record ${levelIncome.id}`);
                    console.log(`      From User: ${fromUser}, To User: ${levelIncome.user}`);
                    console.log(`      Amount: $${levelIncome.income}, Level: ${levelIncome.level}`);
                    console.log(`      No Trading Profit found for fromUser`);
                }
            }
        }

        if (orphanedCount > 0) {
            console.log(`\n   ⚠️  Total orphaned Level Income records: ${orphanedCount}`);
        } else {
            console.log(`\n   ✅ No orphaned Level Income records found`);
        }

        console.log(`\n${'='.repeat(80)}`);
        console.log(`\n✅ Verification completed!\n`);

    } catch (error) {
        console.error('❌ Error in verification:', error);
    } finally {
        await mongoose.disconnect();
        console.log('🔌 Disconnected from database');
    }
}

// Run verification
if (require.main === module) {
    const userId = process.argv[2];
    if (userId) {
        console.log(`\n🔍 Verifying for specific user: ${userId}\n`);
        // You can modify the function to accept userId parameter for specific user verification
    }
    verifyGroupTradingProfit();
}

module.exports = { verifyGroupTradingProfit };

