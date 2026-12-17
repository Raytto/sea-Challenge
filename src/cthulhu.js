import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {water} from './sim.js';

// An octopoid head, a mantle of trailing feelers, a scaled torso and folded
// wings. All parts are built in three dimensions, with +Z facing the vessel.
const {sin,cos,max,min,abs,PI}=Math, vec=(...p)=>new T.Vector3(...p);
const ease=(a,b,x)=>{const y=min(1,max(0,(x-a)/(b-a)));return y*y*(3-2*y)};
const vertexShader=`
uniform float time;
varying vec3 N,P,skin;
varying vec2 armUV;
void main(){
  vec3 v=position;
  #ifdef BODY
    float crown=smoothstep(.37,.79,abs(v.x));
    float weight=smoothstep(.13,.40,v.z)*max(.0,.71-v.y);
    v.y+=.047*crown*sin(time*.52+v.x*6.1+v.z*3.2);
    v.x+=.029*crown*sin(v.y*5.6+time*.4+v.x*8.1);
    v.z+=.073*crown*cos(v.y*6.2+time*.63);
    v.x+=.032*sin(time*1.08+v.y*19.+v.x*25.)*weight;
    v.z+=.045*cos(time*1.53+v.y*17.+v.x*18.)*weight;
    v.y+=.0058*sin(time*.93+v.x*4.2)*smoothstep(.0,.6,v.y);
    float mantle=.00145*sin(92.*v.y+sin(v.x*58.+v.z*21.))*sin(77.*v.x+v.y*14.);
    v+=normal*mantle;
  #endif
  vec4 wp=modelMatrix*vec4(v,1.);
  P=wp.xyz;
  N=normalize(mat3(modelMatrix)*normal);
  skin=v;
  // Fold before interpolation so the final ring segment has no UV seam.
  armUV=vec2(uv.x,.5+abs(uv.y-.5));
  gl_Position=projectionMatrix*viewMatrix*wp;
}`;
const fragmentShader=`
uniform float flash,alpha,aggression,time;
varying vec3 N,P,skin;
varying vec2 armUV;
float hash(vec3 p){
  p=fract(p*vec3(.1031,.11369,.13787));
  p+=dot(p,p.yzx+19.19);
  return fract((p.x+p.y)*p.z);
}
float n3(vec3 p){
  vec3 f=fract(p);p=floor(p);f=f*f*(3.-2.*f);
  vec2 d=vec2(0.,1.);
  return mix(mix(mix(hash(p),hash(p+d.yxx),f.x),
    mix(hash(p+d.xyx),hash(p+d.yyx),f.x),f.y),
    mix(mix(hash(p+d.xxy),hash(p+d.yxy),f.x),
    mix(hash(p+d.xyy),hash(p+1.),f.x),f.y),f.z);
}
void main(){
  vec3 view=normalize(cameraPosition-P),n=normalize(N);
  if(!gl_FrontFacing)n=-n;
  vec3 l=normalize(vec3(.46,.92,-.43));
  float key=clamp(dot(n,l)*.55+.43,0.,1.);
  float rim=pow(1.-abs(dot(n,view)),2.5);
  float wet=pow(max(.0,dot(n,normalize(l+view))),32.);
  vec3 p=skin;
  #ifdef ARM
    p*=.018;
  #endif
  float ripple=n3(p*29.)*.47+n3(p*101.)*.33+n3(p*227.)*.2;
  float groove=.5+.5*sin(p.y*262.+p.z*83.+ripple*13.);
  float grain=n3(p*490.)-.5;
  float vein=1.-smoothstep(.012,.051,abs(ripple-.50));
  float ridge=smoothstep(.22,.83,ripple+.056*groove);
  float glint=smoothstep(.62,.76,ripple);
  vec3 col=mix(vec3(.012,.027,.042),vec3(.045,.095,.108),ridge);
  col*=.59+.36*key+.14*groove+.25*grain-.21*vein;
  col+=vec3(.21,.32,.38)*(.33*key*ridge+rim*.43+wet*.52+glint*.35);
  col+=vec3(.33,.55,.63)*flash*(wet*.68+rim*.44+key*.15);
  float dist=length(cameraPosition-P);
  float mist=1.-exp(-.0017*dist);
  vec3 vapor=vec3(.26,.38,.47)+vec3(.24,.32,.41)*flash;
  #ifdef BODY
    // A low cloud bank occludes the feet, with finger-like mist curling
    // up the chest. The brighter light comes from BEHIND the silhouette.
    float column=n3(skin*vec3(6.,9.,3.)+vec3(time*.055,0.,0.));
    float cloud=n3(skin*vec3(8.,27.,5.)+vec3(time*.043,0.,0.));
    float fog=1.-smoothstep(.06,.40,skin.y-.13*column+.24*(cloud-.48));
    float bands=1.-smoothstep(0.,.11,abs(skin.y-.59-.072*column+.062*cloud));
    float lee=smoothstep(.08,.31,skin.z)*(1.-smoothstep(.09,.35,abs(skin.x)));
    col+=vec3(.09,.18,.17)*lee*(rim*1.27+wet*1.17+.21*key);
    float muscle=.18+.63*smoothstep(.34,.66,skin.y);
    col*=.59+.47*muscle;
    col=mix(col,vapor,clamp(.49*mist+.54*fog+.12*bands*column,.0,.93));
    // A faint warm glow around both eyes, attenuated on the back.
    vec3 eye=vec3(abs(skin.x),skin.y,skin.z)-vec3(.082,.682,.24);
    float corona=exp(-length(eye*vec3(14.,32.,14.))*2.1);
    col+=vec3(.77,.29,.063)*corona;
  #elif defined(EYE)
    col=mix(vec3(1.,.68,.246),vec3(1.,.325,.058),aggression);
    col+=vec3(.07,.21,.04)*(flash+.3);
  #else
    // Twin rows of suckers follow the inner bend, changing scale toward
    // the tip. Use path UVs, so their spacing survives the downswing.
    vec2 cup=vec2(fract(armUV.x*34.)-.5,(armUV.y-.5)*10.);
    float lens=length(vec2(cup.x,abs(cup.y)-.54));
    float edge=smoothstep(.36,.41,lens)-smoothstep(.41,.49,lens);
    float pad=1.-smoothstep(.21,.44,lens);
    float inside=1.-smoothstep(.2,.5,abs(armUV.y-.5)*2.);
    col=mix(col,vec3(.153,.165,.151)*(.93+.32*key),inside*.8);
    col=mix(col,vec3(.028,.041,.045),pad);
    col+=vec3(.24,.25,.19)*edge;
    col=mix(col,vapor,mist*.67);
  #endif
  gl_FragColor=vec4(col,alpha);
}`;

