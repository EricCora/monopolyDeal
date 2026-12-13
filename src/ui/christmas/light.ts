import engine from '../../../apps/ios/App/Assets.xcassets/ChristmasEngine.imageset/ChristmasEngine.png';

export type Surface = 'room' | 'table' | 'deal' | 'preview' | 'results';

// Measured window and lamp centers in the 1536 × 1024 source photographs.
const village = [[154, 138], [343, 215], [501, 204], [697, 178], [846, 144], [1032, 89], [1114, 173], [1305, 159], [1512, 251]];
const shop = [[88, 219], [324, 116], [516, 180], [721, 139], [816, 56], [984, 125], [1115, 47], [1278, 197], [1374, 234]];

function snowField(count: number) {
  let seed = 1225;
  const next = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  return Array.from({ length: count }, () => {
    const depth = next() ** 2;
    return {
      depth, phase: next() * 2 * Math.PI, speed: 16 + depth * 52 + 15 * next(),
      y: next(), x: next(), radius: 1.5 + depth * 1.8 + depth ** 6 * 4,
    };
  });
}

/** Offscreen radial stamps avoid allocating a gradient per particle per frame. */
function stamp(color: string) {
  const dot = document.createElement('canvas');
  dot.width = dot.height = 96;
  const c = dot.getContext('2d')!;
  const gradient = c.createRadialGradient(48, 48, 0, 48, 48, 48);
  gradient.addColorStop(0, color);
  gradient.addColorStop(0.5, color + '6b');
  gradient.addColorStop(1, color + '00');
  c.fillStyle = gradient;
  c.fillRect(0, 0, 96, 96);
  return dot;
}

