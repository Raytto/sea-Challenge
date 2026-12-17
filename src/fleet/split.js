// A local, finite-depth punch through the actual indexed model. All work here
// is performed on a new strike, never in the normal sailing or wave loops.
import * as T from 'three';
import {paint,clamp} from './kit.js';

const dimensions={
  panel:[.341,.143,.396],surf:[.272,.113,.141],
  kayak:[.391,.174,.221],speed:[1.13,.515,.586],
  yacht:[1.814,.849,1.101],galleon:[2.132,1.213,1.217]
};
const exposed={
  wood:[paint(0xf1be7a,.73,.02,.04),paint(0x754227,.76)],
  glass:[paint(0xc6f7ff,.13,.16,.47),paint(0x436273,.18,.33)],
  iron:[paint(0xc5d5da,.27,.52,.09),paint(0x39444b,.39,.48)],
  foam:[paint(0xe9ddad,.66),paint(0x444247,.69)]
};
const char=paint(0x100e10,.8);
const visibleIndices=g=>Math.min(g.index.count,g.drawRange.count);
const vec=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const vertex=v=>vec().fromArray(v);
const toArray=v=>[v.x,v.y,v.z];
const triangle=new T.Triangle(), near=vec();
function area(a,b,c) {
  triangle.a.fromArray(a);triangle.b.fromArray(b);triangle.c.fromArray(c);
  return triangle.getArea();
}

// Find a real point on the requested fitting. Long gunwales have few vertices
// near midships, so vertex distance is a particularly poor proxy for contact.
function closest(mesh,p,best) {
  const g=mesh.geometry;
  if(!g.boundingBox)g.computeBoundingBox();
  if(g.boundingBox.distanceToPoint(p)>best.distance)return;
  const xyz=g.attributes.position, idx=g.index.array;
  const end=visibleIndices(g);
  const {a,b,c}=triangle;
  for(let j=0;j<end;j+=3) {
    a.fromBufferAttribute(xyz,idx[j]);
    b.fromBufferAttribute(xyz,idx[j+1]);
    c.fromBufferAttribute(xyz,idx[j+2]);
    const d=best.distance;
    if(Math.min(a.x,b.x,c.x)>p.x+d||Math.max(a.x,b.x,c.x)<p.x-d||
       Math.min(a.y,b.y,c.y)>p.y+d||Math.max(a.y,b.y,c.y)<p.y-d||
       Math.min(a.z,b.z,c.z)>p.z+d||Math.max(a.z,b.z,c.z)<p.z-d)continue;
    triangle.closestPointToPoint(p,near);
    const distance=near.distanceTo(p);
    if(distance<d) {
      best.distance=distance;
      best.point.copy(near);
      best.source=mesh.userData.cutEdge?mesh.parent:mesh;
    }
  }
}

function locate(book,root,hit) {
  const p=vec(hit.localX,hit.localY,hit.localZ);
  // Physics targets the axis of a mast. Start the notch on its struck side,
  // leaving a few fibres on the other side until the hinge gives way.
  if(hit.rigIndex>=0&&p.x===0)p.x=.174*(hit.side||1);
  const q=Number.isFinite(hit.localX)?p.applyMatrix4(root.matrixWorld):vec(hit.x,hit.y,hit.z);
  const best={point:vec(),distance:Infinity};
  const detail=hit.rigIndex>=0?'mast '+hit.rigIndex:hit.panelIndex>=0?'panel '+hit.panelIndex:'';
  const direct=part=>detail?part.name===detail:hit.cabinPart?part.cabin===hit.cabinPart:part.key===hit.part;
  const rail=hit.side===-1?'port':'starboard';
  // A second blow can pass through a previously lost panel or fitting.
  // Catch the adjacent bulwark or surviving deck, never a crew member.
  const match=book.pieces.some(part=>!part.free&&direct(part))?direct:
    part=>part.key===rail||part.name==='salon'||part.name==='keel & cockpit sole'||part.name==='oaken keel & gun deck'||
      (part.motion?.kind==='board'&&part.key==='core');
  for(const part of book.pieces) {
    if(part.free||part.person||!match(part))continue;
    part.node.traverseVisible(mesh=>{
      if(!mesh.isMesh||!mesh.geometry.index||!mesh.geometry.attributes.scFinish)return;
      const host=mesh.userData.cutEdge?mesh.parent:mesh;
      if(part.mast&&!host.parent.name.startsWith('mast pivot '))return;
      if(!detail&&part.motion?.rig==='panel')return;
      // Patch meshes remain identity children of their specific source.
      if(host.material.transparent&&hit.cabinPart!=='glass')return;
      const local=q.clone().applyMatrix4(new T.Matrix4().copy(mesh.matrixWorld).invert());
      const old=best.distance;
      closest(mesh,local,best);
      if(best.distance<old)best.part=part;
    });
  }
  if(!best.source)return;
  return best;
}

