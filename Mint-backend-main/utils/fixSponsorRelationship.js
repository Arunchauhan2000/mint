/**
 * Script to fix sponsor relationship issue
 * 
 * Issue: User 55623086 registered with referral code 55763504
 * but sponsor relationship is not showing and user is not in sponsor's team
 * 
 * This script will:
 * 1. Check current state of both users
 * 2. Fix the sponsor relationship
 * 3. Add user to sponsor's partners and team
 * 4. Update team hierarchy
 */

const mongoose = require("mongoose");
require("dotenv").config({ path: require("path").join(__dirname, "../.env") });
const { UserModel } = require("../models/user.model");
const connectDB = require("./config.db");

const USER_ID = "55623086"; // The user who needs to be fixed
const SPONSOR_REFERRAL_CODE = "55763504"; // The referral code used during registration

async function addToSponsorTeam(userId, sponsorId) {
  try {
    // Find the new user by userId
    const user = await UserModel.findById(userId);
    if (!user) {
      throw new Error("User not found.");
    }

    // Start with the first sponsor
    let sponsor = await UserModel.findById(sponsorId);
    if (!sponsor) {
      throw new Error("Sponsor not found.");
    }

    // Iterate through the sponsors and update the team count for each one
    while (sponsor !== null) {
      // Add user to sponsor's total team count
      sponsor.totalTeam += 1;
      
      // Add the user to the sponsor's team list (if not already present)
      if (!sponsor.teamMembers.includes(userId)) {
        sponsor.teamMembers.push(userId);
      }
      
      await sponsor.save();

      // Move to the next sponsor (sponsor of the current sponsor)
      sponsor = sponsor.sponsor ? await UserModel.findById(sponsor.sponsor) : null;
    }

    console.log(`✅ Successfully added user ${userId} to sponsor's team hierarchy.`);
    
  } catch (error) {
    console.error("❌ Error adding user to sponsor team:", error.message);
    throw error;
  }
}