function horn(pts,root,tip=.0008,segments=26,spokes=9){
  const path=new T.CatmullRomCurve3(pts.map(p=>vec(...p)));
  const g=new T.TubeGeometry(path,segments,1,spokes,false),a=g.attributes.position;
  const q=vec();
  for(let i=0;i<=segments;i++){
    const t=i/segments,center=path.getPointAt(t);
    const radius=typeof root==='function'?root(t):tip+(root-tip)*(1-t)**.81;
    for(let j=0;j<=spokes;j++){
      const k=i*(spokes+1)+j;
      q.fromBufferAttribute(a,k).sub(center).multiplyScalar(radius).add(center);
      a.setXYZ(k,q.x,q.y,q.z);
    }
  }
  g.computeVertexNormals();
  return g;
}
function anatomy(){
  const pieces=[],eyes=[];
  const body=(x,y,z,w,h,d,tilt=0,rot=0,rx=0,group=pieces)=>{
    const g=new T.SphereGeometry(1,22,16);
    g.scale(w,h,d);g.rotateX(rx);g.rotateY(rot);g.rotateZ(tilt);
    g.translate(x,y,z);group.push(g);
  };
  const add=(...args)=>pieces.push(horn(...args));
  // Massive neck and shoulders, brow, skull and a protruding mouth.
  body(0,.195,-.072,.315,.356,.185);
  body(0,.482,-.056,.151,.26,.125);
  body(0,.776,-.033,.196,.215,.198,.03,0,-.31);
  body(0,.646,.067,.169,.162,.165);
  body(0,.613,.202,.101,.081,.071);
  for(const s of [-1,1]){
    body(.252*s,.297,-.051,.171,.166,.177,.37*s);
    body(.181*s,.398,.031,.153,.134,.107,-.54*s);
    body(.355*s,.125,.043,.116,.217,.118,.34*s);
    body(.081*s,.716,.192,.102,.043,.057,.32*s,-.05*s);
    body(.088*s,.662,.193,.073,.031,.047,.29*s);
    body(.082*s,.682,.236,.036,.0085,.008,.17*s,0,0,eyes);
    body(.121*s,.697,.214,.011,.004,.006,.20*s,0,0,eyes);
    for(let j=0;j<6;j++){
      const u=.019*j;
      add([[s*(.018+u),.711+j*.009,.217-j*.008],[s*(.042+u),.842,.143-u*.44],
        [s*(.022+u),.945,-.014-u*.35],[s*(.067+u),.965-j*.011,-.124-u*.7]],.015,.0022,18,7);
      // Cheek tendrils have individual length and a recurved tip.
      const tail=.065+.052*j+.029*sin(j*4.71+s),x=.016+j*.024;
      add([[s*x,.634-j*.006,.225-j*.012],[s*(x+.016),.526,.328-j*.009],
        [s*(x+.051),.455,.296],[s*(x+.008+.033*sin(j+1)),tail+.17,.316],
        [s*(x+.051+.039*cos(j*2)),tail,.393+.054*sin(j*2.73)],
        [s*(x+.098+.027*cos(j)),tail+.094,.438]],.029+(5-j)*.0034,.002,42,11);
    }
    // Ribbed, scalloped bat-like wings rise behind the head.
    const lines=[];
    for(let j=0;j<=5;j++){
      const t=j/5;
      const controls=[[s*.175,.342,-.151],[s*(.24+.13*t),.584-.17*t,-.26],
        [s*(.37+.197*t),.783-.38*t,-.233],[s*(.425+.246*t),.81-.52*t,-.16-.26*t],
        [s*(.488+.198*t),.893-.75*t,-.079-.47*t]];
      add(controls,.037,.0006,24,8);lines.push(new T.CatmullRomCurve3(controls.map(p=>vec(...p))));
    }
    const g=new T.PlaneGeometry(1,1,30,14),a=g.attributes.position;
    for(let j=0;j<=14;j++)for(let i=0;i<=30;i++){
      const k=min(4,Math.floor(i/6)),t=i/6-k,f=j/14;
      const w=f*(1-.116*sin(PI*t)*f*f);
      const p=lines[k].getPoint(w).lerp(lines[k+1].getPoint(w),t);
      a.setXYZ(31*j+i,p.x,p.y,p.z-.025*sin(t*PI));
    }
    g.computeVertexNormals();pieces.push(g);
    // No two surface breaks or tips follow the same spiral.
    const tendrils=s<0?[
      [[.24,-.18,-.18],[.31,.06,-.13],[.35,.39,-.06],[.44,.58,.06],[.64,.66,.1],
        [.738,.565,.07],[.722,.44,.12],[.64,.393,.21],[.594,.429,.26],[.61,.476,.26]],
      [[.31,-.12,.002],[.39,.06,.06],[.486,.264,.12],[.61,.361,.24],[.708,.326,.26],
        [.77,.183,.2],[.852,.148,.12],[.94,.203,.067],[.91,.281,.025],[.872,.273,.04]],
      [[.27,-.17,.21],[.32,.025,.32],[.36,.131,.46],[.431,.243,.394],[.455,.22,.37],
        [.46,.164,.43],[.412,.13,.479]]
    ]:[
      [[.29,-.21,-.12],[.43,.07,-.15],[.467,.48,-.021],[.536,.676,.13],[.637,.77,.081],
        [.75,.742,.01],[.782,.706,-.056],[.827,.65,-.118],[.883,.672,-.08],[.883,.712,-.03]],
      [[.24,-.16,-.053],[.472,.026,.012],[.536,.175,.051],[.62,.397,.075],[.76,.471,.105],
        [.843,.434,.129],[.883,.369,.069],[.859,.237,.04],[.795,.224,.052],[.781,.295,.11]],
      [[.28,-.09,.13],[.421,.098,.309],[.489,.262,.402],[.565,.274,.43],[.595,.203,.401],
        [.59,.129,.35],[.578,.074,.334]]
    ];
    for(const [k,points] of tendrils.entries()){
      add(points.map(([x,y,z])=>[s*x,y,z]),t=>.0028+(.076-.011*k)*(1-t)**.98*(1+.049*sin(t*169)),0,k===2?53:95,12);
    }
    for(let j=0;j<4;j++){
      const k=j*.036;
      add([[s*(.272+k),.16,.106],[s*(.339+k),.202,.194],[s*(.39+k),.161,.268],
        [s*(.382+k),.065,.307],[s*(.356+k),.056,.337]],.027,.001,17,8);
    }
  }
  const collect=parts=>{
    const joint=mergeGeometries(parts);
    for(const p of parts)p.dispose();
    return joint;
  };
  return {mantle:collect(pieces),eyes:collect(eyes)};
}

