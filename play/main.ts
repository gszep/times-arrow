import { gpu } from "../src/gpu.ts";
import { C, LINKS, N, R, T, XR, Gas, phi, cpuField, sliceCurve, type Curve } from "./model.ts";

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const image = el<HTMLCanvasElement>("diagram"), plot = el<HTMLCanvasElement>("curve"), caption = el("caption");
const uSlider = el<HTMLInputElement>("uspeed"), vSlider = el<HTMLInputElement>("vspeed"), play = el<HTMLButtonElement>("play");
const uValue = el("uvalue"), vValue = el("vvalue"), status = el("status");
const url = new URL(location.href);
const param = (key: string) => url.searchParams.get(key);
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

// Guards: the field's support |x − c| ≤ R + t stays inside the ring
// (R + T < N/2), nows are only evaluated at valid levels, and the reversal
// probability uses the numerically checked range [1/256, 1/2].
const num = (key: string, dflt: number) => {
  const x = param(key) === null ? dflt : Number(param(key));
  return Number.isFinite(x) ? x : dflt;
};
let a = 1 / 64;
{
  const [p, q = "1"] = (param("a") ?? "").split("/");
  const value = Number(p) / Number(q);
  if (value >= 1 / 256 && value <= 1 / 2) a = value;
}
let u = clamp(num("u", 0.5), -0.75, 0.75);
let v = clamp(num("v", 0.5), 0, 1.5);
if (R + T >= N / 2) throw new Error("field support leaves the ring");

const CAPTION = "The dimmed side of the wall is the environment: nobody measures it. The curve adds up the system along the observer's now (gold). Behind a wall slower than light it can rise; at light speed it never does, whoever watches.";
const RED = "#ff6b66", GOLD = "#f4cf72", SEALED = "#7fd4a8", INK = "rgba(228,237,244,";
let invalid = false;

function fail(error: unknown) {
  (window as any).probeError ??= String(error);
  caption.textContent = String(error);
  caption.style.color = RED;
  stop();
  for (const control of [uSlider, vSlider, play]) control.disabled = true;
}

function canvas(element: HTMLCanvasElement) {
  const { width: w, height: h } = element.getBoundingClientRect(), dpr = devicePixelRatio;
  element.width = Math.round(w * dpr);
  element.height = Math.round(h * dpr);
  const ctx = element.getContext("2d")!;
  ctx.scale(dpr, dpr);
  ctx.font = "10px system-ui";
  return { ctx, w, h };
}

