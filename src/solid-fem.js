// Vibration modes of a free solid object of any shape, from a grid of small cubes.
//
// The shape is cut into cubes of side h. Each cube is an 8-corner brick with Wilson–Taylor incompatible
// modes, so walls only one or two cubes thick still bend correctly. A cube that the surface passes through
// counts in proportion to how much of it is filled.
import {ordering,bandedModes} from './banded-eigen.js';

// Stiffness of a cube of side a (24×24, corner c = i + 2j + 4k, three displacements per corner).
export function cubeStiffness(a,mat){
  const E=mat.young,nu=mat.poisson,la=E*nu/((1+nu)*(1-2*nu)),mu=E/(2*(1+nu)),D=new Float64Array(36);
  for(let i=0;i<3;i++){for(let j=0;j<3;j++)D[i*6+j]=la;D[i*6+i]=la+2*mu;D[(i+3)*6+i+3]=mu;}
  const N=33,K=new Float64Array(N*N),g=1/Math.sqrt(3),w=(a/2)**3,s=2/a;
  for(const gx of [-g,g])for(const gy of [-g,g])for(const gz of [-g,g]){
    const B=new Float64Array(6*N),put=(col,d)=>{                      // d = gradient of a shape function; col = its first dof
      B[0*N+col]=d[0];B[1*N+col+1]=d[1];B[2*N+col+2]=d[2];
      B[3*N+col]=d[1];B[3*N+col+1]=d[0];B[4*N+col+1]=d[2];B[4*N+col+2]=d[1];B[5*N+col]=d[2];B[5*N+col+2]=d[0];};
    for(let c=0;c<8;c++){const sx=c&1?1:-1,sy=c&2?1:-1,sz=c&4?1:-1;put(3*c,[s*sx*(1+sy*gy)*(1+sz*gz)/8,s*sy*(1+sx*gx)*(1+sz*gz)/8,s*sz*(1+sx*gx)*(1+sy*gy)/8]);}
    put(24,[-2*gx*s,0,0]);put(27,[0,-2*gy*s,0]);put(30,[0,0,-2*gz*s]);   // bubbles 1−ξ², 1−η², 1−ζ²
    const DB=new Float64Array(6*N);for(let i=0;i<6;i++)for(let k=0;k<6;k++){const d=D[i*6+k];if(d)for(let j=0;j<N;j++)DB[i*N+j]+=d*B[k*N+j];}
    for(let i=0;i<N;i++)for(let j=0;j<N;j++){let t=0;for(let k=0;k<6;k++)t+=B[k*N+i]*DB[k*N+j];K[i*N+j]+=w*t;}
  }
  // Eliminate the nine bubble unknowns: K = Kuu − Kua·Kaa⁻¹·Kau.
  const Kaa=new Float64Array(81),Kau=new Float64Array(9*24);for(let i=0;i<9;i++){for(let j=0;j<9;j++)Kaa[i*9+j]=K[(24+i)*N+24+j];for(let j=0;j<24;j++)Kau[i*24+j]=K[(24+i)*N+j];}
  for(let p=0;p<9;p++){const d=Kaa[p*9+p];for(let j=0;j<9;j++)Kaa[p*9+j]/=d;for(let j=0;j<24;j++)Kau[p*24+j]/=d;
    for(let r=0;r<9;r++){if(r===p)continue;const f=Kaa[r*9+p];if(!f)continue;for(let j=0;j<9;j++)Kaa[r*9+j]-=f*Kaa[p*9+j];for(let j=0;j<24;j++)Kau[r*24+j]-=f*Kau[p*24+j];}}
  const out=new Float64Array(576);for(let i=0;i<24;i++)for(let j=0;j<24;j++){let t=K[i*N+j];for(let k=0;k<9;k++)t-=K[i*N+24+k]*Kau[k*24+j];out[i*24+j]=t;}
  return out;
}

