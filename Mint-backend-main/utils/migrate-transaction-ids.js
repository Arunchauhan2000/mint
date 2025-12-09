require('dotenv').config({ path: './.env' });
const mongoose = require('mongoose');
const { CommissionIncome } = require('../models/commission.model');
const { TransactionModel } = require('../models/transaction.model');

const migrateTransactionIds = async () => {
  try {
    // Connect to database
    console.log('🔌 Connecting to MongoDB...');
    await mongoose.connect(process.env.DATABASE_URL, {
      serverSelectionTimeoutMS: 30000,
      socketTimeoutMS: 45000,
      connectTimeoutMS: 30000,
    });
    console.log('✅ Connected to MongoDB\n');

    let totalUpdated = 0;
    const results = {
      commission: { found: 0, updated: 0 },
      transaction: { found: 0, updated: 0 }
    };

    // 1. Update CommissionIncome (Commission collection)
    console.log('📊 Updating CommissionIncome IDs...');
    const commissionDocs = await CommissionIncome.find({ id: { $regex: /^YMK-/ } });
    results.commission.found = commissionDocs.length;
    console.log(`   Found ${commissionDocs.length} CommissionIncome records with YMK prefix`);

    for (const doc of commissionDocs) {
      if (doc.id && doc.id.startsWith('YMK-')) {
        const newId = doc.id.replace(/^YMK-/, 'XPEO-');
        await CommissionIncome.updateOne(
          { _id: doc._id },
          { $set: { id: newId } }
        );
        results.commission.updated++;
        if (results.commission.updated % 100 === 0) {
          console.log(`   Updated ${results.commission.updated}/${results.commission.found} CommissionIncome records...`);
        }
      }
    }
    console.log(`   ✅ Updated ${results.commission.updated} CommissionIncome records\n`);

    // 2. Update Transaction IDs
    console.log('📊 Updating Transaction IDs...');
    const transactionDocs = await TransactionModel.find({ id: { $regex: /^YMK-/ } });
    results.transaction.found = transactionDocs.length;
    console.log(`   Found ${transactionDocs.length} Transaction records with YMK prefix`);

    for (const doc of transactionDocs) {
      if (doc.id && doc.id.startsWith('YMK-')) {
        const newId = doc.id.replace(/^YMK-/, 'XPEO-');
        await TransactionModel.updateOne(
          { _id: doc._id },
          { $set: { id: newId } }
        );
        results.transaction.updated++;
        if (results.transaction.updated % 100 === 0) {
          console.log(`   Updated ${results.transaction.updated}/${results.transaction.found} Transaction records...`);
        }
      }
    }
    console.log(`   ✅ Updated ${results.transaction.updated} Transaction records\n`);

    totalUpdated = results.commission.updated + results.transaction.updated;

    // Summary
    console.log('═══════════════════════════════════════════════════════');
    console.log('📋 Migration Summary:');
    console.log('═══════════════════════════════════════════════════════');
    console.log(`CommissionIncome:`);
    console.log(`   Found:    ${results.commission.found}`);
    console.log(`   Updated:  ${results.commission.updated}`);
    console.log(`Transaction:`);
    console.log(`   Found:    ${results.transaction.found}`);
    console.log(`   Updated:  ${results.transaction.updated}`);
    console.log('───────────────────────────────────────────────────────');
    console.log(`Total Updated: ${totalUpdated} records`);
    console.log('═══════════════════════════════════════════════════════\n');

    if (totalUpdated > 0) {
      console.log('✅ Migration completed successfully!');
      console.log('   All YMK- prefixed IDs have been changed to XPEO-');
    } else {
      console.log('ℹ️  No records found with YMK- prefix');
      console.log('   Database is already up to date.');
    }

    await mongoose.connection.close();
    console.log('\n🔌 Database connection closed');
    process.exit(0);

  } catch (error) {
    console.error('\n❌ Migration Error:', error.message);
    console.error(error);
    await mongoose.connection.close();
    process.exit(1);
  }
};

// Run migration
migrateTransactionIds();





