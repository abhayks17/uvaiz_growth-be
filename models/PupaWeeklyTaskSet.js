import mongoose from 'mongoose';

export const HARDCODED_TIERS = [
  'Senior managers',
  'Managers',
  'Team lead',
  'Team members',
];

const TaskItemSchema = new mongoose.Schema({
  taskIndex: {
    type: Number,
    required: true,
    min: 1,
    max: 4,
  },
  title: {
    type: String,
    required: true,
    trim: true,
  },
  description: {
    type: String,
    default: '',
    trim: true,
  },
  submissionType: {
    type: String,
    enum: ['link', 'image', 'text'],
    required: true,
    default: 'link',
  },
  placeholder: {
    type: String,
    default: '',
    trim: true,
  },
  required: {
    type: Boolean,
    default: true,
  },
}, { _id: false });

const PupaWeeklyTaskSetSchema = new mongoose.Schema({
  organizationId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'PupaOrganization',
    required: true,
  },
  tier: {
    type: String,
    required: true,
    trim: true,
  },
  weekNumber: {
    type: Number,
    default: 1,
  },
  title: {
    type: String,
    required: true,
    trim: true,
  },
  publishDate: {
    type: Date,
    default: Date.now,
  },
  expiresAt: {
    type: Date,
    required: true,
  },
  isActive: {
    type: Boolean,
    default: true,
  },
  tasks: {
    type: [TaskItemSchema],
    validate: [
      (val) => Array.isArray(val) && val.length === 4,
      'Exactly 4 weekly tasks must be provided',
    ],
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

PupaWeeklyTaskSetSchema.index({ organizationId: 1, tier: 1, isActive: 1 });
PupaWeeklyTaskSetSchema.index({ organizationId: 1, tier: 1, publishDate: -1 });

export default mongoose.model('PupaWeeklyTaskSet', PupaWeeklyTaskSetSchema);
