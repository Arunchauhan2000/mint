const cron = require("node-cron");
const { UserModel } = require("../models/user.model");
const { recalculateCurrentIncome } = require("../utils/recalculateCurrentIncome");

// Run daily at 6:15 AM IST to recalculate all users' current income
// This ensures data consistency in case of any discrepancies
cron.schedule("15 6 * * *", async () => {
  try {
    console.log("🔄 Starting Daily Income Recalculation...");
    
    const users = await UserModel.find({ 'active.isActive': true });
    let updated = 0;
    let checked = 0;
    
    for (const user of users) {
      try {
        const result = await recalculateCurrentIncome(user._id);
        checked++;
        if (result.updated) {
          updated++;
          console.log(`✅ Updated income for user ${user.username} (${user.id})`);
        }
      } catch (error) {
        console.error(`❌ Error recalculating income for user ${user._id}:`, error.message);
      }
    }
    
    console.log(`✅ Daily Income Recalculation completed: ${updated} users updated out of ${checked} checked`);
  } catch (error) {
    console.error("❌ Error in Daily Income Recalculation:", error.message);
  }
}, {
  timezone: "Asia/Kolkata"
});

