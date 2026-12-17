// Bounded, isolated WebSocket client for acceptance tests. No public score
// is posted by a simulation. The default benchmark creates its own server.
import {createRequire} from 'node:module';
import {randomBytes} from 'node:crypto';
import {VERSION,inputBytes,unpackCut,readState,unpackSea} from '../src/coop-wire.js';
const {WebSocket}=createRequire(import.meta.url)('ws');

export const nonce=()=>randomBytes(32).toString('hex');
export async function api(base,route,post,auth,receipt){
  const headers={Origin:base};
  if(auth)headers.authorization='Bearer '+auth;
  if(receipt)headers['x-voyage']=receipt;
  if(post)headers['content-type']='application/json';
  const r=await fetch(base+'/coop/v1/'+route,{method:post?'POST':'GET',headers,body:post?JSON.stringify(post):undefined,
    signal:AbortSignal.timeout(10000)});
  const data=await r.json();
  if(!r.ok)throw Object.assign(new Error(data.message||'request failure'),{code:data.code,status:r.status});
  return data;
}
export class Peer{
  constructor(base,rules,id,ship='galleon'){
    this.base=base;this.rules=rules;this.secret=nonce();this.id=id;this.ship=ship;
    this.profile={requestId:nonce(),rules,version:VERSION,ship,displayName:'试航'+id,avatarId:id%3+1,avatarSetVersion:1};
    this.events=[];this.seq=0;this.stats={sent:0,received:0,batches:0,bytes:0};
  }
  call(path,data){return api(this.base,path,data,this.secret,this.resultToken)}
  async open(resume=false){
    const a=await this.call(resume?'resume':'join',resume?{epoch:this.epoch,rules:this.rules,version:VERSION,requestId:nonce()}:this.profile);
    this.epoch=a.epoch;
    const sock=this.ws=new WebSocket(this.base.replace(/^http/,'ws')+'/coop/v1/live',{origin:this.base,handshakeTimeout:8000,perMessageDeflate:false});
    return new Promise((done,fail)=>{
      const end=setTimeout(()=>{sock.terminate();fail(Error('baseline timeout'))},12000);
      sock.on('error',e=>{clearTimeout(end);this.error=e;fail(e)});
      sock.on('open',()=>sock.send(JSON.stringify({type:resume?'ResumeHello':'JoinReady',ticket:a.ticket})));
      sock.on('message',(raw,binary)=>{
        if(sock!==this.ws)return;
        this.stats.received++;this.stats.bytes+=raw.length;
        if(binary){
          if(raw[0]===0xa4){
            const msg=unpackSea(raw,this.baseMessage?.phaseEpoch,this.baseMessage?.sea?.id);
            if(msg)this.onMessage?.(msg);
            return;
          }
          const cut=unpackCut(raw);
          if(cut){
            if(cut.phaseEpoch===this.baseMessage?.phaseEpoch){this.tick=cut.t;this.onMessage?.(cut)}
            return;
          }
          const msg=readState(raw);this.stats.batches++;this.batch=msg;this.tick=msg.tick;
          this.onBatch?.(msg);return;
        }
        const m=JSON.parse(raw);this.events.push(m);
        if(this.events.length>80)this.events.shift();
        if(m.type==='Welcome')this.resultToken=m.resultToken;
        if(m.type==='Error'){this.problem=m.code;clearTimeout(end);fail(Object.assign(Error(m.message),{code:m.code}))}
        if(m.status?.state&&'world' in m){
          this.status=m.status;this.baseMessage=m;this.tick=m.world?.tick||0;this.seq=m.ack||0;clearTimeout(end);done(this);
        }
        if(m.type==='PersonalResult'){this.result=m.result;this.status.state='FINISHED'}
        this.onMessage?.(m);
      });
    });
  }
  send(mask){
    const st=this.status;
    if(!st||this.ws?.readyState!==1||!['WAITING','RUNNING'].includes(st.state))return;
    this.ws.send(inputBytes(st.phaseEpoch,st.lifeId,++this.seq,mask,this.tick,this.tick,0));this.stats.sent++;
  }
  close(){if(this.ws?.readyState===1)this.ws.terminate()}
  async leave(){
    const st=this.status;
    await this.call(st.state==='QUEUED'?'queue/cancel':'leave',{epoch:this.epoch,queueId:st.queueId,generation:st.generation,requestId:nonce()});
    this.close();
  }
}