/** φ(r) + φ(l) as a 401×401 log-scale heat map, row 0 at the top (t = 400). */
function heatMap(phiF: Float64Array) {
  const heat = document.createElement("canvas");
  heat.width = 401;
  heat.height = 401;
  const ctx = heat.getContext("2d")!;
  const img = ctx.createImageData(401, 401);
  const ramp = (q: number) => {
    const a0 = [16, 40, 66], a1 = [36, 145, 128], a2 = [244, 207, 114];
    const [p, s, e] = q < 0.5 ? [a0, a1, q * 2] : [a1, a2, q * 2 - 1];
    return [0, 1, 2].map(k => Math.round(p[k] + (s[k] - p[k]) * e)) as [number, number, number];
  };
  for (let t = 0; t <= 400; t++) {
    const base = t * N * 2;
    for (let x = 0; x <= 400; x++) {
      const s = phiF[base + (C - 200 + x) * 2] + phiF[base + (C - 200 + x) * 2 + 1];
      const i = ((400 - t) * 401 + x) * 4;
      const rgb = s > 0 ? ramp(clamp((Math.log10(s) + 7) / 7.9, 0, 1)) : [11, 20, 32];
      img.data.set(rgb, i);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return heat;
}

async function compute() {
  caption.textContent = "Computing the gas…";
  const { device, adapter } = await gpu();
  device.addEventListener("uncapturederror", (event) => fail((event as GPUUncapturedErrorEvent).error.message));
  device.lost.then((info) => fail(`GPU lost: ${info.message}`));
  const gas = new Gas(device, a);
  // Null first: remove only the preparation, using the same GPU recursion.
  device.queue.writeBuffer(gas.hist, 0, new Float32Array(N * 2));
  const nullField = await gas.run();
  gas.dispatch("init");
  const gpuField = await gas.run();
  gas.destroy();
  const cpu = cpuField(a);
  let maxDiff = 0, nan = 0;
  for (let i = 0; i < LINKS; i++) {
    const g = gpuField[i];
    if (!Number.isFinite(g)) nan++;
    const d = Math.abs(g - cpu.field[i]);
    if (d > maxDiff) maxDiff = d;
  }
  let wallEdge = 0; // the field is exactly zero at the retreating right end
  for (let t = 0; t <= 399; t++) for (let x = C + XR - t - 2; x <= C + XR - t + 2; x++) {
    const i = t * N * 2 + x * 2;
    wallEdge = Math.max(wallEdge, Math.abs(cpu.field[i]), Math.abs(cpu.field[i + 1]), Math.abs(gpuField[i]), Math.abs(gpuField[i + 1]));
  }
  const gpuPhi = Float64Array.from(gpuField, phi);
  invalid = nan !== 0 || !(maxDiff < 1e-5);
  return {
    phiF: cpu.phiF,
    gpuPhi,
    heat: heatMap(gpuPhi),
    probe: {
      adapter,
      nullMaxDeviation: nullField.reduce((m, d) => Math.max(m, Math.abs(d)), 0),
      maxDiff,
      nan,
      wallEdge,
      supportInside: R + T < N / 2,
      minSigma: cpu.minSigma,
      sumSigma: cpu.sumSigma,
      D0: cpu.D0,
      DT: cpu.DT,
    },
  };
}

let data: Awaited<ReturnType<typeof compute>> | null = null;
type Checked = Curve & { maxCurveDiff: number };
const cache = new Map<string, Checked>();
/** The f64 curve for observer speed `speed` and wall speed `wall` (null: no
 * wall), with its largest difference from the same sum over the GPU field. */
function curveOf(speed: number, wall: number | null): Checked {
  const key = `${speed}|${wall}`;
  let c = cache.get(key);
  if (!c) {
    const f = sliceCurve(data!.phiF, speed, wall), g = sliceCurve(data!.gpuPhi, speed, wall);
    c = { ...f, maxCurveDiff: f.D.reduce((m, d, i) => Math.max(m, Math.abs(d - g.D[i])), 0) };
    cache.set(key, c);
  }
  return c;
}

let playing = false, fraction = 0.5, lastFrame = 0, animation = 0;
const level = (c: Curve) => Math.round(c.s0 + fraction * (c.s1 - c.s0));

function draw() {
  if (!data) return;
  const c = curveOf(u, v);
  if (invalid || !(c.maxCurveDiff < 1e-3)) {
    invalid = true;
    fail("Numerical validation failed. Curves hidden; GPU and f64 disagree.");
    status.textContent = "numerical check failed";
    status.style.color = RED;
    const { ctx, w, h } = canvas(plot);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = RED;
    ctx.font = "14px system-ui";
    ctx.fillText("Curves hidden: numerical check failed.", 8, h / 2);
    return;
  }
  const empty = c.D.every(d => d === 0);
  status.textContent = v < 1 ? (c.rises ? "slower than light: leaks" : "slower than light: no rise on these nows")
    : (v === 1 ? "light speed: a horizon, sealed" : "faster than light: sealed") + (empty ? ", already empty" : "");
  status.style.color = v < 1 ? (c.rises ? RED : "") : SEALED;
  drawDiagram(c);
  drawCurve(c);
}

function drawDiagram(c: Curve) {
  const { ctx, w, h } = canvas(image);
  ctx.fillStyle = "#0b1420";
  ctx.fillRect(0, 0, w, h);
  const side = Math.min(w, h) - 4; // equal space/time scales: light rays are 45°
  const rect = { x: (w - side) / 2, y: (h - side) / 2, width: side, height: side };
  const X = (x: number) => rect.x + (x - (C - 200)) / 400 * rect.width;
  const Y = (t: number) => rect.y + (1 - t / 400) * rect.height;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(data!.heat, 0, 0, 401, 401, rect.x, rect.y, rect.width, rect.height);
  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.x, rect.y, rect.width, rect.height);
  ctx.clip();
  const line = (x0: number, t0: number, x1: number, t1: number) => {
    ctx.beginPath(); ctx.moveTo(X(x0), Y(t0)); ctx.lineTo(X(x1), Y(t1)); ctx.stroke();
  };
  // The observers' nows: t = s + u(x − c). Drawn first, so the environment dims them too.
  const now = (s: number) => line(C - 200, s - u * 200, C + 200, s + u * 200);
  ctx.strokeStyle = INK + "0.35)";
  ctx.lineWidth = 1;
  for (let k = 0; k <= 4; k++) now(c.s0 + (c.s1 - c.s0) * k / 4);
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 2;
  now(level(c));
  // The environment, left of the wall x = c + v·t: dimmed, hatched along the boundary.
  ctx.fillStyle = "rgba(11,20,32,0.84)";
  ctx.beginPath();
  ctx.moveTo(X(C - 200), Y(0));
  ctx.lineTo(X(C), Y(0));
  ctx.lineTo(X(C + v * 400), Y(400));
  ctx.lineTo(X(C - 200), Y(400));
  ctx.closePath();
  ctx.fill();
  const length = Math.hypot(X(C + v * 400) - X(C), Y(400) - Y(0));
  const tx = (X(C + v * 400) - X(C)) / length, ty = (Y(400) - Y(0)) / length;
  ctx.strokeStyle = INK + "0.5)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let d = 4; d < length; d += 8) {
    const px = X(C) + tx * d, py = Y(0) + ty * d;
    ctx.moveTo(px, py);
    ctx.lineTo(px + 5 * (ty - tx), py - 5 * (tx + ty)); // into the environment, slanted back
  }
  ctx.stroke();
  ctx.fillStyle = INK + "0.6)";
  ctx.fillText("environment", rect.x + 5, rect.y + 26);
  ctx.textAlign = "right";
  ctx.fillText("system", rect.x + rect.width - 5, rect.y + rect.height - 6);
  // Light from the wall's starting point, and the path of the observer who starts there.
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = INK + "0.4)";
  line(C, 0, C + 400, 400);
  ctx.fillText("light", X(C + 200) - 3, Y(200) + 14);
  ctx.setLineDash([1, 4]);
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 1.5;
  line(C, 0, C + u * 400, 400);
  ctx.setLineDash([]);
  ctx.fillStyle = GOLD;
  const at = Math.abs(u) > 0.5 ? 220 : 330;
  ctx.textAlign = u > 0.3 ? "right" : "left";
  ctx.fillText("observer", X(C + u * at) + (u > 0.3 ? -6 : 6), Y(at));
  ctx.textAlign = "left";
  ctx.restore();
  ctx.fillStyle = INK + "0.55)";
  ctx.fillText("time ↑", 5, 12);
  ctx.fillText("space →", 5, h - 5);
}

