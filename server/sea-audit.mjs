import {Voyage,packFleet} from '../src/sea-voyage.js';

// Check *one prefix*, independently from player state. A successfully
// checked checkpoint is private until serialized for a verified handoff.
// Subsequent claims replay just the suffix from that checkpoint.
export function audit(spec){
  const v=new Voyage(spec),dead=[],events=[];
  const before=v.tick;
  const m=v.advance(v.q.through,e=>{
    if(e.type==='HullLost')dead.push({tick:e.tick,...structuredClone(v.model.seats.get(e.seatId))});
    if(e.type==='AttackResolved'||e.type==='AttackLocked'||e.type==='CollisionResolved'||e.type==='RepairApplied')
      events.push(e);
  });
  return {dead,events,frames:m.w.tick-before,snapshot:packFleet(m)};
}
