// One indexed draw per rigid piece and finish (opaques or tinted glazing).
// All dimensions in metres. +Y up, bow along -Z, +X starboard.
import * as T from 'three';

export const sides = [-1, 1], TAU = Math.PI * 2;
export const clamp = (x, lo=0, hi=1) => Math.max(lo, Math.min(hi,x));
export const mix = (a,b,t) => a + (b-a)*t;
export const lerp = (a,b,t) => a.map((v,i) => mix(v,b[i],t));
export const plus = (a,b) => [a[0]+b[0],a[1]+b[1],a[2]+b[2]];
export const mul = (a,n) => [a[0]*n,a[1]*n,a[2]*n];
export const v3 = p => new T.Vector3(...p);
const xyz = v => [v.x,v.y,v.z];
const axes = [[1,0,0],[0,1,0],[0,0,1]];

export function paint(hex,rough=.34,metal=.07,emit=0,opacity=1) {
  return {rgb:new T.Color(hex).toArray(),coat:[rough,metal,emit,opacity]};
}
export const M = {
  ink:paint(0x0e151d,.44), rubber:paint(0x1b2124,.66), tread:paint(0x323d41,.73),
  charcoal:paint(0x293035,.48), graphite:paint(0x222d39,.28,.55),
  steel:paint(0x78909e,.26,.72), silver:paint(0xd0d9d6,.2,.79),
  brass:paint(0xc79553,.27,.65), white:paint(0xf2eee1,.22,.18),
  cream:paint(0xd7d4c4,.38), navy:paint(0x152e44,.2,.22), red:paint(0xe63918,.31),
  orange:paint(0xff621e,.44), amber:paint(0xffac28,.35), line:paint(0xb9b8a8,.79),
  ice:paint(0x6898a9,.27,.23), glass:paint(0x336076,.11,.14,.04,.46),
  tint:paint(0x112735,.16,.36), seat:paint(0x433938,.55),
  canvas:paint(0xe1e0d6,.7), wood:paint(0xa15c30,.47),
  lamp:paint(0xffcb73,.32,0,3.6), hot:paint(0xff4014,.3,0,2.5),
  green:paint(0x41f8b8,.29,0,2.4), led:paint(0x8ee9ff,.21,.1,2.15),
  whiteLed:paint(0xffeacc,.24,.2,3.8)
};

