import type { DogInput, DogState } from './sim/dog';
import { freeHeading, wrapAngle } from './sim/steer';
import type { World } from './sim/world';

const REACH_X = 55; // px to the maximum turn
const REACH = 75; // px of the outer circle: there the sprint is at its maximum
const INNER = 0.6; // the inner circle, where you run without using stamina
const DEAD_X = 0.08;
const COAST = 14; // steps it keeps running while you change key or reposition your thumb

const curve = (v: number, dead: number, power: number) =>
  Math.abs(v) < dead ? 0 : Math.sign(v) * ((Math.abs(v) - dead) / (1 - dead)) ** power;

/** From centre to edge: still, gradual start and run; outside the inner circle, an ever harder sprint. */
export function stickToPace(size: number) {
  if (size < 0.12) return 0;
  if (size < 0.5) return 0.25 + (0.75 * (size - 0.12)) / 0.38;
  if (size < INNER) return 1;
  return 1 + Math.min(1, (size - INNER) / (1 - INNER));
}

/** The thumb steers the dog: up runs and sideways turns. No sprinting in a tight turn, or she would swing too wide. */
export function stickToDog(x: number, y: number) {
  const size = Math.min(1, Math.hypot(x, y)), ahead = size ? y / Math.hypot(x, y) : 0;
  const pace = stickToPace(size), part = (from: number, to: number) => Math.max(0, Math.min(1, (ahead - from) / (to - from)));
  return {
    turn: curve(Math.max(-1, Math.min(1, (x * REACH) / REACH_X)), DEAD_X, 1.3),
    pace: pace > 1 ? part(0, 0.5) + (pace - 1) * part(0.5, 0.8) : pace * part(0, 0.5),
  };
}

/** On-screen direction (x right, y up) and pace: what the thumb asks for with the fixed camera. */
export interface Aim { x: number; y: number; pace: number; jump: boolean }

/** Translates where you point on screen into the dog's turning command. */
export function steerTowards(aim: Aim, d: DogState, world: World, yaw: number, radius: number): DogInput {
  if (aim.pace === 0 || (aim.x === 0 && aim.y === 0)) return { turn: 0, pace: 0, jump: aim.jump };
  const wanted = yaw + Math.atan2(-aim.x, aim.y);
  const heading = d.speed > 1 ? freeHeading(world, d.x, d.z, wanted, 1 + d.speed * 0.35, radius + 0.1, 'tall') : wanted;
  const off = wrapAngle(heading - d.heading);
  // No sprinting in a tight turn: it would swing too wide and waste stamina.
  return { turn: Math.max(-1, Math.min(1, -off / 0.25)), pace: Math.abs(off) > 0.6 ? Math.min(1, aim.pace) : aim.pace, jump: aim.jump };
}

/** Keyboard and touch screen end up as the same command for the dog. */
export class Input {
  private keys = new Set<string>();
  private stickId: number | null = null;
  private stickX = 0;
  private stickY = 0;
  private stickTurn = 0;
  private stickPace = 0;
  private jumpQueued = 0;
  private aimX = 0;
  private aimY = 0;
  private last: Aim = { x: 0, y: 0, pace: 0, jump: false };
  private idle = COAST;
  /** true: the thumb points in a direction on screen. */
  directional = false;

  /** On-screen diameters of the two circles, to draw them where things really change. */
  static readonly rings = { outer: REACH * 2, inner: REACH * 2 * INNER };

