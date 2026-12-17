// Public boat summaries have no playable hull, fracture graph or crew physics.
// The silhouettes share the yard's metre scale, colour space and fittings.
import * as T from 'three';
import {Batch,M,paint,ringXZ,sides} from './fleet/kit.js';
import {boardPose,companionSplash} from './fleet/board-pose.js';
import {swimmerPose} from './fleet/swimmer-pose.js';
import {SHIPS,water} from './sim.js';
import {isBoard,isRider} from './catalog.js';
import {swimDepth} from './ocean.js';

const min=Math.min,max=Math.max,sin=Math.sin,cos=Math.cos,hypot=Math.hypot,PI=Math.PI;
const zones=['','bow','port','starboard','stern','drive','rudder'];
const clamp=x=>min(1,max(0,x));
const rigs=[
  [-7.4,14.2,[[9.12,8.68,3.86],[12.98,6.63,3.44]]],
  [0,16,[[10.46,10.27,4.56],[14.72,7.85,3.89]]],
  [7.4,12.88,[[9.12,6.11,2.84],[11.86,4.67,2.37]]]
];
// z, half-beam, deck, keel. Stations match the local ship builders.
const stations={
  speed:[[-4,.028,1.015,.758],[-3.46,.62,.91,-.01],[-2.57,1.02,.8,-.28],[-1.38,1.23,.7,-.41],
    [.37,1.275,.69,-.4],[1.05,1.26,.72,-.39],[2.7,1.16,.64,-.34],[3.52,1.08,.57,-.28]],
  kayak:[[-1.9,.018,.314,.21],[-1.5,.18,.24,-.04],[-.71,.36,.19,-.12],[.015,.425,.18,-.134],
    [.77,.36,.19,-.11],[1.52,.166,.24,-.025],[1.9,.015,.28,.19]],
  yacht:[[-8,.056,2.03,.67],[-7.16,1.01,1.84,-.29],[-5.23,1.95,1.58,-.75],[-2.97,2.26,1.39,-.87],
    [.14,2.3,1.25,-.82],[2.4,2.27,1.17,-.75],[4.31,2.18,1.11,-.67],[5.96,2.04,1.05,-.52],
    [6.41,1.99,.84,-.47],[7.11,1.79,.34,-.38]],
  galleon:[[-12.51,.085,3.58,.28],[-11.3,1.25,3.27,-.93],[-9,2.56,3.01,-1.82],[-7.4,2.99,2.86,-2.06],
    [-4.7,3.38,2.72,-2.32],[0,3.49,2.72,-2.36],[3.15,3.44,2.72,-2.33],[6.12,3.32,2.81,-2.24],
    [8.65,3.1,3.07,-1.95],[10.86,2.81,3.25,-1.27],[12.63,2.47,3.37,-.12]]
};
export function topOf(boat){
  const r=boat.rigOrPaddle||0;
  switch(boat.ship){
    case 'galleon': return max(4.7,...rigs.map(([,y],i)=>r&(8<<i)?0:y+.42));
    case 'yacht': return r&32?2.8:r&8?4.5:6.16;
    case 'kayak': return 1.13;
    case 'panel': return .61;
    case 'swim': return .47;
    case 'surf': return .57+clamp(boat.stance||0)*clamp((boat.balance??1)*5)*(boat.braced?.91:1.16);
    default: return 1.52;
  }
}

// Match the local five-point waterline up close. A distant boat needs only one
// sample. Flooding removes displacement even between two cosmetic damage tiers.
export function waterline(s,b,close){
  if(Number.isFinite(b.y))return b.y;
  const h=SHIPS[b.ship],w=h.beam*.42,p=b.parts||{};
  let y=water(s,b.x,b.z);
  if(close){
    const d=h.length*.405,f=sin(b.heading||0),g=cos(b.heading||0);
    y=.54*y+.12*(water(s,b.x+f*d,b.z-g*d)+water(s,b.x-f*d,b.z+g*d))+
      .11*(water(s,b.x+g*w,b.z+f*w)+water(s,b.x-g*w,b.z-f*w));
  }
  if(b.ship==='swim')return y-swimDepth(b);
  const loss=.09*(2-(p.bow??1)-(p.stern??1))+.13*(2-(p.port??1)-(p.starboard??1));
  return y-w*((b.flood||0)*.48+loss);
}

function planking(b,id,detail,section){
  const tall=id==='galleon',modern=id==='yacht',tiny=id==='kayak';
  const [body,boot,belt,rail,deck]=tall?[paint(0x82422b),paint(0x244047),M.brass,paint(0x38201c),paint(0xb67b49)]:
    modern?[M.navy,M.navy,M.brass,M.cream,M.white]:tiny?[M.orange,M.red,M.cream,M.ink,paint(0xff9317)]:
    [paint(0xf44515),paint(0xbd2011),M.white,M.ink,paint(0xf44515)];
  const rows=stations[id],l=SHIPS[id].length,depth=SHIPS[id].beam;
  for(const side of sides){
    const to=([z,w,y,k],u,v)=>[side*w*u,y+(k-y)*v,z];
    for(let i=1;i<rows.length;i++){
      const span=[rows[i-1],rows[i]],middle=(span[0][0]+span[1][0])/2;
      const part=middle<-.27*l?1:middle>.26*l?4:side<0?2:3,mask=1<<(part-1);
      // A ripped section leaves the keel, inboard edge and ribs behind.
      const strip=(mat,a,c,d,e)=>b.strip(mat,span.map(r=>[to(r,a,c),to(r,d,e)]));
      section(part,0,()=>{
        strip(boot,0,1,.87,.67);
        strip(deck,0,0,.76,0);
        if(detail){
          strip(M.ink,.75,.03,.76,.55);
          strip(body,.87,.67,.97,.5);
        }else strip(body,.87,.67,.98,.21);
      });
      section(part,mask,()=>{
        if(detail){
          strip(body,.97,.5,.99,.28);
          strip(belt,.99,.28,1,.225);
          strip(modern?M.white:body,1,.225,1,.06);
        }else strip(modern?M.white:body,.98,.21,1,.06);
        strip(rail,1,.06,.98,0);
        strip(deck,.98,0,.76,0);
        if(tall&&detail){
          for(const f of [.12,.43])strip(M.brass,1.001,f,1.001,f+.014);
        }
      });
    }
    if(detail&&(modern||tall)){
      const offset=modern?.49:.34;
      const edge=rows.slice(0,-1).map(([z,w,y])=>[side*w*.95,y+offset,z]);
      section(side<0?2:3,side<0?2:4,()=>{
        b.tube(tall?M.brass:M.silver,edge,tall?.049:.026,4);
        for(const [x,y,z] of edge)b.rod(tall?M.wood:M.steel,[x,y-offset,z],[x,y,z],tall?.055:.023,4);
      });
    }
  }
  const [z,w,y,k]=rows.at(-1);
  section(4,8,()=>{
    b.cap(tall?body:deck,[[-w,y,z],[w,y,z],[w*.86,(y+2*k)/3,z],[0,k,z],[-w*.86,(y+2*k)/3,z]]);
    for(const side of sides)b.box(tall?M.lamp:M.hot,[side*w*.69,y*.69,z+.03],[depth*.173,depth*.041,.055]);
  });
  if(detail) section(6,32,()=>{
    b.box(M.graphite,[0,-.035,z+.09],[depth*.05,depth*.16,depth*.12]);
    b.rod(M.steel,[0,y*.57,z],[0,.012,z+.105],depth*.025,5);
  });
}

