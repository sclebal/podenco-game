import { expect, it } from 'vitest';
import { Lessons, type Doing } from '../src/lessons';

const idle: Doing = { running: false, turning: false, sprinting: false, jumped: false, canJump: false, searching: true, turns: true };
const play = (l: Lessons, s: number, doing: Partial<Doing> = {}) => { for (let i = 0; i < s * 60; i++) l.update({ ...idle, ...doing }, 1 / 60); return l.current; };

it('teaches the controls one by one and each goes away when used', () => {
  const l = new Lessons(new Set());
  expect(play(l, 30)).toBe('run'); // running does not expire: without it there is no game
  expect(play(l, 2, { running: true })).toBe('turn');
  expect(play(l, 1, { running: true, turning: true })).toBe(null);
  expect(play(l, 5, { running: true })).toBe('sprint');
  expect(play(l, 0.1, { running: true, canJump: true })).toBe('jump'); // what is due now goes first
  l.update({ ...idle, jumped: true }, 1 / 60);
  play(l, 1, { sprinting: true });
  expect([...l.learned].sort()).toEqual(['jump', 'run', 'sprint', 'turn']);
  l.restart();
  expect(play(l, 20)).toBe(null); // another game: nothing to repeat
});
it('what you already know is not taught, and there are no lessons during the chase', () => {
  expect(play(new Lessons(new Set(['run', 'turn', 'sprint', 'jump'])), 20, { canJump: true })).toBe(null);
  expect(play(new Lessons(new Set(['run'])), 20, { searching: false, canJump: true })).toBe(null);
});
