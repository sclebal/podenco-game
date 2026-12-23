import type { Ear, Falloff, Place } from './acoustics';
import { lang } from './i18n';
import { hillside, Spot } from './spatial';

const files = import.meta.glob<string>('./assets/voice/*.mp3', { query: '?url', import: 'default', eager: true });

/** The hunter's recorded lines in the game's language. If any is missing, the subtitles remain. */
export class Speech {
  private ctx: AudioContext | null = null;
  private out: AudioNode | null = null;
  private takes = new Map<string, AudioBuffer>();
  private far: Spot | null = null;
  private now: { take: string; source: AudioBufferSourceNode } | null = null;
  /** When what they are saying ends, on the audio clock. */
  until = 0;

  /** The introduction, which plays as soon as the game is started. */
  async load(ctx: AudioContext, out: AudioNode) {
    this.ctx = ctx; this.out = out;
    this.far = new Spot(ctx, out, hillside(ctx, out));
    await this.fetch(ctx, true);
  }

  /** The rest, once a game begins. */
  loadGame() {
    if (this.asked || !this.ctx) return;
    this.asked = true;
    void this.fetch(this.ctx, false);
  }
  private asked = false;

  private async fetch(ctx: AudioContext, intro: boolean) {
    await Promise.all(Object.entries(files).map(async ([path, url]) => {
      const [, of, take] = path.match(/\/(es|en)-(.+)\.mp3$/) ?? [];
      if (of !== lang || /^\d$/.test(take) !== intro) return;
      try { this.takes.set(take, await ctx.decodeAudioData(await (await fetch(url)).arrayBuffer())); } catch (e) { console.warn('No recorded voice', path, e); }
    }));
  }

  /** Called every frame with the current line and how long ago it started: that way, after a pause, it carries on where it was. */
  say(line: number, since: number) {
    const take = String(line), buffer = this.takes.get(take);
    if (this.now?.take === take || !buffer || this.ctx?.state !== 'running') return;
    this.play(take, buffer, this.out!, 0, Math.min(since, buffer.duration));
  }

  /** A shout from where the hunter is, `wait` seconds later: nobody reacts instantly. */
  shout(take: string, at: Place, ear: Ear, falloff: Falloff, wait: number) {
    const buffer = this.takes.get(take);
    if (!buffer || this.ctx?.state !== 'running') return;
    this.far!.place(at, ear, falloff, this.ctx.currentTime);
    this.play(take, buffer, this.far!.input, this.ctx.currentTime + wait, 0);
  }

  private play(take: string, buffer: AudioBuffer, out: AudioNode, when: number, offset: number) {
    this.stop();
    const source = this.ctx!.createBufferSource();
    source.buffer = buffer;
    source.connect(out);
    source.start(when, offset);
    this.until = (when || this.ctx!.currentTime) + buffer.duration - offset;
    this.now = { take, source };
  }

  stop() { this.now?.source.stop(); this.now = null; this.until = 0; }
  /** s a recording lasts; 0 if there is none. */
  length(take: string) { return this.takes.get(take)?.duration ?? 0; }
}
