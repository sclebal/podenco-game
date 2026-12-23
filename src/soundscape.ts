import { sideways, surroundings, type Ear, type Falloff, type Place, type Surroundings } from './acoustics';
import bootsUrl from './assets/boots.flac?url';
import grassUrl from './assets/grass.flac?url';
import sniffsUrl from './assets/sniffing.flac?url';
import { hillside, Spot } from './spatial';
import type { DogState } from './sim/dog';
import type { RabbitState } from './sim/rabbit';
import type { World } from './sim/world';

export interface Mix { ambience: number; animals: number; rabbit: number }
export interface Scene {
  moving: boolean; // false: paused or finished; only the ambience remains
  dogs: readonly DogState[];
  inside: readonly boolean[]; // which dogs are rummaging inside a bramble
  rabbit: RabbitState;
  world: World;
  sniffing?: readonly boolean[]; // which dogs have their nose to the ground
  hunter?: Place & { walked: number }; // only in the introduction
  ear: Ear; // on your dog's head: its own sounds have no direction
}
interface Loop { gain: GainNode; filter: BiquadFilterNode }
/** Background noise that comes from one side; on top of it, it wraps round instead of jumping from ear to ear. */
interface Bed extends Loop { panner: StereoPannerNode }

/** The rabbit falls off more slowly than the rest: you must be able to follow it by ear. */
const HARE: Falloff = { near: 3.5, rolloff: 0.9, air: 0.8 };
const MATE: Falloff = { near: 2.5, rolloff: 0.9 };
const BOOTS: Falloff = { near: 4, rolloff: 1 };
const BIRD: Falloff = { near: 10, rolloff: 1 };
/** Your own sounds do not go through a panner; this level is what they had in the centre. */
const CENTRE = 0.71;

/** Each pass in `grass.flac` starts at a multiple of this many seconds. */
const SLOT = 1.1;
/** The same in `sniffing.flac` and `boots.flac`. */
const SNIFF = 0.2, BOOT = 0.4;
/** Metres per step of the hunter, the same as their figure takes. */
const PACE = 0.72;

const rand = (a: number, b: number) => a + Math.random() * (b - a);

/**
 * Everything that sounds except the barks: scrubland, footsteps, bushes, panting and rabbit. It is synthesised, except for the rabbit, the sniffing and the boots.
 * It only listens to the game: it never changes the rules.
 */
export class Soundscape {
  private noise: AudioBuffer;
  private grass: AudioBuffer | null = null;
  private sniffs: AudioBuffer | null = null;
  private boots: AudioBuffer | null = null;
  private wind: Loop;
  private leaves: Bed;
  private brush: Loop;
  private rush: Loop;
  private stream: Bed;
  private hareSpot: Spot;
  private mateSpot: Spot;
  private bootSpot: Spot;
  private own: GainNode;
  private ambience: GainNode;
  private animals: GainNode;
  private around: Surroundings | null = null;
  private look = 0;
  private stride = [0, 0];
  private air = [false, false];
  private inside = [false, false];
  private bound = 0;
  private dodges = 0;
  private ran = false;
  private breath = 0;
  private sniff = [{ wait: 0, left: 0 }, { wait: 0.6, left: 0 }];
  private step = 0;
  private tread = 1; // in the introduction the paws sound softer, under the voice
  private gust = 0;
  private nextBird = 1.2;
  private nextDrop = 0;

  constructor(private ctx: BaseAudioContext, out: AudioNode, private mix: Mix) {
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.ambience = ctx.createGain();
    this.animals = ctx.createGain();
    this.ambience.connect(out);
    this.animals.connect(out);
    this.own = new GainNode(ctx, { gain: CENTRE });
    this.own.connect(this.animals);
    const echo = hillside(ctx, this.animals);
    this.hareSpot = new Spot(ctx, this.animals, echo); // a single position for the whole rabbit
    this.mateSpot = new Spot(ctx, this.animals, echo);
    this.bootSpot = new Spot(ctx, this.ambience, null);
    this.wind = this.loop('lowpass', 420, 0.6, this.ambience);
    this.leaves = this.bed('bandpass', 3600, 0.5);
    this.brush = this.loop('bandpass', 2300, 0.6, this.ambience);
    this.rush = this.loop('bandpass', 700, 0.5, this.ambience);
    this.stream = this.bed('bandpass', 1300, 0.7);
  }

