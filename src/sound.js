// Procedural stereo sea ambience. Audio starts on a deliberate user gesture.
export function createSound(){
  let ctx,mix,sub,rumble,hiss,rain,hull,motor,osc=[],noise,enabled=true;
  let lastHit=-1,stroke=false,lastDrop=-1,wasDead=false,groan=false;
  let lastRig=0,lastCabin=0,gunTrack,ingress,flutter,timber=0;
  const change=(p,value,smooth=.12)=>p.setTargetAtTime(value,ctx.currentTime,smooth);
  function amp(dest,volume){
    const g=ctx.createGain();g.gain.value=volume;g.connect(dest);return g;
  }
  function filter(dest,kind,hz,q=.55){
    const f=ctx.createBiquadFilter();f.type=kind;f.frequency.value=hz;f.Q.value=q;f.connect(dest);return f;
  }
  function layer(hz,type,level,rate=1){
    const g=amp(sub,level),f=filter(g,type,hz),src=ctx.createBufferSource();
    src.buffer=noise;src.loop=true;src.playbackRate.value=rate;src.connect(f);src.start(0,Math.random()*3);
    return {g:g.gain,f:f.frequency};
  }
  function unlock(){
    if(!enabled)return;
    try{
      if(ctx){if(ctx.state==='suspended')ctx.resume().catch(()=>{});return}
      ctx=new AudioContext();
      const limit=ctx.createDynamicsCompressor();
      limit.threshold.value=-21;limit.ratio.value=5;limit.connect(ctx.destination);
      mix=amp(limit,0);sub=filter(mix,'lowpass',15200);
      noise=ctx.createBuffer(2,Math.floor(ctx.sampleRate*5.7),ctx.sampleRate);
      for(let j=0;j<2;j++){
        const a=noise.getChannelData(j);for(let k=0;k<a.length;k++)a[k]=Math.random()*2-1;
      }
      rumble=layer(162,'lowpass',.63);
      hiss=layer(1050,'bandpass',.075,.61);
      rain=layer(5150,'highpass',.016,.86);
      hull=layer(85,'bandpass',.04,.51);
      gunTrack=layer(146,'bandpass',0,.3);
      ingress=layer(590,'bandpass',0,.74);
      flutter=layer(1270,'bandpass',0,.34);
      motor=amp(sub,0);
      const motorFilter=filter(motor,'lowpass',640);
      const harmonics=[1,.501,1.995,3.03];
      osc=harmonics.map((multiple,i)=>{
        const o=ctx.createOscillator();o.type=i===0?'sawtooth':'triangle';o.frequency.value=52*multiple;
        o.connect(amp(motorFilter,.5/(i+1)));o.start();
        return {node:o,multiple};
      });
      change(mix.gain,.68,.5);
    }catch{enabled=false}
  }
  function swell(hz,vol,sec,delay=0,kind='lowpass',attack=.025){
    if(!ctx||!enabled)return;
    const begin=ctx.currentTime+delay,g=amp(sub,.0001),f=filter(g,kind,hz,.74),src=ctx.createBufferSource();
    src.buffer=noise;src.loop=sec>4.9;src.connect(f);
    g.gain.setValueAtTime(.0001,begin);g.gain.exponentialRampToValueAtTime(vol,begin+attack);
    g.gain.exponentialRampToValueAtTime(.0001,begin+sec);
    src.start(begin);src.stop(begin+sec+.04);
    src.onended=()=>{src.disconnect();f.disconnect();g.disconnect()};
  }
  function tone(hz,end,vol,time,delay=0,type='sine'){
    if(!ctx||!enabled)return;
    const t=ctx.currentTime+delay,g=amp(sub,.0001),o=ctx.createOscillator();
    o.type=type;o.frequency.setValueAtTime(hz,t);o.frequency.exponentialRampToValueAtTime(end,t+time);
    g.gain.setValueAtTime(.0001,t);g.gain.linearRampToValueAtTime(vol,t+.015);
    g.gain.exponentialRampToValueAtTime(.0001,t+time);
    o.connect(g);o.start(t);o.stop(t+time+.01);
    o.onended=()=>{o.disconnect();g.disconnect()};
  }
  function crunch(){
    for(let i=0;i<7;i++){
      const delay=i*.036+Math.random()*.05;
      swell(1100+Math.random()*1200,.48,.25,delay,'bandpass',.01);
      tone(185+Math.random()*130,49,.14,.26,delay,'triangle');
    }
    swell(312,2.5,1.93,.04);
  }
  function splinter(type){
    if(type==='glass'){
      for(let n=0;n<8;n++){
        const hz=1200+Math.random()*4050;
        tone(hz,hz*.82,.042,.22+Math.random()*.4,n*.027);
      }
      swell(5610,.21,.68,0,'highpass',.006);
    }else if(type==='mast'||type==='arch'||type==='roof'){
      tone(206,44,.182,1.17,.05,'triangle');
      swell(260,.82,1.61);swell(1450,.46,.79,.09,'bandpass');
      for(let n=0;n<5;n++)tone(456-n*48,80,.041,.23,.071*n,'sawtooth');
    }else if(type==='rope'){
      swell(3190,.31,.18,0,'bandpass',.005);tone(556,133,.11,.27);
    }else if(type==='gun'||type==='adrift'){
      swell(460,.91,.95,.19);swell(1780,.22,1.44,.32,'bandpass');
    }else if(type!=='crew'){
      tone(156,45,.125,.35);swell(986,.53,.42,.016);
      if(type==='hole')swell(2734,.28,.81,.12,'bandpass');
    }
  }
  let threat=0,lastStrike=-1,lastRoll=-1;
  function sync(s,effect,active){
    if(!ctx||!enabled||ctx.state==='closed')return;
    const dive=effect?.dive||0,i=active?s.intensity:.20;
    // A long swell is heard well before the crown comes over the deck.
    const massive=active&&s._wave?.giant;
    const wave=active?Math.max(0,1-s.eta/(massive?7.5:3.75))*(massive?1.58:1):0;
    change(mix.gain,active?.72:.34,.32);
    change(sub.frequency,dive>.01?372:14700,.16);
    change(rumble.g,.55+i*.97+wave*.72);
    change(rumble.f,102+i*127+wave*143);
    change(rain.g,.007+.039*i);
    change(hiss.g,.044+i*.049+wave*.10+Math.min(1,Math.abs(s.speed)/13)*.064);
    change(hiss.f,680+265*i+157*Math.sin(s.t*.832));
    change(hull.g,.06+.35*wave);
    const engine=active&&!s.dead&&['speed','yacht','rib'].includes(s.id)&&s.parts.drive>0;
    const live=active&&!s.dead;
    const iron=live&&s.rig?s.rig.guns.reduce((v,g)=>g.loose&&!g.out?Math.max(v,Math.abs(g.v)):v,0):0;
    change(gunTrack.g,Math.min(.48,iron*.084),.038);
    change(gunTrack.f,118+iron*21);
    const flowing=(s.cabin?.flow||0)+(s.rig?.flow||0)+s.flood*.066;
    change(ingress.g,live?Math.min(.41,flowing*2.15):0,.16);
    const canvas=live&&(s.rig||s.id==='sail')?s.throttle*(.55+.45*Math.cos(17*s.t+Math.sin(8*s.t))):0;
    change(flutter.g,canvas*(.015+.11*i),.04);
    const power=Math.abs(s.throttle);
    change(motor.gain,engine?.055+.11*power:0,.09);
    if(engine)for(const {node,multiple} of osc){
      const f=(s.id==='yacht'?28:s.id==='rib'?51:42)+power*53+Math.abs(s.speed)*2.6+Math.sin(s.t*23)*.73;
      change(node.frequency,f*multiple,.14);
    }
    if(!active)return;
    if(effect?.bolt){swell(194,2.2,4.7,.51);swell(631,.32,.89,.49);tone(59,22,.23,2.94,.48)}
    if(effect?.beast&&!groan){tone(112,36,.12,3.65,.13,'triangle');tone(78,23,.21,4.2,.18)}
    groan=effect?.beast;
    if(effect?.threat&&threat!==effect.threat){
      const heavy=effect.threat===2;
      tone(heavy?57:71,heavy?105:148,heavy?.25:.119,heavy?4.88:2.98,0,'triangle');
      swell(477,heavy?1.46:.79,heavy?4.38:2.63,.095);
      swell(1430,heavy?.77:.36,1.1,heavy?4.16:2.38,'bandpass',.3);
    }
    threat=effect?.threat||0;
    if(s.breaker&&s.breaker.tick!==lastRoll&&s.tick-s.breaker.tick<30){
      lastRoll=s.breaker.tick;
      swell(385,1.31,1.24);swell(1910,.68,.83,.08);tone(88,34,.11,.73);
    }
    const pulse=s.splashes.at(-1);
    if(pulse&&pulse.tick!==lastStrike&&s.tick-pulse.tick<51){
      lastStrike=pulse.tick;
      const heavy=pulse.kind==='slam';
      swell(3620,heavy?.81:.42,.2,.01,'bandpass',.006);
      for(const delay of [.24,1.02,1.78])swell(506,(.48+pulse.power)/(1+delay),1.45,delay,'lowpass',.27);
      tone(heavy?123:168,31,heavy?.41:.17,heavy?1.48:.46);
      swell(118,heavy?3.1:1.,1.92);swell(1560,heavy?.84:.41,1.39,.05);
      if(heavy&&pulse.hit&&s.strike?.tick===pulse.tick&&s.strike.force>.55)crunch();
    }
    if(s.id==='panel'&&s.lostAt>=0&&lastDrop!==s.lostAt&&s.tick>=s.lostAt+62){
      lastDrop=s.lostAt;
      if(s.tick-s.lostAt<85){swell(2350,.45,.39,.01,'bandpass');swell(436,.88,.67)}
    }
    const pulling=s.id==='swim'?s.stroke>=0&&s.stroke% .5<.19:s.stroke>.045;
    if(pulling&&!stroke){
      if(s.id==='surf'||s.id==='panel'||s.id==='swim'){
        swell(1800,.14,.32,.02,'bandpass');swell(510,.26,.36);
      }else{swell(1160,.28,.61,.03,'bandpass');swell(348,.61,.55)}
    }
    stroke=pulling;
    if(s.rig){
      let count=0;
      for(const e of s.rig.events){
        if(e.id<=lastRig)continue;
        if(s.tick-e.tick<60&&count++<3)splinter(e.kind);
        lastRig=e.id;
      }
      if(s.t>timber&&Math.abs(s.roll)>.23){
        tone(123+65*i,75,.048,.75,0,'triangle');
        swell(518,.14,.51,.04,'bandpass');timber=s.t+1.71+Math.random();
      }
    }
    if(s.cabin&&s.cabin.last?.tick>lastCabin){
      if(s.tick-s.cabin.last.tick<60)splinter(s.cabin.last.part);
      lastCabin=s.cabin.last.tick;
    }
    if(s.event&&s.event.tick!==lastHit&&s.tick-s.event.tick<65){
      lastHit=s.event.tick;
      swell(1730,.38,1.27);swell(208,1.56,1.83);tone(116,41,.21,.55);
      if(s.event.giant){swell(126,2.26,3.9);swell(1427,.44,2.81,.3);tone(65,24,.17,3.15)}
      if(s.event.broken.length)crunch();
    }
    if(s.dead&&!wasDead){crunch();tone(83,19,.31,4.6,.21)}
    wasDead=s.dead;
  }
  return {unlock,sync,
    collision(loss){tone(168,41,.12+.28*Math.min(1,loss*4),.48);swell(237,.87,.91);swell(1190,.24,.37,.058)},
    reset(){lastDrop=lastHit=lastRoll=lastStrike=-1;threat=0;lastRig=lastCabin=timber=0;stroke=wasDead=groan=false},
    click(){unlock();tone(713,361,.059,.125);swell(2700,.054,.088,0,'bandpass',.005)},
    start(){unlock();tone(147,128,.09,.62);tone(293,263,.04,.64,.19)},
    toggle(){enabled=!enabled;if(enabled)unlock();if(ctx)change(mix.gain,enabled?.6:0,.065);return enabled},
    get enabled(){return enabled},
    silent(){if(ctx)change(mix.gain,0,.12)}
  };
}
