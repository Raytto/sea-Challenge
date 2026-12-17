// One deterministic challenge per isolated worker. Never accept a client-supplied
// ship, seed, difficulty or terminal state as the basis for a score.
import { parentPort, workerData } from 'node:worker_threads';
import { createSim, step } from '../src/sim.js';

const { ship, seed, ticks, changes } = workerData;
const state = createSim(ship, seed, 0);
let index = 0;
let mask = 0;
for (let frame = 0; frame < ticks && !state.dead; frame++) {
  if (index < changes.length && (changes[index] >>> 8) === frame) {
    mask = changes[index++] & 255;
  }
  step(state, mask);
}
parentPort.postMessage(state.dead === true && state.tick === ticks);
