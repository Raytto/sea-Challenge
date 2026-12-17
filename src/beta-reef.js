// Only inputs cross the client -> server boundary. Treasure is never a
// score until the boat reaches the lantern. Unit of time: 1/60 second.
export const REEF={radius:83,bank:10,grab:5.2,cap:5,duration:72*60,target:18,charge:228};
export const appraisal=n=>n*(n+1)/2;
const {min,max,hypot,sin,cos,atan2,PI}=Math;
const tau=2*PI;
export function reef(seed,count=1){
  const players=[],pearls=[];
  for(let i=0;i<count;i++){
    const a=PI+tau*i/count;
    players.push({x:15*sin(a),z:15*cos(a),vx:0,vz:0,heading:PI-a,carried:0,score:0,
      best:0,loss:0,banked:0,steals:0,mask:0,cool:0,dash:0,guard:0,stun:0,
      active:true,note:'',said:-120});
  }
  // Equal opening distance on every radial. Larger catches require
  // committing to a route across two different rings.
  for(let i=0;i<20;i++){
    const outer=i>=8,a=tau*(outer?(i-8)/12:i/8)+(outer?.19+(seed%7)*.023:0);
    const r=outer?67:37;
    pearls.push({x:r*sin(a),z:r*cos(a),ready:0});
  }
  return {seed,players,pearls,drops:[],tick:0,attack:null,next:250,splashes:[],done:false};
}
export function note(p,t,str){p.note=str;p.said=t}
function move(g,p,input){
  const dx=!!(input&8)-!!(input&4),dz=!!(input&2)-!!(input&1);
  const norm=hypot(dx,dz),a=norm?atan2(dx,-dz):p.heading;
  if(p.cool)p.cool--;
  if(p.guard)p.guard--;
  if(p.stun)p.stun--;
  if(p.dash)p.dash--;
  if((input&16)&&!(p.mask&16)&&!p.cool&&!p.stun){
    p.cool=REEF.charge;p.dash=26;
    p.vx=sin(a)*42;p.vz=-cos(a)*42;
  }
  p.mask=input;
  if(!p.dash&&!p.stun){
    const speed=norm?(17.5-.95*p.carried)/norm:0;
    p.vx+=.073*(speed*dx-p.vx);
    p.vz+=.073*(speed*dz-p.vz);
  }
  if(p.stun){p.vx*=.955;p.vz*=.955}
  p.x+=p.vx/60;p.z+=p.vz/60;
  const r=hypot(p.x,p.z);
  if(r<4.5){
    // Fall away from the stone plinth at the centre of the delivery ring.
    const x=r?p.x/r:1,z=r?p.z/r:0,v=min(0,p.vx*x+p.vz*z);
    p.x=x*4.5;p.z=z*4.5;p.vx-=1.12*v*x;p.vz-=1.12*v*z;p.dash=0;
  }else if(r>REEF.radius){
    const x=p.x/r,z=p.z/r,v=max(0,p.vx*x+p.vz*z);
    p.x=x*REEF.radius;p.z=z*REEF.radius;
    p.vx-=1.12*v*x;p.vz-=1.12*v*z;p.dash=0;
  }
  if(hypot(p.vx,p.vz)>.6){
    const change=atan2(p.vx,-p.vz)-p.heading;
    p.heading+=min(.17,max(-.17,.19*atan2(sin(change),cos(change))));
    if(p.heading>PI)p.heading-=tau;
    if(p.heading< -PI)p.heading+=tau;
  }
}
function spill(g,p,x,z,n,why){
  const amount=min(n,p.carried);
  p.carried-=amount;
  p.loss+=amount;
  p.vx=x*27;p.vz=z*27;p.dash=0;p.stun=22;p.guard=75;
  for(let j=0;j<amount;j++){
    const a=atan2(z,x)+(j-(amount-1)/2)*.86;
    const u=p.x-6.5*cos(a),v=p.z-6.5*sin(a);
    const k=min(1,79/max(1,hypot(u,v)));
    g.drops.push({x:u*k,z:v*k,ready:g.tick+9,until:g.tick+700});
  }
  note(p,g.tick,why+(amount?' · 落珠 × '+amount:''));
}
export function leaveReef(g,index){
  const p=g.players[index];
  if(p?.active){spill(g,p,1,0,5,'已离开');p.active=false}
}
function shove(g,a,b){
  const dx=b.x-a.x,dz=b.z-a.z,d=hypot(dx,dz);
  if(d>=5.6)return;
  const x=d?dx/d:1,z=d?dz/d:0;
  if(a.dash&&!b.dash&&!b.guard&&a.vx*x+a.vz*z>10){
    if(b.carried)a.steals++;
    note(a,g.tick,b.carried?'撞落一颗 · 回头捡！':'擦肩而过');
    spill(g,b,x,z,1,'被撞');a.dash=0;
    // Lose the normal component to the other hull, preserve tangential drift.
    const impulse=.64*(a.vx*x+a.vz*z);
    a.vx-=x*impulse;a.vz-=z*impulse;
  }
  const k=(5.6-d)*.5;
  a.x-=k*x;a.z-=k*z;b.x+=k*x;b.z+=k*z;
}
function curse(g){
  let a=g.attack;
  if(!a&&g.tick>=g.next){
    let leader=-1,n=1;
    for(let i=0;i<g.players.length;i++){
      const p=g.players[i];
      if(p.active&&p.carried>n){leader=i;n=p.carried}
    }
    if(leader<0)return;
    const p=g.players[leader];
    a=g.attack={index:leader,start:g.tick,x:p.x,z:p.z,r:13+2.5*n};
    note(p,g.tick,'黑珠引来了触须');
  }
  if(!a)return;
  const frame=g.tick-a.start,p=g.players[a.index];
  if(frame<210&&p.active){
    a.x=p.x+p.vx*.22;a.z=p.z+p.vz*.22;
    a.r=max(a.r,13+2.5*p.carried);
  }
  if(frame===300){
    a.hits=0;
    for(const q of g.players){
      if(!q.active)continue;
      const dx=q.x-a.x,dz=q.z-a.z,d=hypot(dx,dz);
      if(d<=a.r){
        a.hits|=1<<g.players.indexOf(q);
        spill(g,q,d?dx/d:1,d?dz/d:0,REEF.cap,'触须击中');
      }
      else if(q===p)note(q,g.tick,'擦过浪尖 · 躲开了');
    }
    g.splashes.push({x:a.x,z:a.z,power:a.r/29,tick:g.tick});
  }
  if(frame>=408){g.attack=null;g.next=g.tick+120}
}
export function reefStep(g,masks,emit){
  if(g.done)return;
  g.tick++;
  const list=g.players;
  for(let i=0;i<list.length;i++)if(list[i].active)move(g,list[i],masks[i]||0);
  for(let i=0;i<list.length;i++)for(let j=i+1;j<list.length;j++){
    const a=list[i],b=list[j];
    if(!a.active||!b.active)continue;
    if(b.dash)shove(g,b,a);else shove(g,a,b);
  }
  curse(g);
  while(g.splashes.length&&g.splashes[0].tick<=g.tick-480)g.splashes.shift();
  for(let i=g.drops.length-1;i>=0;i--)if(g.drops[i].until<=g.tick)g.drops.splice(i,1);
  // Resolve contested pickups by distance, including recoverable stolen cargo.
  for(const arr of [g.drops,g.pearls]){
    for(let i=arr.length-1;i>=0;i--){
      const b=arr[i];
      if(b.ready>g.tick)continue;
      let nearest,range=REEF.grab;
      for(const p of list){
        if(!p.active||p.stun||p.carried>=REEF.cap)continue;
        const d=hypot(p.x-b.x,p.z-b.z);
        if(d<range){nearest=p;range=d}
      }
      if(!nearest)continue;
      if(b.until)arr.splice(i,1);else b.ready=g.tick+735;
      nearest.carried++;
      if(emit)emit(b.until?'recover':'pearl',i,list.indexOf(nearest),1);
      note(nearest,g.tick,(b.until?'捡漏！':'黑珍珠')+' × '+nearest.carried+'   回港 +'+appraisal(nearest.carried));
    }
  }
  for(const p of list)if(p.active&&p.carried&&hypot(p.x,p.z)<=REEF.bank){
    const points=appraisal(p.carried);
    if(emit)emit('bank',list.indexOf(p),list.indexOf(p),points);
    p.banked+=p.carried;p.carried=0;p.score+=points;p.best=max(p.best,points);
    note(p,g.tick,'灯塔收货  +'+points+' 分');
  }
  g.done=g.tick>=REEF.duration;
}
export function standings(g,index){
  const me=g.players[index],multi=g.players.filter(p=>p.active).length>1;
  const rank=1+g.players.filter(p=>p.active&&p.score>me.score).length;
  const tie=multi&&g.players.some(p=>p.active&&p!==me&&p.score===me.score);
  const win=multi?rank===1&&me.score>0:me.score>=REEF.target;
  return {win,rank,headline:multi?me.score===0?'空舱返航':(tie?'并列':'')+'第 '+rank+' 名':win?'满载而归':'赏金不足'};
}
