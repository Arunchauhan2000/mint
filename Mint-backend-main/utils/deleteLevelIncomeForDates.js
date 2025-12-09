const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const { CommissionIncome } = require('../models/commission.model');
const { UserModel } = require('../models/user.model');
const { IncomeModel } = require('../models/income.model');
const { NumberFixed } = require('./NumberFixed');

async function deleteLevelIncomeForDates() {
    try {
        const mongoUri = process.env.DATABASE_URL || process.env.MONGODB_URI || process.env.MONGO_URI;
        await mongoose.connect(mongoUri);
        console.log('✅ Connected to database\n');
        
        const targetDates = [
            new Date('2025-11-14T00:00:00'),
            new Date('2025-11-15T00:00:00'),
            new Date('2025-11-16T00:00:00')
        ];
        
        for (const targetDate of targetDates) {
            const targetDateObj = new Date(targetDate);
            const targetYear = targetDateObj.getFullYear();
            const targetMonth = String(targetDateObj.getMonth() + 1).padStart(2, '0');
            const targetDay = String(targetDateObj.getDate()).padStart(2, '0');
            const targetDateKey = `${targetYear}-${targetMonth}-${targetDay}`;
            
            console.log(`\n🗑️  Processing date: ${targetDateKey}`);
            
            // Get ALL level income records
            const allRecords = await CommissionIncome.find({
                type: "Level Income",
                status: "Completed"
            });
            
            // Filter by IST date
            const recordsToDelete = allRecords.filter(record => {
                const recordDate = new Date(record.createdAt);
                const istOffset = 5.5 * 60 * 60 * 1000;
                const recordISTDate = new Date(recordDate.getTime() + istOffset);
                const recordYear = recordISTDate.getUTCFullYear();
                const recordMonth = String(recordISTDate.getUTCMonth() + 1).padStart(2, '0');
                const recordDay = String(recordISTDate.getUTCDate()).padStart(2, '0');
                const recordDateKey = `${recordYear}-${recordMonth}-${recordDay}`;
                return recordDateKey === targetDateKey;
            });
            
            if (recordsToDelete.length > 0) {
                console.log(`   Found ${recordsToDelete.length} records to delete`);
                
                // Group by user
                const recordsByUser = new Map();
                recordsToDelete.forEach(record => {
                    const userId = record.user.toString();
                    if (!recordsByUser.has(userId)) {
                        recordsByUser.set(userId, []);
                    }
                    recordsByUser.get(userId).push(record);
                });
                
                // Update income details
                for (const [userId, userRecords] of recordsByUser.entries()) {
                    const totalIncome = userRecords.reduce((sum, r) => sum + (Number(r.income) || 0), 0);
                    
                    if (totalIncome > 0) {
                        const user = await UserModel.findById(userId);
                        if (user && user.incomeDetails) {
                            const incomeDetails = await IncomeModel.findById(user.incomeDetails);
                            if (incomeDetails) {
                                incomeDetails.income.currentIncome = NumberFixed(incomeDetails.income.currentIncome, -totalIncome);
                                incomeDetails.income.totalIncome = NumberFixed(incomeDetails.income.totalIncome, -totalIncome);
                                incomeDetails.levelIncome.income = NumberFixed(incomeDetails.levelIncome.income, -totalIncome);
                                
                                userRecords.forEach(record => {
                                    const index = incomeDetails.levelIncome.history.indexOf(record._id);
                                    if (index > -1) {
                                        incomeDetails.levelIncome.history.splice(index, 1);
                                    }
                                });
                                
                                await incomeDetails.save();
                            }
                        }
                    }
                }
                
                // Delete records
                const idsToDelete = recordsToDelete.map(r => r._id);
                await CommissionIncome.deleteMany({ _id: { $in: idsToDelete } });
                
                console.log(`   ✅ Deleted ${recordsToDelete.length} records`);
            } else {
                console.log(`   ℹ️  No records found`);
            }
        }
        
        console.log('\n✅ Deletion completed!');
        await mongoose.disconnect();
    } catch (error) {
        console.error('Error:', error);
        await mongoose.disconnect();
    }
}

deleteLevelIncomeForDates();



