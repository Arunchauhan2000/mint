const cron = require('node-cron');
const { tradingNodeCron, matchingNodeCron, globalNodeCron, rewardNodeCron } = require('./levelIncome.calculation');

// DISABLED: Trading profit calculation is now handled in cron/daily.cron.js
// Running it every minute was causing performance issues and missed cron executions
// The daily.cron.js runs it once per day at midnight (00:00 IST) which is the correct schedule
// cron.schedule('* * * * *',async () => { 
//     console.log('Trading Node Cron Job Executed');
//     await tradingNodeCron();
//     console.log('Global Node Cron Job Executed');
// });

// Matching bonus cron - runs once per month on the 1st at 6:30 AM IST
cron.schedule('30 6 1 * *', async()=>{
    await matchingNodeCron();
    console.log('Matching Node Cron Job Executed');
}, {
  timezone: "Asia/Kolkata"
});
