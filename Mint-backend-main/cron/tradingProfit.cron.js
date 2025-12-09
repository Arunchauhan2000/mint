const cron = require("node-cron");
const { generateTradingProfitOnly } = require("../services/tradingProfitOnly");
const { UserModel } = require("../models/user.model");

// Lock mechanism to prevent concurrent execution
let isProcessing = false;
let lastProcessDate = null;

/**
 * Trading Profit Generation Cron Job
 * Runs every day at 6:30 AM IST
 * Only generates Trading Profit, does NOT generate Level Income
 */
cron.schedule("30 6 * * *", async () => {
  // Prevent concurrent execution
  if (isProcessing) {
    console.log("⚠️ Trading Profit Generation already running, skipping...");
    return;
  }

  // Check if already processed today
  const today = new Date().toDateString();
  if (lastProcessDate === today) {
    console.log("⚠️ Trading Profit Generation already processed today, skipping...");
    return;
  }

  isProcessing = true;
  const startTime = Date.now();
  
  try {
    console.log("=".repeat(80));
    console.log("🕛 Starting Trading Profit Generation at 6:00 AM IST...");
    console.log(`📅 Date: ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`);
    console.log("=".repeat(80));
    
    // Step 0: Reset todayRoiCollected flag for all users (ensures fresh start)
    console.log("\n🔄 Step 0: Resetting todayRoiCollected flags...");
    const resetResult = await UserModel.updateMany({}, { todayRoiCollected: false });
    console.log(`✅ Reset ${resetResult.modifiedCount} users' todayRoiCollected flags to FALSE`);
    
    // Get total eligible users count for verification
    const totalEligibleUsers = await UserModel.countDocuments({
      investment: { $gte: 10 },
      'active.isActive': true,
      'active.isVerified': true,
      'active.isBlocked': false
    });
    console.log(`📊 Total eligible users (Trading Profit - min ₹10): ${totalEligibleUsers}`);
    
    // Step 1: Generate Trading Profit for all eligible users
    console.log("\n📊 Step 1: Generating Trading Profit (1%) for eligible users...");
    const result = await generateTradingProfitOnly();
    
    console.log(`\n✅ Trading Profit Generation completed:`);
    console.log(`   Processed: ${result?.processed || 0} users`);
    console.log(`   Skipped: ${result?.skipped || 0} users`);
    console.log(`   Errors: ${result?.errors || 0} users`);
    
    // Step 2: Verification - Check if any eligible users were missed
    console.log("\n🔍 Step 2: Verifying all eligible users were processed...");
    
    // Calculate today's date range for verification
    const now = new Date();
    const istOffset = 5.5 * 60 * 60 * 1000;
    const istNow = new Date(now.getTime() + istOffset);
    const year = istNow.getUTCFullYear();
    const month = istNow.getUTCMonth();
    const day = istNow.getUTCDate();
    const startOfToday = new Date(Date.UTC(year, month, day, 0, 0, 0, 0));
    const endOfToday = new Date(Date.UTC(year, month, day, 23, 59, 59, 999));
    
    const { CommissionIncome } = require("../models/commission.model");
    
    // Check how many users received trading profit today
    const todayTradingProfits = await CommissionIncome.find({
      type: "Trading Profit Income",
      status: "Completed",
      createdAt: { $gte: startOfToday, $lte: endOfToday }
    });
    
    const usersWithProfit = new Set(todayTradingProfits.map(tp => tp.user.toString())).size;
    const totalProfitAmount = todayTradingProfits.reduce((sum, record) => sum + (record.income || 0), 0);
    
    console.log(`✅ Users who received Trading Profit today: ${usersWithProfit}/${totalEligibleUsers}`);
    console.log(`✅ Total Trading Profit distributed: ₹${totalProfitAmount.toFixed(2)}`);
    
    // Check for missed users - compare eligible users with those who received profit
    const allEligibleUsers = await UserModel.find({
      investment: { $gte: 10 },
      'active.isActive': true,
      'active.isVerified': true,
      'active.isBlocked': false
    }).select('_id username id investment active');
    
    // Filter out users activated today (they shouldn't get profit today)
    const eligibleUsersForToday = allEligibleUsers.filter(user => {
      if (user.active?.activeDate) {
        const activeDate = new Date(user.active.activeDate);
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        activeDate.setHours(0, 0, 0, 0);
        return activeDate.getTime() !== today.getTime() && activeDate <= today;
      }
      return true;
    });
    
    const usersWithProfitIds = new Set(todayTradingProfits.map(tp => tp.user.toString()));
    const missedUsers = eligibleUsersForToday.filter(user => !usersWithProfitIds.has(user._id.toString()));
    
    if (missedUsers.length > 0) {
      console.log(`\n⚠️ WARNING: Found ${missedUsers.length} eligible users who did not receive trading profit:`);
      missedUsers.slice(0, 10).forEach(user => {
        console.log(`   - ${user.username || user.id} (ID: ${user._id}, Investment: ₹${user.investment})`);
      });
      if (missedUsers.length > 10) {
        console.log(`   ... and ${missedUsers.length - 10} more users`);
      }
      
      // Try to generate for missed users
      console.log(`\n🔄 Attempting to generate trading profit for ${missedUsers.length} missed users...`);
      const retryResult = await generateTradingProfitOnly();
      console.log(`✅ Retry completed: ${retryResult?.processed || 0} processed, ${retryResult?.skipped || 0} skipped, ${retryResult?.errors || 0} errors`);
    } else {
      console.log("\n✅ All eligible users received Trading Profit successfully!");
    }
    
    const endTime = Date.now();
    const duration = ((endTime - startTime) / 1000).toFixed(2);
    
    console.log("\n" + "=".repeat(80));
    console.log("✅ Trading Profit Generation completed successfully!");
    console.log(`⏱️  Total time: ${duration} seconds`);
    console.log("=".repeat(80));
    
    lastProcessDate = today;
  } catch (error) {
    console.error("❌ Error in Trading Profit Generation:", error);
    console.error("Stack trace:", error.stack);
  } finally {
    isProcessing = false;
  }
}, {
  timezone: "Asia/Kolkata"
});

console.log("✅ Trading Profit Cron Job scheduled: Runs daily at 6:30 AM IST");

