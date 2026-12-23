import { describe, expect, it } from 'vitest';
import { Calls, LINES, type Call, type Moment } from '../src/calls';
import { config } from '../src/config';
import { STEP } from '../src/sim/dog';
import { createHunt, type Hunt } from '../src/sim/hunt';
import { OLD } from '../src/sim/search';
import { World } from '../src/sim/world';

const world = new World(1);
const fresh = (search: boolean) => createHunt(world, 1, config, 1, search);
// Advances the clock leaving the situation as it is (or as `each` sets it) and notes down what is shouted.
function run(c: Calls, h: Hunt, s: number, each?: () => void) {
  const out: (Call & { t: number })[] = [];
  for (let i = 0; i < Math.round(s / STEP); i++) {
    h.time += STEP;
    each?.();
    const call = c.update(h, config);
    if (call) out.push({ ...call, t: h.time });
  }
  return out;
}
const moments = (calls: Call[]) => calls.map((c) => c.moment);
// The dog follows her trail and makes progress.
const tracking = (h: Hunt) => () => { h.search!.under[0] = 0; h.search!.at[0].t = h.time; };
const off = (h: Hunt) => () => { h.search!.under[0] = -1; };
function chase() {
  const h = fresh(false);
  h.rabbit.running = true;
  return h;
}
const dodge = (h: Hunt, degrees = 100, distance = 3) => {
  h.distance = distance;
  h.rabbit.dodgeHeading = h.rabbit.heading + (degrees * Math.PI) / 180;
  h.rabbit.dodges++;
};

describe('what the hunter shouts', () => {
  it('there are three variants of each moment, each with its recording in both languages', () => {
    const files = Object.keys(import.meta.glob('../src/assets/voice/*.mp3')).map((p) => p.split('/').pop());
    for (const [moment, lines] of Object.entries(LINES)) {
      expect(lines).toHaveLength(3);
      for (const lang of ['es', 'en']) for (let n = 1; n <= 3; n++) expect(files).toContain(`${lang}-${moment}-${n}.mp3`);
    }
  });

  it('encourages rarely, and only if the dog has been tracking well for a while', () => {
    const c = new Calls(() => 0.5), h = fresh(true);
    expect(run(c, h, 120, off(h))).toEqual([]); // without having stepped on the trail there is nothing to lose or to cheer
    const said = run(c, h, 300, tracking(h));
    expect(new Set(moments(said))).toEqual(new Set(['encourage']));
    said.slice(1).forEach((s, i) => expect(s.t - said[i].t).toBeGreaterThanOrEqual(35));
    said.slice(1).forEach((s, i) => expect(s.variant).not.toBe(said[i].variant));
  });
  it('does not encourage on the old trail', () => {
    const c = new Calls(() => 0), h = fresh(true), k = h.search!.stretches.findIndex((s) => s.trail === OLD);
    expect(moments(run(c, h, 4, () => { h.search!.under[0] = k; h.search!.at[0].t = h.time; }))).toEqual([]);
  });

  it('while searching, warns of the lost trail after a good while off it, and celebrates finding it again', () => {
    const c = new Calls(() => 0.9), h = fresh(true);
    run(c, h, 2, tracking(h));
    expect(run(c, h, 6, off(h))).toEqual([]); // a break that gets resolved is not getting lost
    run(c, h, 1, tracking(h));
    const lost = run(c, h, 20, off(h));
    expect(moments(lost)).toEqual(['lost']);
    expect(lost[0].variant).not.toBe(0); // she is on her own: no "you've both lost it"
    expect(moments(run(c, h, 1, tracking(h)))).toEqual(['recovered']);
  });
  it('does not celebrate finding what was not lost', () => {
    const c = new Calls(() => 0.9), h = chase();
    run(c, h, 1, () => { h.lostFor = 3; });
    expect(run(c, h, 1, () => { h.lostFor = 0; })).toEqual([]);
  });
  it('if you find it again quickly, celebrates once the pause is over; if you lose it once more, does not', () => {
    const c = new Calls(() => 0.9), h = chase();
    const [lost] = run(c, h, STEP, () => { h.lostFor = config.hunt.warnAfter; }); // and finds it again at once
    const [found] = run(c, h, 30, () => { h.lostFor = 0; });
    expect(found.moment).toBe('recovered');
    expect(found.t - lost.t).toBeGreaterThanOrEqual(8.9);
    const d = new Calls(() => 0.9), g = chase();
    run(d, g, 1, () => { g.lostFor = 5; });
    run(d, g, 2, () => { g.lostFor = 0; });
    expect(run(d, g, 10, () => { g.lostFor = 2; })).toEqual([]);
  });
  it('the same goes for the chase', () => {
    const c = new Calls(() => 0.9), h = chase();
    expect(moments(run(c, h, 1, () => { h.lostFor = config.hunt.warnAfter; }))).toEqual(['lost']);
    run(c, h, 10, () => { h.lostFor = 6; });
    expect(moments(run(c, h, 1, () => { h.lostFor = 0; }))).toEqual(['recovered']);
  });

  it('comments only now and then, and only on good swerves', () => {
    const told = (rng: number, degrees: number, distance: number) => {
      const c = new Calls(() => rng), h = chase();
      run(c, h, 1);
      dodge(h, degrees, distance);
      return moments(run(c, h, 2));
    };
    expect(told(0.1, 100, 3)).toEqual(['dodge']);
    expect(told(0.9, 100, 3)).toEqual([]);
    expect(told(0.1, 65, 3)).toEqual([]);
    expect(told(0.1, 100, 20)).toEqual([]);
    const c = new Calls(() => 0), h = chase();
    const said = Array.from({ length: 30 }, () => { dodge(h); return run(c, h, 2); }).flat();
    expect(said.length).toBeLessThanOrEqual(3);
    said.slice(1).forEach((s, i) => expect(s.t - said[i].t).toBeGreaterThanOrEqual(20));
  });

  it('goes quiet for a while when the rabbit comes out: they have just shouted', () => {
    const c = new Calls(() => 0), h = fresh(true);
    run(c, h, 1, tracking(h));
    h.search!.found = 0;
    expect(run(c, h, 8, () => { h.lostFor = 6; })).toEqual([]);
  });

  it('says a single ending, matching how it ends, even right after speaking', () => {
    const ends: [Hunt['outcome'], Moment][] = [[{ kind: 'catch', dog: 0 }, 'caught'], [{ kind: 'catch', dog: 1 }, 'packmate'], [{ kind: 'burrow' }, 'burrow'], [{ kind: 'trail' }, 'burrow']];
    for (const [outcome, moment] of ends) {
      const c = new Calls(() => 0), h = chase();
      expect(run(c, h, 1, () => { h.lostFor = 5; })).toHaveLength(1);
      h.outcome = outcome;
      expect(run(c, h, 5)).toMatchObject([{ moment, final: true }]);
    }
  });
  it('does not repeat the same variant in the next game', () => {
    const c = new Calls(() => 0), h = chase();
    h.outcome = { kind: 'burrow' };
    const first = c.update(h, config)!;
    c.reset();
    expect(c.update(h, config)!.variant).not.toBe(first.variant);
  });
});
