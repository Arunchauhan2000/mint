const mongoose = require("mongoose");
const { distributeGenerationROI } = require("../controllers/roi.controller");
const { IncomeModel } = require("../models/income.model");
const { CommissionIncome } = require("../models/commission.model");
const roiHistory = require("../models/roiHistory");
const { UserModel } = require("../models/user.model");
const { generateCustomId } = require("../utils/generator.uniqueid");

exports.calculateDailyROIForUsers = async () => {
  let processed = 0;
  let skipped = 0;
  let errors = 0;
  
  try {
    console.log("🚀 Starting Daily ROI Calculation...");

    // Get only eligible users to avoid processing unnecessary users
    // Trading Profit minimum: ₹10 (changed from ₹50)
    const users = await UserModel.find({
      investment: { $gte: 10 },
      todayRoiCollected: false
    }).populate("incomeDetails");

    if (!users || users.length === 0) {
      console.log("⚠️ No eligible users found.");
      return { processed, skipped, errors };
    }

    console.log(`📊 Processing ${users.length} eligible users...`);

    for (let user of users) {
      // Double check flag (race condition protection)
      if (user.todayRoiCollected) {
        skipped++;
        continue;
      }

      // Trading Profit minimum: ₹10 (changed from ₹50)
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
        user.todayRoiCollected = true; // Mark as collected to avoid retry
        await user.save();
        continue;
      }

      // ✅ CRITICAL FIX: Trading profit should NOT generate on activation date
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

      // Fixed 1% daily trading profit for all eligible users
      const roiPercent = 1; // Fixed 1% per day for all users
      const finalROI = (user.investment * roiPercent) / 100;

      let income = user.incomeDetails;
      if (!income) {
        income = await IncomeModel.create({ user: user._id });
        user.incomeDetails = income._id;
        await user.save();
      }

      // Check overall income limit (5x total investment)
      const totalInvestment = user.investment || 0;
      const maxOverallIncome = totalInvestment * 5;
      const currentTotalIncome = income.income.totalIncome || 0;
      const remainingOverallLimit = maxOverallIncome - currentTotalIncome;
      
      if (remainingOverallLimit <= 0) {
        console.log(`🔁 Skipping: User ${user.username} has reached 5X overall income cap (Total Investment: ${totalInvestment}, Current Income: ${currentTotalIncome})`);
        user.todayRoiCollected = true;
        await user.save();
        continue;
      }

      // Apply the limit to finalROI
      const allowedROI = Math.min(finalROI, remainingOverallLimit);
      if (allowedROI <= 0) {
        console.log(`🔁 Skipping: ROI would exceed 5X limit for ${user.username}`);
        user.todayRoiCollected = true;
        await user.save();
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
        // ✅ FIX: Set createdAt to 5:30 AM IST (00:00 UTC) of today's date in IST
        // Get today's date in IST, then set to 00:00 UTC (which is 5:30 AM IST)
        const now = new Date();
        const istOffset = 5.5 * 60 * 60 * 1000; // IST is UTC+5:30
        const istNow = new Date(now.getTime() + istOffset);
        // Get date components in IST
        const year = istNow.getUTCFullYear();
        const month = istNow.getUTCMonth();
        const day = istNow.getUTCDate();
        // Create date at 00:00 UTC (which is 5:30 AM IST of the same date)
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
          createdAt: createdAtDate // Explicitly set to 5:30 AM IST
        });
        
        // Save commission income - MUST succeed before flag is set
        await newMonthly.save({ session });
        
        // Only mark user as collected AFTER record is successfully saved
        user.todayRoiCollected = true;
        await user.save({ session });
        
        // Commit transaction - ensures all changes are saved together
        await session.commitTransaction();
        
        processed++;
        console.log(`✅ ${user.username || user.id} received ROI: ₹${allowedROI.toFixed(2)} (ID: ${id})`);
        
        // ✅ ISSUE 5 FIX: Group trading profit should only generate via cron, not immediately
        // Removed immediate distributeGenerationROI call - it will be handled by daily cron
        // await distributeGenerationROI(user._id, allowedROI);
        
      } catch (error) {
        // Rollback transaction on error - ensures data consistency
        await session.abortTransaction();
        errors++;
        console.error(`❌ Error processing ROI for ${user.username || user.id}:`, error.message);
        // Don't set flag if transaction failed - allows retry
      } finally {
        session.endSession();
      }
    }

    console.log(`🎉 Daily ROI calculation completed: ${processed} processed, ${skipped} skipped, ${errors} errors`);
    return { processed, skipped, errors };
  } catch (err) {
    console.error("❌ Error during ROI calculation:", err.message);
    console.error("Stack trace:", err.stack);
    return { processed, skipped, errors };
  }
};