// Each vertex retains position, normal, linear colour and the four parameters
// of the ship shader. Severed pieces use the source material, including trim.
function read(a,i) {
  const p=i*3,f=i*4,x=a.position.array,n=a.normal.array,c=a.color.array,m=a.scFinish.array;
  return [x[p],x[p+1],x[p+2],n[p],n[p+1],n[p+2],c[p],c[p+1],c[p+2],m[f],m[f+1],m[f+2],m[f+3]];
}
function pack() {
  const points=[],normal=[],color=[],coat=[],indices=[];
  const face=polygon=>{
    if(!polygon||polygon.length<3)return;
    const start=points.length/3;
    for(const v of polygon) {
      points.push(v[0],v[1],v[2]);
      normal.push(v[3],v[4],v[5]);
      color.push(v[6],v[7],v[8]);
      coat.push(v[9],v[10],v[11],v[12]);
    }
    for(let i=2;i<polygon.length;i++)indices.push(start,start+i-1,start+i);
  };
  function geometry(){
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(points,3));
    g.setAttribute('normal',new T.Float32BufferAttribute(normal,3));
    g.setAttribute('color',new T.Float32BufferAttribute(color,3));
    g.setAttribute('scFinish',new T.Float32BufferAttribute(coat,4));
    g.setIndex(indices);
    return g;
  }
  function solid(mat,...vertices) {
    const n=toArray(triangle.set(...vertices).getNormal(vec()));
    face(vertices.map(p=>[p.x,p.y,p.z,...n,...mat.rgb,...mat.coat]));
  }
  return {face,geometry,solid,indices};
}

function plane(center,n,offset=0) {
  return [n.x,n.y,n.z,-n.dot(center)-offset];
}
const dot=(p,v)=>p[0]*v[0]+p[1]*v[1]+p[2]*v[2]+p[3];
function bisect(polygon,plane) {
  let a=polygon.at(-1),da=dot(plane,a);
  let neg=null,pos=null;
  for(const b of polygon) {
    const db=dot(plane,b);
    if((da>0)!==(db>0)) {
      const f=da/(da-db), edge=new Array(13);
      for(let i=0;i<13;i++)edge[i]=a[i]+f*(b[i]-a[i]);
      (neg??=[]).push(edge);
      (pos??=[]).push(edge);
    }
    if(db<=0)(neg??=[]).push(b);
    else (pos??=[]).push(b);
    a=b; da=db;
  }
  return [neg,pos];
}

function punch(root,hit,best) {
  const {source,part,point}=best;
  const id=root.userData.shipId,wood=id==='galleon', scratch=hit.kind!=='slam';
  const material=part.motion?.material||(wood?'wood':id==='kayak'?'foam':'iron');
  const side=hit.side||Math.sign(hit.localX)||1;
  const front=part.key==='bow',aft=part.key==='stern'||part.key==='rudder'||
      (part.key==='drive'&&!part.mast&&!part.handheld);
  const deck=part.cabin&&part.cabin!=='glass';
  const normal=deck?vec(0,1):front||aft?vec(0,0,front?-1:1):vec(side);
  const tangent=front||aft?vec(1):vec(0,0,1);
  const basis=new T.Matrix4().copy(source.matrixWorld).invert().multiply(root.matrixWorld);
  // Keep the cut orthogonal to a listing or falling spar, not to sea level.
  if(!part.mast){normal.transformDirection(basis);tangent.transformDirection(basis);}
  const up=vec().crossVectors(normal,tangent).normalize();
  const panel=part.motion?.rig==='panel';
  const [w,h,d]=part.mast?[.177,.734,.176]:panel?[.376,.474,.442]:
    part.cabin?[.782,.54,.598]:part.handheld?[.11,.171,.109]:dimensions[id];
  const force=clamp(hit.force??.64);
  // A timely brace leaves a much smaller notch. The solver has already
  // accounted for bracing, separation and shielding in the residual force.
  const power=scratch?.55+.57*force:.287+.817*force;
  const halves=!scratch&&force<.32;
  const width=w*power*(scratch?.39:1), height=h*power*(scratch?.228:1);
  const depth=d*power*(scratch?.166:1);
  const bevel=Math.min(depth*.39,width*.124,height*.21);
  const planes=[plane(point,normal,depth*.735),plane(point,normal.clone().negate(),depth)];
  const seed=.619*(hit.tick||0)+side*2;
  for(let i=0;i<8;i++){
    const theta=i*Math.PI/4+.096*Math.sin(seed+i*.82);
    const n=tangent.clone().multiplyScalar(Math.cos(theta)/width)
        .addScaledVector(up,Math.sin(theta)/height);
    planes.push(plane(point,n,.889+.177*Math.sin(seed+i*2.55)));
  }
  // Different cutting seams inside the punch make four irregular blocks.
  const seam=[plane(point,tangent.clone().addScaledVector(up,.319),width*.037),
    plane(point,up.clone().addScaledVector(tangent,.19),height*.145),
    plane(point,up.clone().addScaledVector(tangent,-.322),-height*.11)];
  return {point,planes,seam,normal,tangent,up,bevel,material,scratch,power,halves,seed};
}

