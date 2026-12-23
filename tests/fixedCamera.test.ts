import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { steerTowards } from '../src/input';
import { ChaseCamera } from '../src/render/chaseCamera';
import { createDog, stepDog, STEP } from '../src/sim/dog';
import { wrapAngle } from '../src/sim/steer';
import { World } from '../src/sim/world';

const world = new World(1);
describe('fixed camera', () => {
  it('never turns, even if the dog goes round in circles', () => {
    config.camera.mode = 'fixed';
    const cam = new ChaseCamera(), d = createDog(world, config), first = new THREE.Quaternion();
    for (let i = 0; i < 600; i++) {
      stepDog(d, { turn: Math.sin(i / 20), pace: 2, jump: i % 90 === 0 }, world, config);
      cam.update(d, world, config, STEP, i % 200 < 100 ? { x: d.x + 9, z: d.z - 4 } : null);
      if (i === 0) first.copy(cam.camera.quaternion);
      expect(cam.camera.quaternion.angleTo(first)).toBeLessThan(1e-6);
    }
  });
  it('the dog runs where the thumb points, and stops on release', () => {
    for (const [x, y] of [[0, 1], [1, 0], [0, -1], [-1, 0], [0.7, 0.7]]) {
      const d = createDog(world, config);
      for (const o of [d]) { o.x = 0; o.z = 40; }
      const open = { ...world, obstaclesNear: () => [], inScrub: () => false, inStream: () => false, heightAt: () => 0 } as unknown as World;
      for (let i = 0; i < 120; i++) stepDog(d, steerTowards({ x, y, pace: 1, jump: false }, d, open, 0, config.dog.radius), open, config);
      expect(Math.abs(wrapAngle(d.heading - Math.atan2(-x, y)))).toBeLessThan(0.05);
      const from = { x: d.x, z: d.z };
      for (let i = 0; i < 30; i++) stepDog(d, steerTowards({ x, y, pace: 1, jump: false }, d, open, 0, config.dog.radius), open, config);
      expect((d.x - from.x) * x - (d.z - from.z) * y).toBeGreaterThan(3); // up on screen is -z
      for (let i = 0; i < 60; i++) stepDog(d, steerTowards({ x: 0, y: 0, pace: 0, jump: false }, d, open, 0, config.dog.radius), open, config);
      expect(d.speed).toBe(0);
    }
  });
});
