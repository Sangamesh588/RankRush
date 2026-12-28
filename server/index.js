import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';
import {
  getTotalQuestions,
  TOPICS,
  EXAM_TAGS,
  BOTS,
  TITLES,
  AVATARS,
  TAUNT_EMOTES,
  getTopicCounts,
  getExamCounts,
  selectQuestions
} from './data/questionBank.js';
import {
  getLeaderboard,
  getLeaderboardFilters,
  upsertPlayerStats,
  registerUser,
  loginUser,
  syncUserProfile,
  saveFeedback,
  isDurableStoreEnabled
} from './store.js';

const FEEDBACK_EMAIL = 'sangameshnidode58@gmail.com';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const PORT = process.env.PORT || 3000;

const app = express();
app.use(express.json());
app.use(express.static(PUBLIC_DIR));

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  pingInterval: 25000,
  pingTimeout: 60000
});

// ---------------- REST API ----------------
app.get('/api/meta', (_req, res) => {
  res.json({
    totalQuestions: getTotalQuestions(),
    durableStore: isDurableStoreEnabled(),
    topics: TOPICS,
    topicCounts: getTopicCounts(),
    examTags: EXAM_TAGS,
    examCounts: getExamCounts(),
    bots: BOTS,
    titles: TITLES.map(({ check, ...rest }) => rest),
    avatars: AVATARS,
    taunts: TAUNT_EMOTES
  });
});

app.post('/api/questions', (req, res) => {
  const { topics = [], difficulty = 'mixed', examTag = 'All', region = 'both', count = 10, seed = '', excludeIds = [] } = req.body || {};
  const clampedCount = Math.min(100, Math.max(3, Number(count) || 10));
  const safeExclude = Array.isArray(excludeIds) ? excludeIds.slice(-1500) : [];
  const questions = selectQuestions({ topics, difficulty, examTag, region, count: clampedCount, seed, excludeIds: safeExclude });
  res.json({ count: questions.length, questions });
});

app.get('/api/leaderboard', async (req, res) => {
  try {
    const sort = String(req.query.sort || 'rating');
    const exam = String(req.query.exam || '');
    const state = String(req.query.state || '');
    const college = String(req.query.college || '');
    const [filters, leaderboard] = await Promise.all([
      getLeaderboardFilters(),
      getLeaderboard(sort, { exam, state, college })
    ]);
    res.json({ sort, filters, leaderboard });
  } catch (err) {
    console.error('[leaderboard]', err.message);
    res.status(500).json({ error: 'Database error loading leaderboard.', detail: String(err?.message || '').slice(0, 180) });
  }
});

app.post('/api/leaderboard/submit', async (req, res) => {
  try {
    const saved = await upsertPlayerStats(req.body);
    if (!saved) {
      return res.status(400).json({ error: 'Invalid player stats payload' });
    }
    const leaderboard = await getLeaderboard('rating');
    res.json({ ok: true, entry: saved, leaderboard });
  } catch (err) {
    console.error('[leaderboard/submit]', err.message);
    res.status(500).json({ error: 'Database error saving stats.', detail: String(err?.message || '').slice(0, 180) });
  }
});

// ---------------- AUTH API ----------------
app.post('/api/auth/register', async (req, res) => {
  try {
    const result = await registerUser(req.body || {});
    if (!result.ok) return res.status(400).json(result);
    res.status(201).json(result);
  } catch (err) {
    console.error('[auth/register]', err.message);
    res.status(500).json({ ok: false, error: `Database error: ${String(err?.message || 'unknown').slice(0, 180)}` });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const result = await loginUser(req.body || {});
    if (!result.ok) return res.status(401).json(result);
    res.json(result);
  } catch (err) {
    console.error('[auth/login]', err.message);
    res.status(500).json({ ok: false, error: `Database error: ${String(err?.message || 'unknown').slice(0, 180)}` });
  }
});

app.post('/api/auth/sync', async (req, res) => {
  try {
    const result = await syncUserProfile(req.body || {});
    if (!result.ok) return res.status(401).json(result);
    res.json(result);
  } catch (err) {
    console.error('[auth/sync]', err.message);
    res.status(500).json({ ok: false, error: 'Database error syncing profile.' });
  }
});

