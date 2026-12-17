import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {timing,armRadius,whipPoint} from './encounters.js';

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
    float tendrils=smoothstep(.275,.38,v.z);
    v.y+=.027*tendrils*sin(v.x*17.+time*.253+2.4*v.z);
    v.x+=.015*tendrils*cos(v.y*14.+time*.27);
    float weight=smoothstep(.13,.40,v.z)*max(.0,.71-v.y);
    v.x+=.012*sin(v.y*16.+v.z*11.)*smoothstep(.72,.98,v.y);
    v.y+=.047*crown*sin(time*.162+v.x*6.1+v.z*3.2);
    v.x+=.029*crown*sin(v.y*5.6+time*.124+v.x*8.1);
    v.z+=.073*crown*cos(v.y*6.2+time*.142);
    v.x+=.032*sin(time*.21+v.y*19.+v.x*25.)*weight;
    v.z+=.045*cos(time*.27+v.y*17.+v.x*18.)*weight;
    v.y+=.0058*sin(time*.152+v.x*4.2)*smoothstep(.0,.6,v.y);
    float mantle=.00145*sin(92.*v.y+sin(v.x*58.+v.z*21.))*sin(77.*v.x+v.y*14.);
    v+=normal*mantle;
  #endif
  // The brow projects past the skull. Above it the mantle recedes by
  // almost a kilometre; the eyes stay on the same leading plane as the lids.
  skin=v;
  #ifndef ARM
    float back=smoothstep(-.015,.40,-v.z+.054);
    float skull=smoothstep(.655,.875,v.y);
    v.z+=.060*smoothstep(.015,.231,v.z)-back*.38-skull*.096;
    v.x+=.053*skull*back+.028*back*sin(v.y*8.);
    // Leave the face at anatomical width. Only the long, outer arms fan
    // out along the horizon. Smooth widening avoids a seam at the cheeks.
    v.x*=1.+.43*smoothstep(.23,.73,abs(v.x));
    v.y+=max(v.y-.717,0.)*.50;
    v.y+=.074*smoothstep(.28,.65,abs(v.x))*smoothstep(.30,.66,v.y);
    v.z-=.25*smoothstep(.53,.85,abs(v.x))*back;
  #endif
  vec4 wp=modelMatrix*vec4(v,1.);
  P=wp.xyz;
  N=normalize((normalMatrix*normal)*mat3(viewMatrix));
  // Fold before interpolation so the final ring segment has no UV seam.
  armUV=vec2(uv.x,.5+abs(uv.y-.5));
  gl_Position=projectionMatrix*viewMatrix*wp;
}`;
const fragmentShader=`
uniform float flash,alpha,aggression,time,rangeM;
uniform vec3 flareDir;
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
  float rim=pow(max(0.,1.-abs(dot(n,view))),2.5);
  float wet=pow(max(.0,dot(n,normalize(l+view))),32.);
  vec3 p=skin;
  #ifdef ARM
    float turn=armUV.y*6.28318;
    p=vec3(armUV.x*10.,cos(turn),sin(turn))*.74;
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
  float mist=1.-exp(-.00128*dist);
  vec3 vapor=vec3(.26,.38,.47)+vec3(.24,.32,.41)*flash;
  // Extinction depends on the actual depth at this fragment, not the
  // distance to an object's origin. Far ridges vanish before the feelers.
  float depth=dist/max(1.,rangeM);
  float air=smoothstep(.50,1.69,depth);
  float high=smoothstep(.32,.73,-view.y);
  float lightPath=pow(max(0.,dot(-view,flareDir)),8.)*flash;
  float transmittance=1.-(.042+.67*air+.10*high)*(1.-.58*lightPath);
  #ifdef BODY
    float local=pow(max(0.,dot(-view,flareDir)),12.);
    float strip=smoothstep(-.23,.89,dot(n,normalize(flareDir+vec3(.0,.33,.0))));
    float wetEdge=strip*(.19+.81*ridge)*(.4+rim+wet*.84);
    vec3 black=mix(vec3(.004,.010,.020),vec3(.06,.108,.152),air);
    col=black+col*(.13-.07*air)+wetEdge*vec3(.022,.039,.054);
    float scar=smoothstep(.57,.69,ripple+.05*groove);
    col+=vec3(.41,.62,.89)*flash*local*(.032+.93*wetEdge+.55*rim+.115*scar);
    col+=vec3(.056,.093,.14)*lightPath*(1.-air)*key;
    float relief=smoothstep(.08,.325,skin.z);
    col*=.81+.19*relief;
    float beard=smoothstep(.25,.36,skin.z)*smoothstep(.18,.46,skin.y);
    col=mix(col,col*.47+vec3(.006,.015,.023)+
      vec3(.067,.115,.145)*(.12+.41*key+.43*rim+1.53*lightPath)*(.56+.44*ridge),beard);
    vec3 eye=vec3(abs(skin.x),skin.y,skin.z)-vec3(.082,.682,.24);
    float corona=exp(-length(eye*vec3(23.,39.,17.))*2.4);
    col+=vec3(.42,.117,.013)*corona;
    // Ridges catch light through a narrow break; the unlit side is a silhouette.
    col+=vec3(.064,.103,.124)*rim*(.22+.46*relief+.43*local)*(1.-air);
    col+=vec3(.18,.28,.36)*flash*relief*key*(.22+rim*.64+.20*ridge);
    float crease=1.-smoothstep(.032,.127,abs(skin.y-.685));
    col*=1.-crease*relief*.31;
  #elif defined(EYE)
    col=mix(vec3(.88,.32,.061),vec3(1.,.48,.108),aggression);
    col+=vec3(.29,.24,.12)*lightPath;
    transmittance=.974;
  #else
    // Twin rows of suckers follow the inner bend, changing scale toward
    // the tip. Use path UVs, so their spacing survives the downswing.
    float q=armUV.x;
    float row=q*24.+q*q*18.;
    vec2 cup=vec2(fract(row+.08*ripple)-.5,(armUV.y-.5)*10.+.12*(ridge-.5));
    float lens=length(vec2(cup.x,abs(cup.y)-.54));
    float edge=smoothstep(.26,.388,lens)-smoothstep(.388,.48,lens);
    float pad=1.-smoothstep(.21,.44,lens);
    float inside=1.-smoothstep(.15,.43,abs(armUV.y-.5)*2.);
    float pads=smoothstep(.04,.21,q)*(1.-smoothstep(.925,1.,q));
    col=mix(col,vec3(.133,.158,.156)*(.78+.42*key),inside*.68*pads);
    col=mix(col,vec3(.021,.034,.047)+.031*ridge,pad*pads);
    col+=vec3(.14,.174,.173)*edge*pads*(.41+.34*key+.47*ridge+cup.y*.21);
    col=mix(col,vec3(.13,.21,.275)+.22*vapor*flash,mist*.68);
    // Fade only a near-plane intersection on an orbit under the arm.
    if(dist<2.||armUV.x<.003)discard;
  #endif
  #ifdef ARM
    gl_FragColor=vec4(col,alpha*smoothstep(2.,5.5,dist)*smoothstep(.005,.173,armUV.x));
  #else
    #ifdef BODY
      // Moonless ambient light reveals the mass, with no filigree.
      // A short directional shaft restores texture below the flash only.
      float reveal=smoothstep(.01,.52,lightPath);
      col=mix(vec3(.003,.009,.016)+air*vec3(.012,.020,.027)+
          vec3(.17,.044,.003)*corona,col,.135+.865*reveal);
    #endif
    float opacity=alpha*clamp(transmittance,.035,1.);
    gl_FragColor=vec4(col*opacity,opacity);
  #endif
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
    const g=new T.SphereGeometry(1,28,19);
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
    body(.082*s,.682,.236,.011,.0064,.012,.22*s,0,0,eyes);
    for(let j=0;j<6;j++){
      const u=.019*j;
      add([[s*(.018+u),.711+j*.009,.217-j*.008],[s*(.042+u),.842,.143-u*.44],
        [s*(.022+u),.945,-.014-u*.35],[s*(.067+u),.965-j*.011,-.124-u*.7]],.015,.0022,18,7);
      // The outer facial arms arch against the gaps above the shoulders.
      // Shorter threads catch a sliver of backlight under the cheek.
      const tail=.245+.037*j+.046*sin(j*4.71+s),x=.016+j*.024;
      const reach=.073+j*.041,flex=.041*sin(j*5.81+s);
      add([[s*x,.661-j*.003,.225-j*.012],
        [s*(x+.012),.594+.016*sin(j),.302-j*.006],
        [s*(x+.014*j),.522+.052*j/6,.322+.023*cos(j)],
        [s*(reach+flex),tail+.073,.384+.03*sin(j)],
        [s*(reach+.033+flex),tail,.363+.03*sin(j*2.73)],
        [s*(reach+.064+flex),tail+.052+.047*sin(j*1.35+s),.432]],.022+(5-j)*.0017,.0012,46,13);
    }
    // A pair of especially long feelers surfacing through the cloud bank.
    add([[s*.125,.635,.203],[s*.171,.588,.282],[s*.184,.527,.331],
      [s*.281,.553,.37],[s*.377,.538,.354],[s*.399,.424,.342],
      [s*.347,.359,.397],[s*.322,.423,.405]],u=>.001+.033*(1-u)**1.16,0,63,12);
    // Ribbed, scalloped bat-like wings rise behind the head.
    const lines=[];
    for(let j=0;j<=5;j++){
      const t=j/5;
      const controls=[[s*.175,.342,-.151],[s*(.24+.13*t),.584-.17*t,-.26],
        [s*(.37+.197*t),.696-.35*t,-.233],[s*(.425+.246*t),.745-.52*t,-.16-.26*t],
        [s*(.488+.198*t),.749-.61*t,-.079-.47*t]];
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
    // A nearer arch stands in front of the far wing and the raised
    // tendrils. The tip curls back through wisps on its way into the sea.
    const arc=s<0?[
      [.14,-.1,.032],[.24,.42,.026],[.30,.617,.16],[.368,.733,.215],
      [.44,.767,.22],[.478,.706,.21],[.453,.642,.164],[.421,.643,.139],[.414,.695,.152]
    ]:[
      [.13,-.11,.19],[.14,.277,.21],[.206,.506,.265],[.28,.619,.252],
      [.372,.599,.18],[.417,.652,.12],[.427,.711,.133],[.416,.744,.164],[.402,.754,.17]
    ];
    add(arc.map(([x,y,z])=>[s*x,y,z]),t=>.00081+.063*(1-t)**1.29*(1.+.035*sin(t*148)),0,88,14);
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
      add(points.map(([x,y,z])=>[s*x,y,z]),t=>.0011+(.087-.012*k)*(1-t)**1.14*(1+.049*sin(t*169)),0,k===2?53:95,12);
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
  const n=182,segments=24;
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
  const pts=Array.from({length:n+1},()=>vec());
  const tangent=vec(),normal=vec(),binormal=vec();
  const normals=new T.BufferAttribute(new Float32Array(p.length),3).setUsage(T.DynamicDrawUsage);
  g.setAttribute('normal',normals);
  const cs=Float32Array.from({length:segments},(_,j)=>cos(2*PI*j/segments));
  const sn=Float32Array.from({length:segments},(_,j)=>sin(2*PI*j/segments));
  function sweep(m,t){
    // Nonuniform rings resolve the pointed tip and guarantee a vertex
    // ring precisely on the part which the authoritative model contacts.
    const at=Math.round(n*.81);
    const coord=i=>i<=at?m.contactU*i/at:m.contactU+(1-m.contactU)*(i-at)/(n-at);
    for(let i=0;i<=n;i++)whipPoint(m,coord(i),pts[i]);
    const scale=ease(0,.12,m.progress)*(1-ease(.87,1,m.progress));
    normal.set(m.targetZ-m.z,0,m.x-m.targetX).normalize();
    for(let i=0;i<=n;i++){
      const a=pts[i],u=coord(i);
      tangent.subVectors(pts[min(n,i+1)],pts[max(i-1,0)]).normalize();
      binormal.crossVectors(tangent,normal).normalize();normal.crossVectors(binormal,tangent).normalize();
      const radius=scale*armRadius(m,u)*(1+.028*sin(u*219+t*.35)*min(1,abs(i-at)));
      for(let j=0;j<segments;j++){
        const k=i*segments+j;
        const dx=cs[j]*normal.x+sn[j]*binormal.x;
        const dy=cs[j]*normal.y+sn[j]*binormal.y;
        const dz=cs[j]*normal.z+sn[j]*binormal.z;
        uv[k*2]=u;
        normals.setXYZ(k,dx,dy,dz);
        attr.setXYZ(k,a.x+radius*dx,a.y+radius*dy,a.z+radius*dz);
      }
    }
    g.attributes.uv.needsUpdate=true;attr.needsUpdate=true;normals.needsUpdate=true;
  }
  return {mesh,sweep};
}

