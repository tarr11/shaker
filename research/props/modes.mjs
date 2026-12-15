// Print each prop's size, mass, first modes and how fast they die away.
import {PROPS} from '../../src/props.js';import {buildObject} from '../../src/impact.js';
for(const k of process.argv.slice(2).length?process.argv.slice(2):Object.keys(PROPS)){const t=Date.now(),o=buildObject(PROPS[k]);
  console.log(k.padEnd(7),`mass ${(o.mass*1000).toFixed(0)} g, area ${o.area.toFixed(3)} m², volume ${(o.volume*1000).toFixed(1)} l, ${o.modes.length} modes to ${o.modes.at(-1)?.hz.toFixed(0)} Hz, ${((Date.now()-t)/1000).toFixed(1)} s`);
  console.log('        Hz :',o.modes.slice(0,12).map(m=>m.hz.toFixed(0).padStart(5)).join(' '));
  console.log('        T60 material (ms):',o.modes.slice(0,12).map(m=>(6.91/(o.material.loss*Math.PI*m.hz)*1000).toFixed(0).padStart(5)).join(' '));
  console.log('        T60 radiation(ms):',o.modes.slice(0,12).map(m=>(6.91/m.radiationDecay*1000).toFixed(0).padStart(5)).join(' '));}
