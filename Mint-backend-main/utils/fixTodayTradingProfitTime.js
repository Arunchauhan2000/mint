const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { CommissionIncome } = require('../models/commission.model');

async function fixTodayTradingProfitTime() {
    try {
        await mongoose.connect(process.env.DATABASE_URL);
        console.log('✅ Connected to database\n');

        // Get today's date range (start and end of today)
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        
        const endOfToday = new Date();
        endOfToday.setHours(23, 59, 59, 999);

        console.log('🔍 Finding all Trading Profit Income records from today...');
        console.log(`   Date range: ${today.toISOString()} to ${endOfToday.toISOString()}\n`);

        // Find all trading profit records from today
        const todayTradingProfits = await CommissionIncome.find({
            type: "Trading Profit Income",
            createdAt: { $gte: today, $lte: endOfToday }
        }).sort({ createdAt: 1 });

        console.log(`📊 Found ${todayTradingProfits.length} Trading Profit Income records for today\n`);

        if (todayTradingProfits.length === 0) {
            console.log('⚠️  No trading profit records found for today.');
            await mongoose.disconnect();
            return;
        }

        let updatedCount = 0;
        let skippedCount = 0;

        // Process each record
        for (const record of todayTradingProfits) {
            const recordDate = new Date(record.createdAt);
            
            // Convert to IST (UTC+5:30)
            const istOffset = 5.5 * 60 * 60 * 1000; // 5 hours 30 minutes in milliseconds
            const istDate = new Date(recordDate.getTime() + istOffset);
            
            // Get IST time components
            const hours = istDate.getUTCHours();
            const minutes = istDate.getUTCMinutes();
            const seconds = istDate.getUTCSeconds();

            // Check if createdAt is between 12:00:00 AM and 12:00:59 AM IST (first minute after midnight)
            if (hours === 0 && minutes === 0) {
                // Create new date: same IST date but time set to 5:30 AM IST
                // Get the date part (year, month, day) in IST
                const year = istDate.getUTCFullYear();
                const month = istDate.getUTCMonth();
                const day = istDate.getUTCDate();
                
                // Create new date at 5:30 AM IST
                const newIstDate = new Date(Date.UTC(year, month, day, 5, 30, 0, 0));
                
                // Convert back to UTC for storage (subtract IST offset)
                const newDate = new Date(newIstDate.getTime() - istOffset);

                // Update the record using native MongoDB collection to bypass Mongoose timestamps
                const db = mongoose.connection.db;
                const collection = db.collection('commissions');
                await collection.updateOne(
                    { _id: record._id },
                    { $set: { createdAt: newDate } }
                );

                console.log(`✅ Updated record ID: ${record._id}`);
                console.log(`   Old time: ${record.createdAt.toISOString()}`);
                console.log(`   New time: ${newDate.toISOString()}`);
                console.log(`   User: ${record.user}, Income: ₹${record.income}\n`);

                updatedCount++;
            } else {
                console.log(`⏭️  Skipped record ID: ${record._id} (time is ${hours}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}, not in 12:00 AM range)\n`);
                skippedCount++;
            }
        }

        console.log('='.repeat(80));
        console.log(`\n📈 Summary:`);
        console.log(`   Total records found: ${todayTradingProfits.length}`);
        console.log(`   ✅ Updated: ${updatedCount}`);
        console.log(`   ⏭️  Skipped: ${skippedCount}`);
        console.log('='.repeat(80));

        await mongoose.disconnect();
        console.log('\n✅ Script completed successfully!');
    } catch (error) {
        console.error('❌ Error:', error);
        await mongoose.disconnect();
        process.exit(1);
    }
}

// Run the script
fixTodayTradingProfitTime();

