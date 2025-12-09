const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const { UserModel } = require('../models/user.model');
const { IncomeModel } = require('../models/income.model');
const { CommissionIncome } = require('../models/commission.model');
const { generateCustomId } = require('./generator.uniqueid');
const { NumberFixed } = require('./NumberFixed');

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

// Fix Level Income for a specific user-fromUser-level-date combination
const fixLevelIncomeForUser = async (userData) => {
    const { userId, fromUserId, level, targetDate } = userData;
    
    try {
        // Get user and upline
        const user = await UserModel.findById(userId);
        const fromUser = await UserModel.findById(fromUserId);
        
        if (!user || !fromUser) {
            return { success: false, error: 'User or fromUser not found' };
        }
        
        // Get daily trading profit for fromUser on targetDate
        const dailyTradingProfit = await getDailyTradingProfit(fromUserId, targetDate);
        
        // Find ALL existing level income records for this combination (any date)
        const startOfDay = getStartOfDayIST(targetDate);
        const endOfDay = getEndOfDayIST(targetDate);
        
        // Find ALL existing level income records for this combination on this date
        // Get all records first, then filter by IST date
        const allRecords = await CommissionIncome.find({
            user: userId,
            fromUser: fromUserId,
            level: level,
            type: "Level Income",
            status: "Completed"
        });
        
        // Filter to only records on the exact target date (IST)
        // Convert targetDate to date string for comparison (YYYY-MM-DD format)
        const targetDateObj = new Date(targetDate);
        const targetYear = targetDateObj.getFullYear();
        const targetMonth = String(targetDateObj.getMonth() + 1).padStart(2, '0');
        const targetDay = String(targetDateObj.getDate()).padStart(2, '0');
        const targetDateKey = `${targetYear}-${targetMonth}-${targetDay}`;
        
        const existingRecords = allRecords.filter(record => {
            const recordDate = new Date(record.createdAt);
            // Convert to IST
            const istOffset = 5.5 * 60 * 60 * 1000;
            const recordISTDate = new Date(recordDate.getTime() + istOffset);
            const recordYear = recordISTDate.getUTCFullYear();
            const recordMonth = String(recordISTDate.getUTCMonth() + 1).padStart(2, '0');
            const recordDay = String(recordISTDate.getUTCDate()).padStart(2, '0');
            const recordDateKey = `${recordYear}-${recordMonth}-${recordDay}`;
            return recordDateKey === targetDateKey;
        });
        
        // If no daily trading profit, delete all existing records for this date
        if (dailyTradingProfit <= 0) {
            if (existingRecords.length > 0) {
                // Delete records and update income details
                const session = await mongoose.startSession();
                session.startTransaction();
                
                try {
                    const totalExistingIncome = existingRecords.reduce((sum, record) => sum + (Number(record.income) || 0), 0);
                    
                    if (totalExistingIncome > 0) {
                        let incomeDetails = await IncomeModel.findById(user.incomeDetails);
                        if (incomeDetails) {
                            incomeDetails.income.currentIncome = NumberFixed(incomeDetails.income.currentIncome, -totalExistingIncome);
                            incomeDetails.income.totalIncome = NumberFixed(incomeDetails.income.totalIncome, -totalExistingIncome);
                            incomeDetails.levelIncome.income = NumberFixed(incomeDetails.levelIncome.income, -totalExistingIncome);
                            
                            existingRecords.forEach(record => {
                                const index = incomeDetails.levelIncome.history.indexOf(record._id);
                                if (index > -1) {
                                    incomeDetails.levelIncome.history.splice(index, 1);
                                }
                            });
                            
                            await incomeDetails.save({ session });
                        }
                    }
                    
                    await CommissionIncome.deleteMany({
                        _id: { $in: existingRecords.map(r => r._id) }
                    }, { session });
                    
                    await session.commitTransaction();
                    return { success: true, action: 'deleted', deletedIncome: totalExistingIncome };
                } catch (error) {
                    await session.abortTransaction();
                    throw error;
                } finally {
                    session.endSession();
                }
            }
            return { success: true, action: 'no_records', skipped: true };
        }
        
        // Calculate expected level income based on daily trading profit
        const percent = getLevelPercent(level);
        if (percent <= 0) {
            return { success: false, error: 'Invalid level percentage' };
        }
        
        const expectedLevelIncome = (dailyTradingProfit * percent) / 100;
        
        // Get income details
        let incomeDetails = await IncomeModel.findById(user.incomeDetails);
        if (!incomeDetails) {
            incomeDetails = await IncomeModel.create({ user: userId });
            user.incomeDetails = incomeDetails._id;
            await user.save();
        }
        
        // Calculate total existing level income for this date
        const totalExistingIncome = existingRecords.reduce((sum, record) => sum + (Number(record.income) || 0), 0);
        
        const difference = expectedLevelIncome - totalExistingIncome;
        
        // If we have existing records and they match expected amount, check if we need to clean up duplicates
        // Even if amount matches, if there are multiple records, we should consolidate to one
        if (Math.abs(difference) < 0.01 && existingRecords.length === 1) {
            // Perfect match, single record - no change needed
            return { 
                success: true, 
                action: 'no_change', 
                expectedIncome: expectedLevelIncome,
                existingIncome: totalExistingIncome
            };
        }
        
        // If multiple records exist or amount doesn't match, we need to fix
        // Always delete all existing and create new one to ensure consistency
        
        // Check 5x limit (subtract old income first to get accurate remaining limit)
        const totalInvestment = user.investment || 0;
        const maxOverallIncome = totalInvestment * 5;
        const currentTotalIncome = incomeDetails.income.totalIncome || 0;
        // Subtract old level income to get accurate remaining limit
        const adjustedTotalIncome = currentTotalIncome - totalExistingIncome;
        const remainingOverallLimit = maxOverallIncome - adjustedTotalIncome;
        
        const allowedLevelIncome = Math.min(expectedLevelIncome, remainingOverallLimit);
        
        if (allowedLevelIncome <= 0) {
            return { 
                success: false, 
                error: '5X limit reached',
                skipped: true 
            };
        }
        
        // Start transaction
        const session = await mongoose.startSession();
        session.startTransaction();
        
        try {
            // ALWAYS delete all existing records for this date to avoid duplicates
            // Remove old records from income details first
            if (totalExistingIncome > 0) {
                incomeDetails.income.currentIncome = NumberFixed(incomeDetails.income.currentIncome, -totalExistingIncome);
                incomeDetails.income.totalIncome = NumberFixed(incomeDetails.income.totalIncome, -totalExistingIncome);
                incomeDetails.levelIncome.income = NumberFixed(incomeDetails.levelIncome.income, -totalExistingIncome);
                
                // Remove from levelIncome history
                existingRecords.forEach(record => {
                    const index = incomeDetails.levelIncome.history.indexOf(record._id);
                    if (index > -1) {
                        incomeDetails.levelIncome.history.splice(index, 1);
                    }
                });
            }
            
            // Delete ALL old records for this date (even if amount matches, to avoid duplicates)
            if (existingRecords.length > 0) {
                const deleteResult = await CommissionIncome.deleteMany({
                    _id: { $in: existingRecords.map(r => r._id) }
                }, { session });
                
                // Log deletion
                if (existingRecords.length > 1) {
                    console.log(`   🗑️  Deleted ${existingRecords.length} duplicate records for this date`);
                }
            }
            
            // Create new record with correct daily amount
            const id = generateCustomId({ prefix: 'XPEO-LVL', max: 14, min: 14 });
            const days = await CommissionIncome.countDocuments({
                user: userId,
                fromUser: fromUserId,
                type: "Level Income",
                status: "Completed"
            });
            
            // Set createdAt to 5:30 AM IST of target date
            // targetDate is already a Date object, set it to 5:30 AM IST
            const createdAtDate = new Date(startOfDay);
            createdAtDate.setUTCHours(5, 30, 0, 0); // 5:30 AM IST = 00:00 UTC (since IST = UTC+5:30)
            
            const newLevel = new CommissionIncome({ 
                id, 
                user: userId, 
                fromUser: fromUserId, 
                level: level, 
                income: allowedLevelIncome, 
                percentage: percent, 
                amount: Number(dailyTradingProfit), // Daily Trading Profit
                days: Number(days + 1), 
                type: "Level Income", 
                status: "Completed",
                createdAt: createdAtDate
            });
            
            await newLevel.save({ session });
            
            // Add new record to income details
            incomeDetails.levelIncome.history.push(newLevel._id);
            incomeDetails.levelIncome.income = NumberFixed(incomeDetails.levelIncome.income, allowedLevelIncome);
            incomeDetails.income.currentIncome = NumberFixed(incomeDetails.income.currentIncome, allowedLevelIncome);
            incomeDetails.income.totalIncome = NumberFixed(incomeDetails.income.totalIncome, allowedLevelIncome);
            
            await incomeDetails.save({ session });
            
            await session.commitTransaction();
            
            return {
                success: true,
                action: difference > 0 ? 'created' : 'updated',
                expectedIncome: expectedLevelIncome,
                allowedIncome: allowedLevelIncome,
                oldIncome: totalExistingIncome,
                dailyTradingProfit: dailyTradingProfit,
                difference: difference
            };
            
        } catch (error) {
            await session.abortTransaction();
            throw error;
        } finally {
            session.endSession();
        }
        
    } catch (error) {
        return { success: false, error: error.message };
    }
};

