import * as T from 'three';
import { sides, TAU, plus, clamp } from './kit.js';
import { W, DECK, GUN_Z } from './galleon-wood.js';

// The gun turns as a rigid 18th-century wheeled carriage. All four oak
// trucks share one buffer, but turn about their own axles as it rolls.
function truck(b,x,z){
  const start=b.opaque.p.length;
  const p=d=>[x,.162,z+d*Math.sign(z)];
  b.rod(W.oak,p(-.068),p(.068),.161,10);
  b.rod(W.iron,p(-.029),p(.034),.165,10);
  b.rod(W.bronze,p(.068),p(.09),.092,8);
  b.rod(W.steel,p(.089),p(.12),.042,6);
  b.box(W.brass,p(.073),[.251,.025,.018]);
  return {start,end:b.opaque.p.length,x};
}

function wheels(b){
  const trucks=[];
  for(const x of [-.422,.421]){
    b.rod(W.iron,[x,.162,-.454],[x,.162,.454],.038,6);
    for(const q of sides) trucks.push(truck(b,x,q*.387));
  }
  let source,mesh,normals,last=0;
  return angle=>{
    if(abs(angle-last)<.0001)return;
    if(!source){
      mesh=b.node.children.find(n=>n.isMesh);
      const attr=mesh.geometry.attributes;
      attr.position.setUsage(T.DynamicDrawUsage);
      attr.normal.setUsage(T.DynamicDrawUsage);
      source=attr.position.array.slice();
      normals=attr.normal.array.slice();
    }
    const a=Math.sin(angle),c=Math.cos(angle),attr=mesh.geometry.attributes;
    const p=attr.position.array,n=attr.normal.array;
    for(const wheel of trucks){
      const x=wheel.x;
      for(let i=wheel.start;i<wheel.end;i+=3){
        p[i]=x+(source[i]-x)*c-(source[i+1]-.162)*a;
        p[i+1]=.162+(source[i]-x)*a+(source[i+1]-.162)*c;
        n[i]=normals[i]*c-normals[i+1]*a;
        n[i+1]=normals[i]*a+normals[i+1]*c;
      }
    }
    attr.position.needsUpdate=attr.normal.needsUpdate=true;
    last=angle;
  };
}
const {abs}=Math;

function barrel(b){
  const bore=x=>[x,.703+.037*x,0];
  const rows=[[-.603,.192],[-.472,.245],[-.115,.241],[.173,.218],[.908,.159],[1.13,.164],[1.245,.188]];
  b.tube(W.iron,rows.map(([x])=>bore(x)),rows.map(([,r])=>r),14);
  b.ball(W.bronze,bore(-.634),[.087,.171,.171],null,9,5);
  b.rod(W.brass,bore(-.806),bore(-.639),[.1,.056],8);
  b.ball(W.gold,bore(-.799),.109,null,7,4);
  for(const [x,span,r,mat] of [[-.537,.072,.261,W.brass],[-.349,.048,.259,W.steel],
    [-.087,.054,.256,W.brass],[.233,.06,.228,W.black],[.841,.052,.186,W.brass],
    [1.036,.057,.185,W.bronze],[1.138,.121,.212,W.brass]]){
    b.rod(mat,bore(x),bore(x+span),r,14);
  }
  // A turned muzzle with an actual dark bore, recessed behind a gilded lip.
  const lip=(x,r)=>Array.from({length:16},(_,j)=>{
    const a=j*TAU/16;
    return plus(bore(x),[0,r*Math.cos(a),r*Math.sin(a)]);
  });
  b.strip(W.brass,[lip(1.239,.211),lip(1.354,.226),lip(1.359,.139)],true);
  b.strip(W.black,[lip(1.359,.139),lip(1.268,.137)],true);
  b.cap(W.black,lip(1.268,.137));
  b.hoop(W.gold,bore(1.354),.181,.021,0,14,4);
  b.rod(W.steel,[0,.678,-.409],[0,.678,.409],.071,8);
  for(const q of sides){
    b.rod(W.brass,[0,.678,q*.392],[0,.678,q*.442],.092,8);
    b.rod(W.iron,[0,.678,q*.44],[0,.678,q*.48],.045,6);
  }
}

