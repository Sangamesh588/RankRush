const STORAGE_KEY = 'rankrush_profile_v2';
const AUTH_KEY = 'rankrush_auth_v2';

export function loadAuth() {
  try {
    const raw = localStorage.getItem(AUTH_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveAuth(auth) {
  try {
    if (auth) localStorage.setItem(AUTH_KEY, JSON.stringify(auth));
    else localStorage.removeItem(AUTH_KEY);
  } catch {
    // ignore quota issues
  }
}

export const TITLE_RULES = [
  { id: 'contender', name: 'Arena Rookie', badge: '🎯', color: '#94a3b8', desc: 'Join the RankRush arena', check: () => true },
  { id: 'blitz-sniper', name: 'Blitz Sniper', badge: '⚡', color: '#06b6d4', desc: 'Average under 6s per correct answer in a 5+ Q match', check: (p) => p.bestFastMatch > 0 && p.bestFastMatch <= 6 },
  { id: 'streak-demon', name: 'Streak Demon', badge: '🔥', color: '#f97316', desc: 'Hit a 7+ answer combo streak in a match', check: (p) => (p.bestCombo || 0) >= 7 },
  { id: 'daily-grinder', name: 'Daily Grinder', badge: '📅', color: '#f59e0b', desc: 'Reach a 3-day study streak', check: (p) => (p.longestDayStreak || 0) >= 3 },
  { id: 'iron-discipline', name: 'Ironclad Scholar', badge: '🛡️', color: '#10b981', desc: 'Reach a 7-day study streak', check: (p) => (p.longestDayStreak || 0) >= 7 },
  { id: 'bot-slayer', name: 'Bot Slayer', badge: '🤖', color: '#ef4444', desc: 'Defeat KronosX (Hard Robot)', check: (p) => Boolean(p.beatHardBot) },
  { id: 'code-ninja', name: 'Code Ninja', badge: '💻', color: '#22d3ee', desc: 'Answer 10+ Coding & CS questions correctly', check: (p) => (p.topicStats?.coding?.correct || 0) >= 10 },
  { id: 'history-hawk', name: 'History Hawk', badge: '🏛️', color: '#fbbf24', desc: 'Answer 10+ History questions correctly', check: (p) => (p.topicStats?.history?.correct || 0) >= 10 },
  { id: 'map-master', name: 'Globe Trotter', badge: '🌍', color: '#2dd4bf', desc: 'Answer 10+ Geography questions correctly', check: (p) => (p.topicStats?.geography?.correct || 0) >= 10 },
  { id: 'math-wizard', name: 'Euler Heir', badge: '∑', color: '#a78bfa', desc: 'Answer 10+ Mathematics questions correctly', check: (p) => (p.topicStats?.mathematics?.correct || 0) >= 10 },
  { id: 'logic-ace', name: 'Logic Ace', badge: '🧠', color: '#f472b6', desc: 'Answer 10+ Aptitude questions correctly', check: (p) => (p.topicStats?.aptitude?.correct || 0) >= 10 },
  { id: 'champion', name: 'Room Champion', badge: '👑', color: '#facc15', desc: 'Win 3 multiplayer or bot matches', check: (p) => (p.wins || 0) >= 3 },
  { id: 'sharpshooter', name: 'Perfectionist', badge: '💎', color: '#6366f1', desc: 'Score 100% accuracy in a match of 5+ questions', check: (p) => Boolean(p.perfectMatch) },
  { id: 'centurion', name: 'Centurion', badge: '🏅', color: '#38bdf8', desc: 'Get 100 total correct answers', check: (p) => (p.totalCorrect || 0) >= 100 }
];

export function todayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDays(dateKey, delta) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + delta);
  return todayKey(dt);
}

function randomPlayerId() {
  return 'p-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

function randomNick() {
  const adjs = ['Swift', 'Apex', 'Nova', 'Turbo', 'Cyber', 'Hyper', 'Blaze', 'Iron'];
  const nouns = ['Hawk', 'Tiger', 'Viper', 'Sage', 'Titan', 'Spark', 'Knight', 'Pulse'];
  return `${adjs[Math.floor(Math.random() * adjs.length)]}${nouns[Math.floor(Math.random() * nouns.length)]}`;
}

export function createDefaultProfile() {
  return {
    playerId: randomPlayerId(),
    nickname: randomNick(),
    avatar: '🔥',
    equippedTitleId: 'contender',
    unlockedTitles: ['contender'],
    dailyGoal: 10,
    targetExam: 'SSC',
    stateRegion: '',
    college: '',
    rating: 1000,
    xp: 0,
    totalCorrect: 0,
    totalWrong: 0,
    totalSkipped: 0,
    matchesPlayed: 0,
    wins: 0,
    bestCombo: 0,
    bestFastMatch: 0,
    perfectMatch: false,
    beatHardBot: false,
    currentDayStreak: 0,
    longestDayStreak: 0,
    lastActiveDate: null,
    dailyLog: {}, // { 'YYYY-MM-DD': questionsAnsweredCount }
    topicStats: {}, // { [topicId]: { correct, wrong, skipped } }
    revisionQueue: {}, // { [questionId]: spaced repetition item (1, 3, 7, 14 days) }
    dailyChallengeDone: {}, // { 'YYYY-MM-DD': { score, correct, total } }
    matchHistory: [] // recent 20 matches
  };
}

export function loadProfile() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const fresh = createDefaultProfile();
      saveProfile(fresh);
      return fresh;
    }
    const merged = { ...createDefaultProfile(), ...JSON.parse(raw) };
    recomputeDayStreak(merged);
    return merged;
  } catch {
    return createDefaultProfile();
  }
}