  private clock() { return this.ctx.currentTime; }

  update(s: Scene, dt: number) {
    const t = this.clock(), set = (p: AudioParam, v: number, ease = 0.08) => p.setTargetAtTime(v, t, ease);
    set(this.ambience.gain, this.mix.ambience);
    set(this.animals.gain, this.mix.animals);
    // Checking the surroundings five times a second is plenty; the ramps smooth the transitions.
    this.look -= dt;
    if (this.look <= 0 || !this.around) { this.look = 0.2; this.around = surroundings(s.world, s.ear.x, s.ear.z); }
    const here = this.around;

    // Gusts: three slow waves that never coincide in the same way.
    this.gust += dt;
    const g = 0.5 + 0.22 * Math.sin(this.gust * 0.31) + 0.18 * Math.sin(this.gust * 0.83 + 1) + 0.1 * Math.sin(this.gust * 1.9 + 2);
    // High up and in the open it blows; in the hollow and among bushes it calms down.
    set(this.wind.gain.gain, (0.04 + 0.08 * g) * (0.35 + 1.4 * here.exposure), 0.8);
    set(this.wind.filter.frequency, (260 + 330 * g) * (0.75 + 0.6 * here.exposure), 0.8);
    set(this.leaves.gain.gain, (0.012 + 0.04 * g * g) * (0.1 + 2 * here.trees), 0.6);
    if (here.tree) set(this.leaves.panner.pan, sideways(s.ear, here.tree), 0.3);
    set(this.brush.gain.gain, (0.006 + 0.025 * g * g) * here.scrub, 0.6);
    const me = s.dogs[0], pace = s.moving ? me.speed / 11.5 : 0;
    set(this.rush.gain.gain, 0.11 * pace * pace, 0.15);
    set(this.rush.filter.frequency, 450 + 600 * pace, 0.15);
    const water = here.stream.d;
    set(this.stream.gain.gain, 0.17 / (1 + (water / 5) ** 2), 0.3);
    set(this.stream.filter.frequency, 1300 - 600 * Math.min(1, water / 30), 0.3);
    set(this.stream.panner.pan, sideways(s.ear, here.stream), 0.3);
    this.gurgle(water, dt);
    this.birds(s.ear, here, dt);

    this.hare(s, dt);
    this.mateSpot.place(s.dogs[1] ?? me, s.ear, MATE, t, { ease: 0.05 });
    this.tread = s.hunter ? 0.3 : 1;
    if (s.hunter) this.walk(s.hunter, s.ear);
    if (!s.moving) { this.air = s.dogs.map((d) => d.airborne); return; }
    s.dogs.forEach((d, i) => this.dog(d, i, s.inside[i], dt));
    s.dogs.forEach((_, i) => this.nose(!!s.sniffing?.[i] || s.inside[i], i, dt));
    this.pant(me, dt);
  }

  /** The recordings; until they arrive, those sounds are silent. */
  async load() {
    [this.grass, this.sniffs, this.boots] = await Promise.all([grassUrl, sniffsUrl, bootsUrl].map(async (url) => this.ctx.decodeAudioData(await (await fetch(url)).arrayBuffer())));
  }

  /** The rabbit is caught: a tumble in the grass, right where it is. */
  tumble() {
    this.brushPast(1.7, 0.9, 0.02); this.brushPast(1.3, 0.6, 0.02);
    this.thud(this.hareSpot.input, 80, 0.7, 0.2);
  }

