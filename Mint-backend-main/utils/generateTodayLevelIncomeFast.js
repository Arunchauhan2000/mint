const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { CommissionIncome } = require('../models/commission.model');
const { UserModel } = require('../models/user.model');
const { IncomeModel } = require('../models/income.model');
const { generateCustomId } = require('./generator.uniqueid');
const { NumberFixed } = require('./NumberFixed');

// Level income percentages
const levelIncomePercentages = [0.20, 0.15, 0.10, 0.08, 0.07, 0.06, 0.05, 0.04, 0.03, 0.02, 0.01, 0.01, 0.02, 0.03, 0.03, 0.03, 0.03, 0.04];

function getLevelPercent(level) {
  if (level >= 1 && level <= 18) {
    return levelIncomePercentages[level - 1] * 100;
  }
  return 0;
}

async function generateLevelIncomeForUser(userId, dailyTradingProfit, targetDate) {
  try {
    const currentUser = await UserModel.findById(userId).populate('sponsor').lean();
    if (!currentUser) return;

    let level = 1;
    let user = currentUser;

    while (user && user.sponsor && level <= 18) {
      const upline = await UserModel.findById(user.sponsor).populate('partners').lean();
      if (!upline) break;

      // Check if upline is active
      if (upline.active?.isBlocked || !upline.active?.isActive) {
        user = upline;
        level++;
        continue;
      }

      // Check investment requirement
      if (upline.investment < 50) {
        user = upline;
        level++;
        continue;
      }

      // Calculate max levels
      const activeDirects = upline.partners?.filter(p => p.active?.isActive).length || 0;
      const unlockedDirects = Math.min(activeDirects, 9);
      const maxLevels = unlockedDirects * 2;

      if (level <= maxLevels) {
        const percent = getLevelPercent(level);
        if (percent > 0) {
          const dailyLevelIncome = (dailyTradingProfit * percent) / 100;

          // Get income details
          let income = await IncomeModel.findById(upline.incomeDetails);
          if (!income) {
            income = await IncomeModel.create({ user: upline._id });
            await UserModel.updateOne({ _id: upline._id }, { incomeDetails: income._id });
          }

          // Check 5x limit
          const totalInvestment = upline.investment || 0;
          const maxOverallIncome = totalInvestment * 5;
          const currentTotalIncome = income.income.totalIncome || 0;
          const remainingOverallLimit = maxOverallIncome - currentTotalIncome;

          if (remainingOverallLimit > 0) {
            const allowedLevelIncome = Math.min(dailyLevelIncome, remainingOverallLimit);
            if (allowedLevelIncome > 0) {
              // Check if level income already exists for today
              const existingLevelIncome = await CommissionIncome.findOne({
                user: upline._id,
                fromUser: userId,
                type: "Level Income",
                createdAt: { 
                  $gte: new Date(targetDate.getTime() - 1000), 
                  $lte: new Date(targetDate.getTime() + 1000) 
                }
              });

              if (!existingLevelIncome) {
                // Create level income record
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
                  income: allowedLevelIncome,
                  percentage: percent,
                  amount: Number(dailyTradingProfit),
                  days: Number(days + 1),
                  type: "Level Income",
                  status: "Completed",
                  createdAt: targetDate
                });

                await newLevel.save();

                // Update income
                income.income.currentIncome = NumberFixed(income.income.currentIncome, allowedLevelIncome);
                income.income.totalIncome = NumberFixed(income.income.totalIncome, allowedLevelIncome);
                income.levelIncome.income = NumberFixed(income.levelIncome.income, allowedLevelIncome);
                income.levelIncome.history.push(newLevel._id);
                await income.save();
              }
            }
          }
        }
      }

      user = upline;
      level++;
    }
  } catch (error) {
    console.error(`Error generating level income for user ${userId}:`, error.message);
    throw error;
  }
}

async function generateTodayLevelIncomeFast() {
    try {
        await mongoose.connect(process.env.DATABASE_URL);
        console.log('✅ Connected to database\n');

        // Get today's date range in IST
        const now = new Date();
        const istOffset = 5.5 * 60 * 60 * 1000;
        const istNow = new Date(now.getTime() + istOffset);
        const year = istNow.getUTCFullYear();
        const month = istNow.getUTCMonth();
        const day = istNow.getUTCDate();
        const startOfToday = new Date(Date.UTC(year, month, day, 0, 0, 0, 0));
        const endOfToday = new Date(Date.UTC(year, month, day, 23, 59, 59, 999));
        const targetDate = new Date(Date.UTC(year, month, day, 0, 0, 0, 0));

        console.log('🔍 Finding users with Trading Profit but NO Level Income...\n');

        // Get trading profits aggregated by user
        const tradingProfits = await CommissionIncome.aggregate([
            {
                $match: {
                    type: "Trading Profit Income",
                    status: "Completed",
                    createdAt: { $gte: startOfToday, $lte: endOfToday }
                }
            },
            {
                $group: {
                    _id: "$user",
                    totalProfit: { $sum: "$income" }
                }
            }
        ]);

        console.log(`📊 Found ${tradingProfits.length} users with Trading Profit\n`);

        // Get users who already have level income
        const usersWithLevelIncome = await CommissionIncome.distinct("fromUser", {
            type: "Level Income",
            status: "Completed",
            createdAt: { $gte: startOfToday, $lte: endOfToday }
        });

        const usersWithLevelIncomeSet = new Set(usersWithLevelIncome.map(id => id.toString()));

        // Filter users who need level income
        const usersToProcess = tradingProfits.filter(tp => !usersWithLevelIncomeSet.has(tp._id.toString()));

        console.log(`📊 Users to process: ${usersToProcess.length}\n`);
        console.log('🔄 Generating Level Income...\n');
        console.log('='.repeat(80));

        let successCount = 0;
        let errorCount = 0;

        for (let i = 0; i < usersToProcess.length; i++) {
            const userData = usersToProcess[i];
            try {
                console.log(`[${i + 1}/${usersToProcess.length}] Processing user: ${userData._id} (₹${userData.totalProfit.toFixed(2)})`);
                
                await generateLevelIncomeForUser(userData._id, userData.totalProfit, targetDate);
                
                successCount++;
                console.log(`✅ Success\n`);
            } catch (error) {
                errorCount++;
                console.log(`❌ Error: ${error.message}\n`);
            }
        }

        console.log('='.repeat(80));
        console.log(`\n📈 Summary:`);
        console.log(`   Total users: ${usersToProcess.length}`);
        console.log(`   ✅ Success: ${successCount}`);
        console.log(`   ❌ Errors: ${errorCount}`);

        // Final count
        const finalCount = await CommissionIncome.countDocuments({
            type: "Level Income",
            status: "Completed",
            createdAt: { $gte: startOfToday, $lte: endOfToday }
        });

        console.log(`\n📊 Final Level Income records: ${finalCount}`);
        console.log('='.repeat(80));

        await mongoose.disconnect();
        console.log('\n✅ Script completed!');
    } catch (error) {
        console.error('❌ Error:', error);
        await mongoose.disconnect();
        process.exit(1);
    }
}

generateTodayLevelIncomeFast();