function frame(b){
  b.box(W.burgundy,[0,.219,0],[1.24,.126,.652]);
  for(const s of sides){
    const z=s*.309;
    b.box(W.red,[-.016,.328,z],[1.253,.232,.114]);
    b.box(W.red,[.081,.487,z],[.941,.164,.108]);
    b.box(W.red,[.116,.591,z],[.646,.143,.115]);
    b.box(W.red,[.016,.676,z],[.399,.114,.116]);
    b.box(W.iron,[.004,.734,z],[.398,.056,.133]);
    b.box(W.brass,[.023,.308,z+s*.061],[1.146,.046,.032]);
    for(const x of [-.473,-.222,.179,.49]){
      b.rod(W.bronze,[x,.394,z],[x,.394,z+s*.087],.04,6);
    }
  }
  b.box(W.oak,[-.431,.363,0],[.311,.145,.43]);
  b.rod(W.truss,[-.463,.339,0],[-.661,.315,0],.037,6);
}

function tackle(b,panel,side,z,i){
  const line=b.joint('gun tackle '+i);
  for(const q of sides){
    const hook=[side*3.034,DECK+.527,z+q*.602];
    panel.rod(W.iron,hook,plus(hook,[side*.152,0,0]),.043,6);
    panel.hoop(W.brass,hook,.119,.026,2,10,4);
    panel.rod(W.hemp,hook,plus(hook,[-side*.04,-.168,q*.059]),.036,5);
    const end=[.784,.528,q*.601],breech=[-.713,.601,q*.19];
    line.tube(W.draw,[breech,[-.661,.463,q*.407],[-.267,.348,q*.513],
      [.293,.414,q*.553],end],.045,6);
    line.tube(W.hemp,[[-.259,.355,q*.429],[.047,.285,q*.506],
      [.39,.319,q*.549],plus(end,[0,-.053,0])],.034,5);
    b.rod(W.bronze,[-.259,.342,q*.381],[-.259,.342,q*.466],.073,6);
  }
  line.tube(W.draw,[[-.713,.601,-.19],[-.75,.693,0],[-.713,.601,.19]],.046,6);
  let mesh,source,broken=-1,priorX,priorRope;
  return (g,dt)=>{
    if(!g || (broken>=1&&g.loose))return;
    if(!g.loose && g.x===priorX && priorRope===g.rope && broken===0) return;
    if(!source){
      mesh=line.node.children[0].geometry;
      source=mesh.attributes.position.array.slice();
      mesh.attributes.position.setUsage(T.DynamicDrawUsage);
    }
    broken=g.loose?clamp(Math.max(0,broken)+dt*3.75):0;
    priorX=g.x;priorRope=g.rope;
    const p=mesh.attributes.position.array;
    for(let j=0;j<source.length;j+=3){
      const u=source[j],v=source[j+1],d=source[j+2];
      const a=clamp((u+.713)/1.497);
      const slack=(1-(g.rope??1))*Math.sin(Math.PI*a);
      p[j]=u-a*(g.x*side-2.25)*(1-broken)-a*broken*(1.06+.137*Math.sin(a*7.645));
      p[j+1]=Math.max(.048,v-.17*slack+broken*a*(.34*Math.sin(broken*5.21-u*3)-.51));
      p[j+2]=d*(1+.147*slack)+a*broken*Math.sign(d)*(.032+.117*Math.sin(a*8.515));
    }
    mesh.attributes.position.needsUpdate=true;
  };
}

export function buildGuns(book,ship){
  for(let i=0;i<6;i++){
    const side=i%2===0?-1:1,z=GUN_Z[i>>1];
    const base=book.part('core','gun '+i,{
      weight:3.1,motion:{kind:'rig',rig:'gun',index:i,material:'iron',float:.021},
      getHealth:s=>s.rig?.guns?.[i]?.out?0:1
    });
    const b=base.joint('carriage '+i,[side*2.25,DECK+.012,z]);
    frame(b);barrel(b);
    const axle=wheels(b),rope=tackle(b,ship.panels[i],side,z,i);
    book.tick.push((s,dt)=>{
      if(base.piece.free)return;
      const g=s.rig?.guns?.[i];
      b.node.position.x=g?.x??side*2.25;
      b.node.rotation.y=(side<0?Math.PI:0)+(g?.yaw??0);
      b.node.rotation.x=g?.loose?Math.sin(g.spin*4)*clamp(abs(g.v)*.004,0,.041):0;
      axle(-side*(g?.spin??0));
      rope(g,dt);
    });
  }
}
