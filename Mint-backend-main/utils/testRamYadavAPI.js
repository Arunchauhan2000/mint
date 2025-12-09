/**
 * Test API response for Ram Yadav to see actual data structure
 */
const mongoose = require("mongoose");
require("dotenv").config();
const { UserModel } = require("../models/user.model");
const { RewardModel } = require("../models/reward.model");
const { IncomeModel } = require("../models/income.model");
const { CommissionIncome } = require("../models/commission.model");
const { calculateWeeklyTeamsABC } = require("./getteams.downline");

const userId = "55763504"; // Ram Yadav's ID

async function testAPI() {
  try {
    console.log("=".repeat(80));
    console.log("🔍 TESTING API RESPONSE FOR RAM YADAV");
    console.log("=".repeat(80));
    console.log();

    // Find user
    const user = await UserModel.findOne({ 
      $or: [
        { id: userId },
        { referralLink: userId }
      ]
    });

    if (!user) {
      console.log("❌ User not found");
      return;
    }

    console.log("✅ User Found:", user.username);
    console.log();

    // Get current team business
    const teamsData = await calculateWeeklyTeamsABC(user._id);
    console.log("📊 Current Team Business:");
    console.log("   Team A:", teamsData.teamABusiness);
    console.log("   Team B:", teamsData.teamBBusiness);
    console.log("   Team C:", teamsData.teamCBusiness);
    console.log();

    // Get Rank 1 reward
    const rank1Reward = await RewardModel.findOne({ 
      type: "Rank Reward", 
      rankNumber: 1, 
      status: true 
    });

    if (!rank1Reward) {
      console.log("❌ Rank 1 reward not found");
      return;
    }

    console.log("✅ Rank 1 Reward Found:", rank1Reward.title);
    console.log("   Has Ram Yadav achieved:", rank1Reward.users.includes(user._id));
    console.log();

    // Get Rank 1 CommissionIncome
    const rank1Commission = await CommissionIncome.findOne({
      user: user._id,
      type: "Rank Reward",
      reward: rank1Reward._id
    }).populate('reward', 'rankNumber title investment rewardAmount');

    if (rank1Commission) {
      console.log("✅ Rank 1 CommissionIncome Found:");
      console.log("   ID:", rank1Commission.id);
      console.log("   Status:", rank1Commission.status);
      console.log("   legBreakdown:", JSON.stringify(rank1Commission.legBreakdown, null, 2));
      console.log();
      
      if (rank1Commission.legBreakdown && rank1Commission.legBreakdown.length > 0) {
        const teamA = rank1Commission.legBreakdown.find(t => t.team === 'A');
        const teamB = rank1Commission.legBreakdown.find(t => t.team === 'B');
        const teamC = rank1Commission.legBreakdown.find(t => t.team === 'C');
        
        console.log("📊 Team Breakdown from CommissionIncome:");
        console.log("   Team A:", {
          availableBusiness: teamA?.availableBusiness,
          usedBusiness: teamA?.usedBusiness,
          excessBusiness: teamA?.excessBusiness
        });
        console.log("   Team B:", {
          availableBusiness: teamB?.availableBusiness,
          usedBusiness: teamB?.usedBusiness,
          excessBusiness: teamB?.excessBusiness
        });
        console.log("   Team C:", {
          availableBusiness: teamC?.availableBusiness,
          usedBusiness: teamC?.usedBusiness,
          excessBusiness: teamC?.excessBusiness
        });
        console.log();
        
        // Calculate what should carry forward to Rank 2
        console.log("📊 Expected Carry Forward to Rank 2:");
        console.log("   Team A: 0 (cascades to Team B)");
        console.log("   Team B: 0 (cascades to Team C)");
        console.log("   Team C:", teamC?.excessBusiness, "(carries to next rank)");
      }
    } else {
      console.log("❌ Rank 1 CommissionIncome not found");
    }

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
    testAPI();
  })
  .catch((error) => {
    console.error("❌ MongoDB connection error:", error.message);
    process.exit(1);
  });

