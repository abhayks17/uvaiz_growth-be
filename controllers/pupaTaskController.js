import mongoose from 'mongoose';
import PupaWeeklyTaskSet from '../models/PupaWeeklyTaskSet.js';
import PupaTaskSubmission from '../models/PupaTaskSubmission.js';
import PupaEmployee from '../models/PupaEmployee.js';
import PupaSubGroup from '../models/PupaSubGroup.js';
import PupaOrganization from '../models/PupaOrganization.js';
import PupaDailySubmission from '../models/PupaDailySubmission.js';
import PupaFeedPost from '../models/PupaFeedPost.js';
import cloudinary, { optimizeCloudinaryVideoUrl, getCloudinaryVideoThumbnail } from '../config/cloudinary.js';
import streamifier from 'streamifier';
import { normalizeDivision } from './pupaAdminController.js';

// Helper to upload buffer to Cloudinary (compressed for low delivery bandwidth)
const uploadToCloudinary = (fileBuffer, folder = 'pupa_tasks', resourceType = 'image') => {
  return new Promise((resolve, reject) => {
    const uploadOptions =
      resourceType === 'video'
        ? {
            folder,
            resource_type: 'video',
            transformation: [
              {
                width: 720,
                crop: 'limit',
                quality: 'auto:eco',
                bit_rate: '800k',
                video_codec: 'auto',
                audio_codec: 'aac',
              },
            ],
          }
        : {
            folder,
            resource_type: 'image',
            transformation: [
              {
                width: 1280,
                height: 1280,
                crop: 'limit',
                quality: 'auto:eco',
                fetch_format: 'webp',
              },
            ],
          };

    const uploadStream = cloudinary.uploader.upload_stream(
      uploadOptions,
      (error, result) => {
        if (error) return reject(error);
        resolve(result);
      }
    );
    streamifier.createReadStream(fileBuffer).pipe(uploadStream);
  });
};

const detectVideoType = (url = '') => {
  if (!url) return 'none';
  if (/youtube\.com|youtu\.be/i.test(url)) return 'youtube';
  if (/vimeo\.com/i.test(url)) return 'vimeo';
  return 'external';
};

const getTodayDateStr = () => new Date().toISOString().split('T')[0];

const getYesterdayDateStr = () => {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return d.toISOString().split('T')[0];
};

const computeActiveStreak = (streakObj) => {
  if (!streakObj) return 0;
  return streakObj.current || 0;
};

// ==========================================
// ADMIN CONTROLLER METHODS
// ==========================================

