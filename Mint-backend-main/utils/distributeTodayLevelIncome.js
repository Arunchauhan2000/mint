const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });

const { distributeGenerationROI } = require('../controllers/roi.controller');
const { CommissionIncome } = require('../models/commission.model');

async function distributeTodayLevelIncome() {
  try {
    // Connect to MongoDB
    const mongoUri = process.env.DATABASE_URL;
    if (!mongoUri) {
      console.error('❌ ERROR: DATABASE_URL not found in .env file');
      process.exit(1);
    }
    
    console.log('🔌 Connecting to MongoDB...');
    await mongoose.connect(mongoUri);
    console.log('✅ Connected to MongoDB\n');

    // Calculate today's date range in IST (for MongoDB queries which use UTC)
    const now = new Date();
    const istOffset = 5.5 * 60 * 60 * 1000; // IST is UTC+5:30
    const istNow = new Date(now.getTime() + istOffset);
    const year = istNow.getUTCFullYear();
    const month = istNow.getUTCMonth();
    const day = istNow.getUTCDate();
    const startOfToday = new Date(Date.UTC(year, month, day, 0, 0, 0, 0));
    const endOfToday = new Date(Date.UTC(year, month, day, 23, 59, 59, 999));
    
    console.log('='.repeat(80));
    console.log('📊 DISTRIBUTING LEVEL INCOME FOR TODAY');
    console.log('='.repeat(80));
    console.log(`📅 Current Date (IST): ${istNow.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}`);
    console.log(`📅 Date Range (UTC): ${startOfToday.toISOString()} to ${endOfToday.toISOString()}\n`);

    // Get all users who received trading profit today
    console.log('📊 Step 1: Finding users who received Trading Profit today...');
    const todayTradingProfits = await CommissionIncome.aggregate([
      {
        $match: {
          type: 'Trading Profit Income',
          status: 'Completed',
          createdAt: { $gte: startOfToday, $lte: endOfToday }
        }
      },
      {
        $group: {
          _id: '$user',
          dailyTradingProfit: { $sum: '$income' }
        }
      }
    ]);
    
    console.log(`✅ Found ${todayTradingProfits.length} users with Trading Profit today\n`);
    
    if (todayTradingProfits.length === 0) {
      console.log('⚠️  No users received trading profit today. Level Income cannot be distributed.');
      await mongoose.disconnect();
      return;
    }

    // Check existing level income records for today
    const existingLevelIncomes = await CommissionIncome.find({
      type: 'Level Income',
      status: 'Completed',
      createdAt: { $gte: startOfToday, $lte: endOfToday }
    });
    
    const usersWithLevelIncome = new Set(existingLevelIncomes.map(li => li.user.toString()));
    console.log(`📊 Step 2: Checking existing Level Income records...`);
    console.log(`   Users who already have Level Income: ${usersWithLevelIncome.size}`);
    console.log(`   Total Level Income records: ${existingLevelIncomes.length}\n`);

    // Distribute Level Income for all users who got trading profit today
    console.log('📊 Step 3: Distributing Level Income (Group Trading Profit)...');
    console.log(`   Processing ${todayTradingProfits.length} users sequentially (to avoid stuck issues)...\n`);
    
    let levelIncomeProcessed = 0;
    let levelIncomeErrors = 0;
    let levelIncomeSkipped = 0;
    const levelIncomeErrorsList = [];
    
    // Helper function to add timeout protection
    const withTimeout = (promise, timeoutMs, userId) => {
      return Promise.race([
        promise,
        new Promise((_, reject) => 
          setTimeout(() => reject(new Error(`Timeout after ${timeoutMs}ms`)), timeoutMs)
        )
      ]);
    };
    
    // Process users sequentially (one at a time) to avoid database locks and stuck issues
    for (let i = 0; i < todayTradingProfits.length; i++) {
      const userData = todayTradingProfits[i];
      const userId = userData._id;
      const dailyProfit = userData.dailyTradingProfit;
      
      try {
        // Show progress every 5 users
        if (i % 5 === 0 || i === todayTradingProfits.length - 1) {
          console.log(`📦 Progress: ${i + 1}/${todayTradingProfits.length} users processed...`);
        }
        
        // Add timeout protection (30 seconds per user)
        await withTimeout(
          distributeGenerationROI(userId, dailyProfit, startOfToday),
          30000, // 30 seconds timeout
          userId
        );
        
        levelIncomeProcessed++;
        
      } catch (error) {
        // Check if error is due to timeout
        if (error.message?.includes('Timeout')) {
          console.error(`   ⏱️  Timeout for user ${userId} - skipping after 30 seconds`);
          levelIncomeErrors++;
          levelIncomeErrorsList.push({ userId, error: 'Timeout after 30 seconds' });
          continue;
        }
        
        // Check if error is due to duplicate (already processed)
        if (error.message?.includes('already exists') || error.message?.includes('duplicate')) {
          levelIncomeSkipped++;
          continue;
        }
        
        // Log error and try once more
        console.error(`   ❌ Error for user ${userId}:`, error.message);
        levelIncomeErrors++;
        levelIncomeErrorsList.push({ userId, error: error.message });
        
        // Retry once after 1 second
        try {
          await new Promise(resolve => setTimeout(resolve, 1000));
          await withTimeout(
            distributeGenerationROI(userId, dailyProfit, startOfToday),
            30000,
            userId
          );
          levelIncomeProcessed++;
          levelIncomeErrors--;
          levelIncomeErrorsList.pop();
          console.log(`   ✅ Retry successful for user ${userId}`);
        } catch (retryError) {
          console.error(`   ❌ Retry failed for user ${userId}:`, retryError.message);
        }
      }
      
      // Small delay between users to prevent database overload
      if (i < todayTradingProfits.length - 1) {
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    }
    
    console.log(`\n   ✅ All ${todayTradingProfits.length} users processed\n`);
    
    // Final verification
    console.log('='.repeat(80));
    console.log('🔍 FINAL VERIFICATION');
    console.log('='.repeat(80));
    
    const finalLevelIncomes = await CommissionIncome.find({
      type: 'Level Income',
      status: 'Completed',
      createdAt: { $gte: startOfToday, $lte: endOfToday }
    });
    
    const finalLevelIncomeUsers = new Set(finalLevelIncomes.map(li => li.user.toString())).size;
    const totalLevelIncomeAmount = finalLevelIncomes.reduce((sum, record) => sum + (record.income || 0), 0);
    
    console.log(`✅ Level Income records created: ${finalLevelIncomes.length}`);
    console.log(`✅ Users who received Level Income: ${finalLevelIncomeUsers}`);
    console.log(`✅ Total Level Income distributed: ₹${totalLevelIncomeAmount.toFixed(2)}`);
    console.log(`\n📊 Distribution Summary:`);
    console.log(`   Processed: ${levelIncomeProcessed}`);
    console.log(`   Skipped (already exists): ${levelIncomeSkipped}`);
    console.log(`   Errors: ${levelIncomeErrors}`);
    
    if (levelIncomeErrorsList.length > 0) {
      console.log(`\n⚠️  Users with errors:`);
      levelIncomeErrorsList.forEach(err => {
        console.log(`   - User ${err.userId}: ${err.error}`);
      });
    }
    
    console.log('\n✅ Level Income distribution completed!');
    await mongoose.disconnect();
    console.log('✅ Done');
  } catch (error) {
    console.error('❌ Error:', error.message);
    console.error('Stack trace:', error.stack);
    await mongoose.disconnect();
    process.exit(1);
  }
}

// Run the script
distributeTodayLevelIncome();

