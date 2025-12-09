const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { CommissionIncome } = require('../models/commission.model');

async function verifyDates() {
    try {
        await mongoose.connect(process.env.DATABASE_URL);
        
        const recordIds = [
            'XPEO-LVL93917823832195',
            'XPEO-LVL67218258974153',
            'XPEO-LVL46280745705802'
        ];
        
        const records = await CommissionIncome.find({ id: { $in: recordIds } }).sort({ createdAt: 1 });
        
        console.log('📊 Current Dates in Database:');
        records.forEach((r, i) => {
            console.log(`\n${i + 1}. ID: ${r.id}`);
            console.log(`   createdAt (ISO): ${r.createdAt.toISOString()}`);
            console.log(`   createdAt (Local): ${r.createdAt.toLocaleString()}`);
            console.log(`   Date Only: ${r.createdAt.toLocaleDateString()}`);
        });
        
        await mongoose.disconnect();
    } catch (error) {
        console.error('Error:', error.message);
        await mongoose.disconnect();
    }
}

verifyDates();



