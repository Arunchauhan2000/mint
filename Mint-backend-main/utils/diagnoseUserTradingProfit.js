const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { CommissionIncome } = require('../models/commission.model');
const { UserModel } = require('../models/user.model');
const { TransactionModel } = require('../models/transaction.model');
const { PackageModel } = require('../models/package.model');
const { IncomeModel } = require('../models/income.model');

const getCurrentMonthDays = (month = null) => {
    const today = new Date();
    const currentMonth = month == null ? (month || (today.getMonth() + 1)) : month || 0;
    const year = today.getFullYear();
    const daysInCurrentMonth = new Date(year, currentMonth, 0).getDate();
    return daysInCurrentMonth;
};

async function diagnoseUserTradingProfit(userIdString) {
  try {
    // Connect to database
    await mongoose.connect(process.env.DATABASE_URL);
    console.log('✅ Connected to database\n');

    // Find user by custom ID
    const user = await UserModel.findOne({ id: userIdString });
    
    if (!user) {
      console.log(`❌ User with ID ${userIdString} not found`);
      await mongoose.disconnect();
      return;
    }

    console.log('='.repeat(80));
    console.log(`📊 DIAGNOSIS FOR USER ID: ${userIdString}`);
    console.log('='.repeat(80));

    console.log(`\n👤 User Basic Details:`);
    console.log(`   ID: ${user.id}`);
    console.log(`   Username: ${user.username || 'N/A'}`);
    console.log(`   Email: ${user.email || 'N/A'}`);
    console.log(`   Investment: ₹${user.investment || 0}`);

    // Check 1: Active Status (CRITICAL - tradingNodeCron filters by this)
    console.log(`\n🔍 CHECK 1: Active Status (tradingNodeCron requirement)`);
    console.log(`   active.isActive: ${user.active?.isActive ? '✅ TRUE' : '❌ FALSE'}`);
    console.log(`   active.isVerified: ${user.active?.isVerified ? '✅ TRUE' : '❌ FALSE'}`);
    console.log(`   active.isBlocked: ${user.active?.isBlocked ? '❌ TRUE (BLOCKED!)' : '✅ FALSE'}`);
    
    const isEligibleForCron = user.active?.isActive && user.active?.isVerified && !user.active?.isBlocked;
    if (!isEligibleForCron) {
      console.log(`\n   ⚠️  ISSUE FOUND: User is NOT eligible for tradingNodeCron!`);
      console.log(`   tradingNodeCron only processes users with:`);
      console.log(`   - active.isActive = true`);
      console.log(`   - active.isVerified = true`);
      console.log(`   - active.isBlocked = false`);
    } else {
      console.log(`   ✅ User is eligible for tradingNodeCron`);
    }

    // Check 2: todayRoiCollected flag
    console.log(`\n🔍 CHECK 2: todayRoiCollected Flag`);
    console.log(`   todayRoiCollected: ${user.todayRoiCollected ? '❌ TRUE (Already collected today!)' : '✅ FALSE (Can collect)'}`);
    if (user.todayRoiCollected) {
      console.log(`   ⚠️  ISSUE FOUND: User has already collected ROI today!`);
      console.log(`   This flag should be reset at midnight by daily.cron.js`);
    }

    // Check 3: Income Details
    console.log(`\n🔍 CHECK 3: Income Details`);
    if (!user.incomeDetails) {
      console.log(`   ❌ incomeDetails: NULL (User has no income details!)`);
      console.log(`   ⚠️  ISSUE FOUND: tradingProfitCalculate requires incomeDetails`);
    } else {
      const incomeDetails = await IncomeModel.findById(user.incomeDetails);
      if (!incomeDetails) {
        console.log(`   ❌ incomeDetails: Reference exists but document not found!`);
        console.log(`   ⚠️  ISSUE FOUND: Income details document is missing`);
      } else {
        console.log(`   ✅ incomeDetails: Found`);
        console.log(`   Total Income: ₹${incomeDetails.income?.totalIncome || 0}`);
        console.log(`   Current Income: ₹${incomeDetails.income?.currentIncome || 0}`);
        
        // Check overall income limit (5x total investment)
        const totalInvestment = user.investment || 0;
        const maxOverallIncome = totalInvestment * 5;
        const currentTotalIncome = incomeDetails.income?.totalIncome || 0;
        const remainingOverallLimit = maxOverallIncome - currentTotalIncome;
        
        console.log(`\n   📊 Overall Income Limit Check (5X rule):`);
        console.log(`   Total Investment: ₹${totalInvestment}`);
        console.log(`   Max Allowed Income (5X): ₹${maxOverallIncome}`);
        console.log(`   Current Total Income: ₹${currentTotalIncome}`);
        console.log(`   Remaining Limit: ₹${remainingOverallLimit.toFixed(2)}`);
        
        if (remainingOverallLimit <= 0) {
          console.log(`   ⚠️  ISSUE FOUND: User has reached 5X overall income cap!`);
          console.log(`   No more trading profit will be generated.`);
        } else {
          console.log(`   ✅ User has remaining limit: ₹${remainingOverallLimit.toFixed(2)}`);
        }
      }
    }

    // Check 4: Deposit Transactions
    console.log(`\n🔍 CHECK 4: Deposit Transactions`);
    const transactions = await TransactionModel.find({ type: "Deposit", user: user._id });
    console.log(`   Total Deposit Transactions: ${transactions.length}`);
    
    if (transactions.length === 0) {
      console.log(`   ⚠️  ISSUE FOUND: User has NO deposit transactions!`);
      console.log(`   Trading profit is calculated based on deposit transactions.`);
    } else {
      console.log(`\n   📋 Transaction Details:`);
      let validTransactions = 0;
      let totalCommission = 0;
      
      for (let i = 0; i < transactions.length; i++) {
        const transaction = transactions[i];
        const package = transaction.package ? await PackageModel.findById(transaction.package) : null;
        
        console.log(`\n   Transaction ${i + 1}:`);
        console.log(`      ID: ${transaction.id || transaction._id}`);
        console.log(`      Investment: ₹${transaction.investment || 0}`);
        console.log(`      Status: ${transaction.status}`);
        console.log(`      Package: ${package ? package.title : 'NULL'}`);
        
        if (!package) {
          console.log(`      ⚠️  Package not found for this transaction`);
          continue;
        }
        
        if (package.title === 'LIVE AC') {
          console.log(`      ⚠️  Package is 'LIVE AC' - Skipped in trading profit calculation`);
          continue;
        }
        
        // Check per-investment limit (2x)
        const tradingReports = await CommissionIncome.aggregate([
          { $match: { package: package._id, type: "Trading Profit Income", user: user._id } },
          { $group: { _id: null, totalIncome: { $sum: "$income" } } }
        ]);
        const totalTradingAmount = tradingReports?.[0]?.totalIncome || 0;
        const maxAllowed = transaction.investment * 2;
        const remaining = maxAllowed - totalTradingAmount;
        
        console.log(`      Package Percentage: ${package.percentage}%`);
        console.log(`      Total Trading Profit (for this transaction): ₹${totalTradingAmount.toFixed(2)}`);
        console.log(`      Max Allowed (2X): ₹${maxAllowed.toFixed(2)}`);
        console.log(`      Remaining (2X limit): ₹${remaining.toFixed(2)}`);
        
        if (remaining <= 0) {
          console.log(`      ⚠️  Reached 2X per-investment limit for this transaction`);
          continue;
        }
        
        // Calculate what would be generated today (Fixed 1% daily for all packages)
        const dailyPercentage = 1; // Fixed 1% per day
        const rawIncome = transaction.investment * (dailyPercentage / 100);
        const remainingOverallLimit = (user.investment || 0) * 5 - (incomeDetails?.income?.totalIncome || 0);
        const income = Math.min(rawIncome, remaining, remainingOverallLimit - totalCommission);
        
        console.log(`      Daily Percentage: ${dailyPercentage.toFixed(4)}%`);
        console.log(`      Raw Daily Income: ₹${rawIncome.toFixed(2)}`);
        console.log(`      Would Generate Today: ₹${income.toFixed(2)}`);
        
        if (income > 0) {
          validTransactions++;
          totalCommission += income;
          console.log(`      ✅ This transaction would generate profit`);
        } else {
          console.log(`      ⚠️  Income would be 0 (limits reached)`);
        }
      }
      
      console.log(`\n   📊 Summary:`);
      console.log(`   Valid Transactions: ${validTransactions}/${transactions.length}`);
      console.log(`   Total Would Generate: ₹${totalCommission.toFixed(2)}`);
      
      if (validTransactions === 0) {
        console.log(`\n   ⚠️  ISSUE FOUND: No valid transactions that can generate profit!`);
        console.log(`   Possible reasons:`);
        console.log(`   - All transactions reached 2X limit`);
        console.log(`   - All packages are 'LIVE AC'`);
        console.log(`   - Packages not found`);
      }
    }

    // Check 5: Today's Trading Profit
    console.log(`\n🔍 CHECK 5: Today's Trading Profit Records`);
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);
    
    const todayTradingProfit = await CommissionIncome.find({
      user: user._id,
      type: "Trading Profit Income",
      createdAt: { $gte: startOfToday, $lte: endOfToday }
    }).sort({ createdAt: -1 });
    
    console.log(`   Today's Records: ${todayTradingProfit.length}`);
    if (todayTradingProfit.length > 0) {
      console.log(`   ✅ Trading profit already generated today!`);
      let todayTotal = 0;
      todayTradingProfit.forEach((income, index) => {
        todayTotal += Number(income.income || 0);
        console.log(`   Record ${index + 1}: ₹${income.income} (ID: ${income.id})`);
      });
      console.log(`   Today's Total: ₹${todayTotal.toFixed(2)}`);
    } else {
      console.log(`   ⚠️  No trading profit generated today`);
    }

    // Final Summary
    console.log(`\n${'='.repeat(80)}`);
    console.log(`📋 DIAGNOSIS SUMMARY`);
    console.log('='.repeat(80));
    
    const issues = [];
    if (!isEligibleForCron) {
      issues.push('User is not eligible for tradingNodeCron (active status issue)');
    }
    if (user.todayRoiCollected) {
      issues.push('todayRoiCollected flag is TRUE (should be reset at midnight)');
    }
    if (!user.incomeDetails) {
      issues.push('User has no incomeDetails');
    }
    if (transactions.length === 0) {
      issues.push('User has no deposit transactions');
    }
    
    if (issues.length > 0) {
      console.log(`\n❌ ISSUES FOUND (${issues.length}):`);
      issues.forEach((issue, index) => {
        console.log(`   ${index + 1}. ${issue}`);
      });
    } else {
      console.log(`\n✅ No major issues found. User should be eligible for trading profit.`);
      console.log(`   If profit is still not generating, check:`);
      console.log(`   - Cron job is running (daily.cron.js)`);
      console.log(`   - Server timezone is correct`);
      console.log(`   - All transactions have valid packages`);
    }

    await mongoose.disconnect();
    console.log('\n✅ Database disconnected');
  } catch (error) {
    console.error('❌ Error:', error.message);
    console.error(error.stack);
    await mongoose.disconnect();
  }
}

// Run the diagnosis
const userId = process.argv[2] || '55426747';
diagnoseUserTradingProfit(userId);

