const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { CommissionIncome } = require('../models/commission.model');
const { UserModel } = require('../models/user.model');

async function verifyLevelIncomeRestore() {
  try {
    await mongoose.connect(process.env.DATABASE_URL);
    console.log('✅ Connected to database\n');

    console.log('='.repeat(80));
    console.log('🔍 VERIFYING LEVEL INCOME RECORDS');
    console.log('='.repeat(80));

    // Get all level income records
    const allLevelIncomes = await CommissionIncome.find({
      type: "Level Income",
      status: "Completed"
    }).populate('user', 'id username').populate('fromUser', 'id username').sort({ createdAt: 1 });

    console.log(`\n📊 Total Level Income Records: ${allLevelIncomes.length}\n`);

    // Group by user + level + fromUser
    const groupedRecords = new Map();
    
    allLevelIncomes.forEach(record => {
      if (!record.user || !record.fromUser || !record.level) return;
      
      const key = `${record.user.username || record.user.id}_Level${record.level}_from_${record.fromUser.username || record.fromUser.id}`;
      
      if (!groupedRecords.has(key)) {
        groupedRecords.set(key, []);
      }
      groupedRecords.get(key).push(record);
    });

    console.log('📋 Records by User + Level + FromUser:\n');
    let duplicateCount = 0;
    
    for (const [key, records] of groupedRecords.entries()) {
      if (records.length > 1) {
        console.log(`⚠️  ${key}: ${records.length} records (DUPLICATE)`);
        records.forEach((r, idx) => {
          console.log(`   ${idx + 1}. ID: ${r.id || r._id} | Income: ₹${r.income} | Date: ${new Date(r.createdAt).toLocaleString()}`);
        });
        duplicateCount++;
        console.log('');
      } else {
        console.log(`✅ ${key}: ${records.length} record`);
      }
    }

    console.log('\n' + '='.repeat(80));
    console.log('📊 SUMMARY');
    console.log('='.repeat(80));
    console.log(`   Total Records: ${allLevelIncomes.length}`);
    console.log(`   Unique Groups: ${groupedRecords.size}`);
    console.log(`   Groups with Duplicates: ${duplicateCount}`);
    console.log('='.repeat(80));

    await mongoose.disconnect();
    console.log('\n✅ Verification complete!');
  } catch (error) {
    console.error('❌ Error:', error.message);
    await mongoose.disconnect();
  }
}

verifyLevelIncomeRestore();


