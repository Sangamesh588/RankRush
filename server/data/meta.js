export const TOPICS = [
  {
    id: 'history',
    name: 'History',
    shortName: 'History',
    icon: 'landmark',
    color: '#f59e0b',
    accentBg: 'rgba(245, 158, 11, 0.14)',
    description: 'Ancient, Medieval, Modern World & Indian History'
  },
  {
    id: 'geography',
    name: 'Geography',
    shortName: 'Geo',
    icon: 'globe',
    color: '#14b8a6',
    accentBg: 'rgba(20, 184, 166, 0.14)',
    description: 'Rivers, Mountains, Straits, Climate, Maps & Capitals'
  },
  {
    id: 'mathematics',
    name: 'Mathematics',
    shortName: 'Math',
    icon: 'sigma',
    color: '#8b5cf6',
    accentBg: 'rgba(139, 92, 246, 0.14)',
    description: 'Algebra, Calculus, Geometry, Probability & Number Theory'
  },
  {
    id: 'coding',
    name: 'Coding & CS',
    shortName: 'Coding',
    icon: 'code',
    color: '#06b6d4',
    accentBg: 'rgba(6, 182, 212, 0.14)',
    description: 'DSA, Time Complexity, Output Snippets, SQL & Systems'
  },
  {
    id: 'aptitude',
    name: 'Aptitude & Reasoning',
    shortName: 'Aptitude',
    icon: 'brain',
    color: '#ec4899',
    accentBg: 'rgba(236, 72, 153, 0.14)',
    description: 'Quant, Logic Series, Work/Time, Probability & Puzzles'
  },
  {
    id: 'competitive',
    name: 'Polity, Science & GK',
    shortName: 'Exam GK',
    icon: 'trophy',
    color: '#3b82f6',
    accentBg: 'rgba(59, 130, 246, 0.14)',
    description: 'Constitution, Economy, Physics, Bio, Verbal & Banking'
  }
];

export const EXAM_TAGS = [
  'All',
  'UPSC',
  'SSC',
  'KPSC',
  'GATE',
  'JEE',
  'GRE',
  'Banking',
  'Placement'
];

export const BOTS = [
  {
    id: 'bot-nova',
    name: 'ByteNova',
    nickname: 'Speed Rookie',
    avatar: '🤖',
    color: '#10b981',
    difficulty: 'easy',
    accuracy: 0.56,
    minTimeRatio: 0.35,
    maxTimeRatio: 0.78,
    taunts: {
      correct: ['Easy warm-up!', 'Beep boop, +1!', 'I guess I know stuff.'],
      wrong: ['My circuits glitched!', 'Wait, really?', 'Next one is mine!'],
      win: ['GG! Even rookies get lucky!'],
      lose: ['Good match! Upgrading firmware...']
    }
  },
  {
    id: 'bot-vortex',
    name: 'VortexAI',
    nickname: 'Exam Scholar',
    avatar: '🧠',
    color: '#f59e0b',
    difficulty: 'medium',
    accuracy: 0.74,
    minTimeRatio: 0.25,
    maxTimeRatio: 0.62,
    taunts: {
      correct: ['Locked and loaded.', 'Classic textbook pick.', 'Keep up, human!'],
      wrong: ['Oof, tricky trap.', 'Respect if you got that.', 'Noted for my dataset.'],
      win: ['Calculated victory. Want a rematch?'],
      lose: ['Impressive pace. Respect!']
    }
  },
  {
    id: 'bot-kronos',
    name: 'KronosX',
    nickname: 'Grandmaster Bot',
    avatar: '⚡',
    color: '#ef4444',
    difficulty: 'hard',
    accuracy: 0.88,
    minTimeRatio: 0.15,
    maxTimeRatio: 0.44,
    taunts: {
      correct: ['Too slow.', 'Optimal choice.', 'Zero hesitation.'],
      wrong: ['A rare anomaly!', 'You got lucky on this round.', 'Recalibrating...'],
      win: ['Flawless execution. Train harder!'],
      lose: ['Defeated by a human... astonishing!']
    }
  }
];

