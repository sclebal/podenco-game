import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { Hints, hintsFor, type Hint } from '../src/hints';
import { STEP } from '../src/sim/dog';
import { createHunt, stepHunt } from '../src/sim/hunt';
import { createFullBot, createFullRival } from '../src/sim/searchBots';
import { World } from '../src/sim/world';

const hint = (id: string, more: Partial<Hint> = {}): Hint => ({ id, text: id, after: 1, times: 2, ...more });
const feed = (h: Hints, active: Hint[], s: number) => { let last = null; for (let i = 0; i < Math.round(s / STEP); i++) last = h.update(active, STEP); return last; };

describe('hints', () => {
  it('does not appear for something fleeting', () => {
    const h = new Hints();
    expect(feed(h, [hint('a')], 0.8)).toBeNull();
    expect(feed(h, [], 0.1)).toBeNull();
    expect(feed(h, [hint('a')], 0.8)).toBeNull();
    expect(feed(h, [hint('a')], 0.4)?.id).toBe('a');
  });
  it('goes away, does not repeat in the same situation and stops appearing once it has been explained', () => {
    const h = new Hints();
    let shows = 0, before = false;
    for (let round = 0; round < 5; round++) for (let i = 0; i < 20 / STEP; i++) {
      const on = !!h.update(i < 12 / STEP ? [hint('a')] : [], STEP);
      if (on && !before) shows++;
      before = on;
    }
    expect(shows).toBe(2);
  });
  it('urgent ones always appear, and at once', () => {
    const h = new Hints(), alert = hint('x', { alert: true, after: 0 });
    feed(h, [hint('a')], 1.2);
    expect(h.update([hint('a'), alert], STEP)).toBe(alert);
  });
  it('the packmate is only pointed out if it is far away and you neither see nor smell the rabbit', () => {
    const w = new World(1), h = createHunt(w, 1, config, 1), [me, mate] = h.dogs;
    h.rabbit.running = true; h.sees = [false, true]; h.smells = [false, false];
    const says = () => hintsFor(h, config).some((x) => x.id === 'packmate');
    mate.x = me.x + 6; mate.z = me.z;
    expect(says()).toBe(false);
    mate.x = me.x + 30;
    expect(says()).toBe(true);
    h.sees[0] = true;
    expect(says()).toBe(false);
  });
  it('does not mention leaps until the trail really ends', () => {
    const h = createHunt(new World(1), 3, config, 0, true), cut = () => hintsFor(h, config).some((x) => x.id === 'break');
    expect(cut()).toBe(false);
    const s = h.search!, here = s.stretches[s.at[0].stretch];
    s.under[0] = -1;
    s.at[0].i = here.prints.length - 1;
    expect(cut()).toBe(true);
  });
  it('says little over a whole game', () => {
    let shows = 0, games = 0;
    const said: Record<string, number> = {};
    for (let seed = 1; seed <= 12; seed++) {
      const h = createHunt(new World(seed), seed, config, 1, true), hints = new Hints();
      const bot = createFullBot('fringe', seed), rival = createFullRival(seed, config);
      let before = '';
      while (!h.outcome && h.time < 90) {
        stepHunt(h, [bot(h, config), rival(h, config)], config);
        const now = hints.update(hintsFor(h, config), STEP), id = now && !now.alert ? now.id : '';
        if (id && id !== before) { shows++; said[id] = (said[id] ?? 0) + 1; }
        before = id;
      }
      games++;
    }
    console.log('hints per game', (shows / games).toFixed(1), JSON.stringify(said));
    expect(shows / games).toBeLessThan(4);
  });
});
