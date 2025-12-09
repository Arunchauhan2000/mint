/**
 * Verify Cron Flow Script
 * 
 * This script verifies that the cron jobs are scheduled correctly:
 * - 5:15 AM IST: Reset todayRoiCollected
 * - 5:30 AM IST: Trading Profit Generation
 * - 5:45 AM IST: Level Income Generation
 * 
 * Usage: node utils/verifyCronFlow.js
 */

require('dotenv').config({ path: './.env' });

console.log('\n' + '='.repeat(80));
console.log('📋 CRON FLOW VERIFICATION');
console.log('='.repeat(80) + '\n');

console.log('✅ Expected Flow:');
console.log('   1. 5:15 AM IST → Reset todayRoiCollected flag');
console.log('   2. 5:30 AM IST → Generate Trading Profit');
console.log('   3. 5:45 AM IST → Generate Level Income\n');

console.log('📁 Checking cron files...\n');

// Check if roi.cron.js exists and is enabled
const fs = require('fs');
const path = require('path');

const roiCronPath = path.join(__dirname, '../cron/roi.cron.js');
const dailyCronPath = path.join(__dirname, '../cron/daily.cron.js');
const appJsPath = path.join(__dirname, '../app.js');

let allGood = true;

// Check roi.cron.js
if (fs.existsSync(roiCronPath)) {
  const roiCronContent = fs.readFileSync(roiCronPath, 'utf8');
  if (roiCronContent.includes('"15 5 * * *"')) {
    console.log('✅ roi.cron.js: Scheduled at 5:15 AM IST (15 5 * * *)');
  } else {
    console.log('❌ roi.cron.js: Schedule not found or incorrect');
    allGood = false;
  }
} else {
  console.log('❌ roi.cron.js: File not found');
  allGood = false;
}

// Check daily.cron.js
if (fs.existsSync(dailyCronPath)) {
  const dailyCronContent = fs.readFileSync(dailyCronPath, 'utf8');
  
  // Check Trading Profit cron (5:30 AM)
  if (dailyCronContent.includes('"30 5 * * *"')) {
    console.log('✅ daily.cron.js: Trading Profit scheduled at 5:30 AM IST (30 5 * * *)');
  } else {
    console.log('❌ daily.cron.js: Trading Profit schedule not found or incorrect');
    allGood = false;
  }
  
  // Check Level Income cron (5:45 AM)
  if (dailyCronContent.includes('"45 5 * * *"')) {
    console.log('✅ daily.cron.js: Level Income scheduled at 5:45 AM IST (45 5 * * *)');
  } else {
    console.log('❌ daily.cron.js: Level Income schedule not found or incorrect');
    allGood = false;
  }
  
  // Check if reset is removed from 5:30 AM cron
  if (dailyCronContent.includes('Step 0: Verifying reset was done')) {
    console.log('✅ daily.cron.js: Reset removed from 5:30 AM (only verification)');
  } else if (dailyCronContent.includes('Resetting todayRoiCollected flags')) {
    console.log('⚠️  daily.cron.js: Reset still present in 5:30 AM cron (should be removed)');
    allGood = false;
  }
} else {
  console.log('❌ daily.cron.js: File not found');
  allGood = false;
}

// Check app.js
if (fs.existsSync(appJsPath)) {
  const appJsContent = fs.readFileSync(appJsPath, 'utf8');
  
  // Check if roi.cron is enabled
  const roiCronLine = appJsContent.split('\n').find(line => line.includes('roi.cron'));
  if (roiCronLine && roiCronLine.trim().startsWith('require') && !roiCronLine.includes('// DISABLED') && !roiCronLine.trim().startsWith('//')) {
    console.log('✅ app.js: roi.cron.js is enabled');
  } else if (roiCronLine && (roiCronLine.includes('// DISABLED') || roiCronLine.trim().startsWith('//'))) {
    console.log('❌ app.js: roi.cron.js is DISABLED (should be enabled)');
    allGood = false;
  } else {
    console.log('⚠️  app.js: roi.cron.js not found or status unclear');
    allGood = false;
  }
  
  // Check if daily.cron is enabled
  if (appJsContent.includes('require("./cron/daily.cron")')) {
    console.log('✅ app.js: daily.cron.js is enabled');
  } else {
    console.log('❌ app.js: daily.cron.js is not enabled');
    allGood = false;
  }
} else {
  console.log('❌ app.js: File not found');
  allGood = false;
}

console.log('\n' + '='.repeat(80));
if (allGood) {
  console.log('✅ ALL CHECKS PASSED! Cron flow is configured correctly.');
  console.log('\n📅 Daily Schedule:');
  console.log('   5:15 AM IST → Reset todayRoiCollected');
  console.log('   5:30 AM IST → Trading Profit Generation');
  console.log('   5:45 AM IST → Level Income Generation');
} else {
  console.log('❌ SOME CHECKS FAILED! Please review the cron configuration.');
}
console.log('='.repeat(80) + '\n');

