import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.VERCEL ? '/tmp' : path.join(__dirname, 'data');
const STORE_PATH = path.join(DATA_DIR, 'rankrush-store.json');
const LEGACY_STORE_PATH = path.join(__dirname, 'data', 'store.json');

const SEED_ENTRIES = [];

// Durable Upstash Redis REST configuration (supports both Upstash and legacy Vercel KV env names)
function stripQuotes(v) {
  return String(v || '').trim().replace(/^["']+|["']+$/g, '').trim();
}

function getRedisConfig() {
  let url = stripQuotes(process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL).replace(/\/+$/, '');
  const token = stripQuotes(process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN);
  if (url && !/^https?:\/\//i.test(url)) {
    // Handle pasted bare hostnames or redis:// URLs safely
    const hostMatch = url.match(/@([^/:?]+)/);
    url = hostMatch ? `https://${hostMatch[1]}` : `https://${url.replace(/^rediss?:\/\//i, '')}`;
  }
  return url && token ? { url, token } : null;
}

const HAS_REDIS = Boolean(getRedisConfig());
if (process.env.VERCEL && !HAS_REDIS) {
  console.warn('[store] UPSTASH_REDIS_REST_URL/TOKEN not set — accounts & leaderboard will use ephemeral /tmp storage.');
}

const REDIS_USER_HASH = 'rr:users:v1';
const REDIS_PLAYER_HASH = 'rr:players:v1';
const REDIS_FEEDBACK_KEY = 'rr:feedback:v1';

async function redisCmd(commandArray) {
  const cfg = getRedisConfig();
  if (!cfg) return null;
  const res = await fetch(cfg.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(commandArray)
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Redis REST ${res.status}: ${txt.slice(0, 160)}`);
  }
  const data = await res.json();
  if (data.error) throw new Error(`Redis error: ${data.error}`);
  return data.result;
}

function emptyStore() {
  return {
    players: [...SEED_ENTRIES],
    users: {}, // userId (lowercase) -> user record
    feedback: []
  };
}

function loadStoreFromDisk() {
  try {
    const readPath = fs.existsSync(STORE_PATH)
      ? STORE_PATH
      : (!process.env.VERCEL && fs.existsSync(LEGACY_STORE_PATH) ? LEGACY_STORE_PATH : null);
    if (!readPath) {
      const initial = emptyStore();
      saveStoreToDisk(initial);
      return initial;
    }
    const raw = fs.readFileSync(readPath, 'utf-8');
    const parsed = JSON.parse(raw);
    return {
      players: Array.isArray(parsed.players) ? parsed.players : [...SEED_ENTRIES],
      users: parsed.users && typeof parsed.users === 'object' ? parsed.users : {},
      feedback: Array.isArray(parsed.feedback) ? parsed.feedback : []
    };
  } catch {
    return emptyStore();
  }
}

function saveStoreToDisk(store) {
  try {
    fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed to persist store:', err.message);
  }
}

let cache = loadStoreFromDisk();

function refreshFromDisk() {
  if (!getRedisConfig()) {
    cache = loadStoreFromDisk();
  }
}

async function getUserRecord(userKey) {
  if (getRedisConfig()) {
    const raw = await redisCmd(['HGET', REDIS_USER_HASH, userKey]);
    return raw ? JSON.parse(raw) : null;
  }
  refreshFromDisk();
  return cache.users[userKey] || null;
}

async function setUserRecord(userKey, record) {
  cache.users[userKey] = record;
  if (getRedisConfig()) {
    await redisCmd(['HSET', REDIS_USER_HASH, userKey, JSON.stringify(record)]);
    return;
  }
  saveStoreToDisk(cache);
}

async function getAllPlayers() {
  if (getRedisConfig()) {
    const rawList = await redisCmd(['HVALS', REDIS_PLAYER_HASH]);
    if (!Array.isArray(rawList)) return [];
    const parsed = [];
    for (const raw of rawList) {
      try { parsed.push(JSON.parse(raw)); } catch {}
    }
    return parsed;
  }
  refreshFromDisk();
  return [...cache.players];
}

async function savePlayerRecord(entry) {
  const idx = cache.players.findIndex(p => p.playerId === entry.playerId);
  if (idx >= 0) cache.players[idx] = { ...cache.players[idx], ...entry };
  else cache.players.push(entry);

  if (getRedisConfig()) {
    await redisCmd(['HSET', REDIS_PLAYER_HASH, entry.playerId, JSON.stringify(entry)]);
    return;
  }
  saveStoreToDisk(cache);
}

// ---------------- PASSWORD HELPERS ----------------
function hashPassword(password, saltHex = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), saltHex, 32).toString('hex');
  return { salt: saltHex, hash };
}

function verifyPassword(password, salt, expectedHash) {
  const actual = crypto.scryptSync(String(password), salt, 32);
  const expected = Buffer.from(expectedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

const USER_ID_RE = /^[a-zA-Z0-9._-]{3,24}$/;

function normalizeUserKey(raw) {
  return String(raw || '').trim().toLowerCase();
}

function makeToken() {
  return crypto.randomBytes(24).toString('hex');
}

function publicUser(u) {
  return {
    uniqueId: u.uniqueId,
    createdAt: u.createdAt,
    profile: u.profile
  };
}

export function isDurableStoreEnabled() {
  return Boolean(getRedisConfig());
}

// ---------------- AUTH ----------------
export async function registerUser({ uniqueId, nickname, avatar = '🔥', password, profileData = null }) {
  const displayId = String(uniqueId || '').trim();
  const userKey = normalizeUserKey(displayId);
  const cleanPass = String(password || '');

  if (!USER_ID_RE.test(displayId)) {
    return {
      ok: false,
      error: 'User ID must be 3–24 characters using only letters, numbers, dots (.), underscores (_), or hyphens (-).'
    };
  }
  const existing = await getUserRecord(userKey);
  if (existing) {
    return { ok: false, error: `User ID "${displayId}" is already taken. Please choose a different one.` };
  }
  const cleanNick = String(nickname || displayId).trim().slice(0, 20) || displayId.slice(0, 20);
  if (cleanNick.length < 2) {
    return { ok: false, error: 'Display nickname must be at least 2 characters.' };
  }
  if (cleanPass.length < 4) {
    return { ok: false, error: 'Password must be at least 4 characters.' };
  }

  const { salt, hash } = hashPassword(cleanPass);
  const token = makeToken();

  const baseProfile = profileData && typeof profileData === 'object' ? { ...profileData } : {};
  const profile = {
    playerId: displayId,
    nickname: cleanNick,
    avatar: String(avatar || '🔥').slice(0, 8),
    equippedTitleId: baseProfile.equippedTitleId || 'contender',
    unlockedTitles: Array.isArray(baseProfile.unlockedTitles) ? baseProfile.unlockedTitles : ['contender'],
    dailyGoal: Math.max(5, Math.min(100, Number(baseProfile.dailyGoal) || 10)),
    targetExam: String(baseProfile.targetExam || 'SSC').slice(0, 24),
    stateRegion: String(baseProfile.stateRegion || '').trim().slice(0, 40),
    college: String(baseProfile.college || '').trim().slice(0, 60),
    rating: Math.max(600, Number(baseProfile.rating) || 1000),
    xp: Math.max(0, Number(baseProfile.xp) || 0),
    totalCorrect: Math.max(0, Number(baseProfile.totalCorrect) || 0),
    totalWrong: Math.max(0, Number(baseProfile.totalWrong) || 0),
    totalSkipped: Math.max(0, Number(baseProfile.totalSkipped) || 0),
    matchesPlayed: Math.max(0, Number(baseProfile.matchesPlayed) || 0),
    wins: Math.max(0, Number(baseProfile.wins) || 0),
    bestCombo: Math.max(0, Number(baseProfile.bestCombo) || 0),
    bestFastMatch: Number(baseProfile.bestFastMatch) || 0,
    perfectMatch: Boolean(baseProfile.perfectMatch),
    beatHardBot: Boolean(baseProfile.beatHardBot),
    currentDayStreak: Math.max(0, Number(baseProfile.currentDayStreak) || 0),
    longestDayStreak: Math.max(0, Number(baseProfile.longestDayStreak) || 0),
    lastActiveDate: baseProfile.lastActiveDate || null,
    dailyLog: baseProfile.dailyLog && typeof baseProfile.dailyLog === 'object' ? baseProfile.dailyLog : {},
    topicStats: baseProfile.topicStats && typeof baseProfile.topicStats === 'object' ? baseProfile.topicStats : {},
    matchHistory: Array.isArray(baseProfile.matchHistory) ? baseProfile.matchHistory.slice(0, 20) : []
  };

  const record = {
    uniqueId: displayId,
    salt,
    passwordHash: hash,
    token,
    createdAt: Date.now(),
    profile
  };

  await setUserRecord(userKey, record);

  await upsertPlayerStats({
    playerId: displayId,
    nickname: profile.nickname,
    avatar: profile.avatar,
    title: 'Arena Rookie',
    titleColor: '#64748b',
    targetExam: profile.targetExam,
    stateRegion: profile.stateRegion,
    college: profile.college,
    rating: profile.rating,
    xp: profile.xp,
    totalCorrect: profile.totalCorrect,
    totalAnswered: profile.totalCorrect + profile.totalWrong,
    wins: profile.wins,
    matchesPlayed: profile.matchesPlayed,
    bestCombo: profile.bestCombo,
    dayStreak: profile.currentDayStreak
  });

  return { ok: true, token, user: publicUser(record), durable: isDurableStoreEnabled() };
}

export async function loginUser({ uniqueId, password }) {
  const userKey = normalizeUserKey(uniqueId);
  const cleanPass = String(password || '');
  const user = await getUserRecord(userKey);
  if (!user) {
    const hint = process.env.VERCEL && !isDurableStoreEnabled()
      ? ' (Server database not connected yet — connect Upstash Redis in Vercel Storage so accounts persist across requests.)'
      : '';
    return { ok: false, error: `User ID not found. Check your spelling or create a new account.${hint}` };
  }
  if (!verifyPassword(cleanPass, user.salt, user.passwordHash)) {
    return { ok: false, error: 'Incorrect password.' };
  }
  user.token = makeToken();
  await setUserRecord(userKey, user);
  return { ok: true, token: user.token, user: publicUser(user) };
}

export async function syncUserProfile({ uniqueId, token, profile, titleName, titleColor }) {
  const userKey = normalizeUserKey(uniqueId);
  const user = await getUserRecord(userKey);
  if (!user || !token || user.token !== token) {
    return { ok: false, error: 'Invalid or expired session.' };
  }
  if (profile && typeof profile === 'object') {
    user.profile = {
      ...user.profile,
      ...profile,
      playerId: user.uniqueId
    };
    await setUserRecord(userKey, user);
    await upsertPlayerStats({
      playerId: user.uniqueId,
      nickname: user.profile.nickname,
      avatar: user.profile.avatar,
      title: titleName || 'Arena Rookie',
      titleColor: titleColor || '#64748b',
      targetExam: user.profile.targetExam || '',
      stateRegion: user.profile.stateRegion || '',
      college: user.profile.college || '',
      rating: user.profile.rating,
      xp: user.profile.xp,
      totalCorrect: user.profile.totalCorrect,
      totalAnswered: (user.profile.totalCorrect || 0) + (user.profile.totalWrong || 0),
      wins: user.profile.wins,
      matchesPlayed: user.profile.matchesPlayed,
      bestCombo: user.profile.bestCombo,
      dayStreak: user.profile.currentDayStreak
    });
  }
  return { ok: true, user: publicUser(user) };
}

// ---------------- FEEDBACK ----------------
export async function saveFeedback({ category, message, senderName, senderEmail, playerId }) {
  const cleanMsg = String(message || '').trim().slice(0, 2000);
  if (cleanMsg.length < 5) {
    return { ok: false, error: 'Please write at least 5 characters of feedback.' };
  }
  const entry = {
    id: `fb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    category: String(category || 'New Feature').slice(0, 40),
    message: cleanMsg,
    senderName: String(senderName || 'Anonymous').trim().slice(0, 40),
    senderEmail: String(senderEmail || '').trim().slice(0, 120),
    playerId: String(playerId || '').slice(0, 40),
    createdAt: Date.now()
  };
  if (getRedisConfig()) {
    await redisCmd(['LPUSH', REDIS_FEEDBACK_KEY, JSON.stringify(entry)]);
    await redisCmd(['LTRIM', REDIS_FEEDBACK_KEY, 0, 199]);
  } else {
    refreshFromDisk();
    cache.feedback.unshift(entry);
    cache.feedback = cache.feedback.slice(0, 200);
    saveStoreToDisk(cache);
  }
  return { ok: true, entry };
}

// ---------------- LEADERBOARD ----------------
export async function getLeaderboard(sortBy = 'rating', { exam = '', state = '', college = '' } = {}) {
  const cleanExam = String(exam || '').trim().toLowerCase();
  const cleanState = String(state || '').trim().toLowerCase();
  const cleanCollege = String(college || '').trim().toLowerCase();

  let players = (await getAllPlayers()).filter(p => !p.isBot);
  if (cleanExam && cleanExam !== 'all') {
    players = players.filter(p => String(p.targetExam || '').toLowerCase() === cleanExam);
  }
  if (cleanState && cleanState !== 'all') {
    players = players.filter(p => String(p.stateRegion || '').toLowerCase() === cleanState);
  }
  if (cleanCollege && cleanCollege !== 'all') {
    players = players.filter(p => String(p.college || '').toLowerCase().includes(cleanCollege));
  }

  const sorters = {
    rating: (a, b) => (b.rating || 0) - (a.rating || 0) || (b.xp || 0) - (a.xp || 0),
    wins: (a, b) => (b.wins || 0) - (a.wins || 0) || (b.rating || 0) - (a.rating || 0),
    streak: (a, b) => (b.dayStreak || 0) - (a.dayStreak || 0) || (b.bestCombo || 0) - (a.bestCombo || 0),
    correct: (a, b) => (b.totalCorrect || 0) - (a.totalCorrect || 0) || (b.rating || 0) - (a.rating || 0),
    accuracy: (a, b) => {
      const accA = a.totalAnswered ? a.totalCorrect / a.totalAnswered : 0;
      const accB = b.totalAnswered ? b.totalCorrect / b.totalAnswered : 0;
      return accB - accA || (b.totalCorrect || 0) - (a.totalCorrect || 0);
    }
  };
  players.sort(sorters[sortBy] || sorters.rating);
  return players.slice(0, 50);
}

export async function getLeaderboardFilters() {
  const exams = new Set();
  const states = new Set();
  const colleges = new Set();
  for (const p of await getAllPlayers()) {
    if (p.isBot) continue;
    if (p.targetExam) exams.add(p.targetExam);
    if (p.stateRegion) states.add(p.stateRegion);
    if (p.college) colleges.add(p.college);
  }
  return {
    exams: [...exams].sort(),
    states: [...states].sort(),
    colleges: [...colleges].sort()
  };
}

export async function upsertPlayerStats(payload) {
  if (!payload || !payload.playerId || typeof payload.nickname !== 'string') {
    return null;
  }
  const cleanId = String(payload.playerId).slice(0, 64);
  const cleanNick = String(payload.nickname).trim().slice(0, 22) || 'Player';
  const entry = {
    playerId: cleanId,
    nickname: cleanNick,
    avatar: String(payload.avatar || '🔥').slice(0, 8),
    title: String(payload.title || 'Arena Rookie').slice(0, 28),
    titleColor: String(payload.titleColor || '#64748b').slice(0, 16),
    targetExam: String(payload.targetExam || '').trim().slice(0, 24),
    stateRegion: String(payload.stateRegion || '').trim().slice(0, 40),
    college: String(payload.college || '').trim().slice(0, 60),
    isBot: Boolean(payload.isBot),
    rating: Math.max(100, Math.round(Number(payload.rating) || 1000)),
    xp: Math.max(0, Math.round(Number(payload.xp) || 0)),
    totalCorrect: Math.max(0, Math.round(Number(payload.totalCorrect) || 0)),
    totalAnswered: Math.max(0, Math.round(Number(payload.totalAnswered) || 0)),
    wins: Math.max(0, Math.round(Number(payload.wins) || 0)),
    matchesPlayed: Math.max(0, Math.round(Number(payload.matchesPlayed) || 0)),
    bestCombo: Math.max(0, Math.round(Number(payload.bestCombo) || 0)),
    dayStreak: Math.max(0, Math.round(Number(payload.dayStreak) || 0)),
    updatedAt: Date.now()
  };

  await savePlayerRecord(entry);
  return entry;
}
