import * as T from 'three';
import {WAVE_GLSL,updateWaves} from './sim.js';

// The same periodic spectrum drives the tiny glitter normals and the foam cells.
// Neither normal maps nor light positions are baked into the moving wave train.
function capillaryTexture(){
  const size=512, field=new Float32Array(size*size), film=new Float32Array(field.length);
  let seed=673;
  function rng(){ seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296 }
  for(let k=4;k<=512;k*=2){
    const seedGrid=Float32Array.from({length:k*k},rng), r=k/size;
    for(let y=0;y<size;y++){
      const y0=Math.floor(y*r), y1=(y0+1)%k;
      let v=y*r-y0; v*=v*(3-2*v);
      for(let x=0;x<size;x++){
        const x0=Math.floor(x*r),x1=(x0+1)%k, i=y*size+x;
        let u=x*r-x0;u*=u*(3-2*u);
        const n=(seedGrid[y0*k+x0]*(1-u)+seedGrid[y0*k+x1]*u)*(1-v)
            +(seedGrid[y1*k+x0]*(1-u)+seedGrid[y1*k+x1]*u)*v-0.5;
        field[i]+=n*Math.pow(4/k,.82);
        film[i]+=n*Math.pow(4/k,.31);
      }
    }
  }
  const out=new Uint8Array(size*size*4), V=(x,y)=>field[((y+size)%size)*size+(x+size)%size];
  for(let y=0;y<size;y++) for(let x=0;x<size;x++){
    const i=y*size+x, N=(v)=>Math.max(0,Math.min(255,v*255));
    out[i*4]=N(.5+(V(x+1,y)-V(x-1,y))*9);
    out[i*4+1]=N(.5+(V(x,y+1)-V(x,y-1))*9);
    out[i*4+2]=N(.5+.64*film[i]);out[i*4+3]=N(.5+field[i]);
  }
  const tex=new T.DataTexture(out,size,size,T.RGBAFormat);
  tex.wrapS=tex.wrapT=T.RepeatWrapping;tex.magFilter=T.LinearFilter;
  tex.minFilter=T.LinearMipmapLinearFilter;tex.generateMipmaps=true;tex.needsUpdate=true;
  return tex;
}

const common = `
uniform sampler2D clouds, ripples;
uniform vec4 vessel; // x,z,bearing,speed
uniform vec4 shape; // beam,length,alive,sea level intensity
uniform vec3 flareDir;
uniform float clockT, flash, dive;
uniform vec2 drift;
const vec3 foglight=vec3(.28,.40,.49);
vec3 sky(vec3 dir, float rough){
  float a=atan(dir.x,-dir.z)*.159154943+0.567 + .025*sin(clockT*.028);
  float h=asin(clamp(dir.y,-1.,1.))*.61;
  vec2 tc=vec2(fract(a),.10+max(0.,h));
  // Blend the two lateral edges of the panoramic source at the back.
  vec3 dome=texture2D(clouds,tc,rough).rgb;
  float seam=smoothstep(.0,.05,min(tc.x,1.-tc.x));
  if(seam<1.)dome=mix(texture2D(clouds,vec2(fract(a+.625),tc.y),rough).rgb*.67,dome,seam);
  dome*=vec3(1.05,1.12,1.16)*mix(1.0,.78,shape.w);
  float air=exp(-max(0.,dir.y)*14.);
  dome=mix(dome,foglight,air*.9);
  float storm=clamp(dot(dir,flareDir),0.,1.);
  dome+=vec3(.49,.67,.87)*flash*(.14+.65*pow(storm,7.)+.62*pow(storm,40.));
  return dome;
}
vec3 waterFog(vec3 dir){
  float ray=max(0., dot(dir,normalize(vec3(.23,.89,-.4))));
  float halo=pow(ray,4.);
  vec3 c=mix(vec3(.003,.026,.054),vec3(.022,.19,.235),pow(max(dir.y,0.),.66));
  c+=vec3(.19,.51,.57)*halo*(.66+.25*sin(dir.x*71.+dir.z*29.+clockT*.4)+.1*sin(dir.x*127.-clockT));
  // Slanted columns of scattered light seen from below a heaving surface.
  vec2 lens=vec2(dir.x,dir.z)/(abs(dir.y)+.56);
  float shaft=texture2D(ripples,lens*vec2(.44,.061)+vec2(.035,-.019)*clockT,3.).a;
  float fleck=texture2D(ripples,lens*vec2(1.63,.14)-vec2(.048,.021)*clockT,2.).b;
  float light=smoothstep(.44,.84,.71*shaft+.29*fleck);
  c+=vec3(.069,.24,.31)*light*smoothstep(-.57,.52,dir.y)*(.37+.83*halo);
  return c*exp(-.038*dive);
}
`;

