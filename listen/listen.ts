/**
 * Listening page (/sound.html): each sound on its own, using the same classes as the game.
 * It is not part of the build. With ?mute everything is computed at volume 0, to measure it.
 */
import type { Ear, Place } from '../src/acoustics';
import { Barks, limiter } from '../src/audio';
import newUrl from '../src/assets/barks.flac?url';
import { config } from '../src/config';
import { t } from '../src/i18n';
import { createHunt } from '../src/sim/hunt';
import { World } from '../src/sim/world';
import { Soundscape, type Mix } from '../src/soundscape';
import originalUrl from './original.wav?url';

interface Stage { ctx: AudioContext; out: AudioNode; every(run: (dt: number, t: number) => void): void }
type Play = (s: Stage) => void | Promise<void>;

const silent = new URLSearchParams(location.search).has('mute');
const world = new World(1);
const ground = (x: number, z: number, up = 0): Place => ({ x, y: world.heightAt(x, z) + up, z });
const looking = (at: Place): Ear => ({ ...at, fx: 0, fz: -1 });
let stop = () => {};

const file = (url: string): Play => async ({ ctx, out }) => {
  const buffer = await ctx.decodeAudioData(await (await fetch(url)).arrayBuffer());
  const source = new AudioBufferSourceNode(ctx, { buffer });
  source.connect(out);
  source.start();
};

/** Four barks in a row. No scrub in between, so that only the distance changes. */
const barks = (metres: number): Play => async ({ ctx, out }) => {
  const dog = new Barks(ctx, out, config.sound), ear: Ear = { x: 0, y: 0, z: 0, fx: 0, fz: -1 };
  await dog.load();
  const at = { x: metres * 0.4, y: 0, z: -metres * 0.92 }; // ahead, slightly to the right
  for (let i = 0; i < 4; i++) setTimeout(() => { if (ctx.state === 'running') dog.play(at, metres === 0, ear); }, i * 550);
};

/** The game's ambience with a single dog and a single rabbit, moved by hand. */
const scape = (mix: Partial<Mix>, x: number, z: number, act: (hunt: ReturnType<typeof createHunt>, t: number) => void): Play => async ({ ctx, out, every }) => {
  const hunt = createHunt(world, 1, config), dog = hunt.dogs[0], sound = new Soundscape(ctx, out, { ...config.sound, ...mix });
  await sound.load();
  if (ctx.state === 'closed') return; // another button was pressed while loading
  Object.assign(dog, ground(x, z), { speed: 0 });
  every((dt, t) => {
    act(hunt, t);
    sound.update({ moving: true, dogs: hunt.dogs, inside: [false], rabbit: hunt.rabbit, world, ear: looking(ground(dog.x, dog.z, 0.5)) }, dt);
  });
};
/** The rabbit runs ahead, left to right, and swerves halfway. */
const rabbit = (metres: number) => scape({ ambience: 0 }, 0, 0, ({ rabbit: r }, t) => {
  const a = -1 + t * 0.45;
  Object.assign(r, ground(Math.sin(a) * metres, -Math.cos(a) * metres), { running: true, speed: 9, dodges: t > 2.2 ? 1 : 0 });
});

const groups: [string, string, [string, Play][]][] = [
  [t('The dog’s voice'), t('No distance or echo. Does either sound like a dog next to you?'), [
    [t('Original recording, untouched'), file(originalUrl)],
    [t('The same one, cleaned and trimmed: ten barks'), file(newUrl)],
  ]],
  [t('In the game'), t('Number 3 is you. From 4 to 7 it should clearly move away.'), [
    [t('Your own bark'), barks(0)], [t('Packmate at 2 m'), barks(2)], [t('Packmate at 10 m'), barks(10)], [t('Packmate at 30 m'), barks(30)], [t('Packmate at 60 m'), barks(60)],
  ]],
  [t('Everything else'), t('Steps should be soft but yours. The rabbit crosses from left to right.'), [
    [t('Your running steps'), scape({ ambience: 0, rabbit: 0 }, 0, 0, ({ dogs: [d] }) => { d.speed = 8; })],
    [t('Rabbit at 3 m'), rabbit(3)], [t('Rabbit at 20 m'), rabbit(20)],
    [t('Stream at 2 m, with wind and birds'), scape({ animals: 0 }, 10, world.streamZ(10) + 2, () => {})],
  ]],
];

let number = 0;
for (const [title, hint, sounds] of groups) {
  const h = document.createElement('h2'), p = document.createElement('p');
  h.textContent = title; p.textContent = hint;
  document.querySelector('main')!.append(h, p, ...sounds.map(([label, play]) => {
    const b = document.createElement('button');
    b.textContent = `${++number}. ${label}`;
    b.addEventListener('click', () => {
      stop();
      // A new context every time: closing it silences everything from the previous button.
      const ctx = new AudioContext(), volume = new GainNode(ctx, { gain: silent ? 0 : 1 }), out = ctx.createGain();
      limiter(ctx, out).connect(volume).connect(ctx.destination);
      let timer = 0;
      const end = setTimeout(() => stop(), 5000);
      stop = () => { clearTimeout(end); clearInterval(timer); void ctx.close(); b.classList.remove('on'); stop = () => {}; };
      b.classList.add('on');
      const every: Stage['every'] = (run) => {
        const start = ctx.currentTime;
        let last = start;
        timer = window.setInterval(() => { const t = ctx.currentTime; run(t - last, t - start); last = t; }, 16);
      };
      void play({ ctx, out, every });
      if (import.meta.env.DEV) Object.assign(window, { escucha: { ctx, out, volume } });
    });
    return b;
  }));
}