// Fill a grid of cubes of side h from a closed triangle surface. tris: flat xyz, 9 numbers per triangle.
// Each cube is sampled at sub³ points; a point is inside if a vertical line from it crosses the surface an odd
// number of times. Returns {h, origin, dims, cells (flat i,j,k), fill (0…1 per cell)}: the largest connected piece.
export function voxelise(tris,h,{sub=3,minFill=.1}={}){
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];for(let i=0;i<tris.length;i++){lo[i%3]=Math.min(lo[i%3],tris[i]);hi[i%3]=Math.max(hi[i%3],tris[i]);}
  const dims=[0,1,2].map(k=>Math.ceil((hi[k]-lo[k])/h-1e-9)),[nx,ny,nz]=dims,count=new Uint8Array(nx*ny*nz),d=h/sub;
  // Triangles bucketed by the sample columns they cover.
  const cx=nx*sub,cy=ny*sub,cols=Array.from({length:cx*cy},()=>null);
  for(let t=0;t<tris.length;t+=9){const xs=[tris[t],tris[t+3],tris[t+6]],ys=[tris[t+1],tris[t+4],tris[t+7]];
    const i0=Math.max(0,Math.floor((Math.min(...xs)-lo[0])/d-.5)),i1=Math.min(cx-1,Math.ceil((Math.max(...xs)-lo[0])/d-.5)),j0=Math.max(0,Math.floor((Math.min(...ys)-lo[1])/d-.5)),j1=Math.min(cy-1,Math.ceil((Math.max(...ys)-lo[1])/d-.5));
    for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++)(cols[j*cx+i]??=[]).push(t);}
  for(let j=0;j<cy;j++)for(let i=0;i<cx;i++){const list=cols[j*cx+i];if(!list)continue;
    const x=lo[0]+(i+.5)*d+1.37e-7,y=lo[1]+(j+.5)*d+2.11e-7,zs=[];
    for(const t of list){const ax=tris[t]-x,ay=tris[t+1]-y,bx=tris[t+3]-x,by=tris[t+4]-y,qx=tris[t+6]-x,qy=tris[t+7]-y;
      const w0=bx*qy-by*qx,w1=qx*ay-qy*ax,w2=ax*by-ay*bx;if(!((w0>0&&w1>0&&w2>0)||(w0<0&&w1<0&&w2<0)))continue;
      zs.push((w0*tris[t+2]+w1*tris[t+5]+w2*tris[t+8])/(w0+w1+w2));}
    zs.sort((a,b)=>a-b);
    for(let s=0;s+1<zs.length;s+=2){const k0=Math.ceil((zs[s]-lo[2])/d-.5),k1=Math.floor((zs[s+1]-lo[2])/d-.5);
      for(let k=Math.max(0,k0);k<=Math.min(nz*sub-1,k1);k++)count[(Math.floor(k/sub)*ny+Math.floor(j/sub))*nx+Math.floor(i/sub)]++;}}
  // Keep the largest face-connected piece.
  const full=sub**3,keep=count.map(c=>c/full>=minFill?1:0),label=new Int32Array(nx*ny*nz);let best=0,bestSize=0,next=0;
  for(let s=0;s<keep.length;s++){if(!keep[s]||label[s])continue;const id=++next,q=[s];label[s]=id;
    for(let a=0;a<q.length;a++){const c=q[a],i=c%nx,j=Math.floor(c/nx)%ny,k=Math.floor(c/(nx*ny));
      for(const [di,dj,dk] of [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]]){const I=i+di,J=j+dj,Kk=k+dk;if(I<0||J<0||Kk<0||I>=nx||J>=ny||Kk>=nz)continue;const n=(Kk*ny+J)*nx+I;if(keep[n]&&!label[n]){label[n]=id;q.push(n);}}}
    if(q.length>bestSize){bestSize=q.length;best=id;}}
  const cells=[],fill=[];for(let s=0;s<keep.length;s++)if(label[s]===best){cells.push(s%nx,Math.floor(s/nx)%ny,Math.floor(s/(nx*ny)));fill.push(count[s]/full);}
  return {h,origin:lo,dims,cells:Int32Array.from(cells),fill:Float32Array.from(fill)};
}

