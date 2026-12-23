import type { Config } from '../src/config';
import { createHunt, stepHunt, type Hunt } from '../src/sim/hunt';
import { OLD, searching } from '../src/sim/search';
import { createFullBot, createFullRival, type Policy } from '../src/sim/searchBots';
import { World } from '../src/sim/world';

const worlds = new Map<number, World>();
const worldOf = (seed: number) => { let w = worlds.get(seed); if (!w) worlds.set(seed, (w = new World(seed))); return w; };

export function playSearch(policy: Policy, seed: number, cfg: Config, limit = 240, each?: (h: Hunt) => void): Hunt {
  const h = createHunt(worldOf((seed % 20) + 1), seed, cfg, 1, true);
  const me = createFullBot(policy, seed), rival = createFullRival(seed, cfg);
  while (!h.outcome && h.time < limit) { stepHunt(h, [me(h, cfg), rival(h, cfg)], cfg); each?.(h); }
  return h;
}

export function measureSearch(policy: Policy, games: number, cfg: Config, from = 1) {
  let first = 0, unfound = 0, endless = 0, captures = 0, mine = 0, marked = 0, together = 0, cuts = 0, on = 0, off = 0, old = 0;
  const times: number[] = [], waits: number[] = [];
  for (let i = from; i < from + games; i++) {
    let since = 0, before = 0;
    const h = playSearch(policy, i, cfg, 240, (g) => {
      const s = g.search!;
      if (!searching(g)) return;
      if (s.under[0] >= 0) { on++; if (s.stretches[s.under[0]].trail === OLD) old++; since = g.time; } else off++;
      // How long it takes to find the trail again, from the last track stepped on.
      if (s.recovered[0] > before) { before = s.recovered[0]; cuts++; waits.push(g.time - since); }
    }), s = h.search!;
    if (!h.outcome) endless++;
    if (searching(h)) unfound++; else times.push(s.duration);
    if (s.found === 0) first++;
    if (s.mark) { marked++; if (Math.hypot(h.dogs[0].x - h.dogs[1].x, h.dogs[0].z - h.dogs[1].z) < 60) together++; }
    if (h.outcome?.kind === 'catch') { captures++; if (h.outcome.dog === 0) mine++; }
  }
  const sorted = (a: number[]) => a.sort((x, y) => x - y);
  const at = (a: number[], q: number) => +(sorted(a)[Math.floor(a.length * q)] ?? 0).toFixed(1);
  const pct = (v: number, of = games) => +((100 * v) / of).toFixed(1);
  return {
    policy, beforePackmate: pct(first), endless: endless, unflushed: unfound, p10: at(times, 0.1), median: at(times, 0.5), p90: at(times, 0.9),
    breaks: +(cuts / games).toFixed(1), medianBreak: at(waits, 0.5), breakP90: at(waits, 0.9), onTrail: pct(on, on + off), onOldTrail: pct(old, on + off),
    packmateCalls: pct(marked), catch: pct(captures), myCatches: pct(mine),
  };
}
