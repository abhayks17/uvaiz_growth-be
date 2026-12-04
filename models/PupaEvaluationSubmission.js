import mongoose from 'mongoose';

export const HARDCODED_TIERS = [
  'Senior managers',
  'Managers',
  'Team lead',
  'Team members',
];

const PupaEvaluationSubmissionSchema = new mongoose.Schema({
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
  organizationId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'PupaOrganization',
    required: true,
  },
  division: {
    type: String,
    required: true,
    trim: true,
  },
  phase: {
    type: String,
    enum: ['pre', 'mid', 'post'],
    required: true,
  },
  month: {
    type: String, // "YYYY-MM" for General Clients monthly Wheel of Life; "" for Corporate orgs
    default: '',
    trim: true,
  },
  answers: {
    type: Map,
    of: Number,
    required: true,
  },
  dimensions: {
    careerGrowth: { type: Number, default: 0 },
    financialWellbeing: { type: Number, default: 0 },
    physicalHealth: { type: Number, default: 0 },
    emotionalWellbeing: { type: Number, default: 0 },
    relationshipsFamily: { type: Number, default: 0 },
    socialConnection: { type: Number, default: 0 },
    personalGrowth: { type: Number, default: 0 },
    workLifeHarmony: { type: Number, default: 0 },
  },
  totalAverage: {
    type: Number,
    default: 0,
  },
  submittedAt: {
    type: Date,
    default: Date.now,
  },
}, { timestamps: true });

PupaEvaluationSubmissionSchema.index({ employeeId: 1, phase: 1, month: 1 }, { unique: true });
PupaEvaluationSubmissionSchema.index({ organizationId: 1, phase: 1, division: 1 });
PupaEvaluationSubmissionSchema.index({ organizationId: 1, month: 1, phase: 1 });

export default mongoose.model('PupaEvaluationSubmission', PupaEvaluationSubmissionSchema);
