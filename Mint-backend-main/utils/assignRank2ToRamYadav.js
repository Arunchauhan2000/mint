/**
 * Force assign Rank 2 to Ram Yadav (ID: 55763504)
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

async function assignRank2() {
  try {
    console.log("=".repeat(80));
    console.log("🚀 FORCE ASSIGNING RANK 2 TO RAM YADAV");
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
      console.log("❌ User not found with ID:", userId);
      return;
    }

    console.log(`✅ User found: ${user.username} (ID: ${user.id})`);

    // Get Rank 2 reward
    const rank2Reward = await RewardModel.findOne({ 
      type: "Rank Reward", 
      rankNumber: 2, 
      status: true 
    });

    if (!rank2Reward) {
      console.log("❌ Rank 2 reward not found");
      return;
    }

    console.log(`✅ Rank 2 reward found: ${rank2Reward.title}`);

    // Check if already achieved
    if (rank2Reward.users.includes(user._id)) {
      console.log("✅ Rank 2 already achieved");
      
      // Check CommissionIncome record
      const existingReward = await CommissionIncome.findOne({
        user: user._id,
        type: "Rank Reward",
        reward: rank2Reward._id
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

    // Check if Rank 1 is achieved first
    const rank1Reward = await RewardModel.findOne({ 
      type: "Rank Reward", 
      rankNumber: 1, 
      status: true 
    });

    if (!rank1Reward || !rank1Reward.users.includes(user._id)) {
      console.log("❌ Rank 1 must be achieved first before Rank 2");
      console.log("💡 Please assign Rank 1 first using manuallyAssignRank1ToRamYadav.js");
      return;
    }

    console.log("✅ Rank 1 is already achieved");

    // Get Rank 1 carry forward
    const rank1Commission = await CommissionIncome.findOne({
      user: user._id,
      type: "Rank Reward",
      reward: rank1Reward._id
    });

    let carryForwardA = 0;
    let carryForwardB = 0;
    let carryForwardC = 0;

    if (rank1Commission && rank1Commission.legBreakdown) {
      const teamA = rank1Commission.legBreakdown.find(t => t.team === 'A');
      const teamB = rank1Commission.legBreakdown.find(t => t.team === 'B');
      const teamC = rank1Commission.legBreakdown.find(t => t.team === 'C');
      
      carryForwardA = teamA?.excessBusiness || 0;
      carryForwardB = teamB?.excessBusiness || 0;
      carryForwardC = teamC?.excessBusiness || 0;
      
      console.log(`\n📊 Rank 1 Carry Forward:`);
      console.log(`   Team A: $${carryForwardA}`);
      console.log(`   Team B: $${carryForwardB}`);
      console.log(`   Team C: $${carryForwardC}`);
    }

    // Get current team business
    const teamsData = await calculateWeeklyTeamsABC(user._id);
    const teamABusiness = teamsData.teamABusiness || 0;
    const teamBBusiness = teamsData.teamBBusiness || 0;
    const teamCBusiness = teamsData.teamCBusiness || 0;

    console.log(`\n📊 Current Team Business:`);
    console.log(`   Team A: $${teamABusiness}`);
    console.log(`   Team B: $${teamBBusiness}`);
    console.log(`   Team C: $${teamCBusiness}`);

    // Calculate available business (carry forward + current)
    const availableTeamA = carryForwardA + teamABusiness;
    const availableTeamB = carryForwardB + teamBBusiness;
    const availableTeamC = carryForwardC + teamCBusiness;
    const totalAvailableBusiness = availableTeamA + availableTeamB + availableTeamC;

    console.log(`\n📊 Available Business (Carry Forward + Current):`);
    console.log(`   Team A: $${availableTeamA} (${carryForwardA} + ${teamABusiness})`);
    console.log(`   Team B: $${availableTeamB} (${carryForwardB} + ${teamBBusiness})`);
    console.log(`   Team C: $${availableTeamC} (${carryForwardC} + ${teamCBusiness})`);
    console.log(`   Total: $${totalAvailableBusiness}`);

    // Rank 2 targets
    const rank2Target = rank2Reward.investment; // 3000
    const requiredTeamA = rank2Target * 0.50; // 1500
    const requiredTeamB = rank2Target * 0.25; // 750
    const requiredTeamC = rank2Target * 0.25; // 750

    console.log(`\n📋 Rank 2 Requirements:`);
    console.log(`   Target: $${rank2Target}`);
    console.log(`   Team A: $${requiredTeamA}`);
    console.log(`   Team B: $${requiredTeamB}`);
    console.log(`   Team C: $${requiredTeamC}`);

    // Check if total business is enough
    if (totalAvailableBusiness < rank2Target) {
      console.log(`\n❌ Insufficient business: $${totalAvailableBusiness} < $${rank2Target}`);
      return;
    }

    // Calculate used business (50:25:25 of target)
    const usedTeamA = requiredTeamA;
    const usedTeamB = requiredTeamB;
    const usedTeamC = requiredTeamC;

    // Calculate excess business (NO CASCADING - each team's excess goes to same team in next rank)
    const excessTeamA = Math.max(0, availableTeamA - usedTeamA);
    const excessTeamB = Math.max(0, availableTeamB - usedTeamB);
    const excessTeamC = Math.max(0, availableTeamC - usedTeamC);

    console.log(`\n📊 Excess Business (will carry forward to Rank 3):`);
    console.log(`   Team A: $${excessTeamA}`);
    console.log(`   Team B: $${excessTeamB}`);
    console.log(`   Team C: $${excessTeamC}`);

    // Calculate ratios for display
    const actualTeamARatio = (availableTeamA / totalAvailableBusiness) * 100;
    const actualTeamBRatio = (availableTeamB / totalAvailableBusiness) * 100;
    const actualTeamCRatio = (availableTeamC / totalAvailableBusiness) * 100;

    // Team breakdown
    const teamBreakdown = [
      {
        team: 'A',
        availableBusiness: availableTeamA,
        usedBusiness: usedTeamA,
        excessBusiness: excessTeamA,
        percentage: actualTeamARatio
      },
      {
        team: 'B',
        availableBusiness: availableTeamB,
        usedBusiness: usedTeamB,
        excessBusiness: excessTeamB,
        percentage: actualTeamBRatio
      },
      {
        team: 'C',
        availableBusiness: availableTeamC,
        usedBusiness: usedTeamC,
        excessBusiness: excessTeamC,
        percentage: actualTeamCRatio
      }
    ];

    // Set weeks (20 weeks for rank 1-2)
    const rewardWeeks = 20;
    const totalRewardAmount = rank2Reward.rewardAmount || 0;
    const weeklyAmount = totalRewardAmount / rewardWeeks;

    // Create weekly distribution
    const weeklyDistribution = [];
    for (let week = 1; week <= rewardWeeks; week++) {
      weeklyDistribution.push({
        week: week,
        paidDate: null,
        amount: weeklyAmount,
        status: 'Pending'
      });
    }

    // Get income details
    const incomeDetails = await IncomeModel.findById(user.incomeDetails);
    if (!incomeDetails) {
      console.log("❌ Income details not found");
      return;
    }

    // Create CommissionIncome entry
    const id = generateCustomId({ prefix: 'XPEO-RNK', max: 14, min: 14 });
    const newReward = new CommissionIncome({ 
      id, 
      user: user._id, 
      reward: rank2Reward._id, 
      amount: usedTeamA + usedTeamB + usedTeamC, // Total business used
      income: 0, // Will be updated when weekly payments are made
      type: "Rank Reward",
      rewardPaid: "Pending",
      status: "Completed",
      legBreakdown: teamBreakdown,
      totalWeeks: rewardWeeks,
      weeklyDistribution: weeklyDistribution,
      currentWeek: 0
    });

    // Save everything
    await newReward.save();
    incomeDetails.rankRewardIncome.history.push(newReward._id);
    await incomeDetails.save();
    rank2Reward.users.push(user._id);
    await rank2Reward.save();

    // Update user rank eligibility
    if (!user.rankEligibility) {
      user.rankEligibility = {};
    }
    user.rankEligibility.rank2Achieved = true;
    if (!user.rankEligibility.teamBusinessCarryForward) {
      user.rankEligibility.teamBusinessCarryForward = {
        teamA: 0,
        teamB: 0,
        teamC: 0
      };
    }
    // Update carry forward for next rank
    user.rankEligibility.teamBusinessCarryForward.teamA = excessTeamA;
    user.rankEligibility.teamBusinessCarryForward.teamB = excessTeamB;
    user.rankEligibility.teamBusinessCarryForward.teamC = excessTeamC;
    await user.save();

    console.log("\n✅✅✅ Rank 2 assigned successfully!");
    console.log(`   CommissionIncome ID: ${id}`);
    console.log(`   Status: Completed`);
    console.log(`   Weekly Amount: $${weeklyAmount}`);
    console.log(`   Total Weeks: ${rewardWeeks}`);
    console.log("\n📊 Final Team Breakdown:");
    teamBreakdown.forEach(team => {
      console.log(`   Team ${team.team}:`);
      console.log(`      Available: $${team.availableBusiness}`);
      console.log(`      Used: $${team.usedBusiness}`);
      console.log(`      Excess: $${team.excessBusiness} (will go to Rank 3 Team ${team.team})`);
    });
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
    assignRank2();
  })
  .catch((error) => {
    console.error("❌ MongoDB connection error:", error.message);
    process.exit(1);
  });

