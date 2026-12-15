// Read NumPy .npy files (little-endian numeric arrays, C order), whole or one row at a time.
import fs from 'fs';
const TYPES={'<f4':[Float32Array,4],'<f8':[Float64Array,8],'<i4':[Int32Array,4],'<i8':[BigInt64Array,8],'<i2':[Int16Array,2],'|u1':[Uint8Array,1]};
export function npyOpen(file){
  const fd=fs.openSync(file,'r'),h=Buffer.alloc(12);fs.readSync(fd,h,0,12,0);
  const major=h[6],hl=major===1?h.readUInt16LE(8):h.readUInt32LE(8),off=(major===1?10:12)+hl,hb=Buffer.alloc(hl);fs.readSync(fd,hb,0,hl,major===1?10:12);
  const text=hb.toString('latin1'),descr=/'descr':\s*'([^']+)'/.exec(text)[1],shape=/'shape':\s*\(([^)]*)\)/.exec(text)[1].split(',').map(s=>s.trim()).filter(Boolean).map(Number);
  if(/'fortran_order':\s*True/.test(text)||!TYPES[descr])throw new Error(`Unsupported npy: ${text}`);
  const [T,size]=TYPES[descr],rowLen=shape.slice(1).reduce((a,b)=>a*b,1);
  return {shape,descr,row(i){const b=Buffer.alloc(rowLen*size);fs.readSync(fd,b,0,b.length,off+i*rowLen*size);return new T(b.buffer,b.byteOffset,rowLen);},close(){fs.closeSync(fd);}};
}
export function npyLoad(file){const f=npyOpen(file),n=f.shape[0]??1,rows=[];for(let i=0;i<n;i++)rows.push(Array.from(f.row(i),Number));f.close();return {shape:f.shape,rows};}
