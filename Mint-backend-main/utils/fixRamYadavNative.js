const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { UserModel } = require('../models/user.model');
const { CommissionIncome } = require('../models/commission.model');

async function fixRamYadavNative() {
    try {
        await mongoose.connect(process.env.DATABASE_URL);
        console.log('✅ Connected to database\n');

        const biswajit = await UserModel.findOne({ id: '55835757' });
        const ramYadav = await UserModel.findOne({ id: '55763504' });

        // Get trading profit records
        const tradingProfits = await CommissionIncome.find({
            user: biswajit._id,
            type: "Trading Profit Income",
            status: "Completed"
        }).sort({ createdAt: 1 });

        // Get level income records
        const levelIncomes = await CommissionIncome.find({
            user: ramYadav._id,
            fromUser: biswajit._id,
            type: "Level Income",
            status: "Completed",
            level: 1
        }).sort({ createdAt: 1 });

        console.log(`📊 Fixing ${levelIncomes.length} records using native MongoDB update...\n`);

        const db = mongoose.connection.db;
        const collection = db.collection('commissions');

        for (let i = 0; i < Math.min(levelIncomes.length, tradingProfits.length); i++) {
            const li = levelIncomes[i];
            const tp = tradingProfits[i];
            const targetDate = new Date(tp.createdAt); // Use exact trading profit date
            
            console.log(`Record ${i + 1} (${li.id}):`);
            console.log(`   Old: ${new Date(li.createdAt).toISOString()}`);
            console.log(`   New: ${targetDate.toISOString()}`);
            
            // Use native MongoDB update to bypass mongoose timestamps
            const result = await collection.updateOne(
                { _id: li._id },
                { $set: { createdAt: targetDate } }
            );
            
            console.log(`   Result: ${result.modifiedCount} modified\n`);
        }

        // Verify using native query
        console.log('🔍 Verification (using native query):');
        const updated = await collection.find({
            _id: { $in: levelIncomes.map(li => li._id) }
        }).sort({ createdAt: 1 }).toArray();
        
        updated.forEach((li, i) => {
            const date = new Date(li.createdAt);
            console.log(`   ${i + 1}. ${date.toLocaleDateString()} ${date.toLocaleTimeString()} - ${li.id}`);
        });

        await mongoose.disconnect();
        console.log('\n✅ Done!');
    } catch (error) {
        console.error('❌ Error:', error.message);
        console.error(error.stack);
        await mongoose.disconnect();
    }
}

fixRamYadavNative();