// ---------------- FEEDBACK API ----------------
app.post('/api/feedback', async (req, res) => {
  const saved = await saveFeedback(req.body || {});
  if (!saved.ok) return res.status(400).json(saved);

  const e = saved.entry;
  const recipient = (process.env.FEEDBACK_EMAIL || FEEDBACK_EMAIL).trim();
  const subject = `[RankRush Feedback] ${e.category} — from ${e.senderName}`;
  const body = [
    `Category: ${e.category}`,
    `From: ${e.senderName}${e.playerId ? ` (@${e.playerId})` : ''}`,
    e.senderEmail ? `Reply Email: ${e.senderEmail}` : '',
    '',
    'Message:',
    e.message
  ].filter(Boolean).join('\n');

  const apiKey = String(process.env.RESEND_API_KEY || '').trim();
  const fromAddr = String(process.env.FEEDBACK_FROM || 'RankRush <onboarding@resend.dev>').trim();

  let emailed = false;
  let emailError = '';
  if (!apiKey) {
    emailError = 'RESEND_API_KEY is not set in the server environment (or redeploy after adding it).';
    console.warn('[feedback]', emailError);
  } else {
    try {
      const payload = {
        from: fromAddr,
        to: [recipient],
        subject,
        text: body
      };
      if (e.senderEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.senderEmail)) {
        payload.reply_to = e.senderEmail;
      }
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });
      if (r.ok) {
        emailed = true;
      } else {
        const errText = await r.text();
        emailError = `Resend returned ${r.status}: ${errText.slice(0, 220)}`;
        console.error('[feedback] Resend failed:', emailError);
      }
    } catch (err) {
      emailError = `Resend request error: ${err?.message || 'Unknown error'}`;
      console.error('[feedback]', emailError);
    }
  }

  res.status(201).json({
    ok: true,
    id: e.id,
    emailed,
    emailError: emailed ? '' : emailError
  });
});

// ---------------- REAL-TIME MULTIPLAYER ----------------
const rooms = new Map();
const socketToRoom = new Map();

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return rooms.has(code) ? generateRoomCode() : code;
}

function sanitizePlayer(input, socketId, isHost = false) {
  return {
    id: socketId,
    playerId: String(input?.playerId || socketId).slice(0, 64),
    nickname: String(input?.nickname || 'Challenger').trim().slice(0, 20) || 'Challenger',
    avatar: String(input?.avatar || '🔥').slice(0, 8),
    title: String(input?.title || 'Arena Rookie').slice(0, 28),
    titleColor: String(input?.titleColor || '#94a3b8').slice(0, 16),
    isHost,
    isBot: false,
    ready: isHost,
    score: 0,
    prevRank: 1,
    rankDelta: 0,
    correct: 0,
    wrong: 0,
    skipped: 0,
    streak: 0,
    bestStreak: 0,
    totalTimeSec: 0,
    answeredCurrent: false,
    lastAnswer: null,
    lastDelta: 0
  };
}

function sanitizeSettings(raw = {}, fallback = {}) {
  const validTopicIds = new Set(TOPICS.map(t => t.id));
  const rawTopics = Array.isArray(raw.topics) ? raw.topics.filter(t => validTopicIds.has(t)) : fallback.topics;
  const topics = rawTopics && rawTopics.length ? rawTopics : TOPICS.map(t => t.id);
  const diff = ['mixed', 'easy', 'medium', 'hard'].includes(raw.difficulty) ? raw.difficulty : (fallback.difficulty || 'mixed');
  const examTag = EXAM_TAGS.includes(raw.examTag) ? raw.examTag : (fallback.examTag || 'All');
  const region = ['both', 'india', 'world'].includes(raw.region) ? raw.region : (fallback.region || 'both');
  const questionCount = [5, 10, 15, 20, 30].includes(Number(raw.questionCount)) ? Number(raw.questionCount) : (fallback.questionCount || 10);
  const timePerQuestion = [10, 15, 20, 30, 45].includes(Number(raw.timePerQuestion)) ? Number(raw.timePerQuestion) : (fallback.timePerQuestion || 20);
  const negativeMarking = typeof raw.negativeMarking === 'boolean' ? raw.negativeMarking : Boolean(fallback.negativeMarking);
  const botCount = Math.min(3, Math.max(0, Number(raw.botCount ?? fallback.botCount ?? 0)));
  return { topics, difficulty: diff, examTag, region, questionCount, timePerQuestion, negativeMarking, botCount };
}

