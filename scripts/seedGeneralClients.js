import 'dotenv/config';
import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import User from '../models/User.js';
import PupaOrganization from '../models/PupaOrganization.js';
import PupaEmployee from '../models/PupaEmployee.js';
import PupaEvaluationConfig from '../models/PupaEvaluationConfig.js';
import GeneralClientHabitConfig, {
  DEFAULT_GENERAL_CATEGORIES,
  DEFAULT_GENERAL_TASKS,
} from '../models/GeneralClientHabitConfig.js';
import GeneralClientHabitLog from '../models/GeneralClientHabitLog.js';
import GeneralClientSpacePost from '../models/GeneralClientSpacePost.js';

const toYmd = (dateInput = new Date()) => {
  const d = new Date(dateInput);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

const addDaysToYmd = (ymd, offsetDays) => {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + offsetDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
};

const round1 = (n) => Math.round(n * 10) / 10;

const SEED_CLIENTS = [
  {
    firstName: 'Uvais',
    lastName: 'Rahman',
    email: 'uvais@pupa.local',
    phone: '+91 98470 11223',
    position: 'Leadership Growth Client',
    password: 'Client@123',
    daysToSeed: 15,
    extraCategories: [
      {
        key: 'learning',
        name: 'LEARNING',
        subtitle: 'Deep focus & self-study',
        color: '#2B3A67',
        isDefault: false,
        order: 2,
        archived: false,
      },
    ],
    extraTasks: [
      { key: 'meditation', categoryKey: 'personal', title: 'MEDITATION', isDefault: false, order: 5, archived: false },
      { key: 'deep_work', categoryKey: 'learning', title: 'DEEP WORK', isDefault: false, order: 0, archived: false },
      { key: 'podcast_notes', categoryKey: 'learning', title: 'PODCAST NOTES', isDefault: false, order: 1, archived: false },
    ],
    baseBias: 7.5,
    spacePosts: [
      {
        authorRole: 'admin',
        category: 'notice',
        title: 'Welcome to your 30-Day Transformation Cycle',
        content: 'Focus on consistent daily scoring (1 to 10) across Personal, Professional, and your custom Learning tasks. Review your weekly trend every Sunday.',
        pinned: true,
      },
      {
        authorRole: 'employee',
        category: 'update',
        title: 'Week 2 Check-in',
        content: 'Reading and coaching study have been strong this week! Day 9 dipped because of travel, but bounced back cleanly on Days 10–15.',
        comments: [
          {
            authorRole: 'admin',
            text: 'Great bounce-back Uvais! Consistency right after a dip is what builds lasting momentum.',
          },
        ],
      },
    ],
  },
  {
    firstName: 'Aisha',
    lastName: 'Nair',
    email: 'aisha@pupa.local',
    phone: '+91 98470 22334',
    position: 'Executive Coaching Client',
    password: 'Client@123',
    daysToSeed: 12,
    extraCategories: [
      {
        key: 'finance',
        name: 'FINANCE',
        subtitle: 'Financial awareness & habits',
        color: '#0F766E',
        isDefault: false,
        order: 2,
        archived: false,
      },
    ],
    extraTasks: [
      { key: 'expense_log', categoryKey: 'finance', title: 'EXPENSE LOG', isDefault: false, order: 0, archived: false },
      { key: 'savings_review', categoryKey: 'finance', title: 'SAVINGS REVIEW', isDefault: false, order: 1, archived: false },
    ],
    baseBias: 8.1,
    spacePosts: [
      {
        authorRole: 'employee',
        category: 'question',
        title: 'Balancing LinkedIn & Coaching Study',
        content: 'I added a Finance category to track daily money habits. Should I keep my LinkedIn cadence to 3 posts a week or daily comments?',
        comments: [
          {
            authorRole: 'admin',
            text: 'Love the Finance category! Aim for daily meaningful engagement (comments/notes) and 2–3 original posts per week.',
          },
        ],
      },
    ],
  },
  {
    firstName: 'Rohan',
    lastName: 'Menon',
    email: 'rohan@pupa.local',
    phone: '+91 98470 33445',
    position: 'Personal Accountability Client',
    password: 'Client@123',
    daysToSeed: 10,
    extraCategories: [],
    extraTasks: [],
    baseBias: 6.8,
    spacePosts: [
      {
        authorRole: 'employee',
        category: 'milestone',
        title: 'First 10 Days Logged',
        content: 'Completed 10 straight days of rating all 8 Personal & Professional habits. Health and Book reading improved noticeably in Week 2.',
      },
    ],
  },
  {
    firstName: 'Meera',
    lastName: 'Thomas',
    email: 'meera@pupa.local',
    phone: '+91 98470 44556',
    position: 'Mindset & Habits Client',
    password: 'Client@123',
    daysToSeed: 7,
    extraCategories: [],
    extraTasks: [
      { key: 'journaling', categoryKey: 'personal', title: 'EVENING JOURNALING', isDefault: false, order: 5, archived: false },
    ],
    baseBias: 7.2,
    spacePosts: [
      {
        authorRole: 'admin',
        category: 'resource',
        title: 'Recommended Reflection Prompts',
        content: 'For your Evening Journaling task, try answering: (1) One win today, (2) One lesson, (3) Top priority for tomorrow.',
      },
    ],
  },
];

// Deterministic realistic wave pattern (1..10) so graphs look authentic
const scoreFor = (seedIdx, taskIdx, day, bias) => {
  const wave = Math.sin((day + seedIdx * 2 + taskIdx) * 0.75) * 1.6;
  const dip = day === 9 && seedIdx === 0 ? -3.2 : 0;
  const growth = (day / 15) * 1.1;
  const raw = Math.round(bias + wave + dip + growth);
  return Math.max(2, Math.min(10, raw));
};

const run = async () => {
  try {
    await connectDB();

    let org = await PupaOrganization.findOne({ organizationType: 'general_clients' });
    if (!org) {
      org = await PupaOrganization.create({
        name: 'General Clients',
        code: 'CLIENTS',
        industry: 'Individual Coaching',
        organizationType: 'general_clients',
        programStartDate: new Date(),
      });
      await PupaEvaluationConfig.create({
        organizationId: org._id,
        prePublished: true,
        midPublished: false,
        postPublished: false,
      });
      console.log(`Created General Clients org: ${org.name} (${org.code})`);
    } else {
      console.log(`Using existing General Clients org: ${org.name} (${org.code})`);
    }

    const adminUser = await User.findOne({ role: 'admin' }).lean();
    const adminName = adminUser?.name || 'Pupa Admin';

    // Ensure a welcome broadcast notice exists
    const existingBroadcast = await GeneralClientSpacePost.findOne({
      organizationId: org._id,
      isBroadcast: true,
    });
    if (!existingBroadcast) {
      await GeneralClientSpacePost.create({
        organizationId: org._id,
        employeeId: null,
        isBroadcast: true,
        authorRole: 'admin',
        authorUserId: adminUser?._id || null,
        authorName: adminName,
        category: 'notice',
        title: 'Monthly Coaching Check-In & Daily Scoring Reminder',
        content: 'Remember to score every task from 1 to 10 each evening so your 30-day Habit Metrics graphs stay up to date. Use your private Client Space anytime you have questions!',
        pinned: true,
      });
      console.log('Seeded pinned broadcast notice.');
    }

    // Start cycle 14 days ago so today aligns around Day 15
    const cycleStartDate = addDaysToYmd(toYmd(new Date()), -14);

    for (let i = 0; i < SEED_CLIENTS.length; i++) {
      const c = SEED_CLIENTS[i];
      let user = await User.findOne({ email: c.email });
      if (!user) {
        user = await User.create({
          name: `${c.firstName} ${c.lastName}`,
          email: c.email,
          phone: c.phone,
          password: c.password,
          role: 'employee',
        });
      }

      let employee = await PupaEmployee.findOne({ userId: user._id });
      if (!employee) {
        employee = await PupaEmployee.create({
          userId: user._id,
          organizationId: org._id,
          firstName: c.firstName,
          lastName: c.lastName,
          email: c.email,
          phone: c.phone,
          position: c.position,
          division: 'General Client',
          onboardingStatus: { preAssessmentCompleted: false },
        });
      }

      // Habit Config
      const categories = [
        ...DEFAULT_GENERAL_CATEGORIES.map((x) => ({ ...x })),
        ...c.extraCategories.map((x) => ({ ...x })),
      ];
      const tasks = [
        ...DEFAULT_GENERAL_TASKS.map((x) => ({ ...x })),
        ...c.extraTasks.map((x) => ({ ...x })),
      ];

      await GeneralClientHabitConfig.findOneAndUpdate(
        { employeeId: employee._id },
        {
          $setOnInsert: {
            organizationId: org._id,
            employeeId: employee._id,
            userId: user._id,
            startDate: cycleStartDate,
            cycleStartDate,
            categories,
            tasks,
          },
        },
        { upsert: true, new: true }
      );

      // Seed 1..daysToSeed daily 1–10 logs
      for (let day = 1; day <= c.daysToSeed; day++) {
        const taskScores = {};
        tasks.forEach((t, tIdx) => {
          taskScores[t.key] = scoreFor(i, tIdx, day, c.baseBias);
        });

        const categoryAverages = {};
        categories.forEach((cat) => {
          const catTasks = tasks.filter((t) => t.categoryKey === cat.key);
          if (catTasks.length > 0) {
            const sum = catTasks.reduce((acc, t) => acc + taskScores[t.key], 0);
            categoryAverages[cat.key] = round1(sum / catTasks.length);
          }
        });

        const allVals = Object.values(taskScores);
        const overallScore = round1(allVals.reduce((a, b) => a + b, 0) / allVals.length);
        const dateStr = addDaysToYmd(cycleStartDate, day - 1);

        await GeneralClientHabitLog.findOneAndUpdate(
          { employeeId: employee._id, dateStr },
          {
            $setOnInsert: {
              organizationId: org._id,
              employeeId: employee._id,
              userId: user._id,
              cycleStartDate,
              dayNumber: day,
              dateStr,
              taskScores,
              categoryAverages,
              overallScore,
              note: day === c.daysToSeed ? 'Feeling steady progress across daily habits.' : '',
              submittedAt: new Date(),
            },
          },
          { upsert: true }
        );
      }

      employee.streak = {
        ...(employee.streak?.toObject ? employee.streak.toObject() : employee.streak || {}),
        totalDaysSubmitted: c.daysToSeed,
        lastActiveDate: addDaysToYmd(cycleStartDate, c.daysToSeed - 1),
      };
      await employee.save();

      // Seed Client Space posts if none exist for this client
      const existingPosts = await GeneralClientSpacePost.countDocuments({
        organizationId: org._id,
        employeeId: employee._id,
      });

      if (existingPosts === 0 && c.spacePosts?.length > 0) {
        for (const sp of c.spacePosts) {
          const isAdmin = sp.authorRole === 'admin';
          await GeneralClientSpacePost.create({
            organizationId: org._id,
            employeeId: employee._id,
            isBroadcast: false,
            authorRole: sp.authorRole,
            authorUserId: isAdmin ? (adminUser?._id || null) : user._id,
            authorName: isAdmin ? adminName : `${c.firstName} ${c.lastName}`,
            category: sp.category || 'update',
            title: sp.title || '',
            content: sp.content,
            pinned: Boolean(sp.pinned),
            comments: (sp.comments || []).map((cm) => ({
              authorUserId: cm.authorRole === 'admin' ? (adminUser?._id || null) : user._id,
              authorRole: cm.authorRole,
              authorName: cm.authorRole === 'admin' ? adminName : `${c.firstName} ${c.lastName}`,
              text: cm.text,
              createdAt: new Date(),
            })),
          });
        }
      }

      console.log(`Seeded client: ${c.firstName} ${c.lastName} (${c.email} / ${c.password}) — ${c.daysToSeed} days logged`);
    }

    await mongoose.disconnect();
    console.log('General Clients seed complete!');
    process.exit(0);
  } catch (err) {
    console.error('Seed failed:', err);
    process.exit(1);
  }
};

run();
