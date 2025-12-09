/**
 * Find Ram Yadav user in database
 */
const mongoose = require("mongoose");
require("dotenv").config();
const { UserModel } = require("../models/user.model");

async function findRamYadav() {
  try {
    console.log("=".repeat(80));
    console.log("🔍 SEARCHING FOR RAM YADAV IN DATABASE");
    console.log("=".repeat(80));
    console.log();

    // Search by username (case insensitive, partial match)
    console.log("📋 Searching by username 'Ram Yadav'...");
    const byUsername = await UserModel.find({ 
      username: /ram.*yadav|yadav.*ram/i 
    }).select('id username email mobile investment active').limit(10);
    
    if (byUsername.length > 0) {
      console.log(`✅ Found ${byUsername.length} user(s) by username:`);
      byUsername.forEach((u, i) => {
        console.log(`\n   ${i + 1}. ID: ${u.id}`);
        console.log(`      Username: ${u.username}`);
        console.log(`      Email: ${u.email || 'N/A'}`);
        console.log(`      Mobile: ${u.mobile || 'N/A'}`);
        console.log(`      Investment: ₹${u.investment || 0}`);
        console.log(`      Active: ${u.active?.isActive ? 'Yes' : 'No'}`);
        console.log(`      Verified: ${u.active?.isVerified ? 'Yes' : 'No'}`);
      });
    } else {
      console.log("❌ No users found by username");
    }

    // Search by ID (exact and partial)
    console.log("\n📋 Searching by ID containing '55763504'...");
    const byId = await UserModel.find({ 
      $or: [
        { id: '55763504' },
        { id: /55763504/ },
        { referralLink: '55763504' },
        { referralLink: /55763504/ }
      ]
    }).select('id username email mobile investment active referralLink').limit(10);
    
    if (byId.length > 0) {
      console.log(`✅ Found ${byId.length} user(s) by ID:`);
      byId.forEach((u, i) => {
        console.log(`\n   ${i + 1}. ID: ${u.id}`);
        console.log(`      Username: ${u.username}`);
        console.log(`      ReferralLink: ${u.referralLink || 'N/A'}`);
        console.log(`      Email: ${u.email || 'N/A'}`);
        console.log(`      Investment: ₹${u.investment || 0}`);
      });
    } else {
      console.log("❌ No users found by ID");
    }

    // List all users with "Ram" in username
    console.log("\n📋 Searching all users with 'Ram' in username...");
    const allRam = await UserModel.find({ 
      username: /ram/i 
    }).select('id username email mobile investment').limit(20);
    
    if (allRam.length > 0) {
      console.log(`✅ Found ${allRam.length} user(s) with 'Ram' in username:`);
      allRam.forEach((u, i) => {
        console.log(`   ${i + 1}. ID: ${u.id}, Username: ${u.username}, Investment: ₹${u.investment || 0}`);
      });
    }

    // List all users with "Yadav" in username
    console.log("\n📋 Searching all users with 'Yadav' in username...");
    const allYadav = await UserModel.find({ 
      username: /yadav/i 
    }).select('id username email mobile investment').limit(20);
    
    if (allYadav.length > 0) {
      console.log(`✅ Found ${allYadav.length} user(s) with 'Yadav' in username:`);
      allYadav.forEach((u, i) => {
        console.log(`   ${i + 1}. ID: ${u.id}, Username: ${u.username}, Investment: ₹${u.investment || 0}`);
      });
    }

    console.log("\n" + "=".repeat(80));
    console.log("💡 If user not found, please verify:");
    console.log("   1. Correct user ID");
    console.log("   2. Correct username spelling");
    console.log("   3. Database connection");
    console.log("=".repeat(80));

  } catch (error) {
    console.error("❌ Error:", error.message);
  } finally {
    mongoose.connection.close();
  }
}

// Connect to database
mongoose.connect(process.env.MONGO_URI || process.env.DATABASE_URL || "mongodb://localhost:27017/xpeo")
  .then(() => {
    console.log("✅ Connected to MongoDB\n");
    findRamYadav();
  })
  .catch((error) => {
    console.error("❌ MongoDB connection error:", error.message);
    process.exit(1);
  });

