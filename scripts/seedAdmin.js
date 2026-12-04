import 'dotenv/config';
import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import { ensureDefaultAdmin } from '../controllers/authController.js';

const run = async () => {
  try {
    await connectDB();
    await ensureDefaultAdmin();
    await mongoose.disconnect();
    console.log('Admin seed complete.');
    process.exit(0);
  } catch (err) {
    console.error('Admin seed failed:', err);
    process.exit(1);
  }
};

run();
