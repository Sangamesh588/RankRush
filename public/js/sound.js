let ctx = null;
let muted = localStorage.getItem('rankrush_muted') === '1';

function getCtx() {
  if (!ctx && (window.AudioContext || window.webkitAudioContext)) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    ctx = new AudioCtx();
  }
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  return ctx;
}

function tone(freq, duration = 0.12, type = 'sine', gain = 0.08, delay = 0) {
  if (muted) return;
  const ac = getCtx();
  if (!ac) return;
  const now = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(gain, now + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(g);
  g.connect(ac.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export const sound = {
  isMuted: () => muted,
  toggleMute() {
    muted = !muted;
    localStorage.setItem('rankrush_muted', muted ? '1' : '0');
    return muted;
  },
  click() {
    tone(520, 0.05, 'triangle', 0.045);
  },
  correct(streak = 1) {
    const base = 523.25 + Math.min(streak - 1, 5) * 40;
    tone(base, 0.12, 'triangle', 0.09, 0);
    tone(base * 1.25, 0.18, 'triangle', 0.09, 0.08);
    if (streak >= 3) tone(base * 1.5, 0.22, 'sine', 0.08, 0.16);
  },
  wrong() {
    tone(220, 0.16, 'sawtooth', 0.06, 0);
    tone(165, 0.22, 'sawtooth', 0.055, 0.1);
  },
  tick() {
    tone(880, 0.04, 'sine', 0.035);
  },
  victory() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      tone(f, 0.24, 'triangle', 0.09, i * 0.1);
    });
  },
  emote() {
    tone(660, 0.08, 'sine', 0.045, 0);
    tone(880, 0.1, 'sine', 0.04, 0.06);
  }
};
