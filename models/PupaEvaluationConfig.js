import mongoose from 'mongoose';

const MonthlyEvaluationCycleSchema = new mongoose.Schema(
  {
    month: {
      type: String, // "YYYY-MM", e.g. "2026-12"
      required: true,
      trim: true,
    },
    prePublished: {
      type: Boolean,
      default: false,
    },
    postPublished: {
      type: Boolean,
      default: false,
    },
    preUnlockedEmployees: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'PupaEmployee',
      },
    ],
    postUnlockedEmployees: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'PupaEmployee',
      },
    ],
    updatedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const PupaEvaluationConfigSchema = new mongoose.Schema({
  organizationId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'PupaOrganization',
    required: true,
    unique: true,
  },
  prePublished: {
    type: Boolean,
    default: false,
  },
  preTargetRoles: {
    type: [String],
    default: ['All'], // 'All', 'Senior managers', 'Managers', 'Team lead', 'Team members'
  },
  midPublished: {
    type: Boolean,
    default: false,
  },
  midTargetRoles: {
    type: [String],
    default: ['All'],
  },
  postPublished: {
    type: Boolean,
    default: false,
  },
  postTargetRoles: {
    type: [String],
    default: ['All'],
  },
  // Legacy / fallback per-client manual unlock lists
  preUnlockedEmployees: [
    {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PupaEmployee',
    },
  ],
  midUnlockedEmployees: [
    {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PupaEmployee',
    },
  ],
  postUnlockedEmployees: [
    {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PupaEmployee',
    },
  ],
  // Monthly Pre & Post evaluation publishing cycles (used for General Clients)
  monthlyCycles: {
    type: [MonthlyEvaluationCycleSchema],
    default: [],
  },
  updatedAt: {
    type: Date,
    default: Date.now,
  },
});

export default mongoose.model('PupaEvaluationConfig', PupaEvaluationConfigSchema);
