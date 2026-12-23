import { painted } from './render/style';
import * as THREE from 'three';
import './style.css';
import { BarkAudio } from './audio';
import { Calls, LINES, type Call } from './calls';
import { config } from './config';
import { Warmth } from './warmth';
import { Hints, hintsFor } from './hints';
import { t } from './i18n';
import { Input, steerTowards } from './input';
import { Lessons, type Lesson } from './lessons';
import { ChaseCamera } from './render/chaseCamera';
import { Quality } from './render/quality';
import { DogModel } from './render/dogModel';
import { buildStream } from './render/painted/water';
import { buildSky } from './render/painted/sky';
import { shared, SUN } from './render/painted/style';
import { PaintedRabbit } from './render/painted/rabbit';
import { buildScrubland } from './render/painted/scrubland';
import { PaintedDog } from './render/painted/dog';
import { inView } from './render/painted/mesh';
import { Spray } from './render/painted/splashes';
import { RabbitModel } from './render/rabbitModel';
import { buildScenery, hole, nearFade } from './render/scenery';
import { SearchView } from './render/searchView';
import { TrailView } from './render/trailView';
import { answerLast, clearGames, makeRecord, readGames, saveGame, summarize, TestPlan, type CameraMode } from './session';
import { jumpAhead } from './sim/bots';
import { STEP, type DogInput, type DogState } from './sim/dog';
import { createHunt, explain, stepHunt, totalScore, type Hunt } from './sim/hunt';
import { searching } from './sim/search';
import { createFullRival } from './sim/searchBots';
import { Tracker } from './sim/tracker';
import { World } from './sim/world';
import { Stage } from './stage';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const query = new URLSearchParams(location.search);
const isTouch = matchMedia('(pointer: coarse)').matches || query.has('touch');
document.body.classList.toggle('is-touch', isTouch);
const debug = query.has('debug'); // settings, fps, map and hunt numbers, and test mode
document.body.classList.toggle('debug', debug);

// --- Sound ------------------------------------------------------------------
// First of all, so the music is ready before the dogs and no tap made while they load is lost.
const audio = new BarkAudio(config.sound);
const warmth = query.get('music') === 'adaptive' ? new Warmth() : null; // music on trial
let audioOn = false; // there has been a tap: it may play on returning to the tab
if (warmth) audio.adapt();
void audio.preload();
// Title music usually cannot play until the page is touched: any tap or key will do.
for (const type of ['click', 'touchend', 'keydown', 'mousedown']) document.addEventListener(type, () => { audio.unlock(); audioOn = true; }, { capture: true });
if (!document.hidden) { audio.unlock(); audioOn = true; } // some browsers already allow sound; if not, it waits for the first tap
const overture = setInterval(() => { audio.score('cover', 0); $('song').textContent = audio.song; }, 50); // the title song does not wait for the dogs: until the loop starts, this drives it

// --- Loading screen ----------------------------------------------------------
// It covers the scene while it is built, and its tap is the one browsers ask for before letting music play.
let ready = false, tapped = false;
const welcome = $('welcome');
function enter() {
  tapped = true;
  if (!ready || welcome.classList.contains('gone')) return; // a tap made while loading counts as soon as it ends
  welcome.classList.add('gone');
  $('start').inert = $('player').inert = false;
}
welcome.addEventListener('click', enter);
addEventListener('keydown', (e) => {
  if (welcome.classList.contains('gone') || e.metaKey || e.ctrlKey || e.altKey) return;
  e.stopImmediatePropagation(); // the menu behind must not answer to it
  audio.unlock(); audioOn = true;
  enter();
}, { capture: true });
/** Everything is in place and the first frame drawn. If nobody wants music, no tap is needed; nor if it is already playing, which `frame` checks, as sound may take a moment to resume. */
function arrive() {
  ready = true;
  $('welcome-text').textContent = isTouch ? t('Tap to start') : t('Click or press any key');
  welcome.classList.add('ready');
  if (tapped || audio.muted) enter();
}

// --- Scene ------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ canvas: $<HTMLCanvasElement>('game'), antialias: !isTouch, stencil: painted, powerPreference: 'high-performance' });
const scene = new THREE.Scene();
const haze = new THREE.Color(painted ? 0xb9bda8 : 0xd9cfb4);
if (painted) { renderer.outputColorSpace = THREE.LinearSRGBColorSpace; scene.add(buildSky()); } // the colours are already chosen for the screen
else scene.background = haze;
const fog = scene.fog = new THREE.Fog(haze, config.render.fogNear, config.render.fogFar);
if (query.has('original')) config.camera.calm = false; // the previous camera, for comparison
if (query.get('prints') === 'no') config.search.prints = false; // with the scent ring only
if (query.get('ring') === 'no') config.search.ring = 0; // the fringe alone
if (query.get('guide') === 'ring') config.search.guide = 'ring'; // the ring tells the side, without specks
scene.add(new THREE.HemisphereLight(0xe9f0ff, 0x8a6b42, 1.7));
const sun = new THREE.DirectionalLight(0xffe2b0, 2.4);
sun.position.set(-40, 50, 25);
if (painted) sun.position.copy(SUN).setY(0.7); // a little higher than the sun in the sky: the dogs are not left backlit
scene.add(sun);

