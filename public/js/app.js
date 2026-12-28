import { sound } from './sound.js';
import { burstConfetti } from './confetti.js';
import { icon } from './icons.js';
import {
  TITLE_RULES,
  loadProfile,
  saveProfile,
  loadAuth,
  saveAuth,
  todayKey,
  getLevelInfo,
  getEquippedTitle,
  getPublicIdentity,
  recordMatchResult,
  getLastNDays,
  createDefaultProfile,
  recomputeDayStreak,
  markDailyLoginStreak
} from './profile.js';

import {
  EXAM_PATHS,
  INDIAN_STATES,
  getExamPath,
  updateRevisionQueue,
  getRevisionStats,
  analyzeWeaknesses,
  computeReadinessScore,
  generateDailyPlan
} from './coach.js';

const escapeHtml = (str) => String(str ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const OPTION_KEYS = ['A', 'B', 'C', 'D'];

const state = {
  view: 'home', // home | setup | lobby | quiz | results | leaderboard | stats
  theme: localStorage.getItem('rankrush_theme_v2') || 'light',
  meta: null,
  profile: loadProfile(),
  auth: loadAuth(), // { uniqueId, token } | null
  setupMode: 'bot', // multiplayer | bot | solo
  settings: {
    topics: ['history', 'geography', 'mathematics', 'coding', 'aptitude', 'competitive'],
    examTag: 'All',
    region: 'both', // 'india' | 'world' | 'both'
    difficulty: 'mixed',
    questionCount: 10,
    timePerQuestion: 20, // 0 = untimed (solo only)
    negativeMarking: false,
    showExplanations: true,
    selectedBots: ['bot-vortex'], // for Vs Robot
    botCount: 0 // optional bots in friend room
  },
  // Socket / Multiplayer state
  socket: null,
  room: null,
  mpQuestion: null,
  mpQuestionIndex: 0,
  mpTotalQuestions: 0,
  mpSelectedOption: null,
  mpReveal: null,
  mpConnectionIssue: null,
  // Local (Bot / Solo) quiz state
  game: null,
  // Results state
  results: null,
  reviewFilter: 'all',
  // Leaderboard state
  lbSort: 'rating',
  lbSearch: '',
  lbExam: 'All',
  lbState: 'All',
  lbCollege: '',
  lbFilters: { exams: [], states: [], colleges: [] },
  lbRows: [],
  lbLoading: false,
  // Timers
  tickInterval: null,
  timeLeft: 0,
  timeLimit: 20,
  lastTickSec: -1,
  botTimers: [],
  autoNextTimer: null
};

document.documentElement.setAttribute('data-theme', state.theme);

const topbarEl = document.getElementById('topbar');
const rootEl = document.getElementById('app-root');
const footerEl = document.getElementById('site-footer');
const modalEl = document.getElementById('modal-root');
const toastEl = document.getElementById('toast-container');
const reactionEl = document.getElementById('floating-reactions');

// ---------------- RECENT QUESTION DEDUPLICATION ----------------
const RECENT_Q_KEY = 'rankrush_recent_qids_v1';
function getRecentQuestionIds() {
  try {
    const raw = localStorage.getItem(RECENT_Q_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.slice(-800) : [];
  } catch {
    return [];
  }
}

function recordSeenQuestions(items) {
  try {
    const list = Array.isArray(items) ? items : [items];
    const prev = getRecentQuestionIds();
    const set = new Set(prev);
    for (const q of list) {
      if (q?.id) set.add(q.id);
    }
    const next = Array.from(set).slice(-800);
    localStorage.setItem(RECENT_Q_KEY, JSON.stringify(next));
  } catch {}
}

// ---------------- PWA INSTALL & SERVICE WORKER ----------------
let deferredInstallPrompt = window.__rrDeferredPrompt || null;
let installBannerDismissed = sessionStorage.getItem('rankrush_install_dismissed') === '1';

function isAppInstalled() {
  return window.matchMedia('(display-mode: standalone)').matches
    || window.navigator.standalone === true
    || /RankRushAPK/i.test(navigator.userAgent || '')
    || window.location.search.includes('app=1')
    || localStorage.getItem('rankrush_pwa_installed') === '1';
}

window.addEventListener('rr-install-ready', () => {
  deferredInstallPrompt = window.__rrDeferredPrompt || null;
  renderTopbar();
  renderFooter();
  if (state.view === 'home') renderHome();
});

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  window.__rrDeferredPrompt = e;
  renderTopbar();
  renderFooter();
  if (state.view === 'home') renderHome();
});

window.addEventListener('rr-app-installed', () => {
  deferredInstallPrompt = null;
  showToast('RankRush installed! Launch it anytime from your home screen.', 'success');
  renderTopbar();
  renderFooter();
  if (state.view === 'home') renderHome();
});

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  window.__rrDeferredPrompt = null;
  localStorage.setItem('rankrush_pwa_installed', '1');
  showToast('RankRush installed! Launch it anytime from your home screen.', 'success');
  renderTopbar();
  renderFooter();
  if (state.view === 'home') renderHome();
});

function openInstallHelpModal() {
  const ua = navigator.userAgent || '';
  const isIOS = /iPhone|iPad|iPod/i.test(ua);
  const isAndroid = /Android/i.test(ua);
  const isInAppBrowser = /FBAN|FBAV|Instagram|WhatsApp|Line\/|MicroMessenger|Snapchat|; wv\)/i.test(ua);
  modalEl.innerHTML = `
    <div class="modal-backdrop" id="install-backdrop">
      <div class="modal-card install-modal" role="dialog" aria-modal="true" aria-label="Install RankRush App">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px">
          <div style="display:flex;align-items:center;gap:10px">
            <img src="/icons/icon-192.png" alt="RankRush" width="42" height="42" style="border-radius:10px;border:1px solid var(--border)" />
            <div>
              <h2 style="margin:0;font-size:1.18rem">Install RankRush App</h2>
              <div class="muted" style="font-size:0.8rem">Full-screen app on your home screen</div>
            </div>
          </div>
          <button class="icon-btn" id="install-close-x" aria-label="Close">✕</button>
        </div>
        ${isInAppBrowser ? `
          <div class="warning-box" style="margin-bottom:12px">
            <strong>In-app browser detected:</strong> Tap the <strong>⋮</strong> menu and choose <strong>"Open in Chrome"</strong> (or Safari) first — in-app browsers cannot install apps directly.
          </div>
        ` : ''}
        ${isIOS ? `
          <div class="install-steps">
            <div class="install-step"><span>1</span><div>Tap the <strong>Share</strong> button <strong>(⬆️)</strong> in Safari's bottom bar.</div></div>
            <div class="install-step"><span>2</span><div>Scroll down and tap <strong>"Add to Home Screen"</strong>, then tap <strong>Add</strong>.</div></div>
          </div>
        ` : isAndroid ? `
          <div class="install-steps">
            <div class="install-step"><span>1</span><div>Open this site in <strong>Google Chrome</strong> using <strong>HTTPS</strong> (refresh once if this is your first visit).</div></div>
            <div class="install-step"><span>2</span><div>Tap Chrome's <strong>(⋮)</strong> menu → tap <strong>"Install app"</strong> (or <strong>"Add to Home screen" → "Install"</strong>).</div></div>
          </div>
        ` : `
          <div class="install-steps">
            <div class="install-step"><span>1</span><div>In Chrome or Edge on Android/Desktop, open the browser menu <strong>(⋮)</strong> or click the <strong>Install icon</strong> in the address bar.</div></div>
            <div class="install-step"><span>2</span><div>On iPhone/iPad Safari, tap <strong>Share (⬆️)</strong> → <strong>Add to Home Screen</strong>.</div></div>
          </div>
        `}
        <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:18px">
          <button class="btn btn-primary" id="install-done-btn">Got it</button>
        </div>
      </div>
    </div>
  `;
  const close = () => { modalEl.innerHTML = ''; };
  document.getElementById('install-close-x')?.addEventListener('click', close);
  document.getElementById('install-done-btn')?.addEventListener('click', close);
  document.getElementById('install-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'install-backdrop') close();
  });
}

function downloadAndroidApk() {
  const link = document.createElement('a');
  link.href = '/downloads/RankRush.apk';
  link.download = 'RankRush.apk';
  document.body.appendChild(link);
  link.click();
  link.remove();
  showToast('Downloading RankRush.apk… Open it from your Downloads to install!', 'success');
}

async function triggerInstallApp() {
  sound.click();
  const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent || '');
  if (isIOS) {
    openInstallHelpModal();
    return;
  }
  downloadAndroidApk();
}

// ---------------- UTILITIES ----------------
function showToast(message, type = 'info') {
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = message;
  toastEl.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

function showFloatingReaction({ avatar, nickname, emoji }) {
  const el = document.createElement('div');
  el.className = 'reaction-bubble';
  el.innerHTML = `<span class="rx-emoji">${escapeHtml(emoji)}</span><span>${escapeHtml(avatar || '')} ${escapeHtml(nickname)}</span>`;
  reactionEl.appendChild(el);
  sound.emote();
  setTimeout(() => el.remove(), 2700);
}

function clearTimers() {
  if (state.tickInterval) {
    clearInterval(state.tickInterval);
    state.tickInterval = null;
  }
  if (state.autoNextTimer) {
    clearTimeout(state.autoNextTimer);
    state.autoNextTimer = null;
  }
  if (Array.isArray(state.botTimers)) {
    state.botTimers.forEach(t => clearTimeout(t));
  }
  state.botTimers = [];
}

function getTopicById(id) {
  return state.meta?.topics?.find(t => t.id === id) || { id, name: id, shortName: id, color: '#6366f1', accentBg: 'rgba(99,102,241,0.14)', icon: 'trophy' };
}

function startCountdown(limitSec, onExpire) {
  if (state.tickInterval) clearInterval(state.tickInterval);
  state.timeLimit = limitSec;
  state.timeLeft = limitSec;
  state.lastTickSec = Math.ceil(limitSec);
  if (!limitSec || limitSec <= 0) {
    updateTimerUI();
    return;
  }
  const startedAt = performance.now();
  updateTimerUI();
  state.tickInterval = setInterval(() => {
    const elapsed = (performance.now() - startedAt) / 1000;
    const rem = Math.max(0, limitSec - elapsed);
    state.timeLeft = rem;
    const ceilSec = Math.ceil(rem);
    if (ceilSec !== state.lastTickSec) {
      state.lastTickSec = ceilSec;
      if (ceilSec > 0 && ceilSec <= 5) {
        sound.tick();
      }
    }
    updateTimerUI();
    if (rem <= 0) {
      clearInterval(state.tickInterval);
      state.tickInterval = null;
      if (typeof onExpire === 'function') onExpire();
    }
  }, 100);
}

function updateTimerUI() {
  const ring = document.getElementById('timer-ring');
  const fg = document.getElementById('timer-ring-fg');
  const txt = document.getElementById('timer-ring-text');
  if (!ring || !fg || !txt) return;
  if (!state.timeLimit || state.timeLimit <= 0) {
    txt.textContent = '∞';
    fg.style.strokeDashoffset = '0';
    ring.classList.remove('warn', 'danger');
    return;
  }
  const circumference = 2 * Math.PI * 28;
  const pct = Math.max(0, Math.min(1, state.timeLeft / state.timeLimit));
  fg.style.strokeDasharray = `${circumference}`;
  fg.style.strokeDashoffset = `${circumference * (1 - pct)}`;
  txt.textContent = String(Math.ceil(state.timeLeft));
  ring.classList.toggle('warn', state.timeLeft <= Math.max(6, state.timeLimit * 0.4) && state.timeLeft > 5);
  ring.classList.toggle('danger', state.timeLeft <= 5 && state.timeLeft >= 0);
}

async function copyText(text, successMsg = 'Copied to clipboard!') {
  try {
    await navigator.clipboard.writeText(text);
    showToast(successMsg, 'success');
  } catch {
    showToast(text, 'info');
  }
}

async function syncStatsToServer() {
  try {
    const p = state.profile;
    const t = getEquippedTitle(p);
    if (state.auth?.uniqueId && state.auth?.token) {
      const res = await fetch('/api/auth/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uniqueId: state.auth.uniqueId,
          token: state.auth.token,
          profile: p,
          titleName: t.name,
          titleColor: t.color
        })
      });
      if (res.status === 401) {
        state.auth = null;
        saveAuth(null);
      }
      return;
    }
    await fetch('/api/leaderboard/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        playerId: p.playerId,
        nickname: p.nickname,
        avatar: p.avatar,
        title: t.name,
        titleColor: t.color,
        targetExam: p.targetExam || '',
        stateRegion: p.stateRegion || '',
        college: p.college || '',
        rating: p.rating,
        xp: p.xp,
        totalCorrect: p.totalCorrect,
        totalAnswered: p.totalCorrect + p.totalWrong,
        wins: p.wins,
        matchesPlayed: p.matchesPlayed,
        bestCombo: p.bestCombo,
        dayStreak: p.currentDayStreak
      })
    });
  } catch {
    // non-blocking
  }
}

// ---------------- SOCKET.IO ----------------
function ensureSocket() {
  if (state.socket) return state.socket;
  if (typeof window.io !== 'function') {
    showToast('Multiplayer server connection unavailable.', 'error');
    return null;
  }
  const RENDER_BACKEND_URL = 'https://rankrush-swy1.onrender.com';
  const socketTarget = window.location.hostname.endsWith('.vercel.app') ? RENDER_BACKEND_URL : undefined;
  const socketOpts = {
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 800,
    reconnectionDelayMax: 4000,
    timeout: 20000
  };
  const socket = socketTarget ? window.io(socketTarget, socketOpts) : window.io(socketOpts);
  state.socket = socket;

  function setConnectionIssue(issue) {
    state.mpConnectionIssue = issue;
    updateConnectionBannerUI();
  }

  function handleRoomLost(msg) {
    clearTimers();
    state.mpConnectionIssue = null;
    state.room = null;
    state.mpQuestion = null;
    state.mpReveal = null;
    state.view = 'home';
    render();
    showToast(msg || 'Room expired or closed.', 'error');
  }

  function requestRoomSync(retryOnFail = true) {
    if (!state.room) return;
    if (!state.socket?.connected) {
      setConnectionIssue({
        title: navigator.onLine ? 'Connection lost — reconnecting…' : 'You are offline',
        detail: navigator.onLine
          ? 'Waiting for socket reconnection to sync the match.'
          : 'Check your mobile data or Wi-Fi connection.'
      });
      try { state.socket?.connect(); } catch {}
      return;
    }

    let settled = false;
    const ackTimer = setTimeout(() => {
      if (settled) return;
      settled = true;
      setConnectionIssue({
        title: 'Match sync timed out',
        detail: 'Server did not respond within 5s (slow network or server restarted). Tap Retry Sync.'
      });
    }, 5000);

    state.socket.emit('room:sync', {}, (res) => {
      if (settled) return;
      settled = true;
      clearTimeout(ackTimer);
      if (res && !res.ok) {
        if (retryOnFail) {
          setTimeout(() => requestRoomSync(false), 1200);
          return;
        }
        handleRoomLost(res.error || 'Room connection ended.');
        return;
      }
      setConnectionIssue(null);
    });
  }

  socket.on('disconnect', (reason) => {
    if (state.room && (state.view === 'lobby' || state.view === 'quiz')) {
      const msg = !navigator.onLine
        ? 'Your device went offline. Waiting for internet…'
        : `Network hiccup (${reason || 'disconnected'}). Reconnecting to Room ${state.room.code}…`;
      setConnectionIssue({
        title: 'Connection interrupted',
        detail: msg
      });
      showToast('Connection hiccup — reconnecting to match…', 'warn');
    }
  });

  socket.on('connect_error', (err) => {
    if (state.room && (state.view === 'lobby' || state.view === 'quiz')) {
      setConnectionIssue({
        title: 'Cannot reach match server',
        detail: !navigator.onLine
          ? 'No internet connection detected. Turn on Wi-Fi or mobile data.'
          : `Network error: ${err?.message || 'Unable to connect to server'}. Retrying…`
      });
    }
  });

  function attemptRejoin(retryOnFail = true) {
    if (!state.room?.code || (state.view !== 'lobby' && state.view !== 'quiz')) {
      setConnectionIssue(null);
      return;
    }
    socket.emit('room:rejoin', {
      code: state.room.code,
      playerId: state.profile.playerId
    }, (res) => {
      if (!res?.ok) {
        if (retryOnFail) {
          setTimeout(() => attemptRejoin(false), 1200);
          return;
        }
        handleRoomLost(res?.error || 'Room expired or closed.');
        return;
      }
      setConnectionIssue(null);
      state.room = res.room;
      if (res.phase === 'playing' && res.question) {
        const pendingPick = state.mpQuestionIndex === res.questionIndex ? state.mpSelectedOption : null;
        clearTimers();
        state.mpQuestion = res.question;
        state.mpQuestionIndex = res.questionIndex;
        state.mpTotalQuestions = res.totalQuestions;
        state.mpSelectedOption = res.selectedOption ?? pendingPick ?? null;
        state.mpReveal = null;
        state.view = 'quiz';
        render();
        if (pendingPick !== null && (res.selectedOption === null || res.selectedOption === undefined)) {
          socket.emit('game:answer', { optionIndex: pendingPick });
        }
        startCountdown(res.timePerQuestion, () => {
          state.autoNextTimer = setTimeout(() => {
            if (state.view === 'quiz' && !state.mpReveal && state.mpQuestionIndex === res.questionIndex) {
              requestRoomSync();
            }
          }, 1200);
        });
      } else if (res.phase === 'reveal' && res.reveal) {
        clearTimers();
        state.mpQuestion = res.question || state.mpQuestion;
        state.mpQuestionIndex = res.questionIndex;
        state.mpTotalQuestions = res.totalQuestions;
        state.mpReveal = res.reveal;
        state.view = 'quiz';
        render();
        state.autoNextTimer = setTimeout(requestRoomSync, 3000);
      } else if (res.phase === 'finished') {
        requestRoomSync();
      } else if (state.view === 'lobby') {
        render();
      }
    });
  }

  socket.on('connect', () => {
    attemptRejoin(true);
  });

  window.addEventListener('offline', () => {
    if (state.room && (state.view === 'lobby' || state.view === 'quiz')) {
      setConnectionIssue({
        title: 'You are offline',
        detail: 'Internet connection lost. Reconnect to continue the match.'
      });
    }
  });

  window.addEventListener('online', () => {
    if (state.room && (state.view === 'lobby' || state.view === 'quiz')) {
      if (!socket.connected) socket.connect();
      else attemptRejoin(true);
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state.room && (state.view === 'lobby' || state.view === 'quiz')) {
      if (!socket.connected) socket.connect();
      else attemptRejoin(true);
    }
  });

  socket.on('room:updated', (room) => {
    state.room = room;
    if (state.view === 'lobby') render();
  });

  socket.on('game:rematch', ({ room, hostName } = {}) => {
    if (!room) return;
    clearTimers();
    state.room = room;
    state.mpQuestion = null;
    state.mpReveal = null;
    state.mpSelectedOption = null;
    if (['results', 'quiz', 'lobby'].includes(state.view)) {
      state.view = 'lobby';
      render();
      showToast(`${hostName ? `${hostName} started a rematch` : 'Rematch ready'} in Room ${room.code}!`, 'info');
    }
  });

  socket.on('room:toast', ({ message }) => {
    showToast(message, 'info');
  });

  socket.on('game:question', (payload) => {
    clearTimers();
    setConnectionIssue(null);
    if (payload?.question?.id) recordSeenQuestions(payload.question);
    state.room = payload.room;
    state.mpQuestion = payload.question;
    state.mpQuestionIndex = payload.questionIndex;
    state.mpTotalQuestions = payload.totalQuestions;
    state.mpSelectedOption = null;
    state.mpReveal = null;
    state.view = 'quiz';
    render();
    startCountdown(payload.timePerQuestion, () => {
      state.autoNextTimer = setTimeout(() => {
        if (state.view === 'quiz' && !state.mpReveal && state.mpQuestionIndex === payload.questionIndex) {
          requestRoomSync();
        }
      }, 1500);
    });
  });

  socket.on('game:player-answered', (payload) => {
    if (state.room) {
      state.room.players = payload.players;
    }
    if (state.view === 'quiz' && state.game === null) {
      updateLiveSidebar();
    }
  });

  socket.on('game:reveal', (payload) => {
    clearTimers();
    setConnectionIssue(null);
    state.room = payload.room;
    state.mpReveal = payload;
    const me = state.room.players.find(p => p.id === state.socket.id || p.playerId === state.profile.playerId);
    if (me) {
      if (me.lastAnswer === payload.correctIndex) sound.correct(me.streak || 1);
      else sound.wrong();
    }
    render();
    const expectedIdx = state.mpQuestionIndex;
    state.autoNextTimer = setTimeout(() => {
      if (state.view === 'quiz' && state.mpReveal && state.mpQuestionIndex === expectedIdx) {
        requestRoomSync();
      }
    }, (payload.autoNextMs || 4800) + 1200);
  });

  socket.on('game:finished', (payload) => {
    clearTimers();
    state.room = payload.room;
    sound.victory();
    const myEntry = payload.standings.find(p => p.id === state.socket.id || p.playerId === state.profile.playerId);
    const myIdForReview = myEntry?.id || state.socket.id;
    const perTopic = {};
    let totalTimeForCorrect = 0;
    let correctCount = 0;

    const review = payload.review.map(item => {
      const myAnsObj = item.answersByPlayer.find(a => a.id === myIdForReview || a.id === state.socket.id);
      const chosen = myAnsObj ? myAnsObj.chosen : -1;
      if (!perTopic[item.topic]) perTopic[item.topic] = { correct: 0, wrong: 0, skipped: 0 };
      if (chosen === item.answer) {
        perTopic[item.topic].correct++;
        correctCount++;
        updateRevisionQueue(state.profile, item, true);
      } else if (chosen === -1) {
        perTopic[item.topic].skipped++;
      } else {
        perTopic[item.topic].wrong++;
        updateRevisionQueue(state.profile, item, false);
      }
      return { ...item, chosen };
    });

    const beatHardBot = myEntry?.rank === 1 && payload.standings.some(p => p.playerId === 'bot-kronos');
    const summary = recordMatchResult(state.profile, {
      mode: 'multiplayer',
      topics: state.room.settings.topics,
      score: myEntry?.score || 0,
      rank: myEntry?.rank || payload.standings.length,
      totalPlayers: payload.standings.length,
      correct: myEntry?.correct || 0,
      wrong: myEntry?.wrong || 0,
      skipped: myEntry?.skipped || 0,
      bestStreak: myEntry?.bestStreak || 0,
      avgTime: myEntry?.avgTime || totalTimeForCorrect / Math.max(1, correctCount),
      beatHardBot,
      perTopic
    });
    syncStatsToServer();

    state.results = {
      mode: 'multiplayer',
      standings: payload.standings,
      meId: state.socket.id,
      review,
      ...summary
    };
    state.reviewFilter = 'all';
    state.view = 'results';
    render();
    if (myEntry?.rank === 1 || summary.newlyUnlocked.length > 0) burstConfetti();
  });

  socket.on('game:reaction', (payload) => {
    showFloatingReaction(payload);
  });

  return socket;
}

