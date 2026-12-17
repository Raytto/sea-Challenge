import { galleonHull } from './galleon-hull.js';
import { weatherWood } from './galleon-wood.js';
import { buildRig } from './galleon-rig.js';
import { buildGuns } from './galleon-guns.js';
import { buildCompany } from './galleon-crew.js';

export function galleon(book) {
  const ship = galleonHull(book);
  buildRig(book,ship);
  buildGuns(book,ship);
  buildCompany(book,ship);
  weatherWood(book);
}
