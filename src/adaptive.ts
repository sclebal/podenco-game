import { decode, type Mood } from './music';

const files = import.meta.glob<string>('./assets/music/a-*.mp3', { query: '?url', import: 'default', eager: true });

// The piece runs at 116 beats per minute, in four-beat bars.
const BEAT = 60 / 116, HEAD = 0.1; // `HEAD`: the extra lead-in each loop carries
const TRAIL = { names: ['trail-bendir', 'trail-guitar', 'trail-low'], beats: 32 };
const CHASE = { names: ['guitar', 'low', 'cajon', 'claps'], beats: 48 };
const LEVEL = 0.6, TRACK = 2.2, UNDER = 0.6; // `TRACK`: the trail part was composed very quiet and could not be heard in the game; `UNDER`: what remains while the hunter shouts
const HIT = 0.3 * BEAT; // in `a-strum`, how long the hit takes to land
const FULL = 8, EASE = 4, GROW = 8 * BEAT; // s with every layer after the rabbit breaks out; s until closeness takes over; s it takes to build up

const ramp = (v: number, a: number, b: number) => Math.max(0, Math.min(1, (v - a) / (b - a)));

/** A few layers that play at once, looped. */
interface Loop { gains: GainNode[]; sources: AudioBufferSourceNode[]; start: number }

/**
 * On trial (`?music=adaptive`): a single piece that transforms with the game, without changing song. The move to the
 * chase always lands on a bar; until it comes, a strum and a drum roll answer at once.
 */
export class Adaptive {
  private takes = new Map<string, AudioBuffer>();
  private bus: GainNode | null = null;
  private trail: Loop | null = null;
  private chase: Loop | null = null;
  private loose: AudioBufferSourceNode[] = [];
  private quiet = 0;

  async load() {
    await Promise.all(Object.entries(files).map(async ([path, url]) => { this.takes.set(path.match(/a-(.+)\.mp3$/)![1], await decode(url)); }));
  }

  /** Another game: whatever is playing fades out and it starts afresh. */
  reset() {
    const bus = this.bus;
    if (!bus) return;
    const now = bus.context.currentTime;
    bus.gain.cancelScheduledValues(now);
    bus.gain.setTargetAtTime(0, now, 0.08);
    for (const s of [...(this.trail?.sources ?? []), ...(this.chase?.sources ?? []), ...this.loose]) s.stop(now + 0.6);
    setTimeout(() => bus.disconnect(), 1000);
    this.bus = this.trail = this.chase = null; this.loose = []; this.quiet = 0;
  }

  update(ctx: AudioContext, out: AudioNode, mood: Mood, near: number, heat: number, voice: number, volume: number) {
    const now = ctx.currentTime, on = mood === 'trail' || mood === 'chase';
    if (!on) {
      if (!this.bus) return;
      this.bus.gain.setTargetAtTime(0, now, 0.25);
      this.quiet ||= now;
      if (now - this.quiet > 2) this.reset();
      return;
    }
    this.quiet = 0;
    if (!this.takes.has('guitar')) return; // not here yet
    this.bus ??= new GainNode(ctx, { gain: 0 });
    if (!this.trail && !this.chase) this.bus.connect(out);
    this.bus.gain.setTargetAtTime(LEVEL * volume * (now < voice ? UNDER : 1), now, 0.15);

    if (mood === 'trail') {
      this.trail ??= this.loop(ctx, TRAIL, now + 0.05);
      // The guitar is there from the start, very soft: percussion alone is no company.
      [1 - 0.3 * heat, 0.4 + 0.6 * ramp(heat, 0, 0.35), ramp(heat, 0.55, 0.85)].forEach((v, i) => this.trail!.gains[i].gain.setTargetAtTime(v * TRACK, now, this.trail!.start > now ? 0.05 : 1.5));
      return;
    }
    if (!this.chase) this.flush(ctx, now);
    const { gains, start } = this.chase!, age = now - start;
    const by = Math.max(near, 1 - ramp(age, FULL, FULL + EASE)), grow = 0.62 + 0.38 * ramp(age, 0, GROW);
    [1, ramp(by, 0.1, 0.35), ramp(by, 0.3, 0.55), ramp(by, 0.5, 0.75)].forEach((v, i) => gains[i].gain.setTargetAtTime(v * grow, now, age < 0 ? 0.01 : 0.6));
  }

  /** The rabbit breaks out: the chase comes in on the next bar. */
  private flush(ctx: AudioContext, now: number) {
    if (!this.trail) { this.chase = this.loop(ctx, CHASE, now + 0.05); return; }
    const { bar, hit } = nextBar((now - this.trail.start) / BEAT), at = (beat: number) => this.trail!.start + beat * BEAT;
    this.once(ctx, 'strum', at(hit) - HIT);
    this.once(ctx, 'roll', at(bar - 2));
    for (const { gain } of this.trail.gains) { gain.cancelScheduledValues(now); gain.setTargetAtTime(gain.value, now, 0.01); gain.setTargetAtTime(0, at(bar), 0.12); }
    for (const s of this.trail.sources) s.stop(at(bar) + 1);
    this.chase = this.loop(ctx, CHASE, at(bar));
    this.trail = null;
  }

  private loop(ctx: AudioContext, { names, beats }: { names: string[]; beats: number }, start: number): Loop {
    const gains: GainNode[] = [], sources = names.map((name) => {
      const gain = new GainNode(ctx, { gain: 0 }), s = new AudioBufferSourceNode(ctx, { buffer: this.takes.get(name), loop: true, loopStart: HEAD, loopEnd: HEAD + beats * BEAT });
      s.connect(gain).connect(this.bus!);
      s.start(start, HEAD);
      gains.push(gain);
      return s;
    });
    return { gains, sources, start };
  }

  /** A one-off sound. If its start has already gone by, it comes in where it would be by now. */
  private once(ctx: AudioContext, name: string, when: number) {
    const s = new AudioBufferSourceNode(ctx, { buffer: this.takes.get(name) }), late = Math.max(0, ctx.currentTime - when);
    s.connect(this.bus!);
    s.start(Math.max(when, ctx.currentTime), late);
    this.loose.push(s);
  }
}

/** From beat `beat`: the half beat on which the strum answers and the bar on which the chase comes in, with room for the drum roll. */
export function nextBar(beat: number) {
  const hit = Math.ceil((beat + 0.35) * 2) / 2;
  return { hit, bar: Math.ceil((hit + 1.5) / 4) * 4 };
}
