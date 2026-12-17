import {parentPort} from 'node:worker_threads';
import {audit} from './sea-audit.mjs';
parentPort.on('message',spec=>{
  const at=performance.now();
  const result=audit(spec);result.ms=performance.now()-at;
  parentPort.postMessage(result);
});
