import type { Config } from './config';
import { t } from './i18n';
import type { Hunt } from './sim/hunt';
import { aimedSite, cutAhead, OLD, searching } from './sim/search';

/** A hint only appears if the situation lasts (`after`) and it has not been explained enough times already (`times`). */
export interface Hint { id: string; text: string; after: number; times: number; alert?: boolean }

const SHOW = 3, LEAST = 1.5, REST = 6; // s it shows, s it shows at the very least, and s of peace afterwards
const FAR = 15; // m: any closer and you can already see the packmate

/** Situations in which some help would be welcome right now; most useful first. */
export function hintsFor(h: Hunt, cfg: Config): Hint[] {
  if (h.outcome) return [];
  const me = h.dogs[0], mate = h.dogs[1], s = h.search, out: Hint[] = [];
  if (s && searching(h)) {
    if (s.inside[0]) return [];
    const at = s.at[0], here = s.stretches[at.stretch], under = s.under[0];
    const arrived = here.last && at.i > here.prints.length - 8;
    const aimed = aimedSite(s, me, cfg);
    if (arrived && aimed !== null && aimed === s.rabbitSite) out.push({ id: 'enter', text: t('It’s in there! Jump to go in'), after: 0.3, times: 3 });
    else if (arrived) out.push({ id: 'arrive', text: t('The trail ends at that bramble (!)'), after: 1.5, times: 2 });
    if (under >= 0 && s.stretches[under].trail === OLD) out.push({ id: 'old', text: t('This scent is fading: it’s an old trail'), after: 0.8, times: 2 });
    // Getting past a break without stopping is normal: it is only explained to those left without a trail.
    if (under < 0 && at.i >= here.prints.length - 4 && cutAhead(s, 0, me, h.time, cfg)) {
      const fringe = cfg.search.guide === 'fringe';
      out.push({ id: 'break', text: fringe ? t('It leapt aside: circle wide and look for scent specks') : t('It leapt aside: go where the ring lights up'), after: 2.5, times: 3 });
    }
  } else {
    if (h.lostFor >= cfg.hunt.warnAfter) return [{ id: 'lost', text: t('Losing the trail! {s}', { s: Math.ceil(cfg.hunt.loseAfter - h.lostFor) }), after: 0, times: Infinity, alert: true }];
    // A swerve hides it from you for a moment: nobody needs to guide you.
    if (mate && h.rabbit.running && !h.sees[0] && !h.smells[0] && h.sees[1] && Math.hypot(mate.x - me.x, mate.z - me.z) > FAR) {
      out.push({ id: 'packmate', text: t('Your packmate sees it: run to its barks'), after: 2.5, times: 3 });
    }
  }
  if (me.climb > 0.05) out.push({ id: 'climb', text: t('Obstacle: jump it to keep your speed'), after: 0.25, times: 2 });
  if (me.inStream) out.push({ id: 'stream', text: t('Stream: it slows you down'), after: 0.5, times: 1 });
  return out;
}

/** Decides which one to show: one at a time, with a rest between them and never repeating what has been learnt. */
export class Hints {
  private held = new Map<string, number>();
  private shown = new Map<string, number>(); // times; remembered from one game to the next
  private used = new Set<string>(); // already given in this same situation
  private now: Hint | null = null;
  private age = 0;
  private rest = 0;

  /** New game: the situation is forgotten, not what has been learnt. */
  reset() { this.held.clear(); this.used.clear(); this.now = null; this.rest = 0; }

  update(active: Hint[], dt: number): Hint | null {
    const ids = new Set(active.map((a) => a.id));
    for (const id of [...this.held.keys()]) if (!ids.has(id)) { this.held.delete(id); this.used.delete(id); }
    for (const id of ids) this.held.set(id, (this.held.get(id) ?? 0) + dt);
    this.rest -= dt;

    const alert = active.find((a) => a.alert);
    if (alert) { this.now = null; return alert; }
    if (this.now) {
      this.age += dt;
      if (this.age < (ids.has(this.now.id) ? SHOW : LEAST)) return this.now;
      this.now = null;
      this.rest = REST;
    }
    if (this.rest > 0) return null;
    const next = active.find((a) => !this.used.has(a.id) && this.held.get(a.id)! >= a.after && (this.shown.get(a.id) ?? 0) < a.times);
    if (!next) return null;
    this.used.add(next.id);
    this.shown.set(next.id, (this.shown.get(next.id) ?? 0) + 1);
    this.age = 0;
    return this.now = next;
  }
}
