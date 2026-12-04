/**
 * Wheel of Life Assessment Dimensions & Question Bank
 * Personal & Professional Transformation Programme (Pupa)
 *
 * Each dimension represents one of the 8 core facets of personal and executive leadership.
 * Scoring scale:
 *   0 = No / Never
 *   1 = Sometimes
 *   2 = Yes / Consistently
 *
 * With 5 questions per dimension (scored 0-2), each dimension totals up to 10 points (5 * 2 = 10).
 */

export const wheelOfLifeScoringOptions = [
  { value: 0, label: "No / Never", shortLabel: "No" },
  { value: 1, label: "Sometimes", shortLabel: "Sometimes" },
  { value: 2, label: "Yes / Consistently", shortLabel: "Yes" },
];

export const wheelOfLifeDimensions = {
  personalGrowth: {
    id: "personalGrowth",
    name: "Personal Growth & Learning",
    shortName: "Growth",
    color: "#7C3AED",
    accentColor: "#A78BFA",
    description: "Self-awareness, continuous learning, adaptability, and mindset evolution."
  },
  workLifeHarmony: {
    id: "workLifeHarmony",
    name: "Work-Life Harmony & Recreation",
    shortName: "Harmony",
    color: "#0D9488",
    accentColor: "#2DD4BF",
    description: "Healthy boundaries, restorative leisure, hobbies, and personal rejuvenation."
  },
  socialConnection: {
    id: "socialConnection",
    name: "Social & Community Connection",
    shortName: "Community",
    color: "#D97706",
    accentColor: "#FBBF24",
    description: "Professional camaraderie, peer belonging, meaningful friendships, and community impact."
  },
  relationshipsFamily: {
    id: "relationshipsFamily",
    name: "Relationship & Family",
    shortName: "Family",
    color: "#E11D48",
    accentColor: "#FB7185",
    description: "Depth of personal relationships, family bonds, and genuine mutual support systems."
  },
  emotionalWellbeing: {
    id: "emotionalWellbeing",
    name: "Emotional Wellbeing & Inner Resilience",
    shortName: "Emotional",
    color: "#0284C7",
    accentColor: "#38BDF8",
    description: "Stress resilience, inner calm, emotional regulation, and cognitive clarity."
  },
  physicalHealth: {
    id: "physicalHealth",
    name: "Physical Health & Vitality",
    shortName: "Health",
    color: "#52B788",
    accentColor: "#74C69D",
    description: "Daily energy levels, sleep restoration, physical fitness, nutrition, and stamina."
  },
  financialWellbeing: {
    id: "financialWellbeing",
    name: "Financial Wellbeing",
    shortName: "Finance",
    color: "#2D6A4F",
    accentColor: "#40916C",
    description: "Financial security, strategic wealth planning, and freedom from financial anxiety."
  },
  careerGrowth: {
    id: "careerGrowth",
    name: "Career & Professional Growth",
    shortName: "Career",
    color: "#1B4332",
    accentColor: "#2D6A4F",
    description: "Vision, professional impact, leadership trajectory, and purposeful career advancement."
  }
};

