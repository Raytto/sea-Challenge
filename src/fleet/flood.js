import * as T from 'three';
import {clamp,lerp,plus} from './kit.js';

const faces=[[0,1,3,2],[4,6,7,5],[0,4,5,1],[2,3,7,6],[0,2,6,4],[1,5,7,3]];
const dot=(u,v)=>u[0]*v[0]+u[1]*v[1]+u[2]*v[2];
const wall=[.011,.109,.156], surface=[.028,.331,.41], surf=[.428,.843,.865], white=[.813,.96,1];

// Clip the inside of a compartment against the water plane in boat space.
// A plane normal rotated from world up still works beyond 90 degrees of heel.
// Vertex and colour buffers are shared by the salon, cockpit and inlet jets.
export function flood(book,house) {
  const geometry=new T.BufferGeometry(),size=2048;
  const pos=new T.BufferAttribute(new Float32Array(size*3),3).setUsage(T.DynamicDrawUsage);
  const col=new T.BufferAttribute(new Float32Array(size*3),3).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('position',pos);geometry.setAttribute('color',col);
  const material=new T.MeshBasicMaterial({side:T.DoubleSide,transparent:true,opacity:.83,
    vertexColors:true,depthWrite:false});
  material.forceSinglePass=true;
  const mesh=new T.Mesh(geometry,material);
  mesh.name='flooded salon and aft well';
  mesh.frustumCulled=false;mesh.visible=false;mesh.renderOrder=2;
  house.node.add(mesh);
  book.geometries.push(geometry);book.materials.push(material);
  const q=new T.Quaternion(),up=new T.Vector3(), tangent=new T.Vector3(), cross=new T.Vector3();
  const n=[0,1,0],tx=[1,0,0],tz=[0,0,1];
  let count=0;
  function vertex(p,c) {
    pos.setXYZ(count,p[0],p[1],p[2]);
    col.setXYZ(count++,c[0],c[1],c[2]);
  }
  function tri(a,b,c,ca,cb=ca,cc=ca){vertex(a,ca);vertex(b,cb);vertex(c,cc);}
  function quad(a,b,c,d,ca,cb=ca){
    tri(a,b,c,ca,ca,cb);tri(a,c,d,ca,cb,cb);
  }
  function volume(center,r,fill,t) {
    if(fill<=.001)return;
    // Evaluate a volume quantile for the sum of projected box coordinates.
    // This keeps the flooded volume approximately constant as the boat rolls.
    const dims=n.map((v,i)=>2*r[i]*Math.abs(v)).filter(x=>x>1e-4);
    const span=dims.reduce((a,b)=>a+b,0);
    const normalizer=dims.reduce((a,b)=>a*b,1)*[1,1,2,6][dims.length];
    function fraction(x) {
      let acc=0;
      for(let mask=0;mask<(1<<dims.length);mask++) {
        let f=x,sign=1;
        for(let i=0;i<dims.length;i++) if(mask&(1<<i)){f-=dims[i];sign=-sign;}
        acc+=sign*Math.max(0,f)**dims.length;
      }
      return acc/normalizer;
    }
    let lo=0,hi=span;
    for(let i=0;i<10;i++){
      const m=(lo+hi)*.5;
      if(fraction(m)<fill)lo=m;else hi=m;
    }
    const threshold=dot(n,center)-.5*span+.5*(lo+hi);
    const corners=Array.from({length:8},(_,i)=>center.map((v,k)=>v+(i&(1<<k)?1:-1)*r[k]));
    const heights=corners.map(p=>dot(p,n)-threshold);
    const rim=[];
    for(const face of faces) {
      const outline=[];
      for(let i=0;i<4;i++){
        const x=face[i],y=face[(i+1)%4];
        if(heights[x]<=0)outline.push(corners[x]);
        if((heights[x]>0)!==(heights[y]>0)){
          const p=lerp(corners[x],corners[y],heights[x]/(heights[x]-heights[y]));
          outline.push(p);
          if(x<y)rim.push(p);
        }
      }
      for(let i=2;i<outline.length;i++) tri(outline[0],outline[i-1],outline[i],wall);
    }
    if(rim.length<3)return;
    const mid=[0,1,2].map(k=>rim.reduce((sum,p)=>sum+p[k],0)/rim.length);
    const angle=a=>Math.atan2(dot(a,tz)-dot(mid,tz),dot(a,tx)-dot(mid,tx));
    rim.sort((a,b)=>angle(a)-angle(b));
    for(let i=0;i<rim.length;i++){
      const a=rim[i],b=rim[(i+1)%rim.length];
      for(let j=0;j<6;j++) {
        const p=lerp(a,b,j/6),q=lerp(a,b,(j+1)/6);
        const foam=.057+.036*Math.sin(7*t+p[2]*4.1+p[0]*9);
        const pa=lerp(p,mid,foam),pb=lerp(q,mid,foam);
        const edge=.5+.5*Math.cos(t*8+i*.51+j*2.636);
        tri(pa,pb,mid,surface,lerp(surface,surf,.16*edge),wall);
        quad(p,q,pb,pa,lerp(surf,white,edge),surface);
      }
    }
  }
  function stream(side,t,flow) {
    if(!side||flow<.002)return;
    // Water issues through the missing central pane, then falls across the
    // salon and breaks into separate white ribbons at the foot of the sill.
    for(let k=0;k<4;k++){
      const z=.25+(k-1.5)*.226;
      const strength=clamp(flow*7.7)*(.83+.13*Math.sin(t*9.1+k));
      const width=(.038+.092*strength)*(.91+.09*Math.sin(14*t+k));
      const at=(j,lateral)=>{
        const u=j/10;
        const ripple=Math.sin(19*t-u*16+k)*u;
        return [
          side*(1.883-(.41+strength*.77)*u)+.017*ripple,
          1.636+.229*k+.096*Math.sin(t*7+k)+(.28+strength*.21)*u-(.71+.232*k)*u*u+.061*ripple,
          z+.118*u*Math.cos(k+t*5.89)+width*(1+u*.61)*lateral
        ];
      };
      for(let j=0;j<10;j++) {
        const a=at(j,-1),b=at(j,1),c=at(j+1,1),d=at(j+1,-1);
        const f=.5+.5*Math.sin(j*.76-t*14+k*5);
        quad(a,b,c,d,lerp(surface,surf,f),surface);
        quad(a,lerp(a,b,.177),lerp(d,c,.237),d,white,surf);
      }
    }
  }
  book.tick.push(s=>{
    const c=s.cabin;
    if(!c||s.dead||house.piece.free||c.water<=.001){
      mesh.visible=false;
      geometry.setDrawRange(0,0);
      return;
    }
    count=0;
    const t=s.t||0;
    q.copy(house.node.parent.quaternion).invert();
    up.set(0,1,0).applyQuaternion(q);
    up.x+=Math.sin(4.67*t)*.028;up.z+=Math.sin(5.61*t+1)*.052;
    up.normalize();
    tangent.set(0,Math.abs(up.z)>.92?1:0,Math.abs(up.z)>.92?0:1).cross(up).normalize();
    cross.crossVectors(up,tangent);
    up.toArray(n);tangent.toArray(tx);cross.toArray(tz);
    volume([0,1.936,.999],[1.706,.78,2.911],clamp(c.water*.89,.004,.97),t);
    volume([0,1.191,4.965],[1.543,.369,1.021],clamp(c.water*.749,.003,.965),t+1.1);
    if(c.glass<=0) stream(c.glassSide||c.side||1,t,c.flow||0);
    geometry.setDrawRange(0,count);
    pos.needsUpdate=col.needsUpdate=true;
    mesh.visible=true;
  });
}
