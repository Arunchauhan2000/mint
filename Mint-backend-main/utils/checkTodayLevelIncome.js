const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { CommissionIncome } = require('../models/commission.model');
const { UserModel } = require('../models/user.model');
const { IncomeModel } = require('../models/income.model');

async function checkTodayLevelIncome() {
    try {
        await mongoose.connect(process.env.DATABASE_URL);
        console.log('✅ Connected to database\n');

        // Get today's date range in IST
        const now = new Date();
        const istOffset = 5.5 * 60 * 60 * 1000; // IST is UTC+5:30
        const istNow = new Date(now.getTime() + istOffset);
        
        // Get date components in IST
        const year = istNow.getUTCFullYear();
        const month = istNow.getUTCMonth();
        const day = istNow.getUTCDate();
        
        // Create date range for today (5:30 AM IST = 00:00 UTC to 5:29 AM IST next day = 23:59 UTC)
        const startOfToday = new Date(Date.UTC(year, month, day, 0, 0, 0, 0));
        const endOfToday = new Date(Date.UTC(year, month, day, 23, 59, 59, 999));

        console.log('🔍 Checking Level Income for today...');
        console.log(`   Date range: ${startOfToday.toISOString()} to ${endOfToday.toISOString()}\n`);

        // Step 1: Check Trading Profit records for today
        const todayTradingProfits = await CommissionIncome.find({
            type: "Trading Profit Income",
            status: "Completed",
            createdAt: { $gte: startOfToday, $lte: endOfToday }
        }).populate('user', 'username id investment active');

        console.log(`📊 Step 1: Trading Profit Records`);
        console.log(`   Found ${todayTradingProfits.length} Trading Profit records for today\n`);

        if (todayTradingProfits.length === 0) {
            console.log('⚠️  No Trading Profit records found for today.');
            console.log('   Reason: Trading Profit has not been generated yet today.\n');
            await mongoose.disconnect();
            return;
        }

        // Step 2: Check Level Income records for today
        const todayLevelIncomes = await CommissionIncome.find({
            type: "Level Income",
            status: "Completed",
            createdAt: { $gte: startOfToday, $lte: endOfToday }
        }).populate('user', 'username id').populate('fromUser', 'username id');

        console.log(`📊 Step 2: Level Income Records`);
        console.log(`   Found ${todayLevelIncomes.length} Level Income records for today\n`);

        // Step 3: Group trading profits by user
        const tradingProfitByUser = new Map();
        for (const tp of todayTradingProfits) {
            const userId = tp.user._id.toString();
            if (!tradingProfitByUser.has(userId)) {
                tradingProfitByUser.set(userId, {
                    user: tp.user,
                    totalProfit: 0,
                    records: []
                });
            }
            const userData = tradingProfitByUser.get(userId);
            userData.totalProfit += tp.income;
            userData.records.push(tp);
        }

        // Step 4: Group level incomes by fromUser (who generated the trading profit)
        const levelIncomeByFromUser = new Map();
        for (const li of todayLevelIncomes) {
            const fromUserId = li.fromUser?._id?.toString();
            if (fromUserId) {
                if (!levelIncomeByFromUser.has(fromUserId)) {
                    levelIncomeByFromUser.set(fromUserId, []);
                }
                levelIncomeByFromUser.get(fromUserId).push(li);
            }
        }

        // Step 5: Analyze which users have trading profit but no level income
        console.log('📊 Step 3: Analysis - Users with Trading Profit but NO Level Income\n');
        console.log('='.repeat(80));

        let usersWithProfitButNoLevelIncome = 0;
        const issues = [];

        for (const [userId, userData] of tradingProfitByUser.entries()) {
            const hasLevelIncome = levelIncomeByFromUser.has(userId);
            
            if (!hasLevelIncome) {
                usersWithProfitButNoLevelIncome++;
                const user = userData.user;
                
                console.log(`\n❌ User: ${user.username || user.id} (ID: ${user.id})`);
                console.log(`   Trading Profit: ₹${userData.totalProfit.toFixed(2)}`);
                console.log(`   Investment: ₹${user.investment || 0}`);
                console.log(`   Status: ${user.active?.isActive ? 'Active' : 'Inactive'}`);
                
                // Find reasons why level income wasn't generated
                const reasons = [];
                
                // Check if user has sponsor
                const userWithSponsor = await UserModel.findById(user._id).populate('sponsor');
                if (!userWithSponsor || !userWithSponsor.sponsor) {
                    reasons.push('❌ No sponsor/upline found');
                } else {
                    // Check upline chain
                    let currentUser = userWithSponsor;
                    let level = 1;
                    let foundValidUpline = false;
                    
                    while (currentUser && currentUser.sponsor && level <= 18) {
                        const upline = await UserModel.findById(currentUser.sponsor).populate('partners');
                        
                        if (!upline) {
                            reasons.push(`❌ Level ${level}: Upline not found`);
                            break;
                        }
                        
                        // Check if upline is active
                        if (upline.active?.isBlocked || !upline.active?.isActive) {
                            reasons.push(`⚠️  Level ${level}: Upline ${upline.username || upline.id} is inactive/blocked`);
                            currentUser = upline;
                            level++;
                            continue;
                        }
                        
                        // Check investment requirement
                        if (upline.investment < 50) {
                            reasons.push(`⚠️  Level ${level}: Upline ${upline.username || upline.id} has investment ₹${upline.investment} < ₹50`);
                            currentUser = upline;
                            level++;
                            continue;
                        }
                        
                        // Check active directs for level unlock
                        const activeDirects = upline.partners?.filter(p => p.active?.isActive).length || 0;
                        const unlockedDirects = Math.min(activeDirects, 9);
                        const maxLevels = unlockedDirects * 2;
                        
                        if (level > maxLevels) {
                            reasons.push(`⚠️  Level ${level}: Upline ${upline.username || upline.id} has only ${unlockedDirects} active directs (max level: ${maxLevels})`);
                            currentUser = upline;
                            level++;
                            continue;
                        }
                        
                        // Check 5x limit
                        const incomeDetails = await IncomeModel.findById(upline.incomeDetails);
                        if (incomeDetails) {
                            const totalInvestment = upline.investment || 0;
                            const maxOverallIncome = totalInvestment * 5;
                            const currentTotalIncome = incomeDetails.income.totalIncome || 0;
                            
                            if (currentTotalIncome >= maxOverallIncome) {
                                reasons.push(`⚠️  Level ${level}: Upline ${upline.username || upline.id} reached 5X limit (Income: ₹${currentTotalIncome.toFixed(2)} / Limit: ₹${maxOverallIncome.toFixed(2)})`);
                                currentUser = upline;
                                level++;
                                continue;
                            }
                        }
                        
                        // Found at least one valid upline
                        foundValidUpline = true;
                        reasons.push(`✅ Level ${level}: Upline ${upline.username || upline.id} is valid (should receive level income)`);
                        
                        // Check if level income record exists for this upline
                        const existingLevelIncome = await CommissionIncome.findOne({
                            user: upline._id,
                            fromUser: user._id,
                            type: "Level Income",
                            createdAt: { $gte: startOfToday, $lte: endOfToday }
                        });
                        
                        if (!existingLevelIncome) {
                            reasons.push(`   ⚠️  BUT: Level Income record NOT FOUND for this upline!`);
                        }
                        
                        currentUser = upline;
                        level++;
                        
                        // Only check first few levels to avoid too much output
                        if (level > 5) break;
                    }
                    
                    if (!foundValidUpline && reasons.length === 0) {
                        reasons.push('❌ No valid uplines found in sponsor chain');
                    }
                }
                
                if (reasons.length > 0) {
                    console.log(`   Reasons:`);
                    reasons.forEach(reason => console.log(`   ${reason}`));
                }
                
                issues.push({
                    user: user.username || user.id,
                    userId: user.id,
                    tradingProfit: userData.totalProfit,
                    reasons: reasons
                });
            }
        }

        console.log('\n' + '='.repeat(80));
        console.log(`\n📈 Summary:`);
        console.log(`   Total Trading Profit records: ${todayTradingProfits.length}`);
        console.log(`   Total Level Income records: ${todayLevelIncomes.length}`);
        console.log(`   Users with Trading Profit: ${tradingProfitByUser.size}`);
        console.log(`   Users with Trading Profit but NO Level Income: ${usersWithProfitButNoLevelIncome}`);
        
        if (usersWithProfitButNoLevelIncome === 0) {
            console.log(`\n✅ All users with Trading Profit have Level Income generated!`);
        } else {
            console.log(`\n⚠️  ${usersWithProfitButNoLevelIncome} user(s) have Trading Profit but NO Level Income generated.`);
            console.log(`   Check reasons above for details.`);
        }

        // Step 6: Show users who DO have level income
        if (levelIncomeByFromUser.size > 0) {
            console.log(`\n✅ Users with Level Income generated:`);
            for (const [fromUserId, levelIncomes] of levelIncomeByFromUser.entries()) {
                const userData = tradingProfitByUser.get(fromUserId);
                if (userData) {
                    console.log(`   - ${userData.user.username || userData.user.id}: ${levelIncomes.length} level income record(s)`);
                }
            }
        }

        console.log('\n' + '='.repeat(80));

        await mongoose.disconnect();
        console.log('\n✅ Check completed!');
    } catch (error) {
        console.error('❌ Error:', error);
        await mongoose.disconnect();
        process.exit(1);
    }
}

// Run the script
checkTodayLevelIncome();