// Main function to fix all Level Income records
async function fixLevelIncomeToDaily() {
    try {
        console.log('🚀 Starting Level Income Fix Script (Daily Trading Profit Based)...\n');
        
        // Connect to database
        const mongoUri = process.env.DATABASE_URL || process.env.MONGODB_URI || process.env.MONGO_URI;
        if (!mongoUri) {
            throw new Error('MongoDB URI not found in environment variables. Please set DATABASE_URL, MONGODB_URI, or MONGO_URI in .env file');
        }
        await mongoose.connect(mongoUri);
        console.log('✅ Connected to database\n');
        
        // Get all Level Income records - process ALL records, not just unique combinations
        console.log('📊 Fetching all Level Income records...');
        const allLevelIncomeRecords = await CommissionIncome.find({
            type: "Level Income",
            status: "Completed"
        }).populate('user', 'username id').populate('fromUser', 'username id').sort({ createdAt: 1 });
        
        console.log(`✅ Found ${allLevelIncomeRecords.length} Level Income records\n`);
        
        // Group records by user, fromUser, level, and date
        const recordsToFix = new Map();
        
        for (const record of allLevelIncomeRecords) {
            if (!record.user || !record.fromUser) {
                console.log(`⚠️  Skipping record ${record._id} - Missing user or fromUser`);
                continue;
            }
            
            const recordDate = new Date(record.createdAt);
            // Convert to IST date (YYYY-MM-DD)
            const istOffset = 5.5 * 60 * 60 * 1000;
            const istDate = new Date(recordDate.getTime() + istOffset);
            // Get date in YYYY-MM-DD format
            const recordYear = istDate.getUTCFullYear();
            const recordMonth = String(istDate.getUTCMonth() + 1).padStart(2, '0');
            const recordDay = String(istDate.getUTCDate()).padStart(2, '0');
            const dateKey = `${recordYear}-${recordMonth}-${recordDay}`;
            
            const key = `${record.user._id}_${record.fromUser._id}_${record.level}_${dateKey}`;
            
            // Always update to ensure we process all dates
            if (!recordsToFix.has(key)) {
                recordsToFix.set(key, {
                    userId: record.user._id,
                    fromUserId: record.fromUser._id,
                    level: record.level,
                    targetDate: new Date(dateKey + 'T00:00:00'),
                    userName: record.user.username || record.user.id || 'Unknown',
                    fromUserName: record.fromUser.username || record.fromUser.id || 'Unknown'
                });
            }
        }
        
        const uniqueRecords = Array.from(recordsToFix.values());
        console.log(`📋 Found ${uniqueRecords.length} unique user-fromUser-level-date combinations to process\n`);
        
        // Batch processing configuration - Process sequentially to avoid write conflicts
        const BATCH_SIZE = 5; // Reduced batch size to avoid conflicts
        const totalBatches = Math.ceil(uniqueRecords.length / BATCH_SIZE);
        
        let processed = 0;
        let fixed = 0;
        let skipped = 0;
        let deleted = 0;
        let errors = 0;
        let noChange = 0;
        const errorList = [];
        
        console.log('='.repeat(80));
        console.log('🔄 Processing Level Income Records...');
        console.log('='.repeat(80));
        
        // Process in batches - sequentially to avoid write conflicts
        for (let i = 0; i < uniqueRecords.length; i += BATCH_SIZE) {
            const batch = uniqueRecords.slice(i, i + BATCH_SIZE);
            const batchNumber = Math.floor(i / BATCH_SIZE) + 1;
            
            console.log(`\n📦 Batch ${batchNumber}/${totalBatches} (${batch.length} records)...`);
            
            // Process sequentially within batch to avoid conflicts
            for (let batchIndex = 0; batchIndex < batch.length; batchIndex++) {
                const recordData = batch[batchIndex];
                const globalIndex = i + batchIndex + 1;
                const progress = `[${globalIndex}/${uniqueRecords.length}]`;
                
                try {
                    const result = await fixLevelIncomeForUser(recordData);
                    
                    if (result.success) {
                        if (result.action === 'no_change') {
                            noChange++;
                            console.log(`   ✅ ${progress} ${recordData.userName} (Level ${recordData.level} from ${recordData.fromUserName}): No change needed (Expected: $${result.expectedIncome.toFixed(2)})`);
                        } else if (result.action === 'deleted') {
                            deleted++;
                            console.log(`   🗑️  ${progress} ${recordData.userName} (Level ${recordData.level} from ${recordData.fromUserName}): Deleted (No daily trading profit, removed $${result.deletedIncome.toFixed(2)})`);
                        } else if (result.action === 'no_records') {
                            skipped++;
                            console.log(`   ⏭️  ${progress} ${recordData.userName} (Level ${recordData.level} from ${recordData.fromUserName}): No records to delete`);
                        } else {
                            fixed++;
                            const action = result.action === 'created' ? 'Created' : 'Updated';
                            console.log(`   ✅ ${progress} ${recordData.userName} (Level ${recordData.level} from ${recordData.fromUserName}):`);
                            console.log(`      ${action} - Daily Trading Profit: $${result.dailyTradingProfit.toFixed(2)}`);
                            console.log(`      Old Income: $${result.oldIncome.toFixed(2)} → New Income: $${result.allowedIncome.toFixed(2)}`);
                            console.log(`      Difference: $${result.difference.toFixed(2)}`);
                        }
                        processed++;
                    } else {
                        if (result.skipped) {
                            skipped++;
                            console.log(`   ⏭️  ${progress} ${recordData.userName} (Level ${recordData.level} from ${recordData.fromUserName}): Skipped - ${result.error}`);
                        } else {
                            errors++;
                            errorList.push({
                                user: recordData.userName,
                                fromUser: recordData.fromUserName,
                                level: recordData.level,
                                error: result.error
                            });
                            console.log(`   ❌ ${progress} ${recordData.userName} (Level ${recordData.level} from ${recordData.fromUserName}): ${result.error}`);
                        }
                    }
                    
                    // Small delay to avoid write conflicts
                    await new Promise(resolve => setTimeout(resolve, 100));
                } catch (error) {
                    // Retry once for write conflicts
                    if (error.message.includes('Write conflict') || error.message.includes('transaction')) {
                        try {
                            console.log(`   🔄 ${progress} Retrying ${recordData.userName} (Level ${recordData.level} from ${recordData.fromUserName})...`);
                            await new Promise(resolve => setTimeout(resolve, 2000)); // Wait 2 seconds
                            const retryResult = await fixLevelIncomeForUser(recordData);
                            if (retryResult.success) {
                                if (retryResult.action === 'no_change') {
                                    noChange++;
                                    console.log(`   ✅ ${progress} ${recordData.userName} (Level ${recordData.level} from ${recordData.fromUserName}): Retry successful - No change needed`);
                                } else if (retryResult.action === 'deleted') {
                                    deleted++;
                                    console.log(`   ✅ ${progress} ${recordData.userName} (Level ${recordData.level} from ${recordData.fromUserName}): Retry successful - Deleted`);
                                } else {
                                    fixed++;
                                    console.log(`   ✅ ${progress} ${recordData.userName} (Level ${recordData.level} from ${recordData.fromUserName}): Retry successful - Fixed`);
                                }
                                processed++;
                            } else {
                                errors++;
                                errorList.push({
                                    user: recordData.userName,
                                    fromUser: recordData.fromUserName,
                                    level: recordData.level,
                                    error: retryResult.error
                                });
                                console.log(`   ❌ ${progress} ${recordData.userName} (Level ${recordData.level} from ${recordData.fromUserName}): Retry failed - ${retryResult.error}`);
                            }
                        } catch (retryError) {
                            errors++;
                            errorList.push({
                                user: recordData.userName,
                                fromUser: recordData.fromUserName,
                                level: recordData.level,
                                error: retryError.message
                            });
                            console.log(`   ❌ ${progress} ${recordData.userName} (Level ${recordData.level} from ${recordData.fromUserName}): Retry failed - ${retryError.message}`);
                        }
                    } else {
                        errors++;
                        errorList.push({
                            user: recordData.userName,
                            fromUser: recordData.fromUserName,
                            level: recordData.level,
                            error: error.message
                        });
                        console.log(`   ❌ ${progress} ${recordData.userName} (Level ${recordData.level} from ${recordData.fromUserName}): ${error.message}`);
                    }
                }
            }
            
            console.log(`   ✅ Batch ${batchNumber} completed`);
        }
        
        // Final Summary
        console.log('\n' + '='.repeat(80));
        console.log('📊 FINAL SUMMARY');
        console.log('='.repeat(80));
        console.log(`Total records to process: ${uniqueRecords.length}`);
        console.log(`✅ Successfully processed: ${processed}`);
        console.log(`   - Fixed/Updated: ${fixed}`);
        console.log(`   - Deleted (no daily profit): ${deleted}`);
        console.log(`   - No change needed: ${noChange}`);
        console.log(`⏭️  Skipped: ${skipped}`);
        console.log(`❌ Errors: ${errors}`);
        
        if (errorList.length > 0) {
            console.log('\n❌ Error Details:');
            errorList.forEach((err, index) => {
                console.log(`   ${index + 1}. ${err.user} (Level ${err.level} from ${err.fromUser}): ${err.error}`);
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
    fixLevelIncomeToDaily();
}

module.exports = { fixLevelIncomeToDaily };