// An individual keeps its proportions in metres, even at point-blank range.
// Perspective and weather decide how much of the crown fits in the view.
export function silhouette(height){
  const scale=1.37*height;
  return {scale,eye:.355*height,depth:1.04*height};
}

export function oldOnes(scene){
  // Render the silhouette in its own depth pass. The sky then composites it
  // *between* storm layers, with an optical blur instead of a cut-out edge.
  // The attacking tentacle stays in world space and shares depth with ships.
  const geo=anatomy(),pool=[],backdrop=new T.Scene();
  const film=new T.WebGLRenderTarget(1,1,{depthBuffer:true,minFilter:T.LinearFilter,magFilter:T.LinearFilter});
  const layer={behemoth:{value:film.texture},viewport:{value:new T.Vector2()},veil:{value:0}};
  function create(){
    const form=new T.Group();
    const uniforms={rangeM:{value:1},time:{value:0},alpha:{value:0},flash:{value:0},aggression:{value:0},flareDir:{value:vec()}};
    function ink(defines){
      return new T.ShaderMaterial({defines,vertexShader,fragmentShader,uniforms,transparent:!!defines.ARM,
        depthWrite:true,side:T.DoubleSide,forceSinglePass:true,toneMapped:false});
    }
    const mantle=new T.Mesh(geo.mantle,ink({BODY:1})),eyes=new T.Mesh(geo.eyes,ink({EYE:1}));
    const arm=strikingArm(ink({ARM:1}));
    mantle.renderOrder=1;eyes.renderOrder=2;arm.mesh.renderOrder=3;
    form.add(mantle,eyes);backdrop.add(form);scene.add(arm.mesh);
    const instance={form,uniforms,arm};pool.push(instance);return instance;
  }
  create();
  function paint(renderer,camera,dim){
    if(!layer.veil.value)return;
    layer.viewport.value.copy(dim);
    const ratio=min(.68,550/dim.y);
    film.setSize(max(1,Math.round(dim.x*ratio)),max(1,Math.round(dim.y*ratio)));
    renderer.setRenderTarget(film);renderer.setClearColor(0,0);
    renderer.render(backdrop,camera);
    renderer.setRenderTarget(null);renderer.setClearColor(0x162735,1);
  }
  function tick(s,t,dir,flash,dive,hidden,death){
    let index=0,threat=0,soft=0;
    if(!hidden&&death<2&&dive<.98){
      for(const m of s.monsters||[]){
        const strength=m.alpha*(1-ease(1.45,2,death))*(1-ease(.30,.98,dive));
        if(strength<=0)continue;
        const {form,uniforms,arm}=pool[index++]||create();
        const d=max(1,Math.hypot(s.x-m.x,s.z-m.z));
        const {scale,eye,depth}=silhouette(m.height);
        form.visible=true;
        form.position.set(m.x,eye-.682*scale+1.27*sin(t*.16+m.id),m.z);
        form.rotation.y=Math.atan2(s.x-m.x,s.z-m.z)+.132*(m.side||1);
        form.scale.set(scale,scale,depth);
        uniforms.rangeM.value=d;
        uniforms.time.value=t;uniforms.alpha.value=strength;
        uniforms.flash.value=flash;uniforms.flareDir.value.copy(dir);
        uniforms.aggression.value=m.phase!=='idle'?1:m.angered?.65:.03;
        const current=death&&m.phase!=='idle'?{...m,progress:min(1,m.progress+60*death/timing[m.phase].frames)}:m;
        arm.mesh.visible=m.phase!=='idle'&&current.progress<1;
        if(arm.mesh.visible){arm.sweep(current,t);threat=m.phase==='scratch'?1:2}
        soft=max(soft,m.distant?1:.56);
      }
    }
    for(let i=index;i<pool.length;i++){pool[i].form.visible=false;pool[i].arm.mesh.visible=false}
    layer.veil.value=soft;
    return {seen:index>0,threat};
  }
  return {paint,tick,layer};
}
