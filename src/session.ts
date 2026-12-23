import { t } from './i18n';
import type { Hunt } from './sim/hunt';
import { totalScore } from './sim/hunt';
import type { Tracker } from './sim/tracker';

export type CameraMode = 'first' | 'third' | 'fixed';
export interface GameRecord {
  date: string;
  tester: string | null; // null: free play outside a test
  extra: boolean; // played for fun after the 6 compulsory ones
  world: number;
  hunt: number;
  camera: CameraMode;
  touch: boolean;
  outcome: string; // caught-me, caught-rival, burrow or trail
  time: number;
  score: number;
  cause: string;
  dodges: Tracker['dodges'];
  jumps: Tracker['jumps'];
  fps: number;
  answers: Record<string, string>;
  path: number[][];
  search?: SearchRecord; // only in games that start with the search
}

export interface SearchRecord {
  duration: number; // s until someone flushes the rabbit
  first: 'me' | 'rival' | null; // who barks first
  recovered?: number; // trail breaks the player got past
  called?: boolean; // the packmate got to bark standing still
  entries: { t: number; dog: number; site: number; rabbit: boolean }[];
}

const KEY = 'podenco-games';
const LIMIT = 120;

/** Games are only stored in this browser. */
export function readGames(): GameRecord[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') as GameRecord[]; } catch { return []; }
}

function writeGames(games: GameRecord[]) {
  let list = games.slice(-LIMIT);
  // If it does not fit, the oldest trajectories are sacrificed before the games themselves.
  for (let i = 0; i <= list.length; i++) {
    try { localStorage.setItem(KEY, JSON.stringify(list)); return; } catch { list = list.map((g, k) => (k === i ? { ...g, path: [] } : g)); }
  }
}

export const saveGame = (g: GameRecord) => writeGames([...readGames(), g]);
export const clearGames = () => localStorage.removeItem(KEY);
export function answerLast(answers: Record<string, string>) {
  const games = readGames(), last = games[games.length - 1];
  if (last) { Object.assign(last.answers, answers); writeGames(games); }
}

export function makeRecord(h: Hunt, t: Tracker, cause: string, info: Pick<GameRecord, 'tester' | 'extra' | 'camera' | 'touch' | 'fps'>): GameRecord {
  const o = h.outcome!;
  const s = h.search, round = (v: number) => Math.round(v * 10) / 10;
  const search: SearchRecord | undefined = s ? {
    duration: round(s.duration), first: s.found < 0 ? null : s.found === 0 ? 'me' : 'rival', recovered: s.recovered[0], called: s.mark !== null, entries: s.entries,
  } : undefined;
  return {
    search,
    date: new Date().toISOString(), ...info, world: h.world.seed, hunt: h.seed,
    outcome: o.kind === 'catch' ? (o.dog === 0 ? 'caught-me' : 'caught-rival') : o.kind,
    time: round(h.time - (s?.duration ?? 0)), score: totalScore(h), cause,
    dodges: t.dodges, jumps: t.jumps, answers: {}, path: t.path,
  };
}

/** Six starts: the same three with each camera, alternating which goes first between testers. */
export class TestPlan {
  readonly tester: string;
  readonly order: { camera: CameraMode; hunt: number }[];
  step = 0;

  constructor() {
    const testers = new Set(readGames().map((g) => g.tester).filter(Boolean)).size;
    this.tester = `T${testers + 1}-${Date.now().toString(36).slice(-4)}`;
    const cameras: CameraMode[] = testers % 2 ? ['third', 'first'] : ['first', 'third'];
    this.order = cameras.flatMap((camera) => [11, 12, 13].map((hunt) => ({ camera, hunt })));
  }
  get done() { return this.step >= this.order.length; }
  get current() { return this.order[this.step]; }
  get lastWithCamera() { return this.step % 3 === 2; }
}

export function summarize(games: GameRecord[]) {
  const pct = (n: number, of: number) => (of ? t('{n}%', { n: Math.round((100 * n) / of) }) : '–');
  const count = (list: GameRecord[], f: (g: GameRecord) => boolean) => list.filter(f).length;
  const rows: [string, string][] = [[t('Games'), String(games.length)]];
  rows.push([t('Your catches'), pct(count(games, (g) => g.outcome === 'caught-me'), games.length)]);
  rows.push([t('Rival catches'), pct(count(games, (g) => g.outcome === 'caught-rival'), games.length)]);
  rows.push([t('Rabbit escapes'), pct(count(games, (g) => !g.outcome.startsWith('catch')), games.length)]);
  for (const [value, label] of [['follow', t('You say you follow')], ['cut', t('You say you cut across')], ['both', t('You say you do both')]]) {
    const list = games.filter((g) => g.answers.style === value);
    if (list.length) rows.push([label, `${list.length} · ${t('catches')} ${pct(count(list, (g) => g.outcome === 'caught-me'), list.length)}`]);
  }
  for (const [camera, label] of [['first', t('Camera: eyes')], ['third', t('Camera: behind')], ['fixed', t('Camera: fixed')]]) {
    const list = games.filter((g) => g.camera === camera), sick = list.filter((g) => g.answers.sick && g.answers.sick !== 'no').length;
    if (list.length) rows.push([label, `${list.length} · ${t('catches')} ${pct(count(list, (g) => g.outcome === 'caught-me'), list.length)}${sick ? ` · ${t('sick')} ${sick}` : ''}`]);
  }
  const searches = games.filter((g) => g.search);
  if (searches.length) {
    const mine = searches.flatMap((g) => g.search!.entries.filter((e) => e.dog === 0));
    rows.push([t('Average search'), `${Math.round(searches.reduce((sum, g) => sum + g.search!.duration, 0) / searches.length)} s`]);
    rows.push([t('You barked first'), pct(count(searches, (g) => g.search!.first === 'me'), searches.length)]);
    rows.push([t('Right brambles'), t('{share} of {n}', { share: pct(mine.filter((e) => e.rabbit).length, mine.length), n: mine.length })]);
  }
  const extra = count(games, (g) => g.extra);
  if (games.some((g) => g.tester)) rows.push([t('Extra after the test'), String(extra)]);
  return rows;
}