// A camera-centred nonuniform grid keeps resolution in the wake and at the waterline.
function seaMesh(n){
  const verts=new Float32Array((n+1)**2*3),faces=[];
  function warp(x){return x*(22.+x*x*(156.+780.*x*x*x*x))}
  for(let j=0;j<=n;j++)for(let i=0;i<=n;i++){
    const k=j*(n+1)+i;
    verts[3*k]=warp(2*i/n-1);verts[3*k+2]=warp(2*j/n-1);
    if(i<n&&j<n)faces.push(k,k+n+1,k+1,k+1,k+n+1,k+n+2);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.BufferAttribute(verts,3));g.setIndex(faces);return g;
}

const oceanVS = WAVE_GLSL + `
uniform vec4 vessel, shape, contact;
uniform vec2 framing;
uniform float clockT;
varying vec3 worldP;
varying vec3 surf;
void main(){
  vec2 p=position.xz+vessel.xy;
  vec4 s=seaSurface(p);
  // On near-vertical seas a point-height field can otherwise project a
  // breaking wall straight through the gun deck. Displace water around
  // the wetted envelope by interpolating to the five-point support plane.
  vec2 bow=vec2(sin(vessel.z),-cos(vessel.z)),abeam=vec2(-bow.y,bow.x);
  vec2 q=vec2(dot(position.xz,bow),dot(position.xz,abeam));
  float hullDistance=length(q/vec2(shape.y*.56,shape.x*.76));
  float displacement=(1.-smoothstep(.82,2.2,hullDistance))*contact.w;
  vec2 plane=contact.y*bow+contact.z*abeam;
  float simulated=contact.x+dot(position.xz,plane);
  s.x=mix(s.x,simulated,displacement);
  surf=vec3(mix(s.zw,plane,displacement),s.y);
  // Cut a sightline only into the *back* of the crest between the
  // camera and the stern. The camera never needs to jump up a wave.
  // Beyond the hull the full, simulated wave wall stays intact.
  vec2 boom=cameraPosition.xz-vessel.xy;
  float boomLength=max(.01,length(boom));
  float k=dot(boom,position.xz)/(boomLength*boomLength);
  float across=abs(dot(vec2(-boom.y,boom.x),position.xz))/boomLength;
  float radius=shape.x*.63+shape.y*.20+.34;
  float ramp=smoothstep(.01,.54,k)*(1.-smoothstep(1.3,1.88,k));
  float gap=(1.-smoothstep(radius,radius*2.7+1.7,across))*ramp*framing.y;
  float roof=mix(framing.x-.23,cameraPosition.y-1.92,clamp(k,.0,1.33));
  float lower=smoothstep(-.25,.83,s.x-roof)*gap;
  s.x=mix(s.x,min(s.x,roof),gap);
  surf.xy=mix(surf.xy,boom*(cameraPosition.y-framing.x-1.69)/(boomLength*boomLength),lower);
  surf.z*=1.-lower*.68;
  float detail = sin(dot(p,vec2(2.59,1.51))-clockT*4.6)*.045+sin(dot(p,vec2(-.95,3.76))-clockT*5.2)*.028;
  float dst=length(position.xz);
  float crestRuffle=(.51*sin(p.x*1.33+clockT*2.+sin(p.y*.71))+.45*cos(p.x*.73-p.y*.28)+.26*sin(p.y*1.12-clockT))*
      s.y*min(1.33,uSeaPacket.y*.036)*smoothstep(11.,45.,dst);
  worldP=vec3(p.x,s.x+detail*(1.-smoothstep(25.,63.,dst))+crestRuffle*(1.-gap),p.y);
  gl_Position = projectionMatrix*viewMatrix*vec4(worldP,1.);
}
`;

