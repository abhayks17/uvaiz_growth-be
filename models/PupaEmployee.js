import mongoose from 'mongoose';

export const HARDCODED_TIERS = [
  'Senior managers',
  'Managers',
  'Team lead',
  'Team members',
];

const PupaEmployeeSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true,
  },
  organizationId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'PupaOrganization',
    required: true,
  },
  firstName: {
    type: String,
    required: true,
    trim: true,
  },
  lastName: {
    type: String,
    required: true,
    trim: true,
  },
  email: {
    type: String,
    required: true,
    trim: true,
    lowercase: true,
  },
  phone: {
    type: String,
    required: false,
    trim: true,
  },
  position: {
    type: String,
    required: true,
    trim: true,
  },
  avatar: {
    type: String,
    default: null,
  },
  division: {
    type: String,
    required: true,
    trim: true,
  },
  subGroup: {
    type: String,
    trim: true,
    default: null,
  },
  streak: {
    current: {
      type: Number,
      default: 0,
    },
    longest: {
      type: Number,
      default: 0,
    },
    lastActiveDate: {
      type: String,
      default: null, // "YYYY-MM-DD"
    },
    lastActiveWeek: {
      type: String,
      default: null,
    },
    totalTasksDone: {
      type: Number,
      default: 0,
    },
    totalPoints: {
      type: Number,
      default: 0,
    },
    totalDaysSubmitted: {
      type: Number,
      default: 0,
    },
  },
  onboardingStatus: {
    preAssessmentCompleted: {
      type: Boolean,
      default: false,
    },
    firstLoginAt: {
      type: Date,
    },
  },
  active: {
    type: Boolean,
    default: true,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

PupaEmployeeSchema.index({ organizationId: 1, division: 1 });
PupaEmployeeSchema.index({ organizationId: 1, subGroup: 1 });
PupaEmployeeSchema.index({ email: 1 });

export default mongoose.model('PupaEmployee', PupaEmployeeSchema);
