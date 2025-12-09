const cron = require('node-cron');
const { UserModel } = require('../models/user.model');
const { calculateMatchingBonus } = require('./matchingBonus');


cron.schedule('30 5 * * *', async () => {
  try {
    console.log("✅ Running daily matching bonus calculation...");

    const users = await UserModel.find({}); // sabhi users

    for (let user of users) {
      // calculate matching bonus for each new user (10% example)
      await calculateMatchingBonus(user._id, 10);
    }

    console.log("✅ Daily matching bonus calculation completed.");
  } catch (err) {
    console.error("Error in matching bonus cron:", err);
  }
}, {
  scheduled: true,
  timezone: "Asia/Kolkata"
});