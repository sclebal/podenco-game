import type { Config } from '../src/config';
import { createBot, createRival, type Style } from '../src/sim/bots';
import { createHunt, stepHunt, type Hunt } from '../src/sim/hunt';
import { World } from '../src/sim/world';

const worlds = new Map<number, World>();
const worldOf = (seed: number) => { let w = worlds.get(seed); if (!w) worlds.set(seed, (w = new World(seed))); return w; };

export function play(style: Style, seed: number, cfg: Config, limit = 180): Hunt {
  const h = createHunt(worldOf((seed % 20) + 1), seed, cfg), bot = createBot(style);
  while (!h.outcome && h.time < limit) stepHunt(h, [bot(h, cfg)], cfg);
  return h;
}

export function measureWithRival(style: Style, games: number, cfg: Config) {
  const n = { me: 0, rival: 0, escapes: 0 };
  let score = 0, time = 0, bothLost = 0;
  for (let i = 1; i <= games; i++) {
    const h = createHunt(worldOf((i % 20) + 1), i, cfg, 1), bot = createBot(style), rival = createRival(i, cfg);
    while (!h.outcome && h.time < 180) { stepHunt(h, [bot(h, cfg), rival(h, cfg)], cfg); }
    if (h.outcome?.kind === 'catch') n[h.outcome.dog === 0 ? 'me' : 'rival']++; else n.escapes++;
    score += h.score.capture + h.score.dodges + h.score.approaches; time += h.time;
    if (!h.outcome) bothLost++;
  }
  const pct = (v: number, of: number) => +(v / of).toFixed(2);
  return { style, me: pct(n.me, games), rival: pct(n.rival, games), escapes: pct(n.escapes, games), endless: bothLost, time: +(time / games).toFixed(1), points: Math.round(score / games) };
}

export function measure(style: Style, games: number, cfg: Config) {
  const count = { catch: 0, burrow: 0, trail: 0, endless: 0 };
  const times: number[] = [], caught: number[] = [];
  let dodges = 0;
  for (let i = 1; i <= games; i++) {
    const h = play(style, i, cfg);
    count[h.outcome?.kind ?? 'endless']++;
    times.push(h.time);
    if (h.outcome?.kind === 'catch') caught.push(h.time);
    dodges += h.rabbit.dodges;
  }
  const at = (a: number[], q: number) => +([...a].sort((x, y) => x - y)[Math.floor(a.length * q)] ?? 0).toFixed(1);
  return { style, rate: count.catch / games, ...count, p10: at(times, 0.1), median: at(times, 0.5), p90: at(times, 0.9), medianCatch: at(caught, 0.5), dodges: +(dodges / games).toFixed(1) };
}