// ---------------- LOCAL BOT & SOLO ENGINE ----------------
function scoreAnswer({ isCorrect, timeTakenSec, timeLimitSec, streak, negativeMarking }) {
  if (isCorrect) {
    if (!timeLimitSec || timeLimitSec <= 0) {
      return 100 + Math.min(Math.max(0, streak - 1), 4) * 15;
    }
    const ratioLeft = Math.max(0, Math.min(1, (timeLimitSec - timeTakenSec) / timeLimitSec));
    const speedBonus = Math.round(ratioLeft * 60);
    const streakBonus = Math.min(Math.max(0, streak - 1), 4) * 15;
    return 100 + speedBonus + streakBonus;
  }
  return negativeMarking ? -25 : 0;
}

async function startCustomSoloSession({
  questions = [],
  settings = {},
  sessionLabel = 'Practice Session',
  examPattern = null,
  isDaily = false
} = {}) {
  clearTimers();
  if (!questions.length) {
    showToast('No questions available for this session yet.', 'warn');
    return;
  }
  const mergedSettings = {
    topics: [...new Set(questions.map(q => q.topic))],
    examTag: settings.examTag || 'All',
    difficulty: settings.difficulty || 'mixed',
    questionCount: questions.length,
    timePerQuestion: settings.timePerQuestion ?? 30,
    negativeMarking: Boolean(settings.negativeMarking),
    showExplanations: settings.showExplanations !== false,
    selectedBots: [],
    botCount: 0
  };
  const identity = getPublicIdentity(state.profile);
  const players = [
    {
      id: 'me',
      playerId: identity.playerId,
      nickname: identity.nickname,
      avatar: identity.avatar,
      title: identity.title,
      titleColor: identity.titleColor,
      isBot: false,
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
    }
  ];
  state.game = {
    mode: 'solo',
    settings: mergedSettings,
    sessionLabel,
    examPattern,
    isDaily,
    questions,
    currentIndex: 0,
    phase: 'playing',
    questionStartedAt: Date.now(),
    players,
    responses: questions.map(() => ({ chosen: null, flagged: false, timeSec: 0, revealed: false, delta: 0 })),
    botBanter: null
  };
  state.room = null;
  state.view = 'quiz';
  startLocalRound();
}

async function launchExamMock(examId, kind = 'mini') {
  const path = getExamPath(examId);
  state.profile.targetExam = path.id;
  saveProfile(state.profile);
  syncStatsToServer();
  const cfg = kind === 'full' ? path.fullMock : path.miniMock;
  try {
    const res = await fetch('/api/questions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topics: path.topics,
        difficulty: 'mixed',
        examTag: path.id,
        count: cfg.count,
        excludeIds: getRecentQuestionIds()
      })
    });
    const data = await res.json();
    if (data.questions?.length) recordSeenQuestions(data.questions);
    await startCustomSoloSession({
      questions: data.questions || [],
      settings: {
        examTag: path.id,
        timePerQuestion: cfg.timePerQ,
        negativeMarking: cfg.negativeMarking,
        showExplanations: kind !== 'full'
      },
      sessionLabel: kind === 'full' ? `${path.name} — ${cfg.label}` : `${path.name} Mini Mock`,
      examPattern: kind === 'full' ? { examName: path.name, cutoffPct: cfg.cutoffPct, totalMinutes: cfg.totalMinutes } : null
    });
  } catch {
    showToast('Could not load mock test questions.', 'error');
  }
}

async function launchDailyChallenge(count = 15, label = 'Daily GK & Exam Challenge') {
  const seed = count >= 30 ? `monthly-${todayKey().slice(0, 7)}` : `daily-${todayKey()}`;
  try {
    const res = await fetch('/api/questions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topics: ['history', 'geography', 'competitive', 'aptitude'],
        difficulty: 'mixed',
        examTag: 'All',
        count,
        seed
      })
    });
    const data = await res.json();
    await startCustomSoloSession({
      questions: data.questions || [],
      settings: { timePerQuestion: 25, negativeMarking: true, showExplanations: true },
      sessionLabel: label,
      isDaily: count < 30
    });
  } catch {
    showToast('Could not load Daily Challenge.', 'error');
  }
}

function launchSmartRevision(onlyDue = true) {
  const rev = getRevisionStats(state.profile);
  const pool = onlyDue ? rev.due : [...rev.due, ...rev.upcoming];
  if (!pool.length) {
    showToast(onlyDue ? 'Zero due items today! Practice or review saved mistakes.' : 'No missed questions saved yet — play a round first!', 'info');
    return;
  }
  const questions = pool.slice(0, 20).map(item => ({
    id: item.id,
    topic: item.topic,
    subtopic: item.subtopic,
    examTag: item.examTag,
    difficulty: item.difficulty,
    question: item.question,
    options: item.options,
    answer: item.answer,
    explanation: item.explanation
  }));
  startCustomSoloSession({
    questions,
    settings: { timePerQuestion: 0, negativeMarking: false, showExplanations: true },
    sessionLabel: onlyDue ? 'Smart Revision (Due Today)' : 'Smart Revision (All Saved Mistakes)'
  });
}

async function launchTopicDrill(topicId, count = 15) {
  try {
    const res = await fetch('/api/questions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topics: [topicId],
        difficulty: 'mixed',
        examTag: 'All',
        count,
        excludeIds: getRecentQuestionIds()
      })
    });
    const data = await res.json();
    if (data.questions?.length) recordSeenQuestions(data.questions);
    const tName = getTopicById(topicId).name;
    await startCustomSoloSession({
      questions: data.questions || [],
      settings: { timePerQuestion: 25, negativeMarking: false, showExplanations: true },
      sessionLabel: `Weakness Drill: ${tName}`
    });
  } catch {
    showToast('Could not load topic drill.', 'error');
  }
}

async function startLocalMatch(mode) {
  clearTimers();
  const s = state.settings;
  if (!s.topics.length) {
    showToast('Select at least one topic!', 'warn');
    return;
  }
  try {
    const res = await fetch('/api/questions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topics: s.topics,
        difficulty: s.difficulty,
        examTag: s.examTag,
        region: s.region || 'both',
        count: s.questionCount,
        excludeIds: getRecentQuestionIds()
      })
    });
    const data = await res.json();
    if (!data.questions || !data.questions.length) {
      showToast('No questions matched those filters.', 'error');
      return;
    }
    recordSeenQuestions(data.questions);

    const identity = getPublicIdentity(state.profile);
    const players = [
      {
        id: 'me',
        playerId: identity.playerId,
        nickname: identity.nickname,
        avatar: identity.avatar,
        title: identity.title,
        titleColor: identity.titleColor,
        isBot: false,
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
      }
    ];

    if (mode === 'bot') {
      const chosenIds = s.selectedBots.length ? s.selectedBots : ['bot-vortex'];
      chosenIds.forEach(botId => {
        const bp = state.meta.bots.find(b => b.id === botId);
        if (!bp) return;
        players.push({
          id: bp.id,
          playerId: bp.id,
          nickname: bp.name,
          avatar: bp.avatar,
          title: bp.nickname,
          titleColor: bp.color,
          isBot: true,
          botProfile: bp,
          score: 0,
          prevRank: players.length + 1,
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
      });
    }

    state.game = {
      mode, // 'bot' | 'solo'
      settings: { ...s },
      questions: data.questions,
      currentIndex: 0,
      phase: 'playing', // playing | reveal
      questionStartedAt: Date.now(),
      players,
      responses: data.questions.map(() => ({ chosen: null, flagged: false, timeSec: 0, revealed: false, delta: 0 })),
      botBanter: null
    };
    state.room = null;
    state.view = 'quiz';
    startLocalRound();
  } catch {
    showToast('Could not load questions from server.', 'error');
  }
}

function getLocalStandings(game) {
  return [...game.players]
    .sort((a, b) => b.score - a.score || b.correct - a.correct || a.totalTimeSec - b.totalTimeSec)
    .map((p, idx) => ({
      ...p,
      rank: idx + 1,
      avgTime: p.correct > 0 ? +(p.totalTimeSec / p.correct).toFixed(1) : 0
    }));
}

function startLocalRound() {
  clearTimers();
  const game = state.game;
  if (!game) return;
  const q = game.questions[game.currentIndex];
  const resp = game.responses[game.currentIndex];
  game.botBanter = null;

  if (game.mode === 'solo') {
    game.phase = resp.revealed ? 'reveal' : 'playing';
    game.questionStartedAt = Date.now();
    render();
    if (game.settings.timePerQuestion > 0 && !resp.revealed) {
      startCountdown(game.settings.timePerQuestion, () => {
        if (game.mode === 'solo' && game.responses[game.currentIndex].chosen === null) {
          if (game.settings.showExplanations) {
            revealSoloCurrent(true);
          } else {
            nextLocalQuestion();
          }
        }
      });
    } else {
      state.timeLimit = 0;
      state.timeLeft = 0;
      updateTimerUI();
    }
    return;
  }

  // Bot mode
  const prevOrder = getLocalStandings(game);
  prevOrder.forEach(s => {
    const p = game.players.find(pl => pl.id === s.id);
    if (p) {
      p.prevRank = s.rank;
      p.answeredCurrent = false;
      p.lastAnswer = null;
      p.lastDelta = 0;
    }
  });

  game.phase = 'playing';
  game.questionStartedAt = Date.now();
  render();

  const limit = game.settings.timePerQuestion > 0 ? game.settings.timePerQuestion : 20;
  startCountdown(limit, () => {
    revealBotRound();
  });

  // Schedule each bot's answer
  for (const bot of game.players.filter(p => p.isBot)) {
    const bp = bot.botProfile;
    const ratio = bp.minTimeRatio + Math.random() * (bp.maxTimeRatio - bp.minTimeRatio);
    const delayMs = Math.max(900, Math.round(limit * 1000 * ratio));
    const timer = setTimeout(() => {
      if (!state.game || state.game.phase !== 'playing' || bot.answeredCurrent) return;
      const right = Math.random() < bp.accuracy;
      let pick = q.answer;
      if (!right) {
        const wrongs = [0, 1, 2, 3].filter(i => i !== q.answer);
        pick = wrongs[Math.floor(Math.random() * wrongs.length)];
      }
      applyLocalPlayerAnswer(bot, pick, limit);
    }, delayMs);
    state.botTimers.push(timer);
  }
}

function applyLocalPlayerAnswer(player, optionIdx, limitSec) {
  const game = state.game;
  if (!game || game.phase !== 'playing' || player.answeredCurrent) return;
  const q = game.questions[game.currentIndex];
  const elapsed = Math.max(0.3, (Date.now() - game.questionStartedAt) / 1000);
  const clamped = limitSec > 0 ? Math.min(limitSec, elapsed) : elapsed;
  const isCorrect = optionIdx === q.answer;

  player.answeredCurrent = true;
  player.lastAnswer = optionIdx;

  if (optionIdx === -1) {
    player.skipped++;
    player.streak = 0;
    player.lastDelta = 0;
  } else if (isCorrect) {
    player.correct++;
    player.streak++;
    player.bestStreak = Math.max(player.bestStreak, player.streak);
    player.totalTimeSec += clamped;
    const pts = scoreAnswer({
      isCorrect: true,
      timeTakenSec: clamped,
      timeLimitSec: limitSec,
      streak: player.streak,
      negativeMarking: game.settings.negativeMarking
    });
    player.score += pts;
    player.lastDelta = pts;
  } else {
    player.wrong++;
    player.streak = 0;
    const pts = scoreAnswer({
      isCorrect: false,
      timeTakenSec: clamped,
      timeLimitSec: limitSec,
      streak: 0,
      negativeMarking: game.settings.negativeMarking
    });
    player.score = Math.max(0, player.score + pts);
    player.lastDelta = pts;
  }

  if (!player.isBot) {
    const resp = game.responses[game.currentIndex];
    resp.chosen = optionIdx;
    resp.timeSec = clamped;
    resp.delta = player.lastDelta;
    if (isCorrect) sound.correct(player.streak);
    else sound.wrong();
  }

  updateLiveSidebar();

  // In Battle Robot mode, as soon as the human submits their answer,
  // end the timer immediately, resolve all remaining bots right away, and reveal!
  if (!player.isBot && game.mode === 'bot') {
    const remainingBots = game.players.filter(p => p.isBot && !p.answeredCurrent);
    for (const bot of remainingBots) {
      const bp = bot.botProfile;
      const right = Math.random() < bp.accuracy;
      let pick = q.answer;
      if (!right) {
        const wrongs = [0, 1, 2, 3].filter(i => i !== q.answer);
        pick = wrongs[Math.floor(Math.random() * wrongs.length)];
      }
      const simRatio = bp.minTimeRatio + Math.random() * (bp.maxTimeRatio - bp.minTimeRatio);
      const simTime = limitSec > 0 ? Math.min(limitSec, Math.max(0.5, limitSec * simRatio)) : 4;
      bot.answeredCurrent = true;
      bot.lastAnswer = pick;
      if (pick === q.answer) {
        bot.correct++;
        bot.streak++;
        bot.bestStreak = Math.max(bot.bestStreak, bot.streak);
        bot.totalTimeSec += simTime;
        const bPts = scoreAnswer({
          isCorrect: true,
          timeTakenSec: simTime,
          timeLimitSec: limitSec,
          streak: bot.streak,
          negativeMarking: game.settings.negativeMarking
        });
        bot.score += bPts;
        bot.lastDelta = bPts;
      } else {
        bot.wrong++;
        bot.streak = 0;
        const bPts = scoreAnswer({
          isCorrect: false,
          timeTakenSec: simTime,
          timeLimitSec: limitSec,
          streak: 0,
          negativeMarking: game.settings.negativeMarking
        });
        bot.score = Math.max(0, bot.score + bPts);
        bot.lastDelta = bPts;
      }
    }
    revealBotRound();
    return;
  }

  if (game.players.every(p => p.answeredCurrent)) {
    revealBotRound();
  } else if (!player.isBot) {
    render();
  }
}

function revealSoloCurrent(fromTimeout = false) {
  const game = state.game;
  if (!game) return;
  if (state.tickInterval) {
    clearInterval(state.tickInterval);
    state.tickInterval = null;
  }
  const resp = game.responses[game.currentIndex];
  if (fromTimeout && resp.chosen === null) {
    resp.chosen = -1;
    sound.wrong();
  }
  resp.revealed = true;
  game.phase = 'reveal';
  render();
}

function handleSoloOptionPick(optionIdx) {
  const game = state.game;
  if (!game || game.mode !== 'solo') return;
  const resp = game.responses[game.currentIndex];
  if (resp.revealed && game.settings.showExplanations) return;
  const q = game.questions[game.currentIndex];
  const elapsed = Math.max(0.3, (Date.now() - game.questionStartedAt) / 1000);
  resp.chosen = optionIdx;
  resp.timeSec = elapsed;

  if (game.settings.showExplanations) {
    if (optionIdx === q.answer) sound.correct(1);
    else sound.wrong();
    revealSoloCurrent(false);
  } else {
    sound.click();
    render();
  }
}

function revealBotRound() {
  const game = state.game;
  if (!game || game.phase !== 'playing') return;
  clearTimers();
  const q = game.questions[game.currentIndex];

  for (const p of game.players) {
    if (!p.answeredCurrent) {
      p.answeredCurrent = true;
      p.skipped++;
      p.streak = 0;
      p.lastAnswer = -1;
      p.lastDelta = 0;
      if (!p.isBot) {
        game.responses[game.currentIndex].chosen = -1;
      }
    }
  }

  const ordered = getLocalStandings(game);
  ordered.forEach(s => {
    const p = game.players.find(pl => pl.id === s.id);
    if (p) p.rankDelta = (p.prevRank || s.rank) - s.rank;
  });

  // Competitive bot banter
  const leadBot = game.players.find(p => p.isBot);
  if (leadBot?.botProfile) {
    const pool = leadBot.lastAnswer === q.answer
      ? leadBot.botProfile.taunts.correct
      : leadBot.botProfile.taunts.wrong;
    game.botBanter = {
      nickname: leadBot.nickname,
      avatar: leadBot.avatar,
      text: pool[Math.floor(Math.random() * pool.length)]
    };
  }

  game.phase = 'reveal';
  render();
}

function nextLocalQuestion() {
  const game = state.game;
  if (!game) return;
  if (game.currentIndex + 1 >= game.questions.length) {
    finishLocalMatch();
    return;
  }
  game.currentIndex += 1;
  startLocalRound();
}

