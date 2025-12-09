const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { UserModel } = require('../models/user.model');
const { CommissionIncome } = require('../models/commission.model');

async function fixRamYadavDatesDirect() {
    try {
        await mongoose.connect(process.env.DATABASE_URL);
        console.log('✅ Connected to database\n');

        // Find Biswajit Patra
        const biswajit = await UserModel.findOne({ id: '55835757' });
        if (!biswajit) {
            console.log(`❌ Biswajit Patra not found`);
            await mongoose.disconnect();
            return;
        }

        // Find Ram Yadav
        const ramYadav = await UserModel.findOne({ id: '55763504' });
        if (!ramYadav) {
            console.log(`❌ Ram Yadav not found`);
            await mongoose.disconnect();
            return;
        }

        console.log('='.repeat(80));
        console.log(`📊 FIXING RAM YADAV LEVEL INCOME DATES (DIRECT UPDATE)`);
        console.log('='.repeat(80));

        // Get trading profit dates
        const tradingProfits = await CommissionIncome.find({
            user: biswajit._id,
            type: "Trading Profit Income",
            status: "Completed"
        }).sort({ createdAt: 1 });

        const dates = [];
        for (const tp of tradingProfits) {
            const date = new Date(tp.createdAt);
            date.setHours(0, 0, 0, 0);
            date.setUTCHours(0, 0, 0, 0); // 5:30 AM IST = 00:00 UTC
            dates.push(date);
        }

        console.log(`\n📅 Trading Profit Dates:`);
        dates.forEach((d, i) => {
            console.log(`   ${i + 1}. ${d.toISOString()} (${d.toLocaleDateString()})`);
        });

        // Get level income records
        const levelIncomes = await CommissionIncome.find({
            user: ramYadav._id,
            fromUser: biswajit._id,
            type: "Level Income",
            status: "Completed",
            level: 1
        }).sort({ createdAt: 1 });

        console.log(`\n📊 Found ${levelIncomes.length} Level 1 records to fix\n`);

        let fixedCount = 0;

        for (let i = 0; i < Math.min(levelIncomes.length, dates.length); i++) {
            const li = levelIncomes[i];
            const targetDate = dates[i];
            
            console.log(`📅 Record ${i + 1} (ID: ${li.id}):`);
            console.log(`   Old Date: ${new Date(li.createdAt).toLocaleString()}`);
            
            // Direct update using MongoDB
            const result = await CommissionIncome.updateOne(
                { _id: li._id },
                { $set: { createdAt: targetDate } }
            );
            
            if (result.modifiedCount > 0) {
                console.log(`   ✅ Updated to: ${targetDate.toLocaleString()}`);
                fixedCount++;
            } else {
                console.log(`   ⏭️  No change needed`);
            }
        }

        console.log(`\n${'='.repeat(80)}`);
        console.log(`📊 SUMMARY`);
        console.log('='.repeat(80));
        console.log(`   Fixed: ${fixedCount} records`);
        console.log('='.repeat(80));

        // Verify
        console.log(`\n🔍 Verification:`);
        const updated = await CommissionIncome.find({
            user: ramYadav._id,
            fromUser: biswajit._id,
            type: "Level Income",
            status: "Completed",
            level: 1
        }).sort({ createdAt: 1 });
        
        updated.forEach((li, i) => {
            console.log(`   ${i + 1}. ${new Date(li.createdAt).toLocaleDateString()} - ₹${li.income} - ID: ${li.id}`);
        });

        await mongoose.disconnect();
        console.log('\n✅ Done!');
    } catch (error) {
        console.error('❌ Error:', error.message);
        console.error(error.stack);
        await mongoose.disconnect();
    }
}

fixRamYadavDatesDirect();



