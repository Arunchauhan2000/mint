const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { UserModel } = require('../models/user.model');
const { CommissionIncome } = require('../models/commission.model');

async function fixRamYadavFinal() {
    try {
        await mongoose.connect(process.env.DATABASE_URL);
        console.log('✅ Connected to database\n');

        const biswajit = await UserModel.findOne({ id: '55835757' });
        const ramYadav = await UserModel.findOne({ id: '55763504' });

        // Get trading profit records with their exact dates
        const tradingProfits = await CommissionIncome.find({
            user: biswajit._id,
            type: "Trading Profit Income",
            status: "Completed"
        }).sort({ createdAt: 1 });

        console.log('📅 Trading Profit Dates:');
        const tradingDates = [];
        tradingProfits.forEach((tp, i) => {
            const date = new Date(tp.createdAt);
            console.log(`   ${i + 1}. ${date.toISOString()} (${date.toLocaleString()})`);
            tradingDates.push(new Date(tp.createdAt)); // Use exact date from trading profit
        });

        // Get level income records
        const levelIncomes = await CommissionIncome.find({
            user: ramYadav._id,
            fromUser: biswajit._id,
            type: "Level Income",
            status: "Completed",
            level: 1
        }).sort({ createdAt: 1 });

        console.log(`\n📊 Fixing ${levelIncomes.length} Level 1 records...\n`);

        for (let i = 0; i < Math.min(levelIncomes.length, tradingDates.length); i++) {
            const li = levelIncomes[i];
            const targetDate = new Date(tradingDates[i]); // Use exact trading profit date
            
            console.log(`Record ${i + 1} (${li.id}):`);
            console.log(`   Old: ${new Date(li.createdAt).toISOString()}`);
            console.log(`   New: ${targetDate.toISOString()}`);
            
            // Update using _id directly
            await CommissionIncome.updateOne(
                { _id: li._id },
                { $set: { createdAt: targetDate } }
            );
            
            console.log(`   ✅ Updated\n`);
        }

        // Verify
        console.log('🔍 Verification:');
        const updated = await CommissionIncome.find({
            user: ramYadav._id,
            fromUser: biswajit._id,
            type: "Level Income",
            status: "Completed",
            level: 1
        }).sort({ createdAt: 1 });
        
        updated.forEach((li, i) => {
            console.log(`   ${i + 1}. ${new Date(li.createdAt).toLocaleDateString()} - ${li.id}`);
        });

        await mongoose.disconnect();
        console.log('\n✅ Done!');
    } catch (error) {
        console.error('❌ Error:', error.message);
        console.error(error.stack);
        await mongoose.disconnect();
    }
}

fixRamYadavFinal();



