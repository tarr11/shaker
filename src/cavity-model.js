export const AIR_DENSITY=1.2;
export const SOUND_SPEED=343;
export const CAVITY_DEPTH=.10;
export const BAFFLE_EXTENSION=.12;
export const HOLE_X=.12;
// Gas filling the body. Sulfur hexafluoride: 6.17 kg/m³, sound speed 136 m/s
// (about 2.5× slower than air). The outside is always air; a heavy-gas body
// needs an acoustically transparent film over the hole to keep the gas in.
export const CAVITY_GASES={air:{density:AIR_DENSITY,speed:SOUND_SPEED},sf6:{density:6.17,speed:136}};
export function cavityGas(cfg){const g=CAVITY_GASES[cfg.cavityGas??'air'];if(!g)throw new Error('Cavity gas must be air or sf6.');return g;}
import {HOLE_U,HOLE_RADIUS,outlineArea} from './plate-modes.js';
export {HOLE_RADIUS};

// Lumped, uniform cavity pressure. The guitar body has straight 10 cm sides
// following the outline; the rectangular bench adds a rim strip holding the hole.
// Lumped, uniform cavity pressure and a single volume displacement in the
// opening. The effective neck includes an approximate flanged end correction.
export function cavityParameters(cfg){
  if(cfg.cavity==='none')return {volume:0,stiffness:0,inertance:0,open:false};
  const volume=cfg.board==='guitar'?outlineArea(cfg)*CAVITY_DEPTH:cfg.plateLength*(cfg.plateWidth+BAFFLE_EXTENSION)*CAVITY_DEPTH;
  const area=Math.PI*HOLE_RADIUS**2;
  const effectiveLength=cfg.thickness+1.7*HOLE_RADIUS;
  // Radiation resistance of a baffled piston, ρω²/(2πc), evaluated at the
  // Helmholtz frequency of the rigid-walled box: the air plug loses energy
  // by radiating out of the hole. γ = R/(2·inertance). Viscous losses omitted.
  const gas=cavityGas(cfg),inertance=gas.density*effectiveLength/area;
  const helmholtz=gas.speed*Math.sqrt(area/(volume*effectiveLength));
  const neckDamping=AIR_DENSITY*helmholtz**2/(2*Math.PI*SOUND_SPEED)/(2*inertance);
  return {
    volume,open:cfg.cavity==='open',helmholtz,neckDamping,
    stiffness:gas.density*gas.speed**2/volume,
    inertance,
  };
}

// Guitar: hole in the upper bout of the top. Rectangle: hole in a fixed rim strip.
export function holePosition(c){return c.board==='guitar'?[(HOLE_U-.5)*c.plateLength,0]:[HOLE_X,-(c.plateWidth+BAFFLE_EXTENSION)/2];}

// Inverse of I + Uᵀ D⁻¹ U for the two rank-one stiffness updates.
export function couplingInverse(modes,diagonalInverse,bridge,cavity){
  let gg=0,gh=0,hh=0;
  for(const [i,mode] of modes.entries()){
    const d=diagonalInverse[i];
    gg+=d*mode.g**2;
    gh+=d*mode.g*mode.h;
    hh+=d*mode.h**2;
  }
  const cross=Math.sqrt(bridge*cavity)*gh;
  const aa=1+bridge*gg,bb=1+cavity*hh,det=aa*bb-cross*cross;
  return [bb/det,-cross/det,aa/det];
}
