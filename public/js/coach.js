import { todayKey } from './profile.js';

// Spaced repetition intervals in days: 1 -> 3 -> 7 -> 14 -> Mastered
export const REVISION_INTERVALS = [1, 3, 7, 14];

export const INDIAN_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh',
  'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu & Kashmir',
  'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra',
  'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Puducherry',
  'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Other'
];

export const EXAM_PATHS = [
  {
    id: 'UPSC',
    name: 'UPSC CSE',
    badge: '🏛️',
    tagline: 'Polity, History, Geography, Economy & CSAT',
    apiTag: 'UPSC',
    topics: ['history', 'geography', 'competitive', 'aptitude'],
    miniMock: { count: 20, timePerQ: 30, negativeMarking: true },
    fullMock: { count: 100, totalMinutes: 120, timePerQ: 72, negativeMarking: true, cutoffPct: 50, label: 'GS Prelims Mock (100 Qs • 120 min • -⅓)' },
    targetAccuracy: 68,
    focusNotes: ['Indian Polity & Constitution', 'Modern History & Culture', 'Environment & Economy']
  },
  {
    id: 'SSC',
    name: 'SSC CGL / CHSL',
    badge: '📋',
    tagline: 'Quant, Reasoning, GK & General Science',
    apiTag: 'SSC',
    topics: ['mathematics', 'aptitude', 'competitive', 'history', 'geography'],
    miniMock: { count: 25, timePerQ: 25, negativeMarking: true },
    fullMock: { count: 100, totalMinutes: 60, timePerQ: 36, negativeMarking: true, cutoffPct: 62, label: 'Tier-I Mock (100 Qs • 60 min • -25%)' },
    targetAccuracy: 74,
    focusNotes: ['Speed Arithmetic & Algebra', 'Logical Reasoning', 'Static GK & Science']
  },
  {
    id: 'KPSC',
    name: 'KPSC / State PSC',
    badge: '🏞️',
    tagline: 'History, Geography, Polity, Economy & General Studies',
    apiTag: 'UPSC', // draws from UPSC/SSC GS pool
    topics: ['history', 'geography', 'competitive', 'aptitude'],
    miniMock: { count: 20, timePerQ: 30, negativeMarking: true },
    fullMock: { count: 100, totalMinutes: 120, timePerQ: 72, negativeMarking: true, cutoffPct: 55, label: 'KAS Prelims Mock (100 Qs • 120 min • -25%)' },
    targetAccuracy: 66,
    focusNotes: ['Indian Constitution & Governance', 'Geography & Environment', 'General Mental Ability']
  },
  {
    id: 'Banking',
    name: 'IBPS / SBI Banking',
    badge: '🏦',
    tagline: 'Economy, Banking Awareness, Quant & Reasoning',
    apiTag: 'Banking',
    topics: ['competitive', 'mathematics', 'aptitude'],
    miniMock: { count: 20, timePerQ: 25, negativeMarking: true },
    fullMock: { count: 100, totalMinutes: 60, timePerQ: 36, negativeMarking: true, cutoffPct: 60, label: 'PO Prelims Mock (100 Qs • 60 min • -25%)' },
    targetAccuracy: 72,
    focusNotes: ['RBI Policy, Repo, CRR & Banking Terms', 'Quantitative Aptitude', 'Data & Logic Drills']
  },
  {
    id: 'GATE',
    name: 'GATE CS',
    badge: '💻',
    tagline: 'Algorithms, Systems, Security, ML & Higher Math',
    apiTag: 'GATE',
    topics: ['coding', 'mathematics', 'aptitude'],
    miniMock: { count: 15, timePerQ: 45, negativeMarking: true },
    fullMock: { count: 65, totalMinutes: 180, timePerQ: 166, negativeMarking: true, cutoffPct: 48, label: 'GATE Mock (65 Qs • 180 min • -⅓)' },
    targetAccuracy: 65,
    focusNotes: ['CS Fundamentals & Security', 'Probability, Calculus & Algebra', 'General Aptitude']
  },
  {
    id: 'JEE',
    name: 'JEE Main',
    badge: '📐',
    tagline: 'Physics, Chemistry & Mathematics speed mocks',
    apiTag: 'JEE',
    topics: ['mathematics', 'competitive'],
    miniMock: { count: 20, timePerQ: 45, negativeMarking: true },
    fullMock: { count: 75, totalMinutes: 180, timePerQ: 144, negativeMarking: true, cutoffPct: 55, label: 'JEE Main Mock (75 Qs • 180 min • -25%)' },
    targetAccuracy: 70,
    focusNotes: ['Algebra & Calculus', 'Conceptual & Numerical Physics', 'Physical & Organic Chemistry']
  },
  {
    id: 'Placement',
    name: 'Campus Placement',
    badge: '🎯',
    tagline: 'Coding, CS Basics, Quant & Logical Puzzles',
    apiTag: 'Placement',
    topics: ['coding', 'aptitude', 'mathematics'],
    miniMock: { count: 20, timePerQ: 30, negativeMarking: false },
    fullMock: { count: 50, totalMinutes: 60, timePerQ: 72, negativeMarking: false, cutoffPct: 65, label: 'Placement Mock (50 Qs • 60 min)' },
    targetAccuracy: 76,
    focusNotes: ['CS Core & Computing', 'Quant & Aptitude Speed', 'Logical Puzzles']
  }
];

