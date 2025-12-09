const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { UserModel } = require('../models/user.model');
const { IncomeModel } = require('../models/income.model');
const { CommissionIncome } = require('../models/commission.model');
const { generateCustomId } = require('./generator.uniqueid');
const { NumberFixed } = require('./NumberFixed');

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
    const istOffset = 5.5 * 60 * 60 * 1000;
    return new Date(d.getTime() - istOffset);
};

const getEndOfDayIST = (date) => {
    const d = new Date(date);
    d.setUTCHours(23, 59, 59, 999);
    const istOffset = 5.5 * 60 * 60 * 1000;
    return new Date(d.getTime() - istOffset);
};

// Delete duplicate level income records for 17 November
const deleteDuplicateLevelIncomeFor17Nov = async () => {
    try {
        console.log('\n🗑️  Analyzing and deleting duplicate Level Income records for 17 November 2025...\n');
        
        const date17Nov = new Date('2025-11-17');
        const startOfDay = getStartOfDayIST(date17Nov);
        const endOfDay = getEndOfDayIST(date17Nov);
        
        // Get all level income records for 17 November
        const allRecords = await CommissionIncome.find({
            type: "Level Income",
            status: "Completed",
            createdAt: { $gte: startOfDay, $lte: endOfDay }
        }).populate('user fromUser').lean();
        
        console.log(`📊 Found ${allRecords.length} total Level Income records for 17 November 2025\n`);
        
        if (allRecords.length === 0) {
            console.log('✅ No records found for 17 November 2025\n');
            return { deleted: 0, updated: 0 };
        }
        
        // Group by user, fromUser, and level to find duplicates
        const recordsMap = new Map();
        const duplicates = [];
        
        allRecords.forEach(record => {
            const key = `${record.user._id.toString()}_${record.fromUser._id.toString()}_${record.level}`;
            
            if (!recordsMap.has(key)) {
                recordsMap.set(key, []);
            }
            recordsMap.get(key).push(record);
        });
        
        // Find duplicates (more than 1 record for same user-fromUser-level combination)
        for (const [key, records] of recordsMap.entries()) {
            if (records.length > 1) {
                // Sort by createdAt to keep the latest one
                records.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
                
                // Keep the first (latest) record, mark others as duplicates
                const toKeep = records[0];
                const toDelete = records.slice(1);
                
                duplicates.push({
                    key,
                    keep: toKeep,
                    delete: toDelete
                });
                
                console.log(`⚠️  Found ${records.length} records for User: ${records[0].user.username || records[0].user._id}, FromUser: ${records[0].fromUser.username || records[0].fromUser._id}, Level: ${records[0].level}`);
                console.log(`   Keeping: ${toKeep._id} (Created: ${toKeep.createdAt})`);
                toDelete.forEach(r => {
                    console.log(`   Deleting: ${r._id} (Created: ${r.createdAt})`);
                });
            }
        }
        
        if (duplicates.length === 0) {
            console.log('✅ No duplicates found for 17 November 2025\n');
            return { deleted: 0, updated: 0 };
        }
        
        console.log(`\n📊 Found ${duplicates.length} duplicate groups\n`);
        
        // Delete duplicates and update income details
        let totalDeleted = 0;
        const recordsToDelete = [];
        
        for (const dup of duplicates) {
            for (const record of dup.delete) {
                recordsToDelete.push(record._id);
                
                // Update income details for the user
                const user = await UserModel.findById(record.user._id);
                if (user && user.incomeDetails) {
                    const incomeDetails = await IncomeModel.findById(user.incomeDetails);
                    if (incomeDetails) {
                        const incomeAmount = Number(record.income) || 0;
                        incomeDetails.income.currentIncome = NumberFixed(incomeDetails.income.currentIncome, -incomeAmount);
                        incomeDetails.income.totalIncome = NumberFixed(incomeDetails.income.totalIncome, -incomeAmount);
                        incomeDetails.levelIncome.income = NumberFixed(incomeDetails.levelIncome.income, -incomeAmount);
                        
                        const index = incomeDetails.levelIncome.history.indexOf(record._id);
                        if (index > -1) {
                            incomeDetails.levelIncome.history.splice(index, 1);
                        }
                        
                        await incomeDetails.save();
                    }
                }
            }
            totalDeleted += dup.delete.length;
        }
        
        // Delete all duplicate records
        if (recordsToDelete.length > 0) {
            await CommissionIncome.deleteMany({
                _id: { $in: recordsToDelete }
            });
            console.log(`✅ Deleted ${totalDeleted} duplicate Level Income records for 17 November 2025\n`);
        }
        
        return { deleted: totalDeleted, updated: duplicates.length };
        
    } catch (error) {
        console.error('❌ Error deleting duplicates:', error);
        throw error;
    }
};