function finishLocalMatch() {
  clearTimers();
  const game = state.game;
  if (!game) return;

  const perTopic = {};
  let correct = 0;
  let wrong = 0;
  let skipped = 0;
  let streak = 0;
  let bestStreak = 0;
  let totalTimeCorrect = 0;
  let score = 0;

  if (game.mode === 'solo') {
    const review = game.questions.map((q, idx) => {
      const resp = game.responses[idx];
      const chosen = resp.chosen === null ? -1 : resp.chosen;
      if (!perTopic[q.topic]) perTopic[q.topic] = { correct: 0, wrong: 0, skipped: 0 };
      if (chosen === q.answer) {
        correct++;
        streak++;
        bestStreak = Math.max(bestStreak, streak);
        totalTimeCorrect += resp.timeSec || 0;
        perTopic[q.topic].correct++;
        updateRevisionQueue(state.profile, q, true);
        score += scoreAnswer({
          isCorrect: true,
          timeTakenSec: resp.timeSec || 0,
          timeLimitSec: game.settings.timePerQuestion,
          streak,
          negativeMarking: game.settings.negativeMarking
        });
      } else if (chosen === -1) {
        skipped++;
        streak = 0;
        perTopic[q.topic].skipped++;
      } else {
        wrong++;
        streak = 0;
        perTopic[q.topic].wrong++;
        updateRevisionQueue(state.profile, q, false);
        score = Math.max(0, score + scoreAnswer({
          isCorrect: false,
          timeTakenSec: 0,
          timeLimitSec: 0,
          streak: 0,
          negativeMarking: game.settings.negativeMarking
        }));
      }
      return { ...q, chosen };
    });

    const me = {
      ...getPublicIdentity(state.profile),
      id: 'me',
      rank: 1,
      score,
      correct,
      wrong,
      skipped,
      bestStreak,
      avgTime: correct > 0 ? +(totalTimeCorrect / correct).toFixed(1) : 0
    };

    const summary = recordMatchResult(state.profile, {
      mode: 'solo',
      topics: game.settings.topics,
      score,
      rank: 1,
      totalPlayers: 1,
      correct,
      wrong,
      skipped,
      bestStreak,
      avgTime: me.avgTime,
      perTopic
    });
    if (game.isDaily) {
      state.profile.dailyChallengeDone = state.profile.dailyChallengeDone || {};
      state.profile.dailyChallengeDone[todayKey()] = { score, correct, total: game.questions.length };
      saveProfile(state.profile);
    }
    syncStatsToServer();
    sound.victory();

    state.results = {
      mode: 'solo',
      sessionLabel: game.sessionLabel || '',
      examPattern: game.examPattern || null,
      standings: [me],
      meId: 'me',
      review,
      ...summary
    };
    state.game = null;
    state.reviewFilter = 'all';
    state.view = 'results';
    render();
    if (correct / game.questions.length >= 0.8 || summary.newlyUnlocked.length > 0) burstConfetti();
    return;
  }

  // Bot mode
  const standings = getLocalStandings(game);
  const me = standings.find(p => p.id === 'me');
  const review = game.questions.map((q, idx) => {
    const resp = game.responses[idx];
    const chosen = resp.chosen === null ? -1 : resp.chosen;
    if (!perTopic[q.topic]) perTopic[q.topic] = { correct: 0, wrong: 0, skipped: 0 };
    if (chosen === q.answer) {
      perTopic[q.topic].correct++;
      updateRevisionQueue(state.profile, q, true);
    } else if (chosen === -1) {
      perTopic[q.topic].skipped++;
    } else {
      perTopic[q.topic].wrong++;
      updateRevisionQueue(state.profile, q, false);
    }
    return { ...q, chosen };
  });

  const beatHardBot = me.rank === 1 && standings.some(p => p.id === 'bot-kronos');
  const summary = recordMatchResult(state.profile, {
    mode: 'bot',
    topics: game.settings.topics,
    score: me.score,
    rank: me.rank,
    totalPlayers: standings.length,
    correct: me.correct,
    wrong: me.wrong,
    skipped: me.skipped,
    bestStreak: me.bestStreak,
    avgTime: me.avgTime,
    beatHardBot,
    perTopic
  });
  syncStatsToServer();
  sound.victory();

  state.results = {
    mode: 'bot',
    standings,
    meId: 'me',
    review,
    ...summary
  };
  state.game = null;
  state.reviewFilter = 'all';
  state.view = 'results';
  render();
  if (me.rank === 1 || summary.newlyUnlocked.length > 0) burstConfetti();
}

// ---------------- LEADERBOARD FETCH ----------------
async function fetchLeaderboard(sort = state.lbSort) {
  state.lbSort = sort;
  state.lbLoading = true;
  if (state.view === 'leaderboard') render();
  try {
    const qs = new URLSearchParams({
      sort,
      exam: state.lbExam || 'All',
      state: state.lbState || 'All',
      college: state.lbCollege || ''
    });
    const res = await fetch(`/api/leaderboard?${qs.toString()}`);
    const data = await res.json();
    state.lbRows = data.leaderboard || [];
    state.lbFilters = data.filters || { exams: [], states: [], colleges: [] };
  } catch {
    state.lbRows = [];
  } finally {
    state.lbLoading = false;
    if (state.view === 'leaderboard') render();
  }
}

// ---------------- TOPBAR ----------------
function renderTopbar() {
  const p = state.profile;
  const lvl = getLevelInfo(p.xp);
  const inMatch = state.view === 'quiz' || state.view === 'lobby';
  topbarEl.innerHTML = `
    <button class="brand" data-nav="home" title="RankRush Home">
      <span class="brand-mark">⚡</span>
      <span>RankRush</span>
    </button>

    <nav class="nav-links" aria-label="Main navigation">
      <button class="nav-btn ${['home', 'setup', 'lobby', 'quiz', 'results'].includes(state.view) ? 'active' : ''}" data-nav="home">
        ${icon('swords')} <span class="nav-label">Arena</span>
      </button>
      <button class="nav-btn ${state.view === 'coach' ? 'active' : ''}" data-nav="coach">
        🧠 <span class="nav-label">AI Coach</span>${getRevisionStats(p).due.length ? `<span class="nav-dot">${getRevisionStats(p).due.length}</span>` : ''}
      </button>
      <button class="nav-btn ${state.view === 'leaderboard' ? 'active' : ''}" data-nav="leaderboard">
        ${icon('trophy')} <span class="nav-label">Leaderboard</span>
      </button>
      <button class="nav-btn ${state.view === 'stats' ? 'active' : ''}" data-nav="stats">
        ${icon('barChart')} <span class="nav-label">Progress</span>
      </button>
    </nav>

    <div class="topbar-right">
      ${!isAppInstalled() ? `
        <button class="install-pill-btn is-ready" id="btn-install-app" title="Download RankRush Android APK">
          ${icon('download')} <span class="install-pill-label">Get APK</span>
        </button>
      ` : ''}
      <span class="stat-pill streak" title="Daily study streak">🔥 ${p.currentDayStreak}d</span>
      <span class="stat-pill xp" title="Level ${lvl.level} • ${p.xp} XP">LVL ${lvl.level}</span>
      <button class="icon-btn" id="btn-feedback" title="Send feedback & feature ideas">💡</button>
      <button class="icon-btn" id="btn-mute" title="${sound.isMuted() ? 'Unmute SFX' : 'Mute SFX'}">
        ${sound.isMuted() ? icon('mute') : icon('volume')}
      </button>
      <button class="icon-btn" id="btn-theme" title="Switch to ${state.theme === 'dark' ? 'light' : 'dark'} mode">
        ${state.theme === 'dark' ? icon('sun') : icon('moon')}
      </button>
      ${state.auth ? `
        <button class="profile-chip" id="btn-open-profile" title="Profile (${escapeHtml(state.auth.uniqueId)})">
          <span class="profile-avatar">${escapeHtml(p.avatar)}</span>
          <span class="profile-chip-name">${escapeHtml(p.nickname)}</span>
        </button>
      ` : `
        <button class="btn btn-primary btn-sm" id="btn-open-auth">Sign In</button>
      `}
    </div>
  `;

  topbarEl.querySelectorAll('[data-nav]').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-nav');
      if (state.view === 'quiz' && target !== 'quiz') {
        if (!confirm('Leave the current match? Your progress in this round will be lost.')) return;
        clearTimers();
        state.game = null;
        if (state.room && state.socket) {
          state.socket.emit('room:leave');
          state.room = null;
        }
      } else if (state.view === 'lobby' && target !== 'lobby') {
        if (state.room && state.socket) {
          state.socket.emit('room:leave');
          state.room = null;
        }
      }
      sound.click();
      state.view = target;
      if (target === 'leaderboard') fetchLeaderboard(state.lbSort);
      else render();
    });
  });

  document.getElementById('btn-install-app')?.addEventListener('click', triggerInstallApp);

  document.getElementById('btn-mute')?.addEventListener('click', () => {
    sound.toggleMute();
    renderTopbar();
  });

  document.getElementById('btn-feedback')?.addEventListener('click', () => {
    sound.click();
    openFeedbackModal();
  });

  document.getElementById('btn-theme')?.addEventListener('click', () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', state.theme);
    localStorage.setItem('rankrush_theme_v2', state.theme);
    renderTopbar();
  });

  document.getElementById('btn-open-profile')?.addEventListener('click', () => {
    sound.click();
    openProfileModal();
  });

  document.getElementById('btn-open-auth')?.addEventListener('click', () => {
    sound.click();
    openAuthModal('login');
  });
}

// ---------------- VIEW: HOME ----------------
function renderHome() {
  const p = state.profile;
  const title = getEquippedTitle(p);
  const tKey = todayKey();
  const todayAnswered = p.dailyLog?.[tKey] || 0;
  const goalPct = Math.min(100, Math.round((todayAnswered / Math.max(1, p.dailyGoal)) * 100));
  const totalAnswered = p.totalCorrect + p.totalWrong;
  const accuracy = totalAnswered ? Math.round((p.totalCorrect / totalAnswered) * 100) : 0;
  const last7 = getLastNDays(7);

  rootEl.innerHTML = `
    <div class="fade-in">
      ${!isAppInstalled() && !installBannerDismissed ? `
        <div class="pwa-install-banner" id="home-install-banner">
          <div class="pwa-install-left">
            <img src="/icons/icon-192.png" alt="RankRush App" width="40" height="40" class="pwa-install-icon" />
            <div>
              <div class="pwa-install-title">Download RankRush Android App (.apk)</div>
              <div class="pwa-install-sub">Install directly on Android for full-screen practice &amp; home screen access.</div>
            </div>
          </div>
          <div class="pwa-install-actions">
            <button class="btn btn-primary btn-sm" id="home-install-btn">${icon('download')} Download APK</button>
            <button class="btn btn-ghost btn-sm" id="home-install-dismiss" aria-label="Dismiss install banner">Later</button>
          </div>
        </div>
      ` : ''}
      <div class="hero-grid">
        <section class="hero-card">
          <div class="hero-eyebrow">📚 ${state.meta?.totalQuestions ? `${state.meta.totalQuestions.toLocaleString()} Verified Questions` : '100,000+ Verified Questions'} • 6 Competitive Topics</div>
          <h1 class="hero-title">Welcome back, ${escapeHtml(p.nickname)}!</h1>
          ${state.auth ? `
            <div style="margin-bottom:10px"><span class="uid-pill">@${escapeHtml(state.auth.uniqueId)}</span></div>
          ` : `
            <div style="margin-bottom:12px;display:flex;flex-wrap:wrap;gap:8px;align-items:center">
              <button class="btn btn-secondary btn-sm" id="home-create-account">🆕 Create Account</button>
              <button class="btn btn-ghost btn-sm" id="home-sign-in">Sign In</button>
            </div>
          `}
          <p class="hero-sub">
            <strong>Prepare Smart. Practice Hard. Compete. Crack Your Exam.</strong> Battle friends live, take full-length mocks, detect weak topics, and revise missed questions on a 1·3·7·14-day schedule.
          </p>
          <div class="hero-action-tiles">
            <button class="action-tile is-featured" id="home-open-coach">
              <span class="tile-icon icon-coach">🧠</span>
              <span class="tile-text">
                <strong>AI Exam Coach${getRevisionStats(p).due.length ? ` <span class="tile-due">${getRevisionStats(p).due.length} Due</span>` : ''}</strong>
                <small>Plan, readiness &amp; revision</small>
              </span>
              <span class="tile-arrow">→</span>
            </button>
            <button class="action-tile" id="home-vs-bot">
              <span class="tile-icon icon-bot">🤖</span>
              <span class="tile-text">
                <strong>Battle Robot</strong>
                <small>Race AI rivals live</small>
              </span>
              <span class="tile-arrow">→</span>
            </button>
            <button class="action-tile" id="home-create-mp">
              <span class="tile-icon icon-friends">👥</span>
              <span class="tile-text">
                <strong>Play Friends</strong>
                <small>Create private room</small>
              </span>
              <span class="tile-arrow">→</span>
            </button>
            <button class="action-tile" id="home-solo-test">
              <span class="tile-icon icon-exam">📝</span>
              <span class="tile-text">
                <strong>Exam Test</strong>
                <small>Timed mocks &amp; solutions</small>
              </span>
              <span class="tile-arrow">→</span>
            </button>
          </div>

          <div class="join-bar join-bar-sleek">
            <input class="input input-code" id="home-join-code" maxlength="6" placeholder="ROOM CODE" aria-label="Join room code" />
            <button class="btn btn-primary" id="home-join-btn">Join Room →</button>
          </div>

          <div class="hero-meta-strip">
            <div class="mini-kpi">
              <div class="mini-kpi-val" style="color:${escapeHtml(title.color)}">${escapeHtml(title.badge)} ${escapeHtml(title.name)}</div>
              <div class="mini-kpi-lbl">Equipped Nickname Title</div>
            </div>
            <div class="mini-kpi">
              <div class="mini-kpi-val">${p.rating}</div>
              <div class="mini-kpi-lbl">Arena Rating</div>
            </div>
            <div class="mini-kpi">
              <div class="mini-kpi-val">${p.totalCorrect}</div>
              <div class="mini-kpi-lbl">Total Correct (${accuracy}%)</div>
            </div>
            <div class="mini-kpi">
              <div class="mini-kpi-val">${p.wins}</div>
              <div class="mini-kpi-lbl">Matches Won</div>
            </div>
          </div>
        </section>

        <aside class="card streak-card">
          <div>
            <div class="streak-top">
              <div class="streak-flame-box">
                <div class="flame-circle">🔥</div>
                <div>
                  <div class="streak-count">${p.currentDayStreak} Day${p.currentDayStreak === 1 ? '' : 's'}</div>
                  <div class="muted" style="font-size:0.82rem">Active Streak • Best: ${p.longestDayStreak}d</div>
                </div>
              </div>
              <span class="badge ${goalPct >= 100 ? 'badge-easy' : 'badge-medium'}">${goalPct >= 100 ? 'Goal Hit!' : `${todayAnswered}/${p.dailyGoal} today`}</span>
            </div>
            <div style="margin-top:16px">
              <div class="setting-label" style="margin-bottom:6px">
                <span>Daily Goal Progress</span>
                <span>${goalPct}%</span>
              </div>
              <div class="progress-bar">
                <div class="progress-fill" style="width:${goalPct}%"></div>
              </div>
            </div>
          </div>

          <div>
            <div class="setting-label" style="margin-bottom:8px"><span>Last 7 Days</span><span>Tap Stats for heatmap</span></div>
            <div class="week-dots">
              ${last7.map(d => {
                const cnt = p.dailyLog?.[d.key] || 0;
                return `<div class="week-dot ${cnt > 0 ? 'active' : ''} ${d.isToday ? 'today' : ''}" title="${d.key}: ${cnt} questions">
                  <span>${d.weekday}</span>
                  <strong>${cnt > 0 ? '🔥' : d.dayNum}</strong>
                </div>`;
              }).join('')}
            </div>
          </div>

          <button class="btn btn-secondary btn-sm" id="home-edit-nick">✏️ Customize Nickname &amp; Title</button>
        </aside>
      </div>

      <div class="modes-grid">
        <button class="mode-card" id="card-mode-mp">
          <div class="mode-icon">👥</div>
          <h3>Multiplayer Room</h3>
          <p>Create a 6-character room code, invite friends live, mix topics, throw taunt emotes, and fight for the #1 podium spot.</p>
          <div class="mode-footer"><span>Real-time WebSocket Sync</span><span>Create →</span></div>
        </button>

        <button class="mode-card cyan" id="card-mode-bot">
          <div class="mode-icon">🤖</div>
          <h3>Quiz with Robot</h3>
          <p>Race 1–3 AI rivals — ByteNova (Easy), VortexAI (Medium), and KronosX (Grandmaster) — with realistic speed &amp; banter.</p>
          <div class="mode-footer"><span>Beat KronosX for Bot Slayer title</span><span>Configure →</span></div>
        </button>

        <button class="mode-card amber" id="card-mode-solo">
          <div class="mode-icon">📝</div>
          <h3>Exam Test Mode</h3>
          <p>Timed or untimed practice test with a question navigator palette, flag-for-review, negative marking &amp; detailed solutions.</p>
          <div class="mode-footer"><span>UPSC • SSC • GATE • JEE • GRE</span><span>Start Test →</span></div>
        </button>
      </div>

      <div class="section-header">
        <h2 class="section-title">Quick Launch Presets</h2>
        <span class="muted" style="font-size:0.84rem">One-click competitive arenas</span>
      </div>
      <div class="presets-grid">
        <button class="preset-btn" data-preset="daily">
          <strong>🔥 Daily 10 Mixed</strong>
          <span>All 6 topics • 20s timer • Vs VortexAI</span>
        </button>
        <button class="preset-btn" data-preset="coding">
          <strong>💻 Code &amp; CS Sprint</strong>
          <span>Coding • 10 Qs • 15s blitz</span>
        </button>
        <button class="preset-btn" data-preset="upsc">
          <strong>🏛️ UPSC &amp; SSC Blitz</strong>
          <span>History, Geo &amp; Polity • 15 Qs • -25%</span>
        </button>
        <button class="preset-btn" data-preset="quant">
          <strong>🧮 Quant &amp; Logic Arena</strong>
          <span>Math &amp; Aptitude • 10 Qs • 30s timer</span>
        </button>
      </div>

      <div class="feedback-cta-card">
        <div>
          <strong style="font-size:1rem">💡 Feedback, Features &amp; Promotions</strong>
          <div class="muted" style="font-size:0.86rem;margin-top:2px">
            Suggest new topics, report a question fix, or promote your coaching institute, books &amp; study material on RankRush.
          </div>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px">
          <button class="btn btn-secondary" id="home-feedback-btn">💡 Send Feedback</button>
          <button class="btn btn-cyan" id="home-advertise-btn">📢 Advertise / Promote</button>
        </div>
      </div>
    </div>
  `;

  const goSetup = (mode) => {
    sound.click();
    state.setupMode = mode;
    if (mode !== 'solo' && state.settings.timePerQuestion === 0) {
      state.settings.timePerQuestion = 20;
    }
    state.view = 'setup';
    render();
  };

  document.getElementById('home-create-mp')?.addEventListener('click', () => goSetup('multiplayer'));
  document.getElementById('card-mode-mp')?.addEventListener('click', () => goSetup('multiplayer'));
  document.getElementById('home-vs-bot')?.addEventListener('click', () => goSetup('bot'));
  document.getElementById('card-mode-bot')?.addEventListener('click', () => goSetup('bot'));
  document.getElementById('home-solo-test')?.addEventListener('click', () => goSetup('solo'));
  document.getElementById('home-install-btn')?.addEventListener('click', triggerInstallApp);
  document.getElementById('home-install-dismiss')?.addEventListener('click', () => {
    installBannerDismissed = true;
    sessionStorage.setItem('rankrush_install_dismissed', '1');
    document.getElementById('home-install-banner')?.remove();
  });
  document.getElementById('card-mode-solo')?.addEventListener('click', () => goSetup('solo'));
  document.getElementById('home-edit-nick')?.addEventListener('click', openProfileModal);
  document.getElementById('home-create-account')?.addEventListener('click', () => openAuthModal('register'));
  document.getElementById('home-sign-in')?.addEventListener('click', () => openAuthModal('login'));
  document.getElementById('home-open-coach')?.addEventListener('click', () => {
    sound.click();
    state.view = 'coach';
    render();
  });
  document.getElementById('home-feedback-btn')?.addEventListener('click', () => openFeedbackModal('feedback'));
  document.getElementById('home-advertise-btn')?.addEventListener('click', () => openFeedbackModal('advertise'));

  const joinHandler = () => {
    const code = (document.getElementById('home-join-code')?.value || '').trim().toUpperCase();
    if (code.length < 4) {
      showToast('Enter a valid 6-character room code.', 'warn');
      return;
    }
    joinMultiplayerRoom(code);
  };
  document.getElementById('home-join-btn')?.addEventListener('click', joinHandler);
  document.getElementById('home-join-code')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') joinHandler();
  });

  // Auto-prefill ?room=CODE from invite URL
  const urlRoom = new URLSearchParams(window.location.search).get('room');
  if (urlRoom) {
    const input = document.getElementById('home-join-code');
    if (input) input.value = urlRoom.toUpperCase().slice(0, 6);
  }

  rootEl.querySelectorAll('[data-preset]').forEach(btn => {
    btn.addEventListener('click', () => {
      const preset = btn.getAttribute('data-preset');
      sound.click();
      if (preset === 'daily') {
        state.settings = { ...state.settings, topics: state.meta.topics.map(t => t.id), examTag: 'All', difficulty: 'mixed', questionCount: 10, timePerQuestion: 20, negativeMarking: false, selectedBots: ['bot-vortex'] };
        startLocalMatch('bot');
      } else if (preset === 'coding') {
        state.settings = { ...state.settings, topics: ['coding'], examTag: 'All', difficulty: 'mixed', questionCount: 10, timePerQuestion: 15, negativeMarking: false, selectedBots: ['bot-kronos'] };
        startLocalMatch('bot');
      } else if (preset === 'upsc') {
        state.settings = { ...state.settings, topics: ['history', 'geography', 'competitive'], examTag: 'All', difficulty: 'mixed', questionCount: 15, timePerQuestion: 25, negativeMarking: true, showExplanations: true };
        startLocalMatch('solo');
      } else if (preset === 'quant') {
        state.settings = { ...state.settings, topics: ['mathematics', 'aptitude'], examTag: 'All', difficulty: 'mixed', questionCount: 10, timePerQuestion: 30, negativeMarking: false, selectedBots: ['bot-vortex', 'bot-nova'] };
        startLocalMatch('bot');
      }
    });
  });
}