const oceanFS = common+`
varying vec3 worldP;
varying vec3 surf;
void main(){
  vec3 eye=cameraPosition-worldP;
  float dst=max(.01,length(eye));eye/=dst;
  vec2 p=worldP.xz;
  float t=clockT;
  // Advect different scales over the face instead of gluing white stripes to a crest.
  vec2 q=vec2(p.x+worldP.y*.33,p.y-worldP.y*.58);
  vec4 a=texture2D(ripples,q*.036+vec2(t*.008,-t*.047));
  vec4 b=texture2D(ripples,(q.yx+2.0*a.rg)*vec2(.078,-.079)+vec2(-t*.123,.015*t));
  vec4 c=texture2D(ripples,(q+vec2(a.a,b.a)*1.3)*.29+vec2(.07*t,-.27*t));
  // On the back of a breaking wall a flat XZ map stretches into lines.
  // Cross-fade into a vertical projection with its own tumbling foam.
  float wall=smoothstep(.68,1.67,length(surf.xy));
  if(wall>.001){
    vec2 vertical=vec2(p.x-.28*p.y,worldP.y+.08*p.y);
    vec4 v1=texture2D(ripples,vertical*.032+vec2(.01,.043)*t);
    vec4 v2=texture2D(ripples,(vertical+.94*v1.rg)*.092+vec2(-.03,.134)*t);
    a=mix(a,v1,wall);b=mix(b,v2,wall);
    c=mix(c,texture2D(ripples,vertical*.27+v2.rg*.34+vec2(.039,.22)*t),wall);
  }
  float f=clamp(a.b*.52+b.b*.33+c.b*.28,0.,1.);
  vec2 ripple=((a.rg-.5)*.74+(b.gr-.5)*.54+(c.rg-.5)*.38)*(.51+shape.w*.50);
  vec3 normal=normalize(vec3(-surf.x,1.,-surf.y));
  normal=normalize(normal+vec3(ripple.x,.0,ripple.y));
  if(dive>.02){
    vec3 sub=waterFog(-eye);
    vec3 underside=mix(sub,vec3(.38,.77,.84),(.1+f*.95)*max(0.,-eye.y));
    gl_FragColor=vec4(mix(underside,sub,1.-exp(-dst*.036)),1.);
    return;
  }
  vec3 ray=reflect(-eye,normal);
  vec3 moonDir=normalize(vec3(.36,.26,-1.));
  float fresnel=.035+.965*pow(1.-clamp(dot(normal,eye),.0,1.),4.25);
  float shine=pow(max(0.,dot(ray,moonDir)),260.);
  vec3 reflectance=sky(vec3(ray.x,abs(ray.y),ray.z),.55);
  reflectance*=mix(.10,1.,smoothstep(-.34,.15,ray.y));
  vec3 deep=vec3(.018,.065,.102),turq=vec3(.034,.37,.373);
  float scatter=clamp(.043*worldP.y+.26*surf.z,0.,.99);
  float lit=.32+.68*clamp(.4+dot(normal,moonDir),0.,1.);
  vec3 transmission=mix(deep,turq,scatter*(.38+.46*f+.36*a.a))*(.34+.85*lit);
  vec3 base=mix(transmission,reflectance,fresnel*.87+.09);
  base+=shine*vec3(.65,.79,1.)*.83+vec3(.12,.26,.32)*flash*(.25+scatter+fresnel);

  // White water. Beam shadow, specular amber navigation light and planing wake.
  vec2 delta=p-vessel.xy;
  vec2 forward=vec2(sin(vessel.z),-cos(vessel.z));
  float aft=-dot(delta,forward),side=abs(dot(delta,vec2(-forward.y,forward.x)));
  float beam=shape.x,L=shape.y;
  float along=max(0.,aft-L*.22),power=smoothstep(.24,10.5,abs(vessel.w))*shape.z;
  float hull=length(vec2(side/(beam*.79),aft/(L*.69)));
  float keel=(1.-smoothstep(.46,1.17,hull))*shape.z;
  base*=1.-.72*keel;
  float offset=dot(delta,vec2(-forward.y,forward.x));
  float track=along*clamp(drift.x*along-drift.y,-.93,.93);
  float tail=abs(offset-track)/(beam*.55+along*.23);
  float vBow=1.-smoothstep(.03,.46,abs(tail-1.+.31*(a.a-.5)));
  float wash=(vBow+.76*exp(-tail*tail*2.6)*(1.-smoothstep(0.,35.,along)))
        *smoothstep(-L*.35,L*.48,aft)*(1.-smoothstep(3.,20.+power*39.,along))*power;
  float shimmer=exp(-abs(side-beam*.32+a.r*.64)*2./(.65+aft*.3+.001+abs(aft)*.32));
  base+=vec3(1.,.42,.075)*shimmer*exp(-abs(aft-.51*L)*.71)*shape.z*(.12+1.2*pow(f,4.));
  // Long wind-torn streaks run down the face under the breaking lip.
  float ridge=texture2D(ripples,vec2(p.x*.038+t*.017,(p.y-worldP.y)*.009+t*.069)+.03*b.rg).b;
  float spume=surf.z*(.32+.54*a.a+.51*ridge)+wash+.17*shape.w+(.16+.25*ridge)*min(1.,length(surf.xy));
  spume+=wall*(.13-.22*surf.z)+.15*wall*(b.a-.48);
  float cap=smoothstep(.94,1.18,spume*.74+f*.99);
  float threads=(1.-smoothstep(.022,.09,abs(a.b*.6+b.a*.4-.48)))*spume;
  cap=clamp(cap+.33*threads+wash*.18,0.,1.);
  vec3 foam=vec3(.58,.72,.78)*(.34+.89*f)*(.5+.6*lit+.44*flash);
  vec3 color=mix(base,foam,cap);
  float haze=1.-exp(-max(.0,dst-20.)*(.00122+.00154*shape.w));
  color=mix(color,foglight+flash*vec3(.27,.34,.48),haze);
  gl_FragColor=vec4(color,1.);
}
`;

