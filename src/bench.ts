import type { WebGLRenderer } from 'three';
import { createFullBot } from './sim/searchBots';
import type { Config } from './config';
import type { DogInput } from './sim/dog';
import type { Hunt } from './sim/hunt';

/**
 * Performance test (?bench): the same map, the same hunt and the same moves every time, so two versions can be compared.
 * First it plays for real, to see the frames per second of this device; then it draws the same frames one by one,
 * always at the same size, and measures what each one costs.
 */
export interface Bench {
  renderer: WebGLRenderer;
  /** Loads the scrubland and leaves the title screen, the search or the chase ready. */
  stage(scene: Scene, map: number, hunt: number): void;
  autopilot(bot: ((h: Hunt, cfg: Config) => DogInput) | null): void;
  draw(dt: number): void;
  loop(on: boolean): void;
  size(width: number, height: number, ratio: number): void;
  ended(): boolean;
}
type Scene = 'title' | 'search' | 'chase';

const MAP = 7, HUNT = 3, FRAMES: Record<Scene, number> = { title: 200, search: 700, chase: 700 }, ROUNDS = 3, SETTLE = 30;
const SCENES: Scene[] = ['title', 'search', 'chase'];
const at = (list: number[], p: number) => { const s = [...list].sort((a, b) => a - b); return +(s[Math.min(s.length - 1, Math.floor(s.length * p))] ?? 0).toFixed(2); };
const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
/** The average without the slowest 5 %: finer than the median, as the browser's clock only has tenths. */
const usual = (list: number[]) => +mean([...list].sort((a, b) => a - b).slice(0, Math.ceil(list.length * 0.95))).toFixed(3);
const breathe = () => new Promise<void>((done) => { const c = new MessageChannel(); c.port1.onmessage = () => done(); c.port2.postMessage(0); });

/** For real, at the pace of the screen. */
async function played(b: Bench, scene: Scene, seconds: number) {
  b.stage(scene, MAP, HUNT);
  b.loop(true);
  const gaps: number[] = [], start = performance.now();
  let last = 0, again = HUNT;
  await new Promise<void>((done) => {
    const tick = (now: number) => {
      if (last && now - start > 1000) gaps.push(now - last); // the first second is loading
      last = now;
      if (b.ended()) { b.stage(scene, MAP, ++again); last = 0; }
      if (now - start < seconds * 1000) requestAnimationFrame(tick); else done();
    };
    requestAnimationFrame(tick);
  });
  b.loop(false);
  return { fps: +(1000 / mean(gaps)).toFixed(1), p50: at(gaps, 0.5), p95: at(gaps, 0.95), p99: at(gaps, 0.99), over20: +((100 * gaps.filter((g) => g > 20).length) / gaps.length).toFixed(1), over34: +((100 * gaps.filter((g) => g > 34).length) / gaps.length).toFixed(1) };
}

/** One frame after another: what the processor takes to prepare it and what it takes until the graphics card has finished it. */
async function cost(b: Bench, scene: Scene) {
  const gl = b.renderer.getContext(), pixel = new Uint8Array(4), cpu: number[] = [], whole: number[] = [], calls: number[] = [], triangles: number[] = [];
  let seed = HUNT;
  const began = performance.now();
  b.stage(scene, MAP, seed);
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  const load = performance.now() - began;
  for (let i = -SETTLE; i < FRAMES[scene]; i++) {
    if (b.ended()) b.stage(scene, MAP, ++seed);
    const t = performance.now();
    b.draw(1 / 60);
    const prepared = performance.now();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); // waits for the graphics card
    const done = performance.now();
    if (i >= 0) { cpu.push(prepared - t); whole.push(done - t); calls.push(b.renderer.info.render.calls); triangles.push(b.renderer.info.render.triangles); }
    if (i % 20 === 0) await breathe();
  }
  return { load: +load.toFixed(0), cpu: usual(cpu), cpu95: at(cpu, 0.95), cpuMax: at(cpu, 1), frame: usual(whole), frame95: at(whole, 0.95), frame99: at(whole, 0.99), calls: Math.round(mean(calls)), ktris: Math.round(mean(triangles) / 1000) };
}

export async function run(b: Bench, { real = true, rounds = ROUNDS, ratio = 1.5 } = {}) {
  const say = (text: string) => { page.querySelector('pre')!.textContent = text; };
  const page = document.createElement('div');
  page.id = 'bench';
  page.innerHTML = '<pre></pre><button>Start the test</button>';
  document.body.append(page);
  const button = page.querySelector('button')!;
  say('Performance test: about two minutes.\nLeave the phone still, in landscape and with the screen on.');
  if (real) await new Promise((done) => button.addEventListener('click', done, { once: true }));
  button.hidden = true;
  page.classList.add('running');
  b.autopilot(createFullBot('fringe', HUNT));

  const gl = b.renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info');
  const files = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
  const result: Record<string, unknown> = {
    device: { gpu: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '?', screen: `${innerWidth}x${innerHeight}@${devicePixelRatio}`, canvas: `${gl.drawingBufferWidth}x${gl.drawingBufferHeight}` },
    start: { ready: Math.round(performance.getEntriesByName('ready')[0]?.startTime ?? 0), kb: Math.round(files.reduce((sum, f) => sum + f.encodedBodySize, 0) / 1024), requests: files.length },
  };
  if (real) for (const scene of SCENES) { say(`Playing: ${scene}`); result[`real ${scene}`] = await played(b, scene, scene === 'title' ? 6 : 20); }
  b.loop(false);
  b.size(740, 330, ratio); // the same for everyone
  for (const scene of SCENES) {
    const all: Awaited<ReturnType<typeof cost>>[] = [];
    for (let i = 0; i < rounds; i++) { say(`Measuring: ${scene} ${i + 1}/${rounds}`); b.autopilot(createFullBot('fringe', HUNT)); all.push(await cost(b, scene)); }
    const keys = Object.keys(all[0]) as (keyof (typeof all)[0])[];
    result[`cost ${scene}`] = Object.fromEntries(keys.map((k) => [k, at(all.map((r) => r[k]), 0.5)]));
  }
  const memory = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  result.memory = { ...b.renderer.info.memory, programs: b.renderer.info.programs?.length, heapMB: memory ? Math.round(memory.usedJSHeapSize / 1048576) : '?' };
  page.classList.remove('running');
  say(Object.entries(result).map(([k, v]) => `${k}\n  ${Object.entries(v as object).map(([n, x]) => `${n} ${x}`).join('  ')}`).join('\n'));
  return result;
}
