import { expect, test } from 'vitest';
import { shuffled } from '../src/music';
import { createRng } from '../src/sim/rng';

const songs = ['Era', 'Oak', 'Oak II', 'Oak III', 'Guitar', 'Laid Back', 'Sardana', 'Harmonics'].map((title) => ({ title }));
const isOak = (s: { title: string }) => s.title.startsWith('Oak');

test('versions of the same song never play one after another, and every song plays', () => {
  const rng = createRng(4), openings = new Set<string>(), orders = new Set<string>();
  for (let n = 0; n < 2000; n++) {
    const order = shuffled(songs, 6, rng);
    expect(new Set(order).size).toBe(songs.length);
    order.forEach((s, i) => expect(isOak(s) && isOak(order[(i + 1) % order.length])).toBe(false));
    openings.add(order[0].title);
    orders.add(order.map((s) => s.title).join());
  }
  expect([...openings].sort()).toEqual(songs.slice(0, 6).map((s) => s.title).sort());
  expect(orders.size).toBeGreaterThan(1000);
});
