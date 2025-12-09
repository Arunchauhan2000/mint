const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { UserModel } = require('../models/user.model');

/**
 * Script to check sponsor's direct partners and level unlocking
 */
async function checkSponsorDirects(userIdString) {
  try {
    await mongoose.connect(process.env.DATABASE_URL);
    console.log('✅ Connected to database\n');

    const user = await UserModel.findOne({ id: userIdString });
    if (!user) {
      console.log(`❌ User with ID ${userIdString} not found`);
      await mongoose.disconnect();
      return;
    }

    if (!user.sponsor) {
      console.log(`❌ User has no sponsor`);
      await mongoose.disconnect();
      return;
    }

    const sponsor = await UserModel.findById(user.sponsor).populate('partners', 'id username active');
    
    console.log('='.repeat(80));
    console.log(`📊 SPONSOR DIRECT PARTNERS CHECK`);
    console.log('='.repeat(80));
    console.log(`\n👤 User: ${user.username} (${user.id})`);
    console.log(`👥 Sponsor: ${sponsor.username} (${sponsor.id})`);
    
    console.log(`\n📋 Sponsor's Direct Partners (Total: ${sponsor.partners?.length || 0}):`);
    
    if (!sponsor.partners || sponsor.partners.length === 0) {
      console.log(`   ❌ No direct partners found`);
    } else {
      let activeCount = 0;
      sponsor.partners.forEach((partner, index) => {
        const isActive = partner.active?.isActive && !partner.active?.isBlocked;
        if (isActive) activeCount++;
        console.log(`   ${index + 1}. ${partner.username} (${partner.id}) - ${isActive ? '✅ Active' : '❌ Inactive'}`);
      });
      
      console.log(`\n📊 Active Directs: ${activeCount}`);
      const unlockedDirects = Math.min(activeCount, 9);
      const maxUnlockedLevel = unlockedDirects * 2;
      
      console.log(`   Unlocked Directs (max 9): ${unlockedDirects}`);
      console.log(`   Max Unlocked Level: ${maxUnlockedLevel}`);
      
      if (maxUnlockedLevel < 3) {
        console.log(`\n❌ ISSUE: Sponsor only has ${maxUnlockedLevel} levels unlocked`);
        console.log(`   Promotion bonus requires level 3+, but sponsor only unlocks up to level ${maxUnlockedLevel}`);
        console.log(`   Sponsor needs at least 2 active directs to unlock level 3`);
      } else {
        console.log(`\n✅ Sponsor has enough directs to unlock level 3+`);
      }
    }

    await mongoose.disconnect();
  } catch (error) {
    console.error('❌ Error:', error);
    await mongoose.disconnect();
    process.exit(1);
  }
}

if (require.main === module) {
  const userId = process.argv[2] || "55763504";
  checkSponsorDirects(userId)
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}

module.exports = { checkSponsorDirects };



