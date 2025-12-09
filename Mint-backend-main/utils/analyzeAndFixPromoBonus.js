const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { CommissionIncome } = require('../models/commission.model');
const { UserModel } = require('../models/user.model');
const { TransactionModel } = require('../models/transaction.model');
const { IncomeModel } = require('../models/income.model');
const { NumberFixed } = require('./NumberFixed');
const { generateCustomId } = require('./generator.uniqueid');

/**
 * Comprehensive script to analyze and fix missing promo bonus (Referral Income)
 * for multiple users
 * 
 * Usage: node utils/analyzeAndFixPromoBonus.js [userId1,userId2,...]
 * Example: node utils/analyzeAndFixPromoBonus.js 55260487,55093355,55343401,55746849
 */
async function analyzeAndFixPromoBonus(userIds) {
  try {
    await mongoose.connect(process.env.DATABASE_URL);
    console.log('✅ Connected to database\n');

    // Parse user IDs from comma-separated string or array
    const userIdArray = Array.isArray(userIds) ? userIds : userIds.split(',').map(id => id.trim());
    
    console.log('='.repeat(80));
    console.log(`📊 ANALYZING AND FIXING PROMO BONUS FOR ${userIdArray.length} USER(S)`);
    console.log('='.repeat(80));
    console.log(`User IDs: ${userIdArray.join(', ')}\n`);

    const results = {
      totalUsers: userIdArray.length,
      usersAnalyzed: 0,
      usersFixed: 0,
      totalTopupsAnalyzed: 0,
      totalTopupsFixed: 0,
      totalBonusGenerated: 0,
      errors: []
    };

    for (const userIdString of userIdArray) {
      try {
        console.log('\n' + '='.repeat(80));
        console.log(`👤 PROCESSING USER: ${userIdString}`);
        console.log('='.repeat(80));

        const user = await UserModel.findOne({ id: userIdString });
        if (!user) {
          console.log(`❌ User with ID ${userIdString} not found`);
          results.errors.push({ userId: userIdString, error: 'User not found' });
          continue;
        }

        results.usersAnalyzed++;
        console.log(`\n📋 User Details:`);
        console.log(`   ID: ${user.id}`);
        console.log(`   Username: ${user.username || 'N/A'}`);
        console.log(`   Investment: ₹${user.investment || 0}`);
        console.log(`   Active: ${user.active?.isActive ? '✅ Yes' : '❌ No'}`);
        console.log(`   Blocked: ${user.active?.isBlocked ? '❌ Yes' : '✅ No'}`);
        console.log(`   ROI Blocked: ${user.active?.isRoiBlocked ? '❌ Yes' : '✅ No'}`);
        console.log(`   Sponsor: ${user.sponsor ? '✅ Has sponsor' : '❌ No sponsor'}`);

        // Get all deposits/topups for this user
        const topups = await TransactionModel.find({
          user: user._id,
          type: "Deposit",
          status: "Completed"
        }).sort({ createdAt: 1 });

        console.log(`\n💳 Topups Found: ${topups.length}`);
        
        if (topups.length === 0) {
          console.log(`   ⚠️  No topups found for this user. Promo bonus generates on topup.`);
          continue;
        }

        results.totalTopupsAnalyzed += topups.length;

        // Analyze each topup
        let topupsFixed = 0;
        let bonusGenerated = 0;

        for (const topup of topups) {
          const topupAmount = Number(topup.investment);
          const topupDate = topup.createdAt;
          
          console.log(`\n   📝 Topup: ₹${topupAmount} on ${topupDate.toISOString()}`);

          // Check if promo bonus was generated for this topup
          // Promo bonus should be generated for sponsor and upline (Level 1, 2, 3)
          // We need to check if promo bonus exists for this topup amount and date
          
          if (!user.sponsor) {
            console.log(`      ⚠️  User has no sponsor - promo bonus cannot be generated`);
            continue;
          }

          // Check sponsor chain (Level 1, 2, 3)
          let currentUser = user;
          let level = 0;
          const promoBonusLevels = [0.03, 0.02, 0.01]; // Level 1: 3%, Level 2: 2%, Level 3: 1%
          let missingBonuses = [];
          let shouldRegenerate = false;

          // First, check all existing promo bonuses for this user
          const allExistingBonuses = await CommissionIncome.find({
            fromUser: user._id,
            type: "Referral Income",
            status: "Completed"
          }).sort({ createdAt: 1 });

          console.log(`      📊 Existing Promo Bonuses: ${allExistingBonuses.length} total`);

          for (level = 0; level < 3; level++) {
            if (!currentUser.sponsor) break;

            const sponsor = await UserModel.findById(currentUser.sponsor);
            if (!sponsor) break;

            const percentage = promoBonusLevels[level];
            const expectedBonus = topupAmount * percentage;

            // Check if promo bonus exists for this sponsor from this user
            // We need to find a bonus that matches:
            // - user = sponsor (who receives)
            // - fromUser = user (who topped up)
            // - level = level + 1
            // - amount should match topup amount (or we check if any exists for this combination)
            const existingBonus = await CommissionIncome.findOne({
              user: sponsor._id,
              fromUser: user._id,
              type: "Referral Income",
              level: level + 1,
              status: "Completed",
              amount: topupAmount
            });

            // If no exact match by amount, check if any bonus exists for this level (might be from different topup)
            const anyExistingBonus = existingBonus || await CommissionIncome.findOne({
              user: sponsor._id,
              fromUser: user._id,
              type: "Referral Income",
              level: level + 1,
              status: "Completed"
            });

            if (existingBonus) {
              console.log(`      ✅ Level ${level + 1} (${(percentage * 100)}%): ₹${existingBonus.income.toFixed(2)} → ${sponsor.username} (${sponsor.id}) [EXACT MATCH]`);
            } else if (anyExistingBonus) {
              console.log(`      ⚠️  Level ${level + 1} (${(percentage * 100)}%): Bonus exists but for different topup amount (₹${anyExistingBonus.amount} vs ₹${topupAmount})`);
              // Still check if we should generate for this specific topup
              const sponsorIncomeDetails = await IncomeModel.findById(sponsor.incomeDetails);
              
              if (sponsor.active.isActive && !sponsor.active.isBlocked && sponsorIncomeDetails) {
                const totalInvestment = sponsor.investment || 0;
                const maxOverallIncome = totalInvestment * 5;
                const currentTotalIncome = sponsorIncomeDetails.income.totalIncome || 0;
                const remainingOverallLimit = maxOverallIncome - currentTotalIncome;
                
                if (remainingOverallLimit > 0 && remainingOverallLimit >= expectedBonus) {
                  console.log(`         ℹ️  Will generate bonus for this topup (different from existing)`);
                  missingBonuses.push({
                    level: level + 1,
                    sponsor: sponsor,
                    amount: topupAmount,
                    percentage: percentage,
                    expectedBonus: expectedBonus,
                    topupDate: topupDate,
                    topupId: topup._id
                  });
                  shouldRegenerate = true;
                }
              }
            } else {
              // Check why it's missing
              console.log(`      ❌ Level ${level + 1} (${(percentage * 100)}%): Missing for ${sponsor.username} (${sponsor.id})`);
              
              // Check sponsor eligibility
              const sponsorIncomeDetails = await IncomeModel.findById(sponsor.incomeDetails);
              
              let reason = '';
              if (sponsor.active.isBlocked) {
                reason = 'Sponsor is blocked';
              } else if (!sponsor.active.isActive) {
                reason = 'Sponsor is not active';
              } else if (!sponsorIncomeDetails) {
                reason = 'Sponsor income details not found';
              } else {
                // Check 5x income limit
                const totalInvestment = sponsor.investment || 0;
                const maxOverallIncome = totalInvestment * 5;
                const currentTotalIncome = sponsorIncomeDetails.income.totalIncome || 0;
                const remainingOverallLimit = maxOverallIncome - currentTotalIncome;
                
                if (remainingOverallLimit <= 0) {
                  reason = `5x income limit reached (Investment: ₹${totalInvestment}, Income: ₹${currentTotalIncome.toFixed(2)})`;
                } else if (remainingOverallLimit < expectedBonus) {
                  reason = `5x income limit would be exceeded (Remaining: ₹${remainingOverallLimit.toFixed(2)}, Expected: ₹${expectedBonus.toFixed(2)})`;
                } else {
                  reason = 'Not generated (will fix)';
                  missingBonuses.push({
                    level: level + 1,
                    sponsor: sponsor,
                    amount: topupAmount,
                    percentage: percentage,
                    expectedBonus: expectedBonus,
                    topupDate: topupDate,
                    topupId: topup._id
                  });
                  shouldRegenerate = true;
                }
              }
              
              console.log(`         Reason: ${reason}`);
            }

            currentUser = sponsor;
          }

          // Fix missing bonuses manually to avoid duplicates
          if (missingBonuses.length > 0) {
            console.log(`\n      🔧 Fixing ${missingBonuses.length} missing promo bonus(es)...`);
            
            for (const missing of missingBonuses) {
              try {
                const sponsor = missing.sponsor;
                
                // Double-check if bonus already exists (race condition check)
                const existingCheck = await CommissionIncome.findOne({
                  user: sponsor._id,
                  fromUser: user._id,
                  type: "Referral Income",
                  level: missing.level,
                  status: "Completed",
                  amount: missing.amount
                });

                if (existingCheck) {
                  console.log(`         ⏭️  Skipping Level ${missing.level}: Bonus already exists`);
                  continue;
                }

                const sponsorIncomeDetails = await IncomeModel.findById(sponsor.incomeDetails);
                
                if (!sponsorIncomeDetails) {
                  console.log(`         ❌ Cannot fix Level ${missing.level}: Sponsor income details not found`);
                  continue;
                }

                // Re-check 5x limit before generating
                const totalInvestment = sponsor.investment || 0;
                const maxOverallIncome = totalInvestment * 5;
                const currentTotalIncome = sponsorIncomeDetails.income.totalIncome || 0;
                const remainingOverallLimit = maxOverallIncome - currentTotalIncome;
                
                if (remainingOverallLimit <= 0) {
                  console.log(`         ⚠️  Skipping Level ${missing.level}: 5x income limit reached (Investment: ₹${totalInvestment}, Income: ₹${currentTotalIncome.toFixed(2)})`);
                  continue;
                }

                const actualBonus = Math.min(missing.expectedBonus, remainingOverallLimit);
                
                if (actualBonus <= 0) {
                  console.log(`         ⚠️  Skipping Level ${missing.level}: Bonus would be 0 or negative`);
                  continue;
                }

                // Generate promo bonus
                const id = generateCustomId({ prefix: 'XPEO-REF', max: 14, min: 14 });
                const newBonus = new CommissionIncome({
                  id,
                  user: sponsor._id,
                  fromUser: user._id,
                  level: missing.level,
                  income: actualBonus,
                  percentage: missing.percentage * 100,
                  amount: missing.amount,
                  type: "Referral Income",
                  status: "Completed",
                  createdAt: missing.topupDate // Use topup date
                });

                // Update income details
                sponsorIncomeDetails.referralIncome.income = NumberFixed(sponsorIncomeDetails.referralIncome.income || 0, actualBonus);
                sponsorIncomeDetails.income.totalIncome = NumberFixed(sponsorIncomeDetails.income.totalIncome || 0, actualBonus);
                sponsorIncomeDetails.income.currentIncome = NumberFixed(sponsorIncomeDetails.income.currentIncome || 0, actualBonus);
                sponsorIncomeDetails.referralIncome.history.push(newBonus._id);

                // Save in transaction to ensure atomicity
                const session = await mongoose.startSession();
                session.startTransaction();

                try {
                  await newBonus.save({ session });
                  await sponsorIncomeDetails.save({ session });
                  await session.commitTransaction();

                  console.log(`         ✅ Fixed Level ${missing.level}: ₹${actualBonus.toFixed(2)} → ${sponsor.username} (${sponsor.id})`);
                  bonusGenerated += actualBonus;
                  topupsFixed++;
                } catch (saveError) {
                  await session.abortTransaction();
                  throw saveError;
                } finally {
                  session.endSession();
                }

              } catch (error) {
                console.error(`         ❌ Error fixing Level ${missing.level}:`, error.message);
                results.errors.push({ userId: userIdString, topup: missing.topupId, error: error.message });
              }
            }
          }
        }

        if (topupsFixed > 0) {
          results.usersFixed++;
          results.totalTopupsFixed += topupsFixed;
          results.totalBonusGenerated += bonusGenerated;
        }

        // Summary for this user
        console.log(`\n   📊 User Summary:`);
        console.log(`      Topups Analyzed: ${topups.length}`);
        console.log(`      Topups Fixed: ${topupsFixed}`);
        console.log(`      Total Bonus Generated: ₹${bonusGenerated.toFixed(2)}`);

      } catch (error) {
        console.error(`\n❌ Error processing user ${userIdString}:`, error.message);
        results.errors.push({ userId: userIdString, error: error.message });
      }
    }

    // Final Summary
    console.log('\n' + '='.repeat(80));
    console.log(`📊 FINAL SUMMARY`);
    console.log('='.repeat(80));
    console.log(`Total Users: ${results.totalUsers}`);
    console.log(`Users Analyzed: ${results.usersAnalyzed}`);
    console.log(`Users Fixed: ${results.usersFixed}`);
    console.log(`Total Topups Analyzed: ${results.totalTopupsAnalyzed}`);
    console.log(`Total Topups Fixed: ${results.totalTopupsFixed}`);
    console.log(`Total Bonus Generated: ₹${results.totalBonusGenerated.toFixed(2)}`);
    console.log(`Errors: ${results.errors.length}`);
    
    if (results.errors.length > 0) {
      console.log(`\n❌ Errors:`);
      results.errors.forEach((err, idx) => {
        console.log(`   ${idx + 1}. User: ${err.userId}, Error: ${err.error}`);
      });
    }

    console.log(`\n✅ Script completed!`);
    await mongoose.disconnect();
  } catch (error) {
    console.error('❌ Script error:', error);
    await mongoose.disconnect();
    process.exit(1);
  }
}

if (require.main === module) {
  // Get user IDs from command line arguments
  // Format: node script.js 55260487,55093355,55343401,55746849
  const userIdsArg = process.argv[2] || "55260487,55093355,55343401,55746849";
  console.log(`🚀 Analyzing and Fixing Promo Bonus for Users: ${userIdsArg}\n`);
  analyzeAndFixPromoBonus(userIdsArg)
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}

module.exports = { analyzeAndFixPromoBonus };