// Add thickness where the punch meets unbroken skin. Two steps of lighter
// exposed grain and dark backing separate the torn lip from the intact paint.
function lip(cut,scar,a,b,edge,stats) {
  const {material,bevel,normal,point}=cut;
  const start=vertex(a),end=vertex(b);
  if(start.distanceToSquared(end)<1e-11)return;
  const [light,dark]=exposed[material]||exposed.iron;
  const edgeVec=end.clone().sub(start), mid=start.clone().lerp(end,.5);
  const radial=mid.clone().sub(point);
  radial.addScaledVector(normal,-normal.dot(radial)).normalize();
  const t=.1*Math.sin(37*mid.z+19*mid.y+17*mid.x+cut.seed);
  const bend=normal.clone().multiplyScalar(bevel*(.41+t)).addScaledVector(radial,-bevel*(.44+t));
  const inside=normal.clone().multiplyScalar(-bevel*1.23).addScaledVector(radial,-bevel*.23);
  const u=start.clone().add(bend),v=end.clone().add(bend);
  scar.solid(light,start,end,v,u);
  scar.solid(dark,u,v,end.clone().add(inside),start.clone().add(inside));
  // A few torn splinters on the rim and short, tapering radial fractures.
  if(edge<2||stats.tears>=(cut.scratch?4:16)||edgeVec.lengthSq()<bevel*bevel*.072)return;
  stats.tears++;
  const tip=mid.clone().addScaledVector(radial,-bevel*(1.11+5*t)).addScaledVector(normal,bevel*(.76-2*t));
  scar.solid(light,u,v,tip);
  scar.solid(dark,tip,v,mid.clone().add(inside));
  const side=edgeVec.normalize().multiplyScalar(bevel*.146);
  const near=mid.clone().addScaledVector(normal,bevel*.039);
  const apex=near.clone().addScaledVector(radial,bevel*(2.1+5*t)).addScaledVector(side,.94);
  scar.solid(char,near.clone().add(side),near.clone().sub(side),apex);
}

// Generate the real outer faces and return walls of each separated wedge.
// Coplanar neighbours keep their common edge. Only new cuts receive a wall.
function piece(cut,polygon,packet) {
  if(!polygon||polygon.length<3)return;
  packet.face(polygon);
  const {bevel,normal,planes,seam}=cut;
  const depth=-bevel*.79;
  const tone=(exposed[cut.material]||exposed.iron)[0];
  const limit=planes.length+(cut.scratch?0:cut.halves?1:seam.length);
  for(let i=0;i<polygon.length;i++){
    const a=polygon[i],b=polygon[(i+1)%polygon.length];
    for(let j=0;j<limit;j++) {
      const p=planes[j]||seam[j-planes.length];
      if(Math.abs(dot(p,a))>1e-6||Math.abs(dot(p,b))>1e-6)continue;
      const start=vertex(a),end=vertex(b);
      if(start.distanceToSquared(end)>1e-11)
        packet.solid(tone,start,end,end.clone().addScaledVector(normal,depth),start.clone().addScaledVector(normal,depth));
      break;
    }
  }
}

// 10-bit outcodes reject most triangles without allocating any polygons.
function codes(positions,planes) {
  const n=positions.count,xyz=positions.array,mask=new Uint16Array(n);
  for(let i=0;i<n;i++) {
    const j=i*3,x=xyz[j],y=xyz[j+1],z=xyz[j+2];
    let bits=0;
    for(let k=0;k<planes.length;k++){
      const p=planes[k];
      if(x*p[0]+y*p[1]+z*p[2]+p[3]>0)bits|=1<<k;
    }
    mask[i]=bits;
  }
  return mask;
}