export function saveProfile(profile) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // ignore quota issues
  }
}

export function recomputeDayStreak(profile) {
  const tKey = todayKey();
  const yKey = addDays(tKey, -1);
  if ((profile.dailyLog?.[tKey] || 0) > 0) {
    let streak = 0;
    let cursor = tKey;
    while ((profile.dailyLog?.[cursor] || 0) > 0) {
      streak++;
      cursor = addDays(cursor, -1);
    }
    profile.currentDayStreak = streak;
  } else if ((profile.dailyLog?.[yKey] || 0) > 0) {
    let streak = 0;
    let cursor = yKey;
    while ((profile.dailyLog?.[cursor] || 0) > 0) {
      streak++;
      cursor = addDays(cursor, -1);
    }
    profile.currentDayStreak = streak;
  } else {
    profile.currentDayStreak = 0;
  }
  profile.longestDayStreak = Math.max(profile.longestDayStreak || 0, profile.currentDayStreak);
}

/**
 * Counts today's login check-in toward the daily streak (starts at Day 01 on first login).
 * Returns whether the celebratory streak popup should be shown today.
 */
export function markDailyLoginStreak(profile) {
  const tKey = todayKey();
  profile.dailyLog = profile.dailyLog || {};
  if ((profile.dailyLog[tKey] || 0) < 1) {
    profile.dailyLog[tKey] = 1;
  }
  profile.lastActiveDate = tKey;
  recomputeDayStreak(profile);
  const showPopup = profile.lastStreakPopupDate !== tKey;
  profile.lastStreakPopupDate = tKey;
  saveProfile(profile);
  return {
    showPopup,
    streak: Math.max(1, profile.currentDayStreak || 1),
    longest: Math.max(1, profile.longestDayStreak || 1)
  };
}

export function getLevelInfo(xp = 0) {
  const perLevel = 250;
  const level = Math.floor(xp / perLevel) + 1;
  const progressXp = xp % perLevel;
  const pct = Math.round((progressXp / perLevel) * 100);
  return { level, progressXp, neededXp: perLevel, pct };
}

export function getEquippedTitle(profile) {
  return TITLE_RULES.find(t => t.id === profile.equippedTitleId) || TITLE_RULES[0];
}

export function getPublicIdentity(profile) {
  const t = getEquippedTitle(profile);
  return {
    playerId: profile.playerId,
    nickname: profile.nickname,
    avatar: profile.avatar,
    title: t.name,
    titleColor: t.color
  };
}

/**
 * Records a completed match into the player's profile, updates day streak, XP, rating,
 * topic mastery, match history, and returns newly unlocked titles + rating/xp delta.
 */
