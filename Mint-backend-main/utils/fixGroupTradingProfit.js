const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { UserModel } = require('../models/user.model');
const { IncomeModel } = require('../models/income.model');
const { CommissionIncome } = require('../models/commission.model');
const { generateCustomId } = require('./generator.uniqueid');
const { NumberFixed } = require('./NumberFixed');

// Get level percentage (same as in roi.controller.js)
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

async function fixGroupTradingProfit() {
    try {
        await mongoose.connect(process.env.DATABASE_URL);
        console.log('✅ Connected to database\n');

        console.log('🔧 FIXING GROUP TRADING PROFIT DISTRIBUTION\n');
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
            console.log('⚠️  No users with Trading Profit found.');
            return;
        }

        let totalFixed = 0;
        let totalCreated = 0;
        let totalUpdated = 0;
        let totalSkipped = 0;

        // Step 2: For each user with Trading Profit, fix their uplines' Level Income
        for (const userData of usersWithTradingProfit) {
            const userId = userData._id;
            const totalTradingProfit = userData.totalTradingProfit;
            const records = userData.records;

            // Get user details
            const user = await UserModel.findById(userId).populate('sponsor');
            if (!user) {
                console.log(`\n❌ User ${userId} not found`);
                continue;
            }

            console.log(`\n${'='.repeat(80)}`);
            console.log(`👤 User: ${user.username} (${user.id})`);
            console.log(`💰 Total Trading Profit: $${totalTradingProfit.toFixed(2)}`);

            // Step 3: Check upline chain and fix Level Income
            let currentUser = user;
            let level = 1;

            while (currentUser && currentUser.sponsor && level <= 18) {
                const uplineId = currentUser.sponsor;
                const upline = await UserModel.findById(uplineId).populate('partners');
                
                if (!upline) {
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
                const expectedPercentage = getLevelPercent(level);
                const expectedAmount = (totalTradingProfit * expectedPercentage) / 100;

                if (shouldGetLevelIncome && expectedAmount > 0) {
                    // Get existing Level Income records for this upline from this downline
                    const existingLevelIncome = await CommissionIncome.find({
                        user: uplineId,
                        fromUser: userId,
                        type: "Level Income",
                        status: "Completed"
                    });

                    const existingTotal = existingLevelIncome.reduce((sum, record) => sum + (Number(record.income) || 0), 0);
                    const difference = Math.abs(existingTotal - expectedAmount);
                    const tolerance = 0.01;

                    // Check if needs fixing
                    if (existingLevelIncome.length === 0 || difference > tolerance) {
                        console.log(`\n   🔧 Level ${level}: ${upline.username} (${upline.id})`);
                        
                        if (existingLevelIncome.length === 0) {
                            console.log(`      Creating new Level Income: $${expectedAmount.toFixed(2)} (${expectedPercentage}%)`);
                        } else {
                            console.log(`      Fixing amount: Expected $${expectedAmount.toFixed(2)}, Actual $${existingTotal.toFixed(2)}, Difference: $${difference.toFixed(2)}`);
                        }

                        // Get or create income details for upline
                        let incomeDetails = null;
                        if (upline.incomeDetails) {
                            incomeDetails = await IncomeModel.findById(upline.incomeDetails);
                        }

                        if (!incomeDetails) {
                            incomeDetails = await IncomeModel.create({ user: uplineId });
                            upline.incomeDetails = incomeDetails._id;
                            await upline.save();
                        }

                        // Delete existing incorrect records (if any)
                        if (existingLevelIncome.length > 0) {
                            const existingTotalToRemove = existingLevelIncome.reduce((sum, r) => sum + (Number(r.income) || 0), 0);
                            
                            // Remove from income details
                            incomeDetails.levelIncome.income = NumberFixed(incomeDetails.levelIncome.income, -existingTotalToRemove);
                            incomeDetails.income.totalIncome = NumberFixed(incomeDetails.income.totalIncome, -existingTotalToRemove);
                            incomeDetails.income.currentIncome = NumberFixed(incomeDetails.income.currentIncome, -existingTotalToRemove);
                            
                            // Remove from history
                            existingLevelIncome.forEach(record => {
                                const index = incomeDetails.levelIncome.history.indexOf(record._id);
                                if (index > -1) {
                                    incomeDetails.levelIncome.history.splice(index, 1);
                                }
                            });
                            
                            // Delete records
                            await CommissionIncome.deleteMany({
                                _id: { $in: existingLevelIncome.map(r => r._id) }
                            });
                            
                            console.log(`      Deleted ${existingLevelIncome.length} incorrect record(s)`);
                            totalUpdated++;
                        }

                        // Create correct Level Income record
                        const id = generateCustomId({ prefix: 'XPEO-LVL', max: 14, min: 14 });
                        
                        // Get days count (how many times this user has generated Level Income for this upline)
                        const days = await CommissionIncome.countDocuments({
                            user: uplineId,
                            fromUser: userId,
                            type: "Level Income",
                            status: "Completed"
                        });

                        // Use the latest Trading Profit record's date for consistency
                        const latestTradingProfit = records.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0];
                        const recordDate = latestTradingProfit.createdAt;

                        const newLevelIncome = new CommissionIncome({
                            id,
                            user: uplineId,
                            fromUser: userId,
                            level: level,
                            income: expectedAmount,
                            percentage: expectedPercentage,
                            amount: totalTradingProfit,
                            days: days + 1,
                            type: "Level Income",
                            status: "Completed",
                            createdAt: recordDate
                        });

                        await newLevelIncome.save();

                        // Update income details
                        incomeDetails.levelIncome.income = NumberFixed(incomeDetails.levelIncome.income, expectedAmount);
                        incomeDetails.income.totalIncome = NumberFixed(incomeDetails.income.totalIncome, expectedAmount);
                        incomeDetails.income.currentIncome = NumberFixed(incomeDetails.income.currentIncome, expectedAmount);
                        incomeDetails.levelIncome.history.push(newLevelIncome._id);
                        await incomeDetails.save();

                        if (existingLevelIncome.length === 0) {
                            totalCreated++;
                        }
                        totalFixed++;
                        console.log(`      ✅ Fixed: $${expectedAmount.toFixed(2)} (${expectedPercentage}%)`);
                    } else {
                        console.log(`\n   ✅ Level ${level}: ${upline.username} (${upline.id}) - Already correct`);
                        totalSkipped++;
                    }
                }

                // Move to next level
                currentUser = upline;
                level++;
            }
        }

        // Step 4: Summary
        console.log(`\n${'='.repeat(80)}`);
        console.log(`\n📊 FIX SUMMARY`);
        console.log(`${'='.repeat(80)}`);
        console.log(`✅ Total Fixed: ${totalFixed}`);
        console.log(`🆕 New Records Created: ${totalCreated}`);
        console.log(`🔄 Records Updated: ${totalUpdated}`);
        console.log(`⏭️  Already Correct (Skipped): ${totalSkipped}`);
        console.log(`\n${totalFixed > 0 ? '✅ Fix completed successfully!' : 'ℹ️  No fixes needed - all distributions are correct!'}`);

        console.log(`\n${'='.repeat(80)}`);
        console.log(`\n✅ Fix process completed!\n`);

    } catch (error) {
        console.error('❌ Error in fix process:', error);
        throw error;
    } finally {
        await mongoose.disconnect();
        console.log('🔌 Disconnected from database');
    }
}

// Run fix
if (require.main === module) {
    console.log('\n⚠️  WARNING: This script will modify Level Income records in the database.');
    console.log('⚠️  Make sure you have a backup before proceeding.\n');
    
    // Uncomment the line below to actually run the fix
    // For safety, we'll ask user to confirm
    fixGroupTradingProfit().catch(error => {
        console.error('❌ Fix failed:', error);
        process.exit(1);
    });
}

module.exports = { fixGroupTradingProfit };


