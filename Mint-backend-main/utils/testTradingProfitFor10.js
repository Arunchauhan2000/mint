const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { UserModel } = require('../models/user.model');
const { CommissionIncome } = require('../models/commission.model');
const { calculateDailyROIForUsers } = require('../services/dailyRoi');

async function testTradingProfitFor10() {
    try {
        await mongoose.connect(process.env.DATABASE_URL);
        console.log('✅ Connected to database\n');

        console.log('='.repeat(80));
        console.log(`📊 TESTING TRADING PROFIT FOR ₹10 INVESTMENT`);
        console.log('='.repeat(80));

        // Find users with exactly ₹10 investment
        const usersWith10 = await UserModel.find({
            investment: 10,
            'active.isActive': true,
            'active.isVerified': true,
            'active.isBlocked': false
        }).limit(5);

        console.log(`\n📊 Found ${usersWith10.length} users with ₹10 investment:`);
        usersWith10.forEach((user, i) => {
            console.log(`   ${i + 1}. ${user.username || user.id} (ID: ${user.id}) - Investment: ₹${user.investment}`);
        });

        if (usersWith10.length === 0) {
            console.log(`\n⚠️  No users with ₹10 investment found`);
            await mongoose.disconnect();
            return;
        }

        // Check if they have trading profit
        console.log(`\n📊 Trading Profit Status:`);
        for (const user of usersWith10) {
            const tradingProfits = await CommissionIncome.find({
                user: user._id,
                type: "Trading Profit Income",
                status: "Completed"
            }).sort({ createdAt: -1 }).limit(5);

            console.log(`\n   ${user.username || user.id}:`);
            console.log(`      Total Trading Profit Records: ${tradingProfits.length}`);
            if (tradingProfits.length > 0) {
                const total = tradingProfits.reduce((sum, tp) => sum + (Number(tp.income) || 0), 0);
                console.log(`      Total Amount: ₹${total.toFixed(2)}`);
                console.log(`      Latest Record: ₹${tradingProfits[0].income} on ${new Date(tradingProfits[0].createdAt).toLocaleDateString()}`);
            } else {
                console.log(`      ⚠️  No trading profit records found`);
            }
        }

        // Test the calculation logic
        console.log(`\n🧪 Testing Calculation Logic:`);
        const testUser = usersWith10[0];
        console.log(`   Test User: ${testUser.username || testUser.id}`);
        console.log(`   Investment: ₹${testUser.investment}`);
        
        // Check if user would be eligible
        const isEligible = testUser.investment >= 10 && 
                          testUser.active?.isActive && 
                          testUser.active?.isVerified && 
                          !testUser.active?.isBlocked;
        
        console.log(`   Eligible: ${isEligible ? '✅ YES' : '❌ NO'}`);
        
        if (isEligible) {
            const roiPercent = 1; // Fixed 1%
            const expectedROI = (testUser.investment * roiPercent) / 100;
            console.log(`   Expected Daily ROI: ₹${expectedROI.toFixed(2)} (${roiPercent}%)`);
            
            // Check 5x limit
            const maxOverallIncome = testUser.investment * 5;
            console.log(`   Max Overall Income (5X): ₹${maxOverallIncome.toFixed(2)}`);
        }

        await mongoose.disconnect();
        console.log('\n✅ Test Complete!');
    } catch (error) {
        console.error('❌ Error:', error.message);
        console.error(error.stack);
        await mongoose.disconnect();
    }
}

testTradingProfitFor10();



