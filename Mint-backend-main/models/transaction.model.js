const mongoose = require('mongoose');

const transactionSchema = new mongoose.Schema({
    id: {
        type: String,
        default: null
    },
    investment: {
        type: Number,
        default: 0
    },
    percentage: {
        type: Number,
        default: 0
    },
    clientAddress: {
        type: String,
        default: null
    },
    mainAddress: {
        type: String,
        default: null
    },
    hash: {
        type: String,
        default: null
    },
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        default: null
    },
    package: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Package",
        default: null
    },
    type: {
        type: String,
        enum: [
            'Deposit', 
            'Withdrawal', 
            'Transfer', 
            'Reward',
            'Trading Profit Income',  // ✅ Added for ROI
            'Level Income'           // ✅ Added for Level Income
        ],
        default: null
    },
    role: {
        type: String,
        default: "USER",
        enum: ['ADMIN', 'USER']
    },
    otp: { 
        type: String 
    },             
    otpExpires: { 
        type: Date 
    },
    otpAttempts: { 
        type: Number, 
        default: 0 
    },
    status: {
        type: String,
        enum: ['Pending', 'Processing', 'Completed', 'Cancelled', "PendingOTP", "ReadyForSigning"],
        default: 'Processing',
        required: true,
    }   
}, { timestamps: true, versionKey: false });

exports.TransactionModel = mongoose.model('Transaction', transactionSchema);
