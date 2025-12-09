const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { UserModel } = require('../models/user.model');
const { CommissionIncome } = require('../models/commission.model');

// Get start and end of a specific date in IST
const getStartOfDayIST = (date) => {
    const d = new Date(date);
    d.setUTCHours(0, 0, 0, 0);
    const istOffset = 5.5 * 60 * 60 * 1000;
    return new Date(d.getTime() - istOffset);
};

const getEndOfDayIST = (date) => {
    const d = new Date(date);
    d.setUTCHours(23, 59, 59, 999);
    const istOffset = 5.5 * 60 * 60 * 1000;
    return new Date(d.getTime() - istOffset);
};

async function checkRamYadavLevelIncome() {
    try {
        console.log('🔍 Checking Level Income for Ram Yadav (15, 16, 17 November 2025)...\n');
        
        // Connect to database
        await mongoose.connect(process.env.DATABASE_URL);
        console.log('✅ Connected to database\n');
        
        // Find Ram Yadav user
        const ramYadav = await UserModel.findOne({ 
            $or: [
                { username: 'Ram Yadav' },
                { username: /^Ram Yadav$/i }
            ]
        });
        
        if (!ramYadav) {
            console.log('❌ User "Ram Yadav" not found in database');
            await mongoose.disconnect();
            return;
        }
        
        console.log(`✅ Found user: ${ramYadav.username} (ID: ${ramYadav._id})\n`);
        
        // Check dates
        const datesToCheck = [
            { date: new Date('2025-11-15'), label: '15 November 2025' },
            { date: new Date('2025-11-16'), label: '16 November 2025' },
            { date: new Date('2025-11-17'), label: '17 November 2025' }
        ];
        
        console.log('='.repeat(80));
        console.log('📊 LEVEL INCOME ANALYSIS FOR RAM YADAV');
        console.log('='.repeat(80));
        
        // Check 1: Level Income received BY Ram Yadav (as upline)
        console.log('\n📥 LEVEL INCOME RECEIVED BY RAM YADAV (as upline):\n');
        
        for (const dayInfo of datesToCheck) {
            const startOfDay = getStartOfDayIST(dayInfo.date);
            const endOfDay = getEndOfDayIST(dayInfo.date);
            
            const levelIncomeReceived = await CommissionIncome.find({
                user: ramYadav._id,
                type: "Level Income",
                status: "Completed",
                createdAt: { $gte: startOfDay, $lte: endOfDay }
            }).populate('fromUser', 'username id').sort({ level: 1, createdAt: 1 }).lean();
            
            console.log(`\n📅 ${dayInfo.label}:`);
            if (levelIncomeReceived.length === 0) {
                console.log('   ⚠️  No level income received on this date');
            } else {
                console.log(`   ✅ Found ${levelIncomeReceived.length} level income records:\n`);
                let totalIncome = 0;
                levelIncomeReceived.forEach((record, index) => {
                    const fromUser = record.fromUser?.username || record.fromUser?.id || record.fromUser?._id || 'Unknown';
                    const income = Number(record.income) || 0;
                    totalIncome += income;
                    console.log(`   ${index + 1}. Level ${record.level}: From ${fromUser}`);
                    console.log(`      - Income: ₹${income.toFixed(2)}`);
                    console.log(`      - Percentage: ${record.percentage}%`);
                    console.log(`      - Amount (Trading Profit): ₹${Number(record.amount || 0).toFixed(2)}`);
                    console.log(`      - Transaction ID: ${record.id}`);
                    console.log(`      - Created: ${new Date(record.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`);
                    console.log('');
                });
                console.log(`   💰 Total Income for ${dayInfo.label}: ₹${totalIncome.toFixed(2)}\n`);
            }
        }
        
        // Check 2: Level Income generated FROM Ram Yadav (as downline)
        console.log('\n' + '='.repeat(80));
        console.log('📤 LEVEL INCOME GENERATED FROM RAM YADAV (as downline):\n');
        
        for (const dayInfo of datesToCheck) {
            const startOfDay = getStartOfDayIST(dayInfo.date);
            const endOfDay = getEndOfDayIST(dayInfo.date);
            
            // Check if Ram Yadav has trading profit on this date
            const tradingProfit = await CommissionIncome.find({
                user: ramYadav._id,
                type: "Trading Profit Income",
                status: "Completed",
                createdAt: { $gte: startOfDay, $lte: endOfDay }
            }).lean();
            
            const totalTradingProfit = tradingProfit.reduce((sum, tp) => sum + (Number(tp.income) || 0), 0);
            
            // Find level income generated from Ram Yadav
            const levelIncomeGenerated = await CommissionIncome.find({
                fromUser: ramYadav._id,
                type: "Level Income",
                status: "Completed",
                createdAt: { $gte: startOfDay, $lte: endOfDay }
            }).populate('user', 'username id').sort({ level: 1, createdAt: 1 }).lean();
            
            console.log(`\n📅 ${dayInfo.label}:`);
            console.log(`   💵 Trading Profit: ₹${totalTradingProfit.toFixed(2)}`);
            
            if (levelIncomeGenerated.length === 0) {
                console.log('   ⚠️  No level income generated from Ram Yadav on this date');
            } else {
                console.log(`   ✅ Found ${levelIncomeGenerated.length} level income records generated from Ram Yadav:\n`);
                levelIncomeGenerated.forEach((record, index) => {
                    const toUser = record.user?.username || record.user?.id || record.user?._id || 'Unknown';
                    const income = Number(record.income) || 0;
                    console.log(`   ${index + 1}. Level ${record.level}: To ${toUser}`);
                    console.log(`      - Income: ₹${income.toFixed(2)}`);
                    console.log(`      - Percentage: ${record.percentage}%`);
                    console.log(`      - Amount (Trading Profit): ₹${Number(record.amount || 0).toFixed(2)}`);
                    console.log(`      - Transaction ID: ${record.id}`);
                    console.log(`      - Created: ${new Date(record.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`);
                    console.log('');
                });
            }
        }
        
        // Check 3: Summary
        console.log('\n' + '='.repeat(80));
        console.log('📊 SUMMARY');
        console.log('='.repeat(80));
        
        let totalReceived = 0;
        let totalGenerated = 0;
        
        for (const dayInfo of datesToCheck) {
            const startOfDay = getStartOfDayIST(dayInfo.date);
            const endOfDay = getEndOfDayIST(dayInfo.date);
            
            const received = await CommissionIncome.aggregate([
                {
                    $match: {
                        user: ramYadav._id,
                        type: "Level Income",
                        status: "Completed",
                        createdAt: { $gte: startOfDay, $lte: endOfDay }
                    }
                },
                {
                    $group: {
                        _id: null,
                        total: { $sum: "$income" }
                    }
                }
            ]);
            
            const generated = await CommissionIncome.aggregate([
                {
                    $match: {
                        fromUser: ramYadav._id,
                        type: "Level Income",
                        status: "Completed",
                        createdAt: { $gte: startOfDay, $lte: endOfDay }
                    }
                },
                {
                    $group: {
                        _id: null,
                        total: { $sum: "$income" }
                    }
                }
            ]);
            
            const receivedAmount = received[0]?.total || 0;
            const generatedAmount = generated[0]?.total || 0;
            totalReceived += receivedAmount;
            totalGenerated += generatedAmount;
            
            console.log(`\n${dayInfo.label}:`);
            console.log(`   📥 Received: ₹${receivedAmount.toFixed(2)}`);
            console.log(`   📤 Generated: ₹${generatedAmount.toFixed(2)}`);
        }
        
        console.log(`\n💰 TOTAL (15-17 November):`);
        console.log(`   📥 Total Received: ₹${totalReceived.toFixed(2)}`);
        console.log(`   📤 Total Generated: ₹${totalGenerated.toFixed(2)}`);
        
        // Check for duplicates
        console.log('\n' + '='.repeat(80));
        console.log('🔍 DUPLICATE CHECK');
        console.log('='.repeat(80));
        
        for (const dayInfo of datesToCheck) {
            const startOfDay = getStartOfDayIST(dayInfo.date);
            const endOfDay = getEndOfDayIST(dayInfo.date);
            
            const allRecords = await CommissionIncome.find({
                user: ramYadav._id,
                type: "Level Income",
                status: "Completed",
                createdAt: { $gte: startOfDay, $lte: endOfDay }
            }).populate('fromUser', 'username id').lean();
            
            // Group by fromUser and level to find duplicates
            const recordsMap = new Map();
            allRecords.forEach(record => {
                const key = `${record.fromUser?._id || record.fromUser}_${record.level}`;
                if (!recordsMap.has(key)) {
                    recordsMap.set(key, []);
                }
                recordsMap.get(key).push(record);
            });
            
            const duplicates = [];
            for (const [key, records] of recordsMap.entries()) {
                if (records.length > 1) {
                    duplicates.push({ key, records });
                }
            }
            
            console.log(`\n${dayInfo.label}:`);
            if (duplicates.length === 0) {
                console.log('   ✅ No duplicates found');
            } else {
                console.log(`   ⚠️  Found ${duplicates.length} duplicate groups:`);
                duplicates.forEach((dup, idx) => {
                    const fromUser = dup.records[0].fromUser?.username || dup.records[0].fromUser?.id || 'Unknown';
                    console.log(`   ${idx + 1}. From ${fromUser}, Level ${dup.records[0].level}: ${dup.records.length} records`);
                    dup.records.forEach((r, i) => {
                        console.log(`      - Record ${i + 1}: ID ${r._id}, Income ₹${Number(r.income || 0).toFixed(2)}, Created ${new Date(r.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`);
                    });
                });
            }
        }
        
        console.log('\n✅ Analysis completed!');
        await mongoose.disconnect();
        console.log('✅ Disconnected from database');
        
    } catch (error) {
        console.error('\n❌ Error:', error);
        console.error('Stack trace:', error.stack);
        await mongoose.disconnect();
        process.exit(1);
    }
}

// Run the script
if (require.main === module) {
    checkRamYadavLevelIncome();
}

module.exports = { checkRamYadavLevelIncome };



