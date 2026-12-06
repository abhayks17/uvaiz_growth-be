import mongoose from 'mongoose';
import streamifier from 'streamifier';
import cloudinary, {
  optimizeCloudinaryImageUrl,
  optimizeCloudinaryVideoUrl,
  getCloudinaryVideoThumbnail,
  getCompressedUploadOptions,
} from '../config/cloudinary.js';
import PupaOrganization from '../models/PupaOrganization.js';
import PupaEmployee from '../models/PupaEmployee.js';
import GeneralClientHabitConfig, {
  DEFAULT_GENERAL_CATEGORIES,
  DEFAULT_GENERAL_TASKS,
} from '../models/GeneralClientHabitConfig.js';
import GeneralClientHabitLog from '../models/GeneralClientHabitLog.js';
import GeneralClientSpacePost from '../models/GeneralClientSpacePost.js';

const toYmd = (dateInput = new Date()) => {
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const addDaysToYmd = (ymd, offsetDays) => {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + offsetDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
};

const diffDaysYmd = (startYmd, endYmd) => {
  const [sy, sm, sd] = startYmd.split('-').map(Number);
  const [ey, em, ed] = endYmd.split('-').map(Number);
  const sUtc = Date.UTC(sy, (sm || 1) - 1, sd || 1);
  const eUtc = Date.UTC(ey, (em || 1) - 1, ed || 1);
  return Math.floor((eUtc - sUtc) / (1000 * 60 * 60 * 24));
};

const formatShortDate = (ymd) => {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' });
};

const slugifyKey = (label, prefix = 'item') => {
  const base = label
    .toString()
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return `${base || prefix}_${Date.now().toString(36).slice(-4)}`;
};

const round1 = (num) => Math.round(num * 10) / 10;

const isValidYmd = (val) => typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val);

const uploadSpaceMedia = (fileBuffer, folder = 'pupa_client_space', resourceType = 'image') => {
  return new Promise((resolve, reject) => {
    const uploadOptions = getCompressedUploadOptions(folder, resourceType);
    const uploadStream = cloudinary.uploader.upload_stream(uploadOptions, (error, result) => {
      if (error) return reject(error);
      resolve(result);
    });
    streamifier.createReadStream(fileBuffer).pipe(uploadStream);
  });
};

const extractSpaceMediaFromRequest = async (req) => {
  let imageUrl = (req.body.imageUrl || '').toString().trim();
  let videoUrl = (req.body.videoUrl || '').toString().trim();
  let videoType = 'none';

  const imgFile = req.files?.imageFile?.[0];
  const vidFile = req.files?.videoFile?.[0];

  if (imgFile?.buffer) {
    const uploaded = await uploadSpaceMedia(imgFile.buffer, 'pupa_client_space_images', 'image');
    imageUrl = optimizeCloudinaryImageUrl(uploaded.secure_url || uploaded.url || '');
  }

  if (vidFile?.buffer) {
    const uploaded = await uploadSpaceMedia(vidFile.buffer, 'pupa_client_space_videos', 'video');
    videoUrl = optimizeCloudinaryVideoUrl(uploaded.secure_url || uploaded.url || '');
    videoType = 'upload';
  } else if (videoUrl) {
    if (/youtube\.com|youtu\.be/i.test(videoUrl)) videoType = 'youtube';
    else if (/vimeo\.com/i.test(videoUrl)) videoType = 'vimeo';
    else videoType = 'external';
  }

  return { imageUrl, videoUrl, videoType };
};

const decorateSpacePostMedia = (post) => {
  if (!post) return post;
  const imageUrl = post.imageUrl ? optimizeCloudinaryImageUrl(post.imageUrl) : '';
  const videoUrl =
    post.videoUrl && (post.videoType === 'upload' || post.videoUrl.includes('cloudinary.com'))
      ? optimizeCloudinaryVideoUrl(post.videoUrl)
      : post.videoUrl || '';
  const videoThumbnailUrl =
    post.videoUrl && post.videoUrl.includes('cloudinary.com')
      ? getCloudinaryVideoThumbnail(post.videoUrl)
      : '';
  return { ...post, imageUrl, videoUrl, videoThumbnailUrl };
};

const mapToPlainObject = (val) => {
  if (!val) return {};
  if (val instanceof Map) {
    return Object.fromEntries(val.entries());
  }
  if (typeof val.toObject === 'function') {
    return val.toObject();
  }
  return { ...val };
};