export function getExamPath(examId) {
  return EXAM_PATHS.find(e => e.id === examId) || EXAM_PATHS[0];
}

export function addDaysKey(dateKey, delta) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + delta);
  return todayKey(dt);
}

/**
 * Records an individual question outcome into the spaced-repetition queue (1, 3, 7, 14 days).
 * Wrong answer -> schedule/reset to 1 day.
 * Correct answer on an existing revision item -> advance stage (1->3->7->14->Mastered).
 */
export function updateRevisionQueue(profile, q, isCorrect) {
  if (!q?.id) return;
  profile.revisionQueue = profile.revisionQueue || {};
  const tKey = todayKey();
  const existing = profile.revisionQueue[q.id];

  if (!isCorrect) {
    profile.revisionQueue[q.id] = {
      id: q.id,
      topic: q.topic,
      subtopic: q.subtopic || '',
      examTag: q.examTag || 'SSC',
      difficulty: q.difficulty || 'medium',
      question: q.question,
      options: q.options,
      answer: q.answer,
      explanation: q.explanation || '',
      stage: 0, // next interval: REVISION_INTERVALS[0] = 1 day
      wrongCount: (existing?.wrongCount || 0) + 1,
      lastReviewedAt: tKey,
      nextDueAt: addDaysKey(tKey, REVISION_INTERVALS[0]),
      mastered: false
    };
  } else if (existing && !existing.mastered) {
    const nextStage = (existing.stage ?? 0) + 1;
    if (nextStage >= REVISION_INTERVALS.length) {
      existing.stage = REVISION_INTERVALS.length;
      existing.mastered = true;
      existing.lastReviewedAt = tKey;
      existing.nextDueAt = null;
    } else {
      existing.stage = nextStage;
      existing.lastReviewedAt = tKey;
      existing.nextDueAt = addDaysKey(tKey, REVISION_INTERVALS[nextStage]);
    }
  }

  // Keep queue compact in localStorage (max 200 items, prioritizing non-mastered & due)
  const entries = Object.entries(profile.revisionQueue);
  if (entries.length > 200) {
    entries.sort(([, a], [, b]) => {
      if (Boolean(a.mastered) !== Boolean(b.mastered)) return a.mastered ? 1 : -1;
      return (a.nextDueAt || '9999-99-99').localeCompare(b.nextDueAt || '9999-99-99');
    });
    profile.revisionQueue = Object.fromEntries(entries.slice(0, 200));
  }
}

