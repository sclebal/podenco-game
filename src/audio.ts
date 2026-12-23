import type { Camera } from 'three';
import { Quaternion, Vector3 } from 'three';
import { hidden, takes, type Ear, type Place } from './acoustics';
import barksUrl from './assets/barks.flac?url';
import tapUrl from './assets/tap.flac?url';
import { decode, Music, type Mood } from './music';
import { Soundscape, type Mix, type Scene } from './soundscape';
import { hillside, Spot } from './spatial';
import { Speech } from './speech';
import type { World } from './sim/world';

/** Each dog has its own size: the packmate is slighter. */
const PITCH = { mine: 1, theirs: 1.14 };

export interface BarkMix {
  barks: number; // volume of the packmate's barks
  ownBark: number; // yours, with no position or echo: it is your own throat
  near: number; // m up to which a bark plays at full level
  rolloff: number; // how it falls off with distance; 1 is like the open air
  echo: number;
}

/** The barks, placed in the scrubland. Used by both the game and the listening page. */
export class Barks {
  private buffer: AudioBuffer | null = null;
  private takes: ReturnType<typeof takes> = [];
  private last = [-1, -1];
  private theirs: Spot;
  private own: GainNode;

  constructor(private ctx: BaseAudioContext, out: AudioNode, private mix: Mix & BarkMix) {
    this.theirs = new Spot(ctx, out, hillside(ctx, out));
    this.own = ctx.createGain();
    this.own.connect(out); // direct: nothing between your throat and your ear
  }

  /** To change the voice just replace `barks.flac`: the barks are found in the file automatically. */
  async load() {
    const buffer = await this.ctx.decodeAudioData(await (await fetch(barksUrl)).arrayBuffer());
    this.takes = takes(buffer.getChannelData(0), buffer.sampleRate);
    if (this.takes.length) this.buffer = buffer;
  }

  play(at: Place, mine: boolean, ear: Ear, world?: World) {
    const t = this.ctx.currentTime;
    if (mine) this.own.gain.setValueAtTime(this.mix.ownBark, t);
    else this.theirs.place(at, ear, this.mix, t, { volume: this.mix.barks, echo: this.mix.echo, hidden: world ? hidden(world, ear, at) : 0 });
    const out = mine ? this.own : this.theirs.input;
    // Until the recording arrives, or if it fails, the synthesiser barks.
    if (this.buffer) this.recorded(this.buffer, out, mine, t); else voice(this.ctx, out, t, mine ? 760 : 980, 1);
  }

  private recorded(buffer: AudioBuffer, out: AudioNode, mine: boolean, t: number) {
    const who = mine ? 0 : 1, pool = this.takes.map((_, i) => i).filter((i) => i !== this.last[who] || this.takes.length === 1); // never two the same in a row
    const pick = pool[Math.floor(Math.random() * pool.length)], source = this.ctx.createBufferSource(), body = this.ctx.createGain();
    this.last[who] = pick;
    source.buffer = buffer;
    source.playbackRate.value = (mine ? PITCH.mine : PITCH.theirs) * (0.95 + Math.random() * 0.1);
    body.gain.value = 0.85 + Math.random() * 0.15;
    source.connect(body).connect(out);
    source.start(t, this.takes[pick].start, this.takes[pick].length);
    source.onended = () => body.disconnect();
  }
}

/** Sound output: recorded barks, placed in space, and the ambience. */
export class BarkAudio {
  muted = false;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private barks: Barks | null = null;
  private scape: Soundscape | null = null;
  /** The hunter's voice in the introduction. */
  readonly speech = new Speech();
  private music: Music;
  private wood: AudioBuffer | null = null;
  private ear: Ear = { x: 0, y: 0, z: 0, fx: 0, fz: -1 };
  private world: World | undefined;
  private q = new Quaternion();
  private f = new Vector3();

  constructor(private mix: Mix & BarkMix & { music: number }) { this.music = new Music(mix); }

  /** Trial of the adaptive music (`?music=adaptive`). */
  adapt() { this.music.adapt(); }

  /** The dogs are here: everything the title screen can do without may now use the network. */
  release!: () => void;
  private released = new Promise<void>((done) => { this.release = done; });

