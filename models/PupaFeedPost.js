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

const PupaFeedPostSchema = new mongoose.Schema({
  organizationId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'PupaOrganization',
    required: true,
  },
  employeeId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'PupaEmployee',
    required: false,
    default: null,
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  isCoordinatorPost: {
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
    default: 'Program Coordinator',
  },
  coordinatorAvatar: {
    type: String,
    trim: true,
    default: '',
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
  title: {
    type: String,
    trim: true,
    default: '',
  },
  content: {
    type: String,
    required: true,
    trim: true,
  },
  category: {
    type: String,
    enum: ['all', 'wins', 'accountability', 'announcements', 'general', 'questions'],
    default: 'general',
    lowercase: true,
    trim: true,
  },
  link: {
    type: String,
    trim: true,
    default: '',
  },
  imageUrl: {
    type: String,
    trim: true,
    default: '',
  },
  videoUrl: {
    type: String,
    trim: true,
    default: '',
  },
  videoType: {
    type: String,
    enum: ['upload', 'youtube', 'vimeo', 'external', 'none'],
    default: 'none',
  },
  attachedCompletedTasks: {
    attached: {
      type: Boolean,
      default: false,
    },
    scope: {
      type: String,
      enum: ['none', 'all', 'personal', 'professional', 'financial', 'habitTime'],
      default: 'none',
    },
    domainTitle: {
      type: String,
      default: '',
    },
    dateStr: {
      type: String,
      default: '',
    },
    totalPoints: {
      type: Number,
      default: 0,
    },
    tasks: [{
      domain: { type: String, required: true },
      title: { type: String, required: true },
      points: { type: Number, default: 1 },
      completed: { type: Boolean, default: true },
    }],
  },
  reactions: [ReactionSchema],
  comments: [CommentSchema],
}, { timestamps: true });

PupaFeedPostSchema.index({ organizationId: 1, tier: 1, createdAt: -1 });
PupaFeedPostSchema.index({ organizationId: 1, subGroup: 1, createdAt: -1 });
PupaFeedPostSchema.index({ organizationId: 1, category: 1, createdAt: -1 });
PupaFeedPostSchema.index({ employeeId: 1, createdAt: -1 });

export default mongoose.model('PupaFeedPost', PupaFeedPostSchema);
