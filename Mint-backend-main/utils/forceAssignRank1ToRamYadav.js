/**
 * Force assign Rank 1 to Ram Yadav
 * This will create the rank reward record with correct carry forward data
 */
const mongoose = require("mongoose");
require("dotenv").config();
const { UserModel } = require("../models/user.model");
const { RewardModel } = require("../models/reward.model");
const { IncomeModel } = require("../models/income.model");
const { CommissionIncome } = require("../models/commission.model");
const { calculateWeeklyTeamsABC } = require("./getteams.downline");
const { generateCustomId } = require("./generator.uniqueid");
const { NumberFixed } = require("./NumberFixed");

const userId = "55763504"; // Ram Yadav's ID

async function forceAssignRank1() {
  try {
    console.log("=".repeat(80));
    console.log("🚀 FORCE ASSIGNING RANK 1 TO RAM YADAV");
    console.log("=".repeat(80));
    console.log();

    // Find user
    const user = await UserModel.findOne({ id: userId });
    if (!user) {
      console.log("❌ User not found");
      return;
    }

    console.log(`✅ User found: ${user.username} (ID: ${user.id})`);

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

    // Check if already achieved
    if (rank1Reward.users.includes(user._id)) {
      console.log("✅ Rank 1 already achieved");
      
      // Check CommissionIncome record
      const existingReward = await CommissionIncome.findOne({
        user: user._id,
        type: "Rank Reward",
        reward: rank1Reward._id
      });

      if (existingReward) {
        console.log("✅ CommissionIncome record exists");
        console.log(`   ID: ${existingReward.id}`);
        console.log(`   Status: ${existingReward.status}`);
        
        // Show team breakdown
        if (existingReward.legBreakdown && Array.isArray(existingReward.legBreakdown)) {
          console.log("\n📊 Team Breakdown:");
          existingReward.legBreakdown.forEach(team => {
            console.log(`   Team ${team.team}:`);
            console.log(`      Available: $${team.availableBusiness}`);
            console.log(`      Used: $${team.usedBusiness}`);
            console.log(`      Excess: $${team.excessBusiness}`);
          });
        }
      }
      return;
    }

    // Get team business
    const teamsData = await calculateWeeklyTeamsABC(user._id);
    const teamABusiness = teamsData.teamABusiness || 0;
    const teamBBusiness = teamsData.teamBBusiness || 0;
    const teamCBusiness = teamsData.teamCBusiness || 0;
    const totalTeamBusiness = teamABusiness + teamBBusiness + teamCBusiness;

    console.log(`\n📊 Team Business:`);
    console.log(`   Team A: $${teamABusiness}`);
    console.log(`   Team B: $${teamBBusiness}`);
    console.log(`   Team C: $${teamCBusiness}`);
    console.log(`   Total: $${totalTeamBusiness}`);

    // Rank 1 targets
    const rank1Target = rank1Reward.investment; // 1250
    const requiredTeamA = rank1Target * 0.50; // 625
    const requiredTeamB = rank1Target * 0.25; // 312.50
    const requiredTeamC = rank1Target * 0.25; // 312.50

    console.log(`\n📋 Rank 1 Requirements:`);
    console.log(`   Target: $${rank1Target}`);
    console.log(`   Team A: $${requiredTeamA}`);
    console.log(`   Team B: $${requiredTeamB}`);
    console.log(`   Team C: $${requiredTeamC}`);

    // Check if total business is enough
    if (totalTeamBusiness < rank1Target) {
      console.log(`\n❌ Total business ($${totalTeamBusiness}) < Target ($${rank1Target})`);
      return;
    }

    // Calculate used business (50:25:25 of target)
    const usedTeamA = requiredTeamA;
    const usedTeamB = requiredTeamB;
    const usedTeamC = requiredTeamC;

    // Calculate excess with CASCADING
    const initialExcessTeamA = Math.max(0, teamABusiness - usedTeamA);
    const initialExcessTeamB = Math.max(0, teamBBusiness - usedTeamB);
    const initialExcessTeamC = Math.max(0, teamCBusiness - usedTeamC);

    // CASCADING: Team A excess -> Team B
    const finalExcessTeamB = initialExcessTeamB + initialExcessTeamA;

    // CASCADING: Team B excess (including from A) -> Team C
    const finalExcessTeamC = initialExcessTeamC + finalExcessTeamB;

    console.log(`\n💰 Excess Calculation (Cascading):`);
    console.log(`   Team A initial excess: $${initialExcessTeamA}`);
    console.log(`   Team B excess (after A cascade): $${finalExcessTeamB}`);
    console.log(`   Team C excess (after A+B cascade): $${finalExcessTeamC}`);

    // Calculate ratios for display
    const totalAvailable = teamABusiness + teamBBusiness + teamCBusiness;
    const actualTeamARatio = (teamABusiness / totalAvailable) * 100;
    const actualTeamBRatio = (teamBBusiness / totalAvailable) * 100;
    const actualTeamCRatio = (teamCBusiness / totalAvailable) * 100;

    // Create team breakdown
    const teamBreakdown = [
      {
        team: 'A',
        availableBusiness: teamABusiness,
        usedBusiness: usedTeamA,
        excessBusiness: initialExcessTeamA, // Original excess (cascades to Team B)
        percentage: actualTeamARatio
      },
      {
        team: 'B',
        availableBusiness: teamBBusiness,
        usedBusiness: usedTeamB,
        excessBusiness: finalExcessTeamB, // Includes Team A excess (cascades to Team C)
        percentage: actualTeamBRatio
      },
      {
        team: 'C',
        availableBusiness: teamCBusiness,
        usedBusiness: usedTeamC,
        excessBusiness: finalExcessTeamC, // Includes Team A + Team B excess (carries to next rank)
        percentage: actualTeamCRatio
      }
    ];

    // Get income details
    const incomeDetails = await IncomeModel.findById(user.incomeDetails);
    if (!incomeDetails) {
      console.log("❌ Income details not found");
      return;
    }

    // Create weekly distribution (20 weeks for Rank 1-2)
    const rewardWeeks = 20;
    const weeklyAmount = rank1Reward.rewardAmount / rewardWeeks; // 100 / 20 = 5 USDT
    const weeklyDistribution = [];
    for (let week = 1; week <= rewardWeeks; week++) {
      weeklyDistribution.push({
        week: week,
        paidDate: null,
        amount: weeklyAmount,
        status: 'Pending'
      });
    }

    // Create CommissionIncome record
    const id = generateCustomId({ prefix: 'XPEO-RNK', max: 14, min: 14 });
    const newReward = new CommissionIncome({
      id,
      user: user._id,
      reward: rank1Reward._id,
      amount: rank1Target, // Total business used
      income: 0, // Will be updated when weekly payments are made
      type: "Rank Reward",
      rewardPaid: "Pending",
      status: "Completed",
      legBreakdown: teamBreakdown, // Store team breakdown
      totalWeeks: rewardWeeks,
      weeklyDistribution: weeklyDistribution,
      currentWeek: 0
    });

    // Update income details
    incomeDetails.rankRewardIncome.history.push(newReward._id);
    
    // Mark user as achieved
    rank1Reward.users.push(user._id);
    
    // Update rank eligibility
    if (!user.rankEligibility) {
      user.rankEligibility = {
        isEligible: true,
        rank1Achieved: false,
        rank2Achieved: false,
        teamBusinessCarryForward: { teamA: 0, teamB: 0, teamC: 0 }
      };
    }
    user.rankEligibility.rank1Achieved = true;
    
    // Set carry forward for next rank (only Team C excess)
    user.rankEligibility.teamBusinessCarryForward.teamA = 0;
    user.rankEligibility.teamBusinessCarryForward.teamB = 0;
    user.rankEligibility.teamBusinessCarryForward.teamC = finalExcessTeamC;

    // Save everything
    await newReward.save();
    await incomeDetails.save();
    await rank1Reward.save();
    await user.save();

    console.log("\n✅ Rank 1 assigned successfully!");
    console.log(`   CommissionIncome ID: ${id}`);
    console.log(`   Weekly Amount: $${weeklyAmount} USDT`);
    console.log(`   Total Weeks: ${rewardWeeks}`);
    console.log(`   Carry Forward to Rank 2 (Team C): $${finalExcessTeamC.toFixed(2)}`);

    console.log("\n📊 Team Breakdown Stored:");
    teamBreakdown.forEach(team => {
      console.log(`   Team ${team.team}:`);
      console.log(`      Available: $${team.availableBusiness.toFixed(2)}`);
      console.log(`      Used: $${team.usedBusiness.toFixed(2)}`);
      console.log(`      Excess (for display): $${team.excessBusiness.toFixed(2)}`);
    });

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
    forceAssignRank1();
  })
  .catch((error) => {
    console.error("❌ MongoDB connection error:", error.message);
    process.exit(1);
  });

