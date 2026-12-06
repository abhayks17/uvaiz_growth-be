import mongoose from 'mongoose';

const PupaOrganizationSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true,
  },
  code: {
    type: String,
    required: true,
    unique: true,
    uppercase: true,
    trim: true,
  },
  industry: {
    type: String,

    default: 'Corporate',
  },
  organizationType: {
    type: String,
    enum: ['corporate', 'general_clients'],
    default: 'corporate',
  },
  contactPerson: {
    name: { type: String },
    email: { type: String },
    phone: { type: String },
  },
  logo: {
    type: String,
  },
  status: {
    type: String,
    enum: ['active', 'archived'],
    default: 'active',
  },
  programStartDate: {
    type: Date,
    default: Date.now,
  },
  tierStartDates: {
    seniorManagers: { type: Date, default: null },
    managers: { type: Date, default: null },
    teamLead: { type: Date, default: null },
    teamMembers: { type: Date, default: null },
  },
  dailyTaskProgram: {
    status: {
      type: String,
      enum: ['not_started', 'active', 'frozen'],
      default: 'active',
    },
    startedAt: {
      type: Date,
      default: Date.now,
    },
    frozenAt: {
      type: Date,
      default: null,
    },
    freezeHistory: [
      {
        frozenAt: { type: Date },
        resumedAt: { type: Date },
      },
    ],
    requireImageProof: {
      type: Boolean,
      default: true,
    },
    generalTaskLimits: {
      personal: {
        type: Number,
        default: 5,
        min: 2,
        max: 30,
      },
      professional: {
        type: Number,
        default: 5,
        min: 1,
        max: 30,
      },
    },
  },
  programCoordinators: [
    {
      name: { type: String, required: true, trim: true },
      title: { type: String, default: 'Program Coordinator', trim: true },
      avatar: { type: String, default: '', trim: true },
      addedAt: { type: Date, default: Date.now },
    },
  ],
  assignedFaculty: [
    {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
  ],
  spectatorAccess: {
    enabled: {
      type: Boolean,
      default: true,
    },
    code: {
      type: String,
      sparse: true,
      uppercase: true,
      trim: true,
    },
    generatedAt: {
      type: Date,
      default: Date.now,
    },
    generatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  environmentScope: {
    mode: {
      type: String,
      enum: ['within', 'across_all', 'selective'],
      default: 'within',
    },
    appliesTo: {
      type: String,
      enum: ['both', 'leaderboards_only', 'feed_only'],
      default: 'both',
    },
    selectiveClusters: [
      {
        clusterName: { type: String, default: 'Custom Group', trim: true },
        tiers: [{ type: String, trim: true }],
      },
    ],
  },
  leaderboardConfig: {
    timeframe: {
      type: String,
      enum: ['all_time', 'weekly', '21_days', '30_days', 'custom_date'],
      default: 'all_time',
    },
    customStartDate: {
      type: Date,
      default: null,
    },
    customEndDate: {
      type: Date,
      default: null,
    },
  },
  customTiers: [
    {
      type: String,
      trim: true,
    },
  ],
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

export default mongoose.model('PupaOrganization', PupaOrganizationSchema);
