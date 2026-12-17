// All coordinates are world metres. A grant changes who publishes a tile,
// never its random stream. The same four sources reach both sides of a seam.
export const SEA_VERSION=2, GRID=256, HZ=60;
const {floor,imul,sin}=Math;
export const sector=(x,z)=>[floor(x/GRID+.5),floor(z/GRID+.5)];
export function fieldKey(seed){
  return 1+((seed^(seed>>>16))&65535);
}
function code(key,i,j){
  let v=key^imul(i,0x9e3779b9)^imul(j,0x85ebca6b);
  v=imul(v^(v>>>16),0x7feb352d);
  v=imul(v^(v>>>15),0x846ca68b);
  return (v^(v>>>16))>>>0;
}
// A compact sea source is [tileX,tileZ,stream]. The following expansion
// carries phase in radians, two wave-vector components, peak height and
// angular frequency. No viewport- or arrival-time-dependent state.
export const source=(key,i,j)=>[i,j,code(key,i,j)];
export function harmonics([i,j,v]){
  const kx=((v&255)-127.5)*.00049,kz=.053+((v>>>8)&255)*.000308;
  return {i,j,kx,kz,phase:(v>>>24)*.02454369260617,
    h:.32+.0031*((v>>>16)&255),omega:Math.sqrt(9.81*Math.hypot(kx,kz))};
}
const cache=new Map();
function remember(k,s){
  if(cache.size>=768)cache.delete(cache.keys().next().value);
  const h=harmonics(s);cache.set(k,h);return h;
}
const index=(key,i,j)=>key*4294967296+(i+32768)*65536+j+32768;
export function acceptSource(key,s){
  if(!Array.isArray(s)||s.length!==3||!s.every(Number.isSafeInteger))return false;
  const [i,j,v]=s;
  if(Math.abs(i)>32767||Math.abs(j)>32767||v!==code(key,i,j))return false;
  remember(index(key,i,j),s);return true;
}
function sample(key,i,j,x,z,t){
  const k=index(key,i,j);
  const w=cache.get(k)||remember(k,source(key,i,j));
  const y=sin(w.kx*x+w.kz*z-w.omega*t+w.phase);
  return w.h*(y+.19*(2*y*y-1));
}
const ease=x=>x*x*(3-2*x);
export function swell(key,x,z,t){
  const i=floor(x/GRID+.5),j=floor(z/GRID+.5);
  const a=ease(x/GRID+.5-i),b=ease(z/GRID+.5-j);
  return ((1-a)*sample(key,i,j,x,z,t)+a*sample(key,i+1,j,x,z,t))*(1-b)
    +((1-a)*sample(key,i,j+1,x,z,t)+a*sample(key,i+1,j+1,x,z,t))*b;
}

// The derivatives include the blend weights. This keeps normals and white
// crests continuous even when a boat is exactly on a four-region corner.
export const FIELD_GLSL=`
uniform float uTide;
vec3 tideComponent(ivec2 ij,vec2 p,float t){
  uint v=uint(uTide)^(uint(ij.x)*0x9e3779b9u)^(uint(ij.y)*0x85ebca6bu);
  v=(v^(v>>16u))*0x7feb352du;
  v=(v^(v>>15u))*0x846ca68bu;
  v^=v>>16u;
  vec2 k=vec2((float(v&255u)-127.5)*.00049,.053+float((v>>8u)&255u)*.000308);
  float phi=dot(k,p)-sqrt(9.81*length(k))*t+float(v>>24u)*.02454369260617;
  float y=sin(phi),h=.32+.0031*float((v>>16u)&255u);
  return h*vec3(y+.19*(2.*y*y-1.),(1.+.76*y)*cos(phi)*k);
}
vec3 tideHeight(vec2 p,float t){
  vec2 bank=p/256.+.5, f=fract(bank), a=f*f*(3.-2.*f), d=6.*f*(1.-f)/256.;
  ivec2 ij=ivec2(floor(bank));
  vec3 bl=tideComponent(ij,p,t),br=tideComponent(ij+ivec2(1,0),p,t);
  vec3 tl=tideComponent(ij+ivec2(0,1),p,t),tr=tideComponent(ij+ivec2(1),p,t);
  vec3 l=mix(bl,br,a.x),r=mix(tl,tr,a.x);
  return mix(l,r,a.y)+vec3(0.,d*vec2(mix(br.x-bl.x,tr.x-tl.x,a.y),r.x-l.x));
}
`;

// A monotonically committed stream is shared by live rooms, the replay
// worker and every demo (including the offline one-peer case).
export class Stream{
  constructor(id,tick=0){
    this.id=id;this.through=tick;this.seq=0;this.inbox=[];this.cursor=0;
  }
  accept({id,version,seq,through,rows}){
    if(id!==this.id||version!==SEA_VERSION||!Number.isSafeInteger(seq)||seq!==this.seq+1||
       !Number.isSafeInteger(through)||through<this.through||!Array.isArray(rows))return false;
    let prev=this.through+1;
    for(const row of rows){
      if(!Array.isArray(row)||!Number.isSafeInteger(row[0])||row[0]<prev||row[0]>through)return false;
      prev=row[0];
    }
    this.seq=seq;this.through=through;
    for(const row of rows)this.inbox.push(row);
    return true;
  }
  apply(tick,fn){
    if(tick>this.through)return false;
    const q=this.inbox;
    while(this.cursor<q.length&&q[this.cursor][0]===tick)fn(q[this.cursor++]);
    if(this.cursor>256){q.splice(0,this.cursor);this.cursor=0}
    return true;
  }
}

// Edge-triggered events are stable across connection, relay and grant changes.
export const eventKey=(scope,tick,kind,index=0)=>scope+'/'+tick+'/'+kind+'/'+index;
export class Once{
  constructor(limit=512){this.seen=new Set();this.limit=limit}
  take(id){
    if(this.seen.has(id))return false;
    if(this.seen.size>=this.limit)this.seen.delete(this.seen.keys().next().value);
    this.seen.add(id);return true;
  }
}
export function demoClock(game,advance){
  // Use the very same ordered-input reader for local-only demos and a
  // detached voyage. Controls at a given tick take effect before its solve.
  const queue=new Stream(game.mode,game.tick);
  let applied=-1,done=null;
  return {stream:queue,step(mask){
    if(done)return done;
    const tick=game.tick+1;
    if(mask!==applied)queue.inbox.push([tick,1,mask]);
    queue.through=tick;queue.seq++;
    queue.apply(tick,row=>{applied=row[2]});
    advance(game,applied);
    if(game.done)done=Object.freeze({eventId:eventKey(game.mode,game.tick,'finish'),tick:game.tick,win:game.win});
    return done;
  }};
}