export const getWeeklyTaskSets = async (req, res) => {
  try {
    const { orgId } = req.params;
    const { tier } = req.query;

    const query = { organizationId: orgId };
    if (tier) {
      query.tier = normalizeDivision(tier);
    }

    const taskSets = await PupaWeeklyTaskSet.find(query)
      .sort({ createdAt: -1 })
      .lean();

    // Attach participation metrics
    const setsWithStats = await Promise.all(
      taskSets.map(async (set) => {
        const totalEnrolled = await PupaEmployee.countDocuments({
          organizationId: orgId,
          division: set.tier,
          active: true,
        });

        const totalSubmissions = await PupaTaskSubmission.countDocuments({
          taskSetId: set._id,
        });

        // Unique employees who completed at least one task
        const uniqueParticipants = await PupaTaskSubmission.distinct('employeeId', {
          taskSetId: set._id,
        });

        return {
          ...set,
          stats: {
            totalEnrolled,
            totalSubmissions,
            participantsCount: uniqueParticipants.length,
            participationRate: totalEnrolled > 0
              ? Math.round((uniqueParticipants.length / totalEnrolled) * 100)
              : 0,
          },
        };
      })
    );

    res.json({ success: true, taskSets: setsWithStats });
  } catch (err) {
    console.error('Error fetching weekly task sets:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

export const createWeeklyTaskSet = async (req, res) => {
  try {
    const { organizationId, tier, weekNumber, title, tasks, durationDays } = req.body;

    if (!organizationId || !tier || !title || !tasks) {
      return res.status(400).json({
        success: false,
        message: 'Organization ID, tier, title, and 4 tasks are required.',
      });
    }

    if (!Array.isArray(tasks) || tasks.length !== 4) {
      return res.status(400).json({
        success: false,
        message: 'A weekly task set must consist of exactly 4 tasks.',
      });
    }

    const normalizedTier = normalizeDivision(tier);

    // Validate each task item
    const formattedTasks = tasks.map((t, idx) => {
      if (!t.title || !t.title.trim()) {
        throw new Error(`Task #${idx + 1} must have a title.`);
      }
      const type = (t.submissionType || 'link').toLowerCase();
      if (!['link', 'image', 'text'].includes(type)) {
        throw new Error(`Task #${idx + 1} submission type must be 'link', 'image', or 'text'.`);
      }
      return {
        taskIndex: idx + 1,
        title: t.title.trim(),
        description: t.description ? t.description.trim() : '',
        submissionType: type,
        placeholder: t.placeholder ? t.placeholder.trim() : '',
        required: t.required !== undefined ? Boolean(t.required) : true,
      };
    });

    // Auto-deactivate previous active sets for this org & tier
    await PupaWeeklyTaskSet.updateMany(
      { organizationId, tier: normalizedTier, isActive: true },
      { $set: { isActive: false } }
    );

    // Default expiry: 7 days from now (or specified)
    const days = Number(durationDays) || 7;
    const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);

    const taskSet = await PupaWeeklyTaskSet.create({
      organizationId,
      tier: normalizedTier,
      weekNumber: Number(weekNumber) || 1,
      title: title.trim(),
      publishDate: new Date(),
      expiresAt,
      isActive: true,
      tasks: formattedTasks,
    });

    res.status(201).json({
      success: true,
      message: `Weekly 4-task sprint published successfully for ${normalizedTier}!`,
      taskSet,
    });
  } catch (err) {
    console.error('Error creating weekly task set:', err);
    res.status(400).json({ success: false, message: err.message });
  }
};

export const updateWeeklyTaskSet = async (req, res) => {
  try {
    const { id } = req.params;
    const { title, tasks, expiresAt, isActive, weekNumber } = req.body;

    const taskSet = await PupaWeeklyTaskSet.findById(id);
    if (!taskSet) {
      return res.status(404).json({ success: false, message: 'Task set not found.' });
    }

    if (title) taskSet.title = title.trim();
    if (weekNumber !== undefined) taskSet.weekNumber = Number(weekNumber);
    if (expiresAt) taskSet.expiresAt = new Date(expiresAt);
    if (isActive !== undefined) taskSet.isActive = Boolean(isActive);

    if (tasks && Array.isArray(tasks) && tasks.length === 4) {
      taskSet.tasks = tasks.map((t, idx) => ({
        taskIndex: idx + 1,
        title: t.title.trim(),
        description: t.description ? t.description.trim() : '',
        submissionType: t.submissionType,
        placeholder: t.placeholder ? t.placeholder.trim() : '',
        required: t.required !== undefined ? Boolean(t.required) : true,
      }));
    }

    await taskSet.save();

    res.json({ success: true, message: 'Weekly task set updated successfully.', taskSet });
  } catch (err) {
    console.error('Error updating task set:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

export const deleteWeeklyTaskSet = async (req, res) => {
  try {
    const { id } = req.params;
    await PupaWeeklyTaskSet.findByIdAndDelete(id);
    await PupaTaskSubmission.deleteMany({ taskSetId: id });
    res.json({ success: true, message: 'Weekly task set deleted.' });
  } catch (err) {
    console.error('Error deleting task set:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// Historical Completion Record per weekly sprint task, paginated by date & member
export const getTaskSetCompletions = async (req, res) => {
  try {
    const { taskSetId } = req.params;
    const {
      page = 1,
      limit = 10,
      taskIndex,
      subGroup,
      search,
      dateFrom,
      dateTo,
    } = req.query;

    const taskSet = await PupaWeeklyTaskSet.findById(taskSetId).lean();
    if (!taskSet) {
      return res.status(404).json({ success: false, message: 'Weekly task set not found.' });
    }

    const filter = {
      taskSetId: taskSet._id,
      isMilestone: { $ne: true },
    };

    if (taskIndex !== undefined && taskIndex !== '' && taskIndex !== 'all') {
      filter.taskIndex = Number(taskIndex);
    }

    if (subGroup && subGroup !== 'all') {
      filter.subGroup = subGroup;
    }

    if (dateFrom || dateTo) {
      filter.submittedAt = {};
      if (dateFrom) {
        filter.submittedAt.$gte = new Date(dateFrom);
      }
      if (dateTo) {
        const toD = new Date(dateTo);
        toD.setHours(23, 59, 59, 999);
        filter.submittedAt.$lte = toD;
      }
    }

    if (search && search.trim()) {
      const s = search.trim();
      const matchingEmployees = await PupaEmployee.find({
        organizationId: taskSet.organizationId,
        $or: [
          { firstName: { $regex: s, $options: 'i' } },
          { lastName: { $regex: s, $options: 'i' } },
          { email: { $regex: s, $options: 'i' } },
        ],
      }).select('_id');

      filter.employeeId = { $in: matchingEmployees.map((e) => e._id) };
    }

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.max(1, parseInt(limit, 10) || 10);
    const skip = (pageNum - 1) * limitNum;

    const total = await PupaTaskSubmission.countDocuments(filter);

    const submissions = await PupaTaskSubmission.find(filter)
      .populate('employeeId', 'firstName lastName email position division subGroup avatar phone')
      .sort({ submittedAt: -1 })
      .skip(skip)
      .limit(limitNum)
      .lean();

    const formattedSubmissions = submissions.map((sub) => ({
      _id: sub._id,
      taskIndex: sub.taskIndex,
      taskTitle: sub.taskTitle,
      submissionType: sub.submissionType,
      submissionValue: sub.submissionValue,
      submittedAt: sub.submittedAt,
      reactionsCount: sub.reactions?.length || 0,
      commentsCount: sub.comments?.length || 0,
      member: sub.employeeId
        ? {
          id: sub.employeeId._id,
          name: `${sub.employeeId.firstName || ''} ${sub.employeeId.lastName || ''}`.trim(),
          email: sub.employeeId.email,
          position: sub.employeeId.position,
          division: sub.employeeId.division,
          subGroup: sub.employeeId.subGroup || 'General Cohort',
          avatar: sub.employeeId.avatar || null,
          phone: sub.employeeId.phone,
        }
        : {
          id: null,
          name: 'Deactivated Member',
          email: '-',
          position: '-',
          division: sub.tier,
          subGroup: sub.subGroup || 'General Cohort',
          avatar: null,
        },
    }));

    res.json({
      success: true,
      taskSet: {
        _id: taskSet._id,
        title: taskSet.title,
        weekNumber: taskSet.weekNumber,
        tier: taskSet.tier,
        tasks: taskSet.tasks,
        publishDate: taskSet.publishDate,
        expiresAt: taskSet.expiresAt,
      },
      submissions: formattedSubmissions,
      pagination: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum) || 1,
      },
    });
  } catch (err) {
    console.error('Error fetching weekly task historical completions:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// Sub-group Management
export const getSubGroups = async (req, res) => {
  try {
    const { orgId } = req.params;
    const { tier } = req.query;

    const normalizedTier = tier ? normalizeDivision(tier) : null;

    // Self-healing: auto-sync any employee subGroup strings into PupaSubGroup if missing
    try {
      const empQuery = {
        organizationId: orgId,
        subGroup: { $ne: null, $nin: ['', null] },
        active: true,
      };
      if (normalizedTier) empQuery.division = normalizedTier;

      const distinctEmpSubGroups = await PupaEmployee.find(empQuery)
        .select('division subGroup')
        .lean();

      for (const emp of distinctEmpSubGroups) {
        const sgName = emp.subGroup ? emp.subGroup.trim() : '';
        const sgTier = emp.division || 'Team members';
        if (sgName) {
          await PupaSubGroup.findOneAndUpdate(
            { organizationId: orgId, tier: sgTier, name: sgName },
            { $setOnInsert: { organizationId: orgId, tier: sgTier, name: sgName, description: '' } },
            { upsert: true }
          ).catch(() => { });
        }
      }
    } catch (syncErr) {
      console.warn('Auto-sync warning in getSubGroups:', syncErr.message);
    }

    const query = { organizationId: orgId };
    if (normalizedTier) query.tier = normalizedTier;

    const subGroups = await PupaSubGroup.find(query).sort({ name: 1 }).lean();

    // Attach member counts
    const withCounts = await Promise.all(
      subGroups.map(async (sg) => {
        const memberCount = await PupaEmployee.countDocuments({
          organizationId: orgId,
          subGroup: sg.name,
          active: true,
        });
        return { ...sg, memberCount };
      })
    );

    res.json({ success: true, subGroups: withCounts });
  } catch (err) {
    console.error('Error fetching sub-groups:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

export const createSubGroup = async (req, res) => {
  try {
    const { organizationId, tier, name, description } = req.body;

    if (!organizationId || !tier || !name) {
      return res.status(400).json({
        success: false,
        message: 'Organization ID, tier, and sub-group name are required.',
      });
    }

    const normalizedTier = normalizeDivision(tier);
    const cleanName = name.trim();

    const existing = await PupaSubGroup.findOne({
      organizationId,
      tier: normalizedTier,
      name: cleanName,
    });
    if (existing) {
      return res.status(400).json({
        success: false,
        message: `Sub-group "${cleanName}" already exists for ${normalizedTier}.`,
      });
    }

    const subGroup = await PupaSubGroup.create({
      organizationId,
      tier: normalizedTier,
      name: cleanName,
      description: description ? description.trim() : '',
    });

    res.status(201).json({ success: true, subGroup });
  } catch (err) {
    console.error('Error creating sub-group:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

export const deleteSubGroup = async (req, res) => {
  try {
    const { id } = req.params;
    const sg = await PupaSubGroup.findById(id);
    if (!sg) return res.status(404).json({ success: false, message: 'Sub-group not found.' });

    // Unassign employees
    await PupaEmployee.updateMany(
      { organizationId: sg.organizationId, subGroup: sg.name },
      { $set: { subGroup: null } }
    );

    await PupaSubGroup.findByIdAndDelete(id);
    res.json({ success: true, message: 'Sub-group deleted and members unassigned.' });
  } catch (err) {
    console.error('Error deleting sub-group:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

export const assignEmployeeSubGroup = async (req, res) => {
  try {
    const { employeeId } = req.params;
    const { subGroup } = req.body;

    const emp = await PupaEmployee.findById(employeeId);
    if (!emp) return res.status(404).json({ success: false, message: 'Employee not found.' });

    const cleanSubGroup = subGroup ? subGroup.trim() : null;
    emp.subGroup = cleanSubGroup;
    await emp.save();

    if (cleanSubGroup) {
      await PupaSubGroup.findOneAndUpdate(
        { organizationId: emp.organizationId, tier: emp.division, name: cleanSubGroup },
        { $setOnInsert: { organizationId: emp.organizationId, tier: emp.division, name: cleanSubGroup, description: '' } },
        { upsert: true }
      ).catch((e) => console.error('Error auto-registering subGroup in assignEmployeeSubGroup:', e));
    }

    res.json({ success: true, message: 'Sub-group updated successfully.', employee: emp });
  } catch (err) {
    console.error('Error assigning sub-group:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// ==========================================
// EMPLOYEE CONTROLLER METHODS
// ==========================================

export const getCurrentSprint = async (req, res) => {
  try {
    const employee = await PupaEmployee.findOne({ userId: req.user._id })
      .populate('organizationId', 'name code logo')
      .lean();

    if (!employee) {
      return res.status(404).json({ success: false, message: 'Employee profile not found.' });
    }

    const tier = employee.division;

    const orgId = employee.organizationId?._id || employee.organizationId;

    // Find latest active weekly task set for this tier (active first, fallback to latest)
    const activeSprint = (await PupaWeeklyTaskSet.findOne({
      organizationId: orgId,
      tier,
      isActive: true,
    }).lean()) || (await PupaWeeklyTaskSet.findOne({
      organizationId: orgId,
      tier,
    }).sort({ createdAt: -1 }).lean());

    let mySubmissions = [];
    if (activeSprint) {
      mySubmissions = await PupaTaskSubmission.find({
        taskSetId: activeSprint._id,
        employeeId: employee._id,
        isMilestone: { $ne: true },
      }).lean();
    }

    const now = new Date();
    const isExpired = activeSprint ? now > new Date(activeSprint.expiresAt) : false;

    // Calculate time left in milliseconds
    const msLeft = activeSprint ? Math.max(0, new Date(activeSprint.expiresAt).getTime() - now.getTime()) : 0;
    const hoursLeft = Math.floor(msLeft / (1000 * 60 * 60));
    const daysLeft = Math.floor(hoursLeft / 24);

    res.json({
      success: true,
      employee: {
        id: employee._id,
        name: `${employee.firstName} ${employee.lastName}`,
        tier: employee.division,
        position: employee.position,
        subGroup: employee.subGroup || null,
        streak: employee.streak || { current: 0, longest: 0, totalTasksDone: 0 },
      },
      organization: employee.organizationId,
      activeSprint: activeSprint
        ? {
          ...activeSprint,
          isExpired,
          timeLeft: {
            days: daysLeft,
            hours: hoursLeft % 24,
            totalHours: hoursLeft,
          },
        }
        : null,
      submissions: mySubmissions,
      mySubmissions,
      completedTaskIndices: mySubmissions.map((s) => s.taskIndex),
      isCompletedAll: mySubmissions.length === 4,
    });
  } catch (err) {
    console.error('Error fetching current sprint:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

export const submitTask = async (req, res) => {
  try {
    const { taskSetId, taskIndex, submissionType, linkUrl, textValue } = req.body;

    if (!taskSetId || !taskIndex || !submissionType) {
      return res.status(400).json({
        success: false,
        message: 'Task set ID, task index (1-4), and submission type are required.',
      });
    }

    const employee = await PupaEmployee.findOne({ userId: req.user._id });
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Employee profile not found.' });
    }

    const taskSet = await PupaWeeklyTaskSet.findById(taskSetId);
    if (!taskSet) {
      return res.status(404).json({ success: false, message: 'Weekly task set not found.' });
    }

    // Verify task index belongs to task set
    const taskDef = taskSet.tasks.find((t) => t.taskIndex === Number(taskIndex));
    if (!taskDef) {
      return res.status(400).json({ success: false, message: `Task #${taskIndex} does not exist in this sprint.` });
    }

    // Prevent duplicate submission
    const existing = await PupaTaskSubmission.findOne({
      taskSetId,
      employeeId: employee._id,
      taskIndex: Number(taskIndex),
    });
    if (existing) {
      return res.status(400).json({
        success: false,
        message: `Task #${taskIndex} has already been submitted for this sprint.`,
      });
    }

    let finalSubmissionValue = '';

    // Handle Image upload
    if (submissionType === 'image') {
      if (!req.file) {
        return res.status(400).json({
          success: false,
          message: 'An image file (photo/selfie) is required for this task.',
        });
      }
      const uploadResult = await uploadToCloudinary(req.file.buffer, 'pupa_transform_tasks');
      finalSubmissionValue = uploadResult.secure_url;
    } else if (submissionType === 'link') {
      const url = (linkUrl || req.body.submissionValue || '').trim();
      if (!url || !url.startsWith('http')) {
        return res.status(400).json({
          success: false,
          message: 'Please provide a valid URL starting with http:// or https://',
        });
      }
      finalSubmissionValue = url;
    } else {
      const text = (textValue || req.body.submissionValue || '').trim();
      if (!text) {
        return res.status(400).json({
          success: false,
          message: 'Please provide your reflection / written response for this task.',
        });
      }
      finalSubmissionValue = text;
    }

    // Create submission record
    const submission = await PupaTaskSubmission.create({
      taskSetId,
      organizationId: employee.organizationId,
      employeeId: employee._id,
      userId: req.user._id,
      tier: employee.division,
      subGroup: employee.subGroup || null,
      taskIndex: Number(taskIndex),
      taskTitle: taskDef.title,
      submissionType,
      submissionValue: finalSubmissionValue,
      submittedAt: new Date(),
    });

    // Check total tasks submitted for this sprint
    const totalDoneInSprint = await PupaTaskSubmission.countDocuments({
      taskSetId,
      employeeId: employee._id,
    });

    // Update streak statistics
    if (!employee.streak) {
      employee.streak = { current: 0, longest: 0, lastActiveWeek: null, totalTasksDone: 0 };
    }
    employee.streak.totalTasksDone = (employee.streak.totalTasksDone || 0) + 1;

    // If all 4 tasks for this sprint are completed and this sprint hasn't been credited yet
    if (totalDoneInSprint === 4 && employee.streak.lastActiveWeek !== taskSetId.toString()) {
      employee.streak.current = (employee.streak.current || 0) + 1;
      employee.streak.longest = Math.max(employee.streak.longest || 0, employee.streak.current);
      employee.streak.lastActiveWeek = taskSetId.toString();
    }
    await employee.save();

    res.status(201).json({
      success: true,
      message: `Task #${taskIndex} completed! Great job!`,
      submission,
      streak: employee.streak,
      totalCompletedInSprint: totalDoneInSprint,
    });
  } catch (err) {
    console.error('Error submitting task:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * Post a custom milestone or shoutout to the social feed
 */
export const postMilestoneShoutout = async (req, res) => {
  try {
    const { title, text, linkUrl, tag } = req.body;
    const employee = await PupaEmployee.findOne({ userId: req.user._id });
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Employee profile not found.' });
    }

    let finalSubmissionValue = (text || '').trim();
    let submissionType = 'text';

    if (req.file) {
      const uploadResult = await uploadToCloudinary(req.file.buffer, 'pupa_milestones');
      finalSubmissionValue = uploadResult.secure_url;
      submissionType = 'image';
    } else if (linkUrl && linkUrl.startsWith('http')) {
      finalSubmissionValue = linkUrl.trim();
      submissionType = 'link';
    }

    if (!finalSubmissionValue && !title) {
      return res.status(400).json({ success: false, message: 'Please provide milestone text, image or link.' });
    }

    // Get current active sprint or fallback
    const currentSprint = await PupaWeeklyTaskSet.findOne({
      organizationId: employee.organizationId,
      tier: employee.division,
    }).sort({ createdAt: -1 });

    const submission = await PupaTaskSubmission.create({
      taskSetId: currentSprint ? currentSprint._id : employee._id,
      organizationId: employee.organizationId,
      employeeId: employee._id,
      userId: req.user._id,
      tier: employee.division,
      subGroup: employee.subGroup || null,
      taskIndex: 0,
      taskTitle: title || (tag ? `Milestone: ${tag}` : 'Celebration Shoutout 🎉'),
      submissionType,
      submissionValue: finalSubmissionValue,
      isMilestone: true,
      submittedAt: new Date(),
    });

    res.status(201).json({
      success: true,
      message: 'Milestone shared with your cohort!',
      submission,
    });
  } catch (err) {
    console.error('Error posting milestone shoutout:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * Resolve dynamic environment scope based on organisation settings
 */
export const resolveTierScope = (organization, employeeDivision, targetFeature = 'both') => {
  const mode = organization?.environmentScope?.mode || 'within';
  const appliesTo = organization?.environmentScope?.appliesTo || 'both'; // 'both' | 'leaderboards_only' | 'feed_only'
  const clusters = organization?.environmentScope?.selectiveClusters || [];
  const normalizedTier = normalizeDivision(employeeDivision);

  // If targetFeature is excluded from scope merging, fall back to within-tier
  if (targetFeature === 'leaderboard' && appliesTo === 'feed_only') {
    return {
      mode: 'within',
      isAll: false,
      tiers: [normalizedTier],
      label: normalizedTier,
    };
  }
  if (targetFeature === 'feed' && appliesTo === 'leaderboards_only') {
    return {
      mode: 'within',
      isAll: false,
      tiers: [normalizedTier],
      label: normalizedTier,
    };
  }

  if (mode === 'across_all') {
    const allOrgTiers = ['Senior managers', 'Managers', 'Team lead', 'Team members', ...(organization?.customTiers || [])];
    return {
      mode: 'across_all',
      isAll: true,
      tiers: allOrgTiers,
      label: 'All Divisions (Organisation-Wide)',
    };
  }

  if (mode === 'selective' && Array.isArray(clusters) && clusters.length > 0) {
    const matchedCluster = clusters.find((c) =>
      c.tiers?.some((t) => normalizeDivision(t).toLowerCase() === normalizedTier.toLowerCase())
    );
    if (matchedCluster && matchedCluster.tiers?.length > 0) {
      return {
        mode: 'selective',
        isAll: false,
        clusterName: matchedCluster.clusterName || 'Selective Group',
        tiers: matchedCluster.tiers.map(normalizeDivision),
        label: matchedCluster.clusterName || matchedCluster.tiers.join(' & '),
      };
    }
  }

  return {
    mode: 'within',
    isAll: false,
    tiers: [normalizedTier],
    label: normalizedTier,
  };
};

// Helper to format a PupaFeedPost document for API response
const formatFeedPostItem = (post, currentEmployeeId) => {
  const authorEmployee = post.employeeId || {};
  const isReactedByMe = post.reactions?.some(
    (r) => r.employeeId?.toString() === currentEmployeeId?.toString()
  );
  const myReaction = post.reactions?.find(
    (r) => r.employeeId?.toString() === currentEmployeeId?.toString()
  );

  const isCoordinator = Boolean(post.isCoordinatorPost);
  const authorName = isCoordinator
    ? (post.coordinatorName || 'Program Coordinator')
    : `${authorEmployee.firstName || 'Colleague'} ${authorEmployee.lastName || ''}`.trim();
  const authorPosition = isCoordinator
    ? (post.coordinatorRole || 'Program Coordinator')
    : (authorEmployee.position || 'Team Member');
  const authorDivision = post.tier || authorEmployee.division || 'Team members';

  const rawVideoUrl = post.videoUrl || '';
  const optimizedVideoUrl = post.videoType === 'upload' || (rawVideoUrl.includes('cloudinary.com') && rawVideoUrl.includes('/video/'))
    ? optimizeCloudinaryVideoUrl(rawVideoUrl)
    : rawVideoUrl;

  const videoThumbnailUrl = post.videoType === 'upload' || (rawVideoUrl.includes('cloudinary.com') && rawVideoUrl.includes('/video/'))
    ? getCloudinaryVideoThumbnail(rawVideoUrl)
    : '';

  return {
    _id: post._id,
    title: post.title || '',
    content: post.content || '',
    category: post.category || 'general',
    link: post.link || '',
    imageUrl: post.imageUrl || '',
    videoUrl: optimizedVideoUrl,
    videoThumbnailUrl,
    videoType: post.videoType || 'none',
    tier: post.tier,
    subGroup: post.subGroup || null,
    isCoordinatorPost: isCoordinator,
    coordinatorName: post.coordinatorName || '',
    coordinatorRole: post.coordinatorRole || 'Program Coordinator',
    coordinatorAvatar: post.coordinatorAvatar || '',
    attachedCompletedTasks: post.attachedCompletedTasks?.attached ? post.attachedCompletedTasks : null,
    author: {
      id: isCoordinator ? (post.userId || post._id) : (authorEmployee._id || post.employeeId),
      name: authorName,
      position: authorPosition,
      division: authorDivision,
      tier: authorDivision,
      isCoordinator,
      coordinatorTag: isCoordinator ? (post.coordinatorRole || 'Program Coordinator') : null,
      subGroup: post.subGroup || authorEmployee.subGroup || null,
      avatar: isCoordinator ? (post.coordinatorAvatar || null) : (authorEmployee.avatar || null),
      streak: isCoordinator ? 0 : (authorEmployee.streak?.current ?? computeActiveStreak(authorEmployee.streak) ?? 0),
    },
    isMyPost: isCoordinator ? false : (authorEmployee._id?.toString() === currentEmployeeId?.toString()),
    reactions: post.reactions || [],
    reactionsCount: post.reactions?.length || 0,
    reactionCounts: {
      applause: (post.reactions || []).filter((r) => r.reactionType === 'applause').length,
      congrats: (post.reactions || []).filter((r) => r.reactionType === 'congrats').length,
      fire: (post.reactions || []).filter((r) => r.reactionType === 'fire').length,
      insightful: (post.reactions || []).filter((r) => r.reactionType === 'insightful').length,
    },
    isReactedByMe: Boolean(isReactedByMe),
    myReactionType: myReaction ? myReaction.reactionType : null,
    comments: post.comments || [],
    commentsCount: post.comments?.length || 0,
    createdAt: post.createdAt,
    submittedAt: post.createdAt, // backwards-compatible field for feeds
  };
};

/**
 * Employee manual feed post creation
 * Optional: image file, link, category, and today's completed task attachment (all or specific domain)
 */
export const createFeedPost = async (req, res) => {
  try {
    const employee = await PupaEmployee.findOne({ userId: req.user._id });
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Employee profile not found.' });
    }

    const {
      title,
      content,
      category = 'general',
      linkUrl,
      videoUrl: inputVideoUrl,
      taskAttachmentScope = 'none', // 'none' | 'all' | 'personal' | 'professional' | 'financial' | 'habitTime'
    } = req.body;

    if (!content || !content.trim()) {
      return res.status(400).json({ success: false, message: 'Post content cannot be empty.' });
    }

    let imageUrl = '';
    const imgFile = req.files?.imageFile?.[0] || (req.file && req.file.fieldname === 'imageFile' ? req.file : null);
    if (imgFile) {
      const uploadResult = await uploadToCloudinary(imgFile.buffer, 'pupa_feed', 'image');
      imageUrl = uploadResult.secure_url;
    }

    let videoUrl = '';
    let videoType = 'none';
    const vidFile = req.files?.videoFile?.[0] || (req.file && req.file.fieldname === 'videoFile' ? req.file : null);
    if (vidFile) {
      const uploadResult = await uploadToCloudinary(vidFile.buffer, 'pupa_feed_videos', 'video');
      videoUrl = uploadResult.secure_url;
      videoType = 'upload';
    } else if (inputVideoUrl && inputVideoUrl.trim()) {
      videoUrl = inputVideoUrl.trim();
      videoType = detectVideoType(videoUrl);
    }

    // Process attached completed tasks for today if selected
    let attachedCompletedTasks = {
      attached: false,
      scope: 'none',
      domainTitle: '',
      dateStr: '',
      totalPoints: 0,
      tasks: [],
    };

    if (taskAttachmentScope && taskAttachmentScope !== 'none') {
      const todayDateStr = getTodayDateStr();
      const todaySub = await PupaDailySubmission.findOne({
        employeeId: employee._id,
        dateStr: todayDateStr,
      }).lean();

      if (todaySub) {
        const domainItems = {
          personal: [
            { key: 'healthGym', label: 'Health / Gym / Physical Exercise', domain: 'Personal' },
            { key: 'reading', label: 'Reading', domain: 'Personal' },
            { key: 'journaling', label: 'Journaling', domain: 'Personal' },
          ],
          professional: [
            { key: 'linkedin', label: 'LinkedIn', domain: 'Professional' },
            { key: 'professionalLearning', label: 'Professional Learning', domain: 'Professional' },
          ],
          financial: [
            { key: 'financialTracking', label: 'Financial Tracking', domain: 'Financial' },
          ],
          habitTime: [
            { key: 'dailyScheduleHabitCalendar', label: 'Daily Schedule / Habit Calendar', domain: 'Habit / Time' },
          ],
        };

        const titleMap = {
          all: "Today's Completed Checklist (All Domains)",
          personal: "Today's Personal Transformation",
          professional: "Today's Professional Milestones",
          financial: "Today's Financial Tracking",
          habitTime: "Today's Daily Schedule & Habits",
        };

        const attachedTasksList = [];

        const collectDomainTasks = (domKey) => {
          const items = domainItems[domKey] || [];
          for (const item of items) {
            if (todaySub.items?.[domKey]?.[item.key]) {
              attachedTasksList.push({
                domain: item.domain,
                title: item.label,
                points: 1,
                completed: true,
              });
            }
          }
        };

        if (taskAttachmentScope === 'all') {
          ['personal', 'professional', 'financial', 'habitTime'].forEach(collectDomainTasks);
        } else if (domainItems[taskAttachmentScope]) {
          collectDomainTasks(taskAttachmentScope);
        }

        if (attachedTasksList.length > 0) {
          attachedCompletedTasks = {
            attached: true,
            scope: taskAttachmentScope,
            domainTitle: titleMap[taskAttachmentScope] || "Today's Completed Tasks",
            dateStr: todayDateStr,
            totalPoints: attachedTasksList.length,
            tasks: attachedTasksList,
          };
        }
      }
    }

    const newPost = await PupaFeedPost.create({
      organizationId: employee.organizationId,
      employeeId: employee._id,
      userId: req.user._id,
      tier: employee.division,
      subGroup: employee.subGroup || null,
      title: title ? title.trim() : '',
      content: content.trim(),
      category: category ? category.toLowerCase().trim() : 'general',
      link: linkUrl ? linkUrl.trim() : '',
      imageUrl,
      videoUrl,
      videoType,
      attachedCompletedTasks,
      reactions: [],
      comments: [],
    });

    const populatedPost = await PupaFeedPost.findById(newPost._id)
      .populate('employeeId', 'firstName lastName position subGroup avatar streak')
      .lean();

    const formattedPost = formatFeedPostItem(populatedPost, employee._id);

    res.status(201).json({
      success: true,
      message: 'Feed post published!',
      post: formattedPost,
    });
  } catch (err) {
    console.error('Error creating feed post:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * Delete feed post by author or admin
 */
export const deleteFeedPost = async (req, res) => {
  try {
    const { postId } = req.params;
    const post = await PupaFeedPost.findById(postId);
    if (!post) {
      return res.status(404).json({ success: false, message: 'Post not found.' });
    }

    const employee = await PupaEmployee.findOne({ userId: req.user._id });
    const isAuthor = employee && post.employeeId?.toString() === employee._id?.toString();
    const isAdmin = req.user.role === 'admin';

    if (!isAuthor && !isAdmin) {
      return res.status(403).json({ success: false, message: 'Not authorized to delete this post.' });
    }

    await PupaFeedPost.findByIdAndDelete(postId);
    res.json({ success: true, message: 'Post deleted successfully.' });
  } catch (err) {
    console.error('Error deleting feed post:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * Get manual community feed posts (no automatic dumps)
 */
export const getSocialFeed = async (req, res) => {
  try {
    const employee = await PupaEmployee.findOne({ userId: req.user._id });
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Employee profile not found.' });
    }

    const { subGroupOnly, category, page = 1, limit = 10 } = req.query;
    const org = await PupaOrganization.findById(employee.organizationId).lean();
    const scope = resolveTierScope(org, employee.division, 'feed');

    const filter = {
      organizationId: employee.organizationId,
    };

    if (!scope.isAll) {
      const tierRegexes = scope.tiers.map(
        (t) => new RegExp(`^${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i')
      );
      filter.tier = { $in: tierRegexes };
    }

    if (subGroupOnly === 'true' && employee.subGroup) {
      filter.subGroup = employee.subGroup;
    }

    if (category && category !== 'all') {
      filter.category = category.toLowerCase().trim();
    }

    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.max(1, Number(limit) || 10);
    const skip = (pageNum - 1) * limitNum;

    const [posts, total] = await Promise.all([
      PupaFeedPost.find(filter)
        .populate('employeeId', 'firstName lastName position division subGroup avatar streak')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      PupaFeedPost.countDocuments(filter),
    ]);

    const formattedFeed = posts.map((p) => formatFeedPostItem(p, employee._id));

    res.json({
      success: true,
      feed: formattedFeed,
      page: pageNum,
      limit: limitNum,
      total,
      hasMore: skip + posts.length < total,
      tier: employee.division,
      mySubGroup: employee.subGroup || null,
      scope: {
        mode: scope.mode,
        isAll: scope.isAll,
        label: scope.label,
        tiers: scope.tiers,
      },
    });
  } catch (err) {
    console.error('Error fetching social feed:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * Admin: Get social feed for an organization with tier/cohort/category filters
 */
export const getAdminFeed = async (req, res) => {
  try {
    const { orgId } = req.params;
    const { tier, subGroup, category, page = 1, limit = 15 } = req.query;

    const org = await PupaOrganization.findById(orgId).select('environmentScope leaderboardConfig').lean();

    const filter = { organizationId: orgId };

    if (tier && tier !== 'all') {
      if (tier.includes(',')) {
        const tierList = tier.split(',').map((t) => normalizeDivision(t.trim())).filter(Boolean);
        filter.tier = {
          $in: tierList.map((t) => new RegExp(`^${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i')),
        };
      } else {
        const normalizedTier = normalizeDivision(tier);
        filter.tier = new RegExp(`^${normalizedTier.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
      }
    }

    if (subGroup && subGroup !== 'all') {
      filter.subGroup = subGroup.trim();
    }

    if (category && category !== 'all') {
      filter.category = category.toLowerCase().trim();
    }

    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.max(1, Number(limit) || 15);
    const skip = (pageNum - 1) * limitNum;

    const [posts, total] = await Promise.all([
      PupaFeedPost.find(filter)
        .populate('employeeId', 'firstName lastName position subGroup avatar division streak')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      PupaFeedPost.countDocuments(filter),
    ]);

    const formattedFeed = posts.map((p) => formatFeedPostItem(p, null));

    res.json({
      success: true,
      feed: formattedFeed,
      page: pageNum,
      limit: limitNum,
      total,
      hasMore: skip + posts.length < total,
      environmentScope: org?.environmentScope || { mode: 'within' },
      leaderboardConfig: org?.leaderboardConfig || { timeframe: 'all_time' },
    });
  } catch (err) {
    console.error('Error fetching admin feed:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * Admin: Post into feed as Program Coordinator (targeted by tier or broadcast to all)
 */
export const createAdminFeedPost = async (req, res) => {
  try {
    const { orgId } = req.params;
    const {
      coordinatorName,
      coordinatorRole,
      coordinatorAvatar,
      tier = 'Senior managers',
      broadcastAllTiers,
      subGroup,
      title,
      content,
      category = 'announcements',
      linkUrl,
      videoUrl: inputVideoUrl,
    } = req.body;

    if (!content || !content.trim()) {
      return res.status(400).json({ success: false, message: 'Post content cannot be empty.' });
    }

    const cleanCoordinatorName = coordinatorName?.trim() || 'Program Coordinator';

    // Auto-save coordinator or look up saved avatar and custom tag
    const org = await PupaOrganization.findById(orgId);
    let resolvedRole = (coordinatorRole && coordinatorRole.trim()) || 'Program Coordinator';
    let resolvedAvatar = (coordinatorAvatar && coordinatorAvatar.trim()) || '';

    if (org && cleanCoordinatorName) {
      if (!Array.isArray(org.programCoordinators)) {
        org.programCoordinators = [];
      }
      const existing = org.programCoordinators.find(
        (c) => c.name.toLowerCase() === cleanCoordinatorName.toLowerCase()
      );
      if (!existing) {
        org.programCoordinators.push({
          name: cleanCoordinatorName,
          title: resolvedRole,
          avatar: resolvedAvatar,
          addedAt: new Date(),
        });
        await org.save();
      } else {
        if (!resolvedAvatar && existing.avatar) {
          resolvedAvatar = existing.avatar;
        }
        if ((!coordinatorRole || coordinatorRole === 'Program Coordinator') && existing.title) {
          resolvedRole = existing.title;
        }
      }
    }

    let imageUrl = '';
    const imgFile = req.files?.imageFile?.[0] || (req.file && req.file.fieldname === 'imageFile' ? req.file : null);
    if (imgFile) {
      const uploadResult = await uploadToCloudinary(imgFile.buffer, 'pupa_feed', 'image');
      imageUrl = uploadResult.secure_url;
    }

    let videoUrl = '';
    let videoType = 'none';
    const vidFile = req.files?.videoFile?.[0] || (req.file && req.file.fieldname === 'videoFile' ? req.file : null);
    if (vidFile) {
      const uploadResult = await uploadToCloudinary(vidFile.buffer, 'pupa_feed_videos', 'video');
      videoUrl = uploadResult.secure_url;
      videoType = 'upload';
    } else if (inputVideoUrl && inputVideoUrl.trim()) {
      videoUrl = inputVideoUrl.trim();
      videoType = detectVideoType(videoUrl);
    }

    const isBroadcast = broadcastAllTiers === 'true' || broadcastAllTiers === true || tier === 'all';
    let targetTiers = [tier];
    if (isBroadcast) {
      const orgDoc = await PupaOrganization.findById(orgId).lean();
      targetTiers = ['Senior managers', 'Managers', 'Team lead', 'Team members', ...(orgDoc?.customTiers || [])];
    }

    const cleanSubGroup = (subGroup && subGroup !== 'all') ? subGroup.trim() : null;

    const createdPosts = [];
    for (const t of targetTiers) {
      const post = await PupaFeedPost.create({
        organizationId: orgId,
        employeeId: null,
        userId: req.user._id,
        isCoordinatorPost: true,
        coordinatorName: cleanCoordinatorName,
        coordinatorRole: resolvedRole,
        coordinatorAvatar: resolvedAvatar,
        tier: t,
        subGroup: cleanSubGroup,
        title: title ? title.trim() : '',
        content: content.trim(),
        category: category ? category.toLowerCase().trim() : 'announcements',
        link: linkUrl ? linkUrl.trim() : '',
        imageUrl,
        videoUrl,
        videoType,
      });
      createdPosts.push(post);
    }

    res.status(201).json({
      success: true,
      message: `Post published successfully as ${cleanCoordinatorName}!`,
      posts: createdPosts,
      post: formatFeedPostItem(createdPosts[0], null),
    });
  } catch (err) {
    console.error('Error creating admin feed post:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * Admin: Get saved coordinator profiles for an organization
 */
export const getOrganizationCoordinators = async (req, res) => {
  try {
    const { orgId } = req.params;
    const org = await PupaOrganization.findById(orgId).select('programCoordinators name').lean();
    if (!org) return res.status(404).json({ success: false, message: 'Organization not found.' });

    res.json({
      success: true,
      coordinators: org.programCoordinators || [],
    });
  } catch (err) {
    console.error('Error getting coordinators:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * Admin: Save or update a coordinator profile (name, custom tag/title, avatar) for an organization
 */
export const addOrganizationCoordinator = async (req, res) => {
  try {
    const { orgId } = req.params;
    const { name, title, avatar = '' } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, message: 'Profile name is required.' });
    }

    const org = await PupaOrganization.findById(orgId);
    if (!org) return res.status(404).json({ success: false, message: 'Organization not found.' });

    if (!Array.isArray(org.programCoordinators)) {
      org.programCoordinators = [];
    }

    let finalAvatar = (avatar && avatar.trim()) || '';
    if (req.file) {
      const uploadResult = await uploadToCloudinary(req.file.buffer, 'pupa_coordinators');
      finalAvatar = uploadResult.secure_url;
    }

    const cleanName = name.trim();
    const cleanTitle = title !== undefined ? title.toString().trim() : '';

    const existingIdx = org.programCoordinators.findIndex(
      (c) => c.name.toLowerCase() === cleanName.toLowerCase()
    );

    if (existingIdx > -1) {
      org.programCoordinators[existingIdx].title = cleanTitle;
      if (finalAvatar) {
        org.programCoordinators[existingIdx].avatar = finalAvatar;
      }
    } else {
      org.programCoordinators.push({
        name: cleanName,
        title: cleanTitle,
        avatar: finalAvatar,
        addedAt: new Date(),
      });
    }

    await org.save();
    res.json({
      success: true,
      message: 'Coordinator profile saved successfully.',
      coordinators: org.programCoordinators,
    });
  } catch (err) {
    console.error('Error saving coordinator:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * Admin: Delete a coordinator profile from an organization
 */
export const deleteOrganizationCoordinator = async (req, res) => {
  try {
    const { orgId, coordId } = req.params;
    const org = await PupaOrganization.findById(orgId);
    if (!org) return res.status(404).json({ success: false, message: 'Organization not found.' });

    org.programCoordinators = (org.programCoordinators || []).filter(
      (c) => c._id?.toString() !== coordId && c.name !== coordId
    );
    await org.save();

    res.json({
      success: true,
      message: 'Coordinator profile deleted successfully.',
      coordinators: org.programCoordinators,
    });
  } catch (err) {
    console.error('Error deleting coordinator:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * Admin: Delete a feed post (moderation)
 */
export const deleteAdminFeedPost = async (req, res) => {
  try {
    const { orgId, postId } = req.params;
    const post = await PupaFeedPost.findOneAndDelete({ _id: postId, organizationId: orgId });
    if (!post) {
      return res.status(404).json({ success: false, message: 'Feed post not found.' });
    }

    res.json({ success: true, message: 'Post removed by administrator.' });
  } catch (err) {
    console.error('Error deleting admin feed post:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

export const toggleReaction = async (req, res) => {
  try {
    const { submissionId } = req.params;
    const { reactionType, coordinatorName, coordinatorRole, coordinatorAvatar, isCoordinator } = req.body;

    if (!reactionType || !['congrats', 'applause', 'fire', 'insightful'].includes(reactionType)) {
      return res.status(400).json({ success: false, message: 'Valid reaction type required.' });
    }

    const isStaff = req.user.role === 'admin' || req.user.role === 'faculty';
    const isCoordReaction = Boolean(isStaff || isCoordinator);

    let employee = null;
    let cleanCoordinatorName = req.user.role === 'faculty' ? (req.user.name || 'Program Faculty') : 'Program Coordinator';
    let cleanCoordinatorRole = req.user.role === 'faculty' ? 'Program Faculty' : 'Program Coordinator';
    let cleanCoordinatorAvatar = req.user.avatar || '';

    if (isCoordReaction) {
      cleanCoordinatorName = (coordinatorName && coordinatorName.trim()) || cleanCoordinatorName;
      cleanCoordinatorRole = (coordinatorRole && coordinatorRole.trim()) || cleanCoordinatorRole;
      cleanCoordinatorAvatar = (coordinatorAvatar && coordinatorAvatar.trim()) || cleanCoordinatorAvatar;
    } else {
      employee = await PupaEmployee.findOne({ userId: req.user._id });
      if (!employee) return res.status(404).json({ success: false, message: 'Employee not found.' });
    }

    let item = await PupaFeedPost.findById(submissionId);
    if (!item) {
      item = await PupaTaskSubmission.findById(submissionId);
    }
    if (!item) {
      item = await PupaDailySubmission.findById(submissionId);
    }
    if (!item) return res.status(404).json({ success: false, message: 'Post or submission not found.' });

    if (!Array.isArray(item.reactions)) {
      item.reactions = [];
    }

    let existingIndex = -1;
    if (isCoordReaction) {
      // For coordinators, match by coordinatorName (case-insensitive) or by user ID with isCoordinator true
      existingIndex = item.reactions.findIndex(
        (r) =>
          r.isCoordinator === true &&
          (r.coordinatorName?.toLowerCase() === cleanCoordinatorName.toLowerCase() ||
            (r.userId && r.userId.toString() === req.user._id?.toString()))
      );
    } else {
      existingIndex = item.reactions.findIndex(
        (r) => r.employeeId?.toString() === employee._id.toString()
      );
    }

    if (existingIndex > -1) {
      if (item.reactions[existingIndex].reactionType === reactionType) {
        // Toggle off
        item.reactions.splice(existingIndex, 1);
      } else {
        // Update reaction type and role/avatar if changed
        item.reactions[existingIndex].reactionType = reactionType;
        if (isCoordReaction) {
          item.reactions[existingIndex].coordinatorRole = cleanCoordinatorRole;
          if (cleanCoordinatorAvatar) {
            item.reactions[existingIndex].coordinatorAvatar = cleanCoordinatorAvatar;
          }
        }
      }
    } else {
      if (isCoordReaction) {
        item.reactions.push({
          employeeId: null,
          userId: req.user._id,
          isCoordinator: true,
          coordinatorName: cleanCoordinatorName,
          coordinatorRole: cleanCoordinatorRole,
          coordinatorAvatar: cleanCoordinatorAvatar,
          employeeName: cleanCoordinatorName,
          reactionType,
          createdAt: new Date(),
        });
      } else {
        item.reactions.push({
          employeeId: employee._id,
          userId: req.user._id,
          isCoordinator: false,
          employeeName: `${employee.firstName} ${employee.lastName}`,
          reactionType,
          createdAt: new Date(),
        });
      }
    }

    await item.save();

    const reactionCounts = {
      applause: (item.reactions || []).filter((r) => r.reactionType === 'applause').length,
      congrats: (item.reactions || []).filter((r) => r.reactionType === 'congrats').length,
      fire: (item.reactions || []).filter((r) => r.reactionType === 'fire').length,
      insightful: (item.reactions || []).filter((r) => r.reactionType === 'insightful').length,
    };

    res.json({
      success: true,
      reactions: item.reactions,
      reactionsCount: item.reactions.length,
      reactionCounts,
    });
  } catch (err) {
    console.error('Error toggling reaction:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

export const addComment = async (req, res) => {
  try {
    const { submissionId } = req.params;
    const { commentText, coordinatorName, coordinatorRole, coordinatorAvatar, isCoordinator } = req.body;

    if (!commentText || !commentText.trim()) {
      return res.status(400).json({ success: false, message: 'Comment text cannot be empty.' });
    }

    const isStaff = req.user.role === 'admin' || req.user.role === 'faculty';
    const isCoordComment = Boolean(isStaff || isCoordinator);

    let employee = null;
    let cleanCoordinatorName = req.user.role === 'faculty' ? (req.user.name || 'Program Faculty') : 'Program Coordinator';
    let cleanCoordinatorRole = req.user.role === 'faculty' ? 'Program Faculty' : 'Program Coordinator';
    let cleanCoordinatorAvatar = req.user.avatar || '';

    if (isCoordComment) {
      cleanCoordinatorName = (coordinatorName && coordinatorName.trim()) || cleanCoordinatorName;
      cleanCoordinatorRole = (coordinatorRole && coordinatorRole.trim()) || cleanCoordinatorRole;
      cleanCoordinatorAvatar = (coordinatorAvatar && coordinatorAvatar.trim()) || cleanCoordinatorAvatar;
    } else {
      employee = await PupaEmployee.findOne({ userId: req.user._id });
      if (!employee) return res.status(404).json({ success: false, message: 'Employee not found.' });
    }

    let item = await PupaFeedPost.findById(submissionId);
    if (!item) {
      item = await PupaTaskSubmission.findById(submissionId);
    }
    if (!item) {
      item = await PupaDailySubmission.findById(submissionId);
    }
    if (!item) return res.status(404).json({ success: false, message: 'Post or submission not found.' });

    if (!Array.isArray(item.comments)) {
      item.comments = [];
    }

    const newComment = isCoordComment
      ? {
          employeeId: null,
          userId: req.user._id,
          isCoordinator: true,
          coordinatorName: cleanCoordinatorName,
          coordinatorRole: cleanCoordinatorRole,
          coordinatorAvatar: cleanCoordinatorAvatar,
          employeeName: cleanCoordinatorName,
          commentText: commentText.trim(),
          createdAt: new Date(),
        }
      : {
          employeeId: employee._id,
          userId: req.user._id,
          isCoordinator: false,
          employeeName: `${employee.firstName} ${employee.lastName}`,
          commentText: commentText.trim(),
          createdAt: new Date(),
        };

    item.comments.push(newComment);
    await item.save();

    res.status(201).json({
      success: true,
      comment: item.comments[item.comments.length - 1],
      commentsCount: item.comments.length,
      comments: item.comments,
    });
  } catch (err) {
    console.error('Error adding comment:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * Delete a comment (by author or admin moderation)
 */
export const deleteFeedComment = async (req, res) => {
  try {
    const { submissionId, commentId } = req.params;
    let item = await PupaFeedPost.findById(submissionId);
    if (!item) {
      item = await PupaTaskSubmission.findById(submissionId);
    }
    if (!item) {
      item = await PupaDailySubmission.findById(submissionId);
    }
    if (!item) return res.status(404).json({ success: false, message: 'Post or submission not found.' });

    const comment = item.comments.id(commentId);
    if (!comment) return res.status(404).json({ success: false, message: 'Comment not found.' });

    const isModerator = req.user.role === 'admin' || req.user.role === 'faculty';
    const isAuthor =
      (comment.userId && comment.userId.toString() === req.user._id.toString()) ||
      (comment.employeeId && comment.employeeId.toString() === req.user.employeeId?.toString());

    if (!isModerator && !isAuthor) {
      return res.status(403).json({ success: false, message: 'Not authorized to delete this comment.' });
    }

    item.comments.pull(commentId);
    await item.save();

    res.json({
      success: true,
      message: 'Comment deleted successfully.',
      commentsCount: item.comments.length,
      comments: item.comments,
    });
  } catch (err) {
    console.error('Error deleting comment:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

export const getLeaderboardAndAnalytics = async (req, res) => {
  try {
    const employee = await PupaEmployee.findOne({ userId: req.user._id });
    if (!employee) return res.status(404).json({ success: false, message: 'Employee not found.' });

    const orgId = employee.organizationId?._id || employee.organizationId;
    const tier = employee.division;
    const normalizedTier = normalizeDivision(tier);
    const tierRegex = new RegExp(`^${normalizedTier.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');

    const org = await PupaOrganization.findById(orgId).lean();
    const scope = resolveTierScope(org, employee.division, 'leaderboard');

    // Dynamic Timeframe calculation (query param > org admin default > 'all_time')
    const timeframe = req.query.timeframe || org?.leaderboardConfig?.timeframe || 'all_time';
    let dateStart = null;
    let dateEnd = null;

    const now = new Date();
    if (timeframe === 'weekly') {
      const day = now.getDay();
      const diffToMonday = (day === 0 ? -6 : 1) - day;
      dateStart = new Date(now);
      dateStart.setDate(now.getDate() + diffToMonday);
      dateStart.setHours(0, 0, 0, 0);
      dateEnd = new Date(now);
    } else if (timeframe === '21_days') {
      dateStart = new Date(now.getTime() - 21 * 24 * 60 * 60 * 1000);
      dateEnd = new Date(now);
    } else if (timeframe === '30_days') {
      dateStart = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      dateEnd = new Date(now);
    } else if (timeframe === 'custom_date') {
      dateStart = req.query.startDate
        ? new Date(req.query.startDate)
        : (org?.leaderboardConfig?.customStartDate ? new Date(org.leaderboardConfig.customStartDate) : null);
      dateEnd = req.query.endDate
        ? new Date(req.query.endDate)
        : (org?.leaderboardConfig?.customEndDate ? new Date(org.leaderboardConfig.customEndDate) : null);
    }

    // 1. Employees in scope (within tier, across all, or selective clusters)
    const empFilter = {
      organizationId: orgId,
      active: { $ne: false },
    };

    if (!scope.isAll) {
      const tierRegexes = scope.tiers.map(
        (t) => new RegExp(`^${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i')
      );
      empFilter.division = { $in: tierRegexes };
    }

    const allScopeEmployees = await PupaEmployee.find(empFilter)
      .select('firstName lastName position division subGroup streak email avatar')
      .lean();

    // If dateStart is set, aggregate tasks completed in this timeframe
    let timeframeTasksByEmp = {};
    if (dateStart) {
      const subQuery = {
        organizationId: orgId,
        submittedAt: { $gte: dateStart },
      };
      if (dateEnd) {
        subQuery.submittedAt.$lte = dateEnd;
      }
      const submissions = await PupaTaskSubmission.aggregate([
        { $match: subQuery },
        { $group: { _id: '$employeeId', count: { $sum: 1 } } },
      ]);
      submissions.forEach((s) => {
        if (s._id) {
          timeframeTasksByEmp[s._id.toString()] = s.count;
        }
      });
    }

    // Compute individual stats for all scope employees
    const allMembers = allScopeEmployees.map((emp) => {
      const currentStreak = computeActiveStreak(emp.streak);
      const longestStreak = Math.max(emp.streak?.longest || 0, currentStreak);
      const allTimeTasks = emp.streak?.totalTasksDone || 0;
      const timeframeTasks = dateStart ? (timeframeTasksByEmp[emp._id.toString()] || 0) : allTimeTasks;
      const xp = timeframeTasks; // 1 XP per task in window
      const isCurrentlyActive = currentStreak > 0;

      return {
        id: emp._id,
        name: `${emp.firstName} ${emp.lastName}`,
        position: emp.position,
        division: emp.division || 'Team members',
        tier: emp.division || 'Team members',
        subGroup: emp.subGroup || null,
        currentStreak,
        longestStreak,
        isCurrentlyActive,
        totalTasksDone: allTimeTasks,
        timeframeTasks,
        xp,
        avatar: emp.avatar || null,
        isMe: emp._id.toString() === employee._id.toString(),
      };
    });

    // A. Active Streak Leaderboard
    const activeStreakSorted = [...allMembers].sort(
      (a, b) => b.currentStreak - a.currentStreak || b.timeframeTasks - a.timeframeTasks
    );
    activeStreakSorted.forEach((m, idx) => { m.rank = idx + 1; });
    const activeStreakTop10 = activeStreakSorted.slice(0, 10);
    const myActiveEntry = activeStreakSorted.find((m) => m.isMe);
    const userInActiveTop10 = activeStreakTop10.some((m) => m.isMe);

    // B. Max / Top Streak Leaderboard (Peak All-Time Record Ever Achieved, Active or Inactive)
    const maxStreakSorted = [...allMembers].sort(
      (a, b) => b.longestStreak - a.longestStreak || b.currentStreak - a.currentStreak || b.timeframeTasks - a.timeframeTasks
    );
    maxStreakSorted.forEach((m, idx) => {
      m.rank = idx + 1;
      m.topStreakRank = idx + 1;
    });
    const maxStreakTop10 = maxStreakSorted.slice(0, 10);
    const myMaxEntry = maxStreakSorted.find((m) => m.isMe);
    const userInMaxTop10 = maxStreakTop10.some((m) => m.isMe);

    // C. XP / Task Consistency Leaderboard
    const xpSorted = [...allMembers].sort(
      (a, b) => b.timeframeTasks - a.timeframeTasks || b.currentStreak - a.currentStreak
    );
    xpSorted.forEach((m, idx) => { m.rank = idx + 1; });
    const xpTop10 = xpSorted.slice(0, 10);
    const myXpEntry = xpSorted.find((m) => m.isMe);
    const userInXpTop10 = xpTop10.some((m) => m.isMe);

    // Squad in-group members
    const inGroupMembers = employee.subGroup
      ? activeStreakSorted
          .filter((m) => m.subGroup === employee.subGroup)
          .map((m, idx) => ({ ...m, inGroupRank: idx + 1 }))
      : activeStreakSorted.map((m, idx) => ({ ...m, inGroupRank: idx + 1 }));

    const myTierRank = myActiveEntry?.rank || 1;
    const mySubGroupRank = inGroupMembers.find((m) => m.isMe)?.inGroupRank || myTierRank;

    // 2. Sub-Group Standings across scope
    const groupMap = {};
    for (const emp of allMembers) {
      if (!emp.subGroup) continue;
      const sg = emp.subGroup;
      if (!groupMap[sg]) {
        groupMap[sg] = {
          subGroupName: sg,
          division: emp.division,
          membersCount: 0,
          totalActiveStreak: 0,
          totalMaxStreak: 0,
          totalTasksDone: 0,
          members: [],
        };
      }
      groupMap[sg].membersCount += 1;
      groupMap[sg].totalActiveStreak += emp.currentStreak;
      groupMap[sg].totalMaxStreak += emp.longestStreak;
      groupMap[sg].totalTasksDone += emp.timeframeTasks;
      groupMap[sg].members.push(emp);
    }

    const groups = Object.values(groupMap).map((g) => ({
      subGroupName: g.subGroupName,
      division: g.division,
      membersCount: g.membersCount,
      averageStreak: g.membersCount > 0 ? Number((g.totalActiveStreak / g.membersCount).toFixed(1)) : 0,
      averageMaxStreak: g.membersCount > 0 ? Number((g.totalMaxStreak / g.membersCount).toFixed(1)) : 0,
      totalTasksDone: g.totalTasksDone,
    }));

    groups.sort((a, b) => b.averageStreak - a.averageStreak || b.totalTasksDone - a.totalTasksDone);
    const subGroupTable = groups.map((g, idx) => ({ ...g, groupRank: idx + 1 }));

    // 3. Streak Growth Trend (Last 6 Sprints / Weeks)
    const recentTaskSets = await PupaWeeklyTaskSet.find({
      organizationId: orgId,
      tier: tierRegex,
    })
      .sort({ publishDate: -1 })
      .limit(6)
      .lean();

    const chronologicalSets = recentTaskSets.reverse();

    const growthTrend = await Promise.all(
      chronologicalSets.map(async (set, idx) => {
        const myTasksInSprint = await PupaTaskSubmission.countDocuments({
          taskSetId: set._id,
          employeeId: employee._id,
        });

        // Cohort total submissions in this sprint
        const totalCohortSubmissions = await PupaTaskSubmission.countDocuments({
          taskSetId: set._id,
        });
        const cohortAvg = allScopeEmployees.length > 0
          ? Number((totalCohortSubmissions / allScopeEmployees.length).toFixed(1))
          : 0;

        return {
          weekNumber: set.weekNumber || (idx + 1),
          weekTitle: set.title.length > 20 ? `${set.title.slice(0, 20)}...` : set.title,
          myCompletedTasks: myTasksInSprint,
          cohortAverage: cohortAvg,
          targetTasks: 4,
        };
      })
    );

    // 4. Group Kanban View for Today's Fixed 4-Domain Transformation Tasks
    const FIXED_4_DOMAINS = [
      { domain: 'Personal', field: 'healthGym', section: 'personal', taskIndex: 1, title: 'Health / Gym / Physical Exercise', description: 'Daily workout, gym, or physical exercise done.' },
      { domain: 'Personal', field: 'reading', section: 'personal', taskIndex: 2, title: 'Reading', description: 'Mindset, knowledge, and book reading habit.' },
      { domain: 'Personal', field: 'journaling', section: 'personal', taskIndex: 3, title: 'Journaling', description: 'Daily reflection, gratitude, and mindfulness journaling.' },
      { domain: 'Professional', field: 'linkedin', section: 'professional', taskIndex: 4, title: 'LinkedIn Engagement', description: 'Professional presence and networking on LinkedIn.' },
      { domain: 'Professional', field: 'professionalLearning', section: 'professional', taskIndex: 5, title: 'Professional Learning', description: 'Upskilling, career courses, and technical mastery.' },
      { domain: 'Financial', field: 'financialTracking', section: 'financial', taskIndex: 6, title: 'Financial Tracking', description: 'Daily personal finance and expenditure tracking.' },
      { domain: 'Habit / Time', field: 'dailyScheduleHabitCalendar', section: 'habitTime', taskIndex: 7, title: 'Daily Schedule / Habit Calendar', description: 'Time blocking, routine execution, and schedule management.' },
    ];

    const todayStr = getTodayDateStr();

    const groupKanban = {
      sprintTitle: `Today's 4-Domain Transformation (${todayStr})`,
      todo: [],
      membersPending: [],
      inProgress: [], // retained for fallback
      completed: [],
      collectiveProgress: 0,
    };

    // Find squad members (by division and subGroup if assigned)
    const mySubGroupFilter = employee.subGroup
      ? { organizationId: orgId, division: tierRegex, subGroup: employee.subGroup, active: { $ne: false } }
      : { organizationId: orgId, division: tierRegex, active: { $ne: false } };

    const squadEmployees = await PupaEmployee.find(mySubGroupFilter).select('_id firstName lastName').lean();

    // Ensure the logged in employee is always included in squadIds and squadEmployees
    const squadIdSet = new Set(squadEmployees.map((e) => e._id.toString()));
    if (!squadIdSet.has(employee._id.toString())) {
      squadEmployees.push({
        _id: employee._id,
        firstName: employee.firstName,
        lastName: employee.lastName,
      });
      squadIdSet.add(employee._id.toString());
    }
    const squadIds = Array.from(squadIdSet).map((id) => new mongoose.Types.ObjectId(id));
    const squadCount = Math.max(squadIds.length, 1);

    // Fetch today's daily submissions for squad
    const todayDailySubmissions = await PupaDailySubmission.find({
      organizationId: orgId,
      employeeId: { $in: squadIds },
      dateStr: todayStr,
    }).lean();

    const totalTasksPossible = FIXED_4_DOMAINS.length * squadCount;
    let totalTasksSubmitted = 0;

    for (const t of FIXED_4_DOMAINS) {
      const completedEmps = todayDailySubmissions.filter((sub) => {
        return Boolean(sub.items?.[t.section]?.[t.field]);
      });

      const completedEmpIdSet = new Set(completedEmps.map((s) => s.employeeId.toString()));
      const completedCount = completedEmpIdSet.size;
      const isDoneByMe = completedEmpIdSet.has(employee._id.toString());
      const pendingEmployees = squadEmployees.filter((e) => !completedEmpIdSet.has(e._id.toString()));
      const pendingMembersCount = Math.max(0, squadCount - completedCount);
      const pendingMemberNames = pendingEmployees.map((e) => e.firstName || 'Member');

      totalTasksSubmitted += completedCount;
      const completionPercent = Math.min(100, Math.round((completedCount / squadCount) * 100));

      const card = {
        taskIndex: Number(t.taskIndex),
        domain: t.domain,
        title: t.title,
        description: t.description,
        submissionType: 'checklist',
        completedCount,
        totalSquad: squadCount,
        completionPercent,
        isDoneByMe,
        pendingMembersCount,
        pendingMemberNames,
      };

      if (completionPercent >= 100) {
        groupKanban.completed.push(card);
      } else if (completionPercent > 0) {
        groupKanban.membersPending.push(card);
        groupKanban.inProgress.push(card);
      } else {
        groupKanban.todo.push(card);
      }
    }

    groupKanban.collectiveProgress = totalTasksPossible > 0
      ? Math.min(100, Math.round((totalTasksSubmitted / totalTasksPossible) * 100))
      : 0;

    const meEmployee = activeStreakSorted.find((m) => m.isMe);
    const hasMyActivity = (meEmployee?.totalTasksDone || 0) > 0 || (meEmployee?.currentStreak || 0) > 0;

    // Backend pagination support for member lists
    const reqTab = (req.query.tab || req.query.type || 'all').toLowerCase();
    const pageNum = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limitNum = req.query.limit ? Math.max(1, parseInt(req.query.limit, 10)) : null;

    let targetList = activeStreakSorted;
    if (reqTab === 'squad') targetList = inGroupMembers;
    else if (reqTab === 'top' || reqTab === 'max') targetList = maxStreakSorted;

    const totalTarget = targetList.length;
    const paginatedSlice = limitNum
      ? targetList.slice((pageNum - 1) * limitNum, pageNum * limitNum)
      : targetList;

    const paginationMeta = {
      tab: reqTab,
      page: pageNum,
      limit: limitNum || totalTarget,
      total: totalTarget,
      totalPages: limitNum ? (Math.ceil(totalTarget / limitNum) || 1) : 1,
      isPaginated: Boolean(limitNum),
    };

    res.json({
      success: true,
      tier,
      hasSubGroups: Boolean(subGroupTable && subGroupTable.length > 0),
      myTierRank: hasMyActivity ? myTierRank : null,
      mySubGroupRank: hasMyActivity ? mySubGroupRank : null,

      // Dual / Triple Leaderboard Engine with Top 10 and Viewer Status
      leaderboard: {
        activeStreak: {
          top10: activeStreakTop10,
          userInTop10: userInActiveTop10,
          myRank: myActiveEntry?.rank || null,
          myCard: myActiveEntry || null,
          totalMembers: activeStreakSorted.length,
        },
        maxStreak: {
          top10: maxStreakTop10,
          userInTop10: userInMaxTop10,
          myRank: myMaxEntry?.rank || null,
          myCard: myMaxEntry || null,
          totalMembers: maxStreakSorted.length,
        },
        xp: {
          top10: xpTop10,
          userInTop10: userInXpTop10,
          myRank: myXpEntry?.rank || null,
          myCard: myXpEntry || null,
          totalMembers: xpSorted.length,
        },
        scope: {
          mode: scope.mode,
          isAll: scope.isAll,
          label: scope.label,
          tiers: scope.tiers,
        },
        timeframeConfig: {
          timeframe,
          startDate: dateStart,
          endDate: dateEnd,
          adminDefault: org?.leaderboardConfig?.timeframe || 'all_time',
        },
      },

      // Full lists & backwards compatibility
      mostStreakMembers: activeStreakSorted,
      allTierMembers: activeStreakSorted,
      topStreakMembers: maxStreakSorted,
      maxStreakMembers: maxStreakSorted,
      inGroupMembers,
      pagination: paginationMeta,
      paginatedMembers: paginatedSlice,
      subGroupStandings: subGroupTable || [],
      streakGrowthTrend: growthTrend,
      groupKanban,
      squadMemberCount: squadCount,
      activeMembersCount: allMembers.filter((m) => m.currentStreak > 0).length,
      totalTierMembersCount: allMembers.length,

      // Individual stats for header + personal panel
      userStats: (() => {
        const me = meEmployee;
        return {
          currentStreak: me?.currentStreak || 0,
          longestStreak: me?.longestStreak || 0,
          totalTasksDone: me?.totalTasksDone || 0,
          xp: me?.xp || 0,
          tierRank: hasMyActivity ? myTierRank : null,
          squadRank: hasMyActivity ? mySubGroupRank : null,
        };
      })(),

      // Group/Squad streak stats
      groupStreakStats: (() => {
        if (!inGroupMembers.length) return null;
        const maxCurrent = Math.max(...inGroupMembers.map((m) => m.currentStreak || 0), 0);
        const maxLongest = Math.max(...inGroupMembers.map((m) => m.longestStreak || 0), 0);
        const streakLeader = maxCurrent > 0 ? inGroupMembers.find((m) => m.currentStreak === maxCurrent) : null;
        const topStreakLeader = maxLongest > 0 ? inGroupMembers.find((m) => m.longestStreak === maxLongest) : null;
        return {
          squadCurrentStreakLeader: streakLeader ? { name: streakLeader.name, streak: streakLeader.currentStreak, avatar: streakLeader.avatar } : null,
          squadTopStreakLeader: topStreakLeader ? { name: topStreakLeader.name, streak: topStreakLeader.longestStreak, avatar: topStreakLeader.avatar } : null,
          avgSquadStreak: inGroupMembers.length > 0 ? Number((inGroupMembers.reduce((s, m) => s + m.currentStreak, 0) / inGroupMembers.length).toFixed(1)) : 0,
        };
      })(),

      // Scope-wide streak leaders
      tierStreakStats: (() => {
        if (!activeStreakSorted.length) return null;
        const maxCurrent = Math.max(...activeStreakSorted.map((m) => m.currentStreak || 0), 0);
        const maxLongest = Math.max(...activeStreakSorted.map((m) => m.longestStreak || 0), 0);
        const tierCurrentLeader = maxCurrent > 0 ? activeStreakSorted.find((m) => m.currentStreak === maxCurrent) : null;
        const tierTopLeader = maxLongest > 0 ? activeStreakSorted.find((m) => m.longestStreak === maxLongest) : null;
        return {
          tierCurrentLeader: tierCurrentLeader ? { name: tierCurrentLeader.name, streak: tierCurrentLeader.currentStreak, avatar: tierCurrentLeader.avatar } : null,
          tierCurrentStreakLeader: tierCurrentLeader ? { name: tierCurrentLeader.name, streak: tierCurrentLeader.currentStreak, avatar: tierCurrentLeader.avatar } : null,
          tierTopLeader: tierTopLeader ? { name: tierTopLeader.name, streak: tierTopLeader.longestStreak, avatar: tierTopLeader.avatar } : null,
          tierTopStreakLeader: tierTopLeader ? { name: tierTopLeader.name, streak: tierTopLeader.longestStreak, avatar: tierTopLeader.avatar } : null,
          avgTierStreak: activeStreakSorted.length > 0 ? Number((activeStreakSorted.reduce((s, m) => s + m.currentStreak, 0) / activeStreakSorted.length).toFixed(1)) : 0,
        };
      })(),
    });
  } catch (err) {
    console.error('Error fetching leaderboard and analytics:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * Admin: Get leaderboard across tier, specific squad, and squad comparison
 * GET /api/pupa/admin/leaderboard/:orgId?tier=...&subGroup=...
 */
export const getAdminLeaderboard = async (req, res) => {
  try {
    const { orgId } = req.params;
    const tier = req.query.tier || 'Team members';
    const subGroupQuery = req.query.subGroup; // optional e.g. 'Batch A' or 'all'

    const org = await PupaOrganization.findById(orgId).select('environmentScope leaderboardConfig').lean();

    const isAllTiers = tier === 'all' || tier === 'All';
    let tierCondition = null;

    if (!isAllTiers) {
      if (tier.includes(',')) {
        const tierList = tier.split(',').map((t) => normalizeDivision(t.trim())).filter(Boolean);
        tierCondition = {
          $in: tierList.map((t) => new RegExp(`^${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i')),
        };
      } else {
        const normalizedTier = normalizeDivision(tier);
        tierCondition = new RegExp(`^${normalizedTier.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
      }
    }

    const empQuery = {
      organizationId: orgId,
      active: { $ne: false },
    };
    if (tierCondition) {
      empQuery.division = tierCondition;
    }

    // 1. All employees in this tier/scope sorted by streak & total tasks
    const allTierEmployees = await PupaEmployee.find(empQuery)
      .select('firstName lastName position division subGroup streak email avatar')
      .sort({ 'streak.current': -1, 'streak.totalTasksDone': -1 })
      .lean();

    const rankedTierMembers = allTierEmployees.map((emp, idx) => {
      const tasksDone = emp.streak?.totalTasksDone || 0;
      const currentStreak = emp.streak?.current || 0;
      const longestStreak = emp.streak?.longest || 0;
      const xp = tasksDone;

      return {
        rank: idx + 1,
        id: emp._id,
        name: `${emp.firstName || ''} ${emp.lastName || ''}`.trim() || 'Anonymous Member',
        position: emp.position || 'Team Member',
        division: emp.division || 'Team members',
        subGroup: emp.subGroup || null,
        currentStreak,
        longestStreak,
        totalTasksDone: tasksDone,
        xp,
        avatar: emp.avatar || null,
      };
    });

    const maxStreakMembers = [...rankedTierMembers].sort(
      (a, b) => b.longestStreak - a.longestStreak || b.currentStreak - a.currentStreak || b.totalTasksDone - a.totalTasksDone
    ).map((m, idx) => ({ ...m, maxRank: idx + 1 }));

    // 2. Discover all sub-groups in this tier
    const subGroupFilter = { organizationId: orgId };
    if (tierCondition) {
      subGroupFilter.tier = tierCondition;
    }
    const subGroupDocs = await PupaSubGroup.find(subGroupFilter).lean();
    const subGroupSet = new Set(subGroupDocs.map((sg) => sg.name).filter(Boolean));
    allTierEmployees.forEach((emp) => {
      if (emp.subGroup) subGroupSet.add(emp.subGroup);
    });
    const availableSubGroups = Array.from(subGroupSet).sort();

    // 3. Sub-Group Standings Table
    const groupMap = {};
    for (const sg of availableSubGroups) {
      groupMap[sg.toLowerCase()] = {
        subGroupName: sg,
        membersCount: 0,
        totalStreak: 0,
        totalTasksDone: 0,
      };
    }

    for (const emp of allTierEmployees) {
      if (!emp.subGroup) continue;
      const key = emp.subGroup.toLowerCase();
      if (!groupMap[key]) {
        groupMap[key] = {
          subGroupName: emp.subGroup,
          membersCount: 0,
          totalStreak: 0,
          totalTasksDone: 0,
        };
      }
      groupMap[key].membersCount += 1;
      groupMap[key].totalStreak += emp.streak?.current || 0;
      groupMap[key].totalTasksDone += emp.streak?.totalTasksDone || 0;
    }

    const subGroupStandings = Object.values(groupMap).map((g) => ({
      subGroupName: g.subGroupName,
      membersCount: g.membersCount,
      averageStreak: g.membersCount > 0 ? Number((g.totalStreak / g.membersCount).toFixed(1)) : 0,
      totalTasksDone: g.totalTasksDone,
    }));
    subGroupStandings.sort((a, b) => b.averageStreak - a.averageStreak || b.totalTasksDone - a.totalTasksDone);
    subGroupStandings.forEach((g, idx) => {
      g.groupRank = idx + 1;
    });

    // 4. In-group members
    let activeSubGroup = subGroupQuery;
    if (!activeSubGroup && availableSubGroups.length > 0) {
      activeSubGroup = availableSubGroups[0];
    }

    const inGroupMembers = (activeSubGroup && activeSubGroup !== 'all')
      ? rankedTierMembers
          .filter((m) => m.subGroup && m.subGroup.toLowerCase() === activeSubGroup.toLowerCase())
          .map((m, idx) => ({ ...m, inGroupRank: idx + 1 }))
      : rankedTierMembers.map((m, idx) => ({ ...m, inGroupRank: idx + 1 }));

    res.json({
      success: true,
      tier,
      activeSubGroup: activeSubGroup || null,
      availableSubGroups,
      hasSubGroups: availableSubGroups.length > 0,
      allTierMembers: rankedTierMembers,
      maxStreakMembers,
      inGroupMembers,
      subGroupStandings,
      totalTierMembersCount: allTierEmployees.length,
      activeMembersCount: allTierEmployees.filter((e) => (e.streak?.current || 0) > 0).length,
      environmentScope: org?.environmentScope || { mode: 'within' },
      leaderboardConfig: org?.leaderboardConfig || { timeframe: 'all_time' },
    });
  } catch (err) {
    console.error('Error fetching admin leaderboard:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// ==========================================
// FIXED 4-DOMAINS DAILY TASK PROGRAM METHODS
// ==========================================

export const FIXED_DAILY_DOMAINS = [
  {
    key: 'personal',
    title: 'Personal',
    color: '#10B981',
    weight: 3,
    items: [
      { key: 'healthGym', label: ' Gym / Physical Exercise Done', points: 1 },
      { key: 'reading', label: 'Reading', points: 1 },
      { key: 'journaling', label: 'Journaling', points: 1 },
    ],
  },
  {
    key: 'professional',
    title: 'Professional',
    color: '#3B82F6',
    weight: 2,
    items: [
      { key: 'linkedin', label: 'LinkedIn', points: 1 },
      { key: 'professionalLearning', label: 'Professional Learning', points: 1 },
    ],
  },
  {
    key: 'financial',
    title: 'Financial',
    color: '#F59E0B',
    weight: 1,
    items: [
      { key: 'financialTracking', label: 'Financial Tracking', points: 1 },
    ],
  },
  {
    key: 'habitTime',
    title: 'Habit / Time',
    color: '#8B5CF6',
    weight: 1,
    items: [
      { key: 'dailyScheduleHabitCalendar', label: 'Daily Schedule / Habit Calendar', points: 1 },
    ],
  },
];

/**
 * Get organization's daily task program status (not_started, active, frozen)
 */
export const getDailyTaskProgramStatus = async (req, res) => {
  try {
    const { orgId } = req.params;
    const org = await PupaOrganization.findById(orgId);
    if (!org) {
      return res.status(404).json({ success: false, message: 'Organization not found.' });
    }

    const program = org.dailyTaskProgram || { status: 'active', startedAt: org.createdAt };
    const today = getTodayDateStr();

    const totalEmployees = await PupaEmployee.countDocuments({
      organizationId: orgId,
      active: true,
    });

    const todaySubmissionsCount = await PupaDailySubmission.countDocuments({
      organizationId: orgId,
      dateStr: today,
    });

    res.json({
      success: true,
      programStatus: program.status || 'active',
      startedAt: program.startedAt,
      frozenAt: program.frozenAt,
      isFrozen: program.status === 'frozen',
      requireImageProof: program.requireImageProof !== false,
      todayDateStr: today,
      stats: {
        totalEmployees,
        todaySubmissionsCount,
        complianceRate: totalEmployees > 0 ? Math.round((todaySubmissionsCount / totalEmployees) * 100) : 0,
      },
      fixedFramework: FIXED_DAILY_DOMAINS,
    });
  } catch (err) {
    console.error('Error getting daily task program status:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * Admin action: Start / Freeze / Resume Daily Task Program or Toggle Image Proof Requirement
 */
export const toggleDailyTaskProgramStatus = async (req, res) => {
  try {
    const { organizationId, action, requireImageProof } = req.body;
    if (!organizationId) {
      return res.status(400).json({
        success: false,
        message: 'Invalid request. organizationId is required.',
      });
    }

    if (!action && requireImageProof === undefined) {
      return res.status(400).json({
        success: false,
        message: "Invalid request. Must provide 'action' ('start', 'freeze', 'resume') or 'requireImageProof'.",
      });
    }

    const org = await PupaOrganization.findById(organizationId);
    if (!org) {
      return res.status(404).json({ success: false, message: 'Organization not found.' });
    }

    if (!org.dailyTaskProgram) {
      org.dailyTaskProgram = {
        status: 'active',
        startedAt: new Date(),
        frozenAt: null,
        freezeHistory: [],
        requireImageProof: true,
      };
    }

    const now = new Date();

    if (action === 'start') {
      org.dailyTaskProgram.status = 'active';
      org.dailyTaskProgram.startedAt = now;
      org.dailyTaskProgram.frozenAt = null;
    } else if (action === 'freeze') {
      org.dailyTaskProgram.status = 'frozen';
      org.dailyTaskProgram.frozenAt = now;
    } else if (action === 'resume') {
      if (org.dailyTaskProgram.frozenAt) {
        org.dailyTaskProgram.freezeHistory.push({
          frozenAt: org.dailyTaskProgram.frozenAt,
          resumedAt: now,
        });
      }
      org.dailyTaskProgram.status = 'active';
      org.dailyTaskProgram.frozenAt = null;
    }

    if (requireImageProof !== undefined) {
      org.dailyTaskProgram.requireImageProof = Boolean(requireImageProof);
    }

    await org.save();

    res.json({
      success: true,
      message: `Daily task program settings updated successfully!`,
      program: org.dailyTaskProgram,
    });
  } catch (err) {
    console.error('Error toggling daily task program status:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * Employee: Get current day status, today's submission, and streak calculation
 */
export const getEmployeeDailyTaskStatus = async (req, res) => {
  try {
    const employee = await PupaEmployee.findOne({ userId: req.user._id }).populate('organizationId');
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Employee profile not found.' });
    }

    const org = employee.organizationId;
    const program = org?.dailyTaskProgram || { status: 'active' };
    const today = getTodayDateStr();
    const yesterday = getYesterdayDateStr();

    // Check if streak was broken (missed yesterday and program was not frozen)
    if (!employee.streak) {
      employee.streak = { current: 0, longest: 0, lastActiveDate: null, totalPoints: 0, totalDaysSubmitted: 0 };
    }

    const lastActive = employee.streak.lastActiveDate;
    const isFrozen = program.status === 'frozen';
    const isNotStarted = program.status === 'not_started';

    if (lastActive && lastActive !== today && lastActive !== yesterday) {
      // If program is currently frozen or was frozen during the gap, don't reset streak
      if (!isFrozen && !isNotStarted) {
        employee.streak.current = 0;
        await employee.save();
      }
    }

    // Check today's submission
    const todaySubmission = await PupaDailySubmission.findOne({
      employeeId: employee._id,
      dateStr: today,
    }).lean();

    res.json({
      success: true,
      programStatus: program.status || 'active',
      isFrozen,
      isNotStarted,
      requireImageProof: program.requireImageProof !== false,
      todayDateStr: today,
      isSubmittedToday: !!todaySubmission,
      todaySubmission: todaySubmission || null,
      streak: employee.streak,
      fixedFramework: FIXED_DAILY_DOMAINS,
    });
  } catch (err) {
    console.error('Error getting employee daily task status:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * Employee: Submit today's daily checklist with custom selection (0-8 points)
 * Rule: When done today, locked until tomorrow. If missed today, streak resets next day.
 */
export const submitEmployeeDailyTask = async (req, res) => {
  try {
    const employee = await PupaEmployee.findOne({ userId: req.user._id }).populate('organizationId');
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Employee profile not found.' });
    }

    const org = employee.organizationId;
    const program = org?.dailyTaskProgram || { status: 'active' };

    if (program.status === 'frozen') {
      return res.status(400).json({
        success: false,
        message: 'Daily transformation is currently frozen by administration. Submissions are paused.',
      });
    }

    if (program.status === 'not_started') {
      return res.status(400).json({
        success: false,
        message: 'Daily transformation program has not started yet.',
      });
    }

    const today = getTodayDateStr();
    const yesterday = getYesterdayDateStr();

    // Check if already submitted today (locks re-submission)
    const existingSubmission = await PupaDailySubmission.findOne({
      employeeId: employee._id,
      dateStr: today,
    });

    if (existingSubmission) {
      return res.status(400).json({
        success: false,
        message: "You have already completed today's transformation task. You cannot submit again today or submit tomorrow's task early.",
      });
    }

    let { items, notes, proofUrl } = req.body;
    if (typeof items === 'string') {
      try { items = JSON.parse(items); } catch { items = {}; }
    }

    // Collect uploaded image proofs per domain
    const domainFileFields = {
      personal: 'personalImages',
      professional: 'professionalImages',
      financial: 'financialImages',
      habitTime: 'habitTimeImages',
    };
    const imageProofs = [];
    for (const [domain, field] of Object.entries(domainFileFields)) {
      for (const f of (req.files?.[field] || [])) {
        imageProofs.push({ domain, url: f.path, publicId: f.filename || '' });
      }
    }

    // Build items object
    const finalItems = {
      personal: {
        healthGym: Boolean(items?.personal?.healthGym),
        reading: Boolean(items?.personal?.reading),
        journaling: Boolean(items?.personal?.journaling),
      },
      professional: {
        linkedin: Boolean(items?.professional?.linkedin),
        professionalLearning: Boolean(items?.professional?.professionalLearning),
      },
      financial: {
        financialTracking: Boolean(items?.financial?.financialTracking),
      },
      habitTime: {
        dailyScheduleHabitCalendar: Boolean(items?.habitTime?.dailyScheduleHabitCalendar),
      },
    };

    // Calculate total points: each completed item gives 1 point (max 7)
    let totalPoints = 0;
    if (finalItems.personal.healthGym) totalPoints++;
    if (finalItems.personal.reading) totalPoints++;
    if (finalItems.personal.journaling) totalPoints++;
    if (finalItems.professional.linkedin) totalPoints++;
    if (finalItems.professional.professionalLearning) totalPoints++;
    if (finalItems.financial.financialTracking) totalPoints++;
    if (finalItems.habitTime.dailyScheduleHabitCalendar) totalPoints++;

    // Every domain with at least one completed task needs at least one image
    const isProofRequired = program.requireImageProof !== false;
    if (isProofRequired) {
      const domainDone = {
        personal: Object.values(finalItems.personal).some(Boolean),
        professional: Object.values(finalItems.professional).some(Boolean),
        financial: Object.values(finalItems.financial).some(Boolean),
        habitTime: Object.values(finalItems.habitTime).some(Boolean),
      };
      const domainLabels = { personal: 'Personal', professional: 'Professional', financial: 'Financial', habitTime: 'Habit & Time' };
      const missing = Object.keys(domainDone).filter(
        (d) => domainDone[d] && !imageProofs.some((p) => p.domain === d)
      );
      if (missing.length > 0) {
        return res.status(400).json({
          success: false,
          message: `Please attach at least one image for: ${missing.map((d) => domainLabels[d]).join(', ')}.`,
          missingDomains: missing,
        });
      }
    }

    // Create the daily submission
    const submission = await PupaDailySubmission.create({
      organizationId: org._id,
      employeeId: employee._id,
      userId: req.user._id,
      tier: employee.division,
      subGroup: employee.subGroup || null,
      dateStr: today,
      items: finalItems,
      totalPoints,
      notes: (notes || '').trim(),
      proofUrl: (proofUrl || '').trim(),
      imageProofs,
      submittedAt: new Date(),
    });

    // Update employee streak & points
    if (!employee.streak) {
      employee.streak = { current: 0, longest: 0, lastActiveDate: null, totalPoints: 0, totalDaysSubmitted: 0 };
    }

    if (employee.streak.lastActiveDate === yesterday) {
      employee.streak.current = (employee.streak.current || 0) + 1;
    } else {
      employee.streak.current = 1;
    }

    employee.streak.longest = Math.max(employee.streak.longest || 0, employee.streak.current);
    employee.streak.lastActiveDate = today;
    employee.streak.totalPoints = (employee.streak.totalPoints || 0) + totalPoints;
    employee.streak.totalDaysSubmitted = (employee.streak.totalDaysSubmitted || 0) + 1;
    employee.streak.totalTasksDone = (employee.streak.totalTasksDone || 0) + totalPoints;

    await employee.save();

    res.status(201).json({
      success: true,
      message: `Daily transformation submitted! You earned ${totalPoints}/8 points today.`,
      submission,
      streak: employee.streak,
      totalPoints,
    });
  } catch (err) {
    console.error('Error submitting daily task:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * Monthly Growth Trajectory & Dynamic Filters (Admin & Employee)
 * Filters: month (YYYY-MM), tier, subGroup, domain, employeeId
 */
export const getMonthlyGrowthTrajectory = async (req, res) => {
  try {
    let { organizationId } = req.params;
    const { month, tier, subGroup, domain, employeeId, scope } = req.query;

    let currentEmployee = null;
    if (req.user && req.user.role === 'employee') {
      currentEmployee = await PupaEmployee.findOne({ userId: req.user._id });
      if (currentEmployee) {
        if (!organizationId || organizationId === '[object Object]' || organizationId === 'undefined' || !mongoose.Types.ObjectId.isValid(organizationId)) {
          organizationId = currentEmployee.organizationId;
        }
      }
    }

    if (!organizationId || organizationId === '[object Object]' || organizationId === 'undefined' || !mongoose.Types.ObjectId.isValid(organizationId)) {
      return res.status(400).json({ success: false, message: 'Valid organization ID is required.' });
    }

    const targetMonth = month || getTodayDateStr().slice(0, 7); // e.g. "2026-10"
    const [yearStr, monthStr] = targetMonth.split('-');
    const year = parseInt(yearStr, 10);
    const monthNum = parseInt(monthStr, 10);
    const daysInMonth = new Date(year, monthNum, 0).getDate();

    // Query builder
    const orgIdObj = mongoose.Types.ObjectId.isValid(organizationId) ? new mongoose.Types.ObjectId(organizationId) : organizationId;
    const query = {
      organizationId: { $in: [organizationId, orgIdObj] },
      dateStr: { $regex: `^${targetMonth}-` },
    };

    if (currentEmployee) {
      if (scope === 'squad' && currentEmployee.subGroup) {
        query.subGroup = currentEmployee.subGroup;
        query.tier = currentEmployee.division;
      } else if (scope === 'division') {
        query.tier = currentEmployee.division;
      } else if (scope === 'me' || employeeId === 'me' || (!tier && !subGroup && !employeeId)) {
        query.employeeId = { $in: [currentEmployee._id, currentEmployee._id.toString()] };
      }
    }

    if (tier && tier !== 'all' && tier !== 'All') {
      query.tier = normalizeDivision(tier);
    }
    if (subGroup && subGroup !== 'all' && subGroup !== 'All') {
      query.subGroup = subGroup.trim();
    }
    if (employeeId && employeeId !== 'all' && employeeId !== 'me' && employeeId !== '[object Object]') {
      if (mongoose.Types.ObjectId.isValid(employeeId)) {
        query.employeeId = { $in: [employeeId, new mongoose.Types.ObjectId(employeeId)] };
      } else {
        query.employeeId = employeeId;
      }
    }

    // Load active employees for compliance rate calculation
    const empQuery = {
      organizationId: { $in: [organizationId, orgIdObj] },
      active: { $ne: false },
    };
    if (query.tier) empQuery.division = query.tier;
    if (query.subGroup) empQuery.subGroup = query.subGroup;
    if (query.employeeId) empQuery._id = query.employeeId;

    let totalEnrolled = await PupaEmployee.countDocuments(empQuery);
    if (totalEnrolled === 0 && (scope === 'me' || query.employeeId || currentEmployee)) {
      totalEnrolled = 1;
    }

    const submissions = await PupaDailySubmission.find(query).lean();

    // Daily Aggregation Array
    const dailyTrajectory = [];
    const domainTotals = {
      personal: { count: 0, healthGym: 0, reading: 0, journaling: 0 },
      professional: { count: 0, linkedin: 0, professionalLearning: 0 },
      financial: { count: 0, financialTracking: 0 },
      habitTime: { count: 0, dailyScheduleHabitCalendar: 0 },
    };

    let totalMonthPoints = 0;

    for (let day = 1; day <= daysInMonth; day++) {
      const dayStr = `${targetMonth}-${String(day).padStart(2, '0')}`;
      const daySubmissions = submissions.filter((s) => s.dateStr === dayStr);

      let dayPointsSum = 0;
      let personalPointsSum = 0;
      let professionalPointsSum = 0;
      let financialPointsSum = 0;
      let habitTimePointsSum = 0;

      daySubmissions.forEach((s) => {
        dayPointsSum += s.totalPoints || 0;
        totalMonthPoints += s.totalPoints || 0;

        // Personal
        let pPts = 0;
        if (s.items?.personal?.healthGym) { pPts++; domainTotals.personal.healthGym++; }
        if (s.items?.personal?.reading) { pPts++; domainTotals.personal.reading++; }
        if (s.items?.personal?.journaling) { pPts++; domainTotals.personal.journaling++; }
        personalPointsSum += pPts;
        domainTotals.personal.count += pPts;

        // Professional
        let profPts = 0;
        if (s.items?.professional?.linkedin) { profPts++; domainTotals.professional.linkedin++; }
        if (s.items?.professional?.professionalLearning) { profPts++; domainTotals.professional.professionalLearning++; }
        professionalPointsSum += profPts;
        domainTotals.professional.count += profPts;

        // Financial
        let fPts = 0;
        if (s.items?.financial?.financialTracking) { fPts++; domainTotals.financial.financialTracking++; }
        financialPointsSum += fPts;
        domainTotals.financial.count += fPts;

        // Habit/Time
        let hPts = 0;
        if (s.items?.habitTime?.dailyScheduleHabitCalendar) { hPts++; domainTotals.habitTime.dailyScheduleHabitCalendar++; }
        habitTimePointsSum += hPts;
        domainTotals.habitTime.count += hPts;
      });

      const count = daySubmissions.length;
      let filteredScore = count > 0 ? Number((dayPointsSum / count).toFixed(2)) : 0;

      // Filter score by domain if domain filter is active
      if (domain === 'personal') {
        filteredScore = count > 0 ? Number((personalPointsSum / count).toFixed(2)) : 0;
      } else if (domain === 'professional') {
        filteredScore = count > 0 ? Number((professionalPointsSum / count).toFixed(2)) : 0;
      } else if (domain === 'financial') {
        filteredScore = count > 0 ? Number((financialPointsSum / count).toFixed(2)) : 0;
      } else if (domain === 'habitTime') {
        filteredScore = count > 0 ? Number((habitTimePointsSum / count).toFixed(2)) : 0;
      }

      dailyTrajectory.push({
        dateStr: dayStr,
        day,
        totalSubmissions: count,
        complianceRate: totalEnrolled > 0 ? Math.round((count / totalEnrolled) * 100) : 0,
        averagePoints: count > 0 ? Number((dayPointsSum / count).toFixed(2)) : 0,
        displayScore: filteredScore,
        domainBreakdown: {
          personal: count > 0 ? Number((personalPointsSum / count).toFixed(2)) : 0,
          professional: count > 0 ? Number((professionalPointsSum / count).toFixed(2)) : 0,
          financial: count > 0 ? Number((financialPointsSum / count).toFixed(2)) : 0,
          habitTime: count > 0 ? Number((habitTimePointsSum / count).toFixed(2)) : 0,
        },
      });
    }

    // Squad Rankings / Trajectory comparison
    const squadMap = {};
    submissions.forEach((s) => {
      const sg = s.subGroup || 'Unassigned';
      if (!squadMap[sg]) {
        squadMap[sg] = { name: sg, totalPoints: 0, submissionsCount: 0 };
      }
      squadMap[sg].totalPoints += s.totalPoints || 0;
      squadMap[sg].submissionsCount++;
    });

    const squadRankings = Object.values(squadMap).map((sq) => ({
      ...sq,
      avgPointsPerSubmission: sq.submissionsCount > 0 ? Number((sq.totalPoints / sq.submissionsCount).toFixed(2)) : 0,
    })).sort((a, b) => b.avgPointsPerSubmission - a.avgPointsPerSubmission);

    const payload = {
      month: targetMonth,
      totalEnrolled,
      totalSubmissions: submissions.length,
      totalMonthPoints,
      avgMonthScore: submissions.length > 0 ? Number((totalMonthPoints / submissions.length).toFixed(2)) : 0,
      dailyTrajectory,
      domainTotals,
      squadRankings,
      filtersApplied: {
        month: targetMonth,
        tier: tier || 'all',
        subGroup: subGroup || 'all',
        domain: domain || 'all',
        employeeId: employeeId || 'all',
      },
    };

    res.json({
      success: true,
      ...payload,
      trajectory: payload,
    });
  } catch (err) {
    console.error('Error fetching monthly growth trajectory:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * Admin: Daily submissions audit table (who submitted today, scores, streaks)
 */
export const getAdminDailySubmissions = async (req, res) => {
  try {
    const { organizationId } = req.params;
    const { dateStr, tier, subGroup, search, page = 1, limit = 20 } = req.query;

    const targetDate = dateStr || getTodayDateStr();

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.max(1, Math.min(100, parseInt(limit, 10) || 20));

    // Query employees
    const empQuery = { organizationId, active: true };
    if (tier && tier !== 'all' && tier !== 'All') empQuery.division = normalizeDivision(tier);
    if (subGroup && subGroup !== 'all' && subGroup !== 'All') empQuery.subGroup = subGroup.trim();
    if (search && search.trim()) {
      const s = search.trim();
      const escaped = s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      empQuery.$or = [
        { firstName: { $regex: escaped, $options: 'i' } },
        { lastName: { $regex: escaped, $options: 'i' } },
        { email: { $regex: escaped, $options: 'i' } },
        { subGroup: { $regex: escaped, $options: 'i' } },
        { position: { $regex: escaped, $options: 'i' } },
        {
          $expr: {
            $regexMatch: {
              input: { $concat: ['$firstName', ' ', { $ifNull: ['$lastName', ''] }] },
              regex: escaped,
              options: 'i',
            },
          },
        },
      ];
    }

    const totalEmployees = await PupaEmployee.countDocuments(empQuery);
    const employees = await PupaEmployee.find(empQuery)
      .sort({ 'streak.current': -1, firstName: 1 })
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum)
      .lean();

    // Fetch submissions for this day
    const employeeIds = employees.map((e) => e._id);
    const submissions = await PupaDailySubmission.find({
      organizationId,
      dateStr: targetDate,
      employeeId: { $in: employeeIds },
    }).lean();

    const subMap = {};
    submissions.forEach((s) => {
      subMap[s.employeeId.toString()] = s;
    });

    const rows = employees.map((emp) => {
      const sub = subMap[emp._id.toString()];
      return {
        employee: {
          id: emp._id,
          name: `${emp.firstName} ${emp.lastName}`,
          email: emp.email,
          division: emp.division,
          subGroup: emp.subGroup,
          avatar: emp.avatar,
        },
        hasSubmitted: !!sub,
        dateStr: targetDate,
        totalPoints: sub ? sub.totalPoints : 0,
        items: sub ? sub.items : null,
        imageProofs: sub ? (sub.imageProofs || []) : [],
        proofUrl: sub ? (sub.proofUrl || '') : '',
        notes: sub ? (sub.notes || '') : '',
        submittedAt: sub ? sub.submittedAt : null,
        streak: {
          current: computeActiveStreak(emp.streak),
          longest: Math.max(emp.streak?.longest || 0, computeActiveStreak(emp.streak)),
          lastActiveDate: emp.streak?.lastActiveDate || null,
        },
      };
    });

    res.json({
      success: true,
      targetDate,
      total: totalEmployees,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(totalEmployees / limitNum) || 1,
      submissions: rows,
    });
  } catch (err) {
    console.error('Error fetching admin daily submissions:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