// A solid rectangular block, for testing.
export function blockVoxels(nx,ny,nz,h){const cells=[];for(let k=0;k<nz;k++)for(let j=0;j<ny;j++)for(let i=0;i<nx;i++)cells.push(i,j,k);return {h,origin:[0,0,0],dims:[nx,ny,nz],cells:Int32Array.from(cells),fill:new Float32Array(nx*ny*nz).fill(1)};}

// vox: from voxelise. material: {young, poisson, density}. options: count, maxHz, minHz, shiftHz, steps.
// Returns {modes:[{hz, shape (xyz per node)}], nodes (flat xyz), cubes (8 node indices each), nodeMass,
// faces (outside faces as quads, corners counter-clockwise seen from outside), mass, dof, bandwidth}.
export function solidModes(vox,mat,o={}){
  const {h,origin,dims,cells,fill}=vox,[nx,ny,nz]=dims,ne=fill.length,sx=nx+1,sy=ny+1,id=new Map(),nodes=[],cubes=new Int32Array(8*ne);
  const node=(i,j,k)=>{const key=(k*sy+j)*sx+i;let n=id.get(key);if(n===undefined){n=nodes.length/3;id.set(key,n);nodes.push(origin[0]+i*h,origin[1]+j*h,origin[2]+k*h);}return n;};
  for(let e=0;e<ne;e++){const i=cells[3*e],j=cells[3*e+1],k=cells[3*e+2];for(let c=0;c<8;c++)cubes[8*e+c]=node(i+(c&1),j+(c>>1&1),k+(c>>2&1));}
  const nn=nodes.length/3,{order,rank}=ordering(nn,cubes,8),n=3*nn;
  let span=0;for(let e=0;e<ne;e++){let lo=1e9,hi=-1;for(let c=0;c<8;c++){const r=rank[cubes[8*e+c]];lo=Math.min(lo,r);hi=Math.max(hi,r);}span=Math.max(span,hi-lo);}
  const bw=3*span+2,W=bw+1,A=new Float64Array(n*W),M=new Float64Array(n),Ke=cubeStiffness(h,mat),me=mat.density*h**3/8;let mass=0;
  for(let e=0;e<ne;e++){const f=fill[e];mass+=8*me*f;
    for(let a=0;a<8;a++){const ra=3*rank[cubes[8*e+a]];for(let i=0;i<3;i++)M[ra+i]+=me*f;
      for(let b=0;b<8;b++){const rb=3*rank[cubes[8*e+b]];for(let i=0;i<3;i++)for(let j=0;j<3;j++){const gi=ra+i,gj=rb+j;if(gj<=gi)A[gi*W+gj-gi+bw]+=f*Ke[(3*a+i)*24+3*b+j];}}}}
  const modes=bandedModes(A,M,n,bw,o).map(({hz,x})=>{const shape=new Float64Array(n);for(let r=0;r<nn;r++){const nd=order[r];for(let k=0;k<3;k++)shape[3*nd+k]=x[3*r+k];}return {hz,shape};});
  const nodeMass=new Float64Array(nn);for(let r=0;r<nn;r++)nodeMass[order[r]]=M[3*r];
  // Outside faces: cube faces with no neighbour.
  const has=new Set();for(let e=0;e<ne;e++)has.add((cells[3*e+2]*ny+cells[3*e+1])*nx+cells[3*e]);
  const FACES=[[[-1,0,0],[0,4,6,2]],[[1,0,0],[1,3,7,5]],[[0,-1,0],[0,1,5,4]],[[0,1,0],[2,6,7,3]],[[0,0,-1],[0,2,3,1]],[[0,0,1],[4,5,7,6]]],faces=[];
  for(let e=0;e<ne;e++){const i=cells[3*e],j=cells[3*e+1],k=cells[3*e+2];for(const [[di,dj,dk],c] of FACES){const I=i+di,J=j+dj,Kk=k+dk;
    if(I>=0&&J>=0&&Kk>=0&&I<nx&&J<ny&&Kk<nz&&has.has((Kk*ny+J)*nx+I))continue;faces.push(...c.map(q=>cubes[8*e+q]));}}
  return {modes,nodes:Float64Array.from(nodes),cubes,nodeMass,faces:Int32Array.from(faces),mass,dof:n,bandwidth:bw};
}