function carve(g,cut,scar,blocks,stats) {
  const {planes,seam}=cut, idx=g.index.array, end=visibleIndices(g);
  const mask=codes(g.attributes.position,planes);
  let write=0;
  for(let i=0;i<end;i+=3) {
    const a=idx[i],b=idx[i+1],c=idx[i+2];
    if(!(mask[a]&mask[b]&mask[c])) {
      let inside=[read(g.attributes,a),read(g.attributes,b),read(g.attributes,c)];
      const scraps=[],all=mask[a]|mask[b]|mask[c];
      for(let j=0;j<planes.length&&inside;j++) {
        if(!(all&(1<<j)))continue;
        const [low,high]=bisect(inside,planes[j]);
        if(high)scraps.push(high);
        inside=low;
      }
      let removed=0;
      if(inside)for(let k=2;k<inside.length;k++)removed+=area(inside[0],inside[k-1],inside[k]);
      if(removed>1e-11) {
        stats.removedTriangles++;
        stats.area+=removed;
        for(const patch of scraps)scar.face(patch);
        for(let e=0;e<inside.length;e++) {
          const u=inside[e],v=inside[(e+1)%inside.length];
          for(let j=0;j<planes.length;j++) {
            if(!(all&(1<<j)))continue;
            if(Math.abs(dot(planes[j],u))<1e-6&&Math.abs(dot(planes[j],v))<1e-6) {
              lip(cut,scar,u,v,j,stats);
              break;
            }
          }
        }
        if(blocks.length===1)piece(cut,inside,blocks[0]);
        if(blocks.length>1) {
          const sections=bisect(inside,seam[0]);
          for(let k=0;k<2;k++)if(sections[k]) {
            if(cut.halves)piece(cut,sections[k],blocks[k]);
            else {
              const [u,v]=bisect(sections[k],seam[1+k]);
              piece(cut,u,blocks[k*2]);piece(cut,v,blocks[k*2+1]);
            }
          }
        }
        continue;
      }
    }
    if(write!==i){idx[write]=a;idx[write+1]=b;idx[write+2]=c;}
    write+=3;
  }
  // Keep the source attributes in place. Rigging animation retains references
  // to the position buffer, and its original vertex numbers must stay valid.
  if(write<end){g.setDrawRange(0,write);g.index.needsUpdate=true;}
}

export function split(book,root,hit,quiet,release) {
  if(!dimensions[root.userData.shipId])return;
  const best=locate(book,root,hit);
  if(!best)return;
  const {source,point}=best,cut=punch(root,hit,best);
  const stats={tick:hit.tick,kind:hit.kind,part:hit.part,source:source.name,
    local:root.worldToLocal(point.clone().applyMatrix4(source.matrixWorld)).toArray(),
    removedTriangles:0,fragments:0,tears:0,area:0};
  const scar=pack(),blocks=Array.from({length:quiet?0:cut.scratch?1:cut.halves?2:4},pack);
  carve(source.geometry,cut,scar,blocks,stats);
  for(const n of source.children)if(n.userData.cutEdge)carve(n.geometry,cut,scar,blocks,stats);
  if(!stats.removedTriangles)return;
  root.userData.fracture=stats;
  // A halo belongs to its fixture. Extinguish it if the fitting was removed.
  for(const lamp of source.parent.children)if(lamp.isSprite&&lamp.visible) {
    const p=lamp.position.toArray();
    if(cut.planes.every(plane=>dot(plane,p)<0))lamp.visible=false;
  }
  if(scar.indices.length){
    const g=scar.geometry();
    const rim=new T.Mesh(g,source.material);
    rim.name='broken edge · '+hit.tick;
    rim.userData.cutEdge=true;
    rim.castShadow=rim.receiveShadow=true;
    source.add(rim);
    // A replay can reconstruct more than one cut before the next render.
    rim.updateWorldMatrix(false,false);
    book.geometries.push(g);
  }
  // The ordinary wreck integrator handles inertia, spin, heave and sinking.
  // Each piece starts exactly at its former world pose, including heel/trim.
  for(const [i,block] of blocks.entries()) {
    if(!block.indices.length)continue;
    const geometry=block.geometry();
    const node=new T.Mesh(geometry,source.material);
    node.name='impact '+hit.tick+' · '+i;
    node.userData.source=source.name;
    node.userData.fractureMaterial=cut.material;
    node.castShadow=node.receiveShadow=true;
    source.add(node);
    node.updateWorldMatrix(true,false);
    const light=cut.material==='wood'||cut.material==='foam';
    const off=cut.tangent.clone().multiplyScalar(i<blocks.length/2?-1:1).addScaledVector(cut.up,i%2?1:-1);
    const kick=cut.normal.clone().multiplyScalar(1.12+.4*Math.sin(cut.seed+i*1.91))
      .addScaledVector(off,cut.scratch?.19:.431).applyQuaternion(source.getWorldQuaternion(new T.Quaternion()));
    kick.multiplyScalar(cut.scratch?1.02:cut.power*3.41);
    kick.y+=cut.scratch?.82:(2.14+.71*Math.cos(cut.seed+i*2.62))*cut.power;
    release({node,name:node.name,lamps:[],volt:{value:new T.Vector2(1,0)},weight:light?.54:1.32,
      motion:{kind:'impact',kick,material:cut.material,float:light?6.52:.33,scratch:cut.scratch},
      dispose:()=>geometry.dispose()});
    stats.fragments++;
  }
}