// A continuous, deforming mesh with moving cross-sections. The sweep passes
// through the simulator's locked target, so evasive turns visibly dodge it.
function strikingArm(material){
  const n=96,segments=26;
  const g=new T.BufferGeometry(),p=new Float32Array((n+1)*segments*3),indices=[];
  const attr=new T.BufferAttribute(p,3).setUsage(T.DynamicDrawUsage);
  g.setAttribute('position',attr);
  const uv=new Float32Array((n+1)*segments*2);
  for(let i=0;i<=n;i++)for(let j=0;j<segments;j++){
    const k=i*segments+j;
    uv[k*2]=i/n;uv[k*2+1]=j/segments;
  }
  g.setAttribute('uv',new T.BufferAttribute(uv,2));
  for(let i=0;i<n;i++)for(let j=0;j<segments;j++){
    const a=i*segments+j,b=i*segments+(j+1)%segments;
    indices.push(a,b,a+segments,b,b+segments,a+segments);
  }
  g.setIndex(indices);
  const mesh=new T.Mesh(g,material);mesh.frustumCulled=false;
  const control=Array.from({length:7},()=>vec()),path=new T.CatmullRomCurve3(control);
  const a=vec(),b=vec(),tangent=vec(),normal=vec(),binormal=vec();
  function sweep(m,y,t){
    const heavy=m.phase==='slam',p=m.progress,h=m.height;
    const tx=m.targetX,tz=m.targetZ,ty=m.targetY||0;
    const L=max(1,Math.hypot(tx-m.x,tz-m.z));
    const fx=(tx-m.x)/L,fz=(tz-m.z)/L,side=m.side||1;
    const ox=-fz*side,oz=fx*side;
    const hit=heavy?.75:.65;
    const reach=ease(.01,hit-.075,p),retreat=ease(hit+.06,1,p);
    const windup=ease(0,hit-.22,p)*(1-ease(hit-.21,hit,p));
    const strike=ease(hit-.21,hit,p),slip=ease(hit,hit+.19,p);
    const arc=heavy?1-.9*strike+slip*.38:1-.87*strike;
    const z0=reach*(1-retreat),size=m.size;
    const base=(i,f,u,rise)=>control[i].set(m.x+f*fx+u*ox,rise,m.z+f*fz+u*oz);
    base(0,0,0,y+.238*h);
    base(1,L*.23,h*.31,y+.186*h+windup*h*.28);
    base(2,L*.5,h*.29,y+.15*h+z0*h*.38*arc);
    // The elbow folds back on itself above a telegraphed strike point.
    const arm=heavy?17:13,sink=retreat*19;
    const centerY=y*(1-z0)+ty*z0;
    const baseZ=L*(.28+.72*z0);
    const startSide=h*.35*(1-z0);
    const dev=heavy?arm*(1-strike)*1.1-2*slip:arm*(1-strike)*1.67-11*slip;
    base(3,baseZ-(heavy?36:32),startSide+arm*1.65,centerY+windup*36+z0*16-sink);
    base(4,baseZ-(heavy?3:9),startSide+dev+5,centerY-4*(1-z0)+windup*(heavy?45:15)+z0*(heavy?9:6)-sink);
    base(5,baseZ,startSide+dev,centerY+windup*(heavy?43:11)+(1-z0)*-9+slip*5-sink);
    base(6,baseZ+(heavy?10:6),startSide+dev+(heavy?-7:-5),centerY+windup*(heavy?48:9)+z0*(heavy?10:3.2)-sink);
    const scale=ease(0,.094,p)*(1-ease(.93,1,p));
    for(let i=0;i<=n;i++){
      const u=i/n;
      path.getPoint(u,a);path.getPoint(max(0,u-.0045),b);
      path.getPoint(min(1,u+.0045),tangent).sub(b).normalize();
      if(i===0)normal.set(fz,0,-fx);
      binormal.crossVectors(tangent,normal).normalize();normal.crossVectors(binormal,tangent).normalize();
      const hammer=heavy?2.53*Math.exp(-((u-.816)**2)*172.):.4;
      const radius=scale*(.08+size*((heavy?7.68:5.34)*(1-u)**.83+hammer))*(1+.055*sin(u*219+t*.9));
      for(let j=0;j<segments;j++){
        const r=2*PI*j/segments,cs=cos(r)*radius,sn=sin(r)*radius;
        attr.setXYZ(i*segments+j,a.x+cs*normal.x+sn*binormal.x,a.y+cs*normal.y+sn*binormal.y,a.z+cs*normal.z+sn*binormal.z);
      }
    }
    attr.needsUpdate=true;g.computeVertexNormals();
  }
  return {mesh,sweep};
}

