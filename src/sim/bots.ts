import type { Config } from '../config';
import { STEP, type DogInput, type DogState } from './dog';
import { createRng } from './rng';
import type { Hunt } from './hunt';
import { freeHeading, headingTo, pathBlocked, wrapAngle } from './steer';

export type Style = 'follow' | 'cut';

/**
 * Automatic test dog. It only uses what a dog would see or smell,
 * and with a person's reaction delay.
 */
export function createBot(style: Style | ((h: Hunt) => Style), index = 0, reaction = 0.22, maxPace = 2) {
  const seen: { x: number; z: number; visible: boolean }[] = [];
  const delay = Math.round(reaction / STEP);
  let vx = 0, vz = 0, lastX = 0, lastZ = 0, known = false, sprinting = false;

  return (h: Hunt, cfg: Config): DogInput => {
    const d = h.dogs[index];
    seen.push({ x: h.rabbit.x, z: h.rabbit.z, visible: h.sees[index] });
    const past = seen.length > delay ? seen.shift()! : seen[0];
    let tx = lastX, tz = lastZ;

    if (past.visible) {
      if (known) {
        // Average escape direction: it smooths out the swerves and shows where the rabbit is heading.
        const k = 1 - Math.exp(-STEP / 0.9);
        vx += ((past.x - lastX) / STEP - vx) * k;
        vz += ((past.z - lastZ) / STEP - vz) * k;
      }
      lastX = tx = past.x; lastZ = tz = past.z; known = true;
      if ((typeof style === 'function' ? style(h) : style) === 'cut') {
        const lead = Math.min(1.3, Math.hypot(past.x - d.x, past.z - d.z) / 9);
        tx += vx * lead; tz += vz * lead;
      }
    } else {
      known = false;
      let closest = -1, best = 6;
      h.trail.forEach((p, i) => { const k = Math.hypot(p.x - d.x, p.z - d.z); if (k < best) { best = k; closest = i; } });
      if (closest >= 0) { const p = h.trail[Math.min(h.trail.length - 1, closest + 8)]; tx = p.x; tz = p.z; }
      else {
        // It neither sees nor smells it: it goes to the bark of whoever is seeing it.
        const caller = h.dogs.findIndex((_, i) => i !== index && h.sees[i] && h.barks[i] > 0);
        if (caller >= 0) { tx = h.dogs[caller].x; tz = h.dogs[caller].z; }
      }
    }

    const wanted = headingTo(d.x, d.z, tx, tz);
    const canJump = d.breath > cfg.breath.jumpCost + 0.3;
    const free = freeHeading(h.world, d.x, d.z, wanted, 5, cfg.dog.radius + 0.15, canJump ? 'tall' : 'all');
    const off = wrapAngle(free - d.heading);
    const dist = Math.hypot(h.rabbit.x - d.x, h.rabbit.z - d.z);

    if (d.breath > 2.5) sprinting = true;
    if (d.breath < 1.2 && dist > 5) sprinting = false;
    const pace = Math.abs(off) > 0.9 ? 0.75 : sprinting ? maxPace : 1;

    return { turn: Math.max(-1, Math.min(1, -off / 0.25)), pace, jump: canJump && d.speed > 6 && jumpAhead(h, d, cfg) };
  };
}

/** Is there a log, a low rock or the stream ahead that is worth jumping? */
export function jumpAhead(h: Hunt, d: DogState, cfg: Config) {
  const ax = d.x - Math.sin(d.heading) * 1.3, az = d.z - Math.cos(d.heading) * 1.3;
  const lowAhead = pathBlocked(h.world, d.x, d.z, d.heading, 1.6, cfg.dog.radius, 'all') && !pathBlocked(h.world, d.x, d.z, d.heading, 1.6, cfg.dog.radius, 'tall');
  const streamAhead = !h.world.inStream(d.x, d.z) && h.world.inStream(ax, az);
  return lowAhead || streamAhead;
}

/**
 * The rival dog decides at each swerve. If you are closer, it nearly always cuts the corner, because from behind
 * you it would never make the catch; if it is ahead, it usually follows. It sees the same as a player, no more.
 */
export function createRival(seed: number, cfg: Config, index = 1) {
  const rng = createRng(seed * 31 + 7);
  let dodges = -1, style: Style = 'follow';
  return createBot((h) => {
    if (h.rabbit.dodges !== dodges) { dodges = h.rabbit.dodges; 
      const away = (i: number) => Math.hypot(h.dogs[i].x - h.rabbit.x, h.dogs[i].z - h.rabbit.z), mine = away(index);
      const behind = h.dogs.some((_, i) => i !== index && away(i) < mine);
      style = rng() < (behind ? cfg.rival.cutBehind : cfg.rival.cutChance) ? 'cut' : 'follow';
    }
    return style;
  }, index, cfg.rival.reaction, cfg.rival.maxPace);
}
