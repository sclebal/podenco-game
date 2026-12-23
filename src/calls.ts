/**
 * What the hunter shouts during the game, and when. It only decides: no sound or DOM, so it can be tested.
 * The rule is not to be tiresome: they speak little, never twice in a row, and never the same variant twice running.
 */
import type { Config } from './config';
import { t } from './i18n';
import type { Hunt } from './sim/hunt';
import { OLD, searching } from './sim/search';
import { wrapAngle } from './sim/steer';

// The subtitle of each recording (`assets/voice/{es,en}-{moment}-{n}.mp3`, in this same order).
export const LINES = {
  dodge: [t('Ooh, what a turn! Stick with him!'), t('He’s jinked you there! After him!'), t('Look at him duck and dive! Go on, girl!')],
  lost: [t('Back you come, you’ve lost him!'), t('Not that way! Back, back!'), t('Oi, he’s gone off the other way!')],
  recovered: [t('That’s it, that way!'), t('There’s the line! Get on, then!'), t('Now you’ve got him! Go on!')],
  caught: [t('Good girl! What a dog!'), t('That’s my girl! Lovely work!'), t('He’s all yours! You little champion!')],
  packmate: [t('Beaten to it, girl!'), t('Ha! Your mate got there first!'), t('Not your turn this time, lass.')],
  burrow: [t('Ah well, home we go. Another day.'), t('Well, boys, he’s got away today.'), t('The crafty beggar! He’s had us there.')],
  encourage: [t('Steady, steady now…'), t('Seek it out! Seek!'), t('Have a good sniff, girl.')],
};
export type Moment = keyof typeof LINES;
// `variant` starts at 0. `final`: ends the game, cuts whatever is playing and goes over the closing flourish.
export interface Call { moment: Moment; variant: number; final: boolean }

const PAUSE = 9; // s from one line to the next: about 7 of silence
const REST = { dodge: 20, lost: 25, recovered: 20 };
const ENCOURAGE = { first: [15, 35], next: [35, 60], well: 4 }; // s; `well`: tracking well without a break
// Praise for finding the trail again nearly always falls in the pause after "lost it": it waits its turn, as long as you stay on it.
const PATIENCE = PAUSE; // so it arrives even if you find it again at once
const ADRIFT = 8; // s off the trail while searching: getting past a break takes a good deal less
const REACTION = 0.6, SOMETIMES = 0.6; // about the swerve: how long they take to see it, and on how many good ones they speak
// In the search the dog is on her own: no "you've both lost it".
const ALONE = [1, 2];

export class Calls {
  private last: Partial<Record<Moment, number>> = {}; // from one game to the next
  private ready: Partial<Record<Moment, number>> = {};
  private quiet = 0; // until when nothing but an ending may be said
  private time = 0;
  private over = false;
  private chasing = false;
  private lost = false;
  private back: number | null = null; // since when it has been found again
  private adrift = 0;
  private well = 0;
  private dodges = 0;
  private heading = 0;
  private turn: number | null = null; // when to comment on the swerve

  constructor(private rng: () => number = Math.random) { this.reset(); }

  // New game.
  reset() {
    this.time = this.quiet = this.adrift = this.well = this.dodges = 0;
    this.ready = { encourage: this.between(ENCOURAGE.first) };
    this.over = this.chasing = this.lost = false;
    this.turn = this.back = null;
  }

  // Called on every frame of play. Everything is timed by the game clock, so pauses do not count.
  update(h: Hunt, cfg: Config): Call | null {
    if (this.over) return null;
    if (h.outcome) {
      this.over = true;
      const moment = h.outcome.kind !== 'catch' ? 'burrow' : h.outcome.dog === 0 ? 'caught' : 'packmate';
      return this.say(moment, true);
    }
    const dt = h.time - this.time;
    this.time = h.time;
    if (searching(h)) return this.search(h, dt);
    // The shout that the rabbit is out is given by the game: here it is only respected.
    if (!this.chasing) {
      this.chasing = true; this.lost = false; this.back = null;
      if (h.search) this.quiet = h.time + PAUSE;
    }
    return this.chase(h, cfg);
  }

  private search(h: Hunt, dt: number): Call | null {
    const s = h.search!, at = s.at[0], under = s.under[0];
    const on = under >= 0 && s.stretches[under].trail !== OLD;
    const here = s.stretches[at.stretch], arrived = here.last && at.i > here.prints.length - 8;
    // You can only lose what you had; not in front of the bramble, nor inside one.
    this.adrift = on || arrived || s.inside[0] || at.t === 0 ? 0 : this.adrift + dt;
    this.well = on && h.time - at.t < 1.5 ? this.well + dt : 0;
    if (!this.lost && this.adrift >= ADRIFT) { this.lost = true; return this.say('lost', false, ALONE); }
    if (this.lost) return this.found(on);
    return this.well >= ENCOURAGE.well ? this.say('encourage') : null;
  }

  private chase(h: Hunt, cfg: Config): Call | null {
    const r = h.rabbit, c = cfg.rabbit;
    const angle = Math.abs(wrapAngle(r.dodgeHeading - this.heading)) * (180 / Math.PI);
    // A good swerve: against you, up close and sharp.
    if (r.dodges > this.dodges && h.distance <= c.dodgeDistance + 1 && angle >= (c.dodgeMin + c.dodgeMax) / 2 && this.rng() < SOMETIMES) this.turn = h.time + REACTION;
    this.dodges = r.dodges;
    this.heading = r.heading;
    if (!this.lost && h.lostFor >= cfg.hunt.warnAfter) { this.lost = true; this.turn = null; return this.say('lost'); }
    if (this.lost) return this.found(h.lostFor === 0);
    if (this.turn === null || h.time < this.turn) return null;
    this.turn = null;
    return this.say('dodge');
  }

  private found(on: boolean): Call | null {
    if (!on) { this.back = null; return null; }
    this.back ??= this.time;
    const call = this.say('recovered');
    if (call || this.time - this.back > PATIENCE) { this.lost = false; this.back = null; }
    return call;
  }

  // What misses its turn is lost: nothing is kept for later, except that the ending silences everything.
  private say(moment: Moment, final = false, pool = [0, 1, 2]): Call | null {
    if (!final && (this.time < this.quiet || this.time < (this.ready[moment] ?? 0))) return null;
    const open = pool.filter((i) => i !== this.last[moment]), variant = open[Math.floor(this.rng() * open.length)];
    this.last[moment] = variant;
    this.quiet = this.time + PAUSE;
    this.ready[moment] = this.time + (moment === 'encourage' ? this.between(ENCOURAGE.next) : REST[moment as keyof typeof REST] ?? 0);
    return { moment, variant, final };
  }

  private between([a, b]: number[]) { return a + this.rng() * (b - a); }
}
