const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { CommissionIncome } = require('../models/commission.model');
const { UserModel } = require('../models/user.model');

async function checkTradingProfitTimes() {
    try {
        await mongoose.connect(process.env.DATABASE_URL);
        console.log('✅ Connected to database\n');

        // Get today's date range (start and end of today in IST)
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        
        const endOfToday = new Date();
        endOfToday.setHours(23, 59, 59, 999);

        console.log('🔍 Checking Trading Profit Income records from today...\n');

        // Find all trading profit records from today
        const todayTradingProfits = await CommissionIncome.find({
            type: "Trading Profit Income",
            createdAt: { $gte: today, $lte: endOfToday }
        }).populate('user', 'username id').sort({ createdAt: 1 });

        console.log(`📊 Found ${todayTradingProfits.length} records\n`);

        const istOffset = 5.5 * 60 * 60 * 1000;

        for (const record of todayTradingProfits) {
            const recordDate = new Date(record.createdAt);
            const istDate = new Date(recordDate.getTime() + istOffset);
            
            const hours = istDate.getUTCHours();
            const minutes = istDate.getUTCMinutes();
            const seconds = istDate.getUTCSeconds();
            
            const timeStr = `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
            const ampm = hours >= 12 ? 'PM' : 'AM';
            const displayHours = hours % 12 || 12;
            const displayTime = `${displayHours}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')} ${ampm}`;
            
            console.log(`User: ${record.user?.username || record.user?.id || 'N/A'}`);
            console.log(`  UTC: ${record.createdAt.toISOString()}`);
            console.log(`  IST: ${displayTime}`);
            console.log(`  Income: ₹${record.income}\n`);
        }

        await mongoose.disconnect();
    } catch (error) {
        console.error('❌ Error:', error);
        await mongoose.disconnect();
        process.exit(1);
    }
}

checkTradingProfitTimes();

