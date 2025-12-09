const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { UserModel } = require('../models/user.model');
const { calculateWeeklyTeamsABC } = require('./getteams.downline');

/**
 * Script to verify and check team distribution for all existing users
 * This script will:
 * 1. Fetch all users who have direct referrals
 * 2. Calculate team A, B, C for each user
 * 3. Display results and identify any issues
 */
async function verifyAndFixTeamDistribution() {
  try {
    // Connect to database
    await mongoose.connect(process.env.DATABASE_URL);
    console.log('✅ Connected to database\n');

    console.log('='.repeat(80));
    console.log('🔍 VERIFYING TEAM DISTRIBUTION FOR ALL USERS');
    console.log('='.repeat(80));

    // Get all users who have direct referrals
    const usersWithDirectReferrals = await UserModel.aggregate([
      {
        $lookup: {
          from: 'users',
          localField: '_id',
          foreignField: 'sponsor',
          as: 'directReferrals'
        }
      },
      {
        $match: {
          'directReferrals.0': { $exists: true } // At least one direct referral
        }
      },
      {
        $project: {
          _id: 1,
          id: 1,
          username: 1,
          email: 1,
          'directReferrals': { $size: '$directReferrals' }
        }
      }
    ]);

    console.log(`\n📊 Found ${usersWithDirectReferrals.length} users with direct referrals\n`);

    let totalProcessed = 0;
    let totalErrors = 0;
    let issuesFound = [];

    // Process users in batches to avoid memory issues
    const batchSize = 50;
    for (let i = 0; i < usersWithDirectReferrals.length; i += batchSize) {
      const batch = usersWithDirectReferrals.slice(i, i + batchSize);
      
      for (const user of batch) {
        try {
          const teamData = await calculateWeeklyTeamsABC(user._id);
          
          totalProcessed++;
          
          // Check for potential issues
          const issues = [];
          
          // Issue 1: Team A has more than 1 user (should only have highest)
          if (teamData.teamA.length > 1) {
            issues.push(`⚠️  Team A has ${teamData.teamA.length} users (should be 1)`);
          }
          
          // Issue 2: Team B has more than 1 user (should only have second highest)
          if (teamData.teamB.length > 1) {
            issues.push(`⚠️  Team B has ${teamData.teamB.length} users (should be 1)`);
          }
          
          // Issue 3: Check if inactive users are in Team A or B (should only be in Team C)
          const teamAInactive = teamData.teamA.filter(u => !u.active?.isActive || !u.active?.isVerified);
          const teamBInactive = teamData.teamB.filter(u => !u.active?.isActive || !u.active?.isVerified);
          
          if (teamAInactive.length > 0) {
            issues.push(`⚠️  Team A has ${teamAInactive.length} inactive user(s)`);
          }
          
          if (teamBInactive.length > 0) {
            issues.push(`⚠️  Team B has ${teamBInactive.length} inactive user(s)`);
          }
          
          // Issue 4: Check if team business sorting is correct
          if (teamData.teamA.length > 0 && teamData.teamB.length > 0) {
            const teamABusiness = teamData.teamA[0]?.totalBusiness || 0;
            const teamBBusiness = teamData.teamB[0]?.totalBusiness || 0;
            
            if (teamBBusiness > teamABusiness) {
              issues.push(`⚠️  Team B business (${teamBBusiness}) > Team A business (${teamABusiness}) - Wrong order!`);
            }
          }
          
          // Issue 5: Check if Team C has active users that should be in A or B
          if (teamData.teamC.length > 0 && teamData.teamA.length === 0 && teamData.teamB.length === 0) {
            const activeInTeamC = teamData.teamC.filter(u => u.active?.isActive && u.active?.isVerified);
            if (activeInTeamC.length >= 2) {
              // Sort to check if higher business users are in Team C
              activeInTeamC.sort((a, b) => b.totalBusiness - a.totalBusiness);
              if (activeInTeamC.length >= 2) {
                issues.push(`⚠️  ${activeInTeamC.length} active users in Team C, but Team A & B are empty`);
              }
            }
          }
          
          if (issues.length > 0) {
            issuesFound.push({
              userId: user._id,
              userCode: user.id,
              username: user.username,
              issues: issues,
              teamData: {
                teamACount: teamData.teamA.length,
                teamBCount: teamData.teamB.length,
                teamCCount: teamData.teamC.length,
                teamABusiness: teamData.teamABusiness,
                teamBBusiness: teamData.teamBBusiness,
                teamCBusiness: teamData.teamCBusiness
              }
            });
          }
          
          // Log progress every 100 users
          if (totalProcessed % 100 === 0) {
            console.log(`📊 Processed ${totalProcessed}/${usersWithDirectReferrals.length} users...`);
          }
          
        } catch (error) {
          totalErrors++;
          console.error(`❌ Error processing user ${user.id} (${user.username}):`, error.message);
        }
      }
    }

    // Display summary
    console.log('\n' + '='.repeat(80));
    console.log('📊 VERIFICATION SUMMARY');
    console.log('='.repeat(80));
    console.log(`✅ Total users processed: ${totalProcessed}`);
    console.log(`❌ Total errors: ${totalErrors}`);
    console.log(`⚠️  Users with issues: ${issuesFound.length}`);

    if (issuesFound.length > 0) {
      console.log('\n' + '='.repeat(80));
      console.log('⚠️  ISSUES FOUND');
      console.log('='.repeat(80));
      
      issuesFound.forEach((issue, index) => {
        console.log(`\n${index + 1}. User: ${issue.username} (${issue.userCode})`);
        console.log(`   Team Distribution: A=${issue.teamData.teamACount}, B=${issue.teamData.teamBCount}, C=${issue.teamData.teamCCount}`);
        console.log(`   Team Business: A=₹${issue.teamData.teamABusiness}, B=₹${issue.teamData.teamBBusiness}, C=₹${issue.teamData.teamCBusiness}`);
        issue.issues.forEach(issueMsg => {
          console.log(`   ${issueMsg}`);
        });
      });
    } else {
      console.log('\n✅ No issues found! All team distributions are correct.');
    }

    // Display sample of correct distributions
    console.log('\n' + '='.repeat(80));
    console.log('📋 SAMPLE VERIFICATION (First 5 users)');
    console.log('='.repeat(80));
    
    const sampleUsers = usersWithDirectReferrals.slice(0, 5);
    for (const user of sampleUsers) {
      try {
        const teamData = await calculateWeeklyTeamsABC(user._id);
        console.log(`\n👤 User: ${user.username} (${user.id})`);
        console.log(`   Direct Referrals: ${teamData.statistics.totalReferrals}`);
        console.log(`   Team A: ${teamData.teamA.length} user(s) - Business: ₹${teamData.teamABusiness.toFixed(2)}`);
        if (teamData.teamA.length > 0) {
          console.log(`      - ${teamData.teamA[0].username} (₹${teamData.teamA[0].totalBusiness.toFixed(2)})`);
        }
        console.log(`   Team B: ${teamData.teamB.length} user(s) - Business: ₹${teamData.teamBBusiness.toFixed(2)}`);
        if (teamData.teamB.length > 0) {
          console.log(`      - ${teamData.teamB[0].username} (₹${teamData.teamB[0].totalBusiness.toFixed(2)})`);
        }
        console.log(`   Team C: ${teamData.teamC.length} user(s) - Business: ₹${teamData.teamCBusiness.toFixed(2)}`);
        console.log(`   Total Business: ₹${teamData.totalBusiness.toFixed(2)}`);
      } catch (error) {
        console.error(`   ❌ Error: ${error.message}`);
      }
    }

    console.log('\n✅ Verification completed!');
    await mongoose.disconnect();
    console.log('✅ Disconnected from database');

  } catch (error) {
    console.error('❌ Script error:', error);
    await mongoose.disconnect();
    process.exit(1);
  }
}

// Run the script
if (require.main === module) {
  console.log('🚀 Starting Team Distribution Verification...\n');
  verifyAndFixTeamDistribution()
    .then(() => {
      console.log('\n✅ Script finished successfully');
      process.exit(0);
    })
    .catch((error) => {
      console.error('\n❌ Script failed:', error);
      process.exit(1);
    });
}

module.exports = { verifyAndFixTeamDistribution };



