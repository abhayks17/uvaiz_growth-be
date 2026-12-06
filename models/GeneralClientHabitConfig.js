import mongoose from 'mongoose';

export const DEFAULT_GENERAL_CATEGORIES = [
  {
    key: 'personal',
    name: 'PERSONAL',
    subtitle: 'Personal life',
    color: '#1B4332',
    isDefault: true,
    order: 0,
    archived: false,
  },
  {
    key: 'professional',
    name: 'PROFESSIONAL',
    subtitle: 'Professional life',
    color: '#A64424',
    isDefault: true,
    order: 1,
    archived: false,
  },
];

export const DEFAULT_GENERAL_TASKS = [
  // PERSONAL (hardcoded defaults: READ and HEALTH only)
  { key: 'read', categoryKey: 'personal', title: 'READ', isDefault: true, order: 0, archived: false },
  { key: 'health', categoryKey: 'personal', title: 'HEALTH', isDefault: true, order: 1, archived: false },
];

const CategorySchema = new mongoose.Schema(
  {
    key: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
    subtitle: { type: String, default: '', trim: true },
    color: { type: String, default: '#2B3A67', trim: true },
    isDefault: { type: Boolean, default: false },
    order: { type: Number, default: 0 },
    archived: { type: Boolean, default: false },
  },
  { _id: false }
);

const TaskItemSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, trim: true },
    categoryKey: { type: String, required: true, trim: true },
    title: { type: String, required: true, trim: true },
    isDefault: { type: Boolean, default: false },
    order: { type: Number, default: 0 },
    archived: { type: Boolean, default: false },
  },
  { _id: false }
);

const GeneralClientHabitConfigSchema = new mongoose.Schema(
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
      unique: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    startDate: {
      type: String, // YYYY-MM-DD (per-client journey start date)
      trim: true,
    },
    cycleStartDate: {
      type: String, // YYYY-MM-DD (kept for backwards compatibility)
      trim: true,
    },
    categories: {
      type: [CategorySchema],
      default: () => DEFAULT_GENERAL_CATEGORIES.map((c) => ({ ...c })),
    },
    tasks: {
      type: [TaskItemSchema],
      default: () => DEFAULT_GENERAL_TASKS.map((t) => ({ ...t })),
    },
  },
  { timestamps: true }
);

export default mongoose.model('GeneralClientHabitConfig', GeneralClientHabitConfigSchema);
