import { expect, it } from 'vitest';
import { config } from '../src/config';
import { OLD, searching } from '../src/sim/search';
import { Warmth } from '../src/warmth';
import { playSearch } from './searchSim';

it('the music warms up with the ground covered: it rises up to the bramble, cools if you get lost and the old trail does not move it', () => {
  const ends: number[] = []; let cooled = 0, stale = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const w = new Warmth(); let before = 0, top = 0, last = 0, step = '';
    playSearch('fringe', seed, config, 240, (h) => {
      if (!searching(h)) return;
      const heat = w.update(h), s = h.search!, under = s.under[0], now = `${s.at[0].stretch}/${s.at[0].i}`;
      expect(heat).toBeGreaterThanOrEqual(0); expect(heat).toBeLessThanOrEqual(1);
      if (heat < before - 0.1) cooled++;
      if (under >= 0 && s.stretches[under].trail === OLD) { stale++; if (now === step) expect(heat).toBeLessThanOrEqual(top); } // otherwise, it crosses the good one
      before = last = heat; step = now; top = Math.max(top, heat);
    });
    ends.push(last);
  }
  ends.sort((a, b) => a - b);
  expect(ends[10]).toBeGreaterThan(0.6);
  expect(cooled).toBeGreaterThan(0); expect(stale).toBeGreaterThan(0);
});