  /** Separate sniffs in batches, with rests: nonstop it is tiring and sounds like a machine. */
  private nose(on: boolean, i: number, dt: number) {
    const n = this.sniff[i];
    n.wait -= dt;
    if (!on) { n.left = 0; n.wait = Math.max(n.wait, 0.15); return; }
    if (n.wait > 0) return;
    if (n.left <= 0) n.left = Math.floor(rand(3, 8));
    n.left--;
    n.wait = n.left ? rand(0.17, 0.25) : rand(0.7, 1.8);
    this.slice(this.sniffs, SNIFF, i ? this.mateSpot.input : this.own, (i ? 0.4 : 0.15) * rand(0.6, 1), rand(0.92, 1.12) * (i ? 1.08 : 1));
  }

  /** The hunter's boots, soft: they accompany, they do not lead. */
  private walk(h: Place & { walked: number }, ear: Ear) {
    this.bootSpot.place(h, ear, BOOTS, this.clock());
    const step = Math.floor(h.walked / PACE);
    if (step > this.step) this.slice(this.boots, BOOT, this.bootSpot.input, rand(0.06, 0.09), rand(0.85, 1));
    this.step = step;
  }

  /** A random piece of a recording made of equal slots. */
  private slice(buffer: AudioBuffer | null, slot: number, out: AudioNode, volume: number, rate: number) {
    if (!buffer) return;
    const source = new AudioBufferSourceNode(this.ctx, { buffer, playbackRate: rate }), g = new GainNode(this.ctx, { gain: volume });
    source.connect(g).connect(out);
    source.start(this.clock(), Math.floor(Math.random() * Math.round(buffer.duration / slot)) * slot, slot);
    source.onended = () => g.disconnect();
  }

  /**
   * What gives the rabbit away: grass being parted. Nothing synthesised: filtered noise sounded like
   * crumpled paper, and rhythmic low thumps, like a heart. No echo either.
   */
  private hare(s: Scene, dt: number) {
    const r = s.rabbit, on = s.moving && r.running;
    this.hareSpot.place({ x: r.x, y: r.y + 0.2, z: r.z }, s.ear, HARE, this.clock(), { ease: 0.03, echo: 0 });
    if (r.dodges < this.dodges) this.dodges = 0;
    const turned = on && r.dodges > this.dodges;
    if (turned) this.dodges = r.dodges;
    if (turned || (on && !this.ran)) this.brushPast(1.3, 0.9, 0.05); // it breaks out or swerves: one whole pass
    this.ran = on;
    if (!on) return;
    this.bound -= dt;
    if (this.bound > 0) return;
    this.bound = rand(0.8, 1.25) / (1.5 + r.speed * 0.2);
    // Each brush lasts longer than the bound: they overlap and sound continuous, in gentle waves.
    this.brushPast(rand(0.55, 1), rand(0.42, 0.6), 0.1);
  }

  /** A piece of one pass through the grass, which comes in and goes out without a thump. */
  private brushPast(volume: number, length: number, attack: number) {
    if (!this.grass) return;
    const t = this.clock(), source = this.ctx.createBufferSource(), g = this.ctx.createGain();
    const pass = Math.floor(Math.random() * Math.round(this.grass.duration / SLOT)), rate = rand(1, 1.2), slack = Math.max(0, SLOT - 0.15 - length * rate);
    source.buffer = this.grass;
    source.playbackRate.value = rate;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(volume * this.mix.rabbit, t + attack);
    g.gain.setValueAtTime(volume * this.mix.rabbit, t + length * 0.45);
    g.gain.linearRampToValueAtTime(0, t + length);
    source.connect(g).connect(this.hareSpot.input);
    source.start(t, pass * SLOT + rand(0, slack), length * rate);
    source.onended = () => g.disconnect();
  }

