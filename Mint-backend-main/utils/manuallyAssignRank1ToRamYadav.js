/**
 * Manually assign Rank 1 to Ram Yadav (ID: 55763504)
 * This will trigger the rank reward calculation
 */
const mongoose = require("mongoose");
require("dotenv").config();
const { UserModel } = require("../models/user.model");
const { rankRewardCalculate } = require("./levelIncome.calculation");

const userId = "55763504"; // Ram Yadav's ID

async function manuallyAssignRank1() {
  try {
    console.log("=".repeat(80));
    console.log("🚀 MANUALLY ASSIGNING RANK 1 TO RAM YADAV");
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

    console.log("✅ User Found:");
    console.log(`   Username: ${user.username}`);
    console.log(`   ID: ${user.id}`);
    console.log(`   MongoDB _id: ${user._id}`);
    console.log();

    // Call rank reward calculation
    console.log("🔄 Running rank reward calculation...");
    await rankRewardCalculate(user._id);
    
    console.log();
    console.log("✅ Rank reward calculation completed!");
    console.log("💡 Check database to verify Rank 1 was assigned.");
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
    manuallyAssignRank1();
  })
  .catch((error) => {
    console.error("❌ MongoDB connection error:", error.message);
    process.exit(1);
  });