const chase = new ChaseCamera();
// Tan player; white rival with dark patches, so they are not confused.
const simpleDogs = () => [new DogModel(), new DogModel(0xe9dfca, 0x7a4a2a)];
/** The dogs' file travels while the rabbit, the hunter and the brambles are being modelled. */
const arriving: Promise<Pick<DogModel, 'root' | 'shadow' | 'update'>[]> = painted
  ? Promise.all([PaintedDog.load('tan'), PaintedDog.load('patched')]).catch((e) => { console.error('Could not load the painted dog', e); return simpleDogs(); })
  : Promise.resolve(simpleDogs());
const rabbitModel = painted ? new PaintedRabbit() : new RabbitModel();
const spray = painted ? new Spray(2) : null;
if (spray) scene.add(spray.mesh);
const trailView = new TrailView();
const searchView = new SearchView();
scene.add(searchView.root);
const models = await arriving;
scene.add(rabbitModel.root, rabbitModel.shadow, trailView.mesh);
for (const m of models) scene.add(m.root, m.shadow);
const input = new Input($('pad'), $('knob'), $('jump'));
const bench = query.has('bench'); // performance test
const quality = new Quality(bench ? 0 : query.has('detail') ? Number(query.get('detail')) : null); // ?detail=0, 1 or 2 locks it
// The detail this phone coped with last time: that way it does not drop again mid-game.
try { if (quality.fixed === null) quality.level = Math.min(2, Number(localStorage.getItem('podenco-detail')) || 0); } catch { /* private browsing */ }

// --- Game -------------------------------------------------------------------
let world: World;
let scenery: THREE.Group | undefined;
let scrubland: ReturnType<typeof buildScrubland> | null = null;
let hunt: Hunt;
let tracker: Tracker;
let rival: ReturnType<typeof createFullRival>;
let announced = 0;
let prev: DogState[] = [];
let prevRabbit = { x: 0, z: 0 };
let heard: number[] = [];
let recovered = 0, onTrail = 0; // breaks already announced and last time the trail was stepped on
const hints = new Hints();
const calls = new Calls();
/** The controls this person has already mastered, from one visit to the next. */
function savedLessons() { try { return new Set<Lesson>(JSON.parse(localStorage.getItem('podenco-learned') ?? '[]')); } catch { return new Set<Lesson>(); } }
let lessons = new Lessons(savedLessons());
let rivalBarkAt = -9;
let shownScore = { dodges: 0, approaches: 0 };
let running = false;
let phase: 'search' | 'catch' | null = null; // the one already announced
let endedFor = 0;
let playedFrames = 0, playedTime = 0;
let plan: TestPlan | null = null;
/** Title screen or introduction; null once play begins. It does not come back when another game starts. */
let stage: Stage | null = null;
let autopilot: ((h: Hunt, cfg: typeof config) => DogInput) | null = null, straight = query.has('chase'); // straight to the chase, with no search
let tester: string | null = null; // stays on after the 6, to count the extra ones

/** The same start repeats where the rabbit is and its escape plan. */
function startHunt(seed: number) {
  // The chase test still starts straight in the chase, like ?chase.
  audio.hush();
  hunt = createHunt(world, seed, config, 1, config.search.enabled && !testing() && !straight);
  tracker = new Tracker();
  rival = createFullRival(seed, config);
  announced = recovered = onTrail = 0;
  hints.reset();
  calls.reset();
  warmth?.reset();
  $('call').hidden = true;
  document.body.classList.toggle('searching', searching(hunt));
  prev = hunt.dogs.map((d) => ({ ...d }));
  prevRabbit = { x: hunt.rabbit.x, z: hunt.rabbit.z };
  heard = hunt.dogs.map(() => 0);
  rivalBarkAt = -9;
  phase = null;
  lessons.restart();
  shownScore = { dodges: 0, approaches: 0 };
  endedFor = 0; playedFrames = 0; playedTime = 0;
  $('end').hidden = true;
  $('score').textContent = '0';
  $('popups').replaceChildren();
  chase.reset();
  input.clear();
  $('hunt').textContent = plan && !plan.done ? t('Test {n}/6', { n: plan.step + 1 }) : t('Hunt {n}', { n: seed });
}

/** Draws everything once, even what is not visible yet, so nothing has to be prepared mid-run. */
function warmUp() {
  const hidden: THREE.Object3D[] = [], culled: THREE.Object3D[] = [], empty: THREE.InstancedMesh[] = [];
  scene.traverse((o) => {
    if (!o.visible) { o.visible = true; hidden.push(o); }
    if (o.frustumCulled) { o.frustumCulled = false; culled.push(o); } // what is behind the camera too
    if (o instanceof THREE.InstancedMesh && o.count === 0) { o.count = 1; empty.push(o); }
  });
  renderer.render(scene, chase.camera);
  for (const o of hidden) o.visible = false;
  for (const o of culled) o.frustumCulled = true;
  for (const m of empty) m.count = 0;
}

function load(seed: number, huntSeed = 1) {
  const spent = new Set<THREE.Material>();
  scrubland?.dispose();
  scenery?.traverse((o) => {
    if (o instanceof THREE.Mesh) { o.geometry.dispose(); spent.add(o.material as THREE.Material); }
    if (o instanceof THREE.InstancedMesh) o.dispose();
  });
  if (scenery) scene.remove(scenery);
  world = new World(seed);
  if (painted) {
    scrubland = buildScrubland(world);
    scenery = new THREE.Group().add(scrubland.group, buildStream(world));
  } else scenery = buildScenery(world);
  scene.add(scenery);
  warmUp();
  for (const m of spent) m.dispose(); // after drawing the new ones: that way they share the compiled shaders
  startHunt(huntSeed);
  if (stage) stage = new Stage(world, hunt.dogs);
}

