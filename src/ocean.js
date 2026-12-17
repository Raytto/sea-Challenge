import * as T from 'three';
import {WAVE_GLSL,updateWaves,lipForce,lipHeight} from './sim.js';
import {isBoard} from './catalog.js';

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
${typeof __ONLINE__!=='undefined'&&__ONLINE__?'uniform float trialNight;':''}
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
  ${typeof __ONLINE__!=='undefined'&&__ONLINE__?`
  if(trialNight>.001){
    vec3 moon=normalize(vec3(.36,.26,-1.));
    float separation=length(dir-moon);
    float disk=1.-smoothstep(.031,.034+rough*.036,separation);
    float veil=clamp(.85+dome.b*.32-dome.r*.58,.47,1.);
    vec3 midnight=dome*vec3(.27,.42,.66)+air*vec3(.034,.099,.136);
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
uniform vec3 framing;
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
  if(framing.z>.5)roof=mix(framing.x-.057,cameraPosition.y-.65,clamp(k,.0,1.33));
  float lower=smoothstep(-.25,.83,s.x-roof)*gap;
  s.x=mix(s.x,min(s.x,roof),gap);
  surf.xy=mix(surf.xy,boom*(cameraPosition.y-framing.x-(framing.z>.5?.593:1.69))/(boomLength*boomLength),lower);
  surf.z*=1.-lower*.68;
  float detail = sin(dot(p,vec2(2.59,1.51))-clockT*4.6)*.045+sin(dot(p,vec2(-.95,3.76))-clockT*5.2)*.028;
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
  vec3 color=mix(base,foam,cap);
  float haze=1.-exp(-max(.0,dst-19.)*(.00151+.00185*shape.w));
  color=mix(color,foglight+flash*vec3(.27,.34,.48),haze);
  ${typeof __ONLINE__!=='undefined'&&__ONLINE__?`
  if(trialNight>.001){
    vec3 silver=vec3(.32,.6,.86)*shine;
    color=mix(color,color*vec3(.44,.73,.89)+silver+vec3(.005,.017,.031),trialNight);
  }`:''}
  gl_FragColor=vec4(color,1.);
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
  y=mix(y,min(y,roof),channel);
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
  col=mix(col,foglight+flash*vec3(.27,.34,.48),1.-exp(-max(0.,dist-19.)*(.00151+.00185*shape.w)));
  gl_FragColor=vec4(col,1.);
}`;

const lipVS=envelope+`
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
  visibility=smoothstep(5.,21.,d)*(1.-smoothstep(245.,355.,d));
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

export function createOcean(scene,clouds,state,small,layer){
  const u={
    ...layer,prevailing:{value:new T.Vector2()},
    ripples:{value:capillaryTexture()}, clouds:{value:clouds},
    clockT:{value:0},flash:{value:0},dive:{value:0},
    vessel:{value:new T.Vector4()},shape:{value:new T.Vector4()},flareDir:{value:new T.Vector3()},
    drift:{value:new T.Vector2()},framing:{value:new T.Vector3()},contact:{value:new T.Vector4()}
  };
  if(typeof __ONLINE__!=='undefined'&&__ONLINE__)u.trialNight={value:0};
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
      uniform sampler2D behemoth;
      uniform vec2 viewport;
      uniform float veil;
      varying vec3 direction;
      vec4 titan(vec2 uv){
        vec2 px=vec2(.568,.85)*(.00144*veil*viewport.y)/viewport;
        vec4 s=.24*texture2D(behemoth,uv);
        s+=.12*(texture2D(behemoth,uv+px)+texture2D(behemoth,uv-px)
          +texture2D(behemoth,uv+vec2(px.x,-px.y))+texture2D(behemoth,uv+vec2(-px.x,px.y)));
        s+=.07*(texture2D(behemoth,uv+vec2(2.22*px.x,0.))+texture2D(behemoth,uv-vec2(2.22*px.x,0.))
          +texture2D(behemoth,uv+vec2(0.,2.22*px.y))+texture2D(behemoth,uv-vec2(0.,2.22*px.y)));
        return s;
      }
      void main(){
        vec3 d=normalize(direction);
        if(dive>.02){gl_FragColor=vec4(waterFog(d),1.);return;}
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
          float bank=(1.-smoothstep(-.03,.165,h))*.76;
          float cirrus=smoothstep(.316,.521,h+.156*(b.a-.46));
          float stratus=.34*(1.-smoothstep(.006,.086,abs(h-.192)))*smoothstep(.36,.73,b.a+.15*c.a);
          float density=clamp(.09*veil+bank+stratus+cirrus*(.38+.75*vapor)+.08*(c.a-.4),.065,.95);
          vec4 deep=titan(gl_FragCoord.xy/viewport);
          // Samples partly outside the mesh already contain black coverage.
          vec3 shadow=deep.rgb/max(.001,deep.a);
          float flare=pow(max(0.,dot(d,flareDir)),18.)*flash;
          vec3 bankColor=mix(farSky,vec3(.22,.32,.40)+vec3(.35,.55,.67)*flare,bank*.43+stratus*.36);
          col=mix(farSky,shadow,deep.a);
          col=mix(col,bankColor,density);
          col+=(stratus+bank*.73+cirrus*.5)*(vapor-.42)*vec3(.10,.14,.17);
        }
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
  return function update(s,hull,camera,clock,flash,dir,dive,death,night=0,spectating=false){
    updateWaves(u,s);
    if(typeof __ONLINE__!=='undefined'&&__ONLINE__)u.trialNight.value=night;
    skyMesh.position.copy(camera.position);
    u.clockT.value=clock;u.flash.value=flash;u.dive.value=dive;u.flareDir.value.copy(dir);
    u.vessel.value.set(s.x,s.z,s.heading,s.speed);
    const planePitch=Math.max(-1.16,Math.min(1.16,Math.tan(s.pitch)));
    const board=!spectating&&isBoard(s.id);
    const planeHeel=Math.sin(s.roll)*Math.cos(s.pitch)*(board?.81:s.cabin?.knocked?.07:.47);
    const support=Math.min(1,Math.max(board?.78:0,(s.intensity-.33)*2.2));
    u.contact.value.set(board&&!s.tick?s.y:s._surface,planePitch,planeHeel,spectating?0:support*Math.max(0,1-death*.75));
    u.framing.value.set(s.y,dive>.02||spectating?0:1,board?1:0);
    u.drift.value.set(s.yawRate*.47/Math.max(3.5,Math.abs(s.speed)),(s._side||0)/Math.max(4,Math.abs(s.speed)));
    u.prevailing.value.set(-Math.sin(s.windHeading),Math.cos(s.windHeading));
    for(let i=0;i<2;i++){
      const w=i?s._pastWave:s._wave,{mesh,fold}=breakers[i];
      const z=(s._next+i)*264-s._scroll;
      mesh.visible=!!w&&dive<=.02&&s.intensity>.15;
      fold.visible=mesh.visible&&s.intensity>.29&&Math.abs(z-s.z)<328;
      if(mesh.visible){
        const props=mesh.material.uniforms;
        props.peak.value.set(w.a,w.b,z,lipForce(s,w));
        props.curlSize.value=lipHeight(s,w);
      }
    }
    u.shape.value.set(hull.beam,hull.length,spectating?0:Math.max(0,1-death*.72),s.intensity);
  }
}
