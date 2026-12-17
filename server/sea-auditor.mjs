import {Worker} from 'node:worker_threads';

// One bounded verification queue, a warm worker and no thread per client.
// A terminated worker never returns a partial score. Stop waits for all jobs.
export class SeaAuditor{
  constructor(){this.pending=0;this.ms=0;this.frames=0;this.jobs=0;this.chain=Promise.resolve()}
  verify(spec){
    if(this.closed||this.pending>=128)return Promise.reject(Error('海况核验队列已满'));
    this.pending++;
    const start=this.chain.then(()=>new Promise((ok,no)=>{
      const w=this.worker??=new Worker(new URL('./sea-audit-worker.mjs',import.meta.url),
        {env:{},execArgv:[],resourceLimits:{maxOldGenerationSizeMb:112}});
      const clear=()=>{clearTimeout(timer);w.off('message',finish);w.off('exit',fail);w.off('error',fail)};
      const fail=()=>{
        clear();this.worker=null;w.on('error',()=>{});
        w.terminate().finally(()=>no(new Error('海况核验未完成')));
      };
      const finish=result=>{
        clear();
        this.ms+=result.ms;this.jobs++;this.frames+=result.frames;
        ok(result);
      };
      const timer=setTimeout(fail,30000);
      w.once('message',finish);w.once('error',fail);w.once('exit',fail);
      w.postMessage(spec);
    })).finally(()=>this.pending--);
    this.chain=start.catch(()=>{});
    return start;
  }
  async close(){this.closed=true;await this.chain;if(this.worker)await this.worker.terminate()}
}
