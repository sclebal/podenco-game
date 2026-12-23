import { expect, it } from 'vitest';
import { nextBar } from '../src/adaptive';

it('whenever the rabbit breaks out, the response is immediate and the chase comes in on a bar without taking much more than three seconds', () => {
  for (let beat = 0; beat < 40; beat += 0.07) {
    const { hit, bar } = nextBar(beat);
    expect(hit - beat).toBeGreaterThan(0.3); expect(hit - beat).toBeLessThan(0.9);
    expect(bar % 4).toBe(0);
    expect(bar - hit).toBeGreaterThanOrEqual(1.5);
    expect((bar - beat) * 60 / 116).toBeLessThan(3.3);
  }
});
