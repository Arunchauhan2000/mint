const mongoose = require('mongoose');

const commissionSchema = new mongoose.Schema({
    id: {
        type: String,
        default: null
    },
    amount: {
        type: Number,
        default: 0
    },
    income: {
        type: Number,
        default: 0
    },
    reward: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Reward',
        default: null
    },
    package: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Package',
        default: null
    },
    tx: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Transaction',
        default: null
    },
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null
    },
    fromUser: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null
    },
    percentage: {
        type: Number,
        default: 0
    },
    leftBusiness: {
        type: Number,
        default: 0
    },
    rightBusiness: {
        type: Number,
        default: 0
    },
    level: {
        type: Number,
        default: 0
    },
    days:{
        type:Number,
        default:0
    },
    rewardPaid:{
        type:String,
        enum: ['Pending', 'Processing', 'Completed', 'Rejected','Not Applied'],
        default: 'Not Applied'
    },
    legBreakdown: {
        type: mongoose.Schema.Types.Mixed, // Allow flexible structure for both leg-based and team-based breakdown
        default: []
    },
    totalWeeks: {
        type: Number,
        default: 0
    },
    weeklyDistribution: [{
        week: { type: Number, required: true },
        paidDate: { type: Date, default: null },
        amount: { type: Number, default: 0 },
        status: { type: String, enum: ['Pending', 'Paid', 'Cancelled'], default: 'Pending' }
    }],
    currentWeek: {
        type: Number,
        default: 0
    },
    type: {
        type: String,
        enum: ['Referral Income', 'Level Income', 'Matching Income', 'Trading Profit Income','Live Trading Income', 'Global Archive Reward', 'Rank Reward'],
        default: 'Referral Income'
    },
    status:{
        type: String,
        enum: ['Pending', 'Processing', 'Completed', 'Cancelled'],
        default: 'Completed'
    }
}, { timestamps: true, versionKey: false })

exports.CommissionIncome = mongoose.model('Commission', commissionSchema);