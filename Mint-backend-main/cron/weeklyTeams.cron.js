const cron = require("node-cron");
const { UserModel } = require("../models/user.model");
const { calculateWeeklyTeamsABC } = require("../utils/getteams.downline");

/**
 * Weekly Teams A, B, C Calculation Cron
 * Runs every Monday at 6:10 AM IST
 * Calculates and stores weekly team assignments for all users
 */
cron.schedule("10 6 * * 1", async () => {
  try {
    console.log("📅 Starting Weekly Teams A, B, C Calculation...");
    console.log("🕛 Running at 5:30 AM IST every Monday");
    
    // Get all active users
    const users = await UserModel.find({ 'active.isActive': true })
      .select('_id id username');
    
    if (!users || users.length === 0) {
      console.log("⚠️ No active users found.");
      return;
    }

    console.log(`📊 Processing ${users.length} active users...`);
    
    let processed = 0;
    let errors = 0;

    for (const user of users) {
      try {
        // Calculate weekly teams for this user
        const teamsData = await calculateWeeklyTeamsABC(user._id);
        
        // Log summary for each user
        if (teamsData.teamA.length > 0 || teamsData.teamB.length > 0 || teamsData.teamC.length > 0) {
          console.log(`✅ ${user.username} (${user.id}): Team A: ${teamsData.teamA.length}, Team B: ${teamsData.teamB.length}, Team C: ${teamsData.teamC.length}, Total Business: $${teamsData.totalBusiness}`);
        }
        
        processed++;
      } catch (error) {
        console.error(`❌ Error processing user ${user.username} (${user.id}):`, error.message);
        errors++;
      }
    }

    console.log(`\n✅ Weekly Teams Calculation Completed!`);
    console.log(`   Processed: ${processed} users`);
    console.log(`   Errors: ${errors} users`);
    console.log(`   Date: ${new Date().toLocaleString()}`);
    
  } catch (error) {
    console.error("❌ Error in Weekly Teams Calculation Cron:", error.message);
  }
}, {
  timezone: "Asia/Kolkata"
});

// Optional: For testing, you can run daily instead of weekly
// Uncomment the line below and comment the Monday schedule above
// cron.schedule("0 0 * * *", async () => { ... }); // Every day at midnight

console.log("📅 Weekly Teams A, B, C Cron Job Scheduled (Every Monday at 5:30 AM IST)");

