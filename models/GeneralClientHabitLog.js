import mongoose from 'mongoose';

const GeneralClientHabitLogSchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PupaOrganization',
      required: true,
      index: true,
    },
    employeeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PupaEmployee',
      required: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    dateStr: {
      type: String, // YYYY-MM-DD (primary continuous calendar date key)
      required: true,
      trim: true,
    },
    // Optional legacy metadata (no longer capped to 30 days)
    cycleStartDate: {
      type: String,
      default: '',
      trim: true,
    },
    dayNumber: {
      type: Number,
      default: null,
    },
    // Required 1..10 score for every active task on submission
    taskScores: {
      type: Map,
      of: Number,
      default: {},
    },
    // Auto-computed daily average (1..10) per category
    categoryAverages: {
      type: Map,
      of: Number,
      default: {},
    },
    overallScore: {
      type: Number,
      min: 1,
      max: 10,
      default: 0,
    },
    note: {
      type: String,
      default: '',
      trim: true,
    },
    submittedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);

// One continuous log per client per calendar day (no 30-day cap)
GeneralClientHabitLogSchema.index({ employeeId: 1, dateStr: 1 }, { unique: true });
GeneralClientHabitLogSchema.index({ organizationId: 1, employeeId: 1, dateStr: 1 });

export default mongoose.model('GeneralClientHabitLog', GeneralClientHabitLogSchema);