// ---------------- VIEW: SETUP ----------------
function renderSetup() {
  const s = state.settings;
  const modeMeta = {
    multiplayer: { title: 'Create Multiplayer Room', sub: 'Pick topics & rules — invite friends right after with a 6-letter code.', cta: '🚀 Create Live Room' },
    bot: { title: 'Configure Robot Battle', sub: 'Choose one or more topics and select up to 3 competitive AI rivals.', cta: '⚔️ Start Robot Match' },
    solo: { title: 'Configure Exam Test', sub: 'Customize your mock test with optional negative marking & question palette.', cta: '📝 Start Test Now' }
  }[state.setupMode];

  const times = state.setupMode === 'solo' ? [10, 15, 20, 30, 45, 0] : [10, 15, 20, 30, 45];

  rootEl.innerHTML = `
    <div class="fade-in">
      <div class="section-header">
        <div>
          <button class="btn btn-ghost btn-sm" id="setup-back">← Back to Arena</button>
          <h1 class="section-title" style="font-size:1.7rem;margin-top:4px">${modeMeta.title}</h1>
          <p class="muted" style="margin:2px 0 0;font-size:0.92rem">${modeMeta.sub}</p>
        </div>
        <div class="chip-row">
          <button class="chip ${state.setupMode === 'multiplayer' ? 'active' : ''}" data-switch-mode="multiplayer">👥 Friends</button>
          <button class="chip ${state.setupMode === 'bot' ? 'active' : ''}" data-switch-mode="bot">🤖 Robot</button>
          <button class="chip ${state.setupMode === 'solo' ? 'active' : ''}" data-switch-mode="solo">📝 Test</button>
        </div>
      </div>

      <div class="setup-grid">
        <div class="card">
          <div class="setting-label">
            <span>Select Topics (Multiple Allowed — ${s.topics.length}/${state.meta.topics.length})</span>
            <span style="display:flex;gap:8px;text-transform:none">
              <button class="btn btn-ghost btn-sm" id="topics-all" style="padding:2px 8px">Select All</button>
              <button class="btn btn-ghost btn-sm" id="topics-clear" style="padding:2px 8px">Clear</button>
            </span>
          </div>
          <div class="topic-grid">
            ${state.meta.topics.map(t => {
              const selected = s.topics.includes(t.id);
              const count = state.meta.topicCounts[t.id] || 0;
              return `
                <button class="topic-card ${selected ? 'selected' : ''}" data-topic="${t.id}" style="--topic-color:${t.color};--topic-bg:${t.accentBg}">
                  <div class="topic-icon-box">${icon(t.icon)}</div>
                  <div class="topic-card-body">
                    <div class="topic-card-head">
                      <span class="topic-card-title">${escapeHtml(t.name)}</span>
                      <span class="topic-card-count">${count} Qs</span>
                    </div>
                    <div class="topic-card-desc">${escapeHtml(t.description)}</div>
                  </div>
                  <div class="topic-check">${selected ? '✓' : ''}</div>
                </button>
              `;
            }).join('')}
          </div>

          <div class="setting-group" style="margin-top:20px;margin-bottom:0">
            <div class="setting-label"><span>Region Focus (Select Either or Both)</span><span>History · Geography · GK</span></div>
            <div class="chip-row">
              <button class="chip ${s.region === 'india' || s.region === 'both' ? 'active' : ''}" data-region-toggle="india">🇮🇳 India</button>
              <button class="chip ${s.region === 'world' || s.region === 'both' ? 'active' : ''}" data-region-toggle="world">🌍 World</button>
              <button class="chip ${s.region === 'both' ? 'active' : ''}" data-region-set="both">🌐 Both</button>
            </div>
          </div>

          <div class="setting-group" style="margin-top:20px;margin-bottom:0">
            <div class="setting-label"><span>Competitive Exam Focus</span><span>Optional filter</span></div>
            <div class="chip-row">
              ${state.meta.examTags.map(tag => `
                <button class="chip ${s.examTag === tag ? 'active' : ''}" data-exam="${tag}">
                  ${tag} <span style="opacity:.65;font-size:0.72rem">${state.meta.examCounts[tag] || 0}</span>
                </button>
              `).join('')}
            </div>
          </div>
        </div>

        <div class="card">
          ${state.setupMode === 'bot' ? `
            <div class="setting-group">
              <div class="setting-label"><span>Choose Robot Rivals (1–3)</span></div>
              <div class="bot-picker-grid">
                ${state.meta.bots.map(b => {
                  const sel = s.selectedBots.includes(b.id);
                  return `
                    <button class="bot-card ${sel ? 'selected' : ''}" data-bot="${b.id}" style="--bot-color:${b.color}">
                      <div class="bot-avatar-lg">${b.avatar}</div>
                      <strong>${escapeHtml(b.name)}</strong>
                      <small style="color:${b.color};font-weight:700">${escapeHtml(b.difficulty.toUpperCase())}</small>
                      <small>${Math.round(b.accuracy * 100)}% acc</small>
                    </button>
                  `;
                }).join('')}
              </div>
            </div>
          ` : ''}

          ${state.setupMode === 'multiplayer' ? `
            <div class="setting-group">
              <div class="setting-label"><span>Add AI Bots to Friend Room</span><span>${s.botCount} bot${s.botCount === 1 ? '' : 's'}</span></div>
              <div class="chip-row">
                ${[0, 1, 2, 3].map(n => `<button class="chip ${s.botCount === n ? 'active' : ''}" data-bot-count="${n}">${n === 0 ? 'None' : `+${n} Bot${n > 1 ? 's' : ''}`}</button>`).join('')}
              </div>
            </div>
          ` : ''}

          <div class="setting-group">
            <div class="setting-label"><span>Difficulty</span></div>
            <div class="chip-row">
              ${['mixed', 'easy', 'medium', 'hard'].map(d => `
                <button class="chip ${s.difficulty === d ? 'active' : ''}" data-diff="${d}" style="text-transform:capitalize">${d}</button>
              `).join('')}
            </div>
          </div>

          <div class="setting-group">
            <div class="setting-label"><span>Question Count</span><span>${state.meta?.totalQuestions ? `${state.meta.totalQuestions.toLocaleString()} total in bank` : '100,000+ in bank'}</span></div>
            <div class="chip-row">
              ${(state.setupMode === 'solo' ? [5, 10, 15, 20, 30, 50, 100] : [5, 10, 15, 20, 30]).map(c => `
                <button class="chip ${s.questionCount === c ? 'active' : ''}" data-qcount="${c}">${c} Qs</button>
              `).join('')}
            </div>
          </div>

          <div class="setting-group">
            <div class="setting-label"><span>Timer Per Question</span></div>
            <div class="chip-row">
              ${times.map(t => `
                <button class="chip ${s.timePerQuestion === t ? 'active' : ''}" data-timer="${t}">${t === 0 ? 'No Timer' : `${t}s`}</button>
              `).join('')}
            </div>
          </div>

          <div class="toggle-row">
            <div>
              <strong>Negative Marking (-25 pts)</strong>
              <small>Real exam penalty for wrong answers</small>
            </div>
            <label class="switch">
              <input type="checkbox" id="opt-negative" ${s.negativeMarking ? 'checked' : ''} />
              <span class="slider"></span>
            </label>
          </div>

          ${state.setupMode === 'solo' ? `
            <div class="toggle-row">
              <div>
                <strong>Instant Explanations</strong>
                <small>Show answer right after picking (off = submit at end)</small>
              </div>
              <label class="switch">
                <input type="checkbox" id="opt-explain" ${s.showExplanations ? 'checked' : ''} />
                <span class="slider"></span>
              </label>
            </div>
          ` : ''}

          <button class="btn btn-primary btn-lg" id="setup-launch" style="width:100%;margin-top:10px">${modeMeta.cta}</button>
        </div>
      </div>
    </div>
  `;

  document.getElementById('setup-back')?.addEventListener('click', () => {
    sound.click();
    state.view = 'home';
    render();
  });

  rootEl.querySelectorAll('[data-switch-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      sound.click();
      state.setupMode = btn.getAttribute('data-switch-mode');
      if (state.setupMode !== 'solo' && state.settings.timePerQuestion === 0) {
        state.settings.timePerQuestion = 20;
      }
      render();
    });
  });

  rootEl.querySelectorAll('[data-topic]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-topic');
      const set = new Set(state.settings.topics);
      if (set.has(id)) {
        if (set.size > 1) set.delete(id);
        else showToast('Keep at least one topic selected.', 'warn');
      } else {
        set.add(id);
      }
      state.settings.topics = [...set];
      sound.click();
      render();
    });
  });

  document.getElementById('topics-all')?.addEventListener('click', () => {
    state.settings.topics = state.meta.topics.map(t => t.id);
    sound.click();
    render();
  });

  document.getElementById('topics-clear')?.addEventListener('click', () => {
    state.settings.topics = ['history'];
    sound.click();
    render();
  });

  rootEl.querySelectorAll('[data-region-toggle]').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-region-toggle');
      const cur = state.settings.region || 'both';
      const hasIndia = cur === 'india' || cur === 'both';
      const hasWorld = cur === 'world' || cur === 'both';
      let nextIndia = target === 'india' ? !hasIndia : hasIndia;
      let nextWorld = target === 'world' ? !hasWorld : hasWorld;
      if (!nextIndia && !nextWorld) {
        showToast('Keep at least India or World selected.', 'warn');
        return;
      }
      state.settings.region = nextIndia && nextWorld ? 'both' : (nextIndia ? 'india' : 'world');
      sound.click();
      render();
    });
  });

  rootEl.querySelectorAll('[data-region-set]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.settings.region = btn.getAttribute('data-region-set');
      sound.click();
      render();
    });
  });

  rootEl.querySelectorAll('[data-exam]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.settings.examTag = btn.getAttribute('data-exam');
      sound.click();
      render();
    });
  });

  rootEl.querySelectorAll('[data-diff]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.settings.difficulty = btn.getAttribute('data-diff');
      sound.click();
      render();
    });
  });

  rootEl.querySelectorAll('[data-qcount]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.settings.questionCount = Number(btn.getAttribute('data-qcount'));
      sound.click();
      render();
    });
  });

  rootEl.querySelectorAll('[data-timer]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.settings.timePerQuestion = Number(btn.getAttribute('data-timer'));
      sound.click();
      render();
    });
  });

  rootEl.querySelectorAll('[data-bot-count]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.settings.botCount = Number(btn.getAttribute('data-bot-count'));
      sound.click();
      render();
    });
  });

  rootEl.querySelectorAll('[data-bot]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-bot');
      const set = new Set(state.settings.selectedBots);
      if (set.has(id)) {
        if (set.size > 1) set.delete(id);
      } else {
        set.add(id);
      }
      state.settings.selectedBots = [...set];
      sound.click();
      render();
    });
  });

  document.getElementById('opt-negative')?.addEventListener('change', (e) => {
    state.settings.negativeMarking = e.target.checked;
  });

  document.getElementById('opt-explain')?.addEventListener('change', (e) => {
    state.settings.showExplanations = e.target.checked;
  });

  document.getElementById('setup-launch')?.addEventListener('click', () => {
    sound.click();
    if (state.setupMode === 'multiplayer') createMultiplayerRoom();
    else startLocalMatch(state.setupMode);
  });
}

// ---------------- MULTIPLAYER ACTIONS ----------------
function createMultiplayerRoom() {
  const socket = ensureSocket();
  if (!socket) return;
  socket.emit('room:create', {
    profile: getPublicIdentity(state.profile),
    settings: {
      topics: state.settings.topics,
      examTag: state.settings.examTag,
      region: state.settings.region || 'both',
      difficulty: state.settings.difficulty,
      questionCount: state.settings.questionCount,
      timePerQuestion: state.settings.timePerQuestion || 20,
      negativeMarking: state.settings.negativeMarking,
      botCount: state.settings.botCount
    }
  }, (res) => {
    if (!res?.ok) {
      showToast(res?.error || 'Could not create room.', 'error');
      return;
    }
    state.room = res.room;
    state.view = 'lobby';
    render();
    showToast(`Room ${res.room.code} created! Share the code with friends.`, 'success');
  });
}

function joinMultiplayerRoom(code) {
  const socket = ensureSocket();
  if (!socket) return;
  socket.emit('room:join', {
    code,
    profile: getPublicIdentity(state.profile)
  }, (res) => {
    if (!res?.ok) {
      showToast(res?.error || 'Could not join room.', 'error');
      return;
    }
    state.room = res.room;
    state.view = 'lobby';
    render();
    showToast(`Joined room ${res.room.code}!`, 'success');
  });
}

function renderConnectionBannerHtml() {
  if (!state.mpConnectionIssue || !state.room) return '';
  const { title, detail } = state.mpConnectionIssue;
  return `
    <div class="mp-conn-banner" id="mp-conn-banner" role="alert">
      <div class="mp-conn-text">
        <strong>⚠️ ${escapeHtml(title || 'Connection issue')}</strong>
        <div>${escapeHtml(detail || 'Network interrupted. Attempting to reconnect…')}</div>
      </div>
      <div class="mp-conn-actions">
        <button type="button" class="btn btn-primary btn-sm" id="btn-mp-sync">🔄 Retry Sync</button>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-mp-leave">🏠 Leave</button>
      </div>
    </div>
  `;
}

function bindConnectionBannerButtons() {
  document.getElementById('btn-mp-sync')?.addEventListener('click', () => {
    if (!state.socket) return;
    if (!state.socket.connected) {
      showToast('Reconnecting to server…', 'info');
      state.socket.connect();
    } else {
      showToast('Syncing match state…', 'info');
      state.socket.emit('room:rejoin', {
        code: state.room?.code,
        playerId: state.profile.playerId
      }, (res) => {
        if (!res?.ok) {
          state.mpConnectionIssue = {
            title: 'Room unavailable',
            detail: res?.error || 'Room expired or server restarted.'
          };
          updateConnectionBannerUI();
          return;
        }
        state.mpConnectionIssue = null;
        state.room = res.room;
        if (res.phase === 'playing' && res.question) {
          clearTimers();
          state.mpQuestion = res.question;
          state.mpQuestionIndex = res.questionIndex;
          state.mpTotalQuestions = res.totalQuestions;
          state.mpSelectedOption = res.selectedOption ?? null;
          state.mpReveal = null;
          state.view = 'quiz';
          render();
          startCountdown(res.timePerQuestion);
        } else if (res.phase === 'reveal' && res.reveal) {
          clearTimers();
          state.mpQuestion = res.question || state.mpQuestion;
          state.mpQuestionIndex = res.questionIndex;
          state.mpTotalQuestions = res.totalQuestions;
          state.mpReveal = res.reveal;
          state.view = 'quiz';
          render();
        } else {
          state.view = 'lobby';
          render();
        }
      });
    }
  });
  document.getElementById('btn-mp-leave')?.addEventListener('click', () => {
    clearTimers();
    state.mpConnectionIssue = null;
    state.socket?.emit('room:leave');
    state.room = null;
    state.mpQuestion = null;
    state.mpReveal = null;
    state.view = 'home';
    render();
  });
}

function updateConnectionBannerUI() {
  const slot = document.getElementById('mp-conn-slot');
  if (!slot) return;
  slot.innerHTML = renderConnectionBannerHtml();
  bindConnectionBannerButtons();
}

// ---------------- VIEW: LOBBY ----------------
function renderLobby() {
  const room = state.room;
  if (!room) {
    state.view = 'home';
    render();
    return;
  }
  const isHost = room.hostId === state.socket?.id;
  const inviteUrl = `${window.location.origin}/?room=${room.code}`;
  const me = room.players.find(p => p.id === state.socket?.id);

  rootEl.innerHTML = `
    <div class="fade-in">
      <div id="mp-conn-slot">${renderConnectionBannerHtml()}</div>
      <div class="lobby-code-banner">
        <div>
          <div class="muted" style="font-size:0.78rem;font-weight:700;text-transform:uppercase;letter-spacing:0.08em">Share Room Code With Friends</div>
          <div class="room-code-big">${escapeHtml(room.code)}</div>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px">
          <button class="btn btn-secondary" id="lobby-copy-code">${icon('copy')} Copy Code</button>
          <button class="btn btn-cyan" id="lobby-copy-link">${icon('copy')} Copy Invite Link</button>
          <button class="btn btn-danger" id="lobby-leave">Leave</button>
        </div>
      </div>

      <div class="setup-grid">
        <div class="card">
          <div class="section-header">
            <h2 class="section-title">Arena Roster (${room.players.length}/8)</h2>
            <span class="badge badge-easy">Live Sync</span>
          </div>
          <div class="roster-grid">
            ${room.players.map(pl => `
              <div class="player-tile ${pl.id === state.socket?.id ? 'is-me' : ''}">
                <div class="player-tile-avatar">${escapeHtml(pl.avatar)}</div>
                <div class="player-tile-info">
                  <div class="player-tile-name">
                    ${escapeHtml(pl.nickname)}
                    ${pl.isHost ? '<span title="Host">👑</span>' : ''}
                    ${pl.isBot ? '<span class="badge badge-exam">BOT</span>' : ''}
                  </div>
                  <div class="title-tag" style="color:${escapeHtml(pl.titleColor)};margin-top:3px">${escapeHtml(pl.title)}</div>
                </div>
                <span class="badge ${pl.ready ? 'badge-easy' : 'badge-medium'}">${pl.ready ? 'Ready' : 'Waiting'}</span>
              </div>
            `).join('')}
          </div>

          <div style="margin-top:20px;padding-top:16px;border-top:1px solid var(--border)">
            <div class="setting-label" style="margin-bottom:8px"><span>Send Hype / Taunt Emote</span></div>
            <div class="reaction-bar" style="justify-content:flex-start">
              ${state.meta.taunts.map(t => `<button class="react-btn" data-react="${t.emoji}" title="${t.label}">${t.emoji}</button>`).join('')}
            </div>
          </div>
        </div>

        <div class="card">
          <h2 class="section-title" style="margin-bottom:14px">Match Settings</h2>
          <div class="setting-group">
            <div class="setting-label"><span>Topics</span><span>${room.settings.topics.length} active</span></div>
            <div class="chip-row">
              ${room.settings.topics.map(tid => {
                const t = getTopicById(tid);
                return `<span class="badge" style="background:${t.accentBg};color:${t.color}">${escapeHtml(t.name)}</span>`;
              }).join('')}
            </div>
          </div>
          <div class="setting-group">
            <div class="muted" style="font-size:0.88rem;line-height:1.9">
              <div>🎯 Exam Focus: <strong>${escapeHtml(room.settings.examTag)}</strong></div>
              <div>⚡ Difficulty: <strong style="text-transform:capitalize">${escapeHtml(room.settings.difficulty)}</strong></div>
              <div>📋 Questions: <strong>${room.settings.questionCount}</strong></div>
              <div>⏱ Timer: <strong>${room.settings.timePerQuestion}s / question</strong></div>
              <div>⚠️ Negative Marking: <strong>${room.settings.negativeMarking ? 'ON (-25 pts)' : 'OFF'}</strong></div>
            </div>
          </div>

          ${isHost ? `
            <div class="setting-group">
              <div class="setting-label"><span>Fill with AI Bots</span></div>
              <div class="chip-row">
                ${[0, 1, 2, 3].map(n => `<button class="chip ${room.settings.botCount === n ? 'active' : ''}" data-lobby-bots="${n}">${n === 0 ? 'No Bots' : `+${n} Bot${n > 1 ? 's' : ''}`}</button>`).join('')}
              </div>
            </div>
            <button class="btn btn-primary btn-lg" id="lobby-start" style="width:100%">🔥 Start Match Now</button>
            <p class="muted" style="font-size:0.78rem;text-align:center;margin:10px 0 0">Tip: Open a second browser tab with the Invite Link or add a Bot to test instantly!</p>
          ` : `
            <button class="btn ${me?.ready ? 'btn-secondary' : 'btn-emerald'} btn-lg" id="lobby-ready" style="width:100%">
              ${me?.ready ? '✓ Ready! (Click to Unready)' : '✋ Mark Ready'}
            </button>
            <p class="muted" style="font-size:0.82rem;text-align:center;margin:10px 0 0">Waiting for host to launch the match…</p>
          `}
        </div>
      </div>
    </div>
  `;

  document.getElementById('lobby-copy-code')?.addEventListener('click', () => copyText(room.code, `Room code ${room.code} copied!`));
  document.getElementById('lobby-copy-link')?.addEventListener('click', () => copyText(inviteUrl, 'Invite link copied! Share with friends.'));
  document.getElementById('lobby-leave')?.addEventListener('click', () => {
    state.socket?.emit('room:leave');
    state.room = null;
    state.view = 'home';
    render();
  });
  document.getElementById('lobby-start')?.addEventListener('click', () => {
    state.socket?.emit('room:start', { excludeIds: getRecentQuestionIds() }, (res) => {
      if (!res?.ok) showToast(res?.error || 'Need at least 2 players or bots.', 'warn');
    });
  });
  document.getElementById('lobby-ready')?.addEventListener('click', () => {
    state.socket?.emit('room:toggle-ready');
  });
  rootEl.querySelectorAll('[data-lobby-bots]').forEach(btn => {
    btn.addEventListener('click', () => {
      const botCount = Number(btn.getAttribute('data-lobby-bots'));
      state.socket?.emit('room:update-settings', { ...room.settings, botCount });
    });
  });
  rootEl.querySelectorAll('[data-react]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.socket?.emit('game:react', { emoji: btn.getAttribute('data-react') });
    });
  });
}