function pilot(b,x,y,z,dry,detail){
  const skin=paint(0xca875b,.67),coat=dry?M.navy:paint(0x256e82);
  if(detail){
    b.ball(coat,[x,y+.18,z],[.224,.291,.164],null,7,5);
    b.ball(dry?M.red:M.orange,[x,y+.26,z],[.237,.234,.17],null,7,4);
    b.ball(skin,[x,y+.619,z-.067],[.104,.137,.11],null,7,5);
    b.ball(M.white,[x,y+.706,z-.064],[.133,.103,.151],null,7,4);
    b.box(M.tint,[x,y+.655,z-.164],[.2,.048,.056]);
    b.box(M.ink,[x,y+.29,z+.172],[.313,.046,.021]);
    for(const s of sides){
      if(dry)b.tube(coat,[[x+s*.17,y+.38,z],[x+s*.285,y+.23,z-.09],[x+s*.24,y+.32,z-.343]],.067,5);
      else b.tube(M.navy,[[s*.1,y+.072,z],[s*.122,y+.131,z-.438],[s*.14,y+.024,z-.748]],.079,5);
    }
  }else{
    b.box(M.orange,[x,y+.23,z],[.39,.47,.29]);
    b.box(M.white,[x,y+.62,z],[.23,.25,.24]);
  }
}
function launch(b,detail,section){
  section(0,0,()=>{
    b.box(M.ink,[0,.684,-.035],[1.898,.072,2.12]);
    b.box(M.tint,[0,.922,-.916],[1.944,.554,.148],0,[-.65,0,0]);
    if(detail){
      b.box(M.ink,[0,.777,-.762],[1.765,.211,.414],.095,null,1);
      b.hoop(M.graphite,[.42,.946,-.414],.17,.019,2,10,4);
      b.box(M.tint,[0,.848,-2.48],[.637,.053,.67],.115,[.081,0,0],1);
      b.box(M.whiteLed,[0,.998,-3.84],[.193,.06,.086]);
      for(const s of sides){
        b.box(M.cream,[.42*s,.808,.213],[.53,.63,.168],.063,[.13,0,0],1);
        b.rod(M.silver,[s*.95,.729,-1.09],[s*.95,1.137,-.751],.031,5);
        b.box(M.white,[s*.365,.873,-2.51],[.256,.024,1.67],0,[.076,.14*s,0]);
        b.box(M.white,[s*.537,.692,2.166],[.248,.03,2.077],0,[.06,0,0]);
        b.box(s<0?M.hot:M.green,[s*1.21,.733,.65],[.111,.07,.215]);
        b.tube(M.silver,[[s*.78,.79,-2.71],[s*.842,.905,-2.49],[s*.981,.843,-1.93],[s*.998,.745,-1.74]],.023,4);
      }
      b.box(M.cream,[0,.792,.863],[1.693,.29,.191]);
    }
    pilot(b,.42,.632,0,true,detail);
  });
  section(5,16,()=>{
    for(const side of sides){
      const x=side*.673;
      b.box(M.graphite,[x,.726,2.284],[.558,.088,1.376],0,[.067,0,0]);
      if(detail){
        for(let j=0;j<6;j++)b.box(M.steel,[x,.783-j*.008,2+j*.133],[.408,.03,.047]);
        b.rod(M.graphite,[x,.184,3.49],[x,.184,3.766],.128,7);
      }
    }
    b.box(M.ink,[0,.253,3.796],[.761,.08,.47]);
  });
}
function canoe(b,detail,section){
  section(0,0,()=>{
    b.box(M.ink,[0,.19,.034],[.54,.045,1.127]);
    if(detail){
      b.rod(paint(0x256e82),[0,.25,.926],[0,.293,1.338],.119,7);
      for(const z of [-1.47,-1.3,.985,1.241])
        for(const s of sides)b.rod(M.ink,[s*.135,.3,z],[-s*.135,.296,z+.142],.015,4);
      b.box(M.lamp,[.13,.32,1.087],[.055,.166,.075]);
      b.rod(M.ink,[0,.208,-1.09],[0,.244,-1.09],.15,10);
      b.box(M.graphite,[0,.334,.39],[.407,.279,.056],0,[.187,0,0]);
      for(const s of sides){
        b.tube(M.ink,[[s*.334,.19,-.558],[s*.397,.219,.02],[s*.324,.195,.682]],.028,5);
        b.tube(M.cream,[[s*.374,.18,.027],[s*.375,.274,.081],[s*.353,.234,.416],[s*.34,.18,.432]],.014,4);
      }
    }
    pilot(b,0,.235,.186,false,detail);
  });
  if(detail)section(0,0,()=>{
    for(const s of sides){
      b.tube(paint(0x256e82),[[s*.17,.615,.186],[s*.292,.481,.052],[s*.346,.658,-.16]],.066,6);
      b.ball(M.ink,[s*.346,.658,-.16],.075,null,6,4);
    }
  },4,1);
  section(5,16,()=>{
    b.rod(M.ink,[-1.09,.658,-.16],[1.09,.658,-.16],.024,5);
    for(const s of sides)b.box(M.orange,[s*.975,.658,-.16],[.375,.069,.17],detail?.058:0,null,1);
  },4);
}
function cruiser(b,detail,section){
  const ivory=paint(0xfcf5df),teak=paint(0xbf8a5e),screen=paint(0x21475b,.18,.35);
  const slab=(m,y,z,w,d,h)=>b.box(m,[0,y,z],[w,h,d],detail?.16:0,null,1);
  section(1,1,()=>{
    slab(M.cream,1.725,-4.79,2.392,1.967,.189);
    if(detail)for(const x of [-.8,0,.8])b.box(teak,[x,1.833,-4.161],[.709,.125,.61],.047,null,1);
  });
  section(0,0,()=>{
    slab(ivory,1.373,.946,3.872,5.856,.356);
    slab(M.wood,1.213,4.602,3.543,2.722,.155);
    if(detail){
      b.box(M.navy,[0,1.84,-2.021],[3.35,.873,.392],0,[-.32,0,0]);
      for(const s of sides)b.rod(M.steel,[s*1.58,1.14,4.14],[s*1.645,2.754,4.227],.062,5);
    }
  });
  for(const s of sides){
    section(s<0?2:3,s<0?64:128,()=>{
      b.box(screen,[s*1.867,2.082,.823],[.085,1.207,5.556]);
      if(detail)for(const z of [-1.94,-.76,.69,2.27,3.57])b.box(ivory,[s*1.915,2.147,z],[.091,1.246,.066]);
    });
  }
  section(0,4096,()=>{
    b.box(screen,[0,2.109,-1.972],[3.718,1.349,.114],0,[-.35,0,0]);
    b.box(screen,[0,2.112,3.62],[3.706,1.225,.101]);
  });
  section(0,8192,()=>{
    slab(ivory,2.861,1.102,4.034,7.087,.324);
    slab(teak,3.052,1.187,3.158,5.363,.07);
    b.box(screen,[0,3.654,-1.316],[3.106,.757,.095],0,[-.52,0,0]);
    for(const s of sides){
      b.box(ivory,[s*1.596,3.261,1.014],[.27,.495,4.887]);
      b.box(s<0?M.hot:M.green,[s*1.72,3.495,1.843],[.194,.085,.202]);
    }
    if(detail){
      pilot(b,.6,3.492,.168,true,true);
      slab(ivory,3.313,-.839,3.097,1.343,.459);
      b.box(M.tint,[.63,3.66,-.468],[1.183,.26,.293],0,[-.31,0,0]);
      for(const side of sides){
        b.tube(M.silver,[[side*1.65,3.446,2.038],[side*1.65,3.816,2.708],
          [side*1.65,3.816,3.674],[side*.65,3.816,3.831],[side*.65,3.155,3.831]],.035,4);
        b.box(M.navy,[side*1.743,3.24,1.02],[.038,.108,4.61]);
      }
      for(let i=0;i<7;i++)b.box(teak,[-1.311,1.334+i*.27,4.94-.142*i],[.58,.058,.17]);
      b.box(M.lamp,[0,2.843,4.677],[3.04,.038,.057]);
    }
  });
  section(0,8192|2048,()=>{
    for(const s of sides){
      b.rod(ivory,[s*1.548,3.246,2.178],[s*1.234,4.902,2.856],.177,5);
      if(detail)b.ball(ivory,[s*.95,5.255,2.808],.224,null,7,5);
    }
    slab(ivory,4.926,2.764,3.161,1.044,.23);
    b.rod(M.silver,[0,4.98,2.742],[0,6.015,2.744],.047,5);
    b.box(M.lamp,[0,6.037,2.748],[.142,.106,.134]);
  });
  if(detail){
    section(0,1024|8192,()=>{for(const x of [-.64,.64])b.box(M.cream,[x,3.364,.671],[.71,.632,.236],.087,null,1)});
    section(0,512,()=>slab(M.cream,1.513,5.11,2.04,.62,.362));
    section(0,256,()=>slab(teak,1.706,4.27,1.14,.58,.12));
    section(5,16,()=>{for(const x of [-.44,.44])b.box(M.graphite,[x,.673,6.872],[.748,.242,.352])});
  }
  section(4,8,()=>{
    slab(teak,.366,7.458,3.633,1.023,.14);
    if(detail){
      b.box(ivory,[0,1.079,6.245],[1.935,1.027,.734],0,[-.25,0,0]);
      b.box(M.navy,[0,1.252,6.619],[1.58,.372,.091],0,[-.25,0,0]);
      for(const side of sides){
        for(let i=0;i<4;i++)b.box(teak,[side*1.25,1.168-.155*i,6.081+.254*i],[.47,.071,.236]);
        b.box(M.lamp,[side*1.21,.362,7.981],[.481,.046,.039]);
      }
    }
  });
}