  constructor(private pad: HTMLElement, private knob: HTMLElement, jump: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      if (['Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
      if (e.code === 'Space' && !e.repeat) this.queueJump();
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.clear());

    knob.style.setProperty('--outer', `${Input.rings.outer}px`);
    knob.style.setProperty('--inner', `${Input.rings.inner}px`);
    pad.addEventListener('pointerdown', (e) => {
      if (this.stickId !== null) return;
      this.stickId = e.pointerId;
      this.stickX = e.clientX;
      this.stickY = e.clientY;
      pad.setPointerCapture(e.pointerId);
      knob.style.left = `${e.clientX}px`;
      knob.style.top = `${e.clientY}px`;
      knob.classList.add('active');
    });
    pad.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.stickId) return;
      // The centre stays where the thumb landed until it is lifted. The drawing uses the same scale as the thumb.
      const dx = (e.clientX - this.stickX) / REACH, dy = (this.stickY - e.clientY) / REACH, size = Math.hypot(dx, dy), keep = size > 1 ? 1 / size : 1;
      const x = dx * keep, y = dy * keep;
      if (this.directional) {
        this.aimX = x; this.aimY = y;
        this.stickPace = stickToPace(Math.min(1, size));
      } else {
        const order = stickToDog(x, y);
        this.stickTurn = order.turn; this.stickPace = order.pace;
      }
      knob.style.setProperty('--x', `${x * REACH}px`);
      knob.style.setProperty('--y', `${-y * REACH}px`);
      knob.style.setProperty('--effort', String(Math.max(0, this.stickPace - 1)));
    });
    const endStick = (e: PointerEvent) => { if (e.pointerId === this.stickId) this.releaseStick(); };
    pad.addEventListener('pointerup', endStick);
    pad.addEventListener('pointercancel', endStick);

    jump.addEventListener('pointerdown', () => { this.queueJump(); jump.classList.add('active'); });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) jump.addEventListener(type, () => jump.classList.remove('active'));
    addEventListener('contextmenu', (e) => { if (e.target instanceof HTMLElement && e.target.closest('.touch')) e.preventDefault(); });
  }

  /** A jump pressed just before landing is kept for a moment. */
  private queueJump() { this.jumpQueued = 7; }

  read(airborne: boolean): DogInput {
    const has = (...codes: string[]) => codes.some((c) => this.keys.has(c));
    const keyTurn = (has('ArrowRight', 'KeyD') ? 1 : 0) - (has('ArrowLeft', 'KeyA') ? 1 : 0);
    const keyPace = has('ArrowUp', 'KeyW') ? (has('ShiftLeft', 'ShiftRight') ? 2 : 1) : has('ArrowDown', 'KeyS') ? 0.4 : 0;
    return { turn: keyTurn || this.stickTurn, pace: keyPace || this.stickPace, jump: this.takeJump(airborne) };
  }

  private takeJump(airborne: boolean) {
    const jump = this.jumpQueued > 0 && !airborne;
    this.jumpQueued = jump ? 0 : Math.max(0, this.jumpQueued - 1);
    return jump;
  }

  aim(airborne: boolean): Aim {
    // With two opposite keys the last one wins: when switching sides they overlap for a moment.
    let x = 0, y = 0;
    for (const c of this.keys) {
      if (c === 'ArrowRight' || c === 'KeyD') x = 1; else if (c === 'ArrowLeft' || c === 'KeyA') x = -1;
      if (c === 'ArrowUp' || c === 'KeyW') y = 1; else if (c === 'ArrowDown' || c === 'KeyS') y = -1;
    }
    const jump = this.takeJump(airborne);
    const now = x || y ? { x, y, pace: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 2 : 1, jump }
      : { x: this.aimX, y: this.aimY, pace: this.stickPace, jump };
    if (now.pace > 0) { this.last = now; this.idle = 0; return now; }
    return this.idle++ < COAST ? { ...this.last, pace: Math.min(1, this.last.pace), jump } : now;
  }

  clear() {
    this.keys.clear();
    this.jumpQueued = 0;
    this.idle = COAST;
    document.querySelectorAll('.touch .active').forEach((el) => el.classList.remove('active'));
    this.releaseStick();
  }

  private releaseStick() {
    if (this.stickId !== null && this.pad.hasPointerCapture(this.stickId)) this.pad.releasePointerCapture(this.stickId);
    this.stickId = null;
    this.stickTurn = 0;
    this.stickPace = 0;
    this.aimX = this.aimY = 0;
    this.knob.classList.remove('active');
    this.knob.style.setProperty('--effort', '0');
    this.knob.style.setProperty('--x', '0px');
    this.knob.style.setProperty('--y', '0px');
  }
}
