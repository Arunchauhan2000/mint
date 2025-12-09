require('dotenv').config({ path: './.env' });
const mongoose = require('mongoose');
const { PackageModel } = require('../models/package.model');
const connectDB = require('./config.db');

async function listAllPackages() {
    try {
        // Connect to database
        await connectDB();
        console.log('\n📦 Fetching all packages from database...\n');

        // Fetch all packages
        const packages = await PackageModel.find().sort({ minAmount: 1 });

        if (packages.length === 0) {
            console.log('❌ No packages found in database.\n');
            process.exit(0);
        }

        console.log(`✅ Found ${packages.length} package(s):\n`);
        console.log('═'.repeat(100));
        console.log('PACKAGE DETAILS');
        console.log('═'.repeat(100));

        packages.forEach((pkg, index) => {
            console.log(`\n📦 Package #${index + 1}:`);
            console.log(`   ID: ${pkg._id}`);
            console.log(`   Custom ID: ${pkg.id || 'N/A'}`);
            console.log(`   Title: ${pkg.title || 'N/A'}`);
            console.log(`   Min Amount: ₹${pkg.minAmount || 0}`);
            console.log(`   Max Amount: ₹${pkg.maxAmount === Infinity ? 'Unlimited' : (pkg.maxAmount || 0)}`);
            console.log(`   Monthly Percentage: ${pkg.percentage || 0}%`);
            console.log(`   Per Day ROI: ${pkg.perDayRoi || 0}%`);
            console.log(`   Status: ${pkg.status ? '✅ Active' : '❌ Inactive'}`);
            console.log(`   Tags: ${pkg.tags && pkg.tags.length > 0 ? pkg.tags.join(', ') : 'No tags'}`);
            console.log(`   Total Users: ${pkg.users ? pkg.users.length : 0}`);
            console.log(`   Created At: ${pkg.createdAt ? new Date(pkg.createdAt).toLocaleString('en-IN') : 'N/A'}`);
            console.log(`   Updated At: ${pkg.updatedAt ? new Date(pkg.updatedAt).toLocaleString('en-IN') : 'N/A'}`);
            
            // Calculate daily trading profit (now fixed at 1%)
            const dailyTradingProfit = 1; // Fixed 1% as per recent changes
            console.log(`   📊 Daily Trading Profit: ${dailyTradingProfit}% (Fixed)`);
            
            if (pkg.minAmount) {
                const exampleDailyIncome = (pkg.minAmount * dailyTradingProfit) / 100;
                console.log(`   💰 Example Daily Income (Min): ₹${exampleDailyIncome.toFixed(2)}`);
            }
            if (pkg.maxAmount && pkg.maxAmount !== Infinity) {
                const exampleDailyIncomeMax = (pkg.maxAmount * dailyTradingProfit) / 100;
                console.log(`   💰 Example Daily Income (Max): ₹${exampleDailyIncomeMax.toFixed(2)}`);
            }
        });

        console.log('\n' + '═'.repeat(100));
        console.log('\n📊 SUMMARY:');
        console.log(`   Total Packages: ${packages.length}`);
        console.log(`   Active Packages: ${packages.filter(p => p.status).length}`);
        console.log(`   Inactive Packages: ${packages.filter(p => !p.status).length}`);
        console.log(`   Daily Trading Profit: 1% (Fixed for all packages)\n`);

        // Close database connection
        await mongoose.connection.close();
        console.log('✅ Database connection closed.\n');
        process.exit(0);

    } catch (error) {
        console.error('❌ Error listing packages:', error.message);
        process.exit(1);
    }
}

// Run the script
listAllPackages();




