const cron = require("node-cron");
const { calculateDailyROIForUsers } = require("../services/dailyRoi");
const { tradingNodeCron } = require("../utils/levelIncome.calculation");
const { UserModel } = require("../models/user.model");
const mongoose = require("mongoose");

// Lock mechanism to prevent concurrent execution
let isTradingProfitProcessing = false;
let isLevelIncomeProcessing = false;
let lastTradingProfitDate = null;
let lastLevelIncomeDate = null;

// ============================================================================
// CRON 1: Trading Profit Generation - 5:30 AM IST
// ============================================================================
// Run every day at 5:30 AM IST
// ONLY generates Trading Profit for eligible users
cron.schedule("30 5 * * *", async () => {
  // Prevent concurrent execution
  if (isTradingProfitProcessing) {
    console.log("⚠️ Trading Profit Generation already running, skipping...");
    return;
  }

  // ✅ FIX: Use consistent IST date string for comparison
  const now = new Date();
  const istOffset = 5.5 * 60 * 60 * 1000;
  const istNow = new Date(now.getTime() + istOffset);
  const today = `${istNow.getUTCFullYear()}-${String(istNow.getUTCMonth() + 1).padStart(2, '0')}-${String(istNow.getUTCDate()).padStart(2, '0')}`;
  
  if (lastTradingProfitDate === today) {
    console.log("⚠️ Trading Profit Generation already processed today, skipping...");
    return;
  }

  isTradingProfitProcessing = true;
  const startTime = Date.now();
  
  try {
    console.log("=".repeat(80));
    console.log("🕛 Starting Trading Profit Generation at 5:30 AM IST...");
    console.log(`📅 Date: ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`);
    console.log("=".repeat(80));
    
    // Calculate today's date range in IST (for MongoDB queries which use UTC)
    // ✅ FIX: Use same date calculation as trading profit records (5:30 AM IST = 00:00 UTC)
    // Use the same 'now' and 'istNow' from above to ensure consistency
    // Get date components in IST
    const year = istNow.getUTCFullYear();
    const month = istNow.getUTCMonth();
    const day = istNow.getUTCDate();
    // Create date at 00:00 UTC (which is 5:30 AM IST of the same date) - matches trading profit createdAt
    const startOfToday = new Date(Date.UTC(year, month, day, 0, 0, 0, 0));
    const endOfToday = new Date(Date.UTC(year, month, day, 23, 59, 59, 999));
    
    // NOTE: Reset happens at 5:15 AM IST via roi.cron.js, so we skip reset here
    // Step 0: Verify reset was done (reset happens at 5:15 AM IST)
    console.log("🔍 Step 0: Verifying reset was done at 5:15 AM IST...");
    const usersWithFalseFlag = await UserModel.countDocuments({ todayRoiCollected: false });
    const totalUsers = await UserModel.countDocuments({});
    console.log(`✅ Reset verification: ${usersWithFalseFlag}/${totalUsers} users have todayRoiCollected = false`);
    
    // Get total eligible users count for verification
    // Trading Profit minimum: ₹10 (changed from ₹50)
    const totalEligibleUsers = await UserModel.countDocuments({
      investment: { $gte: 10 },
      'active.isActive': true,
      'active.isVerified': true,
      'active.isBlocked': false
    });
    console.log(`📊 Total eligible users (Trading Profit - min ₹10): ${totalEligibleUsers}`);
    
    // Step 1: Calculate Daily ROI (Trading Profit) for all users
    console.log("\n📊 Step 1: Calculating Daily Trading Profit (1%)...");
    const step1Result = await calculateDailyROIForUsers();
    console.log(`✅ Step 1 completed: ${step1Result?.processed || 0} users processed, ${step1Result?.skipped || 0} skipped, ${step1Result?.errors || 0} errors`);
    
    // Step 2: Calculate Trading Profit for all users (transaction-based)
    console.log("\n📊 Step 2: Calculating Trading Profit (transaction-based)...");
    const step2Result = await tradingNodeCron();
    console.log(`✅ Step 2 completed: ${step2Result?.processed || 0} users processed, ${step2Result?.skipped || 0} skipped, ${step2Result?.errors || 0} errors`);
    
    // Step 3: Verification - Check if any eligible users were missed
    console.log("\n🔍 Step 5: Verifying all eligible users were processed...");
    // Trading Profit minimum: ₹10 (changed from ₹50)
    const missedUsers = await UserModel.find({
      investment: { $gte: 10 },
      'active.isActive': true,
      'active.isVerified': true,
      'active.isBlocked': false,
      todayRoiCollected: false
    }).select('_id username id investment');
    
    if (missedUsers.length > 0) {
      console.log(`⚠️ WARNING: Found ${missedUsers.length} eligible users who did not receive trading profit today:`);
      missedUsers.forEach(user => {
        console.log(`   - ${user.username || user.id} (ID: ${user._id}, Investment: ₹${user.investment})`);
      });
      
      // Retry processing missed users
      console.log("\n🔄 Retrying processing for missed users...");
      const { calculateDailyROIForUsers } = require("../services/dailyRoi");
      for (const user of missedUsers) {
        try {
          const userDoc = await UserModel.findById(user._id).populate("incomeDetails");
          // Trading Profit minimum: ₹10 (changed from ₹50)
          if (userDoc && !userDoc.todayRoiCollected && userDoc.investment >= 10) {
            // Manually trigger trading profit calculation
            const roiPercent = 1;
            const finalROI = (userDoc.investment * roiPercent) / 100;
            
            let income = userDoc.incomeDetails;
            if (!income) {
              income = await require("../models/income.model").IncomeModel.create({ user: userDoc._id });
              userDoc.incomeDetails = income._id;
              await userDoc.save();
            }
            
            const totalInvestment = userDoc.investment || 0;
            const maxOverallIncome = totalInvestment * 5;
            const currentTotalIncome = income.income.totalIncome || 0;
            const remainingOverallLimit = maxOverallIncome - currentTotalIncome;
            
            if (remainingOverallLimit > 0) {
              const allowedROI = Math.min(finalROI, remainingOverallLimit);
              if (allowedROI > 0) {
                const session = await mongoose.startSession();
                session.startTransaction();
                try {
                  income.income.currentIncome += allowedROI;
                  income.income.totalIncome += allowedROI;
                  await income.save({ session });
                  
                  const { generateCustomId } = require("../utils/generator.uniqueid");
                  const id = generateCustomId({ prefix: 'XPEO-TD', max: 14, min: 14 });
                  const { CommissionIncome } = require("../models/commission.model");
                  const newMonthly = new CommissionIncome({ 
                    id, 
                    user: userDoc._id, 
                    income: allowedROI, 
                    percentage: roiPercent, 
                    amount: Number(userDoc.investment), 
                    type: "Trading Profit Income", 
                    status: "Completed"
                  });
                  await newMonthly.save({ session });
                  
                  userDoc.todayRoiCollected = true;
                  await userDoc.save({ session });
                  
                  await session.commitTransaction();
                  console.log(`   ✅ Retry successful for ${userDoc.username || userDoc.id}: ₹${allowedROI.toFixed(2)}`);
                } catch (retryError) {
                  await session.abortTransaction();
                  console.error(`   ❌ Retry failed for ${userDoc.username || userDoc.id}:`, retryError.message);
                } finally {
                  session.endSession();
                }
              }
            }
          }
        } catch (error) {
          console.error(`   ❌ Error retrying for user ${user._id}:`, error.message);
        }
      }
    } else {
      console.log("✅ All eligible users processed successfully!");
    }
    
    const endTime = Date.now();
    const duration = ((endTime - startTime) / 1000).toFixed(2);
    
    console.log("\n" + "=".repeat(80));
    console.log("✅ Trading Profit Generation (5:30 AM) completed successfully!");
    console.log(`⏱️  Total time: ${duration} seconds`);
    console.log("=".repeat(80));
    
    lastTradingProfitDate = today;
  } catch (error) {
    console.error("❌ Error in Trading Profit Generation:", error);
    console.error("Stack trace:", error.stack);
  } finally {
    isTradingProfitProcessing = false;
  }
}, {
  timezone: "Asia/Kolkata"
});