export function winterLight(canvas: HTMLCanvasElement, surface: Surface, pink: boolean, still: boolean) {
  if (typeof IntersectionObserver === 'undefined') return;
  const context = canvas.getContext('2d');
  if (!context) return;
  const c = context;
  const cool = stamp('#e5f2ff');
  const warm = stamp('#ffe1ab');
  const glow = stamp(pink ? '#ffae93' : '#ffb350');
  const flakes = snowField(180);
  const lamps = surface === 'room' ? [] : pink ? shop : village;
  const display = surface === 'preview' || surface === 'deal' || surface === 'results';
  const train = display && !pink ? new Image() : null;
  let frame = 0;
  let visible = true;
  let last = 0;
  let elapsed = 6;
  let width = 0;
  let height = 0;
  let inset = 0;

  function spot(ctx: CanvasRenderingContext2D, color: HTMLCanvasElement, x: number, y: number, r: number, opacity: number) {
    ctx.globalAlpha = Math.max(0, Math.min(1, opacity));
    ctx.drawImage(color, x - r, y - r, r * 2, r * 2);
  }

  function express(ctx: CanvasRenderingContext2D, t: number) {
    if (!train?.naturalWidth) return null;
    const w = Math.min(width * 0.41, (height - inset) * 0.75, 185);
    const x = (width + w + 100) * (t % 15) / 15 - w - 70;
    const rail = height - inset - 4;
    const lamp = { x: x + w * 0.956, y: rail - w * 0.16 };
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#ffc26ca6';
    ctx.fillRect(0, rail, width, 0.8);
    ctx.fillRect(0, rail + 2.5, width, 0.8);
    ctx.drawImage(train, x, rail - w * 0.296, w, w / 3);
    ctx.globalCompositeOperation = 'screen';
    spot(ctx, glow, lamp.x, lamp.y, w * 0.15, 0.8);
    spot(ctx, glow, lamp.x + w * 0.22, rail, w * 0.23, 0.28);
    for (let i = 0; i < 9; i++) {
      const age = (t * 0.75 + i / 9) % 1;
      const trail = x + w * (0.884 - 0.39 * age + 0.035 * Math.sin(age * 8 + t * 3));
      spot(ctx, cool, trail, rail - w * (0.25 + 0.26 * age), w * (0.025 + 0.09 * age), 0.46 * (1 - age));
    }
    return lamp;
  }

  function paint(ctx: CanvasRenderingContext2D, t: number) {
    ctx.clearRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'screen';
    const sceneHeight = Math.min(height, width * 2 / 3);
    const r = Math.min(100, width * 0.12);
    lamps.forEach(([px, py], i) => {
      const x = width * px / 1536;
      const y = sceneHeight * py / 1024;
      const pulse = 0.23 + 0.13 * Math.sin(t * 1.7 + i * 4.2) + 0.04 * Math.cos(t * 3.2 + i);
      spot(ctx, glow, x, y, r, pulse);
      spot(ctx, warm, x, y, r * 0.24, pulse);
    });
    const lamp = express(ctx, t);
    if (surface !== 'room' && pink) {
      for (let i = 0; i < 16; i++) {
        const u = (t * 0.47 + i / 16) % 1;
        const x = width * (0.895 + Math.sin(i * 7.1 + u) * u * 0.12);
        const y = sceneHeight * (0.23 - u * (2 - u) * 0.22);
        const power = Math.sin(u * Math.PI);
        spot(ctx, glow, x, y, 2 + 3 * power, power);
        spot(ctx, warm, x, y, 1.5, power);
      }
    }
    const count = Math.min(flakes.length, 32 + width * height / (surface === 'room' ? 4400 : 1450));
    for (let i = 0; i < count; i++) {
      const q = flakes[i];
      const y = (q.y * (height + 20) + q.speed * t) % (height + 20) - 10;
      const x = q.x * width + 8 * Math.sin(t * 0.76 + q.phase) + q.depth * 14 * Math.sin(t + y * 0.005);
      const edge = Math.abs(x / width - 0.5) * 2;
      const air = surface === 'room' ? 0.72 : Math.min(1, 1.32 - y / (sceneHeight * 0.77));
      const exposure = Math.max(air, Math.min(1, (edge - 0.72) * 4));
      if (exposure <= 0) continue;
      let light = 0;
      for (const [px, py] of lamps) {
        const dx = x - width * px / 1536;
        const dy = y - sceneHeight * py / 1024;
        light = Math.max(light, 1 - (dx * dx + dy * dy) / (r * r));
      }
      if (lamp && x > lamp.x && x < lamp.x + 60 && Math.abs(y - lamp.y) < 12) light = 1;
      spot(ctx, light > 0.26 ? warm : cool, x, y, q.radius, exposure * (0.92 - q.depth * 0.42 + light * 0.45));
    }
  }

  function tick(now: number) {
    if (now - last >= 1000 / 24) {
      elapsed += Math.min(0.1, (now - last) / 1000);
      paint(c, elapsed);
      last = now;
    }
    frame = requestAnimationFrame(tick);
  }
  function refresh() {
    cancelAnimationFrame(frame);
    if (document.hidden || !visible || !width || !height) return;
    paint(c, elapsed);
    last = performance.now();
    if (!still) frame = requestAnimationFrame(tick);
  }
  function resize() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    inset = parseFloat(getComputedStyle(canvas).getPropertyValue('--tracks')) || 0;
    const scale = Math.min(window.devicePixelRatio || 1, 2, 1800 / Math.max(width, height, 1));
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    c.setTransform(scale, 0, 0, scale, 0, 0);
    refresh();
  }
  if (train) {
    train.onload = refresh;
    train.src = engine;
  }
  const size = new ResizeObserver(resize);
  const view = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    refresh();
  });
  size.observe(canvas);
  view.observe(canvas);
  document.addEventListener('visibilitychange', refresh);
  resize();
  return () => {
    if (train) train.onload = null;
    cancelAnimationFrame(frame);
    size.disconnect();
    view.disconnect();
    document.removeEventListener('visibilitychange', refresh);
  };
}