// ---------------- VIEW: LIVE QUIZ ARENA ----------------
function renderQuiz() {
  const isMP = !state.game && Boolean(state.room && state.mpQuestion);
  const q = isMP ? state.mpQuestion : state.game?.questions[state.game.currentIndex];
  if (!q) {
    state.view = 'home';
    render();
    return;
  }

  const idx = isMP ? state.mpQuestionIndex : state.game.currentIndex;
  const total = isMP ? state.mpTotalQuestions : state.game.questions.length;
  const pct = Math.round(((idx + 1) / total) * 100);
  const topic = getTopicById(q.topic);

  const isSolo = !isMP && state.game?.mode === 'solo';
  const isReveal = isMP ? Boolean(state.mpReveal) : state.game.phase === 'reveal';
  const chosen = isMP
    ? state.mpSelectedOption
    : state.game.responses[idx]?.chosen;
  const correctIdx = isMP
    ? state.mpReveal?.correctIndex
    : q.answer;
  const explanation = isMP
    ? state.mpReveal?.explanation
    : q.explanation;

  const myPlayer = isMP
    ? state.room.players.find(p => p.id === state.socket?.id || p.playerId === state.profile.playerId)
    : state.game.players.find(p => p.id === 'me');
  const myStreak = myPlayer?.streak || 0;
  const botBanter = isMP ? state.mpReveal?.botBanter : state.game?.botBanter;

  rootEl.innerHTML = `
    <div class="fade-in">
      ${isMP ? `<div id="mp-conn-slot">${renderConnectionBannerHtml()}</div>` : ''}
      <div class="arena-topbar">
        <div class="arena-progress-wrap">
          <div class="arena-progress-meta">
            <span>Question <strong>${idx + 1}</strong> of ${total} ${isMP ? `• Room ${escapeHtml(state.room.code)}` : isSolo ? '• Exam Test' : '• Robot Battle'}</span>
            <span>${myPlayer ? `Score: <strong style="color:var(--cyan)">${myPlayer.score}</strong>` : ''}</span>
          </div>
          <div class="progress-bar">
            <div class="progress-fill indigo" style="width:${pct}%"></div>
          </div>
        </div>
        <div class="timer-ring" id="timer-ring">
          <svg viewBox="0 0 68 68">
            <circle class="timer-ring-bg" cx="34" cy="34" r="28"></circle>
            <circle class="timer-ring-fg" id="timer-ring-fg" cx="34" cy="34" r="28"></circle>
          </svg>
          <div class="timer-ring-text" id="timer-ring-text">${state.timeLimit > 0 ? Math.ceil(state.timeLeft) : '∞'}</div>
        </div>
      </div>

      <div class="arena-layout">
        <section class="question-card">
          <div class="question-badges">
            <span class="badge" style="background:${topic.accentBg};color:${topic.color}">${escapeHtml(topic.name)}</span>
            <span class="badge badge-exam">${escapeHtml(q.examTag)}</span>
            <span class="badge badge-${escapeHtml(q.difficulty)}" style="text-transform:capitalize">${escapeHtml(q.difficulty)}</span>
            ${q.subtopic ? `<span class="muted" style="font-size:0.78rem;font-weight:600">• ${escapeHtml(q.subtopic)}</span>` : ''}
            ${myStreak >= 2 ? `<span class="streak-badge">🔥 ${myStreak}x Streak</span>` : ''}
          </div>

          <h2 class="question-text">${escapeHtml(q.question)}</h2>

          ${q.code ? `<pre class="code-block"><code>${escapeHtml(q.code)}</code></pre>` : ''}

          <div class="options-grid">
            ${q.options.map((opt, oi) => {
              const cls = ['option-btn'];
              if (isReveal) {
                if (oi === correctIdx) cls.push('correct');
                else if (chosen === oi && oi !== correctIdx) cls.push('wrong');
              } else if (chosen === oi) {
                cls.push('selected');
              }
              const disabled = isReveal || (isMP && chosen !== null) || (!isMP && !isSolo && chosen !== null);
              return `
                <button class="${cls.join(' ')}" data-opt="${oi}" ${disabled ? 'disabled' : ''}>
                  <span class="option-key">${OPTION_KEYS[oi]}</span>
                  <span>${escapeHtml(opt)}</span>
                </button>
              `;
            }).join('')}
          </div>

          ${isReveal ? `
            <div class="explanation-box ${chosen === correctIdx ? 'correct' : 'wrong'}">
              <div class="explanation-head">
                <span>${chosen === correctIdx ? '✅ Correct!' : chosen === -1 || chosen === null ? '⏱ Time Up!' : '❌ Not Quite'}</span>
                ${!isSolo && myPlayer?.lastDelta ? `<span style="font-family:var(--font-mono);color:${myPlayer.lastDelta > 0 ? 'var(--emerald)' : 'var(--crimson)'}">${myPlayer.lastDelta > 0 ? `+${myPlayer.lastDelta}` : myPlayer.lastDelta} pts</span>` : ''}
              </div>
              <div class="muted" style="font-size:0.9rem">${escapeHtml(explanation || '')}</div>
              ${botBanter ? `<div class="bot-banter"><span>${escapeHtml(botBanter.avatar)}</span><strong>${escapeHtml(botBanter.nickname)}:</strong> <span class="muted">“${escapeHtml(botBanter.text)}”</span></div>` : ''}
            </div>
          ` : ''}

          <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin-top:20px">
            ${isSolo ? `
              <div style="display:flex;gap:8px">
                <button class="btn btn-secondary btn-sm" id="solo-prev" ${idx === 0 ? 'disabled' : ''}>← Prev</button>
                <button class="btn btn-secondary btn-sm" id="solo-flag">${icon('flag')} ${state.game.responses[idx].flagged ? 'Flagged' : 'Flag'}</button>
              </div>
              <div style="display:flex;gap:8px">
                ${idx + 1 < total
                  ? `<button class="btn btn-primary" id="solo-next">${isReveal ? 'Next Question →' : 'Skip / Next →'}</button>`
                  : `<button class="btn btn-emerald" id="solo-finish">Finish &amp; Review ✓</button>`}
              </div>
            ` : isMP ? `
              <span class="muted" style="font-size:0.84rem">
                ${isReveal
                  ? (state.room.hostId === state.socket?.id ? 'Advancing automatically or skip ahead.' : 'Next question starting shortly…')
                  : (chosen !== null ? 'Answer locked in! Waiting for rivals…' : 'Keys 1–4 or A–D to answer quickly for speed bonus!')}
              </span>
              <div style="display:flex;gap:8px;align-items:center">
                <button class="btn btn-secondary btn-sm" id="mp-sync" title="Resync if round seems stuck">↻ Sync</button>
                ${isReveal && state.room.hostId === state.socket?.id ? `
                  <button class="btn btn-primary btn-sm" id="mp-next">${idx + 1 < total ? 'Next Now →' : 'Show Podium →'}</button>
                ` : ''}
              </div>
            ` : `
              <span class="muted" style="font-size:0.84rem">
                ${isReveal ? 'Press Enter or click Next to continue.' : 'Pick an answer to stop the timer immediately and reveal results!'}
              </span>
              ${isReveal ? `
                <button class="btn btn-primary" id="bot-next">${idx + 1 < total ? 'Next Question →' : 'View Podium 🏆'}</button>
              ` : ''}
            `}
          </div>
        </section>

        <aside class="live-sidebar" id="live-sidebar">
          ${renderSidebarInner()}
        </aside>
      </div>
    </div>
  `;

  updateTimerUI();

  // Option clicks
  rootEl.querySelectorAll('[data-opt]').forEach(btn => {
    btn.addEventListener('click', () => {
      const oi = Number(btn.getAttribute('data-opt'));
      if (isMP) {
        if (state.mpSelectedOption !== null || state.mpReveal) return;
        state.mpSelectedOption = oi;
        sound.click();
        state.socket?.emit('game:answer', { optionIndex: oi });
        render();
      } else if (isSolo) {
        handleSoloOptionPick(oi);
      } else {
        const me = state.game.players.find(p => p.id === 'me');
        if (!me || me.answeredCurrent) return;
        applyLocalPlayerAnswer(me, oi, state.game.settings.timePerQuestion || 20);
      }
    });
  });

  // Navigation buttons
  document.getElementById('solo-prev')?.addEventListener('click', () => {
    if (state.game.currentIndex > 0) {
      state.game.currentIndex -= 1;
      startLocalRound();
    }
  });
  document.getElementById('solo-flag')?.addEventListener('click', () => {
    const resp = state.game.responses[state.game.currentIndex];
    resp.flagged = !resp.flagged;
    sound.click();
    render();
  });
  document.getElementById('solo-next')?.addEventListener('click', () => nextLocalQuestion());
  document.getElementById('solo-finish')?.addEventListener('click', () => finishLocalMatch());
  document.getElementById('bot-next')?.addEventListener('click', () => nextLocalQuestion());
  document.getElementById('mp-next')?.addEventListener('click', () => state.socket?.emit('game:next'));
  document.getElementById('mp-sync')?.addEventListener('click', () => {
    sound.click();
    if (!state.socket?.connected) {
      state.socket?.connect();
      showToast('Reconnecting to room…', 'info');
      return;
    }
    state.socket.emit('room:sync', {}, (res) => {
      if (res && !res.ok) {
        clearTimers();
        state.room = null;
        state.mpQuestion = null;
        state.mpReveal = null;
        state.view = 'home';
        render();
        showToast(res.error || 'Room expired or closed.', 'error');
      } else {
        showToast('Room synced!', 'success');
      }
    });
  });

  bindSidebarEvents();
}

function renderSidebarInner() {
  const isMP = !state.game && Boolean(state.room);
  if (!isMP && state.game?.mode === 'solo') {
    const g = state.game;
    return `
      <div class="card" style="padding:18px">
        <div class="setting-label" style="margin-bottom:10px">
          <span>Question Palette</span>
          <span>${g.responses.filter(r => r.chosen !== null).length}/${g.questions.length}</span>
        </div>
        <div class="palette-grid">
          ${g.responses.map((r, i) => {
            const q = g.questions[i];
            const cls = ['palette-btn'];
            if (i === g.currentIndex) cls.push('current');
            if (r.flagged) cls.push('flagged');
            if (r.revealed) {
              cls.push(r.chosen === q.answer ? 'correct' : 'wrong');
            } else if (r.chosen !== null) {
              cls.push('answered');
            }
            return `<button class="${cls.join(' ')}" data-jump="${i}">${i + 1}</button>`;
          }).join('')}
        </div>
        <button class="btn btn-emerald btn-sm" id="palette-submit" style="width:100%;margin-top:14px">Submit Test Now</button>
      </div>
    `;
  }

  const standings = isMP ? state.room.players : getLocalStandings(state.game);
  const meId = isMP ? state.socket?.id : 'me';

  return `
    <div class="card" style="padding:18px">
      <div class="setting-label" style="margin-bottom:10px">
        <span>Live Standings</span>
        <span>${standings.filter(p => p.answeredCurrent).length}/${standings.length} locked</span>
      </div>
      <div class="live-rank-list">
        ${standings.map((p, idx) => {
          const rank = p.rank || idx + 1;
          const deltaHtml = p.rankDelta > 0
            ? `<span class="rank-delta-up">▲${p.rankDelta}</span>`
            : p.rankDelta < 0
              ? `<span class="rank-delta-down">▼${Math.abs(p.rankDelta)}</span>`
              : '';
          return `
            <div class="live-rank-row ${p.id === meId ? 'is-me' : ''}">
              <div class="rank-num ${rank <= 3 ? `r${rank}` : ''}">#${rank}</div>
              <span style="font-size:1.25rem">${escapeHtml(p.avatar)}</span>
              <div class="live-rank-info">
                <div class="live-rank-name">${escapeHtml(p.nickname)} ${deltaHtml}</div>
                <div class="live-rank-sub">
                  <span>${p.answeredCurrent ? '✓ Locked' : 'Thinking…'}</span>
                  ${p.streak >= 2 ? `<span style="color:var(--amber)">🔥${p.streak}</span>` : ''}
                </div>
              </div>
              <div class="live-score">${p.score}</div>
            </div>
          `;
        }).join('')}
      </div>
    </div>

    <div class="card" style="padding:14px">
      <div class="setting-label" style="margin-bottom:8px"><span>Quick Reaction</span></div>
      <div class="reaction-bar">
        ${state.meta.taunts.map(t => `<button class="react-btn" data-live-react="${t.emoji}" title="${t.label}">${t.emoji}</button>`).join('')}
      </div>
    </div>
  `;
}

function updateLiveSidebar() {
  const el = document.getElementById('live-sidebar');
  if (!el) return;
  el.innerHTML = renderSidebarInner();
  bindSidebarEvents();
}

function bindSidebarEvents() {
  document.querySelectorAll('[data-jump]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.game.currentIndex = Number(btn.getAttribute('data-jump'));
      startLocalRound();
    });
  });
  document.getElementById('palette-submit')?.addEventListener('click', () => finishLocalMatch());
  document.querySelectorAll('[data-live-react]').forEach(btn => {
    btn.addEventListener('click', () => {
      const emoji = btn.getAttribute('data-live-react');
      if (!state.game && state.room && state.socket) {
        state.socket.emit('game:react', { emoji });
      } else {
        showFloatingReaction({
          avatar: state.profile.avatar,
          nickname: state.profile.nickname,
          emoji
        });
      }
    });
  });
}

