import PupaEmployee from '../models/PupaEmployee.js';
import PupaEvaluationConfig from '../models/PupaEvaluationConfig.js';
import PupaEvaluationSubmission from '../models/PupaEvaluationSubmission.js';
import PupaOrganization from '../models/PupaOrganization.js';
import User from '../models/User.js';
import { wheelOfLifeDimensions, wheelOfLifeQuestions } from '../data/qns.js';
import bcrypt from 'bcryptjs';
import cloudinary from '../config/cloudinary.js';
import streamifier from 'streamifier';

const MONTH_KEY_REGEX = /^\d{4}-\d{2}$/;
const getCurrentMonthKey = () => new Date().toISOString().slice(0, 7);

const uploadAvatarToCloudinary = (fileBuffer, folder = 'pupa_avatars') => {
  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder,
        resource_type: 'image',
        transformation: [{ width: 300, height: 300, crop: 'fill', gravity: 'face' }],
      },
      (error, result) => {
        if (error) return reject(error);
        resolve(result);
      }
    );
    streamifier.createReadStream(fileBuffer).pipe(uploadStream);
  });
};

export const getEmployeeStatus = async (req, res) => {
  try {
    const employee = await PupaEmployee.findOne({ userId: req.user._id })
      .populate('organizationId', 'name code industry organizationType logo programStartDate tierStartDates dailyTaskProgram createdAt')
      .lean();

    if (!employee) {
      return res.status(404).json({
        success: false,
        message: 'Employee profile not found. Please contact your organization administrator.',
      });
    }

    const isGeneralOrg = employee.organizationId?.organizationType === 'general_clients';
    const config = await PupaEvaluationConfig.findOne({ organizationId: employee.organizationId._id }).lean();
    const submissions = await PupaEvaluationSubmission.find({ employeeId: employee._id }).lean();

    if (isGeneralOrg) {
      const empIdStr = String(employee._id);
      const validSubs = submissions.filter((s) => s.phase === 'pre' || s.phase === 'post');
      const monthlySubmissions = {};
      const allSubmissions = [];

      validSubs.forEach((sub) => {
        const subMonth =
          sub.month && MONTH_KEY_REGEX.test(sub.month)
            ? sub.month
            : (sub.submittedAt ? new Date(sub.submittedAt).toISOString().slice(0, 7) : getCurrentMonthKey());
        if (!monthlySubmissions[subMonth]) {
          monthlySubmissions[subMonth] = { pre: null, post: null };
        }
        const normalized = { ...sub, month: subMonth };
        monthlySubmissions[subMonth][sub.phase] = normalized;
        allSubmissions.push(normalized);
      });

      allSubmissions.sort((a, b) => {
        if (a.month !== b.month) return a.month.localeCompare(b.month);
        if (a.phase === b.phase) return 0;
        return a.phase === 'pre' ? -1 : 1;
      });

      const cycleMap = {};
      (config?.monthlyCycles || []).forEach((c) => {
        if (!c?.month || !MONTH_KEY_REGEX.test(c.month)) return;
        const preUnlockedIds = (c.preUnlockedEmployees || []).map((id) => String(id));
        const postUnlockedIds = (c.postUnlockedEmployees || []).map((id) => String(id));
        const preUnlocked = Boolean(c.prePublished) || preUnlockedIds.includes(empIdStr);
        const postUnlocked = Boolean(c.postPublished) || postUnlockedIds.includes(empIdStr);
        cycleMap[c.month] = {
          month: c.month,
          prePublished: Boolean(c.prePublished),
          postPublished: Boolean(c.postPublished),
          preUnlocked,
          postUnlocked,
        };
      });

      // Legacy fallback if no monthlyCycles configured yet
      if ((!config?.monthlyCycles || config.monthlyCycles.length === 0) && config) {
        const legacyPre = (config.preUnlockedEmployees || []).map((id) => String(id)).includes(empIdStr);
        const legacyPost = (config.postUnlockedEmployees || []).map((id) => String(id)).includes(empIdStr);
        if (legacyPre || legacyPost) {
          const curM = getCurrentMonthKey();
          cycleMap[curM] = {
            month: curM,
            prePublished: false,
            postPublished: false,
            preUnlocked: legacyPre,
            postUnlocked: legacyPost,
          };
        }
      }

      const monthSet = new Set(Object.keys(monthlySubmissions));
      Object.values(cycleMap).forEach((c) => {
        if (c.preUnlocked || c.postUnlocked) {
          monthSet.add(c.month);
        }
      });

      const availableMonths = Array.from(monthSet).sort().reverse();
      const monthlyCycles = availableMonths.map((m) => {
        const c = cycleMap[m] || {
          month: m,
          prePublished: false,
          postPublished: false,
          preUnlocked: false,
          postUnlocked: false,
        };
        const subsForM = monthlySubmissions[m] || { pre: null, post: null };
        return {
          ...c,
          preSubmitted: !!subsForM.pre,
          postSubmitted: !!subsForM.post,
        };
      });

      const openPendingCycle = monthlyCycles.find(
        (c) => (c.preUnlocked && !c.preSubmitted) || (c.postUnlocked && c.preSubmitted && !c.postSubmitted)
      );
      const activeMonth = openPendingCycle?.month || availableMonths[0] || getCurrentMonthKey();
      const activeMonthSubs = monthlySubmissions[activeMonth] || { pre: null, post: null };

      return res.json({
        success: true,
        employee,
        organization: employee.organizationId,
        config: config || {
          prePublished: false,
          preTargetRoles: ['All'],
          midPublished: false,
          midTargetRoles: ['All'],
          postPublished: false,
          postTargetRoles: ['All'],
          monthlyCycles: [],
        },
        submissions: {
          pre: activeMonthSubs.pre,
          mid: null,
          post: activeMonthSubs.post,
        },
        monthlySubmissions,
        allSubmissions,
        monthlyCycles,
        availableMonths,
        activeMonth,
        hasPreAssessment: validSubs.some((s) => s.phase === 'pre'),
      });
    }

    // Corporate organization flow (unchanged)
    const submissionMap = {
      pre: submissions.find((s) => s.phase === 'pre') || null,
      mid: submissions.find((s) => s.phase === 'mid') || null,
      post: submissions.find((s) => s.phase === 'post') || null,
    };

    res.json({
      success: true,
      employee,
      organization: employee.organizationId,
      config: config || {
        prePublished: false,
        preTargetRoles: ['All'],
        midPublished: false,
        midTargetRoles: ['All'],
        postPublished: false,
        postTargetRoles: ['All'],
      },
      submissions: submissionMap,
      hasPreAssessment: !!submissionMap.pre,
    });
  } catch (err) {
    console.error('Error fetching employee status:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

export const submitEvaluation = async (req, res) => {
  try {
    const { phase, month, answers, dimensionScores } = req.body;

    if (!phase || !['pre', 'mid', 'post'].includes(phase)) {
      return res.status(400).json({ success: false, message: 'Valid phase (pre, mid, or post) is required.' });
    }
    if (!answers || typeof answers !== 'object') {
      return res.status(400).json({ success: false, message: 'Answers payload is required.' });
    }

    const employee = await PupaEmployee.findOne({ userId: req.user._id });
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Employee profile not found.' });
    }

    const org = await PupaOrganization.findById(employee.organizationId)
      .select('organizationType')
      .lean();
    const isGeneralOrg = org?.organizationType === 'general_clients';

    if (isGeneralOrg && phase === 'mid') {
      return res.status(400).json({
        success: false,
        message: 'Mid-Evaluation is disabled for this programme. Only Pre and Post evaluations are available.',
      });
    }

    const targetMonth = isGeneralOrg
      ? (month && MONTH_KEY_REGEX.test(String(month).trim()) ? String(month).trim() : getCurrentMonthKey())
      : '';

    // 1. Prevent re-submission: check if already submitted
    const existingSubmission = await PupaEvaluationSubmission.findOne({
      employeeId: employee._id,
      phase,
      month: targetMonth,
    });
    if (existingSubmission) {
      return res.status(400).json({
        success: false,
        message: isGeneralOrg
          ? `You have already submitted the ${phase.toUpperCase()} evaluation for ${targetMonth}.`
          : `You have already submitted the ${phase.toUpperCase()} evaluation.`,
        alreadySubmitted: true,
      });
    }

    // 2. Check evaluation configuration: must be published & eligible
    const config = await PupaEvaluationConfig.findOne({ organizationId: employee.organizationId });
    if (!config) {
      return res.status(403).json({
        success: false,
        message: 'Evaluation configuration not found. Please contact your administrator.',
      });
    }

    if (isGeneralOrg) {
      const cycle = (config.monthlyCycles || []).find((c) => c.month === targetMonth);
      const cycleUnlockedIds = (cycle?.[`${phase}UnlockedEmployees`] || []).map((id) => String(id));
      const isUnlockedInCycle = Boolean(cycle?.[`${phase}Published`]) || cycleUnlockedIds.includes(String(employee._id));

      const legacyUnlocked =
        (!config.monthlyCycles || config.monthlyCycles.length === 0) &&
        (config[`${phase}UnlockedEmployees`] || []).map((id) => String(id)).includes(String(employee._id));

      if (!isUnlockedInCycle && !legacyUnlocked) {
        return res.status(403).json({
          success: false,
          message: `The ${phase.toUpperCase()} evaluation for ${targetMonth} is currently locked for your account. Please ask your coach to unlock it.`,
        });
      }
    } else {
      const isPublished = Boolean(config[`${phase}Published`]);
      if (!isPublished) {
        return res.status(403).json({
          success: false,
          message: `The ${phase.toUpperCase()} evaluation is currently unpublished (draft mode). Submissions are not open.`,
        });
      }

      const targetRoles = (config[`${phase}TargetRoles`] || ['All']).map((r) => r.toLowerCase().trim());
      const empDivision = (employee.division || '').toLowerCase().trim();
      const isRoleEligible = targetRoles.includes('all') || targetRoles.includes(empDivision);
      if (!isRoleEligible) {
        return res.status(403).json({
          success: false,
          message: `The ${phase.toUpperCase()} evaluation is not open for ${employee.division}.`,
        });
      }
    }

    // 3. Prerequisite assessments
    if (phase === 'mid' || phase === 'post') {
      const preSub = await PupaEvaluationSubmission.findOne({
        employeeId: employee._id,
        phase: 'pre',
        month: targetMonth,
      });
      if (!preSub) {
        return res.status(400).json({
          success: false,
          message: isGeneralOrg
            ? `You must complete the ${targetMonth} Pre-Assessment first.`
            : 'You must complete the Pre-Assessment first.',
        });
      }
    }
    if (phase === 'post' && !isGeneralOrg) {
      const midSub = await PupaEvaluationSubmission.findOne({
        employeeId: employee._id,
        phase: 'mid',
        month: '',
      });
      if (!midSub) {
        return res.status(400).json({
          success: false,
          message: 'You must complete the Mid-Assessment before submitting the Post-Assessment.',
        });
      }
    }

    // Dimension calculations: use passed dimensionScores or sum answers for each dimension
    const dimensions = {};
    Object.keys(wheelOfLifeDimensions).forEach((dimKey) => {
      if (dimensionScores && dimensionScores[dimKey] !== undefined) {
        dimensions[dimKey] = Number(dimensionScores[dimKey]);
      } else if (answers) {
        const dimQs = wheelOfLifeQuestions.filter((q) => q.dimension === dimKey);
        const sum = dimQs.reduce((acc, q) => acc + (answers[q.id] !== undefined ? Number(answers[q.id]) : 0), 0);
        dimensions[dimKey] = Math.min(10, Math.max(0, sum));
      } else {
        dimensions[dimKey] = 0;
      }
    });

    const dimensionValues = Object.values(dimensions);
    const totalAverage =
      dimensionValues.length > 0
        ? Number((dimensionValues.reduce((a, b) => a + b, 0) / dimensionValues.length).toFixed(1))
        : 0;

    // Create submission record
    const submission = await PupaEvaluationSubmission.create({
      employeeId: employee._id,
      userId: req.user._id,
      organizationId: employee.organizationId,
      division: employee.division,
      phase,
      month: targetMonth,
      answers,
      dimensions,
      totalAverage,
      submittedAt: new Date(),
    });

    // If pre-assessment submitted, update onboarding status
    if (phase === 'pre') {
      await PupaEmployee.findByIdAndUpdate(employee._id, {
        'onboardingStatus.preAssessmentCompleted': true,
      });
    }

    res.json({
      success: true,
      message: `${phase.toUpperCase()} evaluation submitted successfully!`,
      submission,
    });
  } catch (err) {
    console.error('Error submitting evaluation:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

export const changeEmployeeSelfPassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ success: false, message: 'New password must be at least 6 characters long.' });
    }

    const user = await User.findById(req.user._id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    if (currentPassword) {
      const isMatch = await bcrypt.compare(currentPassword, user.password);
      if (!isMatch) {
        return res.status(400).json({ success: false, message: 'Current password does not match.' });
      }
    }

    user.password = newPassword;
    await user.save();

    res.json({ success: true, message: 'Password updated successfully.' });
  } catch (err) {
    console.error('Error changing employee password:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * Update employee profile (name, phone, and optional avatar image)
 */
export const updateEmployeeProfile = async (req, res) => {
  try {
    const { firstName, lastName, phone, avatarUrl } = req.body;
    const employee = await PupaEmployee.findOne({ userId: req.user._id });
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Employee profile not found.' });
    }

    let finalAvatar = employee.avatar;

    // Check if an image file was uploaded via multer
    if (req.file) {
      const uploadRes = await uploadAvatarToCloudinary(req.file.buffer);
      finalAvatar = uploadRes.secure_url || uploadRes.url;
    } else if (avatarUrl !== undefined) {
      finalAvatar = avatarUrl;
    }

    if (firstName) employee.firstName = firstName.trim();
    if (lastName) employee.lastName = lastName.trim();
    if (phone) employee.phone = phone.trim();
    if (finalAvatar !== undefined) employee.avatar = finalAvatar;

    await employee.save();

    // Also sync User model name
    const user = await User.findById(req.user._id);
    if (user) {
      user.name = `${employee.firstName} ${employee.lastName}`.trim();
      await user.save();
    }

    res.json({
      success: true,
      message: 'Profile updated successfully!',
      employee,
    });
  } catch (err) {
    console.error('Error updating employee profile:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};
