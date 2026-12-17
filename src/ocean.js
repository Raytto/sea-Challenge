import * as T from 'three';
import {WAVE_GLSL,updateWaves,lipForce,lipHeight,water} from './sim.js';
import {isRider} from './catalog.js';

const smooth=x=>{const k=Math.min(1,Math.max(0,x));return k*k*(3-2*k)};
export const swimDepth=s=>1.60*smooth(s.stance||0);

// The camera never changes height to dodge a crest. Instead bend a narrow
// strip of water between eye and subject. Above water this clears the stern,
// below it keeps a deep trough from cutting the view of the keel. At the
// crossing both bounds converge on the same level and have zero slope.
// tracked is undefined at the helm, null for the overhead spectator view.
export function lensWater(s,eye,tracked,death=0,out={}){
  const id=tracked===undefined?s.id:tracked?.ship;
  const compact=isRider(id);
  const depth=id==='swim'?swimDepth(tracked||s):0;
  const level=s.y+(tracked?0:depth);
  const side=eye.y-level,dist=Math.abs(side),sign=Math.sign(side);
  const edge=compact?.65:1.92;
  const gain=sign*smooth((dist-.17)/(edge-.17));
  const tip=level+sign*Math.max(0,dist-edge);
  const raw=water(s,eye.x,eye.z);
  const open=tracked===null?0:1-smooth((death-1.57)/1.26);
  const cap=tip+gain*Math.min(0,sign*(raw-tip));
  out.waterY=raw+open*(cap-raw);
  out.rawWaterY=raw;
  out.eyeWaterDiff=eye.y-out.waterY;
  out.dive=Math.max(0,-out.eyeWaterDiff);
  out.pupil=Math.min(.83,Math.max(.18,Math.hypot(eye.x-s.x,eye.z-s.z)*.062));
  out.level=level;out.open=open;out.compact=compact;
  out.start=level-gain*(compact?.057:.23);
  out.tip=tip;out.gain=gain;
  out.swimmer=id==='swim';out.depth=depth;out.heading=tracked?.heading??s.heading;
  return out;
}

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
uniform vec3 port; // signed lens height, waterline band, swimmer depth or -1
${typeof __ONLINE__!=='undefined'&&__ONLINE__?'uniform float trialNight;':''}
uniform vec2 drift;
const vec3 foglight=vec3(.124,.206,.262);
vec3 sky(vec3 dir, float rough){
  float a=atan(dir.x,-dir.z)*.159154943+0.567 + .025*sin(clockT*.028);
  float h=asin(clamp(dir.y,-1.,1.))*.61;
  vec2 tc=vec2(fract(a),.10+max(0.,h));
  // Blend the two lateral edges of the panoramic source at the back.
  vec3 dome=texture2D(clouds,tc,rough).rgb;
  float seam=smoothstep(.0,.05,min(tc.x,1.-tc.x));
  if(seam<1.)dome=mix(texture2D(clouds,vec2(fract(a+.625),tc.y),rough).rgb*.67,dome,seam);
  dome*=vec3(.52,.656,.768)*mix(.94,.64,shape.w);
  dome*=.84+.16*smoothstep(.03,.25,dir.y);
  float air=exp(-max(0.,dir.y)*14.);
  dome=mix(dome,foglight,air*.9);
  float storm=clamp(dot(dir,flareDir),0.,1.);
  dome+=vec3(.49,.69,.92)*flash*(.095+.71*pow(storm,7.)+.72*pow(storm,40.));
  ${typeof __ONLINE__!=='undefined'&&__ONLINE__?`
  if(trialNight>.001){
    vec3 moon=normalize(vec3(.36,.26,-1.));
    float separation=length(dir-moon);
    float disk=1.-smoothstep(.031,.034+rough*.036,separation);
    float veil=clamp(.85+dome.b*.32-dome.r*.58,.47,1.);
    vec3 midnight=dome*vec3(.47,.59,.79)+air*vec3(.018,.045,.084);
    midnight+=veil*(vec3(.67,.86,.98)*disk+vec3(.26,.46,.59)*exp(-separation*9.));
    dome=mix(dome,midnight,trialNight);
  }`:''}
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
  return c*vec3(.49,.53,.64)*exp(-.041*min(dive,42.));
}
// Evaluate air and water per ray. The little meniscus spans the near clip
// plane, including the narrow strip with no surface triangles in front.
float wetRay(vec3 ray){
  if(abs(port.x)>port.y*1.1)return step(port.x,0.);
  float u=dot(ray.xz,vec2(17.1,-8.5));
  float shift=texture2D(ripples,vec2(u*.138+clockT*.19,clockT*.104)).a-.5;
  float ripple=.011*sin(u+clockT*2.1)+.0035*sin(u*2.35-clockT*3.2)+.017*shift;
  return 1.-smoothstep(-.013,.014,ray.y+port.x/port.y+ripple);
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
uniform vec3 framing, corridor;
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
  // The same sightline as lensWater(), confined to the camera side.
  vec2 boom=cameraPosition.xz-vessel.xy;
  float boomLength=max(.01,length(boom));
  float k=dot(boom,position.xz)/(boomLength*boomLength);
  float across=abs(dot(vec2(-boom.y,boom.x),position.xz))/boomLength;
  float radius=shape.x*.63+shape.y*.20+.34;
  float ramp=smoothstep(.01,.54,k)*(1.-smoothstep(1.3,1.88,k));
  float gap=(1.-smoothstep(radius,radius*2.7+1.7,across))*ramp*framing.y;
  float planeY=mix(corridor.x,corridor.y,clamp(k,.0,1.33));
  float above=sign(corridor.z)*(s.x-planeY);
  float limitY=planeY+corridor.z*min(0.,above);
  float lower=mix(1.,smoothstep(-.25,.83,above),abs(corridor.z))*gap;
  s.x=mix(s.x,limitY,gap);
  surf.xy=mix(surf.xy,boom*(corridor.y-corridor.x)/(boomLength*boomLength),lower);
  surf.z*=1.-lower*.68;
  float detail = sin(dot(p,vec2(2.59,1.51))-clockT*4.6)*.045+sin(dot(p,vec2(-.95,3.76))-clockT*5.2)*.028;
  detail*=1.-gap*(1.-abs(corridor.z));
  if(framing.z>.5)detail*=1.-.72*displacement;
  float dst=length(position.xz);
  float crestRuffle=(.51*sin(p.x*1.33+clockT*2.+sin(p.y*.71))+.45*cos(p.x*.73-p.y*.28)+.26*sin(p.y*1.12-clockT))*
      s.y*min(1.33,uSeaPacket.y*.036)*smoothstep(11.,45.,dst);
  worldP=vec3(p.x,s.x+detail*(1.-smoothstep(25.,63.,dst))+crestRuffle*(1.-gap),p.y);
  gl_Position = projectionMatrix*viewMatrix*vec4(worldP,1.);
}
`;

const oceanFS = common+`
uniform vec3 framing;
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
  vec2 ripple=((a.rg-.5)*.74+(b.gr-.5)*.54+(c.rg-.5)*.38)*(.42+shape.w*.52);
  vec3 normal=normalize(vec3(-surf.x,1.,-surf.y));
  normal=normalize(normal+vec3(ripple.x,.0,ripple.y));
  float wet=wetRay(-eye);
  float edge=4.*wet*(1.-wet);
  float opacity=smoothstep(.065,port.y*1.1,dst);
  // Leave a window onto a swimmer's submerged stroke. Using a ray distance
  // instead of an XZ decal keeps the hands in view even at shallow angles.
  if(port.z>=0.){
    vec3 body=vec3(vessel.x,framing.x-port.z,vessel.y)-cameraPosition;
    float reach=length(cross(body,eye));
    float windowRay=smoothstep(-1.24,.12,dot(body,-eye)-dst);
    opacity*=1.-(.48+.31*smoothstep(.16,.80,port.z))*(1.-smoothstep(.41,1.58,reach))*windowRay;
  }
  if(!gl_FrontFacing){
    vec3 sub=waterFog(-eye);
    // Refraction through a rough water/air boundary compresses the sky
    // into a light cone. Beyond that cone the surface reflects deep water.
    float facing=clamp(-dot(normal,eye),0.,1.);
    float opening=smoothstep(.654,.749,facing);
    vec3 transmit=refract(-eye,-normal,1.333);
    vec3 refracted=sky(normalize(transmit+vec3(0.,.005,0.)),1.25);
    vec3 silver=mix(vec3(.031,.146,.194),vec3(.151,.368,.425),f);
    vec3 water=mix(silver,refracted*vec3(.74,1.03,1.15)+vec3(.014,.126,.16),opening);
    float lace=smoothstep(.61,.92,f+surf.z*.25+.17*wall);
    water+=vec3(.12,.26,.30)*lace+vec3(.034,.14,.16)*pow(1.-abs(facing-.688),16.);
    vec3 underside=mix(sub,water*vec3(.45,.52,.63),exp(-.039*dst-.026*dive));
    if(port.z<0.){
      vec2 axis=vec2(sin(vessel.z),-cos(vessel.z));
      vec2 dp=p-vessel.xy;
      float beam=dot(dp,vec2(-axis.y,axis.x))/shape.x;
      float hull=length(vec2(beam,dot(dp,axis)/shape.y));
      opacity*=1.-.53*opening*(1.-smoothstep(.35,.72,hull))*exp(-.02*dst);
    }
    gl_FragColor=vec4(underside+edge*vec3(.029,.113,.148),opacity);
    return;
  }
  vec3 ray=reflect(-eye,normal);
  vec3 moonDir=normalize(vec3(.36,.26,-1.));
  float fresnel=.035+.965*pow(1.-clamp(dot(normal,eye),.0,1.),4.25);
  float shine=pow(max(0.,dot(ray,moonDir)),260.);
  vec3 reflectance=sky(vec3(ray.x,abs(ray.y),ray.z),.55);
  reflectance*=mix(.10,1.,smoothstep(-.34,.15,ray.y));
  vec3 deep=vec3(.012,.053,.095),turq=vec3(.021,.318,.345);
  float scatter=clamp(.122+.032*worldP.y+.29*surf.z+.22*max(0.,-normal.z),0.,.99);
  float lit=.32+.68*clamp(.4+dot(normal,moonDir),0.,1.);
  vec3 transmission=mix(deep,turq,scatter*(.38+.46*f+.36*a.a))*(.34+.85*lit);
  vec3 base=mix(transmission,reflectance,fresnel*.87+.09);
  base+=.085*vec3(.56,.81,.95)*pow(max(0.,dot(ray,moonDir)),17.);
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
  if(framing.z<.5)base+=vec3(1.,.42,.075)*shimmer*exp(-abs(aft-.51*L)*.71)*shape.z*(.12+1.2*pow(f,4.));
  // Long wind-torn streaks run down the face under the breaking lip.
  float ridge=texture2D(ripples,vec2(p.x*.038+t*.017,(p.y-worldP.y)*.009+t*.069)+.03*b.rg).b;
  float spume=surf.z*(.32+.54*a.a+.51*ridge)+wash+.17*shape.w+(.16+.25*ridge)*min(1.,length(surf.xy));
  spume+=wall*(.13-.22*surf.z)+.15*wall*(b.a-.48);
  // Wind shears the foam into branching lines. Disconnected fragments
  // stay on shorter waves even when the main breaker is out of sight.
  vec2 shear=vec2(dot(q,vec2(.039,-.016)),dot(q,vec2(.021,.115)));
  vec4 lace=texture2D(ripples,shear+vec2(.019,-.094)*t+.051*b.ab);
  float sheet=lace.a*.64+.36*lace.b;
  float froth=smoothstep(.38,.81,sheet+.13*(c.a-.5));
  spume+=.32*froth*(.57+shape.w)*(.44+min(1.,length(surf.xy)))-.086;
  float cap=smoothstep(.978,1.215,spume*.74+f*.835+.16*ridge+.071*sheet);
  float vein=1.-smoothstep(.005,.047,abs(sheet-.516+(c.b-.4)*.054));
  cap+=vein*.19*spume*smoothstep(0.,.64,shape.w);
  base+=vec3(.072,.092,.108)*froth*(.36+shape.w)*fresnel;
  float threads=(1.-smoothstep(.022,.09,abs(a.b*.6+b.a*.4-.48)))*spume;
  cap=clamp(cap+.33*threads+wash*.18,0.,1.);
  vec3 foam=vec3(.58,.72,.78)*(.34+.89*f)*(.5+.6*lit+.44*flash);
  float darkness=(1.-smoothstep(.07,.74,flash));
  base*=1.-vec3(.25,.19,.115)*darkness;
  vec3 color=mix(base,foam*(1.-darkness*.125),cap);
  float haze=1.-exp(-max(.0,dst-19.)*(.0013+.00192*shape.w+.00235*darkness));
  color=mix(color,foglight+flash*vec3(.27,.34,.48),haze);
  ${typeof __ONLINE__!=='undefined'&&__ONLINE__?`
  if(trialNight>.001){
    vec3 silver=vec3(.32,.6,.86)*shine;
    color=mix(color,color*vec3(.44,.73,.89)+silver+vec3(.005,.017,.031),trialNight);
  }`:''}
  if(wet>.001)color=mix(color,waterFog(-eye),wet)+edge*vec3(.045,.175,.192);
  gl_FragColor=vec4(color,opacity);
}
`;

// A windblown strip along the same bent wave packet as the hull simulation.
// Near the camera its alpha fades, keeping a crossing readable through the spray.

// Vertex profile of a plunging breaker. Both shells fold back from the
// same free edge. Their tip is the collision profile in sim.breakerAt().
const envelope=WAVE_GLSL+`
uniform vec4 peak, vessel;
uniform float curlSize;
uniform vec2 prevailing;
uniform float clockT;
vec4 breakerAt(float x,out vec4 section){
  float z=peak.z-36.*sin(x*.024+peak.x)-4.2*sin(x*.047+peak.y);
  float bend=.864*cos(x*.024+peak.x)+.1974*cos(x*.047+peak.y);
  float squall=.56+.22*cos(peak.y*1.73)+.17*sin(x*.037+peak.x)+.14*cos(x*.079+peak.y);
  float into=dot(prevailing,normalize(vec2(bend,1.)));
  float roll=smoothstep(.27,.78,peak.w)*smoothstep(.19,.72,squall)*(.72+.28*max(0.,into));
  float reach=min(28.,curlSize*.59)*roll;
  float t=uSeaClock.x;
  float fall=smoothstep(0.,1.,.53+.73*sin(x*.031+peak.y*.67+t*1.28)+.11*sin(.17*x+2.3*t));
  float h=seaHeight(vec2(x,z)),nose=z+reach*(1.-.115*fall);
  float ahead=seaHeight(vec2(x,nose));
  float tip=h+reach*.18+(ahead-h-reach*.34)*fall;
  section=vec4(roll,reach,fall,nose);
  return vec4(x,h,z,tip);
}
`;

const rollVS=envelope+`
uniform vec4 shape;
uniform vec3 framing;
varying vec3 worldP;
varying vec4 curl;
void main(){
  float j=2.*position.x;
  float x=vessel.x+j*(61.+264.*j*j);
  vec4 s;
  vec4 c=breakerAt(x,s);
  float v=position.y+.5;
  float back=step(.5601,v),u=min(v/.56,(1.-v)/.44);
  float lip=smoothstep(.69,1.,u);
  float edge=smoothstep(.13,.88,u);
  float r=s.y;
  float z=c.z+r*(-.225+1.225*smoothstep(0.,.86,u)-.115*s.z*smoothstep(.82,1.,u));
  float high=c.y+r*(-.36+.66*smoothstep(.0,.387,u));
  float y=mix(high,c.w,pow(smoothstep(.409,1.,u),1.36));
  float thickness=back*r*(1.-lip)*(.09+.158*sin(u*3.14159));
  y-=thickness;z-=.43*thickness;
  float chop=sin(x*1.71+.87*clockT+u*3.)+.58*sin(x*3.27-1.8*clockT+u*6.);
  y+=min(.63,r*.078)*chop*sin(u*3.14159);
  z+=min(.41,r*.055)*chop*sin(u*3.14159);
  vec2 arm=cameraPosition.xz-vessel.xy;
  vec2 pos=vec2(x,z)-vessel.xy;
  float boom=max(.01,length(arm));
  float k=dot(pos,arm)/(boom*boom);
  float across=abs(dot(pos,vec2(-arm.y,arm.x)))/boom;
  float r0=shape.x*.63+shape.y*.20+.34;
  float channel=(1.-smoothstep(r0,r0*2.7+1.7,across))*smoothstep(-.15,.48,k)*(1.-smoothstep(1.25,1.92,k));
  float roof=mix(framing.x-.32,cameraPosition.y-2.08,clamp(k,0.,1.3));
  if(framing.z>.5)roof=mix(framing.x-.11,cameraPosition.y-.85,clamp(k,0.,1.3));
  y=mix(y,min(y,roof),channel*framing.y);
  worldP=vec3(x,y,z);
  curl=vec4(u,smoothstep(.53,.62,v),s.x,s.z);
  gl_Position=projectionMatrix*viewMatrix*vec4(worldP,1.);
}`;
const rollFS=common+`
varying vec3 worldP;
varying vec4 curl;
void main(){
  if(curl.z<.022)discard;
  vec3 eye=cameraPosition-worldP;
  float dist=length(eye);eye=normalize(eye);
  float wet=wetRay(-eye);
  if(wet>.999)discard;
  float u=curl.x,t=clockT;
  vec2 q=vec2(worldP.x-.08*worldP.z,worldP.y*.85-.47*worldP.z-14.*u);
  vec4 a=texture2D(ripples,q*vec2(.026,.021)+vec2(.006,.068)*t);
  vec4 b=texture2D(ripples,q*vec2(.091,.067)+.048*a.rg+vec2(-.043,.15)*t);
  vec4 g=texture2D(ripples,q*vec2(.345,.207)+.08*b.rg+vec2(.067,.34)*t);
  float f=.42*a.b+.31*b.a+.27*g.b;
  vec3 n=normalize(cross(dFdx(worldP),dFdy(worldP)));
  n=normalize(n+.37*(a.rgb+b.grb-1.));
  float fres=pow(1.-abs(clamp(dot(eye,n),-1.,1.)),3.);
  float leading=smoothstep(.39,.99,u);
  float lace=1.-smoothstep(.009,.098,abs(.46-b.a*.6-a.b*.4));
  float spill=smoothstep(.42,.85,f+.19*leading+.04*curl.w+.11*lace+.15*(g.b-.47));
  float cap=1.-smoothstep(.02,.263,abs(u-.405));
  float foam=clamp(spill*(.62+.53*leading)+cap*(.42+.35*b.b)-.18*curl.y*(1.-leading),0.,1.);
  float light=.55+.13*abs(n.y)+.46*flash+.154*cap+.155*leading;
  vec3 water=mix(vec3(.008,.033,.062),vec3(.063,.358,.414),.94*f+.24*fres);
  vec3 foamCol=vec3(.72,.833,.896)*(.62+.76*f+.1*lace);
  vec3 col=mix(water,foamCol,foam)*light;
  col+=vec3(.046,.092,.10)*lace*(.26+.93*leading);
  col+=vec3(.15,.21,.22)*smoothstep(.45,.8,g.b)*fres;
  float darkness=1.-smoothstep(.07,.74,flash);
  col*=1.-(.24-.10*foam)*darkness;
  col=mix(col,foglight+flash*vec3(.27,.34,.48),1.-exp(-max(0.,dist-19.)*(.0013+.00192*shape.w+.00235*darkness)));
  if(wet>.001)col=mix(col,waterFog(-eye),wet);
  gl_FragColor=vec4(col,1.);
}`;

const lipVS=envelope+`
uniform vec3 port;
varying vec3 lip;
varying float visibility;
void main(){
  float x=position.x*650.+vessel.x;
  vec4 shape;
  vec4 c=breakerAt(x,shape);
  float v=position.y+.5;
  float d=length(c.xz-vessel.xy);
  float swell=1.+.26*sin(x*.49+clockT)+.23*sin(x*1.39-clockT*1.95);
  float extent=(.82+peak.w*7.6)*swell;
  vec3 P=c.xyz;
  P.y+=shape.y*.237+(v-.29)*extent;
  P.z+=shape.y*.325;
  P.xz+=prevailing*extent*(v+.65*v*v);
  lip=vec3(x,v,c.z);
  visibility=smoothstep(5.,21.,d)*(1.-smoothstep(245.,355.,d))*smoothstep(-port.y,port.y,port.x);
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
  float opacity=visibility*front*smoothstep(0.,.17,v)*(1.-smoothstep(.51,1.,v));
  gl_FragColor=vec4(vec3(.61,.73,.8)*(.49+.45*b.b+.32*a.a+.46*flash),opacity*.93);
}`;

// A wrapping, world-anchored cloud gives the keel depth cues. The soft
// boundary hides cell changes. No particles are updated by the CPU.
function suspended(scene,u,small){
  const n=small?204:432;
  const positions=new Float32Array(3*n);
  let seed=781;
  for(let i=0;i<positions.length;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    positions[i]=seed/4294967296*19;
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.BufferAttribute(positions,3));
  const points=new T.Points(geometry,new T.ShaderMaterial({
    uniforms:u,transparent:true,depthWrite:false,toneMapped:false,
    vertexShader:`
      uniform float clockT,dive;
      uniform vec3 port;
      varying float opacity;
      void main(){
        float seed=position.x+position.z*1.73;
        vec3 drift=vec3(.055*clockT,.078*clockT+.09*sin(seed+clockT*.66),-.04*clockT);
        vec3 p=mod(position+drift-cameraPosition,19.)-9.5;
        float d=length(p);
        opacity=(1.-smoothstep(5.2,9.45,d))*smoothstep(.24,.91,d);
        opacity*=smoothstep(.06,.88,dive)*smoothstep(.0,.51,-port.x-p.y);
        gl_Position=projectionMatrix*viewMatrix*vec4(cameraPosition+p,1.);
        gl_PointSize=clamp((6.+3.5*sin(seed))/max(.1,d),1.2,3.7);
      }`,
    fragmentShader:`
      varying float opacity;
      void main(){
        float a=1.-smoothstep(.05,.5,length(gl_PointCoord-.5));
        gl_FragColor=vec4(.63,.9,.91,.57*a*opacity);
      }`
  }));
  points.name='suspended plankton';points.frustumCulled=false;
  points.visible=false;points.renderOrder=4;
  scene.add(points);
  return points;
}

export function createOcean(scene,clouds,state,small,layer){
  const u={
    ...layer,prevailing:{value:new T.Vector2()},
    ripples:{value:capillaryTexture()}, clouds:{value:clouds},
    clockT:{value:0},flash:{value:0},dive:{value:0},
    corridor:{value:new T.Vector3()},port:{value:new T.Vector3(1,.22,-1)},
    vessel:{value:new T.Vector4()},shape:{value:new T.Vector4()},flareDir:{value:new T.Vector3()},
    drift:{value:new T.Vector2()},framing:{value:new T.Vector3()},contact:{value:new T.Vector4()}
  };
  if(typeof __ONLINE__!=='undefined'&&__ONLINE__)u.trialNight={value:0};
  updateWaves(u,state);
  const plankton=suspended(scene,u,small);
  const sea=new T.Mesh(seaMesh(small?174:282),new T.ShaderMaterial({
    uniforms:u,vertexShader:oceanVS,fragmentShader:oceanFS,side:T.DoubleSide,
    toneMapped:false,forceSinglePass:true
  }));
  sea.frustumCulled=false;sea.renderOrder=0;
  const skyMesh=new T.Mesh(new T.SphereGeometry(1310,44,26),new T.ShaderMaterial({
    uniforms:u,side:T.BackSide,depthWrite:false,toneMapped:false,
    vertexShader:`varying vec3 direction;void main(){direction=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:common+`
      uniform sampler2D behemoth;
      uniform vec2 viewport;
      uniform float veil;
      varying vec3 direction;
      vec4 titan(vec2 uv){
        vec2 px=vec2(.72,.90)*(.00127*veil*viewport.y)/viewport;
        vec4 s=.24*texture2D(behemoth,uv);
        s+=.12*(texture2D(behemoth,uv+px)+texture2D(behemoth,uv-px)
          +texture2D(behemoth,uv+vec2(px.x,-px.y))+texture2D(behemoth,uv+vec2(-px.x,px.y)));
        s+=.07*(texture2D(behemoth,uv+vec2(2.22*px.x,0.))+texture2D(behemoth,uv-vec2(2.22*px.x,0.))
          +texture2D(behemoth,uv+vec2(0.,2.22*px.y))+texture2D(behemoth,uv-vec2(0.,2.22*px.y)));
        return s;
      }
      // Integrate moving cloud banks at several distances along a sky ray.
      // Their bases shear horizontally while the vapour billows vertically.
      float cloudPass(vec3 d,float broad){
        if(d.y<.045||d.y>.82)return 0.;
        vec2 drift=vec2(.0125,.003)*clockT;
        float transmission=1.;
        for(int i=0;i<5;i++){
          float z=.65+.215*float(i);
          vec3 q=vec3(cameraPosition.x*.00067,0.,cameraPosition.z*.00067)+d*z;
          vec2 uv=vec2(q.x-.37*q.z,q.z*.37+q.y*1.51)+drift;
          vec4 cell=texture2D(ripples,uv+vec2(.029,-.035)*broad);
          float altitude=q.y+.094*(cell.a-.5)+.035*(cell.b-.5);
          float base=.29+.04*sin(q.x*6.+q.z*3.);
          float band=smoothstep(base-.088,base+.084,altitude)*(1.-smoothstep(.63,.84,altitude));
          float lower=.56*(1.-smoothstep(.005,.058,abs(altitude-.156-.041*sin(q.x*3.+z))));
          float tuft=smoothstep(.32,.77,.54*cell.a+.31*cell.b+.15*broad);
          transmission*=1.-tuft*(band*.67+lower*.54);
        }
        return 1.-transmission;
      }
      void main(){
        vec3 d=normalize(direction);
        float wet=wetRay(d);
        if(wet>.999){gl_FragColor=vec4(waterFog(d),1.);return;}
        vec3 farSky=sky(d,0.);
        vec3 col=farSky;
        if(veil>0.){
          // A misty break near the horizon and an independent cloud ceiling
          // partly eclipse the crown. A flash never gates the silhouette.
          vec2 p=vec2(d.x*.49+d.z*.24,d.y*.98+.07*d.z);
          vec4 a=texture2D(ripples,p+vec2(.008,.002)*clockT);
          vec4 b=texture2D(ripples,p*vec2(1.67,3.9)+a.aa*.087+vec2(.021,-.009)*clockT);
          vec4 c=texture2D(ripples,p*vec2(3.86,9.5)+b.aa*.031+vec2(-.029,.007)*clockT);
          float vapor=.44*a.a+.29*b.a+.15*b.b+.12*c.b;
          float h=d.y+.19*(vapor-.48)+.031*(b.a-.46);
          float cloud=cloudPass(d,vapor);
          float bank=(1.-smoothstep(-.026,.136,h))*.75;
          float cirrus=smoothstep(.441,.648,h+.101*(b.a-.46));
          float stratus=.34*(1.-smoothstep(.006,.086,abs(h-.192)))*smoothstep(.36,.73,b.a+.15*c.a);
          float density=clamp(.019*veil+bank+stratus*.65+cirrus*(.41+.75*vapor)+.053*(c.a-.38)+cloud*.63,.024,.995);
          vec4 deep=titan(gl_FragCoord.xy/viewport);
          // Samples partly outside the mesh already contain black coverage.
          vec3 shadow=deep.rgb/max(.008,deep.a);
          float flare=pow(max(0.,dot(d,flareDir)),18.)*flash;
          vec3 cloudLight=vec3(.102,.163,.213)*(.57+.85*vapor)+vec3(.41,.56,.72)*flare;
          vec3 bankColor=mix(farSky,cloudLight,min(.74,bank*.58+stratus*.30+cloud*.42));
          // Keep a dim, continuous silhouette through the moving fog. The
          // two amber eyes glow independently of the local sheet lightning.
          float ember=smoothstep(.051,.31,shadow.r-max(shadow.b,shadow.g));
          float opening=smoothstep(.028,.55,flare+.055*flash);
          float detail=mix(.37+.12*(1.-vapor),.95,max(ember,opening));
          col=mix(farSky,shadow,deep.a*detail);
          // The encoded optical depth separates clouds behind the face
          // from streamers against the foreground. Keep a ragged ceiling.
          float front=smoothstep(.59,.925,deep.a);
          float roof=smoothstep(.437,.633,h*.55+.45*d.y);
          float layer=density*(1.-front*.78*(1.-roof));
          layer=max(layer,max(roof*.87,bank*.82));
          col=mix(col,bankColor,layer*(1.-.18*flare)*(1.-.54*ember));
          col+=(stratus+bank*.47+cirrus*.58+cloud*.58)*(vapor-.47)*vec3(.047,.073,.086);
        }
        if(port.z>=0.)wet=max(wet,1.-smoothstep(-.17,-.03,d.y));
        if(wet>.001)col=mix(col,waterFog(d),wet)+wet*(1.-wet)*vec3(.158,.558,.625);
        gl_FragColor=vec4(col,1.);
      }
    `
  }));
  skyMesh.frustumCulled=false;skyMesh.renderOrder=3;scene.add(skyMesh,sea);
  const breakers=[0,1].map(()=>{
    const uniforms={...u,peak:{value:new T.Vector4()},curlSize:{value:0}};
    const fold=new T.Mesh(new T.PlaneGeometry(1,1,small?216:424,50),new T.ShaderMaterial({
      uniforms,vertexShader:rollVS,fragmentShader:rollFS,side:T.DoubleSide,toneMapped:false
    }));
    fold.frustumCulled=false;fold.renderOrder=1;scene.add(fold);
    const mesh=new T.Mesh(new T.PlaneGeometry(1,1,small?262:570,9),new T.ShaderMaterial({
      uniforms,vertexShader:lipVS,fragmentShader:lipFS,
      transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,toneMapped:false
    }));
    mesh.frustumCulled=false;mesh.renderOrder=2;scene.add(mesh);return {mesh,fold};
  });
  return function update(s,hull,camera,clock,flash,dir,dive,death,night=0,spectating=false,
    view=lensWater(s,camera.position,spectating?null:undefined,death)){
    updateWaves(u,s);
    if(typeof __ONLINE__!=='undefined'&&__ONLINE__)u.trialNight.value=night;
    skyMesh.position.copy(camera.position);
    u.clockT.value=clock;u.flash.value=flash;u.dive.value=dive;u.flareDir.value.copy(dir);
    u.vessel.value.set(s.x,s.z,view.heading,s.speed);
    const planePitch=Math.max(-1.16,Math.min(1.16,Math.tan(s.pitch)));
    const board=!spectating&&view.compact;
    const planeHeel=Math.sin(s.roll)*Math.cos(s.pitch)*(board?.81:s.cabin?.knocked?.07:.47);
    const support=Math.min(1,Math.max(board?.78:0,(s.intensity-.33)*2.2))*(1-smooth(view.depth));
    u.contact.value.set(board&&!s.tick?view.level:s._surface,planePitch,planeHeel,spectating?0:support*Math.max(0,1-death*.75));
    u.framing.value.set(view.level,view.open,view.compact?1:0);
    u.corridor.value.set(view.start,view.tip,view.gain);
    u.port.value.set(view.eyeWaterDiff,view.pupil,view.swimmer?view.depth:-1);
    plankton.visible=dive>.06;
    // Opaque rendering above water keeps early depth rejection on the sky.
    // Only pay for compositing when a surface actually crosses the subject.
    sea.material.transparent=view.swimmer||view.eyeWaterDiff<view.pupil*1.2;
    u.drift.value.set(s.yawRate*.47/Math.max(3.5,Math.abs(s.speed)),(s._side||0)/Math.max(4,Math.abs(s.speed)));
    u.prevailing.value.set(-Math.sin(s.windHeading),Math.cos(s.windHeading));
    for(let i=0;i<2;i++){
      const w=i?s._pastWave:s._wave,{mesh,fold}=breakers[i];
      const z=(s._next+i)*264-s._scroll;
      mesh.visible=!!w&&view.eyeWaterDiff>-view.pupil*1.1&&s.intensity>.15;
      fold.visible=mesh.visible&&s.intensity>.29&&Math.abs(z-s.z)<328;
      if(mesh.visible){
        const props=mesh.material.uniforms;
        props.peak.value.set(w.a,w.b,z,lipForce(s,w));
        props.curlSize.value=lipHeight(s,w);
      }
    }
    const wake=view.swimmer?.36*(1-Math.min(1,view.depth/.42)):1;
    u.shape.value.set(hull.beam,hull.length,spectating?0:wake*Math.max(0,1-death*.72),s.intensity);
  }
}
