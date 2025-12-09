const router = require("express").Router();
const NotificationController = require("../controllers/notification.controller");
const { isAdminLoggedIn, isLoggedIn } = require("../middleware/authenticate.middleware");

// ------------------------------ SURVEY ROUTE START ---------------------------------------
router.post('/create', isAdminLoggedIn, NotificationController.createNotification);
router.put('/update/:id', isAdminLoggedIn, NotificationController.updateNotification);
router.delete('/delete/:id', isAdminLoggedIn, NotificationController.deleteNotification);
router.patch('/status/:id', isAdminLoggedIn, NotificationController.toggleNotificationStatus);
router.get('/get-admin-history', isAdminLoggedIn, NotificationController.getNotificationAdminHistory);
router.get('/get-user-history', NotificationController.getNotificationQuestionsHistory);
// ------------------------------ SURVEY ROUTE END ---------------------------------------

// ------------------------------ USER NOTIFICATIONS ROUTE START ---------------------------------------
// Admin routes
router.post('/user-notification/create', isAdminLoggedIn, NotificationController.createUserNotification);
router.get('/user-notification/all', isAdminLoggedIn, NotificationController.getAllUserNotifications);
router.put('/user-notification/update/:id', isAdminLoggedIn, NotificationController.updateUserNotification);
router.delete('/user-notification/delete/:id', isAdminLoggedIn, NotificationController.deleteUserNotification);
router.post('/user-notification/send/:id', isAdminLoggedIn, NotificationController.sendUserNotification);

// User routes
router.get('/user-notification/my-notifications', isLoggedIn, NotificationController.getUserNotifications);
router.get('/user-notification/unread-count', isLoggedIn, NotificationController.getUnreadNotificationCount);
router.patch('/user-notification/mark-read/:id', isLoggedIn, NotificationController.markNotificationAsRead);
// ------------------------------ USER NOTIFICATIONS ROUTE END ---------------------------------------

module.exports = router