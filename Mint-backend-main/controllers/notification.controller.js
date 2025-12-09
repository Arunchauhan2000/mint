const { NotificationModel } = require("../models/notification.model");
const { UserNotificationModel, UserNotificationReadModel } = require("../models/userNotification.model");
const { UserModel } = require("../models/user.model");
const { AdminModel } = require("../models/admin.model");

//------------------------- SURVEY QUESTIONS START -------------------------------
exports.createNotification = async (req, res) => {
    try {
        const { questions } = req.body;
        if (!questions) return res.status(400).json({ success: false, message: "Question is required." });
        questions.forEach(async (survey) => {
            const newNotification = new NotificationModel({ question: survey });
            await newNotification.save();
        })
        return res.status(201).json({
            success: true,
            message: "Notification created successfully.",
        });
    } catch (error) {
        console.log(error);
        return res.status(500).json({ success: false, message: error.message || 'Server error' });

    }
}

exports.updateNotification = async (req, res) => {
    try {
        const { id } = req.params;
        const { question, status } = req.body;
        const updatedNotification = await NotificationModel.findByIdAndUpdate(id, { question, status }, { new: true });
        if (!updatedNotification) return res.status(404).json({ success: false, message: 'Notification not found' });
        return res.status(200).json({ success: true, message: "Notification updated successfully.", data: updatedNotification });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message || 'Server error' });

    }
}

exports.deleteNotification = async (req, res) => {
    try {
        const { id } = req.params;
        const deletedNotification = await NotificationModel.findByIdAndDelete(id);
        if (!deletedNotification) return res.status(404).json({ success: false, message: 'Notification not found' });
        return res.status(200).json({ success: true, message: "Notification deleted successfully." });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message || 'Server error' });

    }
}

exports.toggleNotificationStatus = async (req, res) => {
    try {
        const { id } = req.params;
        const newCommitiontification = await NotificationModel.findById(id);
        if (!newCommitiontification) return res.status(404).json({ success: false, message: 'Notification not found' });
        newCommitiontification.status = !newCommitiontification.status; // Toggle status
        await newCommitiontification.save();
        return res.status(200).json({
            success: true,
            message: "Notification status updated successfully.",
            data: newCommitiontification,
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message || 'Server error' });

    }
}
exports.getNotificationAdminHistory = async (req, res) => {
    try {
        const notifications = await NotificationModel.find();
        return res.status(200).json({
            success: true,
            message: "Notifications history retrieved.",
            data: notifications,
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message || 'Server error' });

    }
}

exports.getNotificationQuestionsHistory = async (req, res) => {
    try {
        const notifications = await NotificationModel.find({ status: true });
        return res.status(200).json({
            success: true,
            message: "Survey questions retrieved successfully.",
            dataLength: notifications.length,
            data: notifications,
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message || 'Server error' });

    }
}

//------------------------- USER NOTIFICATIONS START -------------------------------
// Create user notification
exports.createUserNotification = async (req, res) => {
    try {
        const { title, message, type, recipients, specificUsers } = req.body;
        const adminId = req.admin?._id; // Admin ID from middleware

        if (!title || !message) {
            return res.status(400).json({ success: false, message: "Title and message are required." });
        }

        const newNotification = new UserNotificationModel({
            title,
            message,
            type: type || 'info',
            recipients: recipients || 'all',
            specificUsers: recipients === 'specific' && specificUsers ? specificUsers : [],
            createdBy: adminId,
            status: true
        });

        await newNotification.save();

        return res.status(201).json({
            success: true,
            message: "Notification created successfully.",
            data: newNotification
        });
    } catch (error) {
        console.error("❌ Create notification error:", error);
        return res.status(500).json({ success: false, message: error.message || 'Server error' });
    }
}

// Send notification to users
exports.sendUserNotification = async (req, res) => {
    try {
        const { id } = req.params;
        const notification = await UserNotificationModel.findById(id).populate('specificUsers', 'id username');

        if (!notification) {
            return res.status(404).json({ success: false, message: 'Notification not found' });
        }

        let usersToNotify = [];

        if (notification.recipients === 'all') {
            // Get all active users
            usersToNotify = await UserModel.find({ 'active.isActive': true }).select('_id');
        } else if (notification.recipients === 'specific' && notification.specificUsers.length > 0) {
            // Get specific users
            usersToNotify = notification.specificUsers.map(user => ({ _id: user._id }));
        }

        // Create read tracking records for all users
        const readRecords = usersToNotify.map(user => ({
            notification: notification._id,
            user: user._id,
            isRead: false
        }));

        if (readRecords.length > 0) {
            await UserNotificationReadModel.insertMany(readRecords, { ordered: false });
        }

        // Update notification sentAt
        notification.sentAt = new Date();
        await notification.save();

        return res.status(200).json({
            success: true,
            message: `Notification sent to ${usersToNotify.length} users successfully.`,
            data: {
                notification,
                sentTo: usersToNotify.length
            }
        });
    } catch (error) {
        console.error("❌ Send notification error:", error);
        return res.status(500).json({ success: false, message: error.message || 'Server error' });
    }
}

