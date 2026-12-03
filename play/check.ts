import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { headless } from "../scripts/headless.ts";

const close = (actual: number, expected: number, label: string) =>
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) <= 1e-9 * Math.abs(expected), `${label}: ${actual} != ${expected}`);
const SPEEDS = [0, .25, -.25, .5, -.5, .75, -.75];
/** Every observer speed against every wall speed in `walls`: curves that
 * disagree with the GPU, and sealed walls (v ≥ 1) that show a rise. */
const sweep = (walls: string) => `(() => {
  let disagree = 0, sealedRise = 0, n = 0;
  for (let i = 0; i <= 30; i++) for (const v of ${walls}) {
    const c = probeCurve(+(i * .05 - .75).toFixed(2), v);
    n++;
    if (!(c.maxCurveDiff < 1e-3)) disagree++;
    if (v >= 1 && (c.rises || c.largest > 1e-12)) sealedRise++;
  }
  return { n, disagree, sealedRise };
})()`;
const ALL_WALLS = `Array.from({ length: 31 }, (_, j) => +(j * .05).toFixed(2))`;

await headless("play/", async (ev, cdp) => {
  const p = await ev("probe()");
  assert.equal(p.validated, true);
  assert.equal(p.adapter.fallback, false);
  assert.equal(p.nullMaxDeviation, 0); // no preparation: the GPU stays exactly at equilibrium
  assert.equal(p.nan, 0);
  assert.ok(p.maxDiff < 1e-5, `GPU field error ${p.maxDiff}`);
  assert.ok(p.minSigma >= -1e-12);
  assert.equal(p.wallEdge, 0);
  assert.equal(p.supportInside, true);
  close(p.D0, 158.51548539442516, "D0");
  close(p.DT, 11.372956964196078, "D768");
  close(p.sumSigma, 147.14252843022908, "sum sigma");
  close(p.D0 - p.DT, p.sumSigma, "balance");
  assert.deepEqual(p.parameters, { u: .5, v: .5, a: 1 / 64 });
  const curve = (u: number, v: number | null) => ev(`probeCurve(${u}, ${v})`);
  // No wall: the whole gas never rises on any observer's nows.
  for (const [u, expected] of [[0, 39.69702694070011], [.25, 39.276420782158084], [.5, 40.41389053878386],
    [.75, 42.588467699925765], [-.75, 47.47744384102725]]) close((await curve(u, null)).D100, expected, `whole D_${u}(100)`);
  for (const u of SPEEDS) assert.equal((await curve(u, null)).rises, 0, `whole gas, observer ${u}`);
  // Observers at rest: the wall references.
  for (const [v, rises, largest] of [[0, 10, 1.1847602936203998], [.25, 7, 1.4050985298825793], [.5, 88, 1.3823606607867198],
    [.75, 61, .620127609944543], [.9, 28, .061571688173641004], [.95, 10, .002803276096848606], [1, 0, 0], [1.25, 0, 0], [1.5, 0, 0]]) {
    const w = await curve(0, v);
    assert.equal(w.rises, rises, `wall ${v} rises`);
    if (rises) close(w.largest, largest, `wall ${v} largest rise`);
    close(w.first, 79.25774269721258, `wall ${v} first`);
  }
  // Moving observers and a wall, against an independent numpy reference (issue #14).
  for (const [u, v, rises, largest, first] of [[.5, .5, 8, 1.383615184211692, 16.812251264753343],
    [-.5, .5, 17, 1.3938284705898951, 71.5399855981261], [.75, .75, 1, .06327678882996057, 6.351770353359838],
    [.25, .9, 33, .06338298355264271, 51.01006766306368], [-.75, .25, 0, 0, 70.6907596968646],
    [.75, 1, 0, 0, .32689868552302814], [.5, 1.25, 0, 0, 5.168077087548394]]) {
    const c = await curve(u, v);
    assert.equal(c.rises, rises, `observer ${u}, wall ${v} rises`);
    if (rises) close(c.largest, largest, `observer ${u}, wall ${v} largest rise`);
    close(c.first, first, `observer ${u}, wall ${v} first`);
  }
  // Every slider setting: the curves agree with the GPU and no sealed wall rises.
  const all = await ev(sweep(ALL_WALLS));
  assert.deepEqual(all, { n: 961, disagree: 0, sealedRise: 0 });
  for (const [width, height] of [[390, 844], [360, 740]]) {
    await cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: true });
    await ev("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))");
    const q = await ev("probe()");
    assert.equal(q.scrollHeight, height, `${width}×${height} scrollHeight`);
    assert.equal(q.innerHeight, height);
    assert.equal(q.width, width);
    assert.equal(await ev("document.documentElement.scrollWidth"), width);
    const boxes = await ev("[...document.body.children].filter(e=>e.tagName!=='SCRIPT').map(e=>{const r=e.getBoundingClientRect();return [r.top,r.bottom,r.height]})");
    assert.ok(boxes.every(([top, bottom, h]: number[]) => top >= 0 && bottom <= height && h > 0), "visible, unclipped content");
    console.log(`PASS ${width}×${height}: scrollHeight = innerHeight = ${height}`);
  }
  const set = (id: string, value: number) => ev(`document.getElementById('${id}').value='${value}'; document.getElementById('${id}').dispatchEvent(new Event('input'))`);
  for (const [u, v, word] of [[0, 0, "leaks"], [-.75, .25, "no rise"], [.5, 1, "sealed"], [.75, 1.5, "already empty"]] as const) {
    await set("uspeed", u);
    await set("vspeed", v);
    assert.deepEqual((await ev("probe()")).parameters, { u, v, a: 1 / 64 });
    assert.equal(await ev("new URL(location.href).searchParams.get('u') + '|' + new URL(location.href).searchParams.get('v')"), `${u}|${v}`);
    assert.ok((await ev("document.getElementById('status').textContent")).includes(word), `status for ${u}, ${v}`);
    assert.equal((await ev("probe()")).scrollHeight, 740);
  }
  await ev("document.querySelector('summary').click()");
  assert.equal(await ev("document.querySelector('details').open"), true);
  await ev("document.querySelector('summary').click()");
  assert.equal((await ev("probe()")).scrollHeight, 740);
  await ev("document.getElementById('play').click()");
  assert.equal(await ev("document.getElementById('play').ariaLabel"), "Pause");
  await ev("document.getElementById('play').click()");
  assert.equal(await ev("document.getElementById('play').ariaLabel"), "Play");
  assert.equal(await ev("window.probeError"), undefined);
  console.log("PASS f64 references, 961 slider settings, GPU field and curves, dissipation, zero right boundary, controls", JSON.stringify(p));
  // Corrupt only the second (prepared-state) readback, beyond the field
  // tolerance: the page must replace the plot by an error.
  await cdp("Page.enable");
  const { identifier } = await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `
    window.control = true;
    const original = GPUBuffer.prototype.getMappedRange;
    let calls = 0;
    GPUBuffer.prototype.getMappedRange = function(...args) {
      const result = Reflect.apply(original, this, args);
      if (++calls === 2) new Float32Array(result)[${2 * 1004}] += .01;
      return result;
    };
  ` });
  await cdp("Page.reload");
  let failed: any;
  for (let attempt = 0; attempt < 300 && !failed; attempt++) {
    await sleep(100);
    try { failed = await ev("window.control && window.probeError && window.probe && probe()"); } catch {}
  }
  assert.equal(failed?.validated, false, "a corrupted GPU field must fail visibly");
  assert.match(await ev("document.getElementById('caption').textContent"), /Curves hidden/);
  assert.equal(await ev("document.getElementById('status').textContent"), "numerical check failed");
  assert.equal(await ev("[...document.querySelectorAll('button,input')].every(e=>e.disabled)"), true);
  await cdp("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  console.log("PASS field corruption: error replaces plot and status");
});

for (const [query, expected] of [
  ["u=99&v=-3&a=1", { u: .75, v: 0, a: 1 / 64 }],
  ["u=-99&v=99&a=1/8", { u: -.75, v: 1.5, a: 1 / 8 }],
  ["a=1e-8", { u: .5, v: .5, a: 1 / 64 }],
  ["a=1/256", { u: .5, v: .5, a: 1 / 256 }],
  ["a=1/2", { u: .5, v: .5, a: 1 / 2 }],
] as const) await headless(`play/?${query}`, async ev => {
  const p = await ev("probe()");
  assert.equal(p.validated, true);
  assert.deepEqual(p.parameters, expected);
  assert.equal(p.nan, 0);
  assert.ok(p.maxDiff < 1e-5);
  assert.ok(p.minSigma >= -1e-12);
  assert.equal(p.wallEdge, 0);
  // Both ends of the checked range of reversal probabilities, at every slider setting.
  if (expected.a !== 1 / 64) assert.deepEqual(await ev(sweep(ALL_WALLS)), { n: 961, disagree: 0, sealedRise: 0 });
  assert.equal(await ev("window.probeError"), undefined);
  console.log(`PASS URL guards and GPU: ${query}`, JSON.stringify(p));
});
