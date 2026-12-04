import mongoose from 'mongoose';

export const HARDCODED_TIERS = [
  'Senior managers',
  'Managers',
  'Team lead',
  'Team members',
];

const PupaDailySubmissionSchema = new mongoose.Schema({
  organizationId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'PupaOrganization',
    required: true,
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
  tier: {
    type: String,
    required: true,
    trim: true,
  },
  subGroup: {
    type: String,
    default: null,
    trim: true,
  },
  dateStr: {
    type: String,
    required: true,
    trim: true, // format: "YYYY-MM-DD"
  },
  items: {
    personal: {
      healthGym: { type: Boolean, default: false },
      reading: { type: Boolean, default: false },
      journaling: { type: Boolean, default: false },
    },
    professional: {
      linkedin: { type: Boolean, default: false },
      professionalLearning: { type: Boolean, default: false },
    },
    financial: {
      financialTracking: { type: Boolean, default: false },
    },
    habitTime: {
      dailyScheduleHabitCalendar: { type: Boolean, default: false },
    },
  },
  totalPoints: {
    type: Number,
    required: true,
    min: 0,
    max: 7,
    default: 0,
  },
  notes: {
    type: String,
    default: '',
    trim: true,
  },
  proofUrl: {
    type: String,
    default: '',
    trim: true,
  },
  // Mandatory image proofs per domain (older submissions are legacy and have none)
  imageProofs: [{
    domain: {
      type: String,
      enum: ['personal', 'professional', 'financial', 'habitTime'],
      required: true,
    },
    url: { type: String, required: true },
    publicId: { type: String, default: '' },
  }],
  reactions: [{
    employeeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PupaEmployee',
      required: false,
      default: null,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    isCoordinator: {
      type: Boolean,
      default: false,
    },
    coordinatorName: {
      type: String,
      trim: true,
      default: '',
    },
    coordinatorRole: {
      type: String,
      trim: true,
      default: '',
    },
    coordinatorAvatar: {
      type: String,
      trim: true,
      default: '',
    },
    employeeName: {
      type: String,
      required: true,
    },
    reactionType: {
      type: String,
      enum: ['congrats', 'applause', 'fire', 'insightful'],
      required: true,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  }],
  comments: [{
    employeeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PupaEmployee',
      required: false,
      default: null,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    isCoordinator: {
      type: Boolean,
      default: false,
    },
    coordinatorName: {
      type: String,
      trim: true,
      default: '',
    },
    coordinatorRole: {
      type: String,
      trim: true,
      default: '',
    },
    coordinatorAvatar: {
      type: String,
      trim: true,
      default: '',
    },
    employeeName: {
      type: String,
      required: true,
    },
    commentText: {
      type: String,
      required: true,
      trim: true,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  }],
  submittedAt: {
    type: Date,
    default: Date.now,
  },
}, { timestamps: true });

// Prevent duplicate submissions on the same calendar day for the same employee
PupaDailySubmissionSchema.index({ employeeId: 1, dateStr: 1 }, { unique: true });
PupaDailySubmissionSchema.index({ organizationId: 1, dateStr: 1 });
PupaDailySubmissionSchema.index({ organizationId: 1, tier: 1, dateStr: 1 });
PupaDailySubmissionSchema.index({ organizationId: 1, subGroup: 1, dateStr: 1 });
PupaDailySubmissionSchema.index({ organizationId: 1, submittedAt: -1 });

export default mongoose.model('PupaDailySubmission', PupaDailySubmissionSchema);