function syncRoomBots(room) {
  room.players = room.players.filter(p => !p.isBot);
  const count = Math.min(room.settings.botCount || 0, Math.max(0, 8 - room.players.length));
  for (let i = 0; i < count; i++) {
    const bot = BOTS[i % BOTS.length];
    room.players.push({
      id: `room-bot-${bot.id}-${i}`,
      playerId: bot.id,
      nickname: bot.name,
      avatar: bot.avatar,
      title: bot.nickname,
      titleColor: bot.color,
      isHost: false,
      isBot: true,
      botProfile: bot,
      ready: true,
      score: 0,
      prevRank: room.players.length + 1,
      rankDelta: 0,
      correct: 0,
      wrong: 0,
      skipped: 0,
      streak: 0,
      bestStreak: 0,
      totalTimeSec: 0,
      answeredCurrent: false,
      lastAnswer: null,
      lastDelta: 0
    });
  }
}

function getSortedStandings(room) {
  return [...room.players]
    .sort((a, b) => b.score - a.score || b.correct - a.correct || a.totalTimeSec - b.totalTimeSec)
    .map((p, idx) => ({
      id: p.id,
      playerId: p.playerId,
      nickname: p.nickname,
      avatar: p.avatar,
      title: p.title,
      titleColor: p.titleColor,
      isHost: p.isHost,
      isBot: p.isBot,
      ready: p.ready,
      score: p.score,
      rank: idx + 1,
      rankDelta: p.rankDelta || 0,
      correct: p.correct,
      wrong: p.wrong,
      skipped: p.skipped,
      streak: p.streak,
      bestStreak: p.bestStreak,
      avgTime: p.correct > 0 ? +(p.totalTimeSec / p.correct).toFixed(1) : 0,
      answeredCurrent: p.answeredCurrent,
      lastAnswer: room.phase === 'reveal' || room.phase === 'finished' ? p.lastAnswer : null,
      lastDelta: p.lastDelta
    }));
}

function publicRoomState(room) {
  return {
    code: room.code,
    hostId: room.hostId,
    phase: room.phase,
    settings: room.settings,
    currentIndex: room.currentIndex,
    totalQuestions: room.questions.length,
    questionStartedAt: room.questionStartedAt,
    players: getSortedStandings(room)
  };
}

function publicQuestion(q) {
  if (!q) return null;
  return {
    id: q.id,
    topic: q.topic,
    subtopic: q.subtopic,
    examTag: q.examTag,
    difficulty: q.difficulty,
    question: q.question,
    code: q.code || null,
    options: q.options
  };
}

function clearRoomTimers(room) {
  if (room.roundTimer) {
    clearTimeout(room.roundTimer);
    room.roundTimer = null;
  }
  if (room.revealTimer) {
    clearTimeout(room.revealTimer);
    room.revealTimer = null;
  }
  if (Array.isArray(room.botTimers)) {
    room.botTimers.forEach(t => clearTimeout(t));
  }
  room.botTimers = [];
}

function scoreAnswer({ isCorrect, timeTakenSec, timeLimitSec, streak, negativeMarking }) {
  if (isCorrect) {
    const ratioLeft = Math.max(0, Math.min(1, (timeLimitSec - timeTakenSec) / timeLimitSec));
    const speedBonus = Math.round(ratioLeft * 60);
    const streakBonus = Math.min(Math.max(0, streak - 1), 4) * 15;
    return 100 + speedBonus + streakBonus;
  }
  return negativeMarking ? -25 : 0;
}