  /** What must be ready before the first tap: the title song, and the tap once released. */
  async preload() {
    const failed = (e: unknown) => console.warn('No recorded music', e);
    void this.music.loadTitle();
    await this.released;
    await Promise.all([decode(tapUrl).then((b) => { this.wood = b; }).catch(failed), this.music.loadTrial().catch(failed)]);
  }

  /** The browser only allows sound after a tap, so this is called on the first one. */
  unlock() {
    if (!this.ctx) {
      const ctx = this.ctx = new AudioContext();
      this.master = ctx.createGain();
      limiter(ctx, this.master).connect(ctx.destination);
      this.setMuted(this.muted); // before any sound comes out
      const barks = this.barks = new Barks(ctx, this.master, this.mix);
      const scape = this.scape = new Soundscape(ctx, this.master, this.mix);
      void this.released.then(() => {
        void barks.load().catch((e) => console.warn('No recorded barks', e));
        void this.speech.load(ctx, this.master!);
        void scape.load().catch((e) => console.warn('No recorded grass', e));
      });
    }
    if (this.ctx.state !== 'running') void this.ctx.resume();
  }

  /** Whether the browser is already letting sound out. */
  get allowed() { return this.ctx?.state === 'running'; }

  setMuted(muted: boolean) {
    this.muted = muted;
    // On an iPhone, sound counts as media and plays even with the silent switch on. Muted, it leaves other apps' music alone.
    const session = (navigator as { audioSession?: { type: string } }).audioSession; // only Safari has it
    if (session) session.type = muted ? 'ambient' : 'playback';
    if (this.master) this.master.gain.value = muted ? 0 : 1;
  }

  /** Music for each moment. Called every frame. */
  score(mood: Mood, near: number, heat = 0) {
    if (mood !== 'cover' && mood !== 'none') this.speech.loadGame();
    if (this.ctx?.state === 'running') this.music.update(this.ctx, this.master!, mood, near, heat, this.speech.until);
  }

  /** The game ends: the tumble if there is a catch; the closing flourish comes with the banner. */
  tumble() { if (this.ctx?.state === 'running') this.scape!.tumble(); }
  finale(won: boolean) { if (this.ctx?.state === 'running') this.music.end(this.ctx, this.master!, won, this.speech.until); }

  /** The title and trail song: its name, and skipping to the next (1) or the previous (-1). */
  get song() { return this.music.song; }
  skip(step: number) { this.music.skip(step); }

  /** Another hunt begins: nothing left over from the last one may slip in, and the songs change. */
  hush() { this.speech.stop(); if (this.ctx) this.music.hush(this.ctx); this.music.next(); }

  /** A wooden tap when a button is pressed. */
  tap() { this.knock(0.35, 1); }
  /** Barely a touch, when the mouse passes over a button. */
  graze() { this.knock(0.09, 1.7); }
  /** The same tap, doubled and higher: good news. */
  chime() { this.knock(0.22, 1.5); this.knock(0.26, 2, 0.09); }
  private knock(volume: number, rate: number, wait = 0) {
    if (!this.ctx || !this.wood) return;
    const source = new AudioBufferSourceNode(this.ctx, { buffer: this.wood, playbackRate: rate }), gain = new GainNode(this.ctx, { gain: volume });
    source.connect(gain).connect(this.master!);
    source.start(this.ctx.currentTime + wait);
    source.onended = () => gain.disconnect();
  }

  /** With the tab hidden the scrubland must not keep playing. */
  rest() { void this.ctx?.suspend(); }

  /** Ambience, footsteps and rabbit. Called after `listen`. */
  scene(s: Omit<Scene, 'ear'>, dt: number) {
    this.world = s.world;
    if (this.ctx?.state === 'running') this.scape!.update({ ...s, ear: this.ear }, dt);
  }

  /**
   * Heard from the dog's head (`at`); the camera only tells left from right.
   * There is no browser listener to move: every distance comes from here, without delay.
   */
  listen(camera: Camera, at: Place) {
    this.f.set(0, 0, -1).applyQuaternion(camera.getWorldQuaternion(this.q)).setY(0).normalize();
    this.ear = { x: at.x, y: at.y + 0.5, z: at.z, fx: this.f.x, fz: this.f.z };
  }

