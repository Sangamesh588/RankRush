import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STORE_PATH = process.env.VERCEL
  ? path.join('/tmp', 'rankrush-store.json')
  : path.join(__dirname, 'data', 'store.json');

const SEED_ENTRIES = [
  {
    playerId: 'bot-kronos',
    nickname: 'KronosX',
    avatar: '⚡',
    title: 'Grandmaster Bot',
    titleColor: '#ef4444',
    isBot: true,
    rating: 1640,
    xp: 4820,
    totalCorrect: 132,
    totalAnswered: 150,
    wins: 18,
    matchesPlayed: 22,
    bestCombo: 14,
    dayStreak: 21
  },
  {
    playerId: 'bot-vortex',
    nickname: 'VortexAI',
    avatar: '🧠',
    title: 'Exam Scholar',
    titleColor: '#f59e0b',
    isBot: true,
    rating: 1380,
    xp: 3150,
    totalCorrect: 96,
    totalAnswered: 130,
    wins: 10,
    matchesPlayed: 18,
    bestCombo: 9,
    dayStreak: 12
  },
  {
    playerId: 'bot-nova',
    nickname: 'ByteNova',
    avatar: '🤖',
    title: 'Speed Rookie',
    titleColor: '#10b981',
    isBot: true,
    rating: 1090,
    xp: 1640,
    totalCorrect: 56,
    totalAnswered: 100,
    wins: 4,
    matchesPlayed: 14,
    bestCombo: 5,
    dayStreak: 5
  }
];

function loadStore() {
  try {
    if (!fs.existsSync(STORE_PATH)) {
      const initial = { players: SEED_ENTRIES };
      fs.writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2), 'utf-8');
      return initial;
    }
    const raw = fs.readFileSync(STORE_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.players)) {
      return { players: [...SEED_ENTRIES] };
    }
    return parsed;
  } catch {
    return { players: [...SEED_ENTRIES] };
  }
}

function saveStore(store) {
  try {
    fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed to persist store:', err.message);
  }
}

let cache = loadStore();

export function getLeaderboard(sortBy = 'rating') {
  const players = [...cache.players];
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

export function upsertPlayerStats(payload) {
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
    titleColor: String(payload.titleColor || '#94a3b8').slice(0, 16),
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

  const idx = cache.players.findIndex(p => p.playerId === cleanId);
  if (idx >= 0) {
    cache.players[idx] = { ...cache.players[idx], ...entry };
  } else {
    cache.players.push(entry);
  }
  saveStore(cache);
  return entry;
}
