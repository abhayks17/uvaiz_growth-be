import 'dotenv/config';
import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import User from '../models/User.js';
import PupaOrganization from '../models/PupaOrganization.js';
import PupaEmployee from '../models/PupaEmployee.js';
import GeneralClientHabitConfig, {
  DEFAULT_GENERAL_CATEGORIES,
  DEFAULT_GENERAL_TASKS,
} from '../models/GeneralClientHabitConfig.js';
import GeneralClientHabitLog from '../models/GeneralClientHabitLog.js';
import GeneralClientSpacePost from '../models/GeneralClientSpacePost.js';
import PupaEvaluationConfig from '../models/PupaEvaluationConfig.js';
import PupaEvaluationSubmission from '../models/PupaEvaluationSubmission.js';
import { wheelOfLifeDimensions, wheelOfLifeQuestions } from '../data/qns.js';

const toYmd = (dateInput = new Date()) => {
  const d = new Date(dateInput);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const addDaysToYmd = (ymd, offsetDays) => {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + offsetDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
};

const shiftMonthKey = (monthKey, deltaMonths) => {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
};

const round1 = (n) => Math.round(n * 10) / 10;

// Convert target dimension scores (0..10 integers) into exact per-question 0/1/2 answers
function buildEvaluationPayload(targetScores) {
  const answers = {};
  const dimensions = {};

  Object.keys(wheelOfLifeDimensions).forEach((dimKey) => {
    const qs = wheelOfLifeQuestions.filter((q) => q.dimension === dimKey);
    let remaining = Math.max(0, Math.min(10, Math.round(targetScores[dimKey] ?? 5)));
    let actualSum = 0;

    qs.forEach((q, idx) => {
      const leftQs = qs.length - idx;
      let val = 0;
      if (remaining >= 2 && remaining > leftQs - 1) {
        val = 2;
      } else if (remaining >= 1) {
        val = 1;
      }
      answers[q.id] = val;
      remaining -= val;
      actualSum += val;
    });

    dimensions[dimKey] = actualSum;
  });

  const vals = Object.values(dimensions);
  const totalAverage = Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1));
  return { answers, dimensions, totalAverage };
}