function frigate(b,detail,section){
  const canvas=paint(0xe9d1a1,.82),rust=paint(0x9f4130,.69),oak=paint(0x67351f),pitch=paint(0x2a1d18);
  section(1,1,()=>b.rod(oak,[0,2.48,-9.26],[0,5.16,-15.46],[.232,.102],6));
  section(4,8,()=>{
    b.box(oak,[0,3.602,10.421],[4.899,1.781,4.596]);
    b.box(M.brass,[0,4.606,10.524],[5.14,.228,4.804]);
    if(detail){
      for(let i=-3;i<=3;i++)b.box(M.lamp,[i*.603,3.723,12.747],[.417,.588,.106]);
      b.box(oak,[0,5.133,12.559],[5.118,.106,.14]);
      for(const s of sides){
        b.box(oak,[s*2.433,5.133,10.542],[.133,.108,4.1]);
        for(const z of [8.526,10.494,12.559])b.rod(oak,[s*2.433,4.69,z],[s*2.433,5.178,z],.069,4);
        b.rod(M.lamp,[s*2.434,5.14,12.56],[s*2.434,5.573,12.56],.198,5);
        for(const z of [10.12,11.46])b.box(M.lamp,[s*2.46,3.749,z],[.065,.39,.751]);
      }
      b.rod(pitch,[0,4.692,10.52],[0,5.561,10.52],.118,5);
      b.hoop(oak,[0,5.347,10.52],.457,.055,2,12,4);
    }
    else b.box(M.lamp,[0,3.717,12.747],[3.921,.357,.106]);
  });
  for(const side of sides){
    section(side<0?2:3,side<0?2:4,()=>{
      if(detail){
        for(const z of [-4.7,-2.35,3.15]){
          b.box(pitch,[side*3.411,1.77,z],[.133,.956,1.258]);
          b.rod(M.graphite,[side*3.26,1.86,z],[side*4.043,1.86,z],.194,7);
          b.box(M.red,[side*2.647,2.836,z],[.895,.352,.663]);
          const x=side*1.58;
          b.rod(M.navy,[x,2.686,z],[x,3.253,z],.182,5);
          b.rod(z<0?M.cream:rust,[x,3.234,z],[x,3.732,z],[.173,.226],5);
          b.rod(pitch,[x,3.705,z],[x,4.013,z],.13,5);
          b.rod(M.red,[x,3.929,z],[x,4.047,z],.173,5);
        }
        for(let i=0;i<4;i++)b.box(oak,[side*(.201+i*.43),2.742,.089],[.034,.02,9.324]);
      }else b.box(pitch,[side*3.432,1.731,-.25],[.132,.617,7.45]);
    });
  }
  for(let i=0;i<rigs.length;i++){
    const [z,top,tiers]=rigs[i],off=2048<<i;
    section(5,off,()=>{
      b.rod(oak,[0,2.664,z],[0,top,z],[.211,.083],detail?7:4);
      b.cap(M.red,[[0,top+.2,z],[.21,top-.32,z+2.1],[0,top-.48,z+.16]]);
      if(detail){
        b.rod(pitch,[0,top-1.15,z],[0,2.644,z<0?z-4.33:z-6.81],.034,4);
        b.rod(M.brass,[0,top-.429,z],[0,top+.163,z],.118,5);
        for(const s of sides)b.rod(pitch,[s*2.921,2.67,z+.694],[0,top-3.34,z],.035,4);
      }
      for(const [h,w] of tiers)b.rod(oak,[-w*.516,h,z],[w*.516,h,z],.101,4);
    });
    for(const [h,w,drop] of tiers){
      section(5,off,()=>{
        const point=(u,v,d=0)=>[w*u*.5*(1-.06*v),h-drop*v+.17*u*u*v,z-.19-.77*sin(PI*v)*(1-.6*u*u)+d];
        const n=detail?8:2,m=detail?4:2;
        for(let j=0;j<n;j++){
          const rows=[];
          for(let k=0;k<=m;k++)rows.push([point(2*j/n-1,k/m),point(2*(j+1)/n-1,k/m)]);
          b.strip(detail&&(!j||j===n-1)?rust:canvas,rows);
        }
        if(detail){
          // The same compass emblem can be read from either side of the linen.
          for(const s of sides)for(let k=0;k<8;k++){
            const at=(a,u)=>point(.31*u*cos(a),.5+.32*u*sin(a),.13*s);
            const angle=PI*k/4;
            b.cap(k%2?rust:M.navy,[at(angle-.29,.27),at(angle,k%2?.66:1),at(angle+.29,.27),point(0,.5,.13*s)]);
          }
        }
      },1+i,h);
    }
  }
}

