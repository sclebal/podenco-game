import { describe, expect, it } from 'vitest';
import { LEVELS, Quality } from '../src/render/quality';

describe('detail according to the phone', () => {
  it('steps down after three slow seconds in a row and stays on the last step', () => {
    const q = new Quality();
    expect([30, 30, 55, 30, 30].some((f) => q.second(f))).toBe(false); // one good second restarts the count
    expect(q.second(30)).toBe(true);
    expect(q.level).toBe(1);
    for (let i = 0; i < 20; i++) q.second(20);
    expect(q.level).toBe(LEVELS.length - 1);
  });
  it('does not step down if it runs smoothly or if the level is fixed', () => {
    const smooth = new Quality(), fixed = new Quality(0);
    for (let i = 0; i < 20; i++) { smooth.second(58); fixed.second(15); }
    expect([smooth.level, fixed.level]).toEqual([0, 0]);
  });
});