export function getRevisionStats(profile) {
  const queue = Object.values(profile.revisionQueue || {});
  const tKey = todayKey();
  const due = [];
  const upcoming = [];
  const mastered = [];
  const byStage = [0, 0, 0, 0]; // 1d, 3d, 7d, 14d

  for (const item of queue) {
    if (item.mastered) {
      mastered.push(item);
      continue;
    }
    const st = Math.min(3, Math.max(0, item.stage || 0));
    byStage[st]++;
    if ((item.nextDueAt || tKey) <= tKey) due.push(item);
    else upcoming.push(item);
  }

  due.sort((a, b) => (b.wrongCount || 1) - (a.wrongCount || 1));
  upcoming.sort((a, b) => (a.nextDueAt || '').localeCompare(b.nextDueAt || ''));

  return {
    totalActive: due.length + upcoming.length,
    due,
    upcoming,
    mastered,
    byStage
  };
}

/**
 * AI Weakness Detector — analyzes accuracy and sample size per topic.
 */
export function analyzeWeaknesses(profile, topics = []) {
  const rows = topics.map(t => {
    const ts = profile.topicStats?.[t.id] || { correct: 0, wrong: 0, skipped: 0 };
    const attempted = (ts.correct || 0) + (ts.wrong || 0);
    const accuracy = attempted ? Math.round((ts.correct / attempted) * 100) : null;
    let status = 'Unattempted';
    let tone = 'muted';
    let priority = 2; // higher = more urgent

    if (attempted === 0) {
      status = 'Start Practicing';
      tone = 'neutral';
      priority = 3;
    } else if (accuracy < 45) {
      status = 'Weak';
      tone = 'crimson';
      priority = 5;
    } else if (accuracy < 62) {
      status = 'Needs Improvement';
      tone = 'amber';
      priority = 4;
    } else if (accuracy < 78) {
      status = 'Good';
      tone = 'cyan';
      priority = 2;
    } else {
      status = 'Strong';
      tone = 'emerald';
      priority = 1;
    }

    return {
      topic: t,
      correct: ts.correct || 0,
      wrong: ts.wrong || 0,
      skipped: ts.skipped || 0,
      attempted,
      accuracy,
      status,
      tone,
      priority
    };
  });

  // Sort urgent weaknesses first, then lowest accuracy
  rows.sort((a, b) => b.priority - a.priority || (a.accuracy ?? 50) - (b.accuracy ?? 50));
  return rows;
}

/**
 * Transparent Exam Readiness Score (0–100).
 * Always presented as an estimate, NOT a prediction of selection.
 */