function driftPanel(b,detail,section){
  const cedar=paint(0x9a4828,.49),heart=paint(0x6d321f,.46),bevel=paint(0xc9743d,.39);
  const brass=paint(0xf8ba52,.32,.37,.1);
  const bloom=(x,z,r)=>{
    // A low-poly brass inlay at each end of the carved fields.
    for(let i=0;i<6;i++){
      const a=PI*i/3;
      b.cap(brass,[[x,.126,z],[x+r*cos(a-.29),.122,z+r*sin(a-.29)],
        [x+r*cos(a+.29),.122,z+r*sin(a+.29)]]);
    }
  };
  section(0,0,()=>{
    b.box(heart,[0,.008,-.066],[.488,.144,1.198]);
    b.box(cedar,[0,.09,-.066],[.459,.024,1.147]);
  });
  section(1,1,()=>{
    b.box(cedar,[0,.014,-1.07],[1.30,.173,.46]);
    b.box(brass,[0,.113,-1.234],[1.262,.023,.035]);
    if(detail){
      b.box(heart,[0,.108,-1.036],[1.238,.015,.309]);
      for(const x of [-.49,-.252,0,.252,.49])bloom(x,-1.036,x?.098:.136);
    }
  });
  section(4,8,()=>{
    b.box(heart,[0,.011,.841],[1.30,.154,.242]);
    b.box(brass,[0,.091,.845],[1.197,.017,.046]);
    for(let i=0;i<9;i++){
      const x=-.648+.144*i,end=1.265-.103*(1+sin(i*5.2));
      const point=(v,z)=>[x+v*.144,.09,z];
      b.cap(i%2?cedar:bevel,[point(0,.955),point(.07,end),point(.42,end+.035),
        point(.88,end-.06),point(1,.955)]);
    }
  });
  section(5,16,()=>b.box(cedar,[0,.019,.626],[.488,.158,.187]));
  section(6,32,()=>{
    b.box(heart,[0,.014,-.7525],[.488,.155,.175]);
    if(detail)b.tube(brass,[[-.128,.083,-.75],[-.128,.159,-.75],[.128,.159,-.75],[.128,.083,-.75]],.024,4);
  });
  for(const s of sides){
    const side=s<0?2:3;
    section(side,1<<(side-1),()=>{
      b.box(cedar,[s*.447,.017,-.06],[.406,.17,1.56]);
      b.box(bevel,[s*.588,.112,-.06],[.043,.018,1.54]);
      if(detail){
        b.box(heart,[s*.421,.11,-.06],[.278,.013,1.49]);
        for(const z of [-.56,-.06,.44])bloom(s*.42,z,.108);
        b.box(brass,[s*.619,.106,-.06],[.017,.012,1.529]);
      }
    });
  }
}
function surfboard(b,detail,section){
  const foam=paint(0xfff8e6,.26),red=paint(0xff484a,.29),aqua=paint(0x24e4e4,.24),pad=paint(0x142d47,.6);
  // Rounded rails, a raised nose and a small kick at the tail.
  const rows=[[-1.225,.016,.211],[-1.12,.151,.151],[-.84,.25,.102],[-.41,.309,.086],
    [.09,.32,.085],[.47,.31,.085],[.82,.278,.095],[1.08,.215,.111],[1.225,.131,.132]];
  for(const side of sides)for(let i=1;i<rows.length;i++){
    const segment=[rows[i-1],rows[i]],part=i<=2?1:i>=7?4:side<0?2:3;
    const band=(mat,u,y,v,k)=>b.strip(mat,segment.map(([z,w,h])=>[[u*side*w,h+y,z],[v*side*w,h+k,z]]));
    section(part,part===1||part===4?1<<(part-1):0,()=>{
      band(foam,0,-.128,.822,-.089);
      band(i===1?red:i===6?pad:foam,0,0,.67,0);
    });
    section(part,1<<(part-1),()=>{
      band(i===3?red:aqua,.67,0,.89,-.002);
      band(red,.89,-.002,1,-.031);
      band(aqua,1,-.031,.822,-.089);
    });
  }
  section(6,32,()=>{
    b.cap(pad,[[0,-.01,.757],[0,-.242,1.011],[0,-.02,1.084]]);
    if(detail)for(const s of sides)b.cap(red,[[s*.145,.007,.675],[s*.168,-.154,.842],[s*.145,.01,.965]]);
  });
  section(4,8,()=>b.cap(pad,[[-.13,.132,1.225],[.13,.132,1.225],[.109,.043,1.225],[0,.004,1.225],[-.109,.043,1.225]]));
  if(detail)section(5,16,()=>{
    for(let i=0;i<5;i++)b.box(M.ice,[0,.096+i*.002,.49+.069*i],[.34,.012,.026],0,[-.05,0,0]);
  });
  if(detail)section(1,1,()=>{
    for(const s of sides)for(let j=0;j<3;j++){
      const z=-.72-.1*j,y=.101+.014*j;
      b.quad([red,aqua,pad][j],[0,y,z],[s*.187,y+.009,z-.077],
        [s*.178,y+.018,z-.139],[0,y+.009,z-.063]);
    }
  });
}

