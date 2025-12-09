/**
 * Check Rank Reward Models in database
 */
const mongoose = require("mongoose");
require("dotenv").config();
const { RewardModel } = require("../models/reward.model");

async function checkRankRewardModel() {
  try {
    console.log("=".repeat(80));
    console.log("🔍 CHECKING RANK REWARD MODELS");
    console.log("=".repeat(80));
    console.log();

    // Get all Rank Rewards
    const allRankRewards = await RewardModel.find({ 
      type: "Rank Reward" 
    }).sort({ rankNumber: 1 });

    console.log(`📊 Total Rank Rewards found: ${allRankRewards.length}\n`);

    if (allRankRewards.length === 0) {
      console.log("❌ No Rank Rewards found in database!");
      console.log("💡 Please create Rank Rewards in admin panel.");
      return;
    }

    // Check each rank
    for (const reward of allRankRewards) {
      console.log(`\n📋 Rank ${reward.rankNumber || 'N/A'}: ${reward.title || 'N/A'}`);
      console.log(`   Status: ${reward.status ? '✅ Active' : '❌ Inactive'}`);
      console.log(`   Investment Required: $${reward.investment || 0}`);
      console.log(`   Reward Amount: $${reward.rewardAmount || 0}`);
      console.log(`   Users Achieved: ${reward.users?.length || 0}`);
      
      if (reward.rankNumber === 1) {
        if (!reward.status) {
          console.log(`   ⚠️  ISSUE: Rank 1 is INACTIVE - This is why users can't get Rank 1 reward!`);
        } else {
          console.log(`   ✅ Rank 1 is ACTIVE`);
        }
      }
    }

    // Specifically check Rank 1
    console.log("\n" + "=".repeat(80));
    console.log("🔍 SPECIFIC CHECK: RANK 1");
    console.log("=".repeat(80));
    
    const rank1 = await RewardModel.findOne({ 
      type: "Rank Reward", 
      rankNumber: 1 
    });

    if (!rank1) {
      console.log("❌ Rank 1 reward model NOT FOUND in database!");
      console.log("💡 SOLUTION: Create Rank 1 reward in admin panel with:");
      console.log("   - Type: Rank Reward");
      console.log("   - Rank Number: 1");
      console.log("   - Title: XPeo-01 (or similar)");
      console.log("   - Investment: 1250");
      console.log("   - Reward Amount: 100 (for 20 weeks = 5 USDT/week)");
      console.log("   - Status: Active");
    } else {
      console.log("✅ Rank 1 reward model FOUND");
      console.log(`   Title: ${rank1.title}`);
      console.log(`   Status: ${rank1.status ? '✅ Active' : '❌ INACTIVE'}`);
      console.log(`   Investment: $${rank1.investment}`);
      console.log(`   Reward Amount: $${rank1.rewardAmount}`);
      
      if (!rank1.status) {
        console.log("\n⚠️  ISSUE IDENTIFIED: Rank 1 reward is INACTIVE!");
        console.log("💡 SOLUTION: Activate Rank 1 reward in admin panel.");
      }
    }

    console.log("\n" + "=".repeat(80));

  } catch (error) {
    console.error("❌ Error:", error.message);
    console.error("Stack:", error.stack);
  } finally {
    mongoose.connection.close();
  }
}

// Connect to database
mongoose.connect(process.env.MONGO_URI || process.env.DATABASE_URL || "mongodb://localhost:27017/xpeo")
  .then(() => {
    console.log("✅ Connected to MongoDB\n");
    checkRankRewardModel();
  })
  .catch((error) => {
    console.error("❌ MongoDB connection error:", error.message);
    process.exit(1);
  });

