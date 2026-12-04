import mongoose from 'mongoose';

const ClientSpaceCommentSchema = new mongoose.Schema(
  {
    authorUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    authorRole: {
      type: String,
      enum: ['admin', 'faculty', 'employee'],
      required: true,
    },
    authorName: {
      type: String,
      required: true,
      trim: true,
    },
    authorTitle: {
      type: String,
      default: '',
      trim: true,
    },
    authorAvatar: {
      type: String,
      default: '',
      trim: true,
    },
    text: {
      type: String,
      required: true,
      trim: true,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: true }
);

const GeneralClientSpacePostSchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PupaOrganization',
      required: true,
      index: true,
    },
    // Null only when isBroadcast === true (Admin notice sent to all clients in the org)
    employeeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PupaEmployee',
      default: null,
      index: true,
    },
    isBroadcast: {
      type: Boolean,
      default: false,
    },
    authorRole: {
      type: String,
      enum: ['admin', 'faculty', 'employee'],
      required: true,
    },
    authorUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    authorName: {
      type: String,
      required: true,
      trim: true,
    },
    authorTitle: {
      type: String,
      default: '',
      trim: true,
    },
    authorAvatar: {
      type: String,
      default: '',
      trim: true,
    },
    category: {
      type: String,
      enum: ['notice', 'update', 'resource', 'question', 'milestone'],
      default: 'update',
    },
    title: {
      type: String,
      default: '',
      trim: true,
    },
    content: {
      type: String,
      default: '',
      trim: true,
    },
    linkUrl: {
      type: String,
      default: '',
      trim: true,
    },
    imageUrl: {
      type: String,
      default: '',
      trim: true,
    },
    videoUrl: {
      type: String,
      default: '',
      trim: true,
    },
    videoType: {
      type: String,
      enum: ['none', 'upload', 'youtube', 'vimeo', 'external'],
      default: 'none',
    },
    pinned: {
      type: Boolean,
      default: false,
    },
    comments: [ClientSpaceCommentSchema],
  },
  { timestamps: true }
);

GeneralClientSpacePostSchema.index({ organizationId: 1, employeeId: 1, pinned: -1, createdAt: -1 });

export default mongoose.model('GeneralClientSpacePost', GeneralClientSpacePostSchema);