// ---------------- VIEW: RESULTS ----------------
function renderResults() {
  const r = state.results;
  if (!r) {
    state.view = 'home';
    render();
    return;
  }
  const me = r.standings.find(p => p.id === r.meId) || r.standings[0];
  const totalQ = me.correct + me.wrong + me.skipped;
  const acc = totalQ ? Math.round((me.correct / totalQ) * 100) : 0;

  // Arrange podium visually: 2nd, 1st, 3rd
  const p1 = r.standings[0];
  const p2 = r.standings[1];
  const p3 = r.standings[2];

  const filteredReview = r.review.filter(item => {
    if (state.reviewFilter === 'correct') return item.chosen === item.answer;
    if (state.reviewFilter === 'wrong') return item.chosen !== -1 && item.chosen !== item.answer;
    if (state.reviewFilter === 'skipped') return item.chosen === -1;
    return true;
  });

  rootEl.innerHTML = `
    <div class="fade-in">
      ${r.newlyUnlocked?.length ? `
        <div class="unlock-banner">
          <span style="font-size:1.6rem">🏅</span>
          <div>
            <strong>New Competitive Nickname${r.newlyUnlocked.length > 1 ? 's' : ''} Unlocked!</strong>
            <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:4px">
              ${r.newlyUnlocked.map(t => `<span class="title-tag" style="color:${t.color};border-color:${t.color}">${escapeHtml(t.badge)} ${escapeHtml(t.name)}</span>`).join('')}
            </div>
          </div>
        </div>
      ` : ''}

      ${r.examPattern ? (() => {
        const passed = acc >= r.examPattern.cutoffPct;
        return `
          <div class="unlock-banner" style="border-color:${passed ? 'var(--emerald)' : 'var(--amber)'};background:${passed ? 'var(--emerald-bg)' : 'var(--amber-bg)'}">
            <span style="font-size:1.5rem">${passed ? '✅' : '📊'}</span>
            <div>
              <strong>${escapeHtml(r.examPattern.examName)} Cutoff Check: ${passed ? 'Cleared Estimated Cutoff!' : 'Below Estimated Cutoff'}</strong>
              <div class="muted" style="font-size:0.84rem">Your accuracy: <strong>${acc}%</strong> vs target cutoff <strong>${r.examPattern.cutoffPct}%</strong> (${r.examPattern.totalMinutes} min pattern). Missed questions were automatically queued in <strong>Smart Revision</strong>.</div>
            </div>
          </div>
        `;
      })() : ''}

      <div class="card" style="margin-bottom:20px;text-align:center">
        <div class="hero-eyebrow" style="margin-bottom:10px">
          ${r.mode === 'solo' ? '📝 Test Completed' : me.rank === 1 ? '👑 Victory!' : `🏁 Finished #${me.rank} of ${r.standings.length}`}
        </div>
        <h1 class="hero-title" style="font-size:2rem;margin-bottom:6px">
          ${r.mode === 'solo' ? `You scored ${acc}% accuracy!` : me.rank === 1 ? `${escapeHtml(me.nickname)} Dominates the Arena!` : `Good fight, ${escapeHtml(me.nickname)}!`}
        </h1>
        <p class="muted" style="margin:0">
          🔥 Day Streak: <strong>${state.profile.currentDayStreak} day${state.profile.currentDayStreak === 1 ? '' : 's'}</strong> •
          XP Earned: <strong style="color:var(--cyan)">+${r.xpEarned} XP</strong> •
          Rating: <strong style="color:${r.ratingDelta >= 0 ? 'var(--emerald)' : 'var(--crimson)'}">${r.ratingDelta >= 0 ? `+${r.ratingDelta}` : r.ratingDelta}</strong>
        </p>

        ${r.standings.length >= 2 ? `
          <div class="podium-wrap">
            ${p2 ? `
              <div class="podium-slot p2">
                <div class="podium-avatar">${escapeHtml(p2.avatar)}</div>
                <strong style="font-size:0.9rem">${escapeHtml(p2.nickname)}</strong>
                <div class="podium-block">
                  <div class="podium-rank">#2</div>
                  <div style="font-family:var(--font-mono);font-weight:700">${p2.score} pts</div>
                  <div class="muted" style="font-size:0.75rem">${p2.correct}/${totalQ} right</div>
                </div>
              </div>
            ` : ''}
            ${p1 ? `
              <div class="podium-slot p1">
                <div style="font-size:1.5rem;margin-bottom:-4px">👑</div>
                <div class="podium-avatar">${escapeHtml(p1.avatar)}</div>
                <strong style="font-size:1rem">${escapeHtml(p1.nickname)}</strong>
                <div class="podium-block">
                  <div class="podium-rank">#1</div>
                  <div style="font-family:var(--font-mono);font-weight:700">${p1.score} pts</div>
                  <div class="muted" style="font-size:0.75rem">${p1.correct}/${totalQ} right</div>
                </div>
              </div>
            ` : ''}
            ${p3 ? `
              <div class="podium-slot p3">
                <div class="podium-avatar">${escapeHtml(p3.avatar)}</div>
                <strong style="font-size:0.9rem">${escapeHtml(p3.nickname)}</strong>
                <div class="podium-block">
                  <div class="podium-rank">#3</div>
                  <div style="font-family:var(--font-mono);font-weight:700">${p3.score} pts</div>
                  <div class="muted" style="font-size:0.75rem">${p3.correct}/${totalQ} right</div>
                </div>
              </div>
            ` : ''}
          </div>
        ` : ''}

        <div style="display:flex;flex-wrap:wrap;justify-content:center;gap:10px;margin-top:20px">
          ${r.mode === 'multiplayer' && state.room ? `
            <button class="btn btn-primary" id="res-rematch">🔁 Play Again (Same Room)</button>
            <button class="btn btn-secondary" id="res-leave-room">🏠 Leave Room</button>
          ` : `
            <button class="btn btn-primary" id="res-play-again">🔁 Play Again</button>
          `}
          <button class="btn btn-secondary" id="res-new-setup">⚙️ New Topics / Mode</button>
          <button class="btn btn-cyan" id="res-share">${icon('copy')} Copy Result Card</button>
          <button class="btn btn-secondary" id="res-coach">🧠 AI Coach Plan</button>
          <button class="btn btn-ghost" id="res-stats">📊 Full Progress</button>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">Score</div>
          <div class="kpi-value" style="color:var(--cyan)">${me.score}</div>
          <div class="kpi-sub">Best combo: ${me.bestStreak}x 🔥</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Correct</div>
          <div class="kpi-value" style="color:var(--emerald)">${me.correct}</div>
          <div class="kpi-sub">Accuracy: ${acc}%</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Wrong / Skipped</div>
          <div class="kpi-value" style="color:var(--crimson)">${me.wrong} <span class="muted" style="font-size:1rem">/ ${me.skipped}</span></div>
          <div class="kpi-sub">Avg speed: ${me.avgTime || 0}s</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">New Rating</div>
          <div class="kpi-value">${state.profile.rating}</div>
          <div class="kpi-sub" style="color:${r.ratingDelta >= 0 ? 'var(--emerald)' : 'var(--crimson)'}">${r.ratingDelta >= 0 ? `▲ +${r.ratingDelta}` : `▼ ${r.ratingDelta}`} this match</div>
        </div>
      </div>

      <div class="card">
        <div class="section-header" style="flex-wrap:wrap">
          <h2 class="section-title">Question Review &amp; Solutions</h2>
          <div class="chip-row">
            ${['all', 'wrong', 'correct', 'skipped'].map(f => `
              <button class="chip ${state.reviewFilter === f ? 'active' : ''}" data-rev-filter="${f}" style="text-transform:capitalize">${f}</button>
            `).join('')}
          </div>
        </div>
        <div class="review-list">
          ${filteredReview.length ? filteredReview.map((item, i) => {
            const st = item.chosen === item.answer ? 'correct' : item.chosen === -1 ? 'skipped' : 'wrong';
            const t = getTopicById(item.topic);
            return `
              <div class="review-item ${st}">
                <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:8px">
                  <span class="badge" style="background:${t.accentBg};color:${t.color}">${escapeHtml(t.name)}</span>
                  <span class="badge badge-exam">${escapeHtml(item.examTag)}</span>
                  <span class="badge ${st === 'correct' ? 'badge-easy' : st === 'skipped' ? 'badge-medium' : 'badge-hard'}">
                    ${st === 'correct' ? '✓ Correct' : st === 'skipped' ? '⏱ Skipped' : '✕ Wrong'}
                  </span>
                </div>
                <strong style="font-size:0.98rem">${i + 1}. ${escapeHtml(item.question)}</strong>
                ${item.code ? `<pre class="code-block" style="margin-top:10px"><code>${escapeHtml(item.code)}</code></pre>` : ''}
                <div class="review-options">
                  ${item.options.map((opt, oi) => `
                    <div class="review-opt ${oi === item.answer ? 'is-correct' : (oi === item.chosen && oi !== item.answer ? 'is-picked-wrong' : '')}">
                      <strong>${OPTION_KEYS[oi]}.</strong> ${escapeHtml(opt)}
                      ${oi === item.answer ? ' ✓' : (oi === item.chosen ? ' (You)' : '')}
                    </div>
                  `).join('')}
                </div>
                <div class="muted" style="font-size:0.86rem"><strong>Explanation:</strong> ${escapeHtml(item.explanation)}</div>
              </div>
            `;
          }).join('') : `<p class="muted">No questions match the "${state.reviewFilter}" filter.</p>`}
        </div>
      </div>
    </div>
  `;

  document.getElementById('res-rematch')?.addEventListener('click', () => {
    if (!state.room || !state.socket) {
      state.view = 'home';
      render();
      return;
    }
    state.socket.emit('game:rematch');
    state.view = 'lobby';
    render();
    if (state.room.hostId !== state.socket.id) {
      showToast('Returned to room — waiting for host to start the next match!', 'info');
    }
  });
  document.getElementById('res-leave-room')?.addEventListener('click', () => {
    state.socket?.emit('room:leave');
    state.room = null;
    state.view = 'home';
    render();
  });
  document.getElementById('res-play-again')?.addEventListener('click', () => {
    startLocalMatch(r.mode === 'solo' ? 'solo' : 'bot');
  });
  document.getElementById('res-new-setup')?.addEventListener('click', () => {
    state.setupMode = r.mode === 'multiplayer' ? 'multiplayer' : r.mode;
    state.view = 'setup';
    render();
  });
  document.getElementById('res-stats')?.addEventListener('click', () => {
    state.view = 'stats';
    render();
  });
  document.getElementById('res-coach')?.addEventListener('click', () => {
    state.view = 'coach';
    render();
  });
  document.getElementById('res-share')?.addEventListener('click', () => {
    const t = getEquippedTitle(state.profile);
    const txt = `⚡ RankRush Arena — ${state.profile.avatar} ${state.profile.nickname} (${t.name})\nMode: ${r.mode.toUpperCase()} | Rank #${me.rank}/${r.standings.length}\nScore: ${me.score} | Correct: ${me.correct}/${totalQ} (${acc}%)\n🔥 Streak: ${state.profile.currentDayStreak} days | Rating: ${state.profile.rating}`;
    copyText(txt, 'Share card copied!');
  });
  rootEl.querySelectorAll('[data-rev-filter]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.reviewFilter = btn.getAttribute('data-rev-filter');
      render();
    });
  });
}

