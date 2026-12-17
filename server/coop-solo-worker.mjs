import {singleAt} from '../src/sea-voyage.js';
import { workerData, parentPort } from 'node:worker_threads';
import { createWorld, spawn, stepWorld } from '../src/coop-physics.js';

const { seed, ship, seatId, ticks, changes } = workerData;

function verify() {
  const continuation=workerData.snapshot?singleAt(workerData.snapshot,seatId):null;
  const world=continuation?.w||createWorld(seed),offset=world.tick;
  const vessel=continuation?.s||spawn(world,seatId,ship);
  const ships = [vessel];
  const masks = new Map();
  let next=0,{waves=0,largest=0,perfect=0,wasAssisted=false}=continuation?.t||{};
  while (world.tick < ticks) {
    if (next < changes.length && world.tick-offset === changes[next] >>> 8) {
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
      return { survivalTicks: world.tick, reason: vessel.reason, waves, largest, perfect, wasAssisted };
    }
  }
  return null;
}

parentPort.postMessage(verify());