export const AVATARS = ['🔥', '⚡', '🦊', '🐯', '🦅', '🐺', '🎯', '🚀', '👑', '💎', '🐉', '🧠'];

export const TAUNT_EMOTES = [
  { id: 'fire', emoji: '🔥', label: 'On Fire' },
  { id: 'zap', emoji: '⚡', label: 'Too Fast' },
  { id: 'target', emoji: '🎯', label: 'Sniper' },
  { id: 'cool', emoji: '😎', label: 'Easy' },
  { id: 'skull', emoji: '💀', label: 'Oof' },
  { id: 'gg', emoji: '🤝', label: 'GG' }
];

export const TITLES = [
  {
    id: 'contender',
    name: 'Arena Rookie',
    badge: '🎯',
    color: '#94a3b8',
    desc: 'Join the RankRush arena',
    check: () => true
  },
  {
    id: 'blitz-sniper',
    name: 'Blitz Sniper',
    badge: '⚡',
    color: '#06b6d4',
    desc: 'Average under 6s per correct answer in a match (5+ Qs)',
    check: (s) => (s.bestFastMatch && s.bestFastMatch <= 6)
  },
  {
    id: 'streak-demon',
    name: 'Streak Demon',
    badge: '🔥',
    color: '#f97316',
    desc: 'Hit a 7+ answer combo streak in a match',
    check: (s) => (s.bestCombo || 0) >= 7
  },
  {
    id: 'daily-grinder',
    name: 'Daily Grinder',
    badge: '📅',
    color: '#f59e0b',
    desc: 'Maintain a 3-day study streak',
    check: (s) => (s.longestDayStreak || 0) >= 3
  },
  {
    id: 'iron-discipline',
    name: 'Ironclad Scholar',
    badge: '🛡️',
    color: '#10b981',
    desc: 'Maintain a 7-day study streak',
    check: (s) => (s.longestDayStreak || 0) >= 7
  },
  {
    id: 'bot-slayer',
    name: 'Bot Slayer',
    badge: '🤖',
    color: '#ef4444',
    desc: 'Beat KronosX (Hard Robot) in a match',
    check: (s) => Boolean(s.beatHardBot)
  },
  {
    id: 'code-ninja',
    name: 'Code Ninja',
    badge: '💻',
    color: '#22d3ee',
    desc: 'Get 10+ Coding & CS questions correct',
    check: (s) => (s.topicStats?.coding?.correct || 0) >= 10
  },
  {
    id: 'history-hawk',
    name: 'History Hawk',
    badge: '🏛️',
    color: '#fbbf24',
    desc: 'Get 10+ History questions correct',
    check: (s) => (s.topicStats?.history?.correct || 0) >= 10
  },
  {
    id: 'map-master',
    name: 'Globe Trotter',
    badge: '🌍',
    color: '#2dd4bf',
    desc: 'Get 10+ Geography questions correct',
    check: (s) => (s.topicStats?.geography?.correct || 0) >= 10
  },
  {
    id: 'math-wizard',
    name: 'Euler Heir',
    badge: '∑',
    color: '#a78bfa',
    desc: 'Get 10+ Mathematics questions correct',
    check: (s) => (s.topicStats?.mathematics?.correct || 0) >= 10
  },
  {
    id: 'logic-ace',
    name: 'Logic Ace',
    badge: '🧠',
    color: '#f472b6',
    desc: 'Get 10+ Aptitude questions correct',
    check: (s) => (s.topicStats?.aptitude?.correct || 0) >= 10
  },
  {
    id: 'champion',
    name: 'Room Champion',
    badge: '👑',
    color: '#facc15',
    desc: 'Win 3 multiplayer or bot matches',
    check: (s) => (s.wins || 0) >= 3
  },
  {
    id: 'sharpshooter',
    name: 'Perfectionist',
    badge: '💎',
    color: '#6366f1',
    desc: 'Score 100% accuracy in a match of 5+ questions',
    check: (s) => Boolean(s.perfectMatch)
  },
  {
    id: 'centurion',
    name: 'Centurion',
    badge: '🏅',
    color: '#38bdf8',
    desc: 'Answer 100 questions correctly overall',
    check: (s) => (s.totalCorrect || 0) >= 100
  }
];
