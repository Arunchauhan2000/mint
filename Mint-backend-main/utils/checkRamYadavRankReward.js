/**
 * Diagnostic Script: Check why Ram Yadav (ID: 55763504) is not getting Rank 1 Reward
 * 
 * This script checks:
 * 1. User basic eligibility (investment, active status)
 * 2. Rank eligibility status
 * 3. Team A, B, C business calculation
 * 4. Rank 1 criteria (50:25:25 ratio, total business >= 1250)
 * 5. Deadline check (30 days from activation)
 * 6. Reward model status
 */

const mongoose = require("mongoose");
require("dotenv").config();
const { UserModel } = require("../models/user.model");
const { RewardModel } = require("../models/reward.model");
const { IncomeModel } = require("../models/income.model");
const { CommissionIncome } = require("../models/commission.model");
const { calculateWeeklyTeamsABC } = require("./getteams.downline");

const userId = "55763504"; // Ram Yadav's ID

async function checkRamYadavRankReward() {
  try {
    console.log("=".repeat(80));
    console.log("🔍 CHECKING RAM YADAV (ID: 55763504) RANK 1 REWARD ELIGIBILITY");
    console.log("=".repeat(80));
    console.log();

    // Step 1: Find User - Try multiple ways
    console.log("🔍 Searching for user...");
    let user = await UserModel.findOne({ id: userId });
    
    if (!user) {
      user = await UserModel.findOne({ referralLink: userId });
    }
    
    if (!user) {
      // Try by username (case insensitive)
      user = await UserModel.findOne({ username: /^Ram Yadav$/i });
    }
    if (!user) {
      console.log("❌ User not found with ID:", userId);
      console.log("   Trying to find by username: Ram Yadav");
      
      // List all users with similar names
      const similarUsers = await UserModel.find({ 
        $or: [
          { username: /ram/i },
          { username: /yadav/i },
          { id: /55763504/ },
          { referralLink: /55763504/ }
        ]
      }).select('id username referralLink email mobile').limit(20);
      
      if (similarUsers.length > 0) {
        console.log(`\n   Found ${similarUsers.length} similar users:`);
        similarUsers.forEach(u => {
          console.log(`      - ID: ${u.id}, Username: ${u.username}, ReferralLink: ${u.referralLink || 'N/A'}`);
        });
      } else {
        console.log("   No similar users found.");
      }
      
      if (!user) {
        console.log("\n❌ User not found. Please verify:");
        console.log("   1. User ID is correct: 55763504");
        console.log("   2. Username is correct: Ram Yadav");
        console.log("   3. Database connection is correct");
        console.log("\n💡 Try searching in admin panel or database directly.");
        return;
      }
    }
    
    console.log("✅ User found!");

    console.log("✅ User Found:");
    console.log(`   Username: ${user.username}`);
    console.log(`   ID: ${user.id}`);
    console.log(`   Investment: ₹${user.investment || 0}`);
    console.log(`   Active: ${user.active?.isActive ? "Yes" : "No"}`);
    console.log(`   Verified: ${user.active?.isVerified ? "Yes" : "No"}`);
    console.log(`   Blocked: ${user.active?.isBlocked ? "Yes" : "No"}`);
    console.log(`   Active Date: ${user.active?.activeDate || "Not set"}`);
    console.log();

    // Step 2: Check Basic Eligibility
    console.log("📋 STEP 1: BASIC ELIGIBILITY CHECK");
    console.log("-".repeat(80));

    if (!user.active?.isActive) {
      console.log("❌ User is NOT active");
      return;
    }
    if (!user.active?.activeDate) {
      console.log("❌ User active date is NOT set");
      return;
    }
    if (user.investment < 50) {
      console.log(`❌ User investment (₹${user.investment}) < ₹50`);
      return;
    }
    console.log("✅ Basic eligibility: PASSED");
    console.log();

    // Step 3: Check Rank Eligibility
    console.log("📋 STEP 2: RANK ELIGIBILITY CHECK");
    console.log("-".repeat(80));

    if (!user.rankEligibility) {
      console.log("⚠️  rankEligibility object not found - initializing...");
      user.rankEligibility = {
        isEligible: true,
        rank1Achieved: false,
        rank2Achieved: false,
        rank1Deadline: null,
        rank2Deadline: null,
        teamBusinessCarryForward: { teamA: 0, teamB: 0, teamC: 0 }
      };
      await user.save();
    }

    if (user.rankEligibility.isEligible === false) {
      console.log("❌ User is marked as NOT eligible for rank rewards");
      console.log(`   Reason: Likely missed Rank 1 or Rank 2 deadline`);
      return;
    }

    // Check Rank 1 deadline
    const now = new Date();
    const activeDate = user.active.activeDate;
    let rank1Deadline = user.rankEligibility.rank1Deadline;

    if (!rank1Deadline && activeDate) {
      rank1Deadline = new Date(activeDate);
      rank1Deadline.setDate(activeDate.getDate() + 30);
      user.rankEligibility.rank1Deadline = rank1Deadline;
      await user.save();
      console.log("⚠️  Rank 1 deadline was not set - setting it now");
    }

    if (rank1Deadline) {
      const daysRemaining = Math.ceil((rank1Deadline - now) / (1000 * 60 * 60 * 24));
      console.log(`   Rank 1 Deadline: ${rank1Deadline.toISOString()}`);
      console.log(`   Days Remaining: ${daysRemaining} days`);
      
      if (now > rank1Deadline) {
        if (!user.rankEligibility.rank1Achieved) {
          console.log("❌ Rank 1 deadline PASSED and rank NOT achieved - User is permanently ineligible");
          return;
        } else {
          console.log("✅ Rank 1 deadline passed BUT rank already achieved");
        }
      } else {
        console.log("✅ Rank 1 deadline NOT passed yet");
      }
    }

    console.log(`   Rank Eligibility Status: ${user.rankEligibility.isEligible ? "ELIGIBLE" : "NOT ELIGIBLE"}`);
    console.log(`   Rank 1 Achieved: ${user.rankEligibility.rank1Achieved ? "Yes" : "No"}`);
    console.log(`   Rank 2 Achieved: ${user.rankEligibility.rank2Achieved ? "Yes" : "No"}`);
    console.log();

    // Step 4: Check Income Details
    console.log("📋 STEP 3: INCOME DETAILS CHECK");
    console.log("-".repeat(80));

    const incomeDetails = await IncomeModel.findById(user.incomeDetails);
    if (!incomeDetails) {
      console.log("❌ Income details not found");
      return;
    }
    console.log("✅ Income details found");
    console.log();

    // Step 5: Calculate Team A, B, C Business
    console.log("📋 STEP 4: TEAM BUSINESS CALCULATION");
    console.log("-".repeat(80));

    const teamsData = await calculateWeeklyTeamsABC(user._id);
    const teamABusiness = teamsData.teamABusiness || 0;
    const teamBBusiness = teamsData.teamBBusiness || 0;
    const teamCBusiness = teamsData.teamCBusiness || 0;
    const totalTeamBusiness = teamABusiness + teamBBusiness + teamCBusiness;

    console.log(`   Team A Business: $${teamABusiness.toFixed(2)}`);
    console.log(`   Team B Business: $${teamBBusiness.toFixed(2)}`);
    console.log(`   Team C Business: $${teamCBusiness.toFixed(2)}`);
    console.log(`   Total Team Business: $${totalTeamBusiness.toFixed(2)}`);
    console.log();

    if (totalTeamBusiness === 0) {
      console.log("❌ No team business found - User has no direct referrals or they have no investment");
      return;
    }

    // Step 6: Check Rank 1 Reward Model
    console.log("📋 STEP 5: RANK 1 REWARD MODEL CHECK");
    console.log("-".repeat(80));

    const rank1Reward = await RewardModel.findOne({ 
      type: "Rank Reward", 
      rankNumber: 1, 
      status: true 
    });

    if (!rank1Reward) {
      console.log("❌ Rank 1 reward model not found or not active");
      return;
    }

    console.log(`   Rank 1 Title: ${rank1Reward.title}`);
    console.log(`   Rank 1 Investment Required: $${rank1Reward.investment}`);
    console.log(`   Rank 1 Reward Amount: $${rank1Reward.rewardAmount}`);
    console.log(`   Rank 1 Status: ${rank1Reward.status ? "Active" : "Inactive"}`);
    console.log(`   Users who achieved: ${rank1Reward.users.length}`);
    console.log(`   Has Ram Yadav achieved: ${rank1Reward.users.includes(user._id) ? "Yes" : "No"}`);
    console.log();

    // Step 7: Check if already achieved
    if (rank1Reward.users.includes(user._id)) {
      console.log("✅ User has already achieved Rank 1");
      
      // Check CommissionIncome record
      const existingReward = await CommissionIncome.findOne({
        user: user._id,
        type: "Rank Reward",
        reward: rank1Reward._id
      });

      if (existingReward) {
        console.log("✅ CommissionIncome record found:");
        console.log(`   ID: ${existingReward.id}`);
        console.log(`   Status: ${existingReward.status}`);
        console.log(`   Reward Paid: ${existingReward.rewardPaid}`);
        console.log(`   Total Weeks: ${existingReward.totalWeeks}`);
        console.log(`   Current Week: ${existingReward.currentWeek}`);
      } else {
        console.log("⚠️  CommissionIncome record NOT found - Reward assigned but record missing!");
      }
      return;
    }

    // Step 8: Check Rank 1 Criteria (50:25:25 ratio + total business >= 1250)
    console.log("📋 STEP 6: RANK 1 CRITERIA CHECK");
    console.log("-".repeat(80));

    const rank1Target = rank1Reward.investment; // Should be 1250
    console.log(`   Rank 1 Target: $${rank1Target}`);

    // Get carry-forward
    const carryForwardA = user.rankEligibility.teamBusinessCarryForward?.teamA || 0;
    const carryForwardB = user.rankEligibility.teamBusinessCarryForward?.teamB || 0;
    const carryForwardC = user.rankEligibility.teamBusinessCarryForward?.teamC || 0;

    console.log(`   Carry Forward A: $${carryForwardA.toFixed(2)}`);
    console.log(`   Carry Forward B: $${carryForwardB.toFixed(2)}`);
    console.log(`   Carry Forward C: $${carryForwardC.toFixed(2)}`);

    // Add carry-forward to current business
    const availableTeamA = teamABusiness + carryForwardA;
    const availableTeamB = teamBBusiness + carryForwardB;
    const availableTeamC = teamCBusiness + carryForwardC;
    const totalAvailableBusiness = availableTeamA + availableTeamB + availableTeamC;

    console.log(`   Available Team A (with carry-forward): $${availableTeamA.toFixed(2)}`);
    console.log(`   Available Team B (with carry-forward): $${availableTeamB.toFixed(2)}`);
    console.log(`   Available Team C (with carry-forward): $${availableTeamC.toFixed(2)}`);
    console.log(`   Total Available Business: $${totalAvailableBusiness.toFixed(2)}`);
    console.log();

    // Check 1: Total business >= target
    if (totalAvailableBusiness < rank1Target) {
      console.log(`❌ Total available business ($${totalAvailableBusiness.toFixed(2)}) < Rank 1 target ($${rank1Target})`);
      console.log(`   Shortfall: $${(rank1Target - totalAvailableBusiness).toFixed(2)}`);
      return;
    }
    console.log(`✅ Total business check: PASSED ($${totalAvailableBusiness.toFixed(2)} >= $${rank1Target})`);

    // Check 2: 50:25:25 ratio
    const actualTeamARatio = (availableTeamA / totalAvailableBusiness) * 100;
    const actualTeamBRatio = (availableTeamB / totalAvailableBusiness) * 100;
    const actualTeamCRatio = (availableTeamC / totalAvailableBusiness) * 100;

    console.log(`   Actual Team A Ratio: ${actualTeamARatio.toFixed(2)}% (Required: 50%)`);
    console.log(`   Actual Team B Ratio: ${actualTeamBRatio.toFixed(2)}% (Required: 25%)`);
    console.log(`   Actual Team C Ratio: ${actualTeamCRatio.toFixed(2)}% (Required: 25%)`);

    const ratioTolerance = 5;
    const isTeamAValid = Math.abs(actualTeamARatio - 50) <= ratioTolerance;
    const isTeamBValid = Math.abs(actualTeamBRatio - 25) <= ratioTolerance;
    const isTeamCValid = Math.abs(actualTeamCRatio - 25) <= ratioTolerance;

    if (!isTeamAValid || !isTeamBValid || !isTeamCValid) {
      console.log("❌ Ratio check FAILED:");
      if (!isTeamAValid) {
        console.log(`   Team A: ${actualTeamARatio.toFixed(2)}% (Required: 50% ± ${ratioTolerance}%)`);
      }
      if (!isTeamBValid) {
        console.log(`   Team B: ${actualTeamBRatio.toFixed(2)}% (Required: 25% ± ${ratioTolerance}%)`);
      }
      if (!isTeamCValid) {
        console.log(`   Team C: ${actualTeamCRatio.toFixed(2)}% (Required: 25% ± ${ratioTolerance}%)`);
      }
      return;
    }
    console.log("✅ Ratio check: PASSED (50:25:25 with ±5% tolerance)");
    console.log();

    // Step 9: Summary
    console.log("=".repeat(80));
    console.log("📊 SUMMARY");
    console.log("=".repeat(80));
    console.log("✅ All criteria PASSED - User SHOULD be eligible for Rank 1");
    console.log();
    console.log("🔍 POSSIBLE REASONS WHY REWARD NOT ASSIGNED:");
    console.log("   1. Cron job (6:13 AM IST daily) has not run yet");
    console.log("   2. Cron job failed silently");
    console.log("   3. Error in rankRewardCalculate function");
    console.log("   4. Database transaction issue");
    console.log();
    console.log("💡 SOLUTION:");
    console.log("   Run: node utils/levelIncome.calculation.js (or call rankRewardCalculate manually)");
    console.log("   Or wait for next cron run at 6:13 AM IST");
    console.log();

  } catch (error) {
    console.error("❌ Error:", error);
    console.error("Stack:", error.stack);
  } finally {
    mongoose.connection.close();
  }
}

// Connect to database and run
mongoose.connect(process.env.MONGO_URI || process.env.DATABASE_URL || "mongodb://localhost:27017/xpeo")
  .then(() => {
    console.log("✅ Connected to MongoDB");
    checkRamYadavRankReward();
  })
  .catch((error) => {
    console.error("❌ MongoDB connection error:", error);
    process.exit(1);
  });

