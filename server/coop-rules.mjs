import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {rules} from './rules.mjs';

// This is an incompatibility check, never an authentication factor.
export const modules=[
  'src/coop-physics.js','src/coop-contact.js','src/coop-wire.js',
  'server/coop-lobby.mjs','server/coop-net.mjs','server/coop-store.mjs',
  'server/coop-store-worker.mjs','server/coop-solo.mjs','server/coop-solo-worker.mjs','coop-server.mjs',
  'server/reef.mjs','src/beta-reef.js','src/tide.js','src/sea-voyage.js','src/sea-reef.js',
  'server/sea-hub.mjs','server/sea-reef.mjs','server/sea-session.mjs',
  'server/sea-audit.mjs','server/sea-auditor.mjs','server/sea-audit-worker.mjs'
];
const hash=createHash('sha256').update('v1:'+rules);
for(const name of modules)hash.update(name+'\0').update(readFileSync(new URL('../'+name,import.meta.url)));
export const coopRules=hash.digest('hex').slice(0,32);
