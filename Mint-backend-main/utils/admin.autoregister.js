const { AdminModel: Admin } = require('../models/admin.model');
const bcrypt = require('bcryptjs');

exports.AdminRegisterAuto = async () => {
  try {
    const adminUsername = process.env.ADMIN_USERNAME || 'admin';

    // Check if an admin with this username already exists
    const existingAdmin = await Admin.findOne({ username: adminUsername });

    if (existingAdmin) {
      console.log('✅ Admin user already exists. Skipping auto-registration.');
      return;
    }

    // If admin does not exist, create a new one
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(process.env.ADMIN_PASSWORD || 'admin123', salt);

    const newAdmin = new Admin({
      username: adminUsername,
      email: process.env.ADMIN_EMAIL || 'admin@gmail.com',
      password: hashedPassword,
    });

    await newAdmin.save();
    console.log('✅ Admin user auto-registered successfully.');
  } catch (error) {
    console.error('❌ Error during admin auto-registration:', error.message);
  }
};