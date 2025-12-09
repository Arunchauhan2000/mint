const mongoose = require('mongoose');

const userNotificationSchema = new mongoose.Schema({
    title: {
        type: String,
        required: true,
        trim: true
    },
    message: {
        type: String,
        required: true,
        trim: true
    },
    type: {
        type: String,
        enum: ['info', 'success', 'warning', 'error'],
        default: 'info'
    },
    recipients: {
        type: String,
        enum: ['all', 'specific'],
        default: 'all'
    },
    specificUsers: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
    }],
    createdBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Admin',
        required: true
    },
    status: {
        type: Boolean,
        default: true
    },
    sentAt: {
        type: Date,
        default: null
    }
}, { timestamps: true, versionKey: false });

// User notification read tracking
const userNotificationReadSchema = new mongoose.Schema({
    notification: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'UserNotification',
        required: true
    },
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    isRead: {
        type: Boolean,
        default: false
    },
    readAt: {
        type: Date,
        default: null
    }
}, { timestamps: true, versionKey: false });

// Compound index to ensure one read record per notification per user
userNotificationReadSchema.index({ notification: 1, user: 1 }, { unique: true });

exports.UserNotificationModel = mongoose.model('UserNotification', userNotificationSchema);
exports.UserNotificationReadModel = mongoose.model('UserNotificationRead', userNotificationReadSchema);