/** Fixed camera: the thumb points in a direction on screen instead of turning the dog. */
const aiming = () => config.camera.mode === 'fixed';

function setCamera(mode: CameraMode) {
  config.camera.mode = mode;
  chase.reset();
  input.directional = aiming();
  input.clear();
  $('camera').textContent = { first: t('Dog’s eyes'), third: t('Behind the dog'), fixed: t('From above') }[mode];
  document.body.classList.toggle('aiming', aiming());
}

// During the test, camera and start are fixed.
const testing = () => plan !== null && !plan.done;
const toggleCamera = () => { if (!testing()) {
  setCamera(({ third: 'fixed', fixed: 'first', first: 'third' } as const)[config.camera.mode]);
  try { localStorage.setItem('podenco-camera', config.camera.mode); } catch { /* no memory: it is chosen every time */ }
} };
const MAPS = 99, STARTS = 999;
/** A random number from 1 to max, different from the current one so the change always shows. */
function another(max: number, current = 0) {
  const n = 1 + Math.floor(Math.random() * (current ? max - 1 : max));
  return current && n >= current ? n + 1 : n;
}
const newGame = () => { if (!testing()) load(another(MAPS, world.seed), another(STARTS, hunt.seed)); };
const nextHunt = () => { if (!testing()) startHunt(another(STARTS, hunt.seed)); };
const repeatHunt = () => { if (!testing()) startHunt(hunt.seed); };

function startPlanStep() {
  document.body.classList.toggle('testing', testing());
  if (!plan || plan.done) return;
  setCamera(plan.current.camera);
  if (world.seed !== 1) load(1, plan.current.hunt); else startHunt(plan.current.hunt);
}

// --- Ending and questions ----------------------------------------------------
interface Question { id: string; text: string; options: [string, string][] }
const WHY_LOST: Question = { id: 'why', text: t('Why did you lose?'), options: [['dodge', t('I overshot a dodge')], ['stamina', t('Out of stamina')], ['obstacles', t('Obstacles')], ['sight', t('I lost sight of it')], ['rival', t('The other dog got there first')], ['unknown', t('I don’t know')]] };
const STYLE: Question = { id: 'style', text: t('How did you chase it?'), options: [['follow', t('Following it')], ['cut', t('Cutting across')], ['both', t('Both')], ['unknown', t('I don’t know')]] };
const UNWANTED: Question = { id: 'control', text: t('How many turns or bumps were unintended?'), options: [['0', t('None')], ['1', t('One')], ['2', t('Two')], ['3+', t('Three or more')]] };
const SICK: Question = { id: 'sick', text: t('Did this camera make you feel sick?'), options: [['no', 'No'], ['little', t('A little')], ['yes', t('Yes')]] };

const mine = () => hunt.outcome?.kind === 'catch' && hunt.outcome.dog === 0;

function finish() {
  audio.finale(mine());
  const { cause } = explain(hunt);
  saveGame(makeRecord(hunt, tracker, cause, {
    tester, extra: tester !== null && !testing(), camera: config.camera.mode, touch: isTouch,
    fps: Math.round(playedFrames / Math.max(0.1, playedTime)),
  }));
  if (!testing()) { showResult(); return; }
  const questions = [...(mine() ? [] : [WHY_LOST]), STYLE, UNWANTED, ...(plan!.lastWithCamera ? [SICK] : [])];
  const ask = () => {
    const q = questions.shift();
    if (!q) { plan!.step++; showResult(); return; }
    showBox(mine() ? t('You got it!') : t('The hunt is over'), q.text, q.options.map(([value, label]) => ({ label, run: () => { answerLast({ [q.id]: value }); ask(); } })));
  };
  ask();
}

function showResult() {
  const o = hunt.outcome!, { text } = explain(hunt), s = hunt.score;
  const title = o.kind === 'catch' ? (o.dog === 0 ? t('You got it!') : t('Your packmate caught it')) : o.kind === 'burrow' ? t('It reached its burrow') : t('Trail lost');
  const chaseTime = hunt.time - (hunt.search?.duration ?? 0);
  const story = mine() ? (hunt.rabbit.dodges === 1 ? t('Caught in {s} s, after 1 dodge.', { s: Math.round(chaseTime) }) : t('Caught in {s} s, after {n} dodges.', { s: Math.round(chaseTime), n: hunt.rabbit.dodges }))
    : o.kind === 'trail' ? `${t('You both went {s} s without seeing it or crossing its scent.', { s: config.hunt.loseAfter })} ${text}` : text;
  const points = t('{total} points: catch {catch}, dodges {dodges}, closing in {near}.', { total: totalScore(hunt), catch: s.capture, dodges: s.dodges, near: s.approaches });
  if (testing()) { showBox(title, story, [{ label: t('Next'), main: true, run: startPlanStep }], points); return; }
  const ended = plan !== null;
  if (ended) { plan = null; startPlanStep(); }
  showBox(title, ended ? `${story} ${t('Test finished: keep playing only if you feel like it.')}` : story, [
    { label: t('Retry'), run: repeatHunt }, { label: t('New game'), main: true, run: newGame },
  ], points);
}

function showBox(title: string, text: string, buttons: { label: string; main?: boolean; run(): void }[], points = '') {
  $('end-title').textContent = title;
  $('end-text').textContent = text;
  $('end-points').textContent = points;
  $('end-buttons').replaceChildren(...buttons.map((b) => {
    const el = document.createElement('button');
    el.textContent = b.label;
    el.classList.toggle('main', !!b.main);
    el.addEventListener('click', b.run);
    return el;
  }));
  $('end').hidden = false;
}

