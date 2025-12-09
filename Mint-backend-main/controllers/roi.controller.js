const {UserModel} = require("../models/user.model");
const ROIHistory = require("../models/roiHistory");
const GenerationROIHistory = require("../models/generation.model")
const {IncomeModel} = require("../models/income.model");
const { CommissionIncome } = require("../models/commission.model");
const { generateCustomId } = require("../utils/generator.uniqueid");
const { NumberFixed } = require("../utils/NumberFixed");


exports.calculateDailyROIForAllUsers = async (req, res) => {
  try {
    const users = await UserModel.find().populate("incomeDetails");

    if (!users || users.length === 0) {
      return res.status(400).json({ success: false, message: "No users found" });
    }

    // Loop through each user and calculate ROI
    for (let user of users) {
      // Skip user if today's ROI is already collected
      if (user.todayRoiCollected) {
        console.log(`❌ Today's ROI already collected for user ${user.username}.`);
        continue; // Skip this user if ROI is already collected
      }

      // Skip if investment is less than ₹50
      if (user.investment < 50) {
        console.log(`❌ Minimum ₹50 investment required for user ${user.username}.`);
        continue; // Skip if investment is less than ₹50
      }

      // ✅ CRITICAL: Check if user's ROI is blocked by admin
      if (user.active?.isRoiBlocked) {
        console.log(`🔒 Skipping: User ${user.username} ROI is blocked by admin`);
        continue;
      }

      // Fixed 1% daily trading profit for all eligible users
      const roiPercent = 1; // Fixed 1% per day for all users
      const finalROI = (user.investment * roiPercent) / 100;

      // Ensure IncomeDetails exists, create if not
      let income = user.incomeDetails;
      if (!income) {
        income = await IncomeModel.create({ user: user._id });
        user.incomeDetails = income._id;
        await user.save();
      }

      // Update income details
      income.income.currentIncome += finalROI;
      income.income.totalIncome += finalROI;
      await income.save();

      // Record ROI History
      await ROIHistory.create({
        user: user._id,
        amount: finalROI,
        roiPercent,
      });

      // Mark today's ROI as collected
      user.todayRoiCollected = true;
      await user.save();

      console.log(`✅ User ${user.username} got ROI: ₹${finalROI}`);
    }

    // Respond with a success message
    return res.status(200).json({ success: true, message: "ROIs calculated for all users" });
  } catch (err) {
    console.error("❌ ROI Calculation Error for all users:", err.message);
    return res.status(500).json({ success: false, error: err.message });
  }
};





//=====================================GENERATION ROI=====================================//

// ✅ Max levels allowed based on direct partners
// Two levels open on Every Direct Referrals, Total 9 Referrals Required for all Levels open
function getMaxLevels(partnersCount) {
  if (partnersCount >= 9) return 18;
  return partnersCount * 2; // 1→2, 2→4, 3→6, 4→8, 5→10, 6→12, 7→14, 8→16, 9→18
}

// ✅ Get ROI percentage for a level
function getLevelPercent(level) {
  if (level === 1) return 20;
  if (level === 2) return 15;
  if (level === 3) return 10;
  if (level === 4) return 8;
  if (level === 5) return 7;
  if (level === 6) return 6;
  if (level === 7) return 5;
  if (level === 8) return 4;
  if (level === 9) return 3;
  if (level === 10) return 2;
  if (level === 11) return 1;
  if (level === 12) return 1;
  if (level === 13) return 2;
  if (level === 14) return 3;
  if (level === 15) return 3;
  if (level === 16) return 3;
  if (level === 17) return 3;
  if (level === 18) return 4;
  return 0;
}