function drawCurve(c: Curve) {
  const { ctx: g, w, h } = canvas(plot);
  g.fillStyle = "#0b1420";
  g.fillRect(0, 0, w, h);
  const left = 8, right = w - 10, top = 16, bottom = h - 12;
  const D = c.D, hi = Math.max(...D, 1e-9), pad = hi * .05;
  const X = (i: number) => left + i / (D.length - 1) * (right - left);
  const Y = (d: number) => bottom - (d + pad) / (hi + 2 * pad) * (bottom - top);
  g.lineWidth = 2;
  g.lineCap = "round";
  for (let i = 1; i < D.length; i++) {
    g.strokeStyle = D[i] - D[i - 1] > 1e-12 ? RED : GOLD;
    g.beginPath(); g.moveTo(X(i - 1), Y(D[i - 1])); g.lineTo(X(i), Y(D[i])); g.stroke();
  }
  g.strokeStyle = "#273443";
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(left, bottom);
  g.lineTo(right, bottom);
  g.stroke();
  g.fillStyle = "#95a6b7";
  g.fillText("information left in the system", 3, 12);
  g.textAlign = "right";
  g.fillText("observer's time", right, h - 3);
  g.textAlign = "left";
  const marker = level(c) - c.s0;
  g.fillStyle = GOLD;
  g.beginPath(); g.arc(X(marker), Y(D[marker]), 3.5, 0, 2 * Math.PI); g.fill();
  g.strokeStyle = "#0b1420"; g.stroke();
}

function sync() {
  url.searchParams.set("u", String(u));
  url.searchParams.set("v", String(v));
  url.searchParams.set("a", Number.isInteger(1 / a) ? `1/${Math.round(1 / a)}` : String(a));
  history.replaceState(null, "", url);
  caption.style.color = "";
  caption.textContent = CAPTION;
  uSlider.value = String(u);
  vSlider.value = String(v);
  uValue.textContent = `${u.toFixed(2)} c`;
  vValue.textContent = `${v.toFixed(2)} c`;
  draw();
}

function loop(now: number) {
  if (!playing || !data) return;
  fraction += (lastFrame ? now - lastFrame : 16) / 10000;
  lastFrame = now;
  if (fraction >= 1) {
    fraction = 1;
    stop();
  }
  draw();
  if (playing) animation = requestAnimationFrame(loop);
}

function stop() {
  cancelAnimationFrame(animation);
  playing = false;
  lastFrame = 0;
  play.textContent = "▶";
  play.ariaLabel = "Play";
}
uSlider.oninput = () => { u = clamp(Number(uSlider.value), -0.75, 0.75); sync(); };
vSlider.oninput = () => { v = clamp(Number(vSlider.value), 0, 1.5); sync(); };
play.onclick = () => {
  if (!data) return;
  if (playing) return stop();
  if (fraction >= 1) fraction = 0;
  playing = true;
  play.textContent = "Ⅱ";
  play.ariaLabel = "Pause";
  animation = requestAnimationFrame(loop);
};

new ResizeObserver(() => draw()).observe(document.body);

const summary = (c: Checked) => ({
  s0: c.s0, s1: c.s1, first: c.D[0], D100: c.D[100 - c.s0], rises: c.rises, largest: c.largest, maxCurveDiff: c.maxCurveDiff,
});

async function main() {
  data = await compute();
  (window as any).probe = async () => ({
    ...data!.probe,
    scrollHeight: document.documentElement.scrollHeight,
    innerHeight,
    width: innerWidth,
    parameters: { u, v, a },
    validated: !invalid,
    curve: invalid ? null : summary(curveOf(u, v)),
  });
  (window as any).probe.adapter = data.probe.adapter; // read by scripts/headless.ts
  (window as any).probeCurve = (speed: number, wall: number | null) => summary(curveOf(speed, wall));
  sync();
}

void main().catch(fail);
