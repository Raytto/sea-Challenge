import * as T from 'three';
import {yard} from './fleet/kit.js';
import {wreck} from './fleet/wreck.js';
import {speed} from './fleet/speed.js';
import {kayak,rib} from './fleet/small.js';
import {sail} from './fleet/sail.js';
import {yacht} from './fleet/yacht.js';
import {galleon} from './fleet/galleon.js';
import {panel,surf} from './fleet/boards.js';
import {swim} from './fleet/swimmer.js';

const builds={kayak,rib,speed,sail,yacht,galleon,panel,surf,swim};
const scales={kayak:.64,rib:.85,speed:1,sail:1.19,yacht:1.76,galleon:2.24,panel:.48,surf:.37};
const neutral={t:0,x:0,y:0,z:0,heading:0,pitch:0,roll:0,speed:0,throttle:0,sailTrim:1,steer:0,stroke:-1,strokeSide:1,parts:{},dead:false};
const level=()=>0;

// The simulation owns all damage, pose, buoyancy and score. Visual fragments
// never feed back into the deterministic run and live only until remount.
export function createFleet(scene) {
  let root, book, debris;
  function mount(id,reuse=false) {
    if(!Object.hasOwn(builds,id)) throw new RangeError('Unknown hull '+id);
    if(reuse&&root?.userData.shipId===id&&(!debris||debris.rearm()))return root;
    clear();
    root=new T.Group();
    root.name='vessel · '+id;
    root.userData.shipId=id;
    scene.add(root);
    book=yard(root);
    builds[id](book);
    book.bake();
    // A lone swimmer has no hull to fracture. The skeleton stays whole
    // through every collision, including the final descent.
    debris=id==='swim'?null:wreck(book,scene,root,scales[id]);
    for(const fn of book.tick) fn(neutral,0);
    return root;
  }
  function update(state,dt,water=level) {
    if(!root) return;
    root.position.set(state.x,state.y,state.z);
    root.rotation.set(state.pitch,-state.heading,state.roll,'YXZ');
    for(const fn of book.tick) fn(state,dt,water);
    debris?.step(state,dt,water);
  }
  function clear() {
    if(!root) return;
    debris?.dispose();
    book.dispose();
    root.removeFromParent();
    root=book=debris=null;
  }
  return {mount,update,clear};
}