function startQuestionRound(room) {
  clearRoomTimers(room);
  const q = room.questions[room.currentIndex];
  if (!q) {
    finishRoomGame(room);
    return;
  }

  // Snapshot previous ranks for rankDelta tracking
  const ordered = getSortedStandings(room);
  for (const s of ordered) {
    const p = room.players.find(pl => pl.id === s.id);
    if (p) {
      p.prevRank = s.rank;
      p.answeredCurrent = false;
      p.lastAnswer = null;
      p.lastDelta = 0;
    }
  }

  room.phase = 'playing';
  room.questionStartedAt = Date.now();

  io.to(room.code).emit('game:question', {
    room: publicRoomState(room),
    questionIndex: room.currentIndex,
    totalQuestions: room.questions.length,
    timePerQuestion: room.settings.timePerQuestion,
    question: publicQuestion(q)
  });

  // Schedule bot answers
  for (const player of room.players) {
    if (!player.isBot || !player.botProfile) continue;
    const bp = player.botProfile;
    const ratio = bp.minTimeRatio + Math.random() * (bp.maxTimeRatio - bp.minTimeRatio);
    const delayMs = Math.max(1200, Math.round(room.settings.timePerQuestion * 1000 * ratio));
    const timer = setTimeout(() => {
      if (room.phase !== 'playing' || player.answeredCurrent) return;
      const getsItRight = Math.random() < bp.accuracy;
      let chosen = q.answer;
      if (!getsItRight) {
        const wrongChoices = [0, 1, 2, 3].filter(i => i !== q.answer);
        chosen = wrongChoices[Math.floor(Math.random() * wrongChoices.length)];
      }
      processPlayerAnswer(room, player, chosen);
    }, delayMs);
    room.botTimers.push(timer);
  }

  // Round deadline timeout
  room.roundTimer = setTimeout(() => {
    try {
      if (room.phase === 'playing') {
        revealQuestionRound(room);
      }
    } catch (err) {
      console.error('[roundTimer]', err);
    }
  }, room.settings.timePerQuestion * 1000 + 300);
}

function processPlayerAnswer(room, player, optionIndex) {
  if (room.phase !== 'playing' || player.answeredCurrent) return;
  const q = room.questions[room.currentIndex];
  if (!q) return;

  const elapsedSec = Math.min(
    room.settings.timePerQuestion,
    Math.max(0.2, (Date.now() - room.questionStartedAt) / 1000)
  );
  const validIdx = Number.isInteger(optionIndex) && optionIndex >= 0 && optionIndex <= 3 ? optionIndex : -1;
  const isCorrect = validIdx === q.answer;

  player.answeredCurrent = true;
  player.lastAnswer = validIdx;

  if (validIdx === -1) {
    player.skipped += 1;
    player.streak = 0;
    player.lastDelta = 0;
  } else if (isCorrect) {
    player.correct += 1;
    player.streak += 1;
    player.bestStreak = Math.max(player.bestStreak, player.streak);
    player.totalTimeSec += elapsedSec;
    const pts = scoreAnswer({
      isCorrect: true,
      timeTakenSec: elapsedSec,
      timeLimitSec: room.settings.timePerQuestion,
      streak: player.streak,
      negativeMarking: room.settings.negativeMarking
    });
    player.score += pts;
    player.lastDelta = pts;
  } else {
    player.wrong += 1;
    player.streak = 0;
    const pts = scoreAnswer({
      isCorrect: false,
      timeTakenSec: elapsedSec,
      timeLimitSec: room.settings.timePerQuestion,
      streak: 0,
      negativeMarking: room.settings.negativeMarking
    });
    player.score = Math.max(0, player.score + pts);
    player.lastDelta = pts;
  }

  io.to(room.code).emit('game:player-answered', {
    playerId: player.id,
    nickname: player.nickname,
    answeredCount: room.players.filter(p => p.answeredCurrent).length,
    totalPlayers: room.players.length,
    players: getSortedStandings(room)
  });

  if (room.players.every(p => p.answeredCurrent || p.disconnected)) {
    revealQuestionRound(room);
  }
}

function revealQuestionRound(room) {
  if (room.phase !== 'playing') return;
  clearRoomTimers(room);
  const q = room.questions[room.currentIndex];

  // Mark unanswered players as skipped
  for (const p of room.players) {
    if (!p.answeredCurrent) {
      p.answeredCurrent = true;
      p.skipped += 1;
      p.streak = 0;
      p.lastAnswer = -1;
      p.lastDelta = 0;
    }
  }

  // Record review entry
  room.history.push({
    question: q,
    answersByPlayer: room.players.map(p => ({
      id: p.id,
      nickname: p.nickname,
      chosen: p.lastAnswer,
      delta: p.lastDelta
    }))
  });

  // Update rank deltas
  const ordered = getSortedStandings(room);
  for (const s of ordered) {
    const p = room.players.find(pl => pl.id === s.id);
    if (p) {
      p.rankDelta = (p.prevRank || s.rank) - s.rank;
    }
  }

  room.phase = 'reveal';
  room.revealStartedAt = Date.now();

  // Pick optional bot banter line
  const bot = room.players.find(p => p.isBot && p.botProfile);
  let botBanter = null;
  if (bot) {
    const pool = bot.lastAnswer === q.answer ? bot.botProfile.taunts.correct : bot.botProfile.taunts.wrong;
    botBanter = {
      nickname: bot.nickname,
      avatar: bot.avatar,
      text: pool[Math.floor(Math.random() * pool.length)]
    };
  }

  const isLast = room.currentIndex + 1 >= room.questions.length;
  io.to(room.code).emit('game:reveal', {
    correctIndex: q.answer,
    explanation: q.explanation,
    isLast,
    botBanter,
    room: publicRoomState(room),
    autoNextMs: isLast ? 4000 : 4800
  });

  room.revealTimer = setTimeout(() => {
    try {
      if (room.phase !== 'reveal') return;
      if (isLast) {
        finishRoomGame(room);
      } else {
        room.currentIndex += 1;
        startQuestionRound(room);
      }
    } catch (err) {
      console.error('[revealTimer]', err);
    }
  }, isLast ? 4000 : 4800);
}