// Distribute Level Income for a user on 17 November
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
        // Set createdAt to 5:30 AM IST = 00:00 UTC for the target date
        const createdAtDate = new Date(targetDate);
        createdAtDate.setUTCHours(0, 0, 0, 0); // This gives us 00:00 UTC = 5:30 AM IST
        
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
                    
                    if (!existingRecord) {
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

// Main function
async function fixLevelIncomeFor17Nov() {
    try {
        console.log('🚀 Starting Level Income Fix for 17 November 2025...\n');
        
        // Connect to database
        await mongoose.connect(process.env.DATABASE_URL);
        console.log('✅ Connected to database\n');
        
        // Step 1: Delete duplicate records for 17 November
        console.log('='.repeat(80));
        console.log('STEP 1: DELETING DUPLICATE LEVEL INCOME FOR 17 NOVEMBER');
        console.log('='.repeat(80));
        const duplicateResult = await deleteDuplicateLevelIncomeFor17Nov();
        console.log(`✅ Step 1 completed: Deleted ${duplicateResult.deleted} duplicates\n`);
        
        // Step 2: Delete existing level income for 17 November and regenerate
        console.log('='.repeat(80));
        console.log('STEP 2: REGENERATING LEVEL INCOME FOR 17 NOVEMBER');
        console.log('='.repeat(80));
        
        const date17Nov = new Date('2025-11-17');
        const startOfDay = getStartOfDayIST(date17Nov);
        const endOfDay = getEndOfDayIST(date17Nov);
        
        // Delete all existing level income for 17 November
        console.log('\n🗑️  Deleting existing Level Income records for 17 November 2025...');
        const existingRecords = await CommissionIncome.find({
            type: "Level Income",
            status: "Completed",
            createdAt: { $gte: startOfDay, $lte: endOfDay }
        });
        
        if (existingRecords.length > 0) {
            // Group by user to update income details
            const recordsByUser = new Map();
            existingRecords.forEach(record => {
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
                _id: { $in: existingRecords.map(r => r._id) }
            });
            
            console.log(`   ✅ Deleted ${existingRecords.length} existing Level Income records for 17 November 2025\n`);
        } else {
            console.log(`   ℹ️  No existing Level Income records found for 17 November 2025\n`);
        }
        
        // Get users who have Trading Profit on 17 November
        console.log('📊 Getting users with Trading Profit on 17 November 2025...');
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
        
        console.log(`   📊 Found ${dailyTradingProfits.length} users with Trading Profit on 17 November 2025\n`);
        
        if (dailyTradingProfits.length === 0) {
            console.log('   ⚠️  No users with trading profit on this date, skipping...\n');
            await mongoose.disconnect();
            return;
        }
        
        // Pre-fetch user names for better logging
        const userIds = dailyTradingProfits.map(tp => tp._id);
        const userNamesMap = new Map();
        const usersForNames = await UserModel.find({ _id: { $in: userIds } }).select('_id username id').lean();
        usersForNames.forEach(u => {
            userNamesMap.set(u._id.toString(), u.username || u.id || u._id.toString());
        });
        
        // Process each user for 17 November
        console.log('🔄 Generating Level Income for each user...\n');
        const BATCH_SIZE = 5;
        let processed = 0;
        let errors = 0;
        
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
                    await distributeLevelIncomeForUserAndDate(userId, dailyProfit, date17Nov);
                    processed++;
                    console.log(`   ✅ ${progress} ${userName}: Level income generated (₹${dailyProfit.toFixed(2)} trading profit)`);
                } catch (error) {
                    errors++;
                    console.error(`   ❌ ${progress} Error processing ${userName}: ${error.message}`);
                }
                
                // Small delay to avoid conflicts
                await new Promise(resolve => setTimeout(resolve, 100));
            }
        }
        
        // Final Summary
        console.log('\n' + '='.repeat(80));
        console.log('📊 FINAL SUMMARY');
        console.log('='.repeat(80));
        console.log(`✅ 17 November Duplicates:`);
        console.log(`   - Deleted: ${duplicateResult.deleted} duplicate records`);
        console.log(`✅ 17 November Level Income:`);
        console.log(`   - Users processed: ${processed}`);
        console.log(`   - Errors: ${errors}`);
        
        // Get final count
        const finalCount = await CommissionIncome.countDocuments({
            type: "Level Income",
            status: "Completed",
            createdAt: { $gte: startOfDay, $lte: endOfDay }
        });
        console.log(`   - Total Level Income Records for 17 Nov: ${finalCount}`);
        
        console.log('\n✅ Script completed successfully!');
        await mongoose.disconnect();
        console.log('✅ Disconnected from database');
        
    } catch (error) {
        console.error('\n❌ Error in fixLevelIncomeFor17Nov:', error);
        console.error('Stack trace:', error.stack);
        await mongoose.disconnect();
        process.exit(1);
    }
}

// Run the script
if (require.main === module) {
    fixLevelIncomeFor17Nov();
}

module.exports = { fixLevelIncomeFor17Nov };



