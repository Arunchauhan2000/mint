const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });

/**
 * Check current promotion bonus percentages for each level
 */
function checkPromoBonusPercentages() {
  console.log('='.repeat(80));
  console.log('📊 PROMOTION BONUS PERCENTAGES CHECK');
  console.log('='.repeat(80));
  
  // Current percentages used in code
  const currentPercentages = [0.20, 0.15, 0.10, 0.08, 0.07, 0.06, 0.05, 0.04, 0.03, 0.02, 0.01, 0.01, 0.02, 0.03, 0.03, 0.03, 0.03, 0.04];
  
  console.log('\n📋 CURRENT PROMOTION BONUS PERCENTAGES:');
  console.log('   (Level is 0-indexed in code, so Level 1 = index 0)');
  console.log('');
  
  for (let i = 0; i < Math.min(currentPercentages.length, 3); i++) {
    const level = i + 1;
    const percentage = currentPercentages[i] * 100;
    console.log(`   Level ${level}: ${percentage}% (${currentPercentages[i]})`);
  }
  
  console.log('\n📋 REQUIRED PROMOTION BONUS PERCENTAGES (as per your requirement):');
  console.log('   Level 1: 3%');
  console.log('   Level 2: 2%');
  console.log('   Level 3: 1%');
  
  console.log('\n' + '='.repeat(80));
  console.log('❌ MISMATCH FOUND!');
  console.log('='.repeat(80));
  console.log('   Current Level 1: 20% → Should be: 3%');
  console.log('   Current Level 2: 15% → Should be: 2%');
  console.log('   Current Level 3: 10% → Should be: 1%');
  
  console.log('\n💡 SOLUTION:');
  console.log('   Need to change the first 3 percentages in the array:');
  console.log('   [0.03, 0.02, 0.01, ...rest of the array]');
  console.log('');
  
  // Show what the new array should look like
  const newPercentages = [0.03, 0.02, 0.01, ...currentPercentages.slice(3)];
  console.log('   New array should be:');
  console.log(`   [${newPercentages.map(p => p.toFixed(2)).join(', ')}]`);
  
  console.log('\n📝 Files that need to be updated:');
  console.log('   1. controllers/user.controller.js');
  console.log('   2. controllers/transaction.controller.js');
  console.log('   3. controllers/fund.controller.js');
  console.log('   4. cron/daily.cron.js');
  console.log('   5. utils/levelIncome.calculation.js (if used directly)');
}

checkPromoBonusPercentages();