// ✅ Main distribution function
// FIXED: Now calculates Level Income based on DAILY Trading Profit, not cumulative
exports.distributeGenerationROI = async (userId, dailyTradingProfit, targetDate = null) => {
  try {
    let currentUser = await UserModel.findById(userId).populate("sponsor");
    let level = 1;

    // ✅ CRITICAL: Check if downline user's ROI is blocked by admin
    // If ROI is blocked, don't generate level income for upline
    if (currentUser?.active?.isRoiBlocked) {
      console.log(`🔒 Skipping Level Income for upline users - Downline user ${currentUser.username || userId} ROI is blocked by admin`);
      return;
    }

    // ✅ CRITICAL FIX: Use DAILY Trading Profit for Level Income calculation (not cumulative)
    // dailyTradingProfit parameter contains today's trading profit amount
    const dailyTradingProfitForLevelIncome = Number(dailyTradingProfit) || 0;
    
    // Set target date for level income records (default to current date if not provided)
    let createdAtDate;
    if (targetDate) {
      // targetDate is already at 00:00 UTC (5:30 AM IST), use it directly
      createdAtDate = new Date(targetDate);
      // Ensure it's at exactly 00:00:00 UTC
      createdAtDate.setUTCHours(0, 0, 0, 0);
    } else {
      // If no targetDate, use current date at 5:30 AM IST (00:00 UTC)
      const now = new Date();
      const istOffset = 5.5 * 60 * 60 * 1000;
      const istNow = new Date(now.getTime() + istOffset);
      const year = istNow.getUTCFullYear();
      const month = istNow.getUTCMonth();
      const day = istNow.getUTCDate();
      createdAtDate = new Date(Date.UTC(year, month, day, 0, 0, 0, 0));
    }
    
    // If no daily trading profit, skip distribution
    if (dailyTradingProfitForLevelIncome <= 0) {
      console.log(`🔒 Skipping Level Income for user ${userId} - No daily trading profit`);
      return;
    }

    // ✅ Safety: Track visited users to prevent circular references
    const visitedUsers = new Set();
    visitedUsers.add(currentUser._id.toString());

    while (currentUser  && level <= 18) {
      const upline = await UserModel.findById(currentUser.sponsor).populate("partners");
      if (!upline) break;
      
      // ✅ Safety: Check for circular reference
      const uplineId = upline._id.toString();
      if (visitedUsers.has(uplineId)) {
        console.log(`⚠️  Circular reference detected at level ${level} for user ${upline.username || uplineId}. Breaking loop.`);
        break;
      }
      visitedUsers.add(uplineId);
      
      if(upline.active.isBlocked || !upline.active.isActive) {
        currentUser = upline;
        level++;
        continue;
      }
      
      // ✅ Check: Upline must have investment >= ₹50 to receive generation ROI
      if (upline.investment < 50) {
        // console.log(`🔒 Skipping Generation ROI for ${upline.username} - Investment ₹${upline.investment} < ₹50`);
        currentUser = upline;
        level++;
        continue;
      }

      // Calculate max levels based on active direct partners (consistent with referral income logic)
      const activeDirects = upline.partners.filter(p => p.active?.isActive).length;
      const unlockedDirects = Math.min(activeDirects, 9);
      const maxLevels = unlockedDirects * 2;

      if (level <= maxLevels) { // level is 1-indexed here, so <= is correct
        // ✅ OPTIMIZATION: Skip trading profit check if we're generating for today's trading profit
        // The downline user (currentUser) already has trading profit since we're calling this function
        // Only skip if we're not sure (but in this case we know they have it)
        
        const percent = getLevelPercent(level);
        if (percent > 0) {
          // ✅ FIXED: Calculate Level Income based on DAILY Trading Profit
          const dailyLevelIncome = (dailyTradingProfitForLevelIncome * percent) / 100;

          // ✅ Ensure IncomeDetails exists
          let income = upline.incomeDetails;
          if (!income) {
            income = await IncomeModel.create({ user: upline._id });
            upline.incomeDetails = income._id;
            await upline.save();
          } else {
            income = await IncomeModel.findById(income);
          }

          // ✅ CRITICAL FIX: Check 5x overall income limit before distributing Level Income
          const totalInvestment = upline.investment || 0;
          const maxOverallIncome = totalInvestment * 5;
          const currentTotalIncome = income.income.totalIncome || 0;
          const remainingOverallLimit = maxOverallIncome - currentTotalIncome;
          
          if (remainingOverallLimit <= 0) {
            console.log(`🔁 Skipping Level Income (Level ${level}) for ${upline.username} - Reached 5X overall income cap (Investment: $${totalInvestment}, Current Income: $${currentTotalIncome})`);
            currentUser = upline;
            level++;
            continue;
          }
          
          // Only distribute if there's remaining limit
          const allowedLevelIncome = Math.min(dailyLevelIncome, remainingOverallLimit);
          if (allowedLevelIncome <= 0) {
            console.log(`🔁 Skipping Level Income (Level ${level}) for ${upline.username} - Would exceed 5X limit`);
            currentUser = upline;
            level++;
            continue;
          }

          // ✅ CRITICAL FIX: Create new Level Income record for each day's trading profit
          // Each day gets a separate record (not updating existing)
          const genIncome = allowedLevelIncome;

          // ✅ DUPLICATE CHECK: Verify if level income already exists for this user, fromUser, level, and date
          const startOfDay = new Date(createdAtDate);
          startOfDay.setUTCHours(0, 0, 0, 0);
          const endOfDay = new Date(createdAtDate);
          endOfDay.setUTCHours(23, 59, 59, 999);
          
          const existingLevelIncome = await CommissionIncome.findOne({
            user: upline._id,
            fromUser: userId,
            level: level,
            type: "Level Income",
            status: "Completed",
            createdAt: { $gte: startOfDay, $lte: endOfDay }
          });

          if (existingLevelIncome) {
            // Level income already exists for this date, skip to avoid duplicate
            // console.log(`⏭️  Level Income already exists for ${upline.username} (Level ${level}) from user ${userId} on ${createdAtDate.toISOString().split('T')[0]}`);
            currentUser = upline;
            level++;
            continue;
          }

            // ✅ Add Generation ROI to IncomeDetails
            income.income.currentIncome = NumberFixed(income.income.currentIncome, genIncome);
            income.income.totalIncome = NumberFixed(income.income.totalIncome, genIncome);
            await income.save();

            const id = generateCustomId({ prefix: 'XPEO-LVL', max: 14, min: 14 });
            const days = await CommissionIncome.countDocuments({
              user: upline._id,
              fromUser: userId,
              type: "Level Income",
              status: "Completed"
            });
            
            const newLevel = new CommissionIncome({ 
              id, 
              user: upline._id, 
              fromUser: userId, 
              level: level, 
              income: genIncome, 
              percentage: percent, 
              amount: Number(dailyTradingProfitForLevelIncome), // Daily Trading Profit
              days: Number(days + 1), 
              type: "Level Income", 
              status: "Completed",
              createdAt: createdAtDate // Set to trading profit date
            });
            
            income.levelIncome.history.push(newLevel._id);
            await newLevel.save();
            await income.save();

            // Reduced logging for performance - only log every 10th record or important ones
            if (level <= 2 || genIncome < dailyLevelIncome) {
              console.log(
                `✅ Created Level Income for ${upline.username} (Level ${level}): $${genIncome.toFixed(2)} (${percent}% of $${dailyTradingProfitForLevelIncome.toFixed(2)}${genIncome < dailyLevelIncome ? ', Limited by 5X cap' : ''})`
              );
            }
        }
      }

      // Move up one level
      currentUser = upline;
      level++;
    }
  } catch (err) {
    console.error("❌ Generation ROI Distribution Error:", err.message);
    console.error("Stack trace:", err.stack);
    // Don't throw - let caller handle retry logic
    throw err; // Re-throw to allow retry mechanism in cron
  }
};

