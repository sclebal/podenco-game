import { expect, it } from 'vitest';
import { config } from '../src/config';
import { measure, measureWithRival } from './balance';

it('neither following nor cutting the corner catches always or never (300 games each)', () => {
  const results = [measure('follow', 300, config), measure('cut', 300, config)];
  console.table(results);
  for (const r of results) {
    expect(r.endless).toBe(0);
    expect(r.rate).toBeGreaterThanOrEqual(0.2);
    expect(r.rate).toBeLessThanOrEqual(0.8);
  }
}, 120_000);

it('with a rival, neither the player nor the rival always wins (300 games per style)', () => {
  const results = [measureWithRival('follow', 300, config), measureWithRival('cut', 300, config)];
  console.table(results);
  for (const r of results) {
    expect(r.endless).toBe(0);
    expect(r.me).toBeGreaterThanOrEqual(0.2);
    expect(r.me).toBeLessThanOrEqual(0.8);
    expect(r.rival).toBeGreaterThanOrEqual(0.1);
  }
}, 120_000);