export function computeReadinessScore(profile, topics = []) {
  const totalAttempted = (profile.totalCorrect || 0) + (profile.totalWrong || 0);
  const accuracyPct = totalAttempted ? (profile.totalCorrect / totalAttempted) * 100 : 0;

  // 1. Accuracy (40 pts)
  const accuracyScore = totalAttempted ? Math.round(Math.min(1, accuracyPct / 85) * 40) : 0;

  // 2. Topic coverage across 6 topics (25 pts)
  const topicCount = Math.max(1, topics.length);
  let coveredWeight = 0;
  for (const t of topics) {
    const ts = profile.topicStats?.[t.id];
    const att = (ts?.correct || 0) + (ts?.wrong || 0);
    coveredWeight += Math.min(1, att / 10);
  }
  const coverageScore = Math.round((coveredWeight / topicCount) * 25);

  // 3. Consistency / Day streak (20 pts)
  const streak = profile.currentDayStreak || 0;
  const activeDaysLast14 = Object.keys(profile.dailyLog || {}).filter(k => k >= addDaysKey(todayKey(), -13) && (profile.dailyLog[k] || 0) > 0).length;
  const consistencyScore = Math.round(Math.min(1, (streak * 1.2 + activeDaysLast14) / 14) * 20);

  // 4. Mock & practice volume (15 pts)
  const mocksCount = (profile.matchHistory || []).filter(m => m.mode === 'solo' || m.totalQ >= 20).length;
  const volumeScore = Math.round(Math.min(1, (totalAttempted / 150) * 0.7 + (mocksCount / 5) * 0.3) * 15);

  const total = Math.min(100, accuracyScore + coverageScore + consistencyScore + volumeScore);

  let band = 'Getting Started';
  if (total >= 80) band = 'Exam Ready Zone';
  else if (total >= 65) band = 'Strong Momentum';
  else if (total >= 45) band = 'Building Base';
  else if (total >= 20) band = 'Early Practice';

  return {
    total,
    band,
    breakdown: [
      { label: 'Accuracy', score: accuracyScore, max: 40, color: 'var(--emerald)' },
      { label: 'Topic Coverage', score: coverageScore, max: 25, color: 'var(--primary)' },
      { label: 'Consistency', score: consistencyScore, max: 20, color: 'var(--amber)' },
      { label: 'Practice Volume', score: volumeScore, max: 15, color: 'var(--cyan)' }
    ],
    totalAttempted
  };
}

/**
 * Generates Today's Personalized AI Exam Coach Plan (updates live as the user practices).
 */
export function generateDailyPlan(profile, topics = [], examId = 'SSC') {
  const exam = getExamPath(examId);
  const analysis = analyzeWeaknesses(profile, topics);
  const rev = getRevisionStats(profile);
  const plan = [];

  if (rev.due.length > 0) {
    plan.push({
      id: 'rev-due',
      icon: '🔁',
      title: `Revise ${Math.min(rev.due.length, 20)} due missed questions`,
      meta: `Smart Revision (1 · 3 · 7 · 14 day cycle) • ${rev.due.length} due today`,
      cta: 'Revise Now',
      action: 'revision-due'
    });
  } else if (rev.totalActive > 0) {
    plan.push({
      id: 'rev-all',
      icon: '🔁',
      title: `Quick review: ${Math.min(rev.totalActive, 15)} saved mistakes`,
      meta: 'Ahead of schedule — strengthen retention early',
      cta: 'Review',
      action: 'revision-all'
    });
  }

  const weakOne = analysis.find(r => r.status === 'Weak' || r.status === 'Needs Improvement') || analysis[0];
  if (weakOne) {
    plan.push({
      id: 'drill-weak',
      icon: '🎯',
      title: `15 min drill: ${weakOne.topic.name}`,
      meta: weakOne.attempted
        ? `Current accuracy: ${weakOne.accuracy}% (${weakOne.status})`
        : 'Unattempted topic — establish your baseline score',
      cta: 'Drill 15 Qs',
      action: 'topic-drill',
      topicId: weakOne.topic.id,
      count: 15
    });
  }

  const dailyDone = Boolean(profile.dailyChallengeDone?.[todayKey()]);
  plan.push({
    id: 'daily-gk',
    icon: '📅',
    title: dailyDone ? 'Daily GK Challenge completed ✓' : 'Daily 15-question GK & Exam Challenge',
    meta: dailyDone ? 'Come back tomorrow for a fresh date-seeded set' : 'Same 15 questions for all aspirants today',
    cta: dailyDone ? 'Replay' : 'Start Daily',
    action: 'daily-challenge'
  });

  plan.push({
    id: 'mini-mock',
    icon: '⏱️',
    title: `1 timed ${exam.name} mini mock (${exam.miniMock.count} Qs)`,
    meta: `${exam.miniMock.negativeMarking ? 'Negative marking ON' : 'No negative marking'} • Target ${exam.targetAccuracy}%`,
    cta: 'Start Mock',
    action: 'mini-mock',
    examId: exam.id
  });

  return plan;
}