// Each vertex carries a part, a disappearance mask and an optional animation.
// Both LODs use one shader. Rig state and local damage travel once per instance.
function prototype(id,detail){
  const b=new Batch({batches:[]},null,id,new T.Group()),tags=[];
  const section=(part,mask,draw,motion=0,pivot=0)=>{
    draw();
    while(tags.length*3<b.opaque.p.length*4)tags.push(part,mask,motion,pivot);
  };
  if(id==='wood'){
    section(0,0,()=>{
      for(const i of [-1,0,1])b.box(paint(i?0xb66a32:0xf1b267),[i*.373,.075,.084*i],[.35,.235,i?2.31:2.566],.052,null,1);
      for(const z of [-.665,.665])b.box(M.cream,[0,.108,z],[1.191,.292,.093]);
      b.box(M.green,[0,.258,0],[.72,.04,.174]);
      b.box(M.green,[0,.26,0],[.172,.045,.721]);
    });
  }else if(isBoard(id)){
    (id==='panel'?driftPanel:surfboard)(b,detail,section);
  }else{
    planking(b,id,detail,section);
    ({galleon:frigate,yacht:cruiser,speed:launch,kayak:canoe})[id](b,detail,section);
  }
  const g=b.opaque.make();
  g.setAttribute('fleetTag',new T.Float32BufferAttribute(tags,4));
  for(const key of ['planks','machinery','status'])
    g.setAttribute(key,new T.InstancedBufferAttribute(new Float32Array(30*4),4).setUsage(T.DynamicDrawUsage));
  return g;
}
function finish(){
  const m=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,envMapIntensity:.57});
  m.customProgramCacheKey=()=>'coop-vessel-v1';
  m.onBeforeCompile=shader=>{
    shader.vertexShader=`
      attribute vec4 fleetTag, planks, machinery, status;
      varying vec4 vPaint;
      varying vec3 vLocal;
      varying vec2 vWear;
      attribute vec4 scFinish;
    `+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      int part=int(fleetTag.x);
      int bits=int(status.x);
      int action=int(fleetTag.z);
      float life=machinery.z;
      if(part>0 && part<=4)life=planks[part-1];
      if(part==5)life=machinery.x;
      if(part==6)life=machinery.y;
      vPaint=scFinish;
      vWear=vec2(1.-life,part==int(status.y)?status.z:0.);
      vLocal=position;
      if((bits & int(fleetTag.y))!=0)transformed=vec3(0.);
      else if(action==4){
        float p=float((bits>>8)&127)/127.;
        float side=bits>=32768?1.:-1.;
        float dip=sin(p*3.14159)*.74;
        float sweep=side*status.w*sin(6.28318*p)*.54;
        float x=position.x;
        float weight=fleetTag.w==0.?1.:clamp((.174-position.z)/.312,0.,1.);
        transformed.x=mix(x,x*cos(dip)*cos(sweep)+side*.14*dip,weight);
        transformed.y-=weight*side*sin(dip)*x;
        transformed.z-=weight*sin(sweep)*cos(dip)*x;
      }else if(action>0 && (bits & (128<<action))==0){
        transformed.y=mix(fleetTag.w,position.y,.075);
        transformed.z=mix(floor(position.z/7.4+.5)*7.4,position.z,.23);
      }
    `);
    shader.fragmentShader=`
      varying vec4 vPaint;
      varying vec3 vLocal;
      varying vec2 vWear;
    `+shader.fragmentShader
      .replace('#include <color_fragment>',`
        #include <color_fragment>
        if(vWear.x>.09){
          float split=dot(vLocal,vec3(1.61,2.27,.84))+.12*sin(dot(vLocal,vec3(24.,7.,13.)));
          float crack=1.-smoothstep(.004,.022+.11*vWear.x,abs(fract(split)-.5));
          diffuseColor.rgb*=1.-vWear.x*(.32+.64*crack);
        }
      `)
      .replace('#include <roughnessmap_fragment>','float roughnessFactor=vPaint.x;')
      .replace('#include <metalnessmap_fragment>','float metalnessFactor=vPaint.y;')
      .replace('#include <emissivemap_fragment>',`
        totalEmissiveRadiance+=diffuseColor.rgb*vPaint.z+vec3(1.,.22,.046)*vWear.y;
      `);
  };
  return m;
}

// A single streaming buffer for wake ribbons, flotsam beacons and danger zones.
// Each strip samples the same sea as its boat. Nothing here creates a splash or
// writes to a simulation, including when a camera switches to another player.
function ribbons(root){
  const g=new T.BufferGeometry(),count=24576;
  const xyz=new T.BufferAttribute(new Float32Array(3*count),3).setUsage(T.DynamicDrawUsage);
  const rgba=new T.BufferAttribute(new Float32Array(4*count),4).setUsage(T.DynamicDrawUsage);
  g.setAttribute('position',xyz);g.setAttribute('color',rgba);
  const m=new T.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false,
    toneMapped:false,side:T.DoubleSide,forceSinglePass:true,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2});
  const mesh=new T.Mesh(g,m);mesh.frustumCulled=false;mesh.renderOrder=4;
  root.add(mesh);
  let at=0,state,time;
  const sea=new T.Color(0xbce7ee),amber=new T.Color(0xffb644),warning=new T.Color(0xff5732),
    green=new T.Color(0x3ffbd5),light=new T.Color(0xfff4bf);
  const heel=new T.Euler(),sidePoint=new T.Vector3();
  function vertex(x,y,z,c,a){xyz.setXYZ(at,x,y,z);rgba.setXYZW(at++,c.r,c.g,c.b,a)}
  function ring(x,z,radius,thickness,c,alpha,segments,broken=false){
    if(at+segments*6>count)return;
    let lx,lz,ly,px,pz;
    for(let i=0;i<=segments;i++){
      const a=i*PI*2/segments,u=cos(a),v=sin(a);
      const rx=x+radius*u,rz=z+radius*v,ry=water(state,rx,rz)+.118;
      const qx=rx-thickness*u,qz=rz-thickness*v;
      if(i&&(!broken||i%4)){
        vertex(lx,ly,lz,c,alpha);vertex(px,ly,pz,c,alpha*.42);vertex(rx,ry,rz,c,alpha);
        vertex(px,ly,pz,c,alpha*.42);vertex(rx,ry,rz,c,alpha);vertex(qx,ry,qz,c,alpha*.42);
      }
      lx=rx;lz=rz;ly=ry;px=qx;pz=qz;
    }
  }
  function wake(b,h,near){
    const speed=hypot(b.vx||0,b.vz||0),push=clamp((speed-.5)/(.73*h.maxSpeed))*
      (b.ship==='swim'?.48*(1-clamp(swimDepth(b)/.39)):1);
    if(!push||b.dead||at+144>count)return;
    const dx=sin(b.heading||0),dz=-cos(b.heading||0),n=near?12:5;
    for(const side of sides){
      let lx,ly,lz,px,pz,fade;
      for(let i=0;i<=n;i++){
        const u=i/n,along=h.length*(.15+.44*u)+u*(2+speed)*push;
        const strip=(.064+.07*h.beam+.23*u)*(.72+.31*sin(i*3.6-time*8));
        const drift=(b.yawRate||0)*along*.34/max(speed,3.);
        const across=(h.beam*(.51-.08*u)+along*.19)*side+along*max(-.62,min(.62,drift));
        const x=b.x-dx*along-dz*across,z=b.z-dz*along+dx*across;
        const y=water(state,x,z)+.089;
        const qx=x+dz*strip*side,qz=z-dx*strip*side;
        const a=(1-u)*push*(.47+.15*sin(i*7.73+time*6));
        if(i){
          vertex(lx,ly,lz,sea,fade);vertex(px,ly,pz,sea,0);vertex(x,y,z,sea,a);
          vertex(px,ly,pz,sea,0);vertex(x,y,z,sea,a);vertex(qx,y,qz,sea,0);
        }
        lx=x;ly=y;lz=z;px=qx;pz=qz;fade=a;
      }
    }
  }
  function impact(hit){
    if(at+192>count)return;
    const u=(time-hit.at)/.74;
    const {x,z}=hit;
    ring(x,z,.36+u*(1.9+hit.force*2),.21,hit.quiet?sea:amber,.7*(1-u),16);
    const own=hit.ships.find(b=>b.seatId===state.seatId);
    if(own&&u<.72){
      const h=SHIPS[state.id];
      const flank=own.part==='port'||own.part==='starboard';
      const sign=own.part==='port'||own.part==='bow'?-1:1;
      const fade=(hit.quiet?.19:.85)*hit.force*(1-u/.72);
      const z0=clamp((-(x-state.x)*sin(state.heading)+(z-state.z)*cos(state.heading))/h.length+.5)-.5;
      const span=flank?h.length*.13:h.beam*.28;
      heel.set(state.pitch,-state.heading,state.roll,'YXZ');
      const vertexAt=(along,raise,a)=>{
        const px=flank?sign*h.beam*.51:along*span;
        const pz=flank?(max(-.23,min(.23,z0))*h.length+along*span):sign*h.length*.485;
        sidePoint.set(px,(.31+raise*.28)*h.beam,pz).applyEuler(heel);
        vertex(state.x+sidePoint.x,state.y+sidePoint.y,state.z+sidePoint.z,amber,a*fade);
      };
      vertexAt(-1,0,1);vertexAt(1,0,1);vertexAt(-1,1,0);
      vertexAt(-1,1,0);vertexAt(1,0,1);vertexAt(1,1,0);
    }
    for(let j=1;j<=18;j++){
      const a=j*2.417+x,burst=(.8+.61*sin(j*4.8))*hit.force;
      const distance=u*(1.12+2*burst),radius=.028+.052*(1.-u);
      const px=x+cos(a)*distance,pz=z+sin(a)*distance;
      const py=hit.y+.18+(5.52+burst*4.8)*u*(1-u)-u*u*.67;
      const c=j%3?sea:light,fade=(1.-u)*.87;
      vertex(px,py+radius,pz,c,fade);
      vertex(px+sin(a)*radius,py-radius,pz-cos(a)*radius,c,fade);
      vertex(px-cos(a)*radius*2,py-radius*3,pz-sin(a)*radius*2,c,.05);
    }
  }
  return {
    begin(s,t){state=s;time=t;at=0},
    wake,impact,
    splash(x,z,age,power){
      const u=clamp((age-companionSplash+.086)/.551);
      ring(x,z,.26+u*.86,.14,sea,power,16);
    },
    pickup(x,z,marked){
      const pulse=.5+.5*cos(time*3);
      ring(x,z,1.87+.28*pulse,.217,marked?light:green,.92,28);
      if(marked)ring(x,z,2.64+.38*pulse,.16,green,.84,32,true);
    },
    danger(x,z,r,locked,progress){
      const color=locked?warning:amber;
      ring(x,z,r,max(.29,r*.075),color,.95,72,!locked);
      ring(x,z,max(.24,r*(1-progress)),max(.18,r*.032),color,.78,56);
    },
    end(){
      mesh.visible=!!at;g.setDrawRange(0,at);
      if(!at)return;
      for(const attr of [xyz,rgba]){
        attr.clearUpdateRanges();attr.addUpdateRange(0,at*attr.itemSize);attr.needsUpdate=true;
      }
    },
    dispose(){g.dispose();m.dispose()}
  };
}

// The animated crew share the player's joint solver. Every visible board
// contributes pixels to this one box batch, including during a wipeout.
function boardCrew(root,traces){
  const poses={panel:boardPose('panel'),surf:boardPose('surf'),swimmer:boardPose('swimmer')};
  const crawl=swimmerPose();
  const material=new T.MeshStandardMaterial({roughness:.65,metalness:.02,envMapIntensity:.44});
  const pixels=new T.InstancedMesh(new T.BoxGeometry(),material,30*2*32);
  pixels.name='board riders';pixels.count=0;pixels.frustumCulled=false;
  pixels.instanceMatrix.setUsage(T.DynamicDrawUsage);
  pixels.instanceColor=new T.InstancedBufferAttribute(new Float32Array(30*2*32*3),3).setUsage(T.DynamicDrawUsage);
  root.add(pixels);
  const color=new T.Color(),scale=new T.Vector3(),at=new T.Vector3(),axis=new T.Vector3();
  const local=new T.Matrix4(),base=new T.Matrix4(),result=new T.Matrix4();
  const up=new T.Vector3(0,1,0),orientation=new T.Quaternion(),horizontal=new T.Quaternion();
  const anchor=new T.Vector3(),offset=new T.Vector3(),one=new T.Vector3(1,1,1);
  const navy=0x1c3453,carrot=0xff651e,mint=0x23d4bf,gold=0xffb52f,ink=0x102139;
  function emit(q,w,h,d,rgb){
    if(pixels.count>=pixels.instanceMatrix.count)return;
    local.compose(at,q,scale.set(w,h,d));
    const i=pixels.count++;
    pixels.setMatrixAt(i,result.multiplyMatrices(base,local));
    pixels.setColorAt(i,color.setHex(rgb));
  }
  function block(origin,q,x,y,z,w,h,d,rgb){
    at.set(x,y,z).applyQuaternion(q).add(origin);
    emit(q,w,h,d,rgb);
  }
  function link(a,b,size,rgb){
    const length=axis.subVectors(b,a).length();
    at.lerpVectors(a,b,.5);
    emit(orientation.setFromUnitVectors(up,axis.normalize()),size,length+.024,size,rgb);
  }
  function racer(boat,model,detail,sinking){
    // Oxygen affects the stroke via swimmerPose. It is never a grip value
    // and must not push this swimmer sideways as the breath runs out.
    base.copy(model);
    const {hip,bodyQ,head,headQ,limbs}=crawl(boat,sinking*1.84);
    const orange=0xff5b24,blue=0x1752ac,skin=0xe39562;
    block(hip,bodyQ,0,.267,0,.385,.538,.213,blue);
    block(hip,bodyQ,0,.455,0,.436,.157,.224,orange);
    block(head,headQ,0,-.009,0,.244,.216,.231,skin);
    block(head,headQ,0,.079,.009,.259,.134,.251,orange);
    if(detail){
      block(hip,bodyQ,0,.019,0,.35,.154,.228,navy);
      block(hip,bodyQ,0,.354,.109,.264,.042,.025,0xfff7dc);
      block(head,headQ,0,.023,-.111,.255,.066,.036,ink);
      block(head,headQ,0,.106,.014,.064,.087,.253,0xffd22f);
      for(const k of sides)block(head,headQ,k*.063,.027,-.134,.085,.046,.026,0x6ce4fb);
    }
    for(const a of limbs){
      link(a.shoulder,a.elbow,.121,skin);link(a.elbow,a.wrist,.094,skin);
      if(detail){
        block(a.wrist,a.handQ,0,0,-.071,.096,.063,.168,skin);
        link(a.hip,a.knee,.152,navy);link(a.knee,a.ankle,.113,skin);
        block(a.ankle,a.footQ,0,-.029,-.062,.104,.082,.214,skin);
      }else link(a.hip,a.ankle,.132,navy);
    }
  }
  function draw(s,boat,model,role,detail,sinking){
    const swimmer=role==='swimmer',surf=role==='surf';
    const slip=boat.dead?clamp(sinking*2.6):role==='panel'?0:clamp((.19-(boat.balance??1))/.19);
    const afloat=slip*slip*(3-2*slip);
    const p=poses[role](boat,afloat);
    if(!p.visible)return;
    if(p.lost>=0){
      // After letting go, level the companion against the actual patch
      // of sea reached by this throw, independent of the panel's roll.
      horizontal.setFromAxisAngle(up,-boat.heading);
      orientation.setFromRotationMatrix(model).slerp(horizontal,p.level);
      anchor.setFromMatrixPosition(model);
      offset.set(p.hip.x,0,p.hip.z).applyQuaternion(horizontal).add(anchor);
      anchor.y+=(water(s,offset.x,offset.z)-anchor.y)*p.level;
      anchor.y-=1-p.opacity;
      base.compose(anchor,orientation,one);
      if(p.impact>0)traces.splash(offset.x,offset.z,p.lost,p.impact);
    }else if(afloat){
      // The body separates from the heeling deck and settles onto its own
      // patch of water. Letting it inherit the wreck transform drags it under.
      horizontal.setFromAxisAngle(up,-boat.heading);
      offset.set(swimmer?.61:surf?Math.sign(boat.lean||1)*.91:-1.21,0,swimmer?-1.88:.22);
      offset.applyQuaternion(horizontal).multiplyScalar(afloat);
      anchor.setFromMatrixPosition(model).add(offset);
      anchor.y+=(water(s,anchor.x,anchor.z)-anchor.y)*afloat;
      orientation.setFromRotationMatrix(model).slerp(horizontal,afloat);
      base.compose(anchor,orientation,one);
    }else base.copy(model);
    const {hip,bodyQ,head,headQ}=p;
    const suit=role==='panel'?carrot:mint,hair=swimmer?0xf1c268:surf?0x251c30:0x974725;
    const skin=swimmer?0xffcc9a:surf?0xc77b4e:0xe4a576;
    block(hip,bodyQ,0,.264,0,.416,.489,surf?.224:.28,suit);
    block(head,headQ,0,0,0,.244,.233,.235,skin);
    block(head,headQ,0,.106,.009,.261,.09,.25,hair);
    if(detail){
      block(hip,bodyQ,0,.018,0,.347,.163,.235,navy);
      block(hip,bodyQ,0,.158,0,.421,.052,surf?.231:.291,ink);
      block(head,headQ,0,.048,.105,.25,.152,.057,hair);
      if(swimmer)block(head,headQ,0,.026,0,.264,.061,.257,0xffd536);
      else block(head,headQ,-.059,.06,-.116,.11,.061,.039,hair);
      if(surf){
        block(head,headQ,0,.075,0,.269,.031,.259,gold);
        for(const k of sides)block(head,headQ,k*.062,.083,-.138,.108,.061,.039,0x20c4e6);
      }
      for(const side of sides){
        block(head,headQ,side*.057,.021,-.128,swimmer?.078:.031,.037,.028,swimmer?0x8deaff:ink);
        block(hip,bodyQ,side*.119,.381,surf?.114:.143,.073,.179,.014,surf?navy:0xffedac);
      }
    }
    for(const a of p.limbs){
      link(a.shoulder,a.elbow,.125,navy);
      link(a.elbow,a.wrist,.102,surf?mint:skin);
      if(detail){
        block(a.wrist,a.handQ,0,0,-.063,.096,.068,.158,skin);
        link(a.hip,a.knee,.151,navy);link(a.knee,a.ankle,.124,navy);
        block(a.ankle,a.footQ,0,-.039,-.061,.119,.109,.24,ink);
        if(surf){
          block(a.knee,a.footQ,0,0,0,.163,.132,.158,gold);
          block(a.wrist,a.handQ,0,0,.046,.11,.109,.068,gold);
        }
      }else if(!swimmer)link(a.hip,a.ankle,.141,navy);
    }
  }
  return {
    begin(){pixels.count=0;pixels.visible=false},
    put(s,b,model,detail,sinking,time){
      const raw=b.rigOrPaddle||0,tick=b.tick??s.tick;
      const pose={...b,id:b.ship,heading:b.heading||0,tick,t:tick?tick/60:time,
        brace:b.brace??(b.braced?1:0),stroke:b.stroke??(raw?(raw&127)/127:-1),
        strokeSide:b.strokeSide??(raw&128?1:-1),paddleDir:b.paddleDir??(b.throttle<0?-1:1)};
      if(b.ship==='swim')return racer(pose,model,detail,sinking);
      draw(s,pose,model,b.ship,detail,sinking);
      if(b.ship==='panel')draw(s,pose,model,'swimmer',detail,sinking);
    },
    end(){
      pixels.visible=!!pixels.count;
      if(pixels.visible)for(const attr of [pixels.instanceMatrix,pixels.instanceColor]){
        attr.clearUpdateRanges();attr.addUpdateRange(0,pixels.count*attr.itemSize);attr.needsUpdate=true;
      }
      return pixels.count*12;
    },
    get visible(){return pixels.visible},
    dispose(){pixels.geometry.dispose();pixels.dispose();material.dispose();pixels.removeFromParent()}
  };
}

export function remoteFleet(scene){
  const root=new T.Group();root.name='cooperative fleet';root.visible=false;scene.add(root);
  const material=finish(),batches=new Map(),traces=ribbons(root),transform=new T.Object3D();
  const contacts=[];
  let state,time,nearby,far,queued,triangles,riders;
  function add(id,detail,x,y,z,pitch,yaw,roll,b){
    const key=id+(detail?'+':'');
    let mesh=batches.get(key);
    if(!mesh){
      mesh=new T.InstancedMesh(prototype(id,detail),material,30);
      mesh.name='crew · '+key;mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      // The caller has already culled by camera, seat and expiry.
      mesh.frustumCulled=false;mesh.count=0;
      batches.set(key,mesh);root.add(mesh);
    }
    if(mesh.count>=30)return false;
    const i=mesh.count++,attrs=mesh.geometry.attributes;
    transform.position.set(x,y,z);transform.rotation.set(pitch,-yaw,roll,'YXZ');transform.updateMatrix();
    mesh.setMatrixAt(i,transform.matrix);
    const p=b?.parts||{};
    attrs.planks.setXYZW(i,p.bow??1,p.port??1,p.starboard??1,p.stern??1);
    attrs.machinery.setXYZW(i,p.drive??1,p.rudder??1,b?.health??1,b?.flood||0);
    let bits=(b?.damageFlags||0)|((b?.rigOrPaddle??(id==='galleon'?7:0))<<8);
    // Side-specific glazing wins over the coarse "glass missing" flag.
    if(id==='yacht'&&(bits&4096)&&!(bits&192))bits|=192;
    let zone=-1,glow=0;
    if(b)for(const hit of contacts){
      const boat=hit.ships.find(a=>a.seatId===b.seatId&&(!a.lifeId||a.lifeId===b.lifeId));
      if(boat){
        zone=zones.indexOf(boat.part);glow=clamp(1-(time-hit.at)/.48)*hit.force*(hit.quiet?.16:1);
      }
    }
    attrs.status.setXYZW(i,bits,zone,glow,b?.throttle<0?-1:1);
    triangles+=mesh.geometry.index.count/3;
    return true;
  }
  function clear(){
    contacts.length=0;root.visible=false;
    state=null;traces.begin(null,0);riders?.begin();
    for(const mesh of batches.values()){mesh.visible=false;mesh.count=0}
    nearby=far=queued=triangles=0;
  }
  return {
    begin(s,t,events=[],quiet=false){
      state=s;time=t;nearby=far=queued=triangles=0;
      root.visible=true;traces.begin(s,t);riders?.begin();
      for(const mesh of batches.values())mesh.count=0;
      while(contacts.length&&t-contacts[0].at>.74)contacts.shift();
      for(const e of events){
        if(!e.contact||!Array.isArray(e.ships))continue;
        const {x,z}=e.contact;
        if(!Number.isFinite(x+z))continue;
        const force=clamp(.27+5*max(0,...e.ships.map(b=>b.loss||0)));
        contacts.push({at:t,x,y:water(s,x,z),z,force,quiet,ships:e.ships});
        if(contacts.length>12)contacts.shift();
      }
      for(const hit of contacts)traces.impact(hit);
    },
    put(b,y,near,distance,sinking=0){
      const h=SHIPS[b.ship],swim=b.ship==='swim';
      if(!h||!stations[b.ship]&&!isRider(b.ship))return;
      if(swim){
        transform.position.set(b.x,y,b.z);
        transform.rotation.set(b.pitch||0,-(b.heading||0),b.roll||0,'YXZ');transform.updateMatrix();
      }else if(!add(b.ship,near,b.x,y,b.z,b.pitch||0,b.heading||0,(b.roll||0)+sinking*1.33,b))return;
      if(near)nearby++;else far++;
      if(isRider(b.ship)){
        riders??=boardCrew(root,traces);
        riders.put(state,b,transform.matrix,near,sinking,time);
      }
      if(distance<185)traces.wake(b,h,near);
    },
    wood(item){
      const {x,z,marked}=item,y=water(state,x,z);
      const pitch=Math.atan((water(state,x,z-.78)-water(state,x,z+.78))/1.56);
      add('wood',false,x,y,z,pitch,.77*sin(item.id*2)+.16*sin(time*.82),.094*cos(time*1.2));
      traces.pickup(x,z,marked);queued++;
      return y;
    },
    warning:traces.danger,
    end(){
      traces.end();
      if(riders)triangles+=riders.end();
      for(const mesh of batches.values()){
        mesh.visible=!!mesh.count;
        if(mesh.visible){
          mesh.instanceMatrix.needsUpdate=true;
          for(const name of ['planks','machinery','status'])mesh.geometry.attributes[name].needsUpdate=true;
        }
      }
    },
    info(){return {near:nearby,far,wood:queued,contacts:contacts.length,triangles,
      vesselDraws:[...batches.values()].filter(mesh=>mesh.visible).length+(riders?.visible?1:0)}},
    clear,
    dispose(){
      clear();
      for(const mesh of batches.values()){mesh.geometry.dispose();mesh.dispose()}
      batches.clear();traces.dispose();riders?.dispose();material.dispose();root.removeFromParent();
    }
  };
}