function finish(glazed, volt) {
  const material = new T.MeshStandardMaterial({
    vertexColors:true, side:T.DoubleSide, transparent:glazed, depthWrite:!glazed,
    envMapIntensity:.74
  });
  material.forceSinglePass = true;
  material.customProgramCacheKey = () => 'sea-fleet-1';
  // Pack gelcoat, metal, woven fabric, window and deck light data into vertices.
  // A single draw can still have different roughness / emission on every fitting.
  material.onBeforeCompile = shader => {
    shader.uniforms.scVoltage = volt;
    shader.vertexShader = `
      attribute vec4 scFinish;
      varying vec4 vScFinish;
      varying vec3 vScPos;
      ` + shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        vScFinish = scFinish;
        vScPos = position;
      `);
    shader.fragmentShader = `
      uniform vec2 scVoltage;
      varying vec4 vScFinish;
      varying vec3 vScPos;
      ` + shader.fragmentShader
      .replace('#include <color_fragment>', `
        #include <color_fragment>
        diffuseColor.a *= vScFinish.w;
        if (scVoltage.y > .001) {
          // Local creases stay fixed to the torn hull when it tumbles.
          vec3 p = vScPos * vec3(2.1, 2.9, 1.8);
          float fold = dot(p, vec3(.64, .74, .4)) + .19*sin(4.6*p.z+5.1*p.y)
            + .08*sin(21.*p.x+9.2*p.y-14.9*p.z) + .026*sin(60.*p.z + 67.*p.y);
          float chip = 1.0 - smoothstep(.002, .052 * scVoltage.y + .002, abs(fract(fold)-.5));
          diffuseColor.rgb *= 1.-scVoltage.y*(.24 + .71*chip);
        }
      `)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vScFinish.x + .09*scVoltage.y;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vScFinish.y;')
      .replace('#include <emissivemap_fragment>', `
        totalEmissiveRadiance += diffuseColor.rgb * (vScFinish.z * scVoltage.x);
        float fresnel = pow(1. - clamp(dot(normal,normalize(vViewPosition)),0.,1.), 3.);
        diffuseColor.a += (1.-diffuseColor.a)*.69*fresnel;
        totalEmissiveRadiance += vec3(.045,.082,.12) * fresnel * (1.-vScFinish.x);
      `);
  };
  return material;
}

class Surface {
  constructor() {
    this.p=[]; this.c=[]; this.fx=[]; this.i=[];
  }
  vertex(mat,p) {
    this.p.push(...p);
    this.c.push(...mat.rgb);
    this.fx.push(...mat.coat);
  }
  make() {
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(this.p,3));
    g.setAttribute('color',new T.Float32BufferAttribute(this.c,3));
    g.setAttribute('scFinish',new T.Float32BufferAttribute(this.fx,4));
    g.setIndex(this.i);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

// Rounded rectangle lying in the XZ plane. Pair rings for stepped profiles.
export function ringXZ(x,y,z,w,d,r=0,n=2) {
  r = Math.min(r, w*.499, d*.499);
  if (r<=.00001) return [[x+w/2,y,z+d/2],[x-w/2,y,z+d/2],[x-w/2,y,z-d/2],[x+w/2,y,z-d/2]];
  const result=[];
  for(let i=0;i<4;i++){
    const cx=x+(i===0||i===3 ? 1:-1)*(w*.5-r);
    const cz=z+(i<2 ? 1:-1)*(d*.5-r);
    for(let j=0;j<=n;j++){
      const a = (i+j/n)*Math.PI*.5;
      result.push([cx+r*Math.cos(a),y,cz+r*Math.sin(a)]);
    }
  }
  return result;
}

export class Batch {
  constructor(book, piece, name, parent, point=[0,0,0]) {
    this.book=book;
    this.piece=piece;
    this.node=new T.Group();
    this.node.name=name;
    this.node.position.set(...point);
    parent.add(this.node);
    this.opaque=new Surface();
    this.glass=new Surface();
    book.batches.push(this);
  }
  joint(name,point) {
    return new Batch(this.book,this.piece,name,this.node,point);
  }
  // A strip can be a shield, a curved panel, or a ruled loft between stations.
  strip(mat, rows, closed=false) {
    const dst=mat.coat[3]<1 ? this.glass : this.opaque;
    const n=rows[0].length, start=dst.p.length/3;
    for (let j=0;j<rows.length;j++) {
      for (let i=0;i<n;i++) {
        dst.vertex(mat,rows[j][i]);
        if(j && (closed || i<n-1)) {
          const a=start+(j-1)*n+i, b=start+(j-1)*n+(i+1)%n;
          dst.i.push(a,b,a+n,b,b+n,a+n);
        }
      }
    }
  }
  cap(mat, row) {
    const dst=mat.coat[3]<1 ? this.glass : this.opaque, start=dst.p.length/3;
    for(const p of row) dst.vertex(mat,p);
    for(let i=1;i<row.length-1;i++) dst.i.push(start,start+i,start+i+1);
  }
  quad(mat,a,b,c,d) { this.cap(mat,[a,b,c,d]); }
  loft(mat,rows,hard=false) {
    if(hard) {
      const n=rows[0].length;
      for(let i=0;i<n;i++) this.strip(mat,rows.map(r=>[r[i],r[(i+1)%n]]));
    } else this.strip(mat,rows,true);
    this.cap(mat,[...rows[0]].reverse());
    this.cap(mat,rows.at(-1));
  }
  box(mat,p,dim,r=0,rot=null,n=2) {
    const [w,h,d]=dim;
    const q=rot ? new T.Quaternion().setFromEuler(new T.Euler(...rot)) : null;
    const move = pt => plus(p, q ? xyz(v3(pt).applyQuaternion(q)) : pt);
    if(!r) {
      this.loft(mat,[-h/2,h/2].map(y=>ringXZ(0,y,0,w,d).map(move)),true);
      return;
    }
    r=Math.min(w*.48,d*.48,r);
    const edge = Math.min(h*.28, r*.43);
    const rows=[[-h/2,edge],[-h/2+edge,0],[h/2-edge,0],[h/2,edge]]
      .map(([y,k])=>ringXZ(0,y,0,w-2*k,d-2*k,r-k,n).map(move));
    // Keep the horizontal faces sharply separated from the small bevels.
    this.loft(mat,rows);
  }
  ball(mat,p,r,rot=null,n=12,ny=7) {
    if(typeof r==='number') r=[r,r,r];
    const q=rot?new T.Quaternion().setFromEuler(new T.Euler(...rot)):null;
    const rows=[];
    for(let i=0;i<=ny;i++){
      const a=(i/ny-.5)*(Math.PI-.002), row=[];
      for(let j=0;j<n;j++){
        const b=j/n*TAU;
        const v=new T.Vector3(r[0]*Math.cos(a)*Math.cos(b),r[1]*Math.sin(a),r[2]*Math.cos(a)*Math.sin(b));
        if(q) v.applyQuaternion(q);
        row.push(plus(p,xyz(v)));
      }
      rows.push(row);
    }
    this.strip(mat,rows,true);
  }
  tube(mat,path,r,n=7,capped=true) {
    const rows=[];
    let u;
    for(let i=0;i<path.length;i++){
      const t=v3(path[Math.min(path.length-1,i+1)]).sub(v3(path[Math.max(0,i-1)])).normalize();
      if(!u || Math.abs(u.dot(t))>.97) u=v3(axes[Math.abs(t.y)>.9 ? 0 : 1]);
      u.addScaledVector(t,-t.dot(u)).normalize();
      const v=new T.Vector3().crossVectors(t,u), center=v3(path[i]), row=[];
      const radius = typeof r==='number'?r:r[i];
      for(let j=0;j<n;j++){
        const a=TAU*j/n;
        row.push(xyz(center.clone().addScaledVector(u,radius*Math.cos(a)).addScaledVector(v,radius*Math.sin(a))));
      }
      rows.push(row);
    }
    if(capped) this.loft(mat,rows); else this.strip(mat,rows,true);
  }
  rod(mat,a,b,r,n=7) { this.tube(mat,[a,b],r,n); }
  hoop(mat,p,R,r,axis=2,n=24,seg=6) {
    const path=[];
    for(let i=0;i<=n;i++){
      const a=i*TAU/n;
      const v=[0,0,0];
      v[(axis+1)%3]=Math.cos(a)*R;
      v[(axis+2)%3]=Math.sin(a)*R;
      path.push(plus(p,v));
    }
    this.tube(mat,path,r,seg,false);
  }
  glow(p,hex,size,intensity=.72) {
    const m=new T.SpriteMaterial({
      map:this.book.halo(),color:hex,transparent:true,depthWrite:false,
      blending:T.AdditiveBlending,toneMapped:false,opacity:intensity
    });
    const lamp=new T.Sprite(m);
    lamp.position.set(...p);
    lamp.scale.set(size,size,1);
    lamp.name='lamp halo';
    this.node.add(lamp);
    this.book.materials.push(m);
    this.piece.lamps.push({m,intensity});
  }
  bake() {
    for(const [surface,glazed] of [[this.opaque,false],[this.glass,true]]) {
      if(!surface.i.length) continue;
      const g=surface.make(), m=finish(glazed,this.piece.volt);
      const mesh=new T.Mesh(g,m);
      mesh.name=this.node.name+(glazed?' · glass':' · skin');
      mesh.receiveShadow=true; mesh.castShadow=!glazed;
      this.node.add(mesh);
      this.book.geometries.push(g);
      this.book.materials.push(m);
    }
    this.opaque=this.glass=null;
  }
}

export function yard(root) {
  const book={
    geometries:[], materials:[], pieces:[], batches:[], tick:[],
    halo(){
      if(!this.texture) {
        const n=48, pixels=new Uint8Array(n*n*4);
        for(let j=0;j<n;j++) for(let i=0;i<n;i++){
          const r=Math.hypot((i+.5)/n-.5,(j+.5)/n-.5)*2;
          const v=clamp(1-r);
          pixels.set([255,255,255,Math.round(255*v*v*v)],(j*n+i)*4);
        }
        this.texture=new T.DataTexture(pixels,n,n);
        this.texture.magFilter=T.LinearFilter;
        this.texture.minFilter=T.LinearFilter;
        this.texture.needsUpdate=true;
      }
      return this.texture;
    },
    part(key,name,options={}) {
      const piece={key, name, lamps:[], volt:{value:new T.Vector2(1,0)}, ...options};
      const batch=new Batch(this,piece,name,root);
      piece.node=batch.node;
      piece.node.userData.part=key;
      if(piece.motion?.material)piece.node.userData.fractureMaterial=piece.motion.material;
      this.pieces.push(piece);
      return batch;
    },
    bake() {
      for(const b of this.batches) b.bake();
      this.batches.length=0;
    },
    dispose(){
      for(const p of this.pieces) p.node.removeFromParent();
      for(const g of this.geometries) g.dispose();
      for(const m of this.materials) m.dispose();
      this.texture?.dispose();
    }
  };
  return book;
}