async function seedArun() {
  await connectDB();

  // 1. Find or create General Clients org
  let org = await PupaOrganization.findOne({ organizationType: 'general_clients' });
  if (!org) {
    org = await PupaOrganization.create({
      name: 'General Clients',
      code: 'CLIENTS',
      industry: 'Personal Coaching',
      organizationType: 'general_clients',
      dailyTaskProgram: {
        status: 'active',
        generalTaskLimits: { personal: 5, professional: 5 },
      },
    });
    console.log('Created General Clients org:', org._id);
  } else {
    console.log('Using General Clients org:', org.name, org._id.toString());
  }

  // 2. Find admin coach for Client Space posts
  const adminUser =
    (await User.findOne({ role: 'admin', name: /uvaiz/i })) ||
    (await User.findOne({ role: 'admin' }));
  const coachName = adminUser?.name || 'Uvaiz';

  // 3. Create or update Arun User + PupaEmployee
  const email = 'arun@growth.com';
  const passwordPlain = 'Arun@123';

  let user = await User.findOne({ email });
  if (!user) {
    user = await User.create({
      name: 'Arun Kumar',
      email,
      phone: '+91 98450 11223',
      password: passwordPlain,
      role: 'employee',
      isDisabled: false,
      tokenVersion: 0,
    });
    console.log('Created User for Arun:', user._id.toString());
  } else {
    user.name = 'Arun Kumar';
    user.phone = '+91 98450 11223';
    user.role = 'employee';
    user.isDisabled = false;
    user.password = passwordPlain;
    await user.save();
    console.log('Updated existing User for Arun:', user._id.toString());
  }

  let employee = await PupaEmployee.findOne({ userId: user._id });
  if (!employee) {
    employee = await PupaEmployee.create({
      userId: user._id,
      organizationId: org._id,
      firstName: 'Arun',
      lastName: 'Kumar',
      email,
      phone: '+91 98450 11223',
      position: 'Founder & Growth Client',
      division: 'General Client',
      active: true,
      onboardingStatus: { preAssessmentCompleted: true },
    });
    console.log('Created PupaEmployee for Arun:', employee._id.toString());
  } else {
    employee.organizationId = org._id;
    employee.firstName = 'Arun';
    employee.lastName = 'Kumar';
    employee.email = email;
    employee.phone = '+91 98450 11223';
    employee.position = 'Founder & Growth Client';
    employee.active = true;
    employee.onboardingStatus = { ...(employee.onboardingStatus || {}), preAssessmentCompleted: true };
    await employee.save();
    console.log('Updated existing PupaEmployee for Arun:', employee._id.toString());
  }

  // 4. Configure Daily Tasks (2 hardcoded Personal + 3 custom Personal = 5/5; 4 custom Professional = 4/5)
  const todayStr = toYmd(new Date());
  const startDate = addDaysToYmd(todayStr, -19);

  const arunTasks = [
    ...DEFAULT_GENERAL_TASKS.map((t) => ({ ...t })),
    { key: 'morning_walk', categoryKey: 'personal', title: 'MORNING WALK', isDefault: false, order: 2, archived: false },
    { key: 'meditation', categoryKey: 'personal', title: 'MEDITATION', isDefault: false, order: 3, archived: false },
    { key: 'journaling', categoryKey: 'personal', title: 'JOURNALING', isDefault: false, order: 4, archived: false },
    { key: 'deep_work', categoryKey: 'professional', title: 'DEEP WORK', isDefault: false, order: 0, archived: false },
    { key: 'skill_practice', categoryKey: 'professional', title: 'SKILL PRACTICE', isDefault: false, order: 1, archived: false },
    { key: 'client_outreach', categoryKey: 'professional', title: 'CLIENT OUTREACH', isDefault: false, order: 2, archived: false },
    { key: 'daily_planning', categoryKey: 'professional', title: 'DAILY PLANNING', isDefault: false, order: 3, archived: false },
  ];

  await GeneralClientHabitConfig.findOneAndUpdate(
    { employeeId: employee._id },
    {
      $set: {
        organizationId: org._id,
        employeeId: employee._id,
        userId: user._id,
        startDate,
        cycleStartDate: startDate,
        categories: DEFAULT_GENERAL_CATEGORIES.map((c) => ({ ...c })),
        tasks: arunTasks,
      },
    },
    { upsert: true, new: true }
  );

  // 5. Seed 18 days of continuous daily logs (leaving today open so you can test submitting today!)
  await GeneralClientHabitLog.deleteMany({ employeeId: employee._id });

  const baseScores = {
    read: 5,
    health: 5,
    morning_walk: 4,
    meditation: 4,
    journaling: 5,
    deep_work: 5,
    skill_practice: 5,
    client_outreach: 4,
    daily_planning: 6,
  };

  const growthRates = {
    read: 0.21,
    health: 0.22,
    morning_walk: 0.26,
    meditation: 0.24,
    journaling: 0.19,
    deep_work: 0.23,
    skill_practice: 0.20,
    client_outreach: 0.25,
    daily_planning: 0.18,
  };

  const dailyNotes = [
    'Starting strong with a fresh morning routine.',
    'Finished 25 mins reading before breakfast.',
    'Kept phone away during deep work block.',
    'Skipped afternoon distractions, solid focus.',
    'Evening walk helped clear my mind.',
    'Great energy today after 7.5 hours sleep.',
    'Reviewed weekly priorities and nailed outreach calls.',
    'Consistent meditation is improving calm under pressure.',
    'Best deep work session this week!',
  ];

  const logDocs = [];
  for (let i = 0; i < 18; i++) {
    // Skip day index 6 (1 realistic rest/missed day)
    if (i === 6) continue;
    const dateStr = addDaysToYmd(startDate, i);
    const taskScores = {};
    const personalVals = [];
    const profVals = [];

    arunTasks.forEach((task, tIdx) => {
      const jitter = ((i * 3 + tIdx * 5) % 3) - 1; // deterministic -1, 0, +1
      const raw = Math.round(baseScores[task.key] + i * growthRates[task.key] + jitter);
      const clamped = Math.max(1, Math.min(10, raw));
      taskScores[task.key] = clamped;
      if (task.categoryKey === 'personal') personalVals.push(clamped);
      else profVals.push(clamped);
    });

    const personalAvg = round1(personalVals.reduce((a, b) => a + b, 0) / personalVals.length);
    const profAvg = round1(profVals.reduce((a, b) => a + b, 0) / profVals.length);
    const allVals = [...personalVals, ...profVals];
    const overallScore = round1(allVals.reduce((a, b) => a + b, 0) / allVals.length);

    logDocs.push({
      organizationId: org._id,
      employeeId: employee._id,
      userId: user._id,
      dateStr,
      cycleStartDate: startDate,
      dayNumber: i + 1,
      taskScores,
      categoryAverages: { personal: personalAvg, professional: profAvg },
      overallScore,
      note: dailyNotes[i % dailyNotes.length],
      submittedAt: new Date(`${dateStr}T14:30:00.000Z`),
    });
  }

  await GeneralClientHabitLog.insertMany(logDocs);
  console.log(`Seeded ${logDocs.length} daily habit logs for Arun (start: ${startDate}).`);

  // 6. Seed Client Space 1-on-1 Feed Posts & Replies
  await GeneralClientSpacePost.deleteMany({ organizationId: org._id, employeeId: employee._id, isBroadcast: false });

  const nowMs = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;

  const spacePosts = [
    {
      organizationId: org._id,
      employeeId: employee._id,
      isBroadcast: false,
      authorId: adminUser?._id || user._id,
      authorRole: 'admin',
      authorName: coachName,
      authorTitle: 'Coach',
      title: 'Welcome Arun — Your 30-Day Growth Roadmap',
      content:
        'Great kicking off your transformation journey! Focus on locking in your morning walk, 20 minutes of reading, and a 90-minute distraction-free Deep Work block each morning. Score every task honestly from 1–10 each evening.',
      category: 'notice',
      pinned: true,
      comments: [
        {
          authorId: user._id,
          authorRole: 'employee',
          authorName: 'Arun Kumar',
          text: 'Thanks! Super excited to start — added my custom personal & professional tasks already.',
          createdAt: new Date(nowMs - 14 * dayMs + 3600000),
        },
      ],
      createdAt: new Date(nowMs - 14 * dayMs),
    },
    {
      organizationId: org._id,
      employeeId: employee._id,
      isBroadcast: false,
      authorId: user._id,
      authorRole: 'employee',
      authorName: 'Arun Kumar',
      title: 'First 10 Days Reflection & Consistency Win',
      content:
        'Hit my Morning Walk and Read goals 9 out of the last 10 days! My Deep Work score jumped from 5 to 8 once I started turning off notifications between 9:30 AM and 11:00 AM.',
      category: 'milestone',
      pinned: false,
      comments: [
        {
          authorId: adminUser?._id || user._id,
          authorRole: 'admin',
          authorName: coachName,
          authorTitle: 'Coach',
          text: 'Brilliant consistency Arun! Protecting that 9:30–11:00 AM block is a game-changer. Keep stacking those 8+ days.',
          createdAt: new Date(nowMs - 7 * dayMs + 7200000),
        },
      ],
      createdAt: new Date(nowMs - 7 * dayMs),
    },
    {
      organizationId: org._id,
      employeeId: employee._id,
      isBroadcast: false,
      authorId: user._id,
      authorRole: 'employee',
      authorName: 'Arun Kumar',
      title: 'Question on Late Afternoon Energy Dip',
      content:
        'My mornings are super sharp now, but around 4 PM I feel sluggish before my Skill Practice and Client Outreach blocks. Any practical habit tweak you recommend?',
      category: 'question',
      pinned: false,
      comments: [
        {
          authorId: adminUser?._id || user._id,
          authorRole: 'admin',
          authorName: coachName,
          authorTitle: 'Coach',
          text: 'Try a 10-minute outdoor walk + tall glass of water at 3:45 PM, and keep lunch slightly lighter on heavy carbs. Let us track how your Skill Practice score responds over the next 5 days!',
          createdAt: new Date(nowMs - 4 * dayMs + 5400000),
        },
        {
          authorId: user._id,
          authorRole: 'employee',
          authorName: 'Arun Kumar',
          text: 'Tried the 3:45 PM reset walk for 3 days straight — huge difference in afternoon focus!',
          createdAt: new Date(nowMs - 2 * dayMs),
        },
      ],
      createdAt: new Date(nowMs - 4 * dayMs),
    },
    {
      organizationId: org._id,
      employeeId: employee._id,
      isBroadcast: false,
      authorId: adminUser?._id || user._id,
      authorRole: 'admin',
      authorName: coachName,
      authorTitle: 'Coach',
      title: 'Weekly Review Prompt & Wheel of Life Check-In',
      content:
        'Your December Wheel of Life scores show strong growth in Personal Growth, Physical Health, and Career. Before next week, jot down: (1) Top 2 wins this week, (2) One bottleneck to remove, (3) Your #1 focus for next Monday.',
      category: 'resource',
      linkUrl: 'https://growth-fe.vercel.app/home',
      pinned: false,
      comments: [],
      createdAt: new Date(nowMs - 1 * dayMs),
    },
  ];

  await GeneralClientSpacePost.insertMany(spacePosts);
  console.log(`Seeded ${spacePosts.length} Client Space posts for Arun.`);

  // 7. Seed Monthly Wheel of Life (Previous Month + Current Month, both Pre & Post)
  const currentMonth = todayStr.slice(0, 7); // e.g., "2026-12"
  const prevMonth = shiftMonthKey(currentMonth, -1); // e.g., "2026-11"

  const evalScenarios = [
    {
      month: prevMonth,
      phase: 'pre',
      submittedAt: new Date(`${prevMonth}-03T10:00:00.000Z`),
      scores: {
        personalGrowth: 5,
        workLifeHarmony: 4,
        socialConnection: 6,
        relationshipsFamily: 6,
        emotionalWellbeing: 5,
        physicalHealth: 4,
        financialWellbeing: 5,
        careerGrowth: 6,
      },
    },
    {
      month: prevMonth,
      phase: 'post',
      submittedAt: new Date(`${prevMonth}-26T10:00:00.000Z`),
      scores: {
        personalGrowth: 7,
        workLifeHarmony: 6,
        socialConnection: 7,
        relationshipsFamily: 7,
        emotionalWellbeing: 7,
        physicalHealth: 6,
        financialWellbeing: 6,
        careerGrowth: 7,
      },
    },
    {
      month: currentMonth,
      phase: 'pre',
      submittedAt: new Date(`${currentMonth}-01T10:00:00.000Z`),
      scores: {
        personalGrowth: 7,
        workLifeHarmony: 6,
        socialConnection: 7,
        relationshipsFamily: 8,
        emotionalWellbeing: 7,
        physicalHealth: 7,
        financialWellbeing: 6,
        careerGrowth: 8,
      },
    },
    {
      month: currentMonth,
      phase: 'post',
      submittedAt: new Date(`${todayStr}T09:00:00.000Z`),
      scores: {
        personalGrowth: 9,
        workLifeHarmony: 8,
        socialConnection: 8,
        relationshipsFamily: 9,
        emotionalWellbeing: 8,
        physicalHealth: 9,
        financialWellbeing: 7,
        careerGrowth: 9,
      },
    },
  ];

  for (const sc of evalScenarios) {
    const { answers, dimensions, totalAverage } = buildEvaluationPayload(sc.scores);
    await PupaEvaluationSubmission.findOneAndUpdate(
      { employeeId: employee._id, phase: sc.phase, month: sc.month },
      {
        $set: {
          employeeId: employee._id,
          userId: user._id,
          organizationId: org._id,
          division: employee.division || 'General Client',
          phase: sc.phase,
          month: sc.month,
          answers,
          dimensions,
          totalAverage,
          submittedAt: sc.submittedAt,
        },
      },
      { upsert: true, new: true }
    );
  }

  // Ensure both months exist in PupaEvaluationConfig.monthlyCycles with Arun unlocked for Pre & Post
  let evalConfig = await PupaEvaluationConfig.findOne({ organizationId: org._id });
  if (!evalConfig) {
    evalConfig = await PupaEvaluationConfig.create({
      organizationId: org._id,
      monthlyCycles: [],
    });
  }
  if (!Array.isArray(evalConfig.monthlyCycles)) evalConfig.monthlyCycles = [];

  for (const mKey of [prevMonth, currentMonth]) {
    let cycle = evalConfig.monthlyCycles.find((c) => c.month === mKey);
    if (!cycle) {
      evalConfig.monthlyCycles.push({
        month: mKey,
        prePublished: false,
        postPublished: false,
        preUnlockedEmployees: [employee._id],
        postUnlockedEmployees: [employee._id],
        updatedAt: new Date(),
      });
    } else {
      const preSet = new Set((cycle.preUnlockedEmployees || []).map(String));
      const postSet = new Set((cycle.postUnlockedEmployees || []).map(String));
      preSet.add(String(employee._id));
      postSet.add(String(employee._id));
      cycle.preUnlockedEmployees = Array.from(preSet);
      cycle.postUnlockedEmployees = Array.from(postSet);
      cycle.updatedAt = new Date();
    }
  }
  await evalConfig.save();

  console.log(`Seeded Wheel of Life Pre & Post for ${prevMonth} and ${currentMonth} for Arun.`);
  console.log('--- ARUN TEST CREDENTIALS ---');
  console.log(`Email:    ${email}`);
  console.log(`Password: ${passwordPlain}`);

  await mongoose.disconnect();
}

seedArun().catch((err) => {
  console.error('Error seeding Arun:', err);
  process.exit(1);
});
