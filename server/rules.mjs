import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

// Compatibility check for open tabs, separate from the authoritative replay.
export const rules=['sim','galleon','encounters','catalog'].map(name=>
  createHash('sha256').update(readFileSync(new URL('../src/'+name+'.js',import.meta.url)))
    .digest('hex').slice(0,16)
).join('-');