export function oldOnes(scene){
  const geo=anatomy(),pool=[];
  function create(){
    const root=new T.Group(),form=new T.Group();
    const uniforms={time:{value:0},alpha:{value:0},flash:{value:0},aggression:{value:0}};
    function ink(defines){
      return new T.ShaderMaterial({defines,vertexShader,fragmentShader,uniforms,transparent:true,
        depthWrite:true,side:T.DoubleSide,forceSinglePass:true,toneMapped:false});
    }
    const mantle=new T.Mesh(geo.mantle,ink({BODY:1})),eyes=new T.Mesh(geo.eyes,ink({EYE:1}));
    const arm=strikingArm(ink({ARM:1}));
    mantle.renderOrder=1;eyes.renderOrder=2;arm.mesh.renderOrder=3;
    form.add(mantle,eyes);root.add(form,arm.mesh);scene.add(root);
    const instance={root,form,uniforms,arm};pool.push(instance);return instance;
  }
  // Share static skin and wing geometry between every creature.
  create();
  return (s,t,light,flash,dive,hidden,death)=>{
    let index=0,seen=false,threat=0;
    if(!hidden&&death<2&&dive<.05){
      for(const m of s.monsters||[]){
        const strength=m.alpha*(m.distant?light:1)*(1-ease(1.45,2,death));
        if(strength<.012)continue;
        const entry=pool[index++]||create(),{root,form,uniforms,arm}=entry;
        const y=-.031*m.height+.72*sin(t*.61+m.id)+min(4,max(-2,water(s,m.x,m.z)*.14));
        root.visible=true;
        form.position.set(m.x,y,m.z);
        form.rotation.y=Math.atan2(s.x-m.x,s.z-m.z);
        form.scale.setScalar(m.height);
        uniforms.time.value=t;uniforms.alpha.value=min(1,strength);
        uniforms.flash.value=flash;
        uniforms.aggression.value=m.phase!=='idle'?1:m.angered?.65:.03;
        const current=death?{...m,progress:min(1,m.progress+death/(m.phase==='slam'?4:2.8))}:m;
        arm.mesh.visible=m.phase!=='idle'&&current.progress<1;
        if(arm.mesh.visible){arm.sweep(current,y,t);threat=m.phase==='scratch'?1:2}
        seen=true;
      }
    }
    for(let i=index;i<pool.length;i++)pool[i].root.visible=false;
    return {seen,threat};
  };
}