// --- Summary and data ---------------------------------------------------------
function showSummary() {
  setRunning(false);
  $('summary-rows').replaceChildren(...summarize(readGames()).flatMap(([k, v]) => {
    const dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent = k; dd.textContent = v;
    return [dt, dd];
  }));
  $('summary').hidden = false;
}
function exportGames() {
  const url = URL.createObjectURL(new Blob([JSON.stringify(readGames())], { type: 'application/json' }));
  Object.assign(document.createElement('a'), { href: url, download: `podenco-${new Date().toISOString().slice(0, 10)}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
// Loaded only with ?debug: lil-gui stays out of what everyone else downloads.
if (debug) (await import('./panel')).buildPanel({
  summary: showSummary, exportGames, restart: repeatHunt,
  clear: () => { if (confirm(t('Delete all {n} saved games? This cannot be undone.', { n: readGames().length }))) clearGames(); },
});
$('summary-close').addEventListener('click', () => { $('summary').hidden = true; });

// --- General controls -----------------------------------------------------------
function setRunning(on: boolean) {
  running = on;
  document.body.classList.toggle('paused', !on);
  input.clear();
  if (!on) { audio.speech.stop(); $('call').hidden = true; } // nobody speaks while paused
  $('start').hidden = on;
  if (on) document.body.classList.add('started');
  else { $('play').textContent = t('Resume'); lessonBox.hidden = true; }
}
async function play() {
  audio.unlock();
  audioOn = true;
  if (stage && !stage.playing) {
    if (testing() || !config.search.enabled || query.has('chase') || query.get('intro') === 'no') endStage();
    else { fade(); stage.start(); }
  }
  setRunning(true);
  if (!isTouch) return;
  // Android allows full screen and rotates on its own; the iPhone simply ignores it.
  try {
    await document.documentElement.requestFullscreen();
    await (screen.orientation as unknown as { lock(o: string): Promise<void> }).lock('landscape');
  } catch { /* it plays the same without full screen */ }
}
$('play').addEventListener('click', play);
$('test').addEventListener('click', () => { plan = new TestPlan(); tester = plan.tester; startPlanStep(); void play(); });
$('camera').addEventListener('click', toggleCamera);
// The top buttons only show while paused: those that change the game also start it.
const resume = (change: () => void) => () => { change(); if (document.body.classList.contains('started')) void play(); };
$('pause').addEventListener('click', () => setRunning(false));
$('song-prev').addEventListener('click', () => audio.skip(-1));
$('song-next').addEventListener('click', () => audio.skip(1));
$('seed').addEventListener('click', resume(newGame));
$('hunt').addEventListener('click', resume(nextHunt));
$('restart').addEventListener('click', resume(repeatHunt));
const showSound = () => { $('sound').textContent = audio.muted ? t('Off') : t('On'); };
$('sound').addEventListener('click', () => {
  audio.setMuted(!audio.muted);
  showSound();
  try { localStorage.setItem('podenco-muted', audio.muted ? '1' : ''); } catch { /* private browsing */ }
});
try { if (localStorage.getItem('podenco-muted')) audio.setMuted(true); } catch { /* private browsing */ }
showSound();

// --- Settings --------------------------------------------------------------------
const showRelearn = () => { const all = !lessons.learned.size; $('relearn').textContent = all ? t('Ready') : t('Turn on'); $<HTMLButtonElement>('relearn').disabled = all; };
function openSettings(open: boolean) {
  $('settings').hidden = !open;
  $('start').inert = open;
  showRelearn();
}
$('options').addEventListener('click', () => openSettings(true));
$('settings-close').addEventListener('click', () => openSettings(false));
$('relearn').addEventListener('click', () => { lessons = new Lessons(new Set()); rememberLessons(); showRelearn(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { audio.rest(); if (running) setRunning(false); } else if (audioOn) audio.unlock(); });
addEventListener('keydown', (e) => {
  if (e.repeat || e.target instanceof HTMLInputElement) return;
  if (!$('settings').hidden) { if (e.code === 'Escape') openSettings(false); return; }
  if (stage) {
    // During the introduction any of these keys skips it; on the title screen they only start the game.
    if (stage.playing && running) { if (['Space', 'Enter', 'Escape'].includes(e.code)) { e.preventDefault(); skipIntro(); } return; }
    if (e.code !== 'Enter') return;
  }
  if (e.code === 'KeyC') toggleCamera();
  if (e.code === 'KeyR') repeatHunt();
  if (e.code === 'KeyN') { if (debug) nextHunt(); else newGame(); }
  if (e.code === 'KeyM' && debug) newGame();
  if (e.code === 'Escape' && running) setRunning(false);
  if (e.code === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
    e.preventDefault();
    if (!running) void play(); else if (!$('end').hidden) newGame();
  }
});
document.addEventListener('click', (e) => { if ((e.target as Element).closest('button, summary')) audio.tap(); }, { capture: true });
document.querySelectorAll('button').forEach((b) => b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && !b.disabled) audio.graze(); }));
// Buttons must not keep the focus: the space bar would press them instead of jumping.
document.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => b.blur()));

function resize() {
  const limit = isTouch ? config.render.maxPixelRatioTouch : config.render.maxPixelRatioDesktop;
  renderer.setPixelRatio(Math.min(devicePixelRatio, quality.level ? quality.now.ratio : limit));
  renderer.setSize(innerWidth, innerHeight, false);
  chase.camera.aspect = innerWidth / innerHeight;
  chase.camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

// No page zoom. The iPhone ignores the `user-scalable=no` in index.html, and two thumbs playing look like a pinch.
const block = (e: Event) => { if (e.cancelable) e.preventDefault(); };
for (const type of ['gesturestart', 'gesturechange', 'gestureend', 'dblclick']) document.addEventListener(type, block, { passive: false });
document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) block(e); }, { passive: false });
document.addEventListener('wheel', (e) => { if (e.ctrlKey) block(e); }, { passive: false }); // pinch on the trackpad

// --- On-screen signals ---------------------------------------------------------
const status = $('status'), marker = $('marker'), breathBar = $('breath-fill'), breathBox = $('breath');
const spot = new THREE.Vector3();

function popup(text: string) {
  for (const old of [...$('popups').children]) if (old.textContent === text) old.remove(); // the same notice does not stack
  const el = document.createElement('span');
  el.textContent = text;
  el.addEventListener('animationend', () => el.remove());
  $('popups').append(el);
  while ($('popups').children.length > 3) $('popups').firstChild!.remove();
}

function updateScore() {
  const { dodges, approaches } = hunt.score;
  if (dodges > shownScore.dodges) audio.chime();
  if (dodges > shownScore.dodges) popup(t('+{n} dodge', { n: dodges - shownScore.dodges }));
  if (dodges !== shownScore.dodges || approaches !== shownScore.approaches) $('score').textContent = String(totalScore(hunt));
  shownScore = { dodges, approaches };
}

/** What the hunter shouts mid-game, from wherever they are, with its subtitle. */
function shout({ moment, variant, final }: Call) {
  const take = `${moment}-${variant + 1}`, el = $('call');
  // At the end they may be a hundred metres away with music on top: they are heard closer.
  audio.shout(take, searchView.mouth, final ? 90 : 55, final ? 0.25 : 0.4);
  el.textContent = LINES[moment][variant];
  el.style.animationDuration = `${Math.max(2.4, audio.speech.length(take) + 1)}s`;
  el.hidden = true; void el.offsetWidth; el.hidden = false;
}
$('call').addEventListener('animationend', () => { $('call').hidden = true; });

/** Each new bark sounds where the dog is; the rival's also lights up the marker. */
function playBarks() {
  hunt.dogs.forEach((d, i) => {
    if (hunt.barks[i] === heard[i]) return;
    heard[i] = hunt.barks[i];
    audio.bark(d.x, d.y + 0.6, d.z, i === 0);
    if (i > 0) { rivalBarkAt = hunt.time; marker.classList.remove('pulse'); void marker.offsetWidth; marker.classList.add('pulse'); }
  });
}

/** Marker for whoever barks: at the edge if off screen, and above the dog if it is far away, among bushes and haze. */
function updateMarker() {
  const d = hunt.dogs[1], cam = chase.camera;
  spot.set(d.x, d.y + 0.5, d.z).applyMatrix4(cam.matrixWorldInverse);
  const behind = spot.z > 0, sideX = spot.x;
  spot.applyMatrix4(cam.projectionMatrix);
  const visible = !behind && Math.abs(spot.x) < 0.95 && Math.abs(spot.y) < 0.95;
  const away = Math.hypot(d.x - hunt.dogs[0].x, d.z - hunt.dogs[0].z);
  const show = running && !hunt.outcome && away > (visible ? 20 : 5) && hunt.time - rivalBarkAt < 1.3;
  marker.hidden = !show;
  if (!show) return;
  // At the edge on the side to turn towards, above the controls.
  marker.classList.toggle('over', visible);
  marker.style.left = visible ? `${Math.max(12, Math.min(88, 50 + spot.x * 50))}%` : '';
  marker.classList.toggle('right', !visible && sideX > 0);
  marker.style.top = `${behind ? 50 : 50 - Math.max(0, Math.min(visible ? 0.34 : 0.5, spot.y)) * 50}%`;
  marker.querySelector('b')!.textContent = `${Math.round(away)} m`;
}

const jumpLabel = $('jump').querySelector('span')!;

/** One-off notices: empty brambles and the moment the rabbit comes out. */
function announce() {
  const s = hunt.search;
  if (!s) return;
  for (; announced < s.entries.length; announced++) {
    const e = s.entries[announced];
    if (!s.searched[e.site] && searching(hunt)) return; // still in the air
    if (!e.rabbit && e.dog === 0) popup(t('Empty'));
  }
  if (s.recovered[0] > recovered) {
    recovered = s.recovered[0];
    if (searching(hunt) && s.at[0].t - onTrail > 2.5) { popup(t('Trail found!')); audio.chime(); } // if you had not lost it, it is superfluous
  }
  onTrail = s.at[0].t;
}

$('banner').addEventListener('animationend', () => { $('banner').hidden = true; document.body.classList.remove('announcing'); });

/** Large banner at the start of each phase; then the goal stays at the top, small. */
function updatePhase() {
  $('goal').hidden = !!hunt.outcome;
  if (hunt.outcome) { $('banner').hidden = true; document.body.classList.remove('announcing'); }
  const now = searching(hunt) ? 'search' : 'catch';
  if (!running || stage || hunt.outcome || now === phase) return;
  phase = now;
  const chasing = now === 'catch', by = hunt.search?.found;
  document.body.classList.toggle('chasing', chasing);
  $('phase').textContent = chasing ? t('Catch the rabbit') : t('Find the rabbit');
  const el = $('banner');
  el.querySelector('b')!.textContent = chasing ? t('Catch it!') : t('Find the rabbit');
  el.querySelector('span')!.textContent = !chasing ? t('Follow its tracks to the bramble') : by === undefined ? t('Before it reaches its burrow') : by === 0 ? t('You flushed the rabbit!') : t('Your packmate flushed it: run to its barks');
  el.hidden = true; void el.offsetWidth; el.hidden = false; // restarts the animation
  document.body.classList.add('announcing');
  if (chasing && by !== undefined) { $('call').hidden = true; audio.shout('4', searchView.mouth); }
  $('popups').replaceChildren(); // hidden, they would come back later
}

function updateSearchHud() {
  const looking = searching(hunt) && !hunt.outcome;
  document.body.classList.toggle('searching', looking);
  const aim = looking && searchView.aiming;
  jumpLabel.textContent = aim ? t('Go in') : t('Jump');
  $('jump').classList.toggle('enter', aim);
}

function updateStatus(dog: DogState, dt: number) {
  const hint = running && !stage ? hints.update(hintsFor(hunt, config), dt) : null;
  status.classList.toggle('alert', !!hint?.alert);
  status.textContent = hint?.text ?? '';
  breathBar.style.transform = `scaleX(${dog.breath / config.breath.max})`;
  breathBox.classList.toggle('low', dog.exhausted || dog.breath < config.breath.jumpCost);
}

// --- Loop ----------------------------------------------------------------------
let last = performance.now(), pending = 0, frames = 0, worst = 0, since = last;

function frame(now: number) {
  const elapsed = (now - last) / 1000;
  last = now;
  draw(Math.min(0.1, elapsed));
  if (ready && !tapped && audio.allowed) enter();
  if (running && !hunt.outcome) { playedFrames++; playedTime += elapsed; }
  frames++;
  worst = Math.max(worst, elapsed * 1000);
  if (now - since >= 1000) {
    const { calls, triangles } = renderer.info.render;
    const fps = Math.round((frames * 1000) / (now - since));
    if (debug && (running || !document.body.classList.contains('started'))) $('fps').textContent = `${fps} fps${isTouch ? '' : t(' · worst {ms} ms · {calls} draws · {k}k triangles', { ms: Math.round(worst), calls, k: Math.round(triangles / 1000) })}${painted ? t(' · detail {n}', { n: quality.level }) : ''}`;
    if (painted && running && !hunt.outcome && quality.second(fps)) {
      resize();
      try { localStorage.setItem('podenco-detail', String(quality.level)); } catch { /* private browsing */ }
    }
    frames = 0; worst = 0; since = now;
  }
}

/** A short fade from black hides the jump from one shot to another. */
function fade() { const el = $('fade'); el.className = ''; void el.offsetWidth; el.className = 'on'; }

function endStage() {
  stage = null;
  searchView.staged = null;
  searchView.thickets = [];
  prev = hunt.dogs.map((d) => ({ ...d }));
  pending = 0;
  chase.reset();
  input.clear();
  chase.camera.clearViewOffset();
  document.body.classList.remove('cover', 'cine');
  $('cine').hidden = true;
}
/** A tap at the start may still be the one on "Play". */
function skipIntro() { if (stage?.playing && stage.time > 0.5) { fade(); audio.speech.stop(); endStage(); } }
$('skip').textContent = isTouch ? t('Tap to skip') : t('Space to skip');
$('cine').addEventListener('pointerdown', skipIntro);

/** Advances the title screen or introduction, if any, and shows the text of what the hunter says. */
function runStage(dt: number) {
  if (!stage) return;
  if (running || !stage.playing) stage.time += dt;
  if (stage.done) { if (config.camera.mode === 'first') fade(); endStage(); return; }
  searchView.staged = stage.hunter();
  searchView.thickets = stage.playing ? [] : stage.thickets;
  document.body.classList.toggle('cover', !stage.playing);
  document.body.classList.toggle('cine', stage.playing);
  $('cine').hidden = !stage.playing || !running;
  const bars = stage.bars(innerHeight);
  $('cine').style.setProperty('--top', `${bars.top * 100}%`);
  $('cine').style.setProperty('--bottom', `${bars.bottom * 100}%`);
  const line = stage.line, text = line?.text ?? '';
  if ($('line').textContent !== text) $('line').textContent = text;
  if (line && running) audio.speech.say(line.take, stage.time - line.from); else if (!running) audio.speech.stop();
}

// --- Learning the controls by playing -------------------------------------------------
const lessonBox = $('lesson');
/** With touch one sentence is enough; with the keyboard, the keys are drawn. */
function lessonText(l: Lesson): [keys: string[], text: string] {
  if (isTouch) return [[], { run: aiming() ? t('Slide your thumb to where you want to run') : t('Slide your thumb up to run'), turn: t('Slide it sideways to turn'), sprint: t('Push out to the big circle to sprint: it uses stamina'), jump: searchView.aiming ? t('Tap to go into the bramble') : t('Tap to jump') }[l]];
  return ({ run: [aiming() ? ['W', 'A', 'S', 'D'] : ['W'], t('Run')], turn: [['A', 'D'], t('Turn')], sprint: [[t('Shift'), 'W'], t('Sprint: it uses stamina')], jump: [[t('Space')], searchView.aiming ? t('Go into the bramble') : t('Jump')] } as Record<Lesson, [string[], string]>)[l];
}
function rememberLessons() { try { localStorage.setItem('podenco-learned', JSON.stringify([...lessons.learned])); } catch { /* private browsing */ } }

let jumpsSeen = 0, praise = 0;
function teach(dt: number) {
  const d = hunt.dogs[0], on = running && !stage && !hunt.outcome && !testing();
  if (on) {
    const news = lessons.update({
      running: d.speed > 3, turning: Math.abs(d.turnRate) > 0.5 && d.speed > 1, sprinting: d.effort > 0.2, jumped: d.jumps > jumpsSeen,
      canJump: searchView.aiming || (d.speed > 4 && jumpAhead(hunt, d, config)), searching: searching(hunt), turns: !aiming(),
    }, dt);
    if (news.length) rememberLessons();
    if (news.some((l) => lessonBox.dataset.lesson === l)) praise = 0.7;
  }
  jumpsSeen = d.jumps;
  praise = Math.max(0, praise - dt);
  lessonBox.classList.toggle('done', praise > 0);
  if (praise > 0) return; // green for a moment: that was it
  const l = on ? lessons.current : null;
  lessonBox.hidden = !l;
  $('knob').classList.toggle('teach', !!l && l !== 'jump');
  $('jump').classList.toggle('teach', l === 'jump');
  if (!l) { delete lessonBox.dataset.lesson; return; }
  const [keys, text] = lessonText(l), key = `${l}|${text}`;
  if (lessonBox.dataset.key === key && lessonBox.dataset.lesson === l) return;
  lessonBox.dataset.key = key; lessonBox.dataset.lesson = l;
  lessonBox.replaceChildren(...keys.map((k) => Object.assign(document.createElement('kbd'), { textContent: k })), text);
}
/** The first time, the game waits for the player to move: the packmate does not get away while they read. */
const waiting = (order: { turn: number; pace: number; jump: boolean }) => !autopilot && !lessons.learned.has('run') && !testing() && hunt.time === 0 && !order.pace && !order.turn && !order.jump;

/** With the fixed camera the thumb points where to go; with the others, it turns the dog. */
function command() {
  if (autopilot) return autopilot(hunt, config);
  const d = hunt.dogs[0];
  return aiming() ? steerTowards(input.aim(d.airborne), d, world, chase.facing, config.dog.radius) : input.read(d.airborne);
}

/** What the painted scrubland needs to know each frame: time, camera and where the animals are passing. */
function paintScrubland(dt: number) {
  const hero = models[0].root.position, r = rabbitModel.root;
  shared.uTime.value += dt;
  shared.uNear.value = nearFade.value;
  shared.uGap.value = aiming() && !stage ? 1.5 : 0.55;
  if (config.camera.mode === 'first' && !stage) shared.uFocus.value.set(0, -1000, 0); else shared.uFocus.value.set(hero.x, hero.y + 0.3, hero.z);
  models.forEach((m, i) => shared.uDogs.value[i].copy(m.root.position));
  if (r.visible) shared.uDogs.value[3].copy(r.position); else shared.uDogs.value[3].set(1e4, 0, 1e4);
  const scale = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(chase.camera.fov / 2)));
  hunt.dogs.forEach((d, i) => spray!.update(i, stage ? stage.dog(d, i) : d, models[i].root.position, shared.uTime.value, scale));
  scrubland!.update(chase.camera, quality.now.reach);
}

const nosing = (d: DogState) => searching(hunt) && !d.airborne && d.speed <= config.search.walkSpeed;

function draw(dt: number) {
  const r = config.render, fixed = aiming();
  fog.near = fixed ? r.fixedFogNear : config.camera.calm ? r.calmFogNear : r.fogNear;
  fog.far = fixed ? r.fixedFogFar : config.camera.calm ? r.calmFogFar : r.fogFar;
  runStage(dt);
  if (running && !stage) {
    pending += dt;
    while (pending >= STEP) {
      prev = hunt.dogs.map((d) => ({ ...d }));
      prevRabbit = { x: hunt.rabbit.x, z: hunt.rabbit.z };
      if (!hunt.outcome) {
        const order = command();
        if (!waiting(order)) {
          stepHunt(hunt, [order, rival(hunt, config)], config);
          tracker.step(hunt);
        }
      }
      pending -= STEP;
    }
    const call = testing() ? null : calls.update(hunt, config);
    if (call) shout(call);
  }
  if (hunt.outcome?.kind === 'catch' && !endedFor) audio.tumble();
  if (hunt.outcome && endedFor < 0.7 && (endedFor += dt) >= 0.7) finish();

  // Drawn between the last two steps so it is smooth at any refresh rate.
  const k = running ? pending / STEP : 1, moving = running && !hunt.outcome, alive = moving || !!(stage && !stage.playing);
  const actors = stage ? hunt.dogs.map((d, i) => stage!.dog(d, i)) : hunt.dogs;
  const mix = (a: number, b: number) => a + (b - a) * k;
  actors.forEach((d, i) => {
    const p = stage ? d : prev[i], x = mix(p.x, d.x), y = mix(p.y, d.y), z = mix(p.z, d.z), heading = mix(p.heading, d.heading);
    const ahead = world.heightAt(x - Math.sin(heading) * 0.4, z - Math.cos(heading) * 0.4);
    const behind = world.heightAt(x + Math.sin(heading) * 0.4, z + Math.cos(heading) * 0.4);
    const pitch = d.airborne ? THREE.MathUtils.clamp(d.vy * 0.06, -0.3, 0.3) : Math.atan2(ahead - behind, 0.8);
    models[i].root.visible = i > 0 || !!stage || config.camera.mode !== 'first';
    // Searching at a walk, the dogs keep their nose to the ground.
    const nose = !stage && nosing(d);
    const inside = hunt.search?.inside[i]; // sniffs from side to side without moving the view
    const sway = inside && inside.t > config.jump.airTime ? Math.sin(inside.t * 5) * 0.4 : 0;
    models[i].update(d, x, y, z, heading + sway, pitch, world.heightAt(x, z), alive ? dt : 0, nose);
    if (i === 0 && !stage) chase.update({ x, y, z, heading, speed: moving ? d.speed : 0, effort: d.effort, airborne: d.airborne }, world, config, dt,
      hunt.sees[0] && hunt.rabbit.running && !hunt.outcome ? hunt.rabbit : null);
  });
  if (stage) {
    // The game camera is put in its place, and from there the scene takes it wherever it wants.
    const me = hunt.dogs[0];
    chase.reset();
    chase.update({ ...me, speed: 0 }, world, config, 0);
    stage.shoot(chase.camera, innerHeight);
    hole.value.set(0, 0, 0, 0);
    nearFade.value = 0.3;
  }
  const hare = stage && !stage.playing ? stage.hare() : null;
  if (hare) rabbitModel.update({ ...hunt.rabbit, ...hare }, hare.x, hare.z, world, dt);
  else rabbitModel.update(hunt.rabbit, mix(prevRabbit.x, hunt.rabbit.x), mix(prevRabbit.z, hunt.rabbit.z), world, moving ? dt : 0);
  rabbitModel.root.visible = rabbitModel.shadow.visible = hare ? !hare.hidden : hunt.outcome?.kind !== 'burrow' && !searching(hunt);
  // The packmate is often behind the camera.
  for (let i = 1; i < models.length; i++) models[i].root.visible = inView(chase.camera, models[i].root.position);
  trailView.update(hunt, config.trail.life, chase.camera.position);
  searchView.update(hunt, models[0].root.position, chase.camera, config, hunt.time + (running ? k * STEP : 0), alive ? dt : 0);
  if (scrubland) paintScrubland(dt);
  renderer.render(scene, chase.camera);

  audio.listen(chase.camera, actors[0]);
  audio.scene({
    moving, dogs: actors, inside: hunt.dogs.map((_, i) => (hunt.search?.inside[i]?.t ?? 0) > config.jump.airTime),
    sniffing: hunt.dogs.map((d) => !stage && nosing(d)), hunter: stage?.playing && running ? searchView.staged ?? undefined : undefined,
    rabbit: hunt.rabbit, world,
  }, dt);
  const gap = Math.hypot(hunt.dogs[0].x - hunt.rabbit.x, hunt.dogs[0].z - hunt.rabbit.z);
  audio.score(stage ? (stage.playing ? 'intro' : 'cover') : !moving ? 'none' : searching(hunt) ? 'trail' : 'chase', 1 - THREE.MathUtils.clamp((gap - 4) / 36, 0, 1), warmth?.update(hunt));
  if ($('song').textContent !== audio.song) $('song').textContent = audio.song;
  if (running) playBarks();
  updateMarker();
  updateScore();
  updateStatus(hunt.dogs[0], dt);
  updateSearchHud();
  updatePhase();
  teach(dt);
  announce();
}

// It can be set in the address (?map=3&hunt=7) to repeat a particular game.
load(Number(query.get('map')) || another(MAPS), Number(query.get('hunt')) || another(STARTS));
/** The camera chosen with the button is remembered for next time. */
function savedCamera(): CameraMode {
  if (query.has('original')) return 'third';
  const asked = ({ eyes: 'first', behind: 'third', fixed: 'fixed' } as Record<string, CameraMode>)[query.get('camera') ?? ''];
  if (asked) return asked;
  try { const s = localStorage.getItem('podenco-camera'); if (s === 'first' || s === 'third' || s === 'fixed') return s; } catch { /* private browsing */ }
  return 'third';
}
setCamera(savedCamera());
stage = new Stage(world!, hunt!.dogs);
resize();
renderer.setAnimationLoop(frame);
performance.mark('ready');
clearInterval(overture);
audio.release();
requestAnimationFrame(() => requestAnimationFrame(arrive));

if (bench) void import('./bench').then(async ({ run }) => {
  const result = await run({
    renderer, draw,
    stage(kind, map, seed) {
      if (kind !== 'title' && stage) endStage();
      straight = kind === 'chase';
      running = kind !== 'title';
      if (kind === 'title') stage ??= new Stage(world, hunt.dogs);
      load(map, seed);
    },
    autopilot(bot) { autopilot = bot; if (bot) { enter(); $('start').hidden = true; document.body.classList.remove('paused'); } },
    loop(on) { last = performance.now(); renderer.setAnimationLoop(on ? frame : null); },
    size(width, height, ratio) { renderer.setPixelRatio(ratio); renderer.setSize(width, height, false); chase.camera.aspect = width / height; chase.camera.updateProjectionMatrix(); },
    ended: () => !!hunt.outcome,
  }, { real: query.get('bench') !== 'cost', ratio: Number(query.get('ratio')) || 1.5 });
  Object.assign(window, { benchResult: result });
});

// Development only: lets you inspect the game from the console.
if (import.meta.env.DEV) Object.assign(window, { podenco: {
  get hunt() { return hunt; }, get stage() { return stage; }, get lessons() { return lessons; }, get dog() { return hunt.dogs[0]; }, get world() { return world; }, config, chase, renderer, scene, searchView, input, audio, readGames,
  /** Advances the game by hand: the browser throttles animations in a hidden tab. */
  advance(seconds: number) { if (stage && !stage.playing) endStage(); running = true; $('start').hidden = true; welcome.classList.add('gone'); for (let t = 0; t < seconds; t += STEP) draw(STEP); },
} });
