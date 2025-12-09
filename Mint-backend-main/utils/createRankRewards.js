/**
 * Create Rank Rewards in database
 * Based on user requirements:
 * - Rank 1-2: 20 weeks
 * - Rank 3-10: 24 weeks
 */
const mongoose = require("mongoose");
require("dotenv").config();
const { RewardModel } = require("../models/reward.model");

const rankRewardsData = [
  {
    rankNumber: 1,
    title: "XPeo-01",
    investment: 1250,
    weeklyReward: 5,
    totalWeeks: 20,
    totalRewardAmount: 5 * 20 // 100 USDT
  },
  {
    rankNumber: 2,
    title: "XPeo-02",
    investment: 3000,
    weeklyReward: 15,
    totalWeeks: 20,
    totalRewardAmount: 15 * 20 // 300 USDT
  },
  {
    rankNumber: 3,
    title: "XPeo-03",
    investment: 7500,
    weeklyReward: 25,
    totalWeeks: 24,
    totalRewardAmount: 25 * 24 // 600 USDT
  },
  {
    rankNumber: 4,
    title: "XPeo-04",
    investment: 10000,
    weeklyReward: 50,
    totalWeeks: 24,
    totalRewardAmount: 50 * 24 // 1200 USDT
  },
  {
    rankNumber: 5,
    title: "XPeo-05",
    investment: 25000,
    weeklyReward: 100,
    totalWeeks: 24,
    totalRewardAmount: 100 * 24 // 2400 USDT
  },
  {
    rankNumber: 6,
    title: "XPeo-06",
    investment: 50000,
    weeklyReward: 250,
    totalWeeks: 24,
    totalRewardAmount: 250 * 24 // 6000 USDT
  },
  {
    rankNumber: 7,
    title: "XPeo-07",
    investment: 100000,
    weeklyReward: 500,
    totalWeeks: 24,
    totalRewardAmount: 500 * 24 // 12000 USDT
  },
  {
    rankNumber: 8,
    title: "XPeo-08",
    investment: 250000,
    weeklyReward: 1000,
    totalWeeks: 24,
    totalRewardAmount: 1000 * 24 // 24000 USDT
  },
  {
    rankNumber: 9,
    title: "XPeo-09",
    investment: 500000,
    weeklyReward: 2500,
    totalWeeks: 24,
    totalRewardAmount: 2500 * 24 // 60000 USDT
  },
  {
    rankNumber: 10,
    title: "XPeo-10",
    investment: 1000000,
    weeklyReward: 5000,
    totalWeeks: 24,
    totalRewardAmount: 5000 * 24 // 120000 USDT
  }
];

async function createRankRewards() {
  try {
    console.log("=".repeat(80));
    console.log("🚀 CREATING RANK REWARDS IN DATABASE");
    console.log("=".repeat(80));
    console.log();

    let created = 0;
    let updated = 0;
    let skipped = 0;

    for (const rankData of rankRewardsData) {
      try {
        // Check if rank already exists
        const existingReward = await RewardModel.findOne({
          type: "Rank Reward",
          rankNumber: rankData.rankNumber
        });

        if (existingReward) {
          // Update existing reward
          existingReward.title = rankData.title;
          existingReward.investment = rankData.investment;
          existingReward.rewardAmount = rankData.totalRewardAmount;
          existingReward.weeks = rankData.totalWeeks;
          existingReward.status = true; // Ensure it's active
          existingReward.type = "Rank Reward";
          existingReward.rankNumber = rankData.rankNumber;
          
          await existingReward.save();
          updated++;
          console.log(`✅ Updated Rank ${rankData.rankNumber}: ${rankData.title}`);
          console.log(`   Investment: $${rankData.investment}`);
          console.log(`   Weekly Reward: $${rankData.weeklyReward} USDT`);
          console.log(`   Total Weeks: ${rankData.totalWeeks}`);
          console.log(`   Total Reward: $${rankData.totalRewardAmount} USDT`);
        } else {
          // Create new reward
          const newReward = new RewardModel({
            title: rankData.title,
            investment: rankData.investment,
            rewardAmount: rankData.totalRewardAmount,
            weeks: rankData.totalWeeks,
            rankNumber: rankData.rankNumber,
            type: "Rank Reward",
            status: true, // Active
            users: [] // Empty initially
          });

          await newReward.save();
          created++;
          console.log(`✅ Created Rank ${rankData.rankNumber}: ${rankData.title}`);
          console.log(`   Investment: $${rankData.investment}`);
          console.log(`   Weekly Reward: $${rankData.weeklyReward} USDT`);
          console.log(`   Total Weeks: ${rankData.totalWeeks}`);
          console.log(`   Total Reward: $${rankData.totalRewardAmount} USDT`);
        }
        console.log();
      } catch (error) {
        skipped++;
        console.error(`❌ Error processing Rank ${rankData.rankNumber}:`, error.message);
        console.log();
      }
    }

    console.log("=".repeat(80));
    console.log("📊 SUMMARY");
    console.log("=".repeat(80));
    console.log(`✅ Created: ${created} rewards`);
    console.log(`🔄 Updated: ${updated} rewards`);
    console.log(`❌ Skipped: ${skipped} rewards`);
    console.log(`📦 Total: ${created + updated} rewards processed`);
    console.log();

    // Verify all rewards
    console.log("🔍 Verifying all Rank Rewards...");
    const allRewards = await RewardModel.find({ type: "Rank Reward" })
      .sort({ rankNumber: 1 });
    
    console.log(`\n📋 Total Rank Rewards in database: ${allRewards.length}`);
    for (const reward of allRewards) {
      const status = reward.status ? "✅ Active" : "❌ Inactive";
      console.log(`   Rank ${reward.rankNumber}: ${reward.title} - ${status} - $${reward.investment} - $${reward.rewardAmount} total`);
    }

    console.log("\n" + "=".repeat(80));
    console.log("✅ Rank Rewards setup completed!");
    console.log("💡 Now users can achieve ranks and receive weekly rewards.");
    console.log("=".repeat(80));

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
    createRankRewards();
  })
  .catch((error) => {
    console.error("❌ MongoDB connection error:", error.message);
    process.exit(1);
  });