export function recordMatchResult(profile, {
  mode, // 'multiplayer' | 'bot' | 'solo'
  topics,
  score,
  rank,
  totalPlayers,
  correct,
  wrong,
  skipped,
  bestStreak,
  avgTime,
  beatHardBot = false,
  perTopic = {}
}) {
  const totalQ = correct + wrong + skipped;
  const tKey = todayKey();
  profile.dailyLog = profile.dailyLog || {};
  profile.dailyLog[tKey] = (profile.dailyLog[tKey] || 0) + totalQ;
  profile.lastActiveDate = tKey;

  profile.totalCorrect += correct;
  profile.totalWrong += wrong;
  profile.totalSkipped += skipped;
  profile.matchesPlayed += 1;
  profile.bestCombo = Math.max(profile.bestCombo || 0, bestStreak || 0);

  if (correct >= 5 && avgTime > 0 && (profile.bestFastMatch === 0 || avgTime < profile.bestFastMatch)) {
    profile.bestFastMatch = avgTime;
  }
  if (totalQ >= 5 && correct === totalQ) {
    profile.perfectMatch = true;
  }
  if (beatHardBot) {
    profile.beatHardBot = true;
  }

  const isWin = mode !== 'solo' && totalPlayers >= 2 && rank === 1;
  if (isWin) profile.wins += 1;

  // XP & Rating calculation
  const xpEarned = Math.round(correct * 22 + (isWin ? 60 : 15) + (bestStreak >= 5 ? 30 : 0));
  profile.xp += xpEarned;

  let ratingDelta = 0;
  if (mode === 'solo') {
    const acc = totalQ ? correct / totalQ : 0;
    ratingDelta = Math.round((acc - 0.55) * 32);
  } else {
    if (rank === 1) ratingDelta = 28 + Math.max(0, totalPlayers - 2) * 5;
    else if (rank === 2 && totalPlayers >= 3) ratingDelta = 10;
    else ratingDelta = -12;
  }
  profile.rating = Math.max(600, (profile.rating || 1000) + ratingDelta);

  // Per-topic stats
  profile.topicStats = profile.topicStats || {};
  for (const [topicId, stats] of Object.entries(perTopic)) {
    if (!profile.topicStats[topicId]) {
      profile.topicStats[topicId] = { correct: 0, wrong: 0, skipped: 0 };
    }
    profile.topicStats[topicId].correct += stats.correct || 0;
    profile.topicStats[topicId].wrong += stats.wrong || 0;
    profile.topicStats[topicId].skipped += stats.skipped || 0;
  }

  // Recompute day streak
  recomputeDayStreak(profile);

  // Unlock titles
  const prevUnlocked = new Set(profile.unlockedTitles || ['contender']);
  const newlyUnlocked = [];
  for (const rule of TITLE_RULES) {
    if (!prevUnlocked.has(rule.id) && rule.check(profile)) {
      prevUnlocked.add(rule.id);
      newlyUnlocked.push(rule);
    }
  }
  profile.unlockedTitles = [...prevUnlocked];
  if (newlyUnlocked.length > 0 && profile.equippedTitleId === 'contender') {
    profile.equippedTitleId = newlyUnlocked[0].id;
  }

  // History entry
  profile.matchHistory = profile.matchHistory || [];
  profile.matchHistory.unshift({
    id: `m-${Date.now()}`,
    at: Date.now(),
    mode,
    topics,
    score,
    rank,
    totalPlayers,
    correct,
    wrong,
    skipped,
    accuracy: totalQ ? Math.round((correct / totalQ) * 100) : 0,
    ratingDelta,
    xpEarned
  });
  profile.matchHistory = profile.matchHistory.slice(0, 20);

  saveProfile(profile);
  return { xpEarned, ratingDelta, newlyUnlocked };
}

export function getLastNDays(n = 28) {
  const days = [];
  const tKey = todayKey();
  for (let i = n - 1; i >= 0; i--) {
    const key = addDays(tKey, -i);
    const [y, m, d] = key.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    days.push({
      key,
      dayNum: d,
      weekday: dt.toLocaleDateString(undefined, { weekday: 'short' }).slice(0, 2),
      isToday: i === 0
    });
  }
  return days;
}
