/**
 * Fix Ram Yadav's Rank 1 CommissionIncome record to have correct team breakdown
 */
const mongoose = require("mongoose");
require("dotenv").config();
const { UserModel } = require("../models/user.model");
const { RewardModel } = require("../models/reward.model");
const { CommissionIncome } = require("../models/commission.model");
const { calculateWeeklyTeamsABC } = require("./getteams.downline");

const userId = "55763504"; // Ram Yadav's ID

async function fixTeamBreakdown() {
  try {
    console.log("=".repeat(80));
    console.log("🔧 FIXING RAM YADAV'S RANK 1 TEAM BREAKDOWN");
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

    // Get Rank 1 CommissionIncome
    const rank1Commission = await CommissionIncome.findOne({
      user: user._id,
      type: "Rank Reward",
      reward: rank1Reward._id
    });

    if (!rank1Commission) {
      console.log("❌ Rank 1 CommissionIncome not found");
      return;
    }

    console.log("✅ Found Rank 1 CommissionIncome:", rank1Commission.id);
    console.log();

    // Get current team business (this is what was used when rank was achieved)
    const teamsData = await calculateWeeklyTeamsABC(user._id);
    const currentTeamA = teamsData.teamABusiness || 0;
    const currentTeamB = teamsData.teamBBusiness || 0;
    const currentTeamC = teamsData.teamCBusiness || 0;

    console.log("📊 Current Team Business:");
    console.log("   Team A:", currentTeamA);
    console.log("   Team B:", currentTeamB);
    console.log("   Team C:", currentTeamC);
    console.log();

    // Rank 1 requirements: 50:25:25 ratio
    const requiredTeamA = rank1Reward.investment * 0.50; // 625
    const requiredTeamB = rank1Reward.investment * 0.25; // 312.5
    const requiredTeamC = rank1Reward.investment * 0.25; // 312.5

    console.log("📊 Rank 1 Requirements:");
    console.log("   Team A:", requiredTeamA);
    console.log("   Team B:", requiredTeamB);
    console.log("   Team C:", requiredTeamC);
    console.log();

    // Calculate used business (should be equal to required if rank was achieved)
    const usedTeamA = Math.min(currentTeamA, requiredTeamA);
    const usedTeamB = Math.min(currentTeamB, requiredTeamB);
    const usedTeamC = Math.min(currentTeamC, requiredTeamC);

    // Calculate excess (cascading)
    const initialExcessTeamA = Math.max(0, currentTeamA - requiredTeamA);
    const initialExcessTeamB = Math.max(0, currentTeamB - requiredTeamB);
    const finalExcessTeamB = initialExcessTeamB + initialExcessTeamA; // Team A excess cascades to Team B
    const initialExcessTeamC = Math.max(0, currentTeamC - requiredTeamC);
    const finalExcessTeamC = initialExcessTeamC + finalExcessTeamB; // Team B excess (including Team A) cascades to Team C

    // Calculate actual ratios
    const totalBusiness = currentTeamA + currentTeamB + currentTeamC;
    const actualTeamARatio = totalBusiness > 0 ? (currentTeamA / totalBusiness) * 100 : 0;
    const actualTeamBRatio = totalBusiness > 0 ? (currentTeamB / totalBusiness) * 100 : 0;
    const actualTeamCRatio = totalBusiness > 0 ? (currentTeamC / totalBusiness) * 100 : 0;

    // Create correct team breakdown
    const teamBreakdown = [
      {
        team: 'A',
        availableBusiness: currentTeamA,
        usedBusiness: usedTeamA,
        excessBusiness: initialExcessTeamA, // Original excess (will cascade to Team B)
        percentage: actualTeamARatio
      },
      {
        team: 'B',
        availableBusiness: currentTeamB,
        usedBusiness: usedTeamB,
        excessBusiness: finalExcessTeamB, // Includes Team A excess (will cascade to Team C)
        percentage: actualTeamBRatio
      },
      {
        team: 'C',
        availableBusiness: currentTeamC,
        usedBusiness: usedTeamC,
        excessBusiness: finalExcessTeamC, // Includes Team A + Team B excess (carries to next rank)
        percentage: actualTeamCRatio
      }
    ];

    console.log("📊 Calculated Team Breakdown:");
    console.log("   Team A:", {
      availableBusiness: currentTeamA,
      usedBusiness: usedTeamA,
      excessBusiness: initialExcessTeamA,
      percentage: actualTeamARatio.toFixed(2) + "%"
    });
    console.log("   Team B:", {
      availableBusiness: currentTeamB,
      usedBusiness: usedTeamB,
      excessBusiness: finalExcessTeamB,
      percentage: actualTeamBRatio.toFixed(2) + "%"
    });
    console.log("   Team C:", {
      availableBusiness: currentTeamC,
      usedBusiness: usedTeamC,
      excessBusiness: finalExcessTeamC,
      percentage: actualTeamCRatio.toFixed(2) + "%"
    });
    console.log();

    // Update the CommissionIncome record
    rank1Commission.legBreakdown = teamBreakdown;
    await rank1Commission.save();

    console.log("✅ Team Breakdown Updated Successfully!");
    console.log();
    console.log("📊 Expected Carry Forward to Rank 2:");
    console.log("   Team A: 0 (cascades to Team B)");
    console.log("   Team B: 0 (cascades to Team C)");
    console.log("   Team C:", finalExcessTeamC, "(carries to next rank)");
    console.log();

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
    fixTeamBreakdown();
  })
  .catch((error) => {
    console.error("❌ MongoDB connection error:", error.message);
    process.exit(1);
  });