  private dog(d: DogState, i: number, inside: boolean, dt: number) {
    const mine = i === 0, out = mine ? this.own : this.mateSpot.input, loud = (mine ? 0.5 : 1) * this.tread;
    if (inside) {
      // Rummaging in the bramble: branches in fits and starts.
      if (!this.inside[i]) this.hit(out, 'bandpass', 2300, 0.8 * loud, 0.4, 0.02);
      this.stride[i] += dt * 7;
      if (this.stride[i] >= 1) { this.stride[i] = 0; this.hit(out, 'bandpass', rand(1600, 3400), rand(0.2, 0.6) * loud, rand(0.07, 0.18), 0.015); }
      this.inside[i] = true; this.air[i] = d.airborne;
      return;
    }
    this.inside[i] = false;
    if (d.airborne) { this.air[i] = true; return; }
    if (this.air[i]) { this.air[i] = false; this.stride[i] = 0; this.thud(out, 95, 0.5 * loud, 0.16); this.hit(out, 'bandpass', 420, 0.5 * loud, 0.13, 0.005); this.crackle(out, 4, 0.3 * loud, 0.1); }
    if (d.speed < 0.6) return;
    this.stride[i] += dt * (1.6 + d.speed * 0.62); // two footfalls per stride
    if (this.stride[i] < 1) return;
    this.stride[i] -= 1;
    const force = (0.35 + 0.65 * Math.min(1, d.speed / 10)) * loud * rand(0.8, 1.1);
    if (d.inStream) { this.hit(out, 'bandpass', rand(700, 1500), 1.3 * force, 0.2, 0.01); return; }
    // Paw pad on earth and grass: a low soft thump, and a few blades. Without the blades
    // there was only bass, which a phone cannot reproduce and which sounds like distant footsteps.
    this.thud(out, rand(95, 125), 0.24 * force, 0.07);
    this.hit(out, 'bandpass', rand(450, 750), 0.4 * force, 0.05, 0.004);
    this.crackle(out, 2, 0.22 * force, 0.04);
    if (d.inScrub) this.hit(out, 'bandpass', rand(2200, 3200), 0.5 * force, 0.17, 0.02);
  }

  /** The dog's own panting: faster and louder the less stamina is left. */
  private pant(d: DogState, dt: number) {
    const tired = d.exhausted ? 1 : Math.max(0, 1 - d.breath / 7);
    this.breath += dt * (1.6 + 2.4 * tired + d.effort);
    if (this.breath < 1) return;
    this.breath -= 1;
    const v = 0.012 + 0.03 * Math.min(1, d.speed / 8) + 0.16 * tired;
    // The panting comes from its own mouth: direct and in the centre.
    this.hit(this.animals, 'bandpass', 1050, v, 0.15, 0.05);
    this.hit(this.animals, 'bandpass', 1650, v * 0.6, 0.12, 0.05, 0.17);
    this.hit(this.animals, 'highpass', 4000, v * 0.3, 0.12, 0.03); // the air through the teeth: only heard up close
  }

  /** Gurgling: separate high drops, only distinguishable on the bank. */
  private gurgle(water: number, dt: number) {
    this.nextDrop -= dt;
    if (this.nextDrop > 0 || water > 12) return;
    this.nextDrop = rand(0.03, 0.14);
    const f = rand(450, 1700);
    this.whistle(this.stream.panner, 0, f, f * rand(1.2, 1.7), rand(0.025, 0.07), rand(0.02, 0.09) / (1 + (water / 3) ** 2));
  }

