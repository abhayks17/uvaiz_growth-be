import mongoose from 'mongoose';

export const HARDCODED_TIERS = [
  'Senior managers',
  'Managers',
  'Team lead',
  'Team members',
];

const ReactionSchema = new mongoose.Schema({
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
}, { _id: true });

const CommentSchema = new mongoose.Schema({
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
}, { _id: true });

const PupaTaskSubmissionSchema = new mongoose.Schema({
  taskSetId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'PupaWeeklyTaskSet',
    required: true,
  },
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
  isMilestone: {
    type: Boolean,
    default: false,
  },
  taskIndex: {
    type: Number,
    required: true,
    min: 0,
    max: 10,
    default: 1,
  },
  taskTitle: {
    type: String,
    default: '',
  },
  submissionType: {
    type: String,
    enum: ['link', 'image', 'text'],
    required: true,
  },
  submissionValue: {
    type: String,
    required: true,
  },
  submittedAt: {
    type: Date,
    default: Date.now,
  },
  reactions: [ReactionSchema],
  comments: [CommentSchema],
}, { timestamps: true });

PupaTaskSubmissionSchema.index(
  { taskSetId: 1, employeeId: 1, taskIndex: 1 },
  { unique: true, partialFilterExpression: { isMilestone: false, taskIndex: { $gt: 0 } } }
);
PupaTaskSubmissionSchema.index({ organizationId: 1, tier: 1, submittedAt: -1 });
PupaTaskSubmissionSchema.index({ organizationId: 1, subGroup: 1 });
PupaTaskSubmissionSchema.index({ employeeId: 1, submittedAt: -1 });

export default mongoose.model('PupaTaskSubmission', PupaTaskSubmissionSchema);
