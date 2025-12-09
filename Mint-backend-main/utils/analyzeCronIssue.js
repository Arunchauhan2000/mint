const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { CommissionIncome } = require('../models/commission.model');

async function analyzeCronIssue() {
    try {
        await mongoose.connect(process.env.DATABASE_URL);
        console.log('✅ Connected to database\n');

        // Simulate the cron's date calculation
        const now = new Date();
        console.log('Current time (UTC):', now.toISOString());
        console.log('Current time (IST):', new Date(now.getTime() + 5.5 * 60 * 60 * 1000).toISOString());
        
        const istOffset = 5.5 * 60 * 60 * 1000;
        const utcTime = now.getTime();
        const istTime = new Date(utcTime + istOffset);
        istTime.setUTCHours(0, 0, 0, 0);
        const startOfToday = new Date(istTime.getTime() - istOffset);
        istTime.setUTCHours(23, 59, 59, 999);
        const endOfToday = new Date(istTime.getTime() - istOffset);

        console.log('\n📅 Cron Date Calculation:');
        console.log('   startOfToday (UTC):', startOfToday.toISOString());
        console.log('   endOfToday (UTC):', endOfToday.toISOString());
        console.log('   startOfToday (IST):', new Date(startOfToday.getTime() + istOffset).toISOString());

        // Get actual trading profit records
        const tradingProfits = await CommissionIncome.find({
            type: "Trading Profit Income",
            status: "Completed",
            createdAt: { $gte: startOfToday, $lte: endOfToday }
        }).limit(5).sort({ createdAt: 1 });

        console.log(`\n📊 Trading Profit Records (found ${tradingProfits.length}):`);
        tradingProfits.forEach(tp => {
            const tpIst = new Date(tp.createdAt.getTime() + istOffset);
            console.log(`   Created At (UTC): ${tp.createdAt.toISOString()}`);
            console.log(`   Created At (IST): ${tpIst.toISOString()}`);
            console.log(`   User: ${tp.user}`);
            console.log('');
        });

        // Check what the cron would query
        const cronQuery = await CommissionIncome.aggregate([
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
                    dailyTradingProfit: { $sum: "$income" }
                }
            }
        ]);

        console.log(`\n📊 Cron Query Result: ${cronQuery.length} users found`);
        console.log('   This is what Step 3 would process\n');

        // Check if level income exists
        const levelIncomes = await CommissionIncome.find({
            type: "Level Income",
            status: "Completed",
            createdAt: { $gte: startOfToday, $lte: endOfToday }
        });

        console.log(`📊 Level Income Records: ${levelIncomes.length}`);
        if (levelIncomes.length === 0) {
            console.log('\n❌ ISSUE FOUND: No Level Income records exist for today!');
            console.log('   This means Step 3 either:');
            console.log('   1. Did not run');
            console.log('   2. Failed silently');
            console.log('   3. Date range mismatch');
        }

        await mongoose.disconnect();
    } catch (error) {
        console.error('❌ Error:', error);
        await mongoose.disconnect();
    }
}

analyzeCronIssue();