// Get all user notifications (admin)
exports.getAllUserNotifications = async (req, res) => {
    try {
        const notifications = await UserNotificationModel.find()
            .populate({ path: 'createdBy', model: AdminModel, select: 'username email', strictPopulate: false })
            .populate('specificUsers', 'id username')
            .sort({ createdAt: -1 });

        return res.status(200).json({
            success: true,
            message: "Notifications retrieved successfully.",
            data: notifications
        });
    } catch (error) {
        console.error("❌ Get notifications error:", error);
        return res.status(500).json({ success: false, message: error.message || 'Server error' });
    }
}

// Update user notification
exports.updateUserNotification = async (req, res) => {
    try {
        const { id } = req.params;
        const { title, message, type, recipients, specificUsers, status } = req.body;

        const updateData = {};
        if (title) updateData.title = title;
        if (message) updateData.message = message;
        if (type) updateData.type = type;
        if (recipients) updateData.recipients = recipients;
        if (specificUsers) updateData.specificUsers = specificUsers;
        if (status !== undefined) updateData.status = status;

        const updatedNotification = await UserNotificationModel.findByIdAndUpdate(
            id,
            updateData,
            { new: true }
        ).populate('specificUsers', 'id username');

        if (!updatedNotification) {
            return res.status(404).json({ success: false, message: 'Notification not found' });
        }

        return res.status(200).json({
            success: true,
            message: "Notification updated successfully.",
            data: updatedNotification
        });
    } catch (error) {
        console.error("❌ Update notification error:", error);
        return res.status(500).json({ success: false, message: error.message || 'Server error' });
    }
}

// Delete user notification
exports.deleteUserNotification = async (req, res) => {
    try {
        const { id } = req.params;

        // Delete notification and all read records
        await Promise.all([
            UserNotificationModel.findByIdAndDelete(id),
            UserNotificationReadModel.deleteMany({ notification: id })
        ]);

        return res.status(200).json({
            success: true,
            message: "Notification deleted successfully."
        });
    } catch (error) {
        console.error("❌ Delete notification error:", error);
        return res.status(500).json({ success: false, message: error.message || 'Server error' });
    }
}

// Get user's notifications
exports.getUserNotifications = async (req, res) => {
    try {
        const userId = req.user._id;

        // Get all notifications that were sent to this user
        const readRecords = await UserNotificationReadModel.find({ user: userId })
            .populate({
                path: 'notification',
                match: { status: true }, // Only active notifications
                populate: {
                    path: 'createdBy',
                    select: 'username'
                }
            })
            .sort({ createdAt: -1 });

        // Filter out null notifications (inactive ones)
        const validNotifications = readRecords
            .filter(record => record.notification !== null)
            .map(record => ({
                _id: record.notification._id,
                title: record.notification.title,
                message: record.notification.message,
                type: record.notification.type,
                isRead: record.isRead,
                readAt: record.readAt,
                createdAt: record.notification.createdAt,
                createdBy: record.notification.createdBy
            }));

        // Count unread notifications
        const unreadCount = validNotifications.filter(n => !n.isRead).length;

        return res.status(200).json({
            success: true,
            message: "User notifications retrieved successfully.",
            data: validNotifications,
            unreadCount
        });
    } catch (error) {
        console.error("❌ Get user notifications error:", error);
        return res.status(500).json({ success: false, message: error.message || 'Server error' });
    }
}

// Mark notification as read
exports.markNotificationAsRead = async (req, res) => {
    try {
        const { id } = req.params; // notification id
        const userId = req.user._id;

        const readRecord = await UserNotificationReadModel.findOne({
            notification: id,
            user: userId
        });

        if (!readRecord) {
            return res.status(404).json({ success: false, message: 'Notification not found for user' });
        }

        readRecord.isRead = true;
        readRecord.readAt = new Date();
        await readRecord.save();

        return res.status(200).json({
            success: true,
            message: "Notification marked as read.",
            data: readRecord
        });
    } catch (error) {
        console.error("❌ Mark as read error:", error);
        return res.status(500).json({ success: false, message: error.message || 'Server error' });
    }
}

// Get unread notification count
exports.getUnreadNotificationCount = async (req, res) => {
    try {
        const userId = req.user._id;

        // Get all unread notifications for user
        const unreadRecords = await UserNotificationReadModel.find({
            user: userId,
            isRead: false
        }).populate({
            path: 'notification',
            match: { status: true }, // Only active notifications
            select: '_id'
        });

        // Filter out null notifications (deleted or inactive)
        const validUnreadCount = unreadRecords.filter(record => record.notification !== null).length;

        return res.status(200).json({
            success: true,
            unreadCount: validUnreadCount
        });
    } catch (error) {
        console.error("❌ Get unread count error:", error);
        return res.status(500).json({ success: false, message: error.message || 'Server error' });
    }
}
//------------------------- USER NOTIFICATIONS END -------------------------------