import { Adaptive } from './adaptive';
import base from './assets/music/scrubland-base.mp3?url';
import buleria from './assets/music/buleria.mp3?url';
import cajon from './assets/music/scrubland-cajon.mp3?url';
import cover1 from './assets/music/cover-1.mp3?url';
import cover2 from './assets/music/cover-2.mp3?url';
import cover3 from './assets/music/cover-3.mp3?url';
import cover4 from './assets/music/cover-4.mp3?url';
import cover5 from './assets/music/cover-5.mp3?url';
import cover6 from './assets/music/cover-6.mp3?url';
import low from './assets/music/scrubland-low.mp3?url';
import lose1 from './assets/music/lose-1.mp3?url';
import lose2 from './assets/music/lose-2.mp3?url';
import trail1 from './assets/music/trail-1.mp3?url';
import trail2 from './assets/music/trail-2.mp3?url';
import win1 from './assets/music/win-1.mp3?url';
import win2 from './assets/music/win-2.mp3?url';

/** What to play: the title song carries on, quietly, through the introduction and while looking for the trail. */
export type Mood = 'cover' | 'intro' | 'trail' | 'chase' | 'none';

/** Volumes for each moment. In the chase it rises as you get closer, without ever covering the rabbit or the barks. */
const COVER = 0.8, INTRO = 0.25, TRAIL = 0.5, FAR = 0.4, NEAR = 0.6, FINALE = 0.5;
const AHEAD = 20; // s before a song ends at which the next one is fetched
const UNDER = 0.4; // what remains of the closing flourish while the hunter speaks

/** Downloads and decodes before the first tap, when the browser does not allow any sound yet. */
export async function decode(url: string) {
  return new OfflineAudioContext(1, 1, 44100).decodeAudioData(await (await fetch(url)).arrayBuffer());
}

const HEAD = 128 * 1024; // bytes: 8 to 11 s of music

/** The same, but `head` gets the first seconds as soon as they arrive: an mp3 can be cut anywhere. */
async function stream(url: string, signal: AbortSignal, head: (b: AudioBuffer) => void) {
  const response = await fetch(url, { signal }), reader = response.body!.getReader(), parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0, early = false;
  for (let r = await reader.read(); !r.done; r = await reader.read()) {
    parts.push(r.value); size += r.value.length;
    if (!early && size >= HEAD) { early = true; void join(parts).then(head, () => {}); }
  }
  return join(parts);
}
const join = async (parts: Uint8Array<ArrayBuffer>[]) => new OfflineAudioContext(1, 1, 44100).decodeAudioData(await new Blob(parts).arrayBuffer());

/** A layer of the song. `enter`: the range of closeness to the rabbit (0 to 1) over which it fades in; without it, it always plays. `alone`: how much it is boosted from afar, while it still plays alone. */
interface Layer { url: string; enter?: [number, number]; alone?: number }
const entered = ({ enter, alone = 1 }: Layer, near: number) => enter ? Math.max(0, Math.min(1, (near - enter[0]) / (enter[1] - enter[0]))) : alone + (1 - alone) * near;

/**
 * A song that repeats between `from` and `to` (printed by `tools/sounds.py` and `tools/music.py`); what comes before only
 * plays the first time. Its layers start together and last the same, so they never drift apart: only their volume changes.
 */
class Theme {
  private buffers: AudioBuffer[] | null = null;
  private head: AudioBuffer | null = null; // its first seconds, while the rest downloads
  private partial = false; // only the head is playing
  private start = 0;
  private fetching: AbortController | null = null;
  private loading: Promise<void> | null = null;
  private playing: { source: AudioBufferSourceNode; gain: GainNode }[] = [];
  private quiet = 0;

  constructor(private layers: Layer[], private from: number, private to: number, private first = from, readonly title = '') {}

  load() {
    if (this.loading) return this.loading;
    const { signal } = this.fetching = new AbortController();
    const all = this.layers.length > 1 ? Promise.all(this.layers.map((l) => decode(l.url))) : stream(this.layers[0].url, signal, (b) => { if (!signal.aborted && !this.buffers) this.head = b; }).then((b) => [b]);
    return this.loading = all.then((b) => { if (!signal.aborted) this.buffers = b; }, (e) => { if (!signal.aborted) { this.buffers = []; console.warn('No recorded music', e); } });
  }

