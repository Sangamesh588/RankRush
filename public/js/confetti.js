export function burstConfetti(durationMs = 2600) {
  const canvas = document.getElementById('confetti-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  ctx.scale(dpr, dpr);

  const colors = ['#6366f1', '#06b6d4', '#f59e0b', '#10b981', '#ec4899', '#facc15', '#f1f5f9'];
  const pieces = Array.from({ length: 130 }, () => ({
    x: w * (0.2 + Math.random() * 0.6),
    y: -20 - Math.random() * 140,
    vx: (Math.random() - 0.5) * 9,
    vy: 3 + Math.random() * 6,
    size: 6 + Math.random() * 7,
    rot: Math.random() * Math.PI * 2,
    vrot: (Math.random() - 0.5) * 0.22,
    color: colors[Math.floor(Math.random() * colors.length)]
  }));

  const start = performance.now();
  let rafId = null;

  function frame(now) {
    const elapsed = now - start;
    ctx.clearRect(0, 0, w, h);
    for (const p of pieces) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.11;
      p.rot += p.vrot;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.globalAlpha = Math.max(0, 1 - elapsed / durationMs);
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      ctx.restore();
    }
    if (elapsed < durationMs) {
      rafId = requestAnimationFrame(frame);
    } else {
      ctx.clearRect(0, 0, w, h);
      cancelAnimationFrame(rafId);
    }
  }
  rafId = requestAnimationFrame(frame);
}
