const mongoose = require("mongoose");
const { IncomeModel } = require("../models/income.model");
const { CommissionIncome } = require("../models/commission.model");
const { UserModel } = require("../models/user.model");
const { generateCustomId } = require("../utils/generator.uniqueid");

/**
 * Generate Trading Profit Only (No Level Income)
 * This function:
 * 1. First checks if trading profit is already generated for each user today
 * 2. If not generated or any user is missed, generates trading profit for them
 * @returns {Object} { processed, skipped, errors }
 */
exports.generateTradingProfitOnly = async () => {
  let processed = 0;
  let skipped = 0;
  let errors = 0;
  
  try {
    console.log("🚀 Starting Trading Profit Generation (Only)...");
    console.log("📋 Step 1: Checking existing trading profit records...");

    // Calculate today's date range in IST (for MongoDB queries which use UTC)
    const now = new Date();
    const istOffset = 5.5 * 60 * 60 * 1000; // IST is UTC+5:30
    const istNow = new Date(now.getTime() + istOffset);
    const year = istNow.getUTCFullYear();
    const month = istNow.getUTCMonth();
    const day = istNow.getUTCDate();
    const startOfToday = new Date(Date.UTC(year, month, day, 0, 0, 0, 0));
    const endOfToday = new Date(Date.UTC(year, month, day, 23, 59, 59, 999));

    // First, get all users who already received trading profit today
    const existingTradingProfits = await CommissionIncome.find({
      type: "Trading Profit Income",
      status: "Completed",
      createdAt: { $gte: startOfToday, $lte: endOfToday }
    }).select('user');
    
    const usersWithProfit = new Set(existingTradingProfits.map(tp => tp.user.toString()));
    console.log(`✅ Found ${usersWithProfit.size} users who already have trading profit today`);

    // Get all eligible users (regardless of todayRoiCollected flag)
    // We'll check if trading profit already exists for today
    const allUsers = await UserModel.find({
      investment: { $gte: 10 } // Trading Profit minimum: ₹10
    }).populate("incomeDetails");

    if (!allUsers || allUsers.length === 0) {
      console.log("⚠️ No eligible users found.");
      return { processed, skipped, errors };
    }

    console.log(`📊 Step 2: Checking ${allUsers.length} total eligible users...`);
    
    // Filter users who need trading profit (eligible but don't have it yet)
    const usersNeedingProfit = [];
    const usersAlreadyHaveProfit = [];
    
    for (const user of allUsers) {
      const userIdStr = user._id.toString();
      
      // Check eligibility first
      if (user.investment < 10) continue;
      if (!user.active?.isActive || !user.active?.isVerified || user.active?.isBlocked) continue;
      
      // Check activation date
      if (user.active?.activeDate) {
        const activeDate = new Date(user.active.activeDate);
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        activeDate.setHours(0, 0, 0, 0);
        
        if (activeDate.getTime() === today.getTime() || activeDate > today) {
          continue; // Skip users activated today or in future
        }
      }
      
      // Check if already has trading profit
      if (usersWithProfit.has(userIdStr)) {
        usersAlreadyHaveProfit.push(user);
      } else {
        usersNeedingProfit.push(user);
      }
    }
    
    console.log(`✅ Users who already have trading profit: ${usersAlreadyHaveProfit.length}`);
    console.log(`⚠️  Users who need trading profit: ${usersNeedingProfit.length}`);
    
    if (usersNeedingProfit.length === 0) {
      console.log("\n✅ All eligible users already have trading profit today!");
      return { processed: 0, skipped: allUsers.length, errors: 0 };
    }
    
    console.log(`\n📊 Step 3: Generating trading profit for ${usersNeedingProfit.length} users...`);
    const users = usersNeedingProfit;

    for (let user of users) {
      try {
        // Trading Profit minimum: ₹10
        if (user.investment < 10) {
          skipped++;
          continue;
        }
        
        // Check if user is active and verified
        if (!user.active?.isActive || !user.active?.isVerified || user.active?.isBlocked) {
          skipped++;
          continue;
        }

        // ✅ CRITICAL: Check if user's ROI is blocked by admin
        if (user.active?.isRoiBlocked) {
          console.log(`🔒 Skipping: User ${user.username || user.id} ROI is blocked by admin`);
          skipped++;
          continue;
        }

        // ✅ CRITICAL: Trading profit should NOT generate on activation date
        // User must be active BEFORE today (not on today)
        // Trading profit starts from NEXT DAY after activation
        if (user.active?.activeDate) {
          const activeDate = new Date(user.active.activeDate);
          const today = new Date();
          today.setHours(0, 0, 0, 0);
          activeDate.setHours(0, 0, 0, 0);
          
          // If user was activated today, skip (profit should start from tomorrow)
          if (activeDate.getTime() === today.getTime()) {
            skipped++;
            continue;
          }
          
          // If user was activated after today (shouldn't happen, but safety check)
          if (activeDate > today) {
            skipped++;
            continue;
          }
        }

        // Double-check: Verify trading profit doesn't exist (race condition protection)
        const existingProfit = await CommissionIncome.findOne({
          user: user._id,
          type: "Trading Profit Income",
          status: "Completed",
          createdAt: { $gte: startOfToday, $lte: endOfToday }
        });

        if (existingProfit) {
          // Trading profit already generated for today (might have been generated between checks), skip
          console.log(`⏭️  ${user.username || user.id} already has trading profit (ID: ${existingProfit.id}), skipping...`);
          skipped++;
          continue;
        }

        // Fixed 1% daily trading profit for all eligible users
        const roiPercent = 1; // Fixed 1% per day for all users
        const finalROI = (user.investment * roiPercent) / 100;

        let income = user.incomeDetails;
        if (!income) {
          income = await IncomeModel.create({ user: user._id });
          user.incomeDetails = income._id;
          await user.save();
        } else {
          income = await IncomeModel.findById(income);
        }

        // Check overall income limit (5x total investment)
        const totalInvestment = user.investment || 0;
        const maxOverallIncome = totalInvestment * 5;
        const currentTotalIncome = income.income.totalIncome || 0;
        const remainingOverallLimit = maxOverallIncome - currentTotalIncome;
        
        if (remainingOverallLimit <= 0) {
          console.log(`🔁 Skipping: User ${user.username || user.id} has reached 5X overall income cap (Total Investment: ₹${totalInvestment}, Current Income: ₹${currentTotalIncome})`);
          skipped++;
          continue;
        }

        // Apply the limit to finalROI
        const allowedROI = Math.min(finalROI, remainingOverallLimit);
        if (allowedROI <= 0) {
          console.log(`🔁 Skipping: ROI would exceed 5X limit for ${user.username || user.id}`);
          skipped++;
          continue;
        }

        // Use transaction to ensure atomicity - all or nothing
        const session = await mongoose.startSession();
        session.startTransaction();

        try {
          // Update income
          income.income.currentIncome += allowedROI;
          income.income.totalIncome += allowedROI;
          await income.save({ session });
          
          // Create and save commission income record
          // Set createdAt to 00:00 UTC (which is 5:30 AM IST of today's date)
          const createdAtDate = new Date(Date.UTC(year, month, day, 0, 0, 0, 0));
          
          const id = generateCustomId({ prefix: 'XPEO-TD', max: 14, min: 14 });
          const newMonthly = new CommissionIncome({ 
            id, 
            user: user._id, 
            income: allowedROI, 
            percentage: roiPercent, 
            amount: Number(user.investment), 
            type: "Trading Profit Income", 
            status: "Completed",
            createdAt: createdAtDate // Set to 5:30 AM IST (00:00 UTC)
          });
          
          // Save commission income
          await newMonthly.save({ session });
          
          // Mark user as collected
          user.todayRoiCollected = true;
          await user.save({ session });
          
          // Commit transaction - ensures all changes are saved together
          await session.commitTransaction();
          
          processed++;
          console.log(`✅ ${user.username || user.id} received Trading Profit: ₹${allowedROI.toFixed(2)} (ID: ${id})`);
          
        } catch (error) {
          // Rollback transaction on error - ensures data consistency
          await session.abortTransaction();
          errors++;
          console.error(`❌ Error processing Trading Profit for ${user.username || user.id}:`, error.message);
        } finally {
          session.endSession();
        }
      } catch (error) {
        errors++;
        console.error(`❌ Error processing user ${user._id}:`, error.message);
      }
    }

    console.log(`\n🎉 Trading Profit Generation completed: ${processed} processed, ${skipped} skipped, ${errors} errors`);
    return { processed, skipped, errors };
  } catch (err) {
    console.error("❌ Error during Trading Profit generation:", err.message);
    console.error("Stack trace:", err.stack);
    return { processed, skipped, errors };
  }
};

