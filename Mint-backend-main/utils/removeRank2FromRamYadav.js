/**
 * Remove Rank 2 (XPeo-02) from Ram Yadav (ID: 55763504)
 * This will completely remove all Rank 2 related data
 */
const mongoose = require("mongoose");
require("dotenv").config();
const { UserModel } = require("../models/user.model");
const { RewardModel } = require("../models/reward.model");
const { IncomeModel } = require("../models/income.model");
const { CommissionIncome } = require("../models/commission.model");

const userId = "55763504"; // Ram Yadav's ID

async function removeRank2() {
  try {
    console.log("=".repeat(80));
    console.log("🚀 REMOVING RANK 2 FROM RAM YADAV");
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

    // Check if user has Rank 2
    if (!rank2Reward.users.includes(user._id)) {
      console.log("ℹ️ User does not have Rank 2 assigned");
      return;
    }

    // Find CommissionIncome record for Rank 2
    const rank2Commission = await CommissionIncome.findOne({
      user: user._id,
      type: "Rank Reward",
      reward: rank2Reward._id
    });

    if (rank2Commission) {
      console.log(`✅ Found CommissionIncome record: ${rank2Commission.id}`);
      console.log(`   Status: ${rank2Commission.status}`);
      console.log(`   Income: $${rank2Commission.income}`);
      console.log(`   Created: ${rank2Commission.createdAt}`);
      
      // Delete CommissionIncome record
      await CommissionIncome.deleteOne({ _id: rank2Commission._id });
      console.log(`✅ Deleted CommissionIncome record: ${rank2Commission.id}`);
    } else {
      console.log("ℹ️ No CommissionIncome record found for Rank 2");
    }

    // Remove user from Rank 2 reward
    rank2Reward.users = rank2Reward.users.filter(
      userId => userId.toString() !== user._id.toString()
    );
    await rank2Reward.save();
    console.log(`✅ Removed user from Rank 2 reward users array`);

    // Update user rank eligibility
    if (user.rankEligibility) {
      if (user.rankEligibility.rank2Achieved) {
        user.rankEligibility.rank2Achieved = false;
        console.log(`✅ Set rank2Achieved to false`);
      }
      
      // Reset carry forward (since Rank 2 is being removed, carry forward should be from Rank 1)
      // Get Rank 1 carry forward if exists
      const rank1Reward = await RewardModel.findOne({ 
        type: "Rank Reward", 
        rankNumber: 1, 
        status: true 
      });
      
      if (rank1Reward && rank1Reward.users.includes(user._id)) {
        const rank1Commission = await CommissionIncome.findOne({
          user: user._id,
          type: "Rank Reward",
          reward: rank1Reward._id
        });
        
        if (rank1Commission && rank1Commission.legBreakdown) {
          const teamC = rank1Commission.legBreakdown.find(t => t.team === 'C');
          const rank1CarryForwardC = teamC?.excessBusiness || 0;
          
          // Update carry forward to Rank 1's Team C excess (since Rank 2 is removed)
          if (!user.rankEligibility.teamBusinessCarryForward) {
            user.rankEligibility.teamBusinessCarryForward = {
              teamA: 0,
              teamB: 0,
              teamC: 0
            };
          }
          user.rankEligibility.teamBusinessCarryForward.teamA = 0;
          user.rankEligibility.teamBusinessCarryForward.teamB = 0;
          user.rankEligibility.teamBusinessCarryForward.teamC = rank1CarryForwardC;
          
          console.log(`✅ Updated carry forward to Rank 1's Team C excess: $${rank1CarryForwardC}`);
        } else {
          // No Rank 1, reset carry forward to 0
          if (!user.rankEligibility.teamBusinessCarryForward) {
            user.rankEligibility.teamBusinessCarryForward = {
              teamA: 0,
              teamB: 0,
              teamC: 0
            };
          } else {
            user.rankEligibility.teamBusinessCarryForward.teamA = 0;
            user.rankEligibility.teamBusinessCarryForward.teamB = 0;
            user.rankEligibility.teamBusinessCarryForward.teamC = 0;
          }
          console.log(`✅ Reset carry forward to 0 (no Rank 1 found)`);
        }
      } else {
        // No Rank 1, reset carry forward to 0
        if (!user.rankEligibility.teamBusinessCarryForward) {
          user.rankEligibility.teamBusinessCarryForward = {
            teamA: 0,
            teamB: 0,
            teamC: 0
          };
        } else {
          user.rankEligibility.teamBusinessCarryForward.teamA = 0;
          user.rankEligibility.teamBusinessCarryForward.teamB = 0;
          user.rankEligibility.teamBusinessCarryForward.teamC = 0;
        }
        console.log(`✅ Reset carry forward to 0 (no Rank 1 found)`);
      }
    }
    
    await user.save();
    console.log(`✅ Updated user rank eligibility`);

    // Remove from income details
    const incomeDetails = await IncomeModel.findById(user.incomeDetails);
    if (incomeDetails && incomeDetails.rankRewardIncome) {
      if (rank2Commission) {
        incomeDetails.rankRewardIncome.history = incomeDetails.rankRewardIncome.history.filter(
          historyId => historyId.toString() !== rank2Commission._id.toString()
        );
        await incomeDetails.save();
        console.log(`✅ Removed Rank 2 from income details history`);
      }
    }

    // Check if there are any higher ranks (3+) that need to be removed
    // Since Rank 2 is required for Rank 3+, we should check and remove them too
    const higherRanks = await RewardModel.find({
      type: "Rank Reward",
      rankNumber: { $gte: 3 },
      status: true,
      users: user._id
    });

    if (higherRanks.length > 0) {
      console.log(`\n⚠️ Found ${higherRanks.length} higher rank(s) that require Rank 2:`);
      for (const higherRank of higherRanks) {
        console.log(`   - ${higherRank.title} (Rank ${higherRank.rankNumber})`);
        
        // Remove user from higher rank
        higherRank.users = higherRank.users.filter(
          userId => userId.toString() !== user._id.toString()
        );
        await higherRank.save();
        
        // Delete CommissionIncome for higher rank
        const higherRankCommission = await CommissionIncome.findOne({
          user: user._id,
          type: "Rank Reward",
          reward: higherRank._id
        });
        
        if (higherRankCommission) {
          await CommissionIncome.deleteOne({ _id: higherRankCommission._id });
          console.log(`   ✅ Removed ${higherRank.title} CommissionIncome: ${higherRankCommission.id}`);
          
          // Remove from income details
          if (incomeDetails && incomeDetails.rankRewardIncome) {
            incomeDetails.rankRewardIncome.history = incomeDetails.rankRewardIncome.history.filter(
              historyId => historyId.toString() !== higherRankCommission._id.toString()
            );
          }
        }
      }
      
      if (incomeDetails) {
        await incomeDetails.save();
      }
      console.log(`✅ Removed all higher ranks that require Rank 2`);
    }

    console.log("\n✅✅✅ Rank 2 removal completed successfully!");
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
    removeRank2();
  })
  .catch((error) => {
    console.error("❌ MongoDB connection error:", error.message);
    process.exit(1);
  });


