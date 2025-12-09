const cron = require("node-cron");
const {UserModel} = require("../models/user.model");

// ============================================================================
// CRON: Daily Income Reset - 5:15 AM IST
// ============================================================================
// Run every day at 5:15 AM IST
// Resets todayRoiCollected flag for all users before Trading Profit generation
cron.schedule("15 5 * * *", async () => {
  try {
    console.log("=".repeat(80));
    console.log("🔄 Starting Daily Income Reset at 5:15 AM IST...");
    console.log(`📅 Date: ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`);
    console.log("=".repeat(80));
    
    // Get count before reset
    const totalUsers = await UserModel.countDocuments({});
    const usersWithTrueBefore = await UserModel.countDocuments({ todayRoiCollected: true });
    
    // Reset all users' todayRoiCollected flag to false
    const resetResult = await UserModel.updateMany({}, { todayRoiCollected: false });
    
    // Verify reset
    const usersWithTrueAfter = await UserModel.countDocuments({ todayRoiCollected: true });
    const usersWithFalseAfter = await UserModel.countDocuments({ todayRoiCollected: false });
    
    console.log("\n📊 Reset Statistics:");
    console.log(`   Total Users: ${totalUsers}`);
    console.log(`   Users with todayRoiCollected = true (before): ${usersWithTrueBefore}`);
    console.log(`   Users Modified: ${resetResult.modifiedCount}`);
    console.log(`   Users with todayRoiCollected = true (after): ${usersWithTrueAfter}`);
    console.log(`   Users with todayRoiCollected = false (after): ${usersWithFalseAfter}`);
    
    if (usersWithTrueAfter === 0 && usersWithFalseAfter === totalUsers) {
      console.log("\n✅ Reset completed successfully! All users ready for Trading Profit generation.");
    } else {
      console.log("\n⚠️  Warning: Reset may not have completed fully.");
    }
    
    console.log("\n" + "=".repeat(80));
    console.log("✅ Daily Income Reset (5:15 AM IST) completed!");
    console.log("⏭️  Next: Trading Profit will generate at 5:30 AM IST");
    console.log("=".repeat(80));
  } catch (err) {
    console.error("❌ Error resetting ROI flags:", err.message);
    console.error("Stack trace:", err.stack);
  }
}, {
  timezone: "Asia/Kolkata"
});

console.log("✅ Daily Income Reset Cron scheduled: Runs daily at 5:15 AM IST");