  /** Moves the volume towards `level`. After a while in silence it stops and frees its memory: decoded, a song takes tens of megabytes. */
  play(ctx: AudioContext, out: AudioNode, level: number, ease: number, near = 0) {
    if (level > 0 && !this.playing.length) {
      const ready = this.buffers ?? (this.head && [this.head]);
      if (!ready) { void this.load(); return; }
      this.start = ctx.currentTime + 0.02;
      this.partial = !this.buffers;
      this.playing = ready.map((buffer) => {
        const gain = new GainNode(ctx, { gain: 0 }), source = this.source(ctx, buffer, !this.partial);
        source.connect(gain).connect(out);
        source.start(this.start, this.first);
        return { source, gain };
      });
    }
    if (!this.playing.length) return;
    if (this.partial && this.buffers?.length) this.complete(ctx, this.buffers[0]);
    this.playing.forEach(({ gain }, i) => gain.gain.setTargetAtTime(level * entered(this.layers[i], near), ctx.currentTime, ease));
    if (level > 0) this.quiet = 0; else this.quiet ||= ctx.currentTime;
    if (!this.quiet || ctx.currentTime - this.quiet <= ease * 7) return;
    for (const { source, gain } of this.playing) { source.stop(); gain.disconnect(); }
    this.playing = []; this.quiet = 0;
    this.drop();
  }

  /** Seconds until it goes round again; endless while it is not playing. */
  left(ctx: AudioContext) {
    if (!this.playing.length) return Infinity;
    const past = ctx.currentTime - this.start + this.first;
    return this.to - (past < this.to ? past : this.from + (past - this.from) % (this.to - this.from));
  }
  /** How long before that another song may take over: the last seconds of some already carry their own beginning. */
  get outro() { return Math.max(1.5, Math.min(6, this.from)); }
  get ready() { return !!(this.buffers?.length || this.head); }

  private source(ctx: AudioContext, buffer: AudioBuffer, loop: boolean) {
    return new AudioBufferSourceNode(ctx, { buffer, loop, loopStart: this.from, loopEnd: this.to });
  }

  /** The whole song has arrived while its beginning plays: it takes over at the same point, with a crossfade too short to hear. */
  private complete(ctx: AudioContext, buffer: AudioBuffer) {
    const { source: old, gain } = this.playing[0], when = ctx.currentTime + 0.05, end = when + 0.03, past = when - this.start + this.first;
    const fade = (from: number) => { const g = new GainNode(ctx, { gain: from }); g.gain.setValueAtTime(from, when); g.gain.linearRampToValueAtTime(1 - from, end); g.connect(gain); return g; };
    const source = this.source(ctx, buffer, true);
    source.connect(fade(0));
    old.disconnect(); old.connect(fade(1)); old.stop(end);
    source.start(when, past < this.to ? past : this.from + (past - this.from) % (this.to - this.from));
    this.playing[0].source = source;
    this.partial = false; this.head = null;
  }

  /** What was loaded and will no longer play. If it is playing, it frees itself once silent. */
  drop() {
    if (this.playing.length) return;
    this.fetching?.abort();
    this.buffers = this.head = this.loading = null;
  }
}

/** A song and its other versions: “Song”, “Song II”, “Song III”. */
const family = (title: string) => title.replace(/ I+$/, '');

/** A different order each visit. One of the first `openers` begins, and two versions of the same song never follow each other, not even when it goes round. */
export function shuffled<T extends { title: string }>(songs: T[], openers: number, random = Math.random) {
  const order = [...songs];
  do {
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  } while (songs.indexOf(order[0]) >= openers || order.some((s, i) => family(s.title) === family(order[(i + 1) % order.length].title)));
  return order;
}

/** Several options for the same moment, taking turns from the one at `i`; by default, a random one. */
class Turns<T> {
  constructor(readonly all: T[], private i = Math.floor(Math.random() * all.length)) {}
  get now() { return this.all[this.i]; }
  get following() { return this.all[(this.i + 1) % this.all.length]; }
  next(step = 1) { this.i = (this.i + step + this.all.length) % this.all.length; return this.now; }
}

export class Music {
  private adaptive: Adaptive | null = null; // on trial
  // From the title screen to the trail, one after another. The last two never open the game.
  private calm = new Turns(shuffled([
    new Theme([{ url: cover6 }], 6.1, 46.6, 0, 'La era al caer la tarde'),
    new Theme([{ url: cover3 }], 6.1, 40.6, 0, 'Sombra de encina'),
    new Theme([{ url: cover4 }], 6.1, 43.6, 0, 'Sombra de encina II'),
    new Theme([{ url: cover5 }], 6.1, 43.1, 0, 'Sombra de encina III'),
    new Theme([{ url: cover1 }], 10.42, 62.66, 1.9, 'Spanish Guitar'),
    new Theme([{ url: cover2 }], 0.1, 65.093, 0.1, 'Laid Back Guitars'),
    new Theme([{ url: trail1 }], 0.1, 60.425, 0.1, 'Sardana'),
    new Theme([{ url: trail2 }], 0.1, 19.011, 0.1, 'Chill Harmonics'),
  ], 6), 0);
  private leave = 0.3; // how gently the previous song goes
  private tracked = false; // whether the song has already accompanied a trail
  private chase = new Turns([
    new Theme([{ url: base, alone: 1.6 }, { url: low, enter: [0.2, 0.45] }, { url: cajon, enter: [0.5, 0.75] }], 0.1, 33.203),
    new Theme([{ url: buleria }], 0.1, 30.123),
  ]);
  private won = new Turns([win1, win2]);
  private lost = new Turns([lose1, lose2]);
  private finales = new Map<string, AudioBuffer>();
  private last: { source: AudioBufferSourceNode; gain: GainNode } | null = null;

