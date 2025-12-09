const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { UserModel } = require('../models/user.model');
const { CommissionIncome } = require('../models/commission.model');

async function checkRatneshThakurRecords() {
    try {
        await mongoose.connect(process.env.DATABASE_URL);
        console.log('✅ Connected to database\n');

        const user = await UserModel.findOne({ username: 'Ratnesh Thakur' });
        if (!user) {
            console.log(`❌ Ratnesh Thakur not found`);
            await mongoose.disconnect();
            return;
        }

        console.log('='.repeat(80));
        console.log(`📊 RATNESH THAKUR RECORDS CHECK`);
        console.log('='.repeat(80));
        console.log(`\n👤 User: ${user.username} (${user.id})`);

        // Get all trading profit records
        const allTradingProfits = await CommissionIncome.find({
            user: user._id,
            type: "Trading Profit Income",
            status: "Completed"
        }).sort({ createdAt: 1 });

        console.log(`\n📊 Trading Profit Records (${allTradingProfits.length} total):`);
        allTradingProfits.forEach((tp, i) => {
            const date = new Date(tp.createdAt);
            console.log(`   ${i + 1}. ₹${tp.income} - ${date.toLocaleDateString()} ${date.toLocaleTimeString()} - ID: ${tp.id}`);
        });

        // Get all level income received
        const allLevelIncomeReceived = await CommissionIncome.find({
            user: user._id,
            type: "Level Income",
            status: "Completed"
        }).sort({ createdAt: 1 });

        console.log(`\n📊 Level Income Received (${allLevelIncomeReceived.length} total):`);
        for (const li of allLevelIncomeReceived) {
            const fromUser = await UserModel.findById(li.fromUser);
            const date = new Date(li.createdAt);
            console.log(`   - Level ${li.level}: ₹${li.income} from ${fromUser?.username || 'Unknown'} - ${date.toLocaleDateString()} ${date.toLocaleTimeString()} - ID: ${li.id}`);
        }

        // Get all level income generated (to uplines)
        const allLevelIncomeGenerated = await CommissionIncome.find({
            fromUser: user._id,
            type: "Level Income",
            status: "Completed"
        }).sort({ createdAt: 1 });

        console.log(`\n📊 Level Income Generated to Uplines (${allLevelIncomeGenerated.length} total):`);
        for (const li of allLevelIncomeGenerated) {
            const toUser = await UserModel.findById(li.user);
            const date = new Date(li.createdAt);
            console.log(`   - Level ${li.level}: ₹${li.income} to ${toUser?.username || 'Unknown'} - ${date.toLocaleDateString()} ${date.toLocaleTimeString()} - ID: ${li.id}`);
        }

        // Check records before 15th
        const cutoffDate = new Date('2025-11-15');
        cutoffDate.setHours(0, 0, 0, 0);
        cutoffDate.setUTCHours(0, 0, 0, 0);

        const tradingBefore15 = allTradingProfits.filter(tp => new Date(tp.createdAt) < cutoffDate);
        const levelReceivedBefore15 = allLevelIncomeReceived.filter(li => new Date(li.createdAt) < cutoffDate);
        const levelGeneratedBefore15 = allLevelIncomeGenerated.filter(li => new Date(li.createdAt) < cutoffDate);

        console.log(`\n${'='.repeat(80)}`);
        console.log(`📅 RECORDS BEFORE 15TH NOVEMBER:`);
        console.log('='.repeat(80));
        console.log(`   Trading Profit: ${tradingBefore15.length} records`);
        console.log(`   Level Income Received: ${levelReceivedBefore15.length} records`);
        console.log(`   Level Income Generated: ${levelGeneratedBefore15.length} records`);
        console.log(`   Total: ${tradingBefore15.length + levelReceivedBefore15.length + levelGeneratedBefore15.length} records`);

        if (tradingBefore15.length > 0 || levelReceivedBefore15.length > 0 || levelGeneratedBefore15.length > 0) {
            console.log(`\n⚠️  Found records before 15th that can be removed!`);
        } else {
            console.log(`\n✅ No records found before 15th November.`);
        }

        await mongoose.disconnect();
        console.log('\n✅ Done!');
    } catch (error) {
        console.error('❌ Error:', error.message);
        console.error(error.stack);
        await mongoose.disconnect();
    }
}

checkRatneshThakurRecords();