  private birds(ear: Ear, here: Surroundings, dt: number) {
    this.nextBird -= dt;
    if (this.nextBird > 0) return;
    this.nextBird = rand(1.4, 5);
    const kind = Math.random(), a = rand(0, Math.PI * 2), far = rand(12, 38);
    // They sing from whatever holm oaks are nearby; the partridge keeps to the ground.
    const perch = kind < 0.88 ? here.perches[Math.floor(Math.random() * here.perches.length)] : undefined;
    const at: Place = perch ?? { x: ear.x + Math.cos(a) * far, y: ear.y + (kind < 0.88 ? rand(1, 4) : 0), z: ear.z + Math.sin(a) * far };
    const spot = new Spot(this.ctx, this.ambience, null), out = spot.input;
    spot.place(at, ear, BIRD, this.clock());
    setTimeout(() => spot.disconnect(), 6000);
    let t = 0;
    if (kind < 0.5) {
      // Goldfinch: a short, uneven warble.
      for (let n = Math.floor(rand(4, 10)); n > 0; n--) { const f = rand(3000, 5200); this.whistle(out, t, f, f * rand(0.75, 1.3), rand(0.04, 0.1), 0.2); t += rand(0.07, 0.15); }
    } else if (kind < 0.7) {
      for (let n = 3; n > 0; n--) { this.whistle(out, t, 560, 520, 0.12, 0.42); t += 0.21; } // hoopoe
    } else if (kind < 0.88) {
      for (let n = 2; n > 0; n--) { this.whistle(out, t, 430, 470, 0.3, 0.3); this.whistle(out, t + 0.42, 480, 410, 0.5, 0.34); t += 1.15; } // turtle dove
    } else {
      // Partridge: a harsh, repeated "cuchichí".
      for (let n = Math.floor(rand(3, 6)); n > 0; n--) {
        this.hit(out, 'bandpass', 1500, 0.5, 0.07, 0.01, t); this.hit(out, 'bandpass', 1900, 0.6, 0.06, 0.01, t + 0.12); this.hit(out, 'bandpass', 2300, 0.8, 0.13, 0.01, t + 0.23);
        t += 0.5;
      }
    }
  }

  private whistle(out: AudioNode, wait: number, from: number, to: number, length: number, volume: number) {
    const t = this.clock() + wait, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + length);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(volume, t + length * 0.25);
    g.gain.linearRampToValueAtTime(0, t + length);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + length + 0.02);
    o.onended = () => g.disconnect();
  }

  /** A low thump with a falling pitch: it gives the weight that filtered noise lacks. */
  private thud(out: AudioNode, frequency: number, volume: number, length: number) {
    const t = this.clock(), o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.frequency.setValueAtTime(frequency * 1.7, t);
    o.frequency.exponentialRampToValueAtTime(frequency, t + length * 0.4);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(volume, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0005, t + length);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + length + 0.02);
    o.onended = () => g.disconnect();
  }

  /** Blades and dry leaves: very short crackles spread over `spread` seconds. */
  private crackle(out: AudioNode, count: number, volume: number, spread: number) {
    for (let i = 0; i < count; i++) this.hit(out, 'bandpass', rand(2200, 6500), volume * rand(0.4, 1), rand(0.012, 0.035), 0.001, rand(0, spread));
  }

  /** A burst of filtered noise: it serves as footstep, branch, splash or puff. `out` gives its position. */
  private hit(out: AudioNode, type: BiquadFilterType, frequency: number, volume: number, length: number, attack = 0.004, wait = 0) {
    const t = this.clock() + wait, ctx = this.ctx, source = ctx.createBufferSource(), g = ctx.createGain();
    source.buffer = this.noise;
    const filter = new BiquadFilterNode(ctx, { type, frequency, Q: type === 'bandpass' ? 0.9 : 0.7 });
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(volume, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0005, t + length);
    source.connect(filter).connect(g).connect(out);
    source.start(t, Math.random() * 2);
    source.stop(t + length + 0.02);
    source.onended = () => g.disconnect();
  }

  private loop(type: BiquadFilterType, frequency: number, Q: number, out: AudioNode): Loop {
    const ctx = this.ctx, source = ctx.createBufferSource(), gain = ctx.createGain(), filter = new BiquadFilterNode(ctx, { type, frequency, Q });
    source.buffer = this.noise;
    source.loop = true;
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(out);
    source.start(0, Math.random() * 2);
    return { gain, filter };
  }

  private bed(type: BiquadFilterType, frequency: number, Q: number): Bed {
    const panner = this.ctx.createStereoPanner();
    panner.connect(this.ambience);
    return { ...this.loop(type, frequency, Q, panner), panner };
  }
}