  /**
   * The hunter shouts across the scrubland. A shout carries much further than a bark and must always be understood:
   * `near` goes up when they may be very far away, as at the end of the game.
   */
  shout(take: string, at: Place, near = 30, wait = 0.6) { this.speech.shout(take, at, this.ear, { ...this.mix, near, air: 0.2 }, wait); }

  /** Each dog has its own voice; the player's own sounds direct. */
  bark(x: number, y: number, z: number, mine: boolean) {
    if (this.ctx?.state !== 'running' || this.muted) return;
    this.barks!.play({ x, y, z }, mine, this.ear, this.world);
  }
}

/**
 * It only tames peaks. With the threshold at -8 dB it acted on every nearby bark and also raised everything
 * by 3 dB: at 1 m and at 24 m they came out almost equally loud. The last step undoes that automatic gain.
 */
export function limiter(ctx: BaseAudioContext, input: AudioNode) {
  const brake = new DynamicsCompressorNode(ctx, { threshold: -2, knee: 0, ratio: 20, attack: 0.001, release: 0.08 });
  return input.connect(brake).connect(new GainNode(ctx, { gain: 0.88 }));
}

/**
 * A podenco's bark: high, short and a little broken. The throat vibrates (a rough sawtooth), the mouth
 * opens and closes (three resonances that rise and fall) and the burst of air sounds at the same time.
 */
export function voice(ctx: BaseAudioContext, out: AudioNode, t: number, tone: number, volume: number) {
  const vary = (v: number, by: number) => v * (1 + (Math.random() * 2 - 1) * by);
  const length = vary(0.17, 0.25), pitch = vary(tone * 0.72, 0.09), top = t + length * 0.28, end = t + length;
  const throat = ctx.createOscillator(), rough = ctx.createOscillator(), shake = ctx.createGain(), drive = ctx.createWaveShaper();
  throat.type = 'sawtooth';
  throat.frequency.setValueAtTime(pitch * 0.62, t);
  throat.frequency.exponentialRampToValueAtTime(pitch * 1.12, top);
  throat.frequency.exponentialRampToValueAtTime(pitch * 0.95, t + length * 0.6);
  throat.frequency.exponentialRampToValueAtTime(pitch * 0.5, end);
  rough.frequency.value = vary(78, 0.25);
  shake.gain.value = pitch * 0.13;
  rough.connect(shake).connect(throat.frequency);
  drive.curve = Float32Array.from({ length: 257 }, (_, i) => Math.tanh((i / 128 - 1) * 2.6));

  const air = ctx.createBufferSource(), breath = ctx.createGain(), noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.3), ctx.sampleRate), data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  air.buffer = noise;
  breath.gain.setValueAtTime(0.75, t);
  breath.gain.exponentialRampToValueAtTime(0.12, end);

  const mouth = ctx.createGain(), body = ctx.createGain();
  mouth.gain.setValueAtTime(0.0001, t);
  mouth.gain.exponentialRampToValueAtTime(1, t + 0.014);
  mouth.gain.setValueAtTime(1, t + length * 0.45);
  mouth.gain.exponentialRampToValueAtTime(0.0001, end + 0.04);
  body.gain.value = volume * 0.45; // the three resonances together would clip
  for (const [closed, open, Q, level] of [[620, 1150, 3.2, 1.5], [1500, 2250, 4, 1.05], [3100, 3700, 4, 0.45]]) {
    const formant = ctx.createBiquadFilter(), g = ctx.createGain();
    formant.type = 'bandpass';
    formant.Q.value = Q;
    formant.frequency.setValueAtTime(closed, t);
    formant.frequency.exponentialRampToValueAtTime(vary(open, 0.08), top);
    formant.frequency.exponentialRampToValueAtTime(closed * 0.9, end + 0.03);
    g.gain.value = level;
    drive.connect(formant);
    breath.connect(formant);
    formant.connect(g).connect(mouth);
  }
  throat.connect(drive);
  air.connect(breath);
  mouth.connect(body).connect(out);
  for (const node of [throat, rough, air]) { node.start(t); node.stop(end + 0.05); }
}