// A windblown strip along the same bent wave packet as the hull simulation.
// Near the camera its alpha fades, keeping a crossing readable through the spray.
const lipVS=WAVE_GLSL+`
uniform vec4 peak, vessel;
uniform float clockT;
varying vec3 lip;
varying float visibility;
void main(){
  float x=position.x*650.+vessel.x;
  float z=peak.z-36.*sin(x*.024+peak.x)-4.2*sin(x*.047+peak.y);
  float h=seaHeight(vec2(x,z)),v=position.y+.5;
  float d=length(vec2(x,z)-vessel.xy);
  float swell=1.+.2*sin(x*.49+clockT)+.25*sin(x*1.39-clockT*1.95);
  float extent=(.94+peak.w*7.1)*swell;
  vec3 P=vec3(x-.5*v*extent,h+(v-.31)*extent,z+v*extent*.58);
  lip=vec3(x,v,z);
  visibility=smoothstep(6.,25.,d)*(1.-smoothstep(250.,420.,d));
  gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}`;
const lipFS=`
uniform sampler2D ripples;
uniform float clockT,flash;
varying vec3 lip;
varying float visibility;
void main(){
  float v=lip.y;
  vec4 a=texture2D(ripples,vec2(lip.x*.025+.095*clockT,v*.183-.128*clockT));
  vec4 b=texture2D(ripples,vec2(lip.x*.084+.27*clockT,v*.36-.41*clockT)+a.rg*.023);
  float front=smoothstep(.19,.82, a.a*.35+a.b*.45+b.b*.5-.86*v+.24);
  float opacity=visibility*front*smoothstep(0.,.23,v)*(1.-smoothstep(.51,1.,v));
  gl_FragColor=vec4(vec3(.61,.73,.8)*(.39+.41*b.b+.3*a.a+.46*flash),opacity*.87);
}`;