export const wheelOfLifeQuestions = [
  // --- Dimension 1: Personal Growth & Learning ---
  {
    id: "pg_1",
    dimension: "personalGrowth",
    text: "I regularly set aside time to learn new skills or upgrade my existing knowledge.",
    shortLabel: "Skill Upgrades"
  },
  {
    id: "pg_2",
    dimension: "personalGrowth",
    text: "I reflect on my experiences — both successes and setbacks to grow as a person and professional.",
    shortLabel: "Experience Reflection"
  },
  {
    id: "pg_3",
    dimension: "personalGrowth",
    text: "I have a clear sense of the person I want to become and I am actively working towards it.",
    shortLabel: "Future Self Vision"
  },
  {
    id: "pg_4",
    dimension: "personalGrowth",
    text: "I step out of my comfort zone and take on challenges that help me grow.",
    shortLabel: "Comfort Zone Expansion"
  },
  {
    id: "pg_5",
    dimension: "personalGrowth",
    text: "I am aware of my strengths and the areas where I still need to develop.",
    shortLabel: "Self-Awareness & Growth"
  },

  // --- Dimension 2: Work-Life Harmony & Recreation ---
  {
    id: "wh_1",
    dimension: "workLifeHarmony",
    text: "Even with flexible or irregular work hours, I consciously create time and space for my personal life.",
    shortLabel: "Personal Time & Space"
  },
  {
    id: "wh_2",
    dimension: "workLifeHarmony",
    text: "I adapt to changing work demands, shifting schedules, or new priorities without it significantly affecting my overall wellbeing.",
    shortLabel: "Work Demand Adaptability"
  },
  {
    id: "wh_3",
    dimension: "workLifeHarmony",
    text: "I make time for hobbies, recreation, or activities that genuinely recharge me.",
    shortLabel: "Recharging Activities"
  },
  {
    id: "wh_4",
    dimension: "workLifeHarmony",
    text: "I am able to take breaks during the workday without feeling guilty or anxious.",
    shortLabel: "Guilt-Free Breaks"
  },
  {
    id: "wh_5",
    dimension: "workLifeHarmony",
    text: "I maintain harmony between my work and personal life — not by separating them rigidly, but by ensuring neither consistently overwhelms the other.",
    shortLabel: "Holistic Harmony"
  },

  // --- Dimension 3: Social & Community Connection ---
  {
    id: "sc_1",
    dimension: "socialConnection",
    text: "I maintain meaningful connections with colleagues, peers, and professional networks beyond my immediate team.",
    shortLabel: "Network Connections"
  },
  {
    id: "sc_2",
    dimension: "socialConnection",
    text: "I feel a sense of belonging within my workplace and the broader professional community I am part of.",
    shortLabel: "Community Belonging"
  },
  {
    id: "sc_3",
    dimension: "socialConnection",
    text: "I nurture relationships at work that are built on trust, mutual respect, and genuine collaboration.",
    shortLabel: "Trust & Collaboration"
  },
  {
    id: "sc_4",
    dimension: "socialConnection",
    text: "I contribute positively to the people and groups around me at work and beyond.",
    shortLabel: "Positive Contribution"
  },
  {
    id: "sc_5",
    dimension: "socialConnection",
    text: "I do not feel isolated or disconnected from the people and communities that matter to my life and work.",
    shortLabel: "Inclusion & Connection"
  },

  // --- Dimension 4: Relationship & Family ---
  {
    id: "rf_1",
    dimension: "relationshipsFamily",
    text: "I invest quality time and attention in my most important personal relationships.",
    shortLabel: "Quality Time Investment"
  },
  {
    id: "rf_2",
    dimension: "relationshipsFamily",
    text: "I communicate openly and honestly with the people who matter most to me.",
    shortLabel: "Honest Communication"
  },
  {
    id: "rf_3",
    dimension: "relationshipsFamily",
    text: "My work pressures do not regularly spill over and affect my relationships at home.",
    shortLabel: "Home Relationship Protection"
  },
  {
    id: "rf_4",
    dimension: "relationshipsFamily",
    text: "I feel emotionally supported by my family or close relationships.",
    shortLabel: "Emotional Support Received"
  },
  {
    id: "rf_5",
    dimension: "relationshipsFamily",
    text: "I am present mentally and emotionally when I am with the people I love.",
    shortLabel: "Emotional Presence"
  },

  // --- Dimension 5: Emotional Wellbeing & Inner Resilience ---
  {
    id: "ew_1",
    dimension: "emotionalWellbeing",
    text: "I am generally able to manage pressure and stress without it significantly affecting my performance or personal life.",
    shortLabel: "Stress Management"
  },
  {
    id: "ew_2",
    dimension: "emotionalWellbeing",
    text: "I recognise my emotional triggers and respond to them without losing composure.",
    shortLabel: "Emotional Composure"
  },
  {
    id: "ew_3",
    dimension: "emotionalWellbeing",
    text: "I bounce back from setbacks, criticism, or disappointments without dwelling on them for too long.",
    shortLabel: "Setback Resilience"
  },
  {
    id: "ew_4",
    dimension: "emotionalWellbeing",
    text: "I carry a general sense of positivity and inner steadiness, even during demanding periods at work.",
    shortLabel: "Inner Steadiness"
  },
  {
    id: "ew_5",
    dimension: "emotionalWellbeing",
    text: "I am self-aware enough to know when I need to pause, reset, or seek support and I act on it.",
    shortLabel: "Self-Care & Support"
  },

  // --- Dimension 6: Physical Health & Vitality ---
  {
    id: "ph_1",
    dimension: "physicalHealth",
    text: "I get sufficient, restful sleep on most days even when my shift timings are irregular or late.",
    shortLabel: "Restful Sleep"
  },
  {
    id: "ph_2",
    dimension: "physicalHealth",
    text: "I eat reasonably well and make conscious choices about what I put into my body.",
    shortLabel: "Conscious Nutrition"
  },
  {
    id: "ph_3",
    dimension: "physicalHealth",
    text: "I engage in some form of physical activity or movement on a regular basis.",
    shortLabel: "Physical Activity"
  },
  {
    id: "ph_4",
    dimension: "physicalHealth",
    text: "I have enough energy through my workday to perform at my best.",
    shortLabel: "Workday Energy"
  },
  {
    id: "ph_5",
    dimension: "physicalHealth",
    text: "I do not ignore physical signs of fatigue, burnout, or poor health I take them seriously and act on them.",
    shortLabel: "Fatigue Awareness"
  },

  // --- Dimension 7: Financial Wellbeing ---
  {
    id: "fw_1",
    dimension: "financialWellbeing",
    text: "I have a basic understanding of my income, expenses, and monthly financial position.",
    shortLabel: "Financial Understanding"
  },
  {
    id: "fw_2",
    dimension: "financialWellbeing",
    text: "I save or invest a portion of my income regularly, however small.",
    shortLabel: "Regular Saving/Investing"
  },
  {
    id: "fw_3",
    dimension: "financialWellbeing",
    text: "I do not feel constant anxiety or stress about money and financial security.",
    shortLabel: "Financial Peace"
  },
  {
    id: "fw_4",
    dimension: "financialWellbeing",
    text: "I make planned, thoughtful decisions about spending rather than impulsive ones.",
    shortLabel: "Planned Spending"
  },
  {
    id: "fw_5",
    dimension: "financialWellbeing",
    text: "I have or am working towards a financial cushion or safety net for emergencies.",
    shortLabel: "Emergency Safety Net"
  },

  // --- Dimension 8: Career & Professional Growth ---
  {
    id: "cg_1",
    dimension: "careerGrowth",
    text: "I have a clear sense of where I want my career to go in the next 2 to 3 years.",
    shortLabel: "2-3 Year Career Vision"
  },
  {
    id: "cg_2",
    dimension: "careerGrowth",
    text: "I take ownership of my performance and do not wait to be told what to improve.",
    shortLabel: "Performance Ownership"
  },
  {
    id: "cg_3",
    dimension: "careerGrowth",
    text: "I build and maintain professional relationships that are meaningful and mutually supportive.",
    shortLabel: "Professional Relationships"
  },
  {
    id: "cg_4",
    dimension: "careerGrowth",
    text: "I keep myself relevant I actively learn and adapt to changes in my industry and role.",
    shortLabel: "Industry Relevance"
  },
  {
    id: "cg_5",
    dimension: "careerGrowth",
    text: "I feel that my work is meaningful and that I am growing as a professional, not just completing tasks.",
    shortLabel: "Meaningful Work & Growth"
  }
];

export default {
  wheelOfLifeDimensions,
  wheelOfLifeQuestions,
  wheelOfLifeScoringOptions,
};