function finishRoomGame(room) {
  clearRoomTimers(room);
  room.phase = 'finished';
  const standings = getSortedStandings(room);

  io.to(room.code).emit('game:finished', {
    room: publicRoomState(room),
    standings,
    review: room.history.map(item => ({
      id: item.question.id,
      topic: item.question.topic,
      subtopic: item.question.subtopic,
      examTag: item.question.examTag,
      difficulty: item.question.difficulty,
      question: item.question.question,
      code: item.question.code || null,
      options: item.question.options,
      answer: item.question.answer,
      explanation: item.question.explanation,
      answersByPlayer: item.answersByPlayer
    }))
  });
}

function advanceRoomIfExpired(room) {
  if (!room) return;
  const now = Date.now();
  if (room.phase === 'playing' && room.questionStartedAt) {
    const limitMs = (room.settings?.timePerQuestion || 20) * 1000;
    if (now - room.questionStartedAt >= limitMs) {
      revealQuestionRound(room);
    }
  } else if (room.phase === 'reveal' && room.revealStartedAt) {
    const isLast = room.currentIndex + 1 >= room.questions.length;
    const waitMs = isLast ? 3600 : 4400;
    if (now - room.revealStartedAt >= waitMs) {
      clearRoomTimers(room);
      if (isLast) {
        finishRoomGame(room);
      } else {
        room.currentIndex += 1;
        startQuestionRound(room);
      }
    }
  }
}

function clearDisconnectTimer(player) {
  if (player?.disconnectTimer) {
    clearTimeout(player.disconnectTimer);
    player.disconnectTimer = null;
  }
}

function removeSocketFromRoom(socket, { immediate = true } = {}) {
  const code = socketToRoom.get(socket.id);
  if (!code) return;
  socketToRoom.delete(socket.id);
  socket.leave(code);

  const room = rooms.get(code);
  if (!room) return;

  const player = room.players.find(p => p.id === socket.id);
  if (!player) return;

  // During an active match, keep the player's seat so they can NEVER be kicked mid-game.
  // Only clean up the room if ALL human players stay disconnected for > 3 minutes.
  if (!immediate && (room.phase === 'playing' || room.phase === 'reveal')) {
    player.disconnected = true;
    clearDisconnectTimer(player);
    io.to(room.code).emit('room:updated', publicRoomState(room));
    const allHumansOffline = room.players.filter(p => !p.isBot).every(p => p.disconnected);
    if (allHumansOffline) {
      player.disconnectTimer = setTimeout(() => {
        const activeRoom = rooms.get(code);
        if (!activeRoom) return;
        const stillAllOffline = activeRoom.players.filter(p => !p.isBot).every(p => p.disconnected);
        if (stillAllOffline) {
          clearRoomTimers(activeRoom);
          rooms.delete(code);
        }
      }, 180000);
    } else if (room.phase === 'playing' && room.players.every(p => p.answeredCurrent || p.disconnected)) {
      revealQuestionRound(room);
    }
    return;
  }

  finalizePlayerRemoval(room, socket.id);
}

function finalizePlayerRemoval(room, socketId) {
  const target = room.players.find(p => p.id === socketId);
  clearDisconnectTimer(target);
  room.players = room.players.filter(p => p.id !== socketId);
  const realHumans = room.players.filter(p => !p.isBot);

  if (realHumans.length === 0) {
    clearRoomTimers(room);
    rooms.delete(room.code);
    return;
  }

  if (room.hostId === socketId) {
    const newHost = realHumans.find(p => !p.disconnected) || realHumans[0];
    room.hostId = newHost.id;
    newHost.isHost = true;
    newHost.ready = true;
    io.to(room.code).emit('room:toast', { message: `${newHost.nickname} is now the room host.` });
  }

  io.to(room.code).emit('room:updated', publicRoomState(room));

  if (room.phase === 'playing' && room.players.every(p => p.answeredCurrent || p.disconnected)) {
    revealQuestionRound(room);
  }
}