// ---------------- VIEW: AI EXAM COACH & EXAM PREP ----------------
function renderCoach() {
  const p = state.profile;
  const topics = state.meta?.topics || [];
  const activeExam = getExamPath(p.targetExam || 'SSC');
  const readiness = computeReadinessScore(p, topics);
  const analysis = analyzeWeaknesses(p, topics);
  const rev = getRevisionStats(p);
  const plan = generateDailyPlan(p, topics, activeExam.id);
  const dailyDone = p.dailyChallengeDone?.[todayKey()];

  rootEl.innerHTML = `
    <div class="fade-in">
      <div class="section-header" style="flex-wrap:wrap">
        <div>
          <h1 class="section-title" style="font-size:1.85rem">🧠 Your AI Exam Coach</h1>
          <p class="muted" style="margin:2px 0 0;font-size:0.9rem">RankRush — Prepare Smart. Practice Hard. Compete. Crack Your Exam.</p>
        </div>
        <span class="badge badge-exam" style="font-size:0.82rem;padding:6px 12px">${activeExam.badge} Active Path: ${escapeHtml(activeExam.name)}</span>
      </div>

      <!-- 1. COACH HERO: READINESS SCORE + TODAY'S PLAN -->
      <div class="coach-hero-grid">
        <section class="card readiness-card">
          <div class="setting-label" style="margin-bottom:6px">
            <span>Exam Readiness Score</span>
            <span class="badge badge-medium">ESTIMATE ONLY</span>
          </div>
          <div class="readiness-score-row">
            <div class="readiness-number" style="color:${readiness.total >= 65 ? 'var(--emerald)' : readiness.total >= 40 ? 'var(--amber)' : 'var(--primary)'}">
              ${readiness.total}<span class="muted" style="font-size:1.1rem">/100</span>
            </div>
            <div>
              <div style="font-weight:700;font-size:1.05rem">${escapeHtml(readiness.band)}</div>
              <div class="muted" style="font-size:0.82rem">Based on ${readiness.totalAttempted} answered questions</div>
            </div>
          </div>
          <div class="readiness-bars">
            ${readiness.breakdown.map(b => `
              <div>
                <div class="mastery-row-head" style="font-size:0.8rem">
                  <span>${escapeHtml(b.label)}</span>
                  <span style="font-family:var(--font-mono)">${b.score}/${b.max}</span>
                </div>
                <div class="progress-track"><div class="progress-fill" style="width:${Math.round((b.score / b.max) * 100)}%;background:${b.color}"></div></div>
              </div>
            `).join('')}
          </div>
          <p class="muted" style="font-size:0.76rem;margin:12px 0 0;line-height:1.4">
            Illustrative preparation estimate based on your accuracy, topic coverage, streak consistency, and mock volume — <strong>not a prediction of exam selection</strong>.
          </p>
        </section>

        <section class="card">
          <div class="section-header" style="margin-bottom:12px">
            <h2 class="section-title">Today's Personalized Plan</h2>
            <span class="muted" style="font-size:0.78rem">Updates live as you practice</span>
          </div>
          <div class="plan-list">
            ${plan.map(step => `
              <div class="plan-item">
                <span class="plan-icon">${step.icon}</span>
                <div class="plan-body">
                  <strong>${escapeHtml(step.title)}</strong>
                  <small class="muted">${escapeHtml(step.meta)}</small>
                </div>
                <button class="btn btn-primary btn-sm" data-plan-action="${step.action}" data-topic="${step.topicId || ''}" data-count="${step.count || 15}" data-exam="${step.examId || activeExam.id}">${escapeHtml(step.cta)}</button>
              </div>
            `).join('')}
          </div>
        </section>
      </div>

      <!-- 2. AI WEAKNESS DETECTOR + SMART REVISION -->
      <div class="stats-2col" style="margin-top:20px">
        <section class="card">
          <div class="section-header" style="margin-bottom:12px">
            <h2 class="section-title">🎯 AI Weakness Detector</h2>
            <button class="btn btn-secondary btn-sm" id="coach-drill-weakest">Drill Weakest</button>
          </div>
          <div class="weakness-list">
            ${analysis.map(row => `
              <div class="weakness-row">
                <div>
                  <div style="font-weight:700;font-size:0.92rem">${escapeHtml(row.topic.name)}</div>
                  <div class="muted" style="font-size:0.78rem">${row.attempted ? `${row.correct}/${row.attempted} right • ${row.accuracy}% accuracy` : 'No attempts yet'}</div>
                </div>
                <div style="display:flex;align-items:center;gap:8px">
                  <span class="weak-badge tone-${row.tone}">${escapeHtml(row.status)}</span>
                  <button class="btn btn-ghost btn-sm" data-drill-topic="${row.topic.id}">Drill</button>
                </div>
              </div>
            `).join('')}
          </div>
        </section>

        <section class="card">
          <div class="section-header" style="margin-bottom:12px">
            <h2 class="section-title">🔁 Smart Revision (1 · 3 · 7 · 14d)</h2>
            <span class="weak-badge ${rev.due.length ? 'tone-crimson' : 'tone-emerald'}">${rev.due.length} Due Today</span>
          </div>
          <p class="muted" style="font-size:0.84rem;margin:0 0 12px">
            Every wrong answer is automatically scheduled for spaced repetition at <strong>1, 3, 7, and 14 days</strong> until you master it.
          </p>
          <div class="stage-grid">
            <div class="stage-box"><strong>${rev.byStage[0]}</strong><small>Day 1</small></div>
            <div class="stage-box"><strong>${rev.byStage[1]}</strong><small>Day 3</small></div>
            <div class="stage-box"><strong>${rev.byStage[2]}</strong><small>Day 7</small></div>
            <div class="stage-box"><strong>${rev.byStage[3]}</strong><small>Day 14</small></div>
            <div class="stage-box stage-mastered"><strong>${rev.mastered.length}</strong><small>Mastered</small></div>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:14px">
            <button class="btn btn-primary" id="coach-rev-due" ${rev.due.length ? '' : 'disabled'}>Revise Due Now (${rev.due.length})</button>
            <button class="btn btn-secondary" id="coach-rev-all" ${rev.totalActive ? '' : 'disabled'}>Review All Mistakes (${rev.totalActive})</button>
          </div>
        </section>
      </div>

      <!-- 3. DAILY CURRENT AFFAIRS & GK CHALLENGE -->
      <section class="card" style="margin-top:20px">
        <div class="section-header" style="flex-wrap:wrap;margin-bottom:8px">
          <div>
            <h2 class="section-title">📅 Daily Exam GK &amp; Current-Pattern Challenge</h2>
            <p class="muted" style="margin:2px 0 0;font-size:0.84rem">
              Deterministic date-seeded set for <strong>${todayKey()}</strong> — every aspirant gets the exact same questions today. *(Uses RankRush's verified GK bank; live breaking-news API not connected.)*
            </p>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:8px">
            <button class="btn btn-primary" id="coach-daily-15">${dailyDone ? `Replay Daily (${dailyDone.correct}/${dailyDone.total})` : 'Start Daily 15 Qs'}</button>
            <button class="btn btn-secondary" id="coach-monthly-30">Monthly Revision Test (30 Qs)</button>
          </div>
        </div>
      </section>

      <!-- 4. EXAM-SPECIFIC PREPARATION DASHBOARD & FULL-LENGTH MOCKS -->
      <section style="margin-top:24px">
        <div class="section-header" style="flex-wrap:wrap;margin-bottom:12px">
          <div>
            <h2 class="section-title" style="font-size:1.35rem">🎓 Exam-Specific Preparation Paths &amp; Full-Length Mocks</h2>
            <p class="muted" style="margin:2px 0 0;font-size:0.86rem">Real exam patterns with time limits, negative marking, sectional cutoff checks, and full solutions.</p>
          </div>
        </div>
        <div class="exam-path-grid">
          ${EXAM_PATHS.map(ep => {
            const isActive = ep.id === activeExam.id;
            return `
              <div class="card exam-path-card ${isActive ? 'is-active' : ''}">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
                  <div style="display:flex;align-items:center;gap:8px">
                    <span style="font-size:1.45rem">${ep.badge}</span>
                    <strong>${escapeHtml(ep.name)}</strong>
                  </div>
                  ${isActive ? '<span class="badge badge-easy">ACTIVE</span>' : `<button class="btn btn-ghost btn-sm" data-set-exam="${ep.id}">Set Goal</button>`}
                </div>
                <p class="muted" style="font-size:0.82rem;margin:6px 0 10px">${escapeHtml(ep.tagline)}</p>
                <div class="exam-meta-line">${escapeHtml(ep.fullMock.label)} • Target ${ep.targetAccuracy}%</div>
                <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:12px">
                  <button class="btn btn-primary btn-sm" data-launch-mock="mini" data-exam-id="${ep.id}">Mini Mock (${ep.miniMock.count}Q)</button>
                  <button class="btn btn-secondary btn-sm" data-launch-mock="full" data-exam-id="${ep.id}">Full Mock (${ep.fullMock.count}Q)</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </section>
    </div>
  `;

  rootEl.querySelectorAll('[data-plan-action]').forEach(btn => {
    btn.addEventListener('click', () => {
      sound.click();
      const act = btn.getAttribute('data-plan-action');
      if (act === 'revision-due') launchSmartRevision(true);
      else if (act === 'revision-all') launchSmartRevision(false);
      else if (act === 'topic-drill') launchTopicDrill(btn.getAttribute('data-topic'), Number(btn.getAttribute('data-count')) || 15);
      else if (act === 'daily-challenge') launchDailyChallenge(15, 'Daily GK & Exam Challenge');
      else if (act === 'mini-mock') launchExamMock(btn.getAttribute('data-exam') || activeExam.id, 'mini');
    });
  });

  document.getElementById('coach-drill-weakest')?.addEventListener('click', () => {
    sound.click();
    const target = analysis[0]?.topic?.id || 'competitive';
    launchTopicDrill(target, 15);
  });

  rootEl.querySelectorAll('[data-drill-topic]').forEach(btn => {
    btn.addEventListener('click', () => {
      sound.click();
      launchTopicDrill(btn.getAttribute('data-drill-topic'), 15);
    });
  });

  document.getElementById('coach-rev-due')?.addEventListener('click', () => {
    sound.click();
    launchSmartRevision(true);
  });
  document.getElementById('coach-rev-all')?.addEventListener('click', () => {
    sound.click();
    launchSmartRevision(false);
  });
  document.getElementById('coach-daily-15')?.addEventListener('click', () => {
    sound.click();
    launchDailyChallenge(15, 'Daily GK & Exam Challenge');
  });
  document.getElementById('coach-monthly-30')?.addEventListener('click', () => {
    sound.click();
    launchDailyChallenge(30, 'Monthly Current Affairs & GK Revision');
  });

  rootEl.querySelectorAll('[data-set-exam]').forEach(btn => {
    btn.addEventListener('click', () => {
      sound.click();
      state.profile.targetExam = btn.getAttribute('data-set-exam');
      saveProfile(state.profile);
      syncStatsToServer();
      showToast(`Target exam set to ${getExamPath(state.profile.targetExam).name}`, 'success');
      renderCoach();
    });
  });

  rootEl.querySelectorAll('[data-launch-mock]').forEach(btn => {
    btn.addEventListener('click', () => {
      sound.click();
      launchExamMock(btn.getAttribute('data-exam-id'), btn.getAttribute('data-launch-mock'));
    });
  });
}

// ---------------- VIEW: LEADERBOARD ----------------
function renderLeaderboard() {
  const q = state.lbSearch.trim().toLowerCase();
  const rows = state.lbRows.filter(r => !q || r.nickname.toLowerCase().includes(q) || (r.title || '').toLowerCase().includes(q) || (r.college || '').toLowerCase().includes(q));
  const examOpts = ['All', ...EXAM_PATHS.map(e => e.id)];
  const stateOpts = ['All', ...(state.lbFilters?.states || []), ...INDIAN_STATES].filter((v, i, a) => a.indexOf(v) === i);

  rootEl.innerHTML = `
    <div class="fade-in">
      <div class="section-header" style="flex-wrap:wrap">
        <div>
          <h1 class="section-title" style="font-size:1.8rem">🏆 All-India Leaderboard</h1>
          <p class="muted" style="margin:2px 0 0;font-size:0.9rem">Filter rankings by target exam, state, college, or overall performance.</p>
        </div>
        <input class="input" id="lb-search" value="${escapeHtml(state.lbSearch)}" placeholder="Search nickname, title, or college…" style="max-width:260px" />
      </div>

      <div class="card">
        <div class="filter-bar">
          <select class="input" id="lb-exam" aria-label="Filter by exam" style="max-width:170px">
            ${examOpts.map(e => `<option value="${escapeHtml(e)}" ${state.lbExam === e ? 'selected' : ''}>${e === 'All' ? 'All Exams' : escapeHtml(e)}</option>`).join('')}
          </select>
          <select class="input" id="lb-state" aria-label="Filter by state" style="max-width:190px">
            ${stateOpts.map(st => `<option value="${escapeHtml(st)}" ${state.lbState === st ? 'selected' : ''}>${st === 'All' ? 'All India (States)' : escapeHtml(st)}</option>`).join('')}
          </select>
          <input class="input" id="lb-college" value="${escapeHtml(state.lbCollege)}" placeholder="Filter by college…" style="max-width:200px" />
          <button class="btn btn-secondary btn-sm" id="lb-apply-filters">Apply</button>
          ${(state.lbExam !== 'All' || state.lbState !== 'All' || state.lbCollege) ? `<button class="btn btn-ghost btn-sm" id="lb-clear-filters">Clear</button>` : ''}
        </div>

        <div class="chip-row" style="margin-bottom:16px">
          ${[
            ['rating', '⚡ Rating'],
            ['wins', '👑 Wins'],
            ['streak', '🔥 Day Streak'],
            ['correct', '✅ Total Correct'],
            ['accuracy', '🎯 Accuracy']
          ].map(([k, lbl]) => `
            <button class="chip ${state.lbSort === k ? 'active' : ''}" data-lb-sort="${k}">${lbl}</button>
          `).join('')}
        </div>

        ${state.lbLoading ? `
          <div class="loading-screen" style="min-height:180px"><div class="spinner"></div></div>
        ` : rows.length === 0 ? `
          <div style="text-align:center;padding:42px 16px" class="muted">
            <div style="font-size:2rem;margin-bottom:8px">🏆</div>
            <strong style="color:var(--text);display:block;font-size:1.02rem;margin-bottom:4px">No players ranked yet!</strong>
            Sign in and play your first quiz or mock test to claim <strong>#1 on the All-India Leaderboard</strong>.
          </div>
        ` : `
          <div class="table-wrap">
            <table class="lb-table">
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Player &amp; Exam Tag</th>
                  <th>Rating</th>
                  <th>Correct</th>
                  <th>Accuracy</th>
                  <th>Wins</th>
                  <th>Streak</th>
                </tr>
              </thead>
              <tbody>
                ${rows.map((p, idx) => {
                  const acc = p.totalAnswered ? Math.round((p.totalCorrect / p.totalAnswered) * 100) : 0;
                  const isMe = p.playerId === state.profile.playerId;
                  const metaBits = [p.targetExam, p.stateRegion, p.college].filter(Boolean).join(' • ');
                  return `
                    <tr class="${isMe ? 'is-me' : ''}">
                      <td><strong style="font-family:var(--font-mono);color:${idx === 0 ? '#facc15' : idx === 1 ? '#cbd5e1' : idx === 2 ? '#f59e0b' : 'var(--text-muted)'}">#${idx + 1}</strong></td>
                      <td>
                        <div style="display:flex;align-items:center;gap:10px">
                          <span style="font-size:1.35rem">${escapeHtml(p.avatar)}</span>
                          <div>
                            <div style="font-weight:700">${escapeHtml(p.nickname)} ${isMe ? '<span class="badge badge-easy">YOU</span>' : ''} ${p.isBot ? '<span class="badge badge-exam">BOT</span>' : ''}</div>
                            <span class="title-tag" style="color:${escapeHtml(p.titleColor || '#94a3b8')}">${escapeHtml(p.title || 'Arena Rookie')}</span>
                            ${metaBits ? `<div class="muted" style="font-size:0.72rem;margin-top:2px">${escapeHtml(metaBits)}</div>` : ''}
                          </div>
                        </div>
                      </td>
                      <td><strong style="font-family:var(--font-mono);color:var(--cyan)">${p.rating}</strong></td>
                      <td>${p.totalCorrect}</td>
                      <td>${acc}%</td>
                      <td>${p.wins}</td>
                      <td><span style="color:var(--amber);font-weight:700">🔥 ${p.dayStreak}d</span></td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>
    </div>
  `;

  rootEl.querySelectorAll('[data-lb-sort]').forEach(btn => {
    btn.addEventListener('click', () => {
      sound.click();
      fetchLeaderboard(btn.getAttribute('data-lb-sort'));
    });
  });

  document.getElementById('lb-exam')?.addEventListener('change', (e) => {
    state.lbExam = e.target.value;
    fetchLeaderboard(state.lbSort);
  });
  document.getElementById('lb-state')?.addEventListener('change', (e) => {
    state.lbState = e.target.value;
    fetchLeaderboard(state.lbSort);
  });
  document.getElementById('lb-apply-filters')?.addEventListener('click', () => {
    state.lbCollege = (document.getElementById('lb-college')?.value || '').trim();
    fetchLeaderboard(state.lbSort);
  });
  document.getElementById('lb-clear-filters')?.addEventListener('click', () => {
    state.lbExam = 'All';
    state.lbState = 'All';
    state.lbCollege = '';
    fetchLeaderboard(state.lbSort);
  });

  document.getElementById('lb-search')?.addEventListener('input', (e) => {
    state.lbSearch = e.target.value;
    const caret = e.target.selectionStart;
    renderLeaderboard();
    const next = document.getElementById('lb-search');
    if (next) {
      next.focus();
      next.setSelectionRange(caret, caret);
    }
  });
}

// ---------------- VIEW: STATS & PROGRESS ----------------
function renderStats() {
  const p = state.profile;
  const lvl = getLevelInfo(p.xp);
  const totalAttempted = p.totalCorrect + p.totalWrong;
  const acc = totalAttempted ? Math.round((p.totalCorrect / totalAttempted) * 100) : 0;
  const days28 = getLastNDays(28);
  const unlockedSet = new Set(p.unlockedTitles || ['contender']);

  rootEl.innerHTML = `
    <div class="fade-in">
      <div class="section-header" style="flex-wrap:wrap">
        <div>
          <h1 class="section-title" style="font-size:1.8rem">📊 Progress, Streaks &amp; Nicknames</h1>
          <p class="muted" style="margin:2px 0 0;font-size:0.9rem">${escapeHtml(p.avatar)} ${escapeHtml(p.nickname)} • Level ${lvl.level} (${lvl.progressXp}/${lvl.neededXp} XP to next level)</p>
        </div>
        <button class="btn btn-secondary" id="stats-edit-profile">✏️ Edit Nickname &amp; Title</button>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">Day Streak</div>
          <div class="kpi-value" style="color:var(--amber)">🔥 ${p.currentDayStreak}d</div>
          <div class="kpi-sub">Longest ever: ${p.longestDayStreak} days</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Correct Answers</div>
          <div class="kpi-value" style="color:var(--emerald)">${p.totalCorrect}</div>
          <div class="kpi-sub">${p.totalWrong} wrong • ${p.totalSkipped} skipped</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Overall Accuracy</div>
          <div class="kpi-value" style="color:var(--cyan)">${acc}%</div>
          <div class="kpi-sub">Best combo: ${p.bestCombo}x streak</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Matches &amp; Wins</div>
          <div class="kpi-value">${p.wins} <span class="muted" style="font-size:1rem">/ ${p.matchesPlayed}</span></div>
          <div class="kpi-sub">Rating: ${p.rating}</div>
        </div>
      </div>

      <div class="stats-2col">
        <div class="card">
          <div class="section-header">
            <h2 class="section-title">28-Day Activity Heatmap</h2>
            <span class="muted" style="font-size:0.78rem">Goal: ${p.dailyGoal} Qs/day</span>
          </div>
          <div class="heatmap-grid">
            ${days28.map(d => {
              const cnt = p.dailyLog?.[d.key] || 0;
              const lvlCls = cnt === 0 ? '' : cnt < 5 ? 'lvl1' : cnt < 12 ? 'lvl2' : 'lvl3';
              return `<div class="heat-cell ${lvlCls}" title="${d.key}: ${cnt} questions answered" style="${d.isToday ? 'box-shadow:0 0 0 2px var(--primary)' : ''}">${cnt > 0 ? cnt : d.dayNum}</div>`;
            }).join('')}
          </div>
        </div>

        <div class="card">
          <h2 class="section-title" style="margin-bottom:14px">Topic Mastery</h2>
          <div class="mastery-list">
            ${state.meta.topics.map(t => {
              const ts = p.topicStats?.[t.id] || { correct: 0, wrong: 0, skipped: 0 };
              const tot = ts.correct + ts.wrong;
              const pct = tot ? Math.round((ts.correct / tot) * 100) : 0;
              return `
                <div>
                  <div class="mastery-row-head">
                    <span>${escapeHtml(t.name)}</span>
                    <span class="muted" style="font-family:var(--font-mono);font-size:0.8rem">${ts.correct}/${tot} (${pct}%)</span>
                  </div>
                  <div class="progress-bar">
                    <div class="progress-fill" style="width:${pct}%;background:${t.color}"></div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      </div>

      <div class="card" style="margin-bottom:20px">
        <div class="section-header">
          <h2 class="section-title">Competitive Nicknames &amp; Titles (${unlockedSet.size}/${TITLE_RULES.length})</h2>
          <span class="muted" style="font-size:0.82rem">Click an unlocked title to equip it</span>
        </div>
        <div class="titles-grid">
          ${TITLE_RULES.map(rule => {
            const unlocked = unlockedSet.has(rule.id);
            const equipped = p.equippedTitleId === rule.id;
            return `
              <button class="title-card ${unlocked ? 'unlocked' : 'locked'}" data-equip="${rule.id}" style="--title-color:${rule.color}" ${unlocked ? '' : 'disabled'}>
                <div style="display:flex;align-items:center;justify-content:space-between">
                  <strong style="color:${unlocked ? rule.color : 'var(--text-muted)'}">${escapeHtml(rule.badge)} ${escapeHtml(rule.name)}</strong>
                  ${equipped ? '<span class="badge badge-easy">EQUIPPED</span>' : unlocked ? '<span class="badge badge-exam">Equip</span>' : '<span>🔒</span>'}
                </div>
                <span class="muted" style="font-size:0.78rem;text-align:left">${escapeHtml(rule.desc)}</span>
              </button>
            `;
          }).join('')}
        </div>
      </div>

      <div class="card">
        <h2 class="section-title" style="margin-bottom:14px">Recent Matches</h2>
        ${p.matchHistory?.length ? `
          <div class="table-wrap">
            <table class="lb-table">
              <thead>
                <tr><th>When</th><th>Mode</th><th>Score</th><th>Result</th><th>Accuracy</th><th>Rating Δ</th></tr>
              </thead>
              <tbody>
                ${p.matchHistory.map(m => `
                  <tr>
                    <td class="muted">${new Date(m.at).toLocaleDateString()} ${new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td>
                    <td style="text-transform:capitalize"><strong>${escapeHtml(m.mode)}</strong></td>
                    <td style="font-family:var(--font-mono)">${m.score}</td>
                    <td>${m.mode === 'solo' ? 'Test' : `#${m.rank}/${m.totalPlayers}`}</td>
                    <td>${m.correct}/${m.correct + m.wrong + m.skipped} (${m.accuracy}%)</td>
                    <td style="color:${m.ratingDelta >= 0 ? 'var(--emerald)' : 'var(--crimson)'};font-weight:700">${m.ratingDelta >= 0 ? `+${m.ratingDelta}` : m.ratingDelta}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        ` : `<p class="muted">Play your first match to start building your competitive history!</p>`}
      </div>
    </div>
  `;

  document.getElementById('stats-edit-profile')?.addEventListener('click', openProfileModal);
  rootEl.querySelectorAll('[data-equip]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.profile.equippedTitleId = btn.getAttribute('data-equip');
      saveProfile(state.profile);
      syncStatsToServer();
      sound.click();
      showToast('Equipped new competitive title!', 'success');
      render();
    });
  });
}

// ---------------- PROFILE MODAL ----------------
function openProfileModal() {
  const p = state.profile;
  const unlockedSet = new Set(p.unlockedTitles || ['contender']);
  let chosenAvatar = p.avatar;
  let chosenTitle = p.equippedTitleId;

  modalEl.innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true" aria-label="Edit player profile">
        <div class="section-header" style="margin-bottom:18px">
          <h2 class="section-title">Edit Player Identity</h2>
          <button class="icon-btn" id="modal-close">✕</button>
        </div>

        ${state.auth ? `
          <div class="cred-reveal-box" style="margin-bottom:16px">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px">
              <div>
                <strong style="font-size:0.9rem">Your Login Credentials</strong>
                <div class="muted" style="font-size:0.76rem">Hidden for privacy — tap Show to view</div>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" id="prof-toggle-creds">👁 Show</button>
            </div>
            <div class="cred-row">
              <span class="cred-lbl">Username:</span>
              <code class="cred-val" id="prof-cred-uid">••••••••</code>
              <button type="button" class="uid-pill" id="prof-copy-uid" title="Click to copy User ID">${icon('copy')} Copy</button>
            </div>
            <div class="cred-row" style="margin-top:6px">
              <span class="cred-lbl">Password:</span>
              <code class="cred-val" id="prof-cred-pass">${state.auth.savedPassword ? '••••••••' : 'Sign in again to save'}</code>
            </div>
          </div>
        ` : `
          <div class="warning-box" style="display:flex;align-items:center;justify-content:space-between;gap:10px">
            <span>Playing as <strong>Guest</strong>. Create an account with your own User ID &amp; password to save progress.</span>
            <button class="btn btn-primary btn-sm" id="prof-open-auth">Create / Sign In</button>
          </div>
        `}

        <div class="setting-group">
          <div class="setting-label"><span>Nickname</span><span>Shown to friends &amp; leaderboard</span></div>
          <input class="input" id="prof-nick" maxlength="20" value="${escapeHtml(p.nickname)}" placeholder="Enter your competitive nickname" />
        </div>

        <div class="setting-group">
          <div class="setting-label"><span>Avatar Emblem</span></div>
          <div class="avatar-picker">
            ${state.meta.avatars.map(av => `
              <button class="avatar-opt ${av === chosenAvatar ? 'selected' : ''}" data-avatar="${av}">${av}</button>
            `).join('')}
          </div>
        </div>

        <div class="setting-group">
          <div class="setting-label"><span>Equipped Competitive Title</span></div>
          <select class="input" id="prof-title">
            ${TITLE_RULES.filter(t => unlockedSet.has(t.id)).map(t => `
              <option value="${t.id}" ${t.id === chosenTitle ? 'selected' : ''}>${escapeHtml(t.badge)} ${escapeHtml(t.name)}</option>
            `).join('')}
          </select>
        </div>

        <div class="setting-group">
          <div class="setting-label"><span>Daily Question Goal</span></div>
          <input class="input" id="prof-goal" type="number" min="5" max="100" step="5" value="${p.dailyGoal}" />
        </div>

        <div class="setting-group">
          <div class="setting-label"><span>Target Exam (for AI Coach &amp; Leaderboard)</span></div>
          <select class="input" id="prof-exam">
            ${EXAM_PATHS.map(ep => `<option value="${ep.id}" ${(p.targetExam || 'SSC') === ep.id ? 'selected' : ''}>${ep.badge} ${escapeHtml(ep.name)}</option>`).join('')}
          </select>
        </div>

        <div class="setting-group">
          <div class="setting-label"><span>State (optional — for All-India Leaderboard)</span></div>
          <select class="input" id="prof-state">
            <option value="">Not specified</option>
            ${INDIAN_STATES.map(st => `<option value="${escapeHtml(st)}" ${(p.stateRegion || '') === st ? 'selected' : ''}>${escapeHtml(st)}</option>`).join('')}
          </select>
        </div>

        <div class="setting-group">
          <div class="setting-label"><span>College / Institute (optional)</span></div>
          <input class="input" id="prof-college" maxlength="60" value="${escapeHtml(p.college || '')}" placeholder="e.g. RV College, NITK, DU" />
        </div>

        <div style="display:flex;justify-content:space-between;gap:10px;margin-top:20px;flex-wrap:wrap">
          <div style="display:flex;gap:8px">
            ${state.auth ? `<button class="btn btn-secondary btn-sm" id="prof-logout">Sign Out</button>` : ''}
            <button class="btn btn-danger btn-sm" id="prof-reset">Reset Stats</button>
          </div>
          <div style="display:flex;gap:8px">
            <button class="btn btn-secondary" id="modal-cancel">Cancel</button>
            <button class="btn btn-primary" id="prof-save">Save Profile</button>
          </div>
        </div>
      </div>
    </div>
  `;

  const close = () => { modalEl.innerHTML = ''; };
  document.getElementById('modal-close')?.addEventListener('click', close);
  document.getElementById('modal-cancel')?.addEventListener('click', close);
  document.getElementById('modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') close();
  });

  modalEl.querySelectorAll('[data-avatar]').forEach(btn => {
    btn.addEventListener('click', () => {
      chosenAvatar = btn.getAttribute('data-avatar');
      modalEl.querySelectorAll('[data-avatar]').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
    });
  });

  document.getElementById('prof-save')?.addEventListener('click', () => {
    const nick = (document.getElementById('prof-nick')?.value || '').trim().slice(0, 20);
    const titleId = document.getElementById('prof-title')?.value || 'contender';
    const goal = Math.max(5, Math.min(100, Number(document.getElementById('prof-goal')?.value) || 10));
    if (!nick) {
      showToast('Please enter a valid nickname.', 'warn');
      return;
    }
    state.profile.nickname = nick;
    state.profile.avatar = chosenAvatar;
    state.profile.equippedTitleId = titleId;
    state.profile.dailyGoal = goal;
    state.profile.targetExam = document.getElementById('prof-exam')?.value || 'SSC';
    state.profile.stateRegion = (document.getElementById('prof-state')?.value || '').trim();
    state.profile.college = (document.getElementById('prof-college')?.value || '').trim().slice(0, 60);
    saveProfile(state.profile);
    syncStatsToServer();
    close();
    sound.click();
    showToast(`Profile updated! Welcome, ${nick}.`, 'success');
    render();
  });

  let credsVisible = false;
  document.getElementById('prof-toggle-creds')?.addEventListener('click', () => {
    credsVisible = !credsVisible;
    const uidEl = document.getElementById('prof-cred-uid');
    const passEl = document.getElementById('prof-cred-pass');
    const btn = document.getElementById('prof-toggle-creds');
    if (uidEl) uidEl.textContent = credsVisible ? state.auth.uniqueId : '••••••••';
    if (passEl) {
      passEl.textContent = state.auth.savedPassword
        ? (credsVisible ? state.auth.savedPassword : '••••••••')
        : 'Sign in again to save';
    }
    if (btn) btn.textContent = credsVisible ? '🙈 Hide' : '👁 Show';
  });

  document.getElementById('prof-copy-uid')?.addEventListener('click', () => {
    if (state.auth?.uniqueId) copyText(state.auth.uniqueId, `Unique ID ${state.auth.uniqueId} copied!`);
  });
  document.getElementById('prof-open-auth')?.addEventListener('click', () => {
    close();
    openAuthModal('register');
  });
  document.getElementById('prof-logout')?.addEventListener('click', () => {
    if (!confirm('Sign out? Remember your User ID and password to sign back in.')) return;
    state.auth = null;
    saveAuth(null);
    state.profile = createDefaultProfile();
    saveProfile(state.profile);
    close();
    showToast('Signed out.', 'info');
    render();
  });

  document.getElementById('prof-reset')?.addEventListener('click', () => {
    if (!confirm('Reset all local stats, streaks, and match history?')) return;
    state.profile = createDefaultProfile();
    saveProfile(state.profile);
    close();
    showToast('Profile stats reset.', 'info');
    render();
  });
}

// ---------------- KEYBOARD SHORTCUTS ----------------
document.addEventListener('keydown', (e) => {
  if (state.view !== 'quiz') return;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;

  const key = e.key.toLowerCase();
  const idxMap = { '1': 0, '2': 1, '3': 2, '4': 3, a: 0, b: 1, c: 2, d: 3 };
  if (key in idxMap) {
    const btn = rootEl.querySelector(`[data-opt="${idxMap[key]}"]`);
    if (btn && !btn.disabled) btn.click();
  } else if (key === 'enter') {
    const nextBtn = document.getElementById('bot-next') || document.getElementById('solo-next') || document.getElementById('mp-next') || document.getElementById('solo-finish');
    if (nextBtn) nextBtn.click();
  } else if (key === 'f' && state.game?.mode === 'solo') {
    document.getElementById('solo-flag')?.click();
  }
});

// ---------------- AUTH MODAL (CUSTOM UNIQUE USER ID + PASSWORD) ----------------
function openAuthModal(initialTab = 'register', canDismiss = true) {
  let tab = initialTab; // 'register' | 'login'
  let errorMsg = '';
  let pickedAvatar = state.profile.avatar || '🔥';

  function draw() {
    modalEl.innerHTML = `
      <div class="modal-backdrop" id="auth-backdrop">
        <div class="modal-card" role="dialog" aria-modal="true" aria-label="RankRush Account">
          <div class="section-header" style="margin-bottom:14px">
            <h2 class="section-title">${tab === 'login' ? 'Sign In to RankRush' : 'Create Your Account'}</h2>
            ${canDismiss ? `<button class="icon-btn" id="auth-close">✕</button>` : ''}
          </div>

          <div class="auth-tabs">
            <button class="auth-tab ${tab === 'register' ? 'active' : ''}" id="tab-register">New User (Create)</button>
            <button class="auth-tab ${tab === 'login' ? 'active' : ''}" id="tab-login">Existing User (Sign In)</button>
          </div>

          <div class="warning-box">
            <strong>💡 Pick a User ID you'll remember!</strong> Use letters, numbers, <code>.</code>, <code>_</code>, or <code>-</code> (3–24 chars) plus a password. There is no Forgot Password reset.
          </div>

          ${errorMsg ? `<div class="auth-error">${escapeHtml(errorMsg)}</div>` : ''}

          ${tab === 'register' ? `
            <div class="setting-group">
              <div class="setting-label"><span>Unique User ID</span><span>3–24 chars, must be unique</span></div>
              <input class="input" id="reg-uid" maxlength="24" autocomplete="username" placeholder="e.g. rahul_99, priya.upsc" />
            </div>
            <div class="setting-group">
              <div class="setting-label"><span>Display Nickname (optional)</span><span>Shown on leaderboard</span></div>
              <input class="input" id="reg-nick" maxlength="20" value="${escapeHtml(state.profile.nickname !== 'Player' ? state.profile.nickname : '')}" placeholder="Defaults to your User ID" />
            </div>
            <div class="setting-group">
              <div class="setting-label"><span>Avatar</span></div>
              <div class="avatar-picker">
                ${state.meta.avatars.map(av => `<button class="avatar-opt ${av === pickedAvatar ? 'selected' : ''}" data-reg-av="${av}">${av}</button>`).join('')}
              </div>
            </div>
            <div class="setting-group">
              <div class="setting-label"><span>Password (min 4 chars)</span></div>
              <div class="pass-input-wrap">
                <input class="input" id="reg-pass" type="password" minlength="4" autocomplete="new-password" placeholder="Create a password" />
                <button type="button" class="pass-eye-btn" data-toggle-pass="reg-pass" aria-label="Show password">👁</button>
              </div>
            </div>
            <div class="setting-group">
              <div class="setting-label"><span>Confirm Password</span></div>
              <div class="pass-input-wrap">
                <input class="input" id="reg-pass2" type="password" minlength="4" autocomplete="new-password" placeholder="Re-enter your password" />
                <button type="button" class="pass-eye-btn" data-toggle-pass="reg-pass2" aria-label="Show confirm password">👁</button>
              </div>
            </div>
            <button class="btn btn-primary btn-lg" id="btn-do-register" style="width:100%">Create Account</button>
          ` : `
            <div class="setting-group">
              <div class="setting-label"><span>User ID</span></div>
              <input class="input" id="login-uid" maxlength="24" autocomplete="username" placeholder="Enter your User ID" />
            </div>
            <div class="setting-group">
              <div class="setting-label"><span>Password</span></div>
              <div class="pass-input-wrap">
                <input class="input" id="login-pass" type="password" autocomplete="current-password" placeholder="Enter your password" />
                <button type="button" class="pass-eye-btn" data-toggle-pass="login-pass" aria-label="Show password">👁</button>
              </div>
            </div>
            <button class="btn btn-primary btn-lg" id="btn-do-login" style="width:100%">Sign In</button>
          `}

          ${canDismiss ? `<button class="btn btn-ghost btn-sm" id="auth-guest" style="width:100%;margin-top:10px">Continue as Guest for now</button>` : ''}
        </div>
      </div>
    `;

    const close = () => { modalEl.innerHTML = ''; };
    document.getElementById('auth-close')?.addEventListener('click', close);
    document.getElementById('auth-guest')?.addEventListener('click', () => {
      localStorage.setItem('rankrush_guest_ok', '1');
      close();
    });
    document.getElementById('auth-backdrop')?.addEventListener('click', (e) => {
      if (canDismiss && e.target.id === 'auth-backdrop') close();
    });
    document.getElementById('tab-register')?.addEventListener('click', () => { tab = 'register'; errorMsg = ''; draw(); });
    document.getElementById('tab-login')?.addEventListener('click', () => { tab = 'login'; errorMsg = ''; draw(); });
    modalEl.querySelectorAll('[data-toggle-pass]').forEach(btn => {
      btn.addEventListener('click', () => {
        const inp = document.getElementById(btn.getAttribute('data-toggle-pass'));
        if (!inp) return;
        const show = inp.type === 'password';
        inp.type = show ? 'text' : 'password';
        btn.textContent = show ? '🙈' : '👁';
      });
    });

    modalEl.querySelectorAll('[data-reg-av]').forEach(btn => {
      btn.addEventListener('click', () => {
        pickedAvatar = btn.getAttribute('data-reg-av');
        modalEl.querySelectorAll('[data-reg-av]').forEach(b => b.classList.remove('selected'));
        btn.classList.add('selected');
      });
    });

    document.getElementById('btn-do-register')?.addEventListener('click', async () => {
      const uniqueId = (document.getElementById('reg-uid')?.value || '').trim();
      const nickname = (document.getElementById('reg-nick')?.value || '').trim() || uniqueId;
      const password = document.getElementById('reg-pass')?.value || '';
      const password2 = document.getElementById('reg-pass2')?.value || '';
      errorMsg = '';
      if (!/^[a-zA-Z0-9._-]{3,24}$/.test(uniqueId)) {
        errorMsg = 'User ID must be 3–24 characters using only letters, numbers, dots (.), underscores (_), or hyphens (-).';
        draw();
        return;
      }
      if (password.length < 4) {
        errorMsg = 'Password must be at least 4 characters.';
        draw();
        return;
      }
      if (password !== password2) {
        errorMsg = 'Passwords do not match. Please re-enter carefully.';
        draw();
        return;
      }
      try {
        const res = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            uniqueId,
            nickname,
            avatar: pickedAvatar,
            password,
            profileData: state.profile
          })
        });
        const data = await res.json();
        if (!data.ok) {
          errorMsg = data.error || 'Could not create account.';
          draw();
          return;
        }
        state.auth = { uniqueId: data.user.uniqueId, token: data.token, savedPassword: password };
        saveAuth(state.auth);
        state.profile = { ...createDefaultProfile(), ...data.user.profile };
        const stInfo = markDailyLoginStreak(state.profile);
        syncStatsToServer();
        close();
        sound.correct(2);
        render();
        openStreakPopup(stInfo.streak, stInfo.longest, true);
      } catch {
        errorMsg = 'Server unreachable. Please try again.';
        draw();
      }
    });

    document.getElementById('btn-do-login')?.addEventListener('click', async () => {
      const uniqueId = (document.getElementById('login-uid')?.value || '').trim();
      const password = document.getElementById('login-pass')?.value || '';
      errorMsg = '';
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ uniqueId, password })
        });
        const data = await res.json();
        if (!data.ok) {
          errorMsg = data.error || 'Invalid credentials.';
          draw();
          return;
        }
        state.auth = { uniqueId: data.user.uniqueId, token: data.token, savedPassword: password };
        saveAuth(state.auth);
        state.profile = { ...createDefaultProfile(), ...data.user.profile };
        const stInfo = markDailyLoginStreak(state.profile);
        syncStatsToServer();
        close();
        sound.correct(2);
        render();
        if (stInfo.showPopup) {
          openStreakPopup(stInfo.streak, stInfo.longest, false);
        } else {
          showToast(`Welcome back, ${state.profile.nickname} (@${data.user.uniqueId})!`, 'success');
        }
      } catch {
        errorMsg = 'Server unreachable. Please try again.';
        draw();
      }
    });
  }

  draw();
}

// ---------------- FEEDBACK & ADVERTISE MODAL (NO PUBLIC EMAIL SHOWN) ----------------
function openFeedbackModal(initialMode = 'feedback') {
  const p = state.profile;
  let mode = initialMode === 'advertise' ? 'advertise' : 'feedback';

  function draw() {
    const isAd = mode === 'advertise';
    modalEl.innerHTML = `
      <div class="modal-backdrop" id="fb-backdrop">
        <div class="modal-card" role="dialog" aria-modal="true" aria-label="${isAd ? 'Advertise on RankRush' : 'Send Feedback'}">
          <div class="section-header" style="margin-bottom:14px">
            <h2 class="section-title">${isAd ? '📢 Advertise / Promote on RankRush' : '💡 Feedback &amp; Feature Ideas'}</h2>
            <button class="icon-btn" id="fb-close">✕</button>
          </div>

          <div class="auth-tabs" style="margin-bottom:14px">
            <button class="auth-tab ${!isAd ? 'active' : ''}" id="fb-tab-feedback">💡 Feedback</button>
            <button class="auth-tab ${isAd ? 'active' : ''}" id="fb-tab-advertise">📢 Advertise / Promote</button>
          </div>

          <p class="muted" style="font-size:0.86rem;margin-top:0">
            ${isAd
              ? 'Promote your <strong>coaching institute, books, test series, or study courses</strong> to competitive exam aspirants on RankRush. Leave your contact details and our team will reach out privately.'
              : 'Tell us what new topics, features, or question fixes you want on RankRush. Messages are sent privately to our team.'}
          </p>

          <div id="fb-form-body">
            ${isAd ? `
              <div class="setting-group">
                <div class="setting-label"><span>What do you want to promote?</span></div>
                <select class="input" id="fb-category">
                  <option value="Ad: Coaching Institute">Coaching Institute / Classes</option>
                  <option value="Ad: Books & Study Material">Books / Notes / Study Material</option>
                  <option value="Ad: Test Series / Mock">Sponsored Test Series / Mock Pack</option>
                  <option value="Ad: EdTech / App / Course">EdTech App / Online Course</option>
                  <option value="Ad: Other Promotion">Other Promotion / Partnership</option>
                </select>
              </div>
              <div class="setting-group">
                <div class="setting-label"><span>Institute / Brand / Book Name</span></div>
                <input class="input" id="fb-brand" maxlength="60" placeholder="e.g. Apex IAS Academy or Indian Polity Handbook" />
              </div>
              <div class="setting-group">
                <div class="setting-label"><span>Your Name</span></div>
                <input class="input" id="fb-name" maxlength="40" value="${escapeHtml(p.nickname)}" />
              </div>
              <div class="setting-group">
                <div class="setting-label"><span>Your Email or Phone (required so we can reply)</span></div>
                <input class="input" id="fb-email" maxlength="120" placeholder="name@example.com or +91 XXXXX XXXXX" />
              </div>
              <div class="setting-group">
                <div class="setting-label"><span>Campaign Details / Budget / Target Exam</span></div>
                <textarea class="input" id="fb-message" maxlength="2000" placeholder="Tell us your target exam (UPSC, SSC, KPSC, Banking, GATE, JEE), promotion details, duration, and approximate budget…"></textarea>
              </div>
            ` : `
              <div class="setting-group">
                <div class="setting-label"><span>Category</span></div>
                <select class="input" id="fb-category">
                  <option value="New Feature">New Feature / Mode Idea</option>
                  <option value="New Topic / Questions">Add New Topic or Questions</option>
                  <option value="UI Improvement">UI / Design Improvement</option>
                  <option value="Question Fix">Report Wrong Question/Answer</option>
                  <option value="Bug Report">Bug Report</option>
                  <option value="Advertise / Promote">Advertise / Promote Books or Coaching</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div class="setting-group">
                <div class="setting-label"><span>Your Name</span></div>
                <input class="input" id="fb-name" maxlength="40" value="${escapeHtml(p.nickname)}" />
              </div>
              <div class="setting-group">
                <div class="setting-label"><span>Your Email (optional, for reply)</span></div>
                <input class="input" id="fb-email" type="email" maxlength="120" placeholder="you@example.com" />
              </div>
              <div class="setting-group">
                <div class="setting-label"><span>What can we add or improve?</span></div>
                <textarea class="input" id="fb-message" maxlength="2000" placeholder="Example: Add Current Affairs, tournament bracket, or a specific competitive exam…"></textarea>
              </div>
            `}
            <div id="fb-err"></div>
            <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px">
              <button class="btn btn-secondary" id="fb-cancel">Cancel</button>
              <button class="btn btn-primary" id="fb-submit">${isAd ? 'Submit Promotion Inquiry' : 'Send Feedback'}</button>
            </div>
          </div>
        </div>
      </div>
    `;

    const close = () => { modalEl.innerHTML = ''; };
    document.getElementById('fb-close')?.addEventListener('click', close);
    document.getElementById('fb-cancel')?.addEventListener('click', close);
    document.getElementById('fb-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'fb-backdrop') close();
    });
    document.getElementById('fb-tab-feedback')?.addEventListener('click', () => { mode = 'feedback'; draw(); });
    document.getElementById('fb-tab-advertise')?.addEventListener('click', () => { mode = 'advertise'; draw(); });

    document.getElementById('fb-submit')?.addEventListener('click', async () => {
      const category = document.getElementById('fb-category')?.value || (isAd ? 'Ad: Other Promotion' : 'New Feature');
      const brand = (document.getElementById('fb-brand')?.value || '').trim();
      const senderName = (document.getElementById('fb-name')?.value || p.nickname).trim();
      const senderEmail = (document.getElementById('fb-email')?.value || '').trim();
      const rawMsg = (document.getElementById('fb-message')?.value || '').trim();
      const message = isAd && brand ? `Brand / Book / Institute: ${brand}\n${rawMsg}` : rawMsg;
      const errEl = document.getElementById('fb-err');
      if (isAd && senderEmail.length < 5) {
        if (errEl) errEl.innerHTML = `<div class="auth-error">Please enter your email or phone number so we can reply.</div>`;
        return;
      }
      if (rawMsg.length < 5) {
        if (errEl) errEl.innerHTML = `<div class="auth-error">Please write at least 5 characters.</div>`;
        return;
      }
      try {
        const res = await fetch('/api/feedback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            category,
            senderName,
            senderEmail,
            message,
            playerId: state.auth?.uniqueId || p.playerId
          })
        });
        const data = await res.json();
        if (!data.ok) {
          if (errEl) errEl.innerHTML = `<div class="auth-error">${escapeHtml(data.error || 'Could not submit message.')}</div>`;
          return;
        }
        sound.correct(1);
        const bodyEl = document.getElementById('fb-form-body');
        if (bodyEl) {
          bodyEl.innerHTML = `
            <div class="credential-card" style="border-color:var(--emerald)">
              <div style="font-size:1.8rem">✅</div>
              <strong style="display:block;font-size:1.05rem;margin-top:6px">
                ${isAd ? 'Promotion inquiry received!' : 'Thank you for your feedback!'}
              </strong>
              <p class="muted" style="font-size:0.86rem;margin:6px 0 14px">
                ${data.emailed
                  ? 'Delivered privately to the RankRush team. We’ll get back to you soon if you shared contact details.'
                  : 'Your message has been saved privately on our server. Thank you for reaching out!'}
              </p>
              <button class="btn btn-primary" id="fb-done-close">Done</button>
            </div>
          `;
          document.getElementById('fb-done-close')?.addEventListener('click', close);
        }
      } catch {
        if (errEl) errEl.innerHTML = `<div class="auth-error">Network error. Try again.</div>`;
      }
    });
  }

  draw();
}

function renderFooter() {
  if (!footerEl) return;
  const total = state.meta?.totalQuestions;
  footerEl.innerHTML = `
    <div style="display:flex;flex-direction:column;gap:6px">
      <div><strong>RankRush</strong> • ${total ? `${total.toLocaleString()} verified` : '100,000+ verified'} competitive exam questions across 6 topics</div>
      <div style="display:flex;flex-wrap:wrap;gap:12px;font-size:0.8rem">
        <a href="/guides.html" style="color:var(--text-muted);text-decoration:none">Exam Guides</a>
        <a href="/about.html" style="color:var(--text-muted);text-decoration:none">About</a>
        <a href="/contact.html" style="color:var(--text-muted);text-decoration:none">Contact</a>
        <a href="/privacy.html" style="color:var(--text-muted);text-decoration:none">Privacy Policy</a>
        <a href="/terms.html" style="color:var(--text-muted);text-decoration:none">Terms</a>
      </div>
    </div>
    <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
      ${!isAppInstalled() ? `<button class="btn btn-primary btn-sm" id="footer-install">${icon('download')} Download Android APK</button>` : ''}
      <button class="btn btn-ghost btn-sm" id="footer-feedback">💡 Feedback</button>
      <button class="btn btn-cyan btn-sm" id="footer-advertise">📢 Advertise / Promote</button>
    </div>
  `;
  document.getElementById('footer-install')?.addEventListener('click', triggerInstallApp);
  document.getElementById('footer-feedback')?.addEventListener('click', () => openFeedbackModal('feedback'));
  document.getElementById('footer-advertise')?.addEventListener('click', () => openFeedbackModal('advertise'));
}

function maybeShowCookieNotice() {
  try {
    if (localStorage.getItem('rankrush_cookie_ack') === '1') return;
    if (document.getElementById('rr-cookie-banner')) return;
    const bar = document.createElement('div');
    bar.id = 'rr-cookie-banner';
    bar.className = 'cookie-banner';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'Cookie and advertising notice');
    bar.innerHTML = `
      <span>We use local storage and third-party cookies (including Google AdSense) to save your progress and keep RankRush free. See our <a href="/privacy.html">Privacy Policy</a>.</span>
      <button class="btn btn-primary btn-sm" id="rr-cookie-ok">Got it</button>
    `;
    document.body.appendChild(bar);
    document.getElementById('rr-cookie-ok')?.addEventListener('click', () => {
      localStorage.setItem('rankrush_cookie_ack', '1');
      bar.remove();
    });
  } catch {
    // ignore storage errors
  }
}

let lastRenderedView = null;
// ---------------- MAIN RENDER ----------------
function render() {
  if (!state.meta) return;
  renderTopbar();
  renderFooter();
  if (state.view === 'home') renderHome();
  else if (state.view === 'coach') renderCoach();
  else if (state.view === 'setup') renderSetup();
  else if (state.view === 'lobby') renderLobby();
  else if (state.view === 'quiz') renderQuiz();
  else if (state.view === 'results') renderResults();
  else if (state.view === 'leaderboard') renderLeaderboard();
  else if (state.view === 'stats') renderStats();
  bindConnectionBannerButtons();
  if (state.view !== lastRenderedView) {
    window.scrollTo({ top: 0, behavior: 'auto' });
    lastRenderedView = state.view;
  }
}

function openStreakPopup(streak = 1, longest = 1, isNewAccount = false) {
  const dayLabel = String(streak).padStart(2, '0');
  const filledCount = ((streak - 1) % 7) + 1;
  modalEl.innerHTML = `
    <div class="modal-backdrop" id="streak-backdrop">
      <div class="modal-card streak-modal" role="dialog" aria-modal="true" aria-label="Daily Streak">
        <div class="streak-flame">🔥</div>
        <div class="eyebrow-streak">${isNewAccount ? 'STREAK STARTED' : 'DAILY CHECK-IN'}</div>
        <div class="streak-day-num">DAY ${dayLabel}</div>
        <h2 style="margin:6px 0 8px;font-size:1.3rem">${streak === 1 ? 'Your Streak Begins Today!' : `${streak}-Day Streak Going Strong!`}</h2>
        <p class="muted" style="font-size:0.9rem;margin:0 0 18px">
          Welcome, <strong>${escapeHtml(state.profile.nickname)}</strong>! Log in and practice daily to keep your flame alive. Longest streak: <strong>${longest}d</strong>.
        </p>
        <div class="streak-week-row">
          ${[1, 2, 3, 4, 5, 6, 7].map(d => `
            <div class="streak-dot ${d <= filledCount ? 'lit' : ''}">
              <span>${d <= filledCount ? '🔥' : d}</span>
              <small>D${d}</small>
            </div>
          `).join('')}
        </div>
        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:22px">
          <button class="btn btn-primary btn-lg" id="streak-go-btn">Start Today's Prep →</button>
          <button class="btn btn-secondary" id="streak-close-btn">Close</button>
        </div>
      </div>
    </div>
  `;
  burstConfetti();
  const close = () => { modalEl.innerHTML = ''; };
  document.getElementById('streak-close-btn')?.addEventListener('click', close);
  document.getElementById('streak-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'streak-backdrop') close();
  });
  document.getElementById('streak-go-btn')?.addEventListener('click', () => {
    close();
    sound.click();
    state.view = 'coach';
    render();
  });
}

// ---------------- BOOT ----------------
async function init() {
  try {
    const res = await fetch('/api/meta');
    state.meta = await res.json();
    let bootStreak = null;
    if (state.auth?.uniqueId) {
      bootStreak = markDailyLoginStreak(state.profile);
      syncStatsToServer();
    } else if (state.profile.matchesPlayed > 0) {
      syncStatsToServer();
    }
    render();
    maybeShowCookieNotice();
    if (bootStreak?.showPopup) {
      openStreakPopup(bootStreak.streak, bootStreak.longest, false);
    } else if (!state.auth && !localStorage.getItem('rankrush_guest_ok')) {
      openAuthModal('register', true);
    }
  } catch (err) {
    rootEl.innerHTML = `<div class="card" style="max-width:520px;margin:60px auto;text-align:center">
      <h2>Could not reach RankRush server</h2>
      <p class="muted">Make sure <code>npm start</code> is running on port 3000.</p>
    </div>`;
  }
}

init();