async function diagnoseAndFix() {
  try {
    // Connect to database
    await connectDB();
    console.log("\n🔍 Starting diagnosis and fix...\n");

    // Step 1: Find the user by ID
    console.log(`📋 Step 1: Finding user with ID: ${USER_ID}`);
    const user = await UserModel.findOne({ id: USER_ID });
    
    if (!user) {
      console.error(`❌ User with ID ${USER_ID} not found!`);
      process.exit(1);
    }
    
    console.log(`✅ User found: ${user.username || 'N/A'} (${user._id})`);
    console.log(`   Current sponsor: ${user.sponsor || 'NONE'}`);
    console.log(`   Referral link: ${user.referralLink || 'N/A'}`);
    console.log(`   Created at: ${user.createdAt}\n`);

    // Step 2: Find the sponsor by referral code
    console.log(`📋 Step 2: Finding sponsor with referral code: ${SPONSOR_REFERRAL_CODE}`);
    const sponsor = await UserModel.findOne({ 
      $or: [
        { referralLink: SPONSOR_REFERRAL_CODE },
        { id: SPONSOR_REFERRAL_CODE }
      ]
    });
    
    if (!sponsor) {
      console.error(`❌ Sponsor with referral code ${SPONSOR_REFERRAL_CODE} not found!`);
      console.log(`   Searching by ID instead...`);
      const sponsorById = await UserModel.findOne({ id: SPONSOR_REFERRAL_CODE });
      if (!sponsorById) {
        console.error(`❌ Sponsor not found by referral code or ID!`);
        process.exit(1);
      }
      console.log(`✅ Sponsor found by ID: ${sponsorById.username || 'N/A'} (${sponsorById._id})`);
      console.log(`   Sponsor referral link: ${sponsorById.referralLink || 'N/A'}`);
      console.log(`   Sponsor ID: ${sponsorById.id || 'N/A'}\n`);
      
      // Use sponsorById
      const sponsorId = sponsorById._id;
      
      // Step 3: Check current relationship
      console.log(`📋 Step 3: Checking current relationship...`);
      const currentSponsor = user.sponsor ? await UserModel.findById(user.sponsor) : null;
      
      if (currentSponsor) {
        console.log(`   Current sponsor: ${currentSponsor.id} (${currentSponsor.username || 'N/A'})`);
        if (currentSponsor._id.toString() === sponsorId.toString()) {
          console.log(`   ✅ Sponsor relationship is already correct!`);
        } else {
          console.log(`   ⚠️  Sponsor relationship is incorrect!`);
          console.log(`   Expected: ${sponsorById.id}, Found: ${currentSponsor.id}`);
        }
      } else {
        console.log(`   ❌ No sponsor relationship found!`);
      }
      
      // Step 4: Fix the relationship
      console.log(`\n📋 Step 4: Fixing sponsor relationship...`);
      
      // Remove user from old sponsor's partners if exists
      if (user.sponsor && user.sponsor.toString() !== sponsorId.toString()) {
        const oldSponsor = await UserModel.findById(user.sponsor);
        if (oldSponsor) {
          oldSponsor.partners = oldSponsor.partners.filter(
            p => p.toString() !== user._id.toString()
          );
          await oldSponsor.save();
          console.log(`   ✅ Removed user from old sponsor's partners`);
        }
      }
      
      // Set new sponsor
      user.sponsor = sponsorId;
      await user.save();
      console.log(`   ✅ Set sponsor to ${sponsorById.id}`);
      
      // Add user to sponsor's partners if not already present
      if (!sponsorById.partners.includes(user._id)) {
        sponsorById.partners.push(user._id);
        await sponsorById.save();
        console.log(`   ✅ Added user to sponsor's partners array`);
      } else {
        console.log(`   ℹ️  User already in sponsor's partners array`);
      }
      
      // Step 5: Update team hierarchy
      console.log(`\n📋 Step 5: Updating team hierarchy...`);
      await addToSponsorTeam(user._id, sponsorId);
      
      // Step 6: Verify the fix
      console.log(`\n📋 Step 6: Verifying the fix...`);
      const updatedUser = await UserModel.findById(user._id)
        .populate({ path: "sponsor", select: "id username email -_id" });
      
      const updatedSponsor = await UserModel.findById(sponsorId);
      const isInPartners = updatedSponsor.partners.some(
        p => p.toString() === user._id.toString()
      );
      const isInTeam = updatedSponsor.teamMembers.some(
        t => t.toString() === user._id.toString()
      );
      
      console.log(`\n📊 Verification Results:`);
      console.log(`   User sponsor: ${updatedUser.sponsor ? updatedUser.sponsor.id : 'NONE'}`);
      console.log(`   User in sponsor's partners: ${isInPartners ? '✅ YES' : '❌ NO'}`);
      console.log(`   User in sponsor's teamMembers: ${isInTeam ? '✅ YES' : '❌ NO'}`);
      console.log(`   Sponsor's total team count: ${updatedSponsor.totalTeam}`);
      console.log(`   Sponsor's partners count: ${updatedSponsor.partners.length}`);
      
      if (updatedUser.sponsor && updatedUser.sponsor.id === sponsorById.id && isInPartners) {
        console.log(`\n✅ SUCCESS! Sponsor relationship has been fixed!`);
        console.log(`   User ${USER_ID} is now properly linked to sponsor ${SPONSOR_REFERRAL_CODE}`);
      } else {
        console.log(`\n⚠️  WARNING! Some relationships may not be fully established.`);
      }
      
      process.exit(0);
    } else {
      console.log(`✅ Sponsor found: ${sponsor.username || 'N/A'} (${sponsor._id})`);
      console.log(`   Sponsor referral link: ${sponsor.referralLink || 'N/A'}`);
      console.log(`   Sponsor ID: ${sponsor.id || 'N/A'}\n`);
      
      const sponsorId = sponsor._id;
      
      // Step 3: Check current relationship
      console.log(`📋 Step 3: Checking current relationship...`);
      const currentSponsor = user.sponsor ? await UserModel.findById(user.sponsor) : null;
      
      if (currentSponsor) {
        console.log(`   Current sponsor: ${currentSponsor.id} (${currentSponsor.username || 'N/A'})`);
        if (currentSponsor._id.toString() === sponsorId.toString()) {
          console.log(`   ✅ Sponsor relationship is already correct!`);
        } else {
          console.log(`   ⚠️  Sponsor relationship is incorrect!`);
          console.log(`   Expected: ${sponsor.id}, Found: ${currentSponsor.id}`);
        }
      } else {
        console.log(`   ❌ No sponsor relationship found!`);
      }
      
      // Step 4: Fix the relationship
      console.log(`\n📋 Step 4: Fixing sponsor relationship...`);
      
      // Remove user from old sponsor's partners if exists
      if (user.sponsor && user.sponsor.toString() !== sponsorId.toString()) {
        const oldSponsor = await UserModel.findById(user.sponsor);
        if (oldSponsor) {
          oldSponsor.partners = oldSponsor.partners.filter(
            p => p.toString() !== user._id.toString()
          );
          await oldSponsor.save();
          console.log(`   ✅ Removed user from old sponsor's partners`);
        }
      }
      
      // Set new sponsor
      user.sponsor = sponsorId;
      await user.save();
      console.log(`   ✅ Set sponsor to ${sponsor.id}`);
      
      // Add user to sponsor's partners if not already present
      if (!sponsor.partners.includes(user._id)) {
        sponsor.partners.push(user._id);
        await sponsor.save();
        console.log(`   ✅ Added user to sponsor's partners array`);
      } else {
        console.log(`   ℹ️  User already in sponsor's partners array`);
      }
      
      // Step 5: Update team hierarchy
      console.log(`\n📋 Step 5: Updating team hierarchy...`);
      await addToSponsorTeam(user._id, sponsorId);
      
      // Step 6: Verify the fix
      console.log(`\n📋 Step 6: Verifying the fix...`);
      const updatedUser = await UserModel.findById(user._id)
        .populate({ path: "sponsor", select: "id username email -_id" });
      
      const updatedSponsor = await UserModel.findById(sponsorId);
      const isInPartners = updatedSponsor.partners.some(
        p => p.toString() === user._id.toString()
      );
      const isInTeam = updatedSponsor.teamMembers.some(
        t => t.toString() === user._id.toString()
      );
      
      console.log(`\n📊 Verification Results:`);
      console.log(`   User sponsor: ${updatedUser.sponsor ? updatedUser.sponsor.id : 'NONE'}`);
      console.log(`   User in sponsor's partners: ${isInPartners ? '✅ YES' : '❌ NO'}`);
      console.log(`   User in sponsor's teamMembers: ${isInTeam ? '✅ YES' : '❌ NO'}`);
      console.log(`   Sponsor's total team count: ${updatedSponsor.totalTeam}`);
      console.log(`   Sponsor's partners count: ${updatedSponsor.partners.length}`);
      
      if (updatedUser.sponsor && updatedUser.sponsor.id === sponsor.id && isInPartners) {
        console.log(`\n✅ SUCCESS! Sponsor relationship has been fixed!`);
        console.log(`   User ${USER_ID} is now properly linked to sponsor ${SPONSOR_REFERRAL_CODE}`);
      } else {
        console.log(`\n⚠️  WARNING! Some relationships may not be fully established.`);
      }
      
      process.exit(0);
    }
    
  } catch (error) {
    console.error("\n❌ Error during diagnosis and fix:", error);
    process.exit(1);
  }
}

// Run the script
diagnoseAndFix();