io.on('connection', (socket) => {
  socket.on('room:create', ({ profile, settings } = {}, cb) => {
    removeSocketFromRoom(socket);
    const code = generateRoomCode();
    const host = sanitizePlayer(profile, socket.id, true);
    const cleanSettings = sanitizeSettings(settings);

    const room = {
      code,
      hostId: socket.id,
      phase: 'lobby',
      settings: cleanSettings,
      players: [host],
      questions: [],
      usedQuestionIds: new Set(),
      history: [],
      currentIndex: 0,
      questionStartedAt: 0,
      roundTimer: null,
      revealTimer: null,
      botTimers: []
    };
    syncRoomBots(room);
    rooms.set(code, room);
    socketToRoom.set(socket.id, code);
    socket.join(code);

    const state = publicRoomState(room);
    if (typeof cb === 'function') cb({ ok: true, room: state });
    io.to(code).emit('room:updated', state);
  });

  socket.on('room:join', ({ code, profile } = {}, cb) => {
    const cleanCode = String(code || '').trim().toUpperCase();
    const room = rooms.get(cleanCode);
    if (!room) {
      if (typeof cb === 'function') cb({ ok: false, error: `Room "${cleanCode}" not found. Check the 6-character code.` });
      return;
    }
    const incomingPid = String(profile?.playerId || '');
    const existingSeat = incomingPid ? room.players.find(p => !p.isBot && p.playerId === incomingPid) : null;
    if (existingSeat) {
      const oldId = existingSeat.id;
      clearDisconnectTimer(existingSeat);
      existingSeat.id = socket.id;
      existingSeat.disconnected = false;
      if (room.hostId === oldId) room.hostId = socket.id;
      socketToRoom.delete(oldId);
      socketToRoom.set(socket.id, cleanCode);
      socket.join(cleanCode);
      const state = publicRoomState(room);
      if (typeof cb === 'function') cb({ ok: true, room: state });
      io.to(cleanCode).emit('room:updated', state);
      return;
    }
    if (room.phase !== 'lobby') {
      if (typeof cb === 'function') cb({ ok: false, error: 'That match has already started. Wait for the next round!' });
      return;
    }
    if (room.players.filter(p => !p.isBot).length >= 8) {
      if (typeof cb === 'function') cb({ ok: false, error: 'Room is full (max 8 friends).' });
      return;
    }

    removeSocketFromRoom(socket);
    const player = sanitizePlayer(profile, socket.id, false);
    room.players.push(player);
    syncRoomBots(room);
    socketToRoom.set(socket.id, cleanCode);
    socket.join(cleanCode);

    const state = publicRoomState(room);
    if (typeof cb === 'function') cb({ ok: true, room: state });
    io.to(cleanCode).emit('room:updated', state);
    io.to(cleanCode).emit('room:toast', { message: `${player.avatar} ${player.nickname} joined the arena!` });
  });

  socket.on('room:update-settings', (settings, cb) => {
    const code = socketToRoom.get(socket.id);
    const room = rooms.get(code);
    if (!room || room.hostId !== socket.id || room.phase !== 'lobby') return;
    room.settings = sanitizeSettings(settings, room.settings);
    syncRoomBots(room);
    const state = publicRoomState(room);
    io.to(code).emit('room:updated', state);
    if (typeof cb === 'function') cb({ ok: true, room: state });
  });

  socket.on('room:toggle-ready', () => {
    const code = socketToRoom.get(socket.id);
    const room = rooms.get(code);
    if (!room || room.phase !== 'lobby') return;
    const player = room.players.find(p => p.id === socket.id);
    if (!player || player.isHost) return;
    player.ready = !player.ready;
    io.to(code).emit('room:updated', publicRoomState(room));
  });

  socket.on('room:start', (payload, cb) => {
    const code = socketToRoom.get(socket.id);
    const room = rooms.get(code);
    if (!room || room.hostId !== socket.id) return;
    if (room.players.length < 2) {
      if (typeof cb === 'function') {
        cb({ ok: false, error: 'Add at least 1 friend or robot rival to start a competitive match.' });
      }
      return;
    }

    if (!room.usedQuestionIds) room.usedQuestionIds = new Set();
    const clientExcl = Array.isArray(payload?.excludeIds) ? payload.excludeIds.slice(-800) : [];
    const excludeIds = Array.from(new Set([...room.usedQuestionIds, ...clientExcl]));

    const questions = selectQuestions({
      topics: room.settings.topics,
      difficulty: room.settings.difficulty,
      examTag: room.settings.examTag,
      region: room.settings.region,
      count: room.settings.questionCount,
      excludeIds
    });

    for (const q of questions) {
      room.usedQuestionIds.add(q.id);
    }
    if (room.usedQuestionIds.size > 1500) {
      room.usedQuestionIds = new Set(Array.from(room.usedQuestionIds).slice(-1500));
    }

    room.questions = questions;
    room.history = [];
    room.currentIndex = 0;
    for (const p of room.players) {
      p.score = 0;
      p.correct = 0;
      p.wrong = 0;
      p.skipped = 0;
      p.streak = 0;
      p.bestStreak = 0;
      p.totalTimeSec = 0;
      p.rankDelta = 0;
      p.prevRank = 1;
      p.answeredCurrent = false;
      p.lastAnswer = null;
      p.lastDelta = 0;
    }

    if (typeof cb === 'function') cb({ ok: true });
    startQuestionRound(room);
  });

  socket.on('game:answer', ({ optionIndex } = {}) => {
    const code = socketToRoom.get(socket.id);
    const room = rooms.get(code);
    if (!room || room.phase !== 'playing') return;
    const player = room.players.find(p => p.id === socket.id);
    if (!player) return;
    processPlayerAnswer(room, player, optionIndex);
  });

  socket.on('game:next', () => {
    const code = socketToRoom.get(socket.id);
    const room = rooms.get(code);
    if (!room || room.hostId !== socket.id || room.phase !== 'reveal') return;
    clearRoomTimers(room);
    if (room.currentIndex + 1 >= room.questions.length) {
      finishRoomGame(room);
    } else {
      room.currentIndex += 1;
      startQuestionRound(room);
    }
  });

  socket.on('game:react', ({ emoji } = {}) => {
    const code = socketToRoom.get(socket.id);
    const room = rooms.get(code);
    if (!room) return;
    const player = room.players.find(p => p.id === socket.id);
    if (!player) return;
    const allowed = new Set(TAUNT_EMOTES.map(t => t.emoji));
    const safeEmoji = allowed.has(emoji) ? emoji : '🔥';
    io.to(code).emit('game:reaction', {
      id: `${Date.now()}-${Math.random()}`,
      playerId: player.id,
      nickname: player.nickname,
      avatar: player.avatar,
      emoji: safeEmoji
    });
  });

  socket.on('game:rematch', () => {
    const code = socketToRoom.get(socket.id);
    const room = rooms.get(code);
    if (!room) return;
    const requester = room.players.find(p => p.id === socket.id);
    if (!requester) return;

    // If a non-host clicks Play Again while finished, notify the room/host without resetting until host confirms,
    // or if host is offline/disconnected, let them know.
    if (room.hostId !== socket.id) {
      requester.ready = true;
      io.to(code).emit('room:toast', { message: `${requester.nickname} wants to play again in this room!` });
      io.to(code).emit('room:updated', publicRoomState(room));
      return;
    }

    clearRoomTimers(room);
    room.phase = 'lobby';
    room.questions = [];
    room.history = [];
    room.currentIndex = 0;
    for (const p of room.players) {
      p.ready = p.isHost || p.isBot;
      p.score = 0;
      p.correct = 0;
      p.wrong = 0;
      p.skipped = 0;
      p.streak = 0;
      p.bestStreak = 0;
      p.totalTimeSec = 0;
      p.rankDelta = 0;
      p.answeredCurrent = false;
      p.lastAnswer = null;
      p.lastDelta = 0;
    }
    const pub = publicRoomState(room);
    io.to(code).emit('game:rematch', { room: pub, hostName: requester.nickname });
    io.to(code).emit('room:updated', pub);
  });

  socket.on('room:rejoin', ({ code, playerId } = {}, cb) => {
    const cleanCode = String(code || '').trim().toUpperCase();
    const room = rooms.get(cleanCode);
    if (!room) {
      if (typeof cb === 'function') cb({ ok: false, error: 'Room expired or closed.' });
      return;
    }
    const existing = room.players.find(p => !p.isBot && p.playerId === String(playerId || ''));
    if (!existing) {
      if (typeof cb === 'function') cb({ ok: false, error: 'Player seat not found in room.' });
      return;
    }

    const oldSocketId = existing.id;
    clearDisconnectTimer(existing);
    existing.id = socket.id;
    existing.disconnected = false;
    if (room.hostId === oldSocketId) {
      room.hostId = socket.id;
    }
    // Update history answersByPlayer IDs so final review maps to the new socket.id
    for (const item of room.history) {
      for (const ans of item.answersByPlayer || []) {
        if (ans.id === oldSocketId) ans.id = socket.id;
      }
    }

    socketToRoom.delete(oldSocketId);
    socketToRoom.set(socket.id, cleanCode);
    socket.join(cleanCode);

    advanceRoomIfExpired(room);

    const elapsedSec = room.questionStartedAt ? (Date.now() - room.questionStartedAt) / 1000 : 0;
    const remainingSec = Math.max(1, Math.round((room.settings.timePerQuestion - elapsedSec) * 10) / 10);
    const q = room.questions[room.currentIndex];

    if (typeof cb === 'function') {
      cb({
        ok: true,
        phase: room.phase,
        room: publicRoomState(room),
        questionIndex: room.currentIndex,
        totalQuestions: room.questions.length,
        timePerQuestion: remainingSec,
        question: q ? publicQuestion(q) : null,
        selectedOption: existing.answeredCurrent ? existing.lastAnswer : null,
        reveal: room.phase === 'reveal' && q ? {
          correctIndex: q.answer,
          explanation: q.explanation,
          isLast: room.currentIndex + 1 >= room.questions.length
        } : null
      });
    }
    io.to(cleanCode).emit('room:updated', publicRoomState(room));
  });

  socket.on('room:sync', (_payload, cb) => {
    const code = socketToRoom.get(socket.id);
    const room = rooms.get(code);
    if (!room) {
      if (typeof cb === 'function') cb({ ok: false, error: 'Room expired or closed.' });
      return;
    }
    advanceRoomIfExpired(room);
    const player = room.players.find(p => p.id === socket.id);
    const q = room.questions[room.currentIndex];
    const elapsedSec = room.questionStartedAt ? (Date.now() - room.questionStartedAt) / 1000 : 0;
    const remainingSec = Math.max(0.5, Math.round((room.settings.timePerQuestion - elapsedSec) * 10) / 10);

    if (room.phase === 'playing' && q) {
      socket.emit('game:question', {
        room: publicRoomState(room),
        questionIndex: room.currentIndex,
        totalQuestions: room.questions.length,
        timePerQuestion: remainingSec,
        question: publicQuestion(q)
      });
    } else if (room.phase === 'reveal' && q) {
      socket.emit('game:reveal', {
        correctIndex: q.answer,
        explanation: q.explanation,
        isLast: room.currentIndex + 1 >= room.questions.length,
        botBanter: null,
        room: publicRoomState(room),
        autoNextMs: 4000
      });
    } else if (room.phase === 'finished') {
      socket.emit('game:finished', {
        room: publicRoomState(room),
        standings: getSortedStandings(room),
        review: room.history.map(item => ({
          id: item.question.id,
          topic: item.question.topic,
          subtopic: item.question.subtopic,
          examTag: item.question.examTag,
          difficulty: item.question.difficulty,
          question: item.question.question,
          code: item.question.code || null,
          options: item.question.options,
          answer: item.question.answer,
          explanation: item.question.explanation,
          answersByPlayer: item.answersByPlayer
        }))
      });
    }
    if (typeof cb === 'function') cb({ ok: true, phase: room.phase, selectedOption: player?.answeredCurrent ? player.lastAnswer : null });
  });

  socket.on('room:leave', () => {
    removeSocketFromRoom(socket, { immediate: true });
  });

  socket.on('disconnect', () => {
    removeSocketFromRoom(socket, { immediate: false });
  });
});

// Fallback to SPA index
app.get('*', (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

if (!process.env.VERCEL) {
  server.listen(PORT, () => {
    console.log(`RankRush Quiz Arena running at http://localhost:${PORT}`);
  });
}

export default server;
