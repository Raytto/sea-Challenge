import { workerData, parentPort } from 'node:worker_threads';
import { createWorld, spawn, stepWorld } from '../src/coop-physics.js';

const { seed, ship, seatId, ticks, changes } = workerData;

function verify() {
  const world = createWorld(seed);
  const vessel = spawn(world, seatId, ship);
  const ships = [vessel];
  const masks = new Map();
  let next = 0, waves = 0, largest = 0, perfect = 0;
  while (world.tick < ticks) {
    if (next < changes.length && world.tick === changes[next] >>> 8) {
      masks.set(seatId, changes[next++] & 255);
    }
    // A real shared-world step includes drift, all damage, timber collection
    // and the authoritative order of fatal impacts. Prediction does not.
    stepWorld(world, ships, masks);
    const { event } = vessel;
    if (event?.tick === world.tick) {
      waves++;
      largest = Math.max(largest, event.height);
      if (event.quality === 'perfect') perfect++;
    }
    if (vessel.dead) {
      if (world.tick !== ticks) return null;
      return { survivalTicks: world.tick, reason: vessel.reason, waves, largest, perfect, wasAssisted: false };
    }
  }
  return null;
}

parentPort.postMessage(verify());
