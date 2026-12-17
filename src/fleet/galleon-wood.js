import { TAU, paint, plus } from './kit.js';

export const DECK = 1.85;
export const CASTLE = 2.34;
export const MAST_Z = [-7.4, 0, 7.4];
export const GUN_Z = [-4.7, -2.35, 3.15];
export const flankKey = side => side < 0 ? 'port' : 'starboard';
// In the mooring preview only the sea clock advances. Give cloth and crew a
// slow idle cycle there, leaving the scored simulation clock untouched.
export const atMooring = s => !s.dead && s.tick===0 && s.t===0 && s._clock>0;
export const rigTime = s => atMooring(s)?s._clock*4.8:(s.t||0);
export const W = {
  // The shell uses the same finish packing as the modern fleet. The three
  // wood families use distinct metal channels to orient their grain.
  planks: [0x945136,0x7d422c,0x8b5034,0x67351f,0x784531,0x693b29,0x7c4932].map(c=>paint(c,.34,.041)),
  teak: [0xb77b4c,0xb78759,0x9f6a42,0xba8055,0xa87451,0xc48854,0xb67a4c].map(c=>paint(c,.46,.041)),
  oak: paint(0x854322,.33,.043), truss: paint(0x4d2619,.39,.043),
  cask: paint(0xa96537,.43,.043), dark: paint(0x371f18,.4,.041),
  pitch: paint(0x251917,.46,.027), tar: paint(0x181514,.55,.03),
  pitchRed: paint(0x552720,.46,.045), teal: paint(0x18484c,.34,.065),
  sea: paint(0x123039,.34,.11), blue: paint(0x162d3d,.35,.091),
  red: paint(0xc6391d,.33,.045,.055), burgundy: paint(0x75241c,.4,.045),
  black: paint(0x070c12,.51,.09), iron: paint(0x35414b,.27,.66),
  steel: paint(0x4b5558,.24,.72), brass: paint(0xdb8e38,.28,.56,.079),
  gold: paint(0xffc362,.23,.59,.15), bronze: paint(0x92501f,.38,.51,.046),
  rope: paint(0xb1885b,.76,.01), stay: paint(0x422f21,.68,.01),
  hemp: paint(0x885d36,.72,.01), draw: paint(0xe9c285,.65,.01,.024),
  wick: paint(0xffb249,.44,.01,2.55), fire: paint(0xffda80,.4,.01,3.45),
  glow: paint(0xf67824,.3,.01,1.35), ember: paint(0xd25919,.4,.01,.7),
  scar: paint(0xc89058,.57,.021), verdigris: paint(0x548474,.5,.29),
};

// Stable variation shared by plank lengths, paint wear, canvas and uniforms.
export function hash(i) {
  const h=Math.sin(i*47.515+113.9)*35173.2168;
  return h-Math.floor(h);
}

export function lantern(b,[x,y,z],s=1,halo=true) {
  const p=(h,a=0,d=0)=>[x+s*a,y+s*h,z+s*d];
  b.rod(W.iron,p(-.34),p(-.21),.095*s,7);
  b.rod(W.brass,p(-.22),p(-.16),[.127*s,.185*s],8);
  b.rod(W.wick,p(-.16),p(.19),[.142*s,.179*s],8);
  b.rod(W.iron,p(.18),p(.23),.207*s,8);
  b.rod(W.brass,p(.225),p(.355),[.204*s,.06*s],8);
  b.ball(W.gold,p(.367),.046*s,null,6,3);
  for(let i=0;i<4;i++){
    const a=TAU*(i+.5)/4, u=Math.cos(a),v=Math.sin(a);
    b.rod(W.iron,p(-.17,u*.144,v*.144),p(.206,u*.18,v*.18),.019*s,4);
  }
  if(halo) b.glow(p(.01,0,.183),0xff8726,2.11*s,.61);
}

export function hawser(b,p,r=.26) {
  const points=[];
  for(let i=0;i<=38;i++){
    const t=i/38, a=t*TAU*3.65, d=r*(.37+.66*t);
    points.push(plus(p,[d*Math.cos(a),.018,d*Math.sin(a)*.84]));
  }
  b.tube(W.rope,points,r*.089,4);
}

// Grain follows a plank even in flight. This adds surface detail without
// relying on a texture download or an additional pass over the whole ship.
export function weatherWood(book) {
  let ready=false;
  book.tick.push(()=>{
    if(ready) return;
    for(const piece of book.pieces) piece.node.traverse(node=>{
      if(!node.isMesh) return;
      const attr=node.geometry.attributes.scFinish;
      let hasWood=false;
      for(let i=0;i<attr.count;i++){
        const m=attr.getY(i);
        if(m>.0409 && m<.0431){ hasWood=true;break; }
      }
      if(!hasWood) return;
      const m=node.material, compile=m.onBeforeCompile;
      m.customProgramCacheKey=()=> 'sea-fleet-timber-2';
      m.onBeforeCompile = shader=>{
        compile(shader);
        shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`
          #include <color_fragment>
          if(vScFinish.y > .0409 && vScFinish.y < .0431){
            vec2 st = vScFinish.y < .042
              ? vec2(vScPos.z, vScPos.x + vScPos.y * .86)
              : vec2(vScPos.y + vScPos.x * .2, vScPos.z + vScPos.x * .81);
            float wave = st.y * 139.0 + sin(st.x*6.5+st.y*14.)*1.6
                         + sin(st.y*30.0+st.x*1.4)*3.35;
            float wood = sin(wave)*.104 + sin(wave*2.7)*.052
                         - pow(abs(sin(wave*.41)),10.)*.13;
            float filtered = 1.0 - smoothstep(.004,.045,length(fwidth(st)));
            diffuseColor.rgb *= .98 + wood * filtered + .047*sin(st.x*6.6+st.y*13.3);
          }
        `);
      };
    });
    ready=true;
  });
}
