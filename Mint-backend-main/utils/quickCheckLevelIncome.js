const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { CommissionIncome } = require('../models/commission.model');

async function quickCheck() {
    try {
        await mongoose.connect(process.env.DATABASE_URL);
        console.log('✅ Connected to database\n');

        // Get today's date range
        const now = new Date();
        const istOffset = 5.5 * 60 * 60 * 1000;
        const istNow = new Date(now.getTime() + istOffset);
        const year = istNow.getUTCFullYear();
        const month = istNow.getUTCMonth();
        const day = istNow.getUTCDate();
        const startOfToday = new Date(Date.UTC(year, month, day, 0, 0, 0, 0));
        const endOfToday = new Date(Date.UTC(year, month, day, 23, 59, 59, 999));

        const count = await CommissionIncome.countDocuments({
            type: "Level Income",
            status: "Completed",
            createdAt: { $gte: startOfToday, $lte: endOfToday }
        });

        console.log(`📊 Level Income records for today: ${count}`);

        if (count > 0) {
            const sample = await CommissionIncome.findOne({
                type: "Level Income",
                status: "Completed",
                createdAt: { $gte: startOfToday, $lte: endOfToday }
            });

            if (sample) {
                const istDate = new Date(sample.createdAt.getTime() + istOffset);
                const hours = istDate.getUTCHours();
                const minutes = istDate.getUTCMinutes();
                const ampm = hours >= 12 ? 'PM' : 'AM';
                const displayHours = hours % 12 || 12;
                console.log(`\nSample record:`);
                console.log(`   User ID: ${sample.user}`);
                console.log(`   From User ID: ${sample.fromUser}`);
                console.log(`   Level: ${sample.level}`);
                console.log(`   Income: ₹${sample.income}`);
                console.log(`   Created At (UTC): ${sample.createdAt.toISOString()}`);
                console.log(`   Created At (IST): ${displayHours}:${minutes.toString().padStart(2, '0')} ${ampm}`);
            }
        }

        await mongoose.disconnect();
    } catch (error) {
        console.error('❌ Error:', error);
        await mongoose.disconnect();
    }
}

quickCheck();

