const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const { CommissionIncome } = require('../models/commission.model');
const { UserModel } = require('../models/user.model');

async function checkLevelIncomeDates() {
    try {
        const mongoUri = process.env.DATABASE_URL || process.env.MONGODB_URI || process.env.MONGO_URI;
        await mongoose.connect(mongoUri);
        console.log('✅ Connected to database\n');
        
        // Get all level income records
        const allRecords = await CommissionIncome.find({
            type: "Level Income",
            status: "Completed"
        }).populate('user', 'username id').populate('fromUser', 'username id').sort({ createdAt: 1 });
        
        console.log(`📊 Total Level Income records: ${allRecords.length}\n`);
        
        // Group by date
        const recordsByDate = new Map();
        
        for (const record of allRecords) {
            const recordDate = new Date(record.createdAt);
            const istOffset = 5.5 * 60 * 60 * 1000;
            const istDate = new Date(recordDate.getTime() + istOffset);
            const dateKey = istDate.toISOString().split('T')[0];
            
            if (!recordsByDate.has(dateKey)) {
                recordsByDate.set(dateKey, []);
            }
            recordsByDate.get(dateKey).push(record);
        }
        
        console.log('📅 Level Income Records by Date:\n');
        for (const [date, records] of Array.from(recordsByDate.entries()).sort()) {
            console.log(`${date}: ${records.length} records`);
            if (date === '2025-11-14' || date === '2025-11-15' || date === '2025-11-16') {
                records.forEach(r => {
                    console.log(`   - ${r.user?.username || r.user?.id} (Level ${r.level} from ${r.fromUser?.username || r.fromUser?.id}): $${r.income}, Created: ${r.createdAt}`);
                });
            }
        }
        
        await mongoose.disconnect();
    } catch (error) {
        console.error('Error:', error);
        await mongoose.disconnect();
    }
}

checkLevelIncomeDates();

