// Solve each prop's modes once and save them for the browser page (public/props/<name>.json).
// usage: node bake.mjs [prop …]
// File: JSON facts about the object, plus `data`: base64 of float32 nodes, int32 quads, float32 scale per mode,
// int16 mode shapes (each mode divided by its own scale).
import fs from "node:fs";import {PROPS,revolveMesh} from '../../src/props.js';import {buildObject} from '../../src/impact.js';
const out=new URL('../../public/props/',import.meta.url).pathname;fs.mkdirSync(out,{recursive:true});
// Solved further up than the listening set needs, so a bigger or softer version still has its high modes.
const REACH={mug:{maxHz:30000,count:120},bottle:{maxHz:24000,count:160},pipe:{maxHz:20000,count:260},crate:{maxHz:10000,count:420}};
if(process.argv.slice(2).includes('bell')){
  const {bell}=JSON.parse(fs.readFileSync(new URL('../../web/objects.json',import.meta.url)));
  const profile=bell.profile.slice(0,9).map(([r,z])=>[r/1000,z/1000]);
  PROPS.bell={label:'brass bell',material:'brass',mesh:()=>revolveMesh({profile,around:32,thickness:.006})};
  REACH.bell={maxHz:26000,count:130};
}
for(const k of process.argv.length>2?process.argv.slice(2):Object.keys(REACH)){
  const t0=Date.now(),obj=buildObject(PROPS[k],REACH[k]),nn=obj.mesh.nodes.length/3,N=obj.modes.length;
  const head={name:k,label:PROPS[k].label,material:PROPS[k].material,mass:obj.mass,centre:obj.centre,nodes:nn,facets:obj.mesh.quads.length/4,hz:obj.modes.map(m=>m.hz)};
  const scales=new Float32Array(N),shapes=new Int16Array(N*3*nn);
  obj.modes.forEach((m,n)=>{let pk=0;for(const v of m.shape)pk=Math.max(pk,Math.abs(v));scales[n]=pk/32767;for(let i=0;i<3*nn;i++)shapes[n*3*nn+i]=Math.round(m.shape[i]/scales[n]);});
  const buf=Buffer.concat([Buffer.from(Float32Array.from(obj.mesh.nodes).buffer),Buffer.from(Int32Array.from(obj.mesh.quads).buffer),Buffer.from(scales.buffer),Buffer.from(shapes.buffer)]);
  fs.writeFileSync(out+k+'.json',JSON.stringify({...head,data:buf.toString('base64')}));
  console.log(`${k}: ${N} modes ${obj.modes[0].hz.toFixed(0)}–${obj.modes.at(-1).hz.toFixed(0)} Hz, ${nn} nodes, ${(buf.length/1e6).toFixed(2)} MB, ${((Date.now()-t0)/1000).toFixed(0)} s`);
}