// ============================================================================
// CRON 2: Level Income Generation - 5:45 AM IST
// ============================================================================
// Run every day at 5:45 AM IST
// ONLY generates Level Income for users whose downlines received Trading Profit today
cron.schedule("45 5 * * *", async () => {
  // Prevent concurrent execution
  if (isLevelIncomeProcessing) {
    console.log("⚠️ Level Income Generation already running, skipping...");
    return;
  }

  // ✅ FIX: Use consistent IST date string for comparison
  const now = new Date();
  const istOffset = 5.5 * 60 * 60 * 1000;
  const istNow = new Date(now.getTime() + istOffset);
  const today = `${istNow.getUTCFullYear()}-${String(istNow.getUTCMonth() + 1).padStart(2, '0')}-${String(istNow.getUTCDate()).padStart(2, '0')}`;
  
  if (lastLevelIncomeDate === today) {
    console.log("⚠️ Level Income Generation already processed today, skipping...");
    return;
  }

  isLevelIncomeProcessing = true;
  const startTime = Date.now();
  
  try {
    console.log("=".repeat(80));
    console.log("🕛 Starting Level Income Generation at 5:45 AM IST...");
    console.log(`📅 Date: ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`);
    console.log("=".repeat(80));
    
    // Calculate today's date range in IST (for MongoDB queries which use UTC)
    // Use the same 'now' and 'istNow' from above to ensure consistency with date check
    const year = istNow.getUTCFullYear();
    const month = istNow.getUTCMonth();
    const day = istNow.getUTCDate();
    const startOfToday = new Date(Date.UTC(year, month, day, 0, 0, 0, 0));
    const endOfToday = new Date(Date.UTC(year, month, day, 23, 59, 59, 999));
    
    // Step 1: Get all users who received Trading Profit TODAY
    // Level Income should only be generated for users whose downlines got trading profit today
    console.log("\n📊 Step 1: Finding users who received Trading Profit today...");
    const { distributeGenerationROI } = require("../controllers/roi.controller");
    const { CommissionIncome } = require("../models/commission.model");
    
    // ✅ RETRY MECHANISM: Wait for trading profit to be generated (max 5 minutes)
    let todayTradingProfits = [];
    let retryCount = 0;
    const maxRetries = 20; // 20 retries * 15 seconds = 5 minutes max wait
    const retryDelay = 15000; // 15 seconds between retries
    
    while (retryCount < maxRetries) {
      todayTradingProfits = await CommissionIncome.aggregate([
        {
          $match: {
            type: "Trading Profit Income",
            status: "Completed",
            createdAt: { $gte: startOfToday, $lte: endOfToday }
          }
        },
        {
          $group: {
            _id: "$user",
            dailyTradingProfit: { $sum: "$income" }
          }
        }
      ]);
      
      if (todayTradingProfits.length > 0) {
        console.log(`✅ Found ${todayTradingProfits.length} users with Trading Profit TODAY (after ${retryCount} retries)`);
        break;
      }
      
      retryCount++;
      if (retryCount < maxRetries) {
        console.log(`⏳ Waiting for Trading Profit records... (Retry ${retryCount}/${maxRetries})`);
        await new Promise(resolve => setTimeout(resolve, retryDelay));
      }
    }
    
    if (todayTradingProfits.length === 0) {
      console.log("\n⚠️ No users received Trading Profit today after waiting 5 minutes.");
      console.log("   Level Income cannot be generated. Please check Trading Profit Generation cron.");
      lastLevelIncomeDate = today;
      isLevelIncomeProcessing = false;
      return;
    }
    
    // Step 2: Generate Level Income for users who got trading profit today
    // distributeGenerationROI will generate Level Income for upline users based on downline's trading profit
    console.log("\n📊 Step 2: Generating Level Income (Group Trading Profit) for upline users...");
    console.log(`   Processing ${todayTradingProfits.length} users sequentially (to avoid stuck issues)...`);
    console.log(`   Level Income will be generated for their upline sponsors...\n`);
    
    let levelIncomeProcessed = 0;
    let levelIncomeErrors = 0;
    const levelIncomeErrorsList = [];
    
    // ✅ SEQUENTIAL PROCESSING: Process users one by one to avoid database locks and stuck issues
    // Helper function to add timeout protection
    const withTimeout = (promise, timeoutMs, userId) => {
      return Promise.race([
        promise,
        new Promise((_, reject) => 
          setTimeout(() => reject(new Error(`Timeout after ${timeoutMs}ms`)), timeoutMs)
        )
      ]);
    };
    
    for (let i = 0; i < todayTradingProfits.length; i++) {
      const userData = todayTradingProfits[i];
      const userId = userData._id;
      const dailyProfit = userData.dailyTradingProfit;
      
      try {
        // Show progress every 5 users
        if (i % 5 === 0 || i === todayTradingProfits.length - 1) {
          console.log(`📦 Progress: ${i + 1}/${todayTradingProfits.length} users processed...`);
        }
        
        // Add timeout protection (30 seconds per user)
        await withTimeout(
          distributeGenerationROI(userId, dailyProfit, startOfToday),
          30000, // 30 seconds timeout
          userId
        );
        
        levelIncomeProcessed++;
        
      } catch (error) {
        // Check if error is due to timeout
        if (error.message?.includes('Timeout')) {
          console.error(`   ⏱️  Timeout for user ${userId} - skipping after 30 seconds`);
          levelIncomeErrors++;
          levelIncomeErrorsList.push({ userId, error: 'Timeout after 30 seconds' });
          continue;
        }
        
        // Log error and try once more
        console.error(`   ❌ Error for user ${userId}:`, error.message);
        levelIncomeErrors++;
        levelIncomeErrorsList.push({ userId, error: error.message });
        
        // Retry once after 1 second
        try {
          await new Promise(resolve => setTimeout(resolve, 1000));
          await withTimeout(
            distributeGenerationROI(userId, dailyProfit, startOfToday),
            30000,
            userId
          );
          levelIncomeProcessed++;
          levelIncomeErrors--;
          levelIncomeErrorsList.pop();
          console.log(`   ✅ Retry successful for user ${userId}`);
        } catch (retryError) {
          console.error(`   ❌ Retry failed for user ${userId}:`, retryError.message);
        }
      }
      
      // Small delay between users to prevent database overload
      if (i < todayTradingProfits.length - 1) {
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    }
    
    console.log(`\n   ✅ All ${todayTradingProfits.length} users processed\n`);
    
    console.log(`✅ Step 2 completed: ${levelIncomeProcessed} users processed, ${levelIncomeErrors} errors`);
    if (levelIncomeErrorsList.length > 0) {
      console.log(`⚠️ Users with errors: ${levelIncomeErrorsList.map(e => e.userId).join(', ')}`);
      
      // ✅ RETRY: Retry users that had errors
      console.log("\n🔄 Retrying Level Income generation for users with errors...");
      let errorRetrySuccess = 0;
      for (const errorInfo of levelIncomeErrorsList) {
        const userData = todayTradingProfits.find(tp => tp._id.toString() === errorInfo.userId.toString());
        if (userData) {
          try {
            await new Promise(resolve => setTimeout(resolve, 2000));
            await withTimeout(
              distributeGenerationROI(userData._id, userData.dailyTradingProfit, startOfToday),
              30000,
              userData._id
            );
            errorRetrySuccess++;
            console.log(`   ✅ Error retry successful for user ${errorInfo.userId}`);
          } catch (retryError) {
            console.error(`   ❌ Error retry failed for user ${errorInfo.userId}:`, retryError.message);
          }
        }
      }
      console.log(`📊 Error Retry Summary: ${errorRetrySuccess}/${levelIncomeErrorsList.length} successful`);
    }
    
    // Step 3: Comprehensive Verification - Check if ALL users with trading profit got level income
    console.log("\n🔍 Step 3: Comprehensive Verification...");
    
    const finalLevelIncomes = await CommissionIncome.find({
      type: "Level Income",
      status: "Completed",
      createdAt: { $gte: startOfToday, $lte: endOfToday }
    }).populate('fromUser', 'username id');
    
    const finalLevelIncomeUsers = new Set(finalLevelIncomes.map(li => li.user?.toString()).filter(Boolean)).size;
    const totalLevelIncomeAmount = finalLevelIncomes.reduce((sum, record) => sum + (record.income || 0), 0);
    
    console.log(`✅ Level Income records created: ${finalLevelIncomes.length}`);
    console.log(`✅ Users who received Level Income: ${finalLevelIncomeUsers}`);
    console.log(`✅ Total Level Income distributed: ₹${totalLevelIncomeAmount.toFixed(2)}`);
    
    // ✅ CRITICAL: Verify that ALL users with trading profit have level income generated
    const usersWithTradingProfitIds = new Set(todayTradingProfits.map(tp => tp._id.toString()));
    const usersWithLevelIncomeGenerated = new Set(finalLevelIncomes.map(li => li.fromUser?._id?.toString()).filter(Boolean));
    
    const missedUsersForLevelIncome = [];
    for (const userData of todayTradingProfits) {
      const userId = userData._id.toString();
      if (!usersWithLevelIncomeGenerated.has(userId)) {
        missedUsersForLevelIncome.push({ userId, dailyProfit: userData.dailyTradingProfit });
      }
    }
    
    if (missedUsersForLevelIncome.length > 0) {
      console.log(`\n⚠️ WARNING: Found ${missedUsersForLevelIncome.length} users with Trading Profit but NO Level Income generated:`);
      missedUsersForLevelIncome.forEach(({ userId, dailyProfit }) => {
        console.log(`   - User ID: ${userId}, Trading Profit: ₹${dailyProfit.toFixed(2)}`);
      });
      
      // ✅ RETRY: Generate level income for missed users
      console.log("\n🔄 Retrying Level Income generation for missed users...");
      let retrySuccessCount = 0;
      let retryErrorCount = 0;
      
      for (const { userId, dailyProfit } of missedUsersForLevelIncome) {
        try {
          await withTimeout(
            distributeGenerationROI(userId, dailyProfit, startOfToday),
            30000,
            userId
          );
          retrySuccessCount++;
          console.log(`   ✅ Retry successful for user ${userId}`);
        } catch (retryError) {
          retryErrorCount++;
          console.error(`   ❌ Retry failed for user ${userId}:`, retryError.message);
          
          // One more retry after delay
          try {
            await new Promise(resolve => setTimeout(resolve, 2000));
            await withTimeout(
              distributeGenerationROI(userId, dailyProfit, startOfToday),
              30000,
              userId
            );
            retrySuccessCount++;
            retryErrorCount--;
            console.log(`   ✅ Second retry successful for user ${userId}`);
          } catch (secondRetryError) {
            console.error(`   ❌ Second retry also failed for user ${userId}:`, secondRetryError.message);
          }
        }
      }
      
      console.log(`\n📊 Retry Summary: ${retrySuccessCount} successful, ${retryErrorCount} failed`);
      
      // Final check after retry
      const finalCheckLevelIncomes = await CommissionIncome.find({
        type: "Level Income",
        status: "Completed",
        createdAt: { $gte: startOfToday, $lte: endOfToday }
      }).populate('fromUser', 'username id');
      
      const finalCheckUsersWithLevelIncome = new Set(finalCheckLevelIncomes.map(li => li.fromUser?._id?.toString()).filter(Boolean));
      const stillMissed = missedUsersForLevelIncome.filter(({ userId }) => !finalCheckUsersWithLevelIncome.has(userId.toString()));
      
      if (stillMissed.length > 0) {
        console.log(`\n⚠️ Still ${stillMissed.length} users without Level Income after retry. Manual intervention may be required.`);
      } else {
        console.log(`\n✅ All users with Trading Profit now have Level Income generated!`);
      }
    } else {
      console.log(`\n✅ Verification Passed: All ${todayTradingProfits.length} users with Trading Profit have Level Income generated!`);
    }
    
    const endTime = Date.now();
    const duration = ((endTime - startTime) / 1000).toFixed(2);
    
    console.log("\n" + "=".repeat(80));
    console.log("✅ Level Income Generation (5:45 AM) completed successfully!");
    console.log(`⏱️  Total time: ${duration} seconds`);
    console.log("=".repeat(80));
    
    lastLevelIncomeDate = today;
  } catch (error) {
    console.error("❌ Error in Level Income Generation:", error);
    console.error("Stack trace:", error.stack);
  } finally {
    isLevelIncomeProcessing = false;
  }
}, {
  timezone: "Asia/Kolkata"
});

console.log("✅ Daily Cron Jobs scheduled (IST timezone):");
console.log("   - Trading Profit Generation: 5:30 AM IST");
console.log("   - Level Income Generation: 5:45 AM IST");