export function createOcean(scene,clouds,state,small){
  const u={
    ripples:{value:capillaryTexture()}, clouds:{value:clouds},
    clockT:{value:0},flash:{value:0},dive:{value:0},
    vessel:{value:new T.Vector4()},shape:{value:new T.Vector4()},flareDir:{value:new T.Vector3()},
    drift:{value:new T.Vector2()},framing:{value:new T.Vector2()},contact:{value:new T.Vector4()}
  };
  updateWaves(u,state);
  const sea=new T.Mesh(seaMesh(small?174:282),new T.ShaderMaterial({
    uniforms:u,vertexShader:oceanVS,fragmentShader:oceanFS,side:T.DoubleSide,
    toneMapped:false
  }));
  sea.frustumCulled=false;sea.renderOrder=0;
  const skyMesh=new T.Mesh(new T.SphereGeometry(1310,44,26),new T.ShaderMaterial({
    uniforms:u,side:T.BackSide,depthWrite:false,toneMapped:false,
    vertexShader:`varying vec3 direction;void main(){direction=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:common+`
      varying vec3 direction;
      void main(){vec3 d=normalize(direction);
        gl_FragColor=vec4(dive>.02 ? waterFog(d) : sky(d,0.),1.);}
    `
  }));
  skyMesh.frustumCulled=false;skyMesh.renderOrder=3;scene.add(skyMesh,sea);
  const breakers=[0,1].map(()=>{
    const mesh=new T.Mesh(new T.PlaneGeometry(1,1,small?262:570,9),new T.ShaderMaterial({
      uniforms:{...u,peak:{value:new T.Vector4()}},vertexShader:lipVS,fragmentShader:lipFS,
      transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,toneMapped:false
    }));
    mesh.frustumCulled=false;mesh.renderOrder=2;scene.add(mesh);return mesh;
  });
  return function update(s,hull,camera,clock,flash,dir,dive,death){
    updateWaves(u,s);
    skyMesh.position.copy(camera.position);
    u.clockT.value=clock;u.flash.value=flash;u.dive.value=dive;u.flareDir.value.copy(dir);
    u.vessel.value.set(s.x,s.z,s.heading,s.speed);
    const planePitch=Math.max(-1.16,Math.min(1.16,Math.tan(s.pitch)));
    const planeHeel=Math.sin(s.roll)*Math.cos(s.pitch)*(s.cabin?.knocked?.07:.47);
    u.contact.value.set(s._surface,planePitch,planeHeel,Math.min(1,Math.max(0,(s.intensity-.33)*2.2))*Math.max(0,1-death*.75));
    u.framing.value.set(s.y,dive>.02?0:1);
    u.drift.value.set(s.yawRate*.47/Math.max(3.5,Math.abs(s.speed)),(s._side||0)/Math.max(4,Math.abs(s.speed)));
    for(let i=0;i<2;i++){
      const w=i?s._pastWave:s._wave,lip=breakers[i];
      lip.visible=!!w&&dive<=.02&&s.intensity>.15;
      if(lip.visible)lip.material.uniforms.peak.value.set(w.a,w.b,(s._next+i)*264-s._scroll,s.intensity);
    }
    u.shape.value.set(hull.beam,hull.length,Math.max(0,1-death*.72),s.intensity);
  }
}
