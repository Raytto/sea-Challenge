import {M, sides, lerp, mix, plus, paint, TAU} from './kit.js';

const slats=[0xbf804a,0xb0703f,0x9e6238,0xb8794c,0xb97446].map(c=>paint(c,.5,.04));

export function teak(b,[x,y,z],width,length,spacing=.118) {
  const count=Math.max(2,Math.round(width/spacing)), step=width/count;
  b.box(M.seat,[x,y-.025,z],[width,.05,length]);
  for(let i=0;i<count;i++) {
    const dx=x-width*.5+step*(i+.5);
    b.box(slats[i%slats.length],[dx,y+.003,z],[step*.937,.01,length-.019]);
  }
}

export function bollard(b,[x,y,z],k=1) {
  b.box(M.steel,[x,y+.013*k,z],[.073*k,.027*k,.174*k],.018*k);
  for(const s of sides) b.rod(M.silver,[x,y+.022*k,z+s*.045*k],[x,y+.066*k,z+s*.058*k],.02*k);
  b.rod(M.silver,[x,y+.066*k,z-.12*k],[x,y+.066*k,z+.12*k],.018*k);
}

export function ropeCoil(b,[x,y,z],r=.2) {
  for(let i=0;i<4;i++) b.hoop(M.line,[x,y+.011+i*.002,z],r*(.54+i*.124),r*.061,1,17,5);
  b.tube(M.line,[[x-r*.51,y+.02,z],[x-r*.15,y+.024,z+r*.81],[x+r*.45,y+.03,z+r*1.18],[x+r,y+.02,z+r*.85]],r*.061,5);
}

export function lifeRing(b,[x,y,z],r=.25) {
  b.hoop(M.orange,[x,y,z],r,r*.235,2,24,8);
  b.hoop(M.line,[x,y,z+.014],r*1.32,r*.034,2,24,5);
  for(let i=0;i<4;i++) {
    const a=i*Math.PI/2+.78;
    const arc=v=>[x+r*Math.cos(a+v),y+r*Math.sin(a+v),z];
    b.tube(M.white,[arc(-.151),arc(0),arc(.151)],r*.249,9,false);
    b.rod(M.line,arc(0),[x+r*1.33*Math.cos(a),y+r*1.33*Math.sin(a),z+.015],r*.044);
  }
}

export function nav(b,[x,y,z],s,k=1) {
  b.box(M.graphite,[x,y+.02*k,z],[.103*k,.052*k,.187*k],.04*k);
  b.box(s<0?M.hot:M.green,[x+s*.013*k,y+.062*k,z],[.094*k,.048*k,.151*k],.029*k);
  b.box(M.silver,[x,y+.093*k,z],[.098*k,.014*k,.144*k],.032*k);
  b.glow([x+s*.055*k,y+.068*k,z+.028*k],s<0?0xff430d:0x4affc3,.67*k,.62);
}

export function poleLamp(b,[x,y,z],h,r=.017,mat=M.lamp,color=0xffbc51) {
  b.rod(M.steel,[x,y,z],[x,y+h,z],r,7);
  b.rod(M.graphite,[x,y+h-.083,z],[x,y+h,z],r*2.2,8);
  b.rod(mat,[x,y+h,z],[x,y+h+.086,z],r*2.53,8);
  b.glow([x,y+h+.042,z+.038],color,r*52,.94);
}

// A hand-built stencil. The strokes are geometry, so the markings follow
// the same deck as it breaks free and need no external fonts or textures.
const glyph={
  S:[[.95,.95],[.14,.95],[.04,.82],[.04,.57],[.15,.5],[.84,.5],[.96,.43],[.96,.12],[.85,.04],[.02,.04]],
  C:[[.96,.8],[.83,.96],[.17,.96],[.04,.81],[.04,.18],[.16,.04],[.83,.04],[.96,.17]],
  '0':[[.04,.83],[.18,.97],[.84,.97],[.96,.83],[.96,.14],[.82,.02],[.18,.02],[.04,.14],[.04,.83]],
  '1':[[.19,.72],[.61,.96],[.61,.02]], '2':[[.04,.86],[.2,.96],[.82,.96],[.96,.84],[.96,.68],[.04,.04],[.96,.04]],
  '3':[[.04,.96],[.94,.96],[.54,.55],[.95,.46],[.95,.16],[.79,.03],[.03,.03]],
  '4':[[.78,.02],[.78,.97],[.02,.32],[.98,.32]],
  '5':[[.97,.97],[.05,.97],[.05,.52],[.78,.52],[.96,.42],[.96,.16],[.83,.03],[.06,.03]],
  '7':[[.01,.96],[.99,.96],[.31,.01]],
  '8':[[.17,.5],[.05,.61],[.05,.85],[.16,.96],[.84,.96],[.95,.85],[.95,.6],[.83,.5],[.17,.5],[.04,.39],[.04,.14],[.16,.03],[.84,.03],[.96,.14],[.96,.39],[.83,.5]],
  '9':[[.08,.03],[.82,.03],[.96,.17],[.96,.83],[.82,.96],[.16,.96],[.04,.85],[.04,.61],[.16,.51],[.91,.51]]
};
export function stencil(b,text,p,h,m=M.white,dir=[1,0,0],up=[0,1,0],project=null) {
  for(let i=0;i<text.length;i++) {
    const points=glyph[text[i]];
    if(!points) continue;
    const path=points.map(([x,y])=>p.map((v,j)=>v+h*((.93*(i-(text.length-1)*.5)+(x-.5)*.692+.12*(y-.5))*dir[j]+(y-.5)*up[j])));
    b.tube(m,project?path.map(project):path,(project?.045:.063)*h,5);
  }
}