const ensureClientConfig = async (employee) => {
  let config = await GeneralClientHabitConfig.findOne({ employeeId: employee._id });
  if (!config) {
    const startDate = toYmd(employee.createdAt || new Date());
    config = await GeneralClientHabitConfig.create({
      organizationId: employee.organizationId?._id || employee.organizationId,
      employeeId: employee._id,
      userId: employee.userId,
      startDate,
      cycleStartDate: startDate,
      categories: DEFAULT_GENERAL_CATEGORIES.map((c) => ({ ...c })),
      tasks: DEFAULT_GENERAL_TASKS.map((t) => ({ ...t })),
    });
  } else if (!config.startDate) {
    config.startDate = config.cycleStartDate || toYmd(employee.createdAt || new Date());
    await config.save();
  }
  return config;
};

const getOrgTaskLimits = async (organizationId) => {
  const org = await PupaOrganization.findById(organizationId)
    .select('dailyTaskProgram.generalTaskLimits')
    .lean();
  const raw = org?.dailyTaskProgram?.generalTaskLimits || {};
  const personal = Math.min(30, Math.max(2, Number(raw.personal) || 5));
  const professional = Math.min(30, Math.max(1, Number(raw.professional) || 5));
  return { personal, professional };
};

const buildTrackerReport = async (config, employee, { from = null, to = null } = {}) => {
  const todayDateStr = toYmd(new Date());
  const clientStartDate = isValidYmd(config.startDate)
    ? config.startDate
    : isValidYmd(config.cycleStartDate)
    ? config.cycleStartDate
    : toYmd(employee.createdAt || new Date());

  // Default window: up to 30 days ending today, clamped to client's startDate if newer than 30 days
  let toDate = isValidYmd(to) ? to : todayDateStr;
  let fromDate;
  if (isValidYmd(from)) {
    fromDate = from;
  } else {
    const thirtyDaysAgo = addDaysToYmd(toDate, -29);
    fromDate = clientStartDate > thirtyDaysAgo && clientStartDate <= toDate ? clientStartDate : thirtyDaysAgo;
  }

  // Ensure fromDate <= toDate and cap range to 180 days max for chart safety
  if (fromDate > toDate) {
    const tmp = fromDate;
    fromDate = toDate;
    toDate = tmp;
  }
  if (diffDaysYmd(fromDate, toDate) > 179) {
    fromDate = addDaysToYmd(toDate, -179);
  }

  const [logs, todayLogDoc, totalDaysSubmittedAllTime, taskLimits] = await Promise.all([
    GeneralClientHabitLog.find({
      employeeId: employee._id,
      dateStr: { $gte: fromDate, $lte: toDate },
    })
      .sort({ dateStr: 1 })
      .lean(),
    GeneralClientHabitLog.findOne({
      employeeId: employee._id,
      dateStr: todayDateStr,
    }).lean(),
    GeneralClientHabitLog.countDocuments({ employeeId: employee._id }),
    getOrgTaskLimits(employee.organizationId),
  ]);

  const logByDate = new Map();
  logs.forEach((l) => {
    logByDate.set(l.dateStr, l);
  });

  const sortedCategories = [...(config.categories || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const categoryByKey = new Map(sortedCategories.map((c) => [c.key, c]));
  const categoryOrderMap = new Map(sortedCategories.map((c, i) => [c.key, c.order ?? i]));
  const sortedTasks = [...(config.tasks || [])].sort((a, b) => {
    const ca = categoryOrderMap.get(a.categoryKey) ?? 999;
    const cb = categoryOrderMap.get(b.categoryKey) ?? 999;
    if (ca !== cb) return ca - cb;
    return (a.order ?? 0) - (b.order ?? 0);
  });

  const spanDays = diffDaysYmd(fromDate, toDate) + 1;
  const dateColumns = [];
  for (let i = 0; i < spanDays; i++) {
    const dateStr = addDaysToYmd(fromDate, i);
    const log = logByDate.get(dateStr);
    const dayNum = diffDaysYmd(clientStartDate, dateStr) + 1;
    dateColumns.push({
      dateStr,
      shortDate: formatShortDate(dateStr),
      dayNum: dayNum >= 1 ? dayNum : null,
      submitted: Boolean(log),
      taskScores: log ? mapToPlainObject(log.taskScores) : {},
      categoryAverages: log ? mapToPlainObject(log.categoryAverages) : {},
      overallScore: log ? log.overallScore : null,
      note: log?.note || '',
      submittedAt: log?.submittedAt || null,
    });
  }

  // Build individual Task Reports — one dedicated chart series for EVERY task
  const taskReports = sortedTasks
    .filter((task) => {
      if (!task.archived) return true;
      return logs.some((l) => {
        const scores = mapToPlainObject(l.taskScores);
        return scores[task.key] !== undefined && scores[task.key] !== null;
      });
    })
    .map((task) => {
      const cat = categoryByKey.get(task.categoryKey);
      let sum = 0;
      let count = 0;
      const dailySeries = dateColumns.map((col) => {
        const val = col.taskScores[task.key];
        const score = typeof val === 'number' && !Number.isNaN(val) ? val : null;
        if (score !== null) {
          sum += score;
          count += 1;
        }
        return {
          dateStr: col.dateStr,
          shortDate: col.shortDate,
          dayNum: col.dayNum,
          score,
        };
      });

      return {
        key: task.key,
        title: task.title,
        categoryKey: task.categoryKey,
        categoryName: cat?.name || task.categoryKey.toUpperCase(),
        categorySubtitle: cat?.subtitle || '',
        categoryColor: cat?.color || '#1B4332',
        isDefault: Boolean(task.isDefault),
        archived: Boolean(task.archived),
        average: count > 0 ? round1(sum / count) : null,
        daysLogged: count,
        dailySeries,
      };
    });

  // Build Category Summaries (for category filter pills & drawer balance overview)
  const categoryReports = sortedCategories
    .filter((cat) => {
      if (!cat.archived) return true;
      return taskReports.some((tr) => tr.categoryKey === cat.key);
    })
    .map((cat) => {
      const catTaskReports = taskReports.filter((tr) => tr.categoryKey === cat.key);
      let sumCat = 0;
      let countCat = 0;
      const dailySeries = dateColumns.map((col) => {
        let score = null;
        if (col.submitted) {
          if (col.categoryAverages[cat.key] !== undefined && col.categoryAverages[cat.key] !== null) {
            score = Number(col.categoryAverages[cat.key]);
          } else {
            const vals = catTaskReports
              .map((t) => col.taskScores[t.key])
              .filter((v) => typeof v === 'number' && !Number.isNaN(v));
            if (vals.length > 0) {
              score = round1(vals.reduce((a, b) => a + b, 0) / vals.length);
            }
          }
        }
        if (score !== null) {
          sumCat += score;
          countCat += 1;
        }
        return {
          dateStr: col.dateStr,
          shortDate: col.shortDate,
          dayNum: col.dayNum,
          score,
        };
      });

      return {
        key: cat.key,
        name: cat.name,
        subtitle: cat.subtitle || '',
        color: cat.color || '#2B3A67',
        isDefault: Boolean(cat.isDefault),
        archived: Boolean(cat.archived),
        average: countCat > 0 ? round1(sumCat / countCat) : null,
        daysLogged: countCat,
        dailySeries,
        tasks: catTaskReports,
      };
    });

  const submittedInRange = dateColumns.filter((d) => d.submitted && typeof d.overallScore === 'number');
  const overallAverage =
    submittedInRange.length > 0
      ? round1(submittedInRange.reduce((acc, d) => acc + d.overallScore, 0) / submittedInRange.length)
      : null;

  const todayLog = todayLogDoc
    ? {
        dateStr: todayLogDoc.dateStr,
        taskScores: mapToPlainObject(todayLogDoc.taskScores),
        categoryAverages: mapToPlainObject(todayLogDoc.categoryAverages),
        overallScore: todayLogDoc.overallScore,
        note: todayLogDoc.note || '',
        submittedAt: todayLogDoc.submittedAt,
      }
    : null;

  return {
    client: {
      _id: employee._id,
      firstName: employee.firstName,
      lastName: employee.lastName,
      fullName: `${employee.firstName} ${employee.lastName}`.trim(),
      email: employee.email,
      avatar: employee.avatar || null,
    },
    todayDateStr,
    isSubmittedToday: Boolean(todayLog),
    todayLog,
    startDate: clientStartDate,
    dateRange: {
      from: fromDate,
      to: toDate,
      totalDays: spanDays,
    },
    categories: sortedCategories.filter((c) => !c.archived),
    tasks: sortedTasks.filter((t) => !t.archived),
    taskLimits,
    dateColumns,
    categoryReports,
    taskReports,
    summary: {
      daysSubmitted: submittedInRange.length,
      totalDaysInRange: spanDays,
      totalDaysSubmittedAllTime,
      overallAverage,
      programDay: Math.max(1, diffDaysYmd(clientStartDate, todayDateStr) + 1),
    },
  };
};

// ============================================================
// CLIENT ENDPOINTS — CONTINUOUS DAILY HABIT TRACKER (1–10)
// ============================================================

export const getGeneralClientTracker = async (req, res) => {
  try {
    const employee = await PupaEmployee.findOne({ userId: req.user._id }).lean();
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Client profile not found.' });
    }

    const config = await ensureClientConfig(employee);
    const report = await buildTrackerReport(config, employee, {
      from: req.query.from,
      to: req.query.to,
    });

    return res.json({ success: true, report });
  } catch (err) {
    console.error('Error fetching general client tracker:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

export const updateGeneralClientConfig = async (req, res) => {
  try {
    const employee = await PupaEmployee.findOne({ userId: req.user._id }).lean();
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Client profile not found.' });
    }

    const config = await ensureClientConfig(employee);
    const {
      startDate,
      cycleStartDate,
      addCategory,
      updateCategory,
      removeCategoryKey,
      addTask,
      removeTaskKey,
      renameTask,
      from,
      to,
    } = req.body;

    const newStart = startDate || cycleStartDate;
    if (isValidYmd(newStart)) {
      config.startDate = newStart;
      config.cycleStartDate = newStart;
    }

    if (addCategory && addCategory.name && addCategory.name.trim()) {
      return res.status(403).json({
        success: false,
        message: 'Creating custom categories is currently disabled.',
      });
    }

    if (updateCategory && updateCategory.key) {
      const cat = config.categories.find((c) => c.key === updateCategory.key);
      if (cat) {
        if (updateCategory.name && updateCategory.name.trim()) {
          cat.name = updateCategory.name.trim().toUpperCase();
        }
        if (updateCategory.subtitle !== undefined) {
          cat.subtitle = updateCategory.subtitle.toString().trim();
        }
        if (updateCategory.color && updateCategory.color.trim()) {
          cat.color = updateCategory.color.trim();
        }
      }
    }

    if (removeCategoryKey) {
      const cat = config.categories.find((c) => c.key === removeCategoryKey);
      if (cat && !cat.isDefault) {
        cat.archived = true;
        config.tasks.forEach((t) => {
          if (t.categoryKey === removeCategoryKey) {
            t.archived = true;
          }
        });
      }
    }

    if (addTask && addTask.categoryKey && addTask.title && addTask.title.trim()) {
      const cat = config.categories.find((c) => c.key === addTask.categoryKey && !c.archived);
      if (!cat) {
        return res.status(400).json({ success: false, message: 'Selected category does not exist.' });
      }
      const limits = await getOrgTaskLimits(employee.organizationId);
      const maxForDomain =
        addTask.categoryKey === 'personal'
          ? limits.personal
          : addTask.categoryKey === 'professional'
            ? limits.professional
            : 5;

      const taskTitle = addTask.title.trim().toUpperCase();
      const catTaskCount = config.tasks.filter(
        (t) => t.categoryKey === addTask.categoryKey && !t.archived
      ).length;

      if (catTaskCount >= maxForDomain) {
        return res.status(400).json({
          success: false,
          message: `Maximum ${maxForDomain} tasks allowed in ${cat.name}. Remove a task first to add another.`,
        });
      }

      config.tasks.push({
        key: slugifyKey(taskTitle, 'task'),
        categoryKey: addTask.categoryKey,
        title: taskTitle,
        isDefault: false,
        order: catTaskCount,
        archived: false,
      });
    }

    if (renameTask && renameTask.key && renameTask.title && renameTask.title.trim()) {
      const task = config.tasks.find((t) => t.key === renameTask.key);
      if (task) {
        task.title = renameTask.title.trim().toUpperCase();
      }
    }

    if (removeTaskKey) {
      const task = config.tasks.find((t) => t.key === removeTaskKey);
      if (task && !task.isDefault) {
        task.archived = true;
      }
    }

    await config.save();
    const report = await buildTrackerReport(config, employee, { from, to });

    return res.json({ success: true, message: 'Habit tracker updated.', report });
  } catch (err) {
    console.error('Error updating general client tracker config:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

export const submitGeneralDailyLog = async (req, res) => {
  try {
    const employee = await PupaEmployee.findOne({ userId: req.user._id });
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Client profile not found.' });
    }

    const config = await ensureClientConfig(employee);
    const todayDateStr = toYmd(new Date());
    const dateStr = isValidYmd(req.body.dateStr) ? req.body.dateStr : todayDateStr;

    const rawScores = req.body.taskScores || {};
    const activeTasks = (config.tasks || []).filter((t) => !t.archived);
    if (activeTasks.length === 0) {
      return res.status(400).json({ success: false, message: 'No active tasks configured.' });
    }

    // Strict validation: EVERY active task must have an integer score from 1 to 10
    const missingTasks = [];
    const validatedScores = {};

    for (const task of activeTasks) {
      const rawVal = rawScores[task.key];
      const num = Number(rawVal);
      if (rawVal === undefined || rawVal === null || rawVal === '' || !Number.isInteger(num) || num < 1 || num > 10) {
        missingTasks.push({ key: task.key, title: task.title });
      } else {
        validatedScores[task.key] = num;
      }
    }

    if (missingTasks.length > 0) {
      return res.status(400).json({
        success: false,
        message: `Please score every active task from 1 to 10 before submitting (${missingTasks.length} remaining).`,
        missingTasks,
      });
    }

    const categoryAverages = {};
    const activeCategories = (config.categories || []).filter((c) => !c.archived);
    for (const cat of activeCategories) {
      const catTasks = activeTasks.filter((t) => t.categoryKey === cat.key);
      if (catTasks.length > 0) {
        const sum = catTasks.reduce((acc, t) => acc + validatedScores[t.key], 0);
        categoryAverages[cat.key] = round1(sum / catTasks.length);
      }
    }

    const allScoreValues = Object.values(validatedScores);
    const overallScore = round1(
      allScoreValues.reduce((acc, v) => acc + v, 0) / allScoreValues.length
    );

    const startDate = config.startDate || config.cycleStartDate || toYmd(employee.createdAt || new Date());
    const dayNumber = Math.max(1, diffDaysYmd(startDate, dateStr) + 1);

    await GeneralClientHabitLog.findOneAndUpdate(
      { employeeId: employee._id, dateStr },
      {
        $set: {
          organizationId: employee.organizationId,
          userId: req.user._id,
          cycleStartDate: startDate,
          dayNumber,
          taskScores: validatedScores,
          categoryAverages,
          overallScore,
          note: (req.body.note || '').toString().trim(),
          submittedAt: new Date(),
        },
      },
      { upsert: true, new: true }
    );

    const totalDaysSubmitted = await GeneralClientHabitLog.countDocuments({ employeeId: employee._id });
    employee.streak = {
      ...(employee.streak?.toObject ? employee.streak.toObject() : employee.streak || {}),
      totalDaysSubmitted,
      lastActiveDate: dateStr,
    };
    await employee.save();

    const report = await buildTrackerReport(config, employee.toObject(), {
      from: req.body.from,
      to: req.body.to,
    });

    return res.json({
      success: true,
      message: `Daily tasks submitted for ${dateStr}! Average score: ${overallScore}/10.`,
      report,
    });
  } catch (err) {
    console.error('Error submitting general client daily log:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ============================================================
// CLIENT ENDPOINTS — PRIVATE CLIENT SPACE (ADMIN ↔ CLIENT)
// ============================================================

export const getClientSpaceForClient = async (req, res) => {
  try {
    const employee = await PupaEmployee.findOne({ userId: req.user._id }).lean();
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Client profile not found.' });
    }

    const posts = await GeneralClientSpacePost.find({
      organizationId: employee.organizationId,
      $or: [{ employeeId: employee._id }, { isBroadcast: true }],
    })
      .sort({ pinned: -1, createdAt: -1 })
      .lean();

    return res.json({ success: true, posts: posts.map(decorateSpacePostMedia) });
  } catch (err) {
    console.error('Error loading client space:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

export const createClientSpacePostAsClient = async (req, res) => {
  try {
    const employee = await PupaEmployee.findOne({ userId: req.user._id }).lean();
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Client profile not found.' });
    }

    const content = (req.body.content || '').toString().trim();
    const { imageUrl, videoUrl, videoType } = await extractSpaceMediaFromRequest(req);

    if (!content && !imageUrl && !videoUrl) {
      return res.status(400).json({ success: false, message: 'Please enter a message or attach a photo/video.' });
    }

    const validCategories = ['notice', 'update', 'resource', 'question', 'milestone'];
    const category = validCategories.includes(req.body.category) ? req.body.category : 'update';

    const post = await GeneralClientSpacePost.create({
      organizationId: employee.organizationId,
      employeeId: employee._id,
      isBroadcast: false,
      authorRole: 'employee',
      authorUserId: req.user._id,
      authorName: `${employee.firstName} ${employee.lastName}`.trim(),
      category,
      title: (req.body.title || '').toString().trim(),
      content,
      linkUrl: (req.body.linkUrl || '').toString().trim(),
      imageUrl,
      videoUrl,
      videoType,
      pinned: false,
    });

    return res.status(201).json({ success: true, post });
  } catch (err) {
    console.error('Error creating client space post:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

export const commentClientSpaceAsClient = async (req, res) => {
  try {
    const employee = await PupaEmployee.findOne({ userId: req.user._id }).lean();
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Client profile not found.' });
    }

    const text = (req.body.text || '').toString().trim();
    if (!text) {
      return res.status(400).json({ success: false, message: 'Reply text is required.' });
    }

    const post = await GeneralClientSpacePost.findById(req.params.postId);
    if (!post) {
      return res.status(404).json({ success: false, message: 'Post not found.' });
    }

    const belongsToClient =
      post.organizationId.toString() === employee.organizationId.toString() &&
      (post.isBroadcast || (post.employeeId && post.employeeId.toString() === employee._id.toString()));

    if (!belongsToClient) {
      return res.status(403).json({ success: false, message: 'Not authorized to comment on this post.' });
    }

    post.comments.push({
      authorUserId: req.user._id,
      authorRole: 'employee',
      authorName: `${employee.firstName} ${employee.lastName}`.trim(),
      text,
      createdAt: new Date(),
    });
    await post.save();

    return res.json({ success: true, post });
  } catch (err) {
    console.error('Error commenting in client space:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

export const deleteClientSpacePostAsClient = async (req, res) => {
  try {
    const post = await GeneralClientSpacePost.findById(req.params.postId);
    if (!post) {
      return res.status(404).json({ success: false, message: 'Post not found.' });
    }

    const isOwner = post.authorUserId && post.authorUserId.toString() === req.user._id.toString();
    if (!isOwner && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'You can only delete your own posts.' });
    }

    await post.deleteOne();
    return res.json({ success: true, message: 'Post deleted.' });
  } catch (err) {
    console.error('Error deleting client space post:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ============================================================
// ADMIN ENDPOINTS — CLIENT SELECTOR, START DATE, GROWTH & SPACE
// ============================================================

export const getAdminGeneralClients = async (req, res) => {
  try {
    const { orgId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(orgId)) {
      return res.status(400).json({ success: false, message: 'Invalid organization ID.' });
    }

    const org = await PupaOrganization.findById(orgId).lean();
    if (!org) {
      return res.status(404).json({ success: false, message: 'Organization not found.' });
    }

    const clients = await PupaEmployee.find({ organizationId: orgId })
      .populate('userId', 'email isDisabled')
      .sort({ createdAt: -1 })
      .lean();

    const clientIds = clients.map((c) => c._id);

    const [configs, spaceAgg, broadcastCount] = await Promise.all([
      GeneralClientHabitConfig.find({ employeeId: { $in: clientIds } }).lean(),
      GeneralClientSpacePost.aggregate([
        { $match: { organizationId: new mongoose.Types.ObjectId(orgId), isBroadcast: false, employeeId: { $in: clientIds } } },
        {
          $group: {
            _id: '$employeeId',
            postCount: { $sum: 1 },
            lastPostAt: { $max: '$createdAt' },
          },
        },
      ]),
      GeneralClientSpacePost.countDocuments({ organizationId: orgId, isBroadcast: true }),
    ]);

    const configByEmp = new Map(configs.map((cfg) => [cfg.employeeId.toString(), cfg]));
    const spaceByEmp = new Map(spaceAgg.map((s) => [s._id.toString(), s]));
    const todayDateStr = toYmd(new Date());
    const thirtyDaysAgo = addDaysToYmd(todayDateStr, -29);

    const enrichedClients = await Promise.all(
      clients.map(async (client) => {
        const cfg = configByEmp.get(client._id.toString());
        const startDate = cfg?.startDate || cfg?.cycleStartDate || toYmd(client.createdAt || new Date());
        const fromDefault = startDate > thirtyDaysAgo && startDate <= todayDateStr ? startDate : thirtyDaysAgo;

        const [recentLogs, totalLogsCount] = await Promise.all([
          GeneralClientHabitLog.find({
            employeeId: client._id,
            dateStr: { $gte: fromDefault, $lte: todayDateStr },
          })
            .select('dateStr overallScore submittedAt')
            .lean(),
          GeneralClientHabitLog.countDocuments({ employeeId: client._id }),
        ]);

        const validScores = recentLogs
          .map((l) => l.overallScore)
          .filter((v) => typeof v === 'number' && !Number.isNaN(v));
        const overallAverage =
          validScores.length > 0
            ? round1(validScores.reduce((a, b) => a + b, 0) / validScores.length)
            : null;

        const lastSubmittedAt =
          recentLogs.length > 0
            ? recentLogs.reduce((latest, l) => (!latest || l.submittedAt > latest ? l.submittedAt : latest), null)
            : null;

        const spaceInfo = spaceByEmp.get(client._id.toString());

        return {
          _id: client._id,
          firstName: client.firstName,
          lastName: client.lastName,
          fullName: `${client.firstName} ${client.lastName}`.trim(),
          email: client.email,
          phone: client.phone || '',
          avatar: client.avatar || null,
          isDisabled: Boolean(client.userId?.isDisabled),
          createdAt: client.createdAt,
          startDate,
          daysSubmitted: totalLogsCount,
          recentDaysSubmitted: recentLogs.length,
          overallAverage,
          lastSubmittedAt,
          spacePostCount: spaceInfo?.postCount || 0,
          lastSpaceActivityAt: spaceInfo?.lastPostAt || null,
        };
      })
    );

    const taskLimits = await getOrgTaskLimits(orgId);

    return res.json({
      success: true,
      organization: org,
      taskLimits,
      broadcastCount,
      clients: enrichedClients,
    });
  } catch (err) {
    console.error('Error fetching admin general clients:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

export const getAdminClientTracker = async (req, res) => {
  try {
    const { orgId, employeeId } = req.params;
    const employee = await PupaEmployee.findOne({ _id: employeeId, organizationId: orgId }).lean();
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Client not found in this organization.' });
    }

    const config = await ensureClientConfig(employee);
    const report = await buildTrackerReport(config, employee, {
      from: req.query.from,
      to: req.query.to,
    });

    return res.json({ success: true, report });
  } catch (err) {
    console.error('Error fetching admin client tracker:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

export const updateAdminClientStartDate = async (req, res) => {
  try {
    const { orgId, employeeId } = req.params;
    const { startDate, from, to } = req.body;

    if (!isValidYmd(startDate)) {
      return res.status(400).json({ success: false, message: 'Valid startDate (YYYY-MM-DD) is required.' });
    }

    const employee = await PupaEmployee.findOne({ _id: employeeId, organizationId: orgId }).lean();
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Client not found in this organization.' });
    }

    const config = await ensureClientConfig(employee);
    config.startDate = startDate;
    config.cycleStartDate = startDate;
    await config.save();

    const report = await buildTrackerReport(config, employee, { from, to });
    return res.json({ success: true, message: 'Client start date updated.', report });
  } catch (err) {
    console.error('Error updating client start date:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

export const getAdminClientSpace = async (req, res) => {
  try {
    const { orgId, employeeId } = req.params;

    let query;
    if (employeeId === 'broadcast') {
      query = { organizationId: orgId, isBroadcast: true };
    } else {
      query = {
        organizationId: orgId,
        $or: [{ employeeId }, { isBroadcast: true }],
      };
    }

    const posts = await GeneralClientSpacePost.find(query)
      .sort({ pinned: -1, createdAt: -1 })
      .lean();

    return res.json({ success: true, posts: posts.map(decorateSpacePostMedia) });
  } catch (err) {
    console.error('Error loading admin client space:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

export const createAdminClientSpacePost = async (req, res) => {
  try {
    const { orgId, employeeId } = req.params;
    const content = (req.body.content || '').toString().trim();
    const { imageUrl, videoUrl, videoType } = await extractSpaceMediaFromRequest(req);

    if (!content && !imageUrl && !videoUrl) {
      return res.status(400).json({ success: false, message: 'Please enter a message or attach a photo/video.' });
    }

    const isBroadcast =
      employeeId === 'broadcast' ||
      req.body.isBroadcast === true ||
      req.body.isBroadcast === 'true';
    if (!isBroadcast) {
      const emp = await PupaEmployee.findOne({ _id: employeeId, organizationId: orgId }).lean();
      if (!emp) {
        return res.status(404).json({ success: false, message: 'Selected client not found.' });
      }
    }

    const validCategories = ['notice', 'update', 'resource', 'question', 'milestone'];
    const category = validCategories.includes(req.body.category)
      ? req.body.category
      : isBroadcast
      ? 'notice'
      : 'update';

    const chosenAuthorName = (req.body.authorName || '').toString().trim() || req.user.name || 'Admin';
    const chosenAuthorTitle = (req.body.authorTitle || '').toString().trim();
    const chosenAuthorAvatar = (req.body.authorAvatar || '').toString().trim();

    const post = await GeneralClientSpacePost.create({
      organizationId: orgId,
      employeeId: isBroadcast ? null : employeeId,
      isBroadcast,
      authorRole: req.user.role === 'faculty' ? 'faculty' : 'admin',
      authorUserId: req.user._id,
      authorName: chosenAuthorName,
      authorTitle: chosenAuthorTitle,
      authorAvatar: chosenAuthorAvatar,
      category,
      title: (req.body.title || '').toString().trim(),
      content,
      linkUrl: (req.body.linkUrl || '').toString().trim(),
      imageUrl,
      videoUrl,
      videoType,
      pinned: req.body.pinned === true || req.body.pinned === 'true',
    });

    return res.status(201).json({ success: true, post });
  } catch (err) {
    console.error('Error creating admin client space post:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

export const commentAdminClientSpace = async (req, res) => {
  try {
    const { orgId, postId } = req.params;
    const text = (req.body.text || '').toString().trim();
    if (!text) {
      return res.status(400).json({ success: false, message: 'Comment text is required.' });
    }

    const post = await GeneralClientSpacePost.findOne({ _id: postId, organizationId: orgId });
    if (!post) {
      return res.status(404).json({ success: false, message: 'Post not found.' });
    }

    const chosenAuthorName = (req.body.authorName || '').toString().trim() || req.user.name || 'Admin';
    const chosenAuthorTitle = (req.body.authorTitle || '').toString().trim();
    const chosenAuthorAvatar = (req.body.authorAvatar || '').toString().trim();

    post.comments.push({
      authorUserId: req.user._id,
      authorRole: req.user.role === 'faculty' ? 'faculty' : 'admin',
      authorName: chosenAuthorName,
      authorTitle: chosenAuthorTitle,
      authorAvatar: chosenAuthorAvatar,
      text,
      createdAt: new Date(),
    });
    await post.save();

    return res.json({ success: true, post });
  } catch (err) {
    console.error('Error commenting on client space post:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

export const toggleAdminClientSpacePin = async (req, res) => {
  try {
    const { orgId, postId } = req.params;
    const post = await GeneralClientSpacePost.findOne({ _id: postId, organizationId: orgId });
    if (!post) {
      return res.status(404).json({ success: false, message: 'Post not found.' });
    }

    post.pinned = !post.pinned;
    await post.save();

    return res.json({ success: true, post });
  } catch (err) {
    console.error('Error toggling pin on client space post:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

export const deleteAdminClientSpacePost = async (req, res) => {
  try {
    const { orgId, postId } = req.params;
    const deleted = await GeneralClientSpacePost.findOneAndDelete({ _id: postId, organizationId: orgId });
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Post not found.' });
    }
    return res.json({ success: true, message: 'Post deleted.' });
  } catch (err) {
    console.error('Error deleting admin client space post:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

export const getAdminGeneralDailyTaskSettings = async (req, res) => {
  try {
    const { orgId } = req.params;
    const taskLimits = await getOrgTaskLimits(orgId);
    return res.json({ success: true, taskLimits });
  } catch (err) {
    console.error('Error fetching general daily task settings:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

export const updateAdminGeneralDailyTaskSettings = async (req, res) => {
  try {
    const { orgId } = req.params;
    const rawPersonal = Number(req.body.personal);
    const rawProfessional = Number(req.body.professional);

    if (!Number.isFinite(rawPersonal) || rawPersonal < 2 || rawPersonal > 30) {
      return res.status(400).json({
        success: false,
        message: 'Personal max tasks must be between 2 and 30 (READ and HEALTH are always included).',
      });
    }
    if (!Number.isFinite(rawProfessional) || rawProfessional < 1 || rawProfessional > 30) {
      return res.status(400).json({
        success: false,
        message: 'Professional max tasks must be between 1 and 30.',
      });
    }

    const personal = Math.round(rawPersonal);
    const professional = Math.round(rawProfessional);

    const org = await PupaOrganization.findByIdAndUpdate(
      orgId,
      {
        $set: {
          'dailyTaskProgram.generalTaskLimits.personal': personal,
          'dailyTaskProgram.generalTaskLimits.professional': professional,
        },
      },
      { new: true }
    ).lean();

    if (!org) {
      return res.status(404).json({ success: false, message: 'Organisation not found.' });
    }

    return res.json({
      success: true,
      message: 'Daily task limits updated.',
      taskLimits: { personal, professional },
    });
  } catch (err) {
    console.error('Error updating general daily task settings:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};