  constructor(private mix: { music: number }) {}

  /** Trial of the adaptive music: before `load`. */
  adapt() { this.adaptive = new Adaptive(); }

  /** Only the title song: everything else is fetched shortly before it is needed. */
  loadTitle() { return this.calm.now.load(); }
  async loadTrial() { await this.adaptive?.load(); }

  /** Once a game begins: the chase, and then the two ways it can end. */
  private async prepare() {
    if (!this.adaptive) await this.chase.now.load();
    await Promise.all([this.won.now, this.lost.now].map(async (url) => { if (!this.finales.has(url)) this.finales.set(url, await decode(url)); }));
  }
  private prepared = false;

  /** Shortly before a song ends the next one is fetched and takes over. If it is not here in time, the song goes round again. */
  private advance(ctx: AudioContext) {
    const { now, following } = this.calm, left = now.left(ctx);
    if (left < AHEAD) void following.load();
    if (left < now.outro && following.ready) { this.calm.next(); this.leave = 0.8; }
  }

  /** Name of the title and trail song. */
  get song() { return this.calm.now.title; }

  /** Skips to the next song (1) or the previous one (-1). */
  skip(step: number) {
    void this.calm.next(step).load();
    this.leave = 0.3;
    for (const t of this.calm.all) if (t !== this.calm.now) t.drop();
  }

  /** New game, new songs, except in the first, which carries on with the title song. */
  next() {
    this.prepared = false;
    if (this.adaptive) { this.adaptive.reset(); return; }
    if (!this.tracked) return;
    this.tracked = false;
    this.leave = 0.3;
    for (const turns of [this.calm, this.chase]) { turns.now.drop(); turns.next(); }
    void this.calm.now.load();
  }

  /** Called every frame. `near` goes from 0, with the rabbit far away, to 1, right on top of it; `heat`, from 0 to 1, how much of the trail has been covered; `voice`, until when the hunter is speaking. */
  update(ctx: AudioContext, out: AudioNode, mood: Mood, near: number, heat = 0, voice = 0) {
    const v = this.mix.music, run = (turns: Turns<Theme>, level: number, ease: number) => { for (const t of turns.all) t.play(ctx, out, t === turns.now ? level * v : 0, t === turns.now ? ease : this.leave, near); };
    const trail = mood === 'trail' && !this.adaptive;
    if (!this.prepared && mood !== 'cover' && mood !== 'none') { this.prepared = true; void this.prepare().catch((e) => console.warn('No recorded music', e)); }
    if (mood === 'cover' || mood === 'intro' || trail) this.advance(ctx);
    run(this.calm, mood === 'cover' ? COVER : mood === 'intro' ? INTRO : trail ? TRAIL : 0, trail ? 1.5 : mood === 'chase' ? 0.4 : mood === 'cover' ? 0.15 : 0.7);
    if (this.adaptive) { this.adaptive.update(ctx, out, mood, near, heat, voice, v); return; }
    this.tracked ||= mood === 'trail' || mood === 'chase';
    run(this.chase, mood === 'chase' ? FAR + (NEAR - FAR) * near : 0, mood === 'chase' ? 0.8 : 0.25);
  }

  /** The closing flourish, different if you win or not. Until `voice` it plays quietly, so the hunter can be understood. */
  end(ctx: AudioContext, out: AudioNode, won: boolean, voice = 0) {
    const turns = won ? this.won : this.lost, buffer = this.finales.get(turns.now);
    turns.next();
    if (!buffer) return;
    this.hush(ctx);
    const source = new AudioBufferSourceNode(ctx, { buffer }), full = FINALE * this.mix.music, under = voice > ctx.currentTime;
    const gain = new GainNode(ctx, { gain: under ? full * UNDER : full });
    if (under) { gain.gain.setValueAtTime(full * UNDER, voice); gain.gain.linearRampToValueAtTime(full, voice + 0.6); }
    source.connect(gain).connect(out);
    source.start();
    source.onended = () => gain.disconnect();
    this.last = { source, gain };
  }

  /** Cuts the closing flourish without a click if another game starts. */
  hush(ctx: AudioContext) {
    if (!this.last) return;
    this.last.gain.gain.cancelScheduledValues(ctx.currentTime); // so it does not rise again
    this.last.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
    this.last.source.stop(ctx.currentTime + 0.5);
    this.last = null;
  }
}
