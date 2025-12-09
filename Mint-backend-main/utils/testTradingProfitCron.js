const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });

const { generateTradingProfitOnly } = require('../services/tradingProfitOnly');

async function testTradingProfitCron() {
  try {
    // Connect to MongoDB
    const mongoUri = process.env.DATABASE_URL;
    if (!mongoUri) {
      console.error('❌ ERROR: DATABASE_URL not found in .env file');
      process.exit(1);
    }
    
    console.log('🔌 Connecting to MongoDB...');
    await mongoose.connect(mongoUri);
    console.log('✅ Connected to MongoDB\n');

    console.log('='.repeat(80));
    console.log('🧪 TESTING TRADING PROFIT GENERATION');
    console.log('='.repeat(80));
    console.log(`📅 Current Time (IST): ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}\n`);

    // Run the trading profit generation
    const result = await generateTradingProfitOnly();

    console.log('\n' + '='.repeat(80));
    console.log('📊 TEST RESULTS');
    console.log('='.repeat(80));
    console.log(`✅ Processed: ${result.processed} users`);
    console.log(`⏭️  Skipped: ${result.skipped} users`);
    console.log(`❌ Errors: ${result.errors} users`);

    await mongoose.disconnect();
    console.log('\n✅ Test completed');
  } catch (error) {
    console.error('❌ Error:', error.message);
    console.error('Stack trace:', error.stack);
    await mongoose.disconnect();
    process.exit(1);
  }
}

// Run the test
testTradingProfitCron();