export function bucket(b,hip,trim=M.cream,leather=M.charcoal) {
  const p=(x,y,z)=>plus(hip,[x,y,z]);
  b.box(M.graphite,p(0,-.151,-.07),[.42,.065,.39],.063);
  b.box(leather,p(0,-.092,-.07),[.489,.12,.45],.068);
  b.box(trim,p(0,.161,.147),[.5,.592,.129],.084,[.125,0,0]);
  b.box(leather,p(0,.17,.106),[.38,.546,.102],.055,[.125,0,0]);
  b.box(trim,p(0,.46,.177),[.37,.137,.137],.048);
  for(const s of sides) {
    b.ball(trim,p(s*.206,.095,.017),[.056,.263,.085],[-.19,0,0],9,5);
    b.rod(M.silver,p(s*.177,-.045,.205),p(s*.142,.351,.254),.009);
    b.box(M.graphite,p(s*.105,.31,.216),[.113,.046,.033],.012,[.12,0,0]);
  }
}

export function shield(b,path,frame=M.graphite) {
  b.strip(M.glass,path);
  b.tube(frame,path.map(p=>p[0]),.024,7);
  b.tube(frame,path.map(p=>p[1]),.015,7);
  b.tube(M.silver,path.map(p=>plus(p[1],[0,.008,0])),.008,6);
  for(const i of [0,path.length-1]) b.rod(frame,...path[i],.016,7);
}

export function prop(b,p,r=.172,direction=1) {
  const hub=b.joint('screw',p);
  hub.rod(M.steel,[0,0,-.09],[0,0,.051],r*.277,9);
  hub.ball(M.silver,[0,0,.055],[r*.28,r*.28,r*.19],null,8,5);
  for(let i=0;i<3;i++){
    const a=TAU*i/3;
    const v=(t,d,z)=>[Math.cos(a+t)*r*d,Math.sin(a+t)*r*d,r*z];
    hub.strip(M.silver,[[v(-.39,.17,-.06),v(.37,.21,.08)],[v(-.54,.68,-.12),v(.22,.83,.153)],[v(-.39,.95,-.06),v(-.14,.98,.048)]]);
  }
  b.book.tick.push((s,dt)=>{
    if(!b.piece.free) hub.node.rotation.z+=direction*(s.throttle || 0)*41*dt;
  });
}

export function rudder(book,[x,y,z],scale=1,tilt=0) {
  const part=book.part('rudder','steering foil',{weight:1.37});
  const pivot=part.joint('tiller',[x,y,z]);
  const p=(a,h,c)=>[a*scale,h*scale,c*scale];
  pivot.rod(M.silver,p(0,.088,0),p(0,-.42,0),.022*scale);
  const section=(h,w,d)=>[p(0,h,-.056),p(w,h,.025),p(.008,h,d),p(-.008,h,d),p(-w,h,.025)];
  pivot.loft(M.graphite,[section(-.048,.042,.31),section(-.618,.035,.251),section(-.67,.026,.18)]);
  pivot.rod(M.silver,p(0,.044,-.09),p(0,.044,.29),.019*scale);
  book.tick.push(s=>{if(!part.piece.free) pivot.node.rotation.y=tilt-(s.steer||0)*.53;});
  return part;
}

export function pennant(b,p,k=1) {
  const beam=b.joint('burgee',p);
  const path=[];
  for(let i=0;i<=6;i++){
    const a=i/6, x=Math.sin(8*a)*k*.052, y=.042*k*a, z=a*k*.69;
    path.push([[x,y+k*.159*(1-a),z],[x,y-k*.157*(1-a),z]]);
  }
  beam.strip(M.red,path);
  beam.strip(M.white,[
    [lerp(path[1][0],path[2][0],.07),lerp(path[1][1],path[2][1],.07)],
    [lerp(path[1][0],path[2][0],.36),lerp(path[1][1],path[2][1],.36)]
  ].map(row=>row.map(t=>plus(t,[.003,0,0]))));
  b.book.tick.push(s=>{
    if(b.piece.free) return;
    beam.node.rotation.y=.24*Math.sin(s.t*5.3)+.12*Math.sin(s.t*14.6);
    beam.node.rotation.x=mix(-.15,.09,Math.sin(s.t*8.2)*.5+.5);
  });
}
