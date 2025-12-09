const cron = require('node-cron');
const { calculateAndDistributeROI, calculateAndDistributeLevelIncome } = require('../utils/distribution.service');

console.log('🚀 New ROI and Level Income Cron Jobs Scheduled (IST timezone):');

// ROI Distribution: Roz subah 4:00 baje
cron.schedule('0 4 * * *', async () => {
  console.log('⏰ Running daily ROI distribution cron job...');
  await calculateAndDistributeROI();
}, {
  timezone: "Asia/Kolkata"
});

// Level Income Distribution: Roz subah 4:15 baje
cron.schedule('15 4 * * *', async () => {
  console.log('⏰ Running daily Level Income distribution on ROI cron job...');
  await calculateAndDistributeLevelIncome();
}, {
  timezone: "Asia/Kolkata"
});