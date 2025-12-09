const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { UserModel } = require('../models/user.model');
const { CommissionIncome } = require('../models/commission.model');

// Get date string in YYYY-MM-DD format
const getDateString = (date) => {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    return d.toISOString().split('T')[0];
};

// Set date to 5:30 AM IST (00:00 UTC)
const setTo530AMIST = (date) => {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    d.setUTCHours(0, 0, 0, 0); // 5:30 AM IST = 00:00 UTC
    return d;
};

async function fixRamYadavLevelIncomeDates() {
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

        // Find Ram Yadav (the one receiving level income - ID: 55763504)
        const ramYadav = await UserModel.findOne({ id: '55763504' });
        if (!ramYadav) {
            console.log(`❌ Ram Yadav (ID: 55763504) not found`);
            await mongoose.disconnect();
            return;
        }

        console.log('='.repeat(80));
        console.log(`📊 FIXING RAM YADAV LEVEL INCOME DATES FROM BISWAJIT PATRA`);
        console.log('='.repeat(80));
        console.log(`\n👤 From User: ${biswajit.username} (${biswajit.id})`);
        console.log(`👤 To User: ${ramYadav.username} (${ramYadav.id})`);

        // Get all trading profit records for Biswajit Patra, sorted by date
        const tradingProfits = await CommissionIncome.find({
            user: biswajit._id,
            type: "Trading Profit Income",
            status: "Completed"
        }).sort({ createdAt: 1 });

        if (tradingProfits.length === 0) {
            console.log(`\n⚠️  No trading profit records found for Biswajit Patra`);
            await mongoose.disconnect();
            return;
        }

        console.log(`\n📊 Found ${tradingProfits.length} trading profit records for Biswajit Patra`);

        // Get all level income records that Ram Yadav received from Biswajit Patra
        const levelIncomes = await CommissionIncome.find({
            user: ramYadav._id,
            fromUser: biswajit._id,
            type: "Level Income",
            status: "Completed"
        }).sort({ createdAt: 1 });

        console.log(`📊 Found ${levelIncomes.length} level income records for Ram Yadav from Biswajit Patra`);

        if (levelIncomes.length === 0) {
            console.log(`\n⚠️  No level income records found`);
            await mongoose.disconnect();
            return;
        }

        // Group trading profits by date
        const tradingProfitByDate = [];
        const dateMap = new Map();
        
        for (const tp of tradingProfits) {
            const dateStr = getDateString(tp.createdAt);
            if (!dateMap.has(dateStr)) {
                dateMap.set(dateStr, []);
            }
            dateMap.get(dateStr).push(tp);
        }

        // Convert to array and sort
        for (const [dateStr, tps] of dateMap.entries()) {
            const total = tps.reduce((sum, tp) => sum + (Number(tp.income) || 0), 0);
            tradingProfitByDate.push({
                dateStr,
                date: new Date(tps[0].createdAt),
                total,
                records: tps
            });
        }
        tradingProfitByDate.sort((a, b) => a.date - b.date);

        console.log(`\n📅 Trading Profit by Date (Biswajit Patra):`);
        tradingProfitByDate.forEach((tp, index) => {
            console.log(`   ${index + 1}. ${tp.dateStr}: ₹${tp.total.toFixed(2)}`);
        });

        console.log(`\n📅 Current Level Income Dates (Ram Yadav - Level 1):`);
        const level1Records = levelIncomes.filter(li => li.level === 1);
        level1Records.forEach((li, index) => {
            const dateStr = getDateString(li.createdAt);
            const timeStr = new Date(li.createdAt).toLocaleTimeString();
            console.log(`   ${index + 1}. ${dateStr} ${timeStr} - ₹${li.income} - ID: ${li.id}`);
        });

        console.log(`\n🔄 Fixing level income dates...\n`);

        let fixedCount = 0;
        let errorCount = 0;
        let skippedCount = 0;

        // Fix Level 1 records for Ram Yadav
        const level1Incomes = levelIncomes.filter(li => li.level === 1).sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
        
        console.log(`📊 Fixing ${level1Incomes.length} Level 1 records...`);
        
        for (let i = 0; i < Math.min(level1Incomes.length, tradingProfitByDate.length); i++) {
            const li = level1Incomes[i];
            const tpData = tradingProfitByDate[i];
            const targetDate = setTo530AMIST(tpData.date);
            
            const liDateStr = getDateString(li.createdAt);
            const expectedDateStr = tpData.dateStr;
            
            console.log(`\n📅 Record ${i + 1} (ID: ${li.id}):`);
            console.log(`   Current Date: ${liDateStr} ${new Date(li.createdAt).toLocaleTimeString()}`);
            console.log(`   Expected Date: ${expectedDateStr}`);
            console.log(`   Income: ₹${li.income}`);
            
            if (liDateStr !== expectedDateStr) {
                try {
                    const oldDate = new Date(li.createdAt);
                    li.createdAt = targetDate;
                    await li.save();
                    
                    console.log(`   ✅ FIXED:`);
                    console.log(`      Old: ${oldDate.toLocaleString()}`);
                    console.log(`      New: ${targetDate.toLocaleString()}`);
                    fixedCount++;
                } catch (error) {
                    console.error(`   ❌ Error: ${error.message}`);
                    errorCount++;
                }
            } else {
                console.log(`   ⏭️  Already correct`);
                skippedCount++;
            }
        }

        console.log(`\n${'='.repeat(80)}`);
        console.log(`📊 SUMMARY`);
        console.log('='.repeat(80));
        console.log(`   Total Trading Profit Records: ${tradingProfits.length}`);
        console.log(`   Total Trading Profit Dates: ${tradingProfitByDate.length}`);
        console.log(`   Total Level 1 Income Records: ${level1Incomes.length}`);
        console.log(`   Fixed: ${fixedCount} records`);
        console.log(`   Already Correct: ${skippedCount} records`);
        console.log(`   Errors: ${errorCount} records`);
        console.log('='.repeat(80));

        // Verify the fix
        console.log(`\n🔍 Verification - Updated Level Income Dates:`);
        const updatedLevelIncomes = await CommissionIncome.find({
            user: ramYadav._id,
            fromUser: biswajit._id,
            type: "Level Income",
            status: "Completed",
            level: 1
        }).sort({ createdAt: 1 });
        
        updatedLevelIncomes.forEach((li, index) => {
            const dateStr = getDateString(li.createdAt);
            console.log(`   ${index + 1}. ${dateStr} - Level ${li.level} - ₹${li.income} - ID: ${li.id}`);
        });

        await mongoose.disconnect();
        console.log('\n✅ Done!');
    } catch (error) {
        console.error('❌ Error:', error.message);
        console.error(error.stack);
        await mongoose.disconnect();
    }
}

// Run the script
fixRamYadavLevelIncomeDates();
