const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const { UserModel } = require('../models/user.model');
const { IncomeModel } = require('../models/income.model');
const { CommissionIncome } = require('../models/commission.model');
const { generateCustomId } = require('./generator.uniqueid');
const { NumberFixed } = require('./NumberFixed');
const { distributeGenerationROI } = require('../controllers/roi.controller');

// Level percentages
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

// Get daily trading profit for a user on a specific date
const getDailyTradingProfit = async (userId, targetDate) => {
    const startOfDay = getStartOfDayIST(targetDate);
    const endOfDay = getEndOfDayIST(targetDate);
    
    const dailyProfits = await CommissionIncome.find({
        user: userId,
        type: "Trading Profit Income",
        status: "Completed",
        createdAt: { $gte: startOfDay, $lte: endOfDay }
    });
    
    return dailyProfits.reduce((sum, record) => sum + (Number(record.income) || 0), 0);
};

// Process Level Income for a specific date
const processLevelIncomeForDate = async (targetDate) => {
    try {
        const dateStr = targetDate.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' });
        console.log(`\n📅 Processing Level Income for date: ${dateStr}...`);
        
        // Get all users who have Trading Profit on this date
        const startOfDay = getStartOfDayIST(targetDate);
        const endOfDay = getEndOfDayIST(targetDate);
        
        const tradingProfits = await CommissionIncome.aggregate([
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
        
        console.log(`   📊 Found ${tradingProfits.length} users with Trading Profit on this date`);
        
        if (tradingProfits.length === 0) {
            console.log(`   ⏭️  No users with trading profit on this date, skipping...`);
            return { processed: 0, errors: 0, errorList: [] };
        }
        
        let processed = 0;
        let errors = 0;
        const errorList = [];
        
        // Process in batches to avoid overload
        const BATCH_SIZE = 5;
        for (let i = 0; i < tradingProfits.length; i += BATCH_SIZE) {
            const batch = tradingProfits.slice(i, i + BATCH_SIZE);
            const batchNumber = Math.floor(i / BATCH_SIZE) + 1;
            const totalBatches = Math.ceil(tradingProfits.length / BATCH_SIZE);
            
            console.log(`   📦 Processing batch ${batchNumber}/${totalBatches} (${batch.length} users)...`);
            
            for (const userData of batch) {
                try {
                    const userId = userData._id;
                    const dailyProfit = userData.dailyTradingProfit;
                    
                    // First, delete any existing level income records for this date
                    await deleteExistingLevelIncomeForDate(userId, targetDate);
                    
                    // Manually distribute level income for this specific date
                    await distributeLevelIncomeForUserAndDate(userId, dailyProfit, targetDate);
                    processed++;
                } catch (error) {
                    errors++;
                    errorList.push({ userId: userData._id, error: error.message });
                    console.error(`   ❌ Error processing user ${userData._id}: ${error.message}`);
                }
                
                // Small delay to avoid conflicts
                await new Promise(resolve => setTimeout(resolve, 100));
            }
        }
        
        console.log(`   ✅ Date ${dateStr} completed: ${processed} processed, ${errors} errors`);
        return { processed, errors, errorList };
    } catch (error) {
        console.error(`❌ Error processing date ${targetDate}:`, error.message);
        return { processed: 0, errors: 1, errorList: [{ error: error.message }] };
    }
};

// Distribute Level Income for a user on a specific date
const distributeLevelIncomeForUserAndDate = async (userId, dailyTradingProfit, targetDate) => {
    try {
        let currentUser = await UserModel.findById(userId).populate("sponsor");
        let level = 1;
        
        if (dailyTradingProfit <= 0) {
            return;
        }
        
        const startOfDay = getStartOfDayIST(targetDate);
        const createdAtDate = new Date(startOfDay);
        createdAtDate.setUTCHours(5, 30, 0, 0); // 5:30 AM IST
        
        while (currentUser && level <= 18) {
            const upline = await UserModel.findById(currentUser.sponsor).populate("partners");
            if (!upline) break;
            if (upline.active.isBlocked || !upline.active.isActive) {
                currentUser = upline;
                level++;
                continue;
            }
            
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
                // Check if downline user has trading profit
                const downlineUserTradingProfit = await CommissionIncome.findOne({
                    user: currentUser._id,
                    type: "Trading Profit Income",
                    status: "Completed"
                });
                
                if (!downlineUserTradingProfit) {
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
                    
                    // Delete any existing records for this user-fromUser-level combination on the target date
                    const endOfDay = getEndOfDayIST(targetDate);
                    const existingRecords = await CommissionIncome.find({
                        user: upline._id,
                        fromUser: userId,
                        level: level,
                        type: "Level Income",
                        status: "Completed",
                        createdAt: { $gte: startOfDay, $lte: endOfDay }
                    });
                    
                    if (existingRecords.length > 0) {
                        // Delete old records and update income
                        const totalOldIncome = existingRecords.reduce((sum, r) => sum + (Number(r.income) || 0), 0);
                        if (totalOldIncome > 0) {
                            income.income.currentIncome = NumberFixed(income.income.currentIncome, -totalOldIncome);
                            income.income.totalIncome = NumberFixed(income.income.totalIncome, -totalOldIncome);
                            income.levelIncome.income = NumberFixed(income.levelIncome.income, -totalOldIncome);
                            
                            existingRecords.forEach(record => {
                                const index = income.levelIncome.history.indexOf(record._id);
                                if (index > -1) {
                                    income.levelIncome.history.splice(index, 1);
                                }
                            });
                            
                            await income.save();
                        }
                        
                        await CommissionIncome.deleteMany({
                            _id: { $in: existingRecords.map(r => r._id) }
                        });
                    }
                    
                    // Always create a new record for the target date
                    {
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

// Delete ALL level income records for a specific date (for all users)
const deleteAllLevelIncomeForDate = async (targetDate) => {
    try {
        const targetDateObj = new Date(targetDate);
        const targetYear = targetDateObj.getFullYear();
        const targetMonth = String(targetDateObj.getMonth() + 1).padStart(2, '0');
        const targetDay = String(targetDateObj.getDate()).padStart(2, '0');
        const targetDateKey = `${targetYear}-${targetMonth}-${targetDay}`;
        
        // Get all level income records for the target date using date range
        const startOfDay = getStartOfDayIST(targetDate);
        const endOfDay = getEndOfDayIST(targetDate);
        
        // Use MongoDB query with date range (more reliable)
        const recordsToDelete = await CommissionIncome.find({
            type: "Level Income",
            status: "Completed",
            createdAt: { $gte: startOfDay, $lte: endOfDay }
        });
        
        // Also check records that might have different timestamps but same IST date
        const allRecords = await CommissionIncome.find({
            type: "Level Income",
            status: "Completed"
        });
        
        const additionalRecords = allRecords.filter(record => {
            const recordDate = new Date(record.createdAt);
            const istOffset = 5.5 * 60 * 60 * 1000;
            const recordISTDate = new Date(recordDate.getTime() + istOffset);
            const recordYear = recordISTDate.getUTCFullYear();
            const recordMonth = String(recordISTDate.getUTCMonth() + 1).padStart(2, '0');
            const recordDay = String(recordISTDate.getUTCDate()).padStart(2, '0');
            const recordDateKey = `${recordYear}-${recordMonth}-${recordDay}`;
            return recordDateKey === targetDateKey;
        });
        
        // Combine and deduplicate
        const allRecordsToDelete = [...recordsToDelete];
        additionalRecords.forEach(record => {
            if (!allRecordsToDelete.find(r => r._id.toString() === record._id.toString())) {
                allRecordsToDelete.push(record);
            }
        });
        
        const finalRecordsToDelete = allRecordsToDelete;
        
        if (finalRecordsToDelete.length > 0) {
            console.log(`   🗑️  Found ${finalRecordsToDelete.length} records to delete for ${targetDateKey}`);
            
            // Group by user to update income details
            const recordsByUser = new Map();
            finalRecordsToDelete.forEach(record => {
                const userId = record.user.toString();
                if (!recordsByUser.has(userId)) {
                    recordsByUser.set(userId, []);
                }
                recordsByUser.get(userId).push(record);
            });
            
            // Update income details for each user
            for (const [userId, userRecords] of recordsByUser.entries()) {
                const totalIncome = userRecords.reduce((sum, r) => sum + (Number(r.income) || 0), 0);
                
                if (totalIncome > 0) {
                    const user = await UserModel.findById(userId);
                    if (user && user.incomeDetails) {
                        const incomeDetails = await IncomeModel.findById(user.incomeDetails);
                        if (incomeDetails) {
                            incomeDetails.income.currentIncome = NumberFixed(incomeDetails.income.currentIncome, -totalIncome);
                            incomeDetails.income.totalIncome = NumberFixed(incomeDetails.income.totalIncome, -totalIncome);
                            incomeDetails.levelIncome.income = NumberFixed(incomeDetails.levelIncome.income, -totalIncome);
                            
                            userRecords.forEach(record => {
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
                _id: { $in: finalRecordsToDelete.map(r => r._id) }
            });
            
            console.log(`   ✅ Deleted ${finalRecordsToDelete.length} records for ${targetDateKey}`);
        } else {
            console.log(`   ℹ️  No records found for ${targetDateKey}`);
        }
    } catch (error) {
        console.error(`   ❌ Error deleting records for date ${targetDate}: ${error.message}`);
    }
};

// Delete existing level income records for a specific date and user
const deleteExistingLevelIncomeForDate = async (userId, targetDate) => {
    try {
        // Get all level income records for this user
        const allLevelIncomeRecords = await CommissionIncome.find({
            user: userId,
            type: "Level Income",
            status: "Completed"
        });
        
        // Filter to only records on the exact target date (IST)
        const targetDateObj = new Date(targetDate);
        const targetYear = targetDateObj.getFullYear();
        const targetMonth = String(targetDateObj.getMonth() + 1).padStart(2, '0');
        const targetDay = String(targetDateObj.getDate()).padStart(2, '0');
        const targetDateKey = `${targetYear}-${targetMonth}-${targetDay}`;
        
        const recordsToDelete = allLevelIncomeRecords.filter(record => {
            const recordDate = new Date(record.createdAt);
            const istOffset = 5.5 * 60 * 60 * 1000;
            const recordISTDate = new Date(recordDate.getTime() + istOffset);
            const recordYear = recordISTDate.getUTCFullYear();
            const recordMonth = String(recordISTDate.getUTCMonth() + 1).padStart(2, '0');
            const recordDay = String(recordISTDate.getUTCDate()).padStart(2, '0');
            const recordDateKey = `${recordYear}-${recordMonth}-${recordDay}`;
            return recordDateKey === targetDateKey;
        });
        
        if (recordsToDelete.length > 0) {
            const totalIncome = recordsToDelete.reduce((sum, r) => sum + (Number(r.income) || 0), 0);
            
            // Update income details
            const user = await UserModel.findById(userId);
            if (user && user.incomeDetails) {
                const incomeDetails = await IncomeModel.findById(user.incomeDetails);
                if (incomeDetails) {
                    incomeDetails.income.currentIncome = NumberFixed(incomeDetails.income.currentIncome, -totalIncome);
                    incomeDetails.income.totalIncome = NumberFixed(incomeDetails.income.totalIncome, -totalIncome);
                    incomeDetails.levelIncome.income = NumberFixed(incomeDetails.levelIncome.income, -totalIncome);
                    
                    recordsToDelete.forEach(record => {
                        const index = incomeDetails.levelIncome.history.indexOf(record._id);
                        if (index > -1) {
                            incomeDetails.levelIncome.history.splice(index, 1);
                        }
                    });
                    
                    await incomeDetails.save();
                }
            }
            
            // Delete records
            await CommissionIncome.deleteMany({
                _id: { $in: recordsToDelete.map(r => r._id) }
            });
        }
    } catch (error) {
        console.error(`   ⚠️  Error deleting existing records for user ${userId}: ${error.message}`);
    }
};

// Main function
async function fixLevelIncomeForSpecificDates() {
    try {
        console.log('🚀 Starting Level Income Fix for Specific Dates (14, 15, 16 November)...\n');
        
        // Connect to database
        const mongoUri = process.env.DATABASE_URL || process.env.MONGODB_URI || process.env.MONGO_URI;
        if (!mongoUri) {
            throw new Error('MongoDB URI not found in environment variables');
        }
        await mongoose.connect(mongoUri);
        console.log('✅ Connected to database\n');
        
        // Target dates: 14, 15, 16 November 2025
        const targetDates = [
            new Date('2025-11-14T00:00:00'),
            new Date('2025-11-15T00:00:00'),
            new Date('2025-11-16T00:00:00')
        ];
        
        console.log('='.repeat(80));
        console.log('🔄 Processing Level Income for Specific Dates...');
        console.log('='.repeat(80));
        
        let totalProcessed = 0;
        let totalErrors = 0;
        const allErrors = [];
        
        // First, delete ALL existing level income records for these dates
        console.log('\n🗑️  Step 1: Deleting all existing Level Income records for dates 14, 15, 16 November...');
        for (const targetDate of targetDates) {
            await deleteAllLevelIncomeForDate(targetDate);
        }
        console.log('✅ Step 1 completed: All existing records deleted\n');
        
        // Then, process each date to create new records
        console.log('🔄 Step 2: Creating new Level Income records based on Daily Trading Profit...\n');
        for (const targetDate of targetDates) {
            const result = await processLevelIncomeForDate(targetDate);
            totalProcessed += result.processed;
            totalErrors += result.errors;
            allErrors.push(...result.errorList);
        }
        
        // Final Summary
        console.log('\n' + '='.repeat(80));
        console.log('📊 FINAL SUMMARY');
        console.log('='.repeat(80));
        console.log(`Dates processed: ${targetDates.length}`);
        console.log(`✅ Total users processed: ${totalProcessed}`);
        console.log(`❌ Total errors: ${totalErrors}`);
        
        if (allErrors.length > 0) {
            console.log('\n❌ Error Details:');
            allErrors.forEach((err, index) => {
                console.log(`   ${index + 1}. ${err.userId || 'Unknown'}: ${err.error}`);
            });
        }
        
        console.log('\n✅ Script completed successfully!');
        await mongoose.disconnect();
        console.log('✅ Disconnected from database');
        
    } catch (error) {
        console.error('\n❌ Script error:', error);
        console.error('Stack trace:', error.stack);
        await mongoose.disconnect();
        process.exit(1);
    }
}

// Run the script
if (require.main === module) {
    fixLevelIncomeForSpecificDates();
}

module.exports = { fixLevelIncomeForSpecificDates };

