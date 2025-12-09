const mongoose = require('mongoose');
require('dotenv').config({ path: './.env' });
const { UserModel } = require('../models/user.model');
const { CommissionIncome } = require('../models/commission.model');

async function checkRamYadavRecords() {
    try {
        await mongoose.connect(process.env.DATABASE_URL);
        console.log('✅ Connected to database\n');

        // Find Biswajit Patra
        const biswajit = await UserModel.findOne({ id: '55835757' });
        if (!biswajit) {
            console.log(`❌ Biswajit Patra not found`);
            await mongoose.disconnect();
            return;
        }

        console.log(`👤 Biswajit Patra: ${biswajit._id}`);

        // Find all users with "Ram" in username
        const ramUsers = await UserModel.find({ 
            username: { $regex: /ram/i }
        });

        console.log(`\n📊 Found ${ramUsers.length} users with "Ram" in username:`);
        ramUsers.forEach(user => {
            console.log(`   - ${user.username} (ID: ${user.id}, _id: ${user._id})`);
        });

        // Get all level income records from Biswajit Patra
        const allLevelIncomes = await CommissionIncome.find({
            fromUser: biswajit._id,
            type: "Level Income",
            status: "Completed"
        }).populate('user', 'username id');

        console.log(`\n📊 All Level Income Records from Biswajit Patra (${allLevelIncomes.length} total):`);
        allLevelIncomes.forEach((li, index) => {
            const user = li.user;
            const dateStr = new Date(li.createdAt).toLocaleDateString();
            console.log(`   ${index + 1}. To: ${user?.username || 'Unknown'} (${user?.id || user?._id}) - Level ${li.level} - ₹${li.income} - Date: ${dateStr}`);
        });

        // Get level income records where user contains "Ram"
        const ramLevelIncomes = allLevelIncomes.filter(li => {
            const username = li.user?.username || '';
            return username.toLowerCase().includes('ram');
        });

        console.log(`\n📊 Level Income Records to Ram users (${ramLevelIncomes.length}):`);
        ramLevelIncomes.forEach((li, index) => {
            const user = li.user;
            const dateStr = new Date(li.createdAt).toLocaleDateString();
            const timeStr = new Date(li.createdAt).toLocaleTimeString();
            console.log(`   ${index + 1}. To: ${user?.username} - Level ${li.level} - ₹${li.income} - Date: ${dateStr} ${timeStr}`);
            console.log(`      Record ID: ${li.id}`);
            console.log(`      Created At: ${li.createdAt}`);
        });

        await mongoose.disconnect();
        console.log('\n✅ Done!');
    } catch (error) {
        console.error('❌ Error:', error.message);
        console.error(error.stack);
        await mongoose.disconnect();
    }
}

checkRamYadavRecords();



