// Everyday objects as thin-walled surface meshes, and the materials they are made of.
//
// Every mesh is four-sided facets with corners ordered counter-clockwise seen
// from outside, so facet normals point out of the object.

// young (Pa, in the plane of the wall), poisson, density (kg/m³), loss (fraction of vibration energy lost
// per radian: decay time T60 ≈ 2.2/(loss·f)), contactYoung (Pa, stiffness when something presses into
// the surface; much lower than `young` for wood across the grain and for corrugated card), restitution.
// Loss factors are for objects as found (joints, paint, glaze), not laboratory specimens.
export const MATERIALS={
  brass:    {young:100e9,poisson:.34,density:8500,loss:.001,contactYoung:100e9,restitution:.55},
  steel:    {young:200e9,poisson:.29,density:7850,loss:.002, contactYoung:200e9,restitution:.6},
  aluminium:{young:70e9, poisson:.33,density:2700,loss:.002, contactYoung:70e9, restitution:.55},
  glass:    {young:70e9, poisson:.22,density:2500,loss:.0025, contactYoung:70e9, restitution:.6},
  ceramic:  {young:60e9, poisson:.2, density:2300,loss:.005, contactYoung:60e9, restitution:.5},
  concrete: {young:30e9, poisson:.2, density:2400,loss:.03,  contactYoung:30e9, restitution:.3},
  pine:     {young:8e9,  poisson:.3, density:500, loss:.035, contactYoung:.6e9, restitution:.4},
  oak:      {young:11e9, poisson:.3, density:700, loss:.03,  contactYoung:1.2e9,restitution:.45},
  plastic:  {young:2.3e9,poisson:.35,density:1050,loss:.04,  contactYoung:2.3e9,restitution:.5},
  // Corrugated board, 4 mm: bending stiffness ≈ 6 N·m and 0.5 kg/m² as an equivalent solid sheet;
  // it crushes easily through its thickness.
  cardboard:{young:1.0e9,poisson:.3, density:125, loss:.12,  contactYoung:3e6,  restitution:.15},
  rubber:   {young:.01e9,poisson:.48,density:1100,loss:.3,   contactYoung:.01e9,restitution:.6},
  // Skin over bone: a knuckle.
  knuckle:  {young:1e9,  poisson:.4, density:1500,loss:.3,   contactYoung:30e6, restitution:.2},
  // Impossible, or at least unaffordable.
  diamond:  {young:1050e9,poisson:.1,density:3520,loss:.0005,contactYoung:1050e9,restitution:.8},
};

class Builder{
  constructor(){this.nodes=[];this.quads=[];this.thick=[];this.key=new Map();}
  node(x,y,z){const k=`${Math.round(x*1e5)},${Math.round(y*1e5)},${Math.round(z*1e5)}`;let i=this.key.get(k);if(i===undefined){i=this.nodes.length/3;this.nodes.push(x,y,z);this.key.set(k,i);}return i;}
  // Add a facet; `out` is a rough outward direction used to order its corners.
  quad(a,b,c,d,out,thickness){
    const p=i=>[this.nodes[3*i],this.nodes[3*i+1],this.nodes[3*i+2]],A=p(a),B=p(b),C=p(c),D=p(d);
    const u=[C[0]-A[0],C[1]-A[1],C[2]-A[2]],v=[D[0]-B[0],D[1]-B[1],D[2]-B[2]],n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
    const o=typeof out==='function'?out([(A[0]+B[0]+C[0]+D[0])/4,(A[1]+B[1]+C[1]+D[1])/4,(A[2]+B[2]+C[2]+D[2])/4]):out;
    if(n[0]*o[0]+n[1]*o[1]+n[2]*o[2]>=0)this.quads.push(a,b,c,d);else this.quads.push(a,d,c,b);
    this.thick.push(thickness);
  }
  mesh(){return {nodes:Float64Array.from(this.nodes),quads:Int32Array.from(this.quads),thickness:Float64Array.from(this.thick)};}
}

// A rectangular box of plates (all six faces), lengths in metres, about `size` m per facet.
export function boxMesh({x:lx,y:ly,z:lz,thickness,facet=.03,open=false}){
  const b=new Builder(),n=l=>Math.max(2,Math.round(l/facet)),nx=n(lx),ny=n(ly),nz=n(lz);
  const face=(nu,nv,at,out)=>{for(let j=0;j<nv;j++)for(let i=0;i<nu;i++){const c=[[i,j],[i+1,j],[i+1,j+1],[i,j+1]].map(([p,q])=>b.node(...at(p/nu,q/nv)));b.quad(...c,out,thickness);}};
  face(nx,ny,(u,v)=>[u*lx,v*ly,0],[0,0,-1]);if(!open)face(nx,ny,(u,v)=>[u*lx,v*ly,lz],[0,0,1]);
  face(nx,nz,(u,v)=>[u*lx,0,v*lz],[0,-1,0]);face(nx,nz,(u,v)=>[u*lx,ly,v*lz],[0,1,0]);
  face(ny,nz,(u,v)=>[0,u*ly,v*lz],[-1,0,0]);face(ny,nz,(u,v)=>[lx,u*ly,v*lz],[1,0,0]);
  return b.mesh();
}

// A surface of revolution about the z axis. profile: [[radius, z, thickness?], …] from bottom to top, each
// segment is split to about `facet` m. capBottom / capTop close the ends with flat discs of the given thickness.
export function revolveMesh({profile,around=32,facet,thickness,capBottom,capTop}){
  if(around%4)throw new Error('around must be a multiple of 4');
  const b=new Builder(),ang=k=>2*Math.PI*k/around-Math.PI/4,rings=[];
  const ring=(r,z)=>Array.from({length:around},(_,k)=>b.node(r*Math.cos(ang(k)),r*Math.sin(ang(k)),z));
  const pts=[];
  for(let s=0;s<profile.length-1;s++){const [r0,z0,t0=thickness]=profile[s],[r1,z1,t1=thickness]=profile[s+1],len=Math.hypot(r1-r0,z1-z0),n=Math.max(1,Math.round(len/(facet??2*Math.PI*Math.max(r0,r1)/around)));
    for(let i=s?1:0;i<=n;i++)pts.push([r0+(r1-r0)*i/n,z0+(z1-z0)*i/n,t0+(t1-t0)*i/n]);}
  for(const [r,z] of pts)rings.push(ring(r,z));
  for(let s=0;s<pts.length-1;s++)for(let k=0;k<around;k++){const k1=(k+1)%around,dz=pts[s+1][1]-pts[s][1],dr=pts[s+1][0]-pts[s][0];
    b.quad(rings[s][k],rings[s][k1],rings[s+1][k1],rings[s+1][k],c=>{const l=Math.hypot(c[0],c[1])||1;return [c[0]/l*dz,c[1]/l*dz,-dr];},(pts[s][2]+pts[s+1][2])/2);}
  // Flat end disc: a square patch in the middle, joined to the rim by rings of facets.
  const cap=(rim,r,z,t,out)=>{const m=around/4,s=.45*r,L=Math.max(1,Math.round((r-s*1.2)/(2*Math.PI*r/around)));
    const g=(i,j)=>b.node(-s+2*s*i/m,-s+2*s*j/m,z);
    for(let j=0;j<m;j++)for(let i=0;i<m;i++)b.quad(g(i,j),g(i+1,j),g(i+1,j+1),g(i,j+1),out,t);
    const sq=k=>{const q=Math.floor(k/m)%4,f=k%m;return q===0?[m,f]:q===1?[m-f,m]:q===2?[0,m-f]:[f,0];};
    const at=(l,k)=>{k=(k+around)%around;if(l===L)return rim[k];const [i,j]=sq(k),x0=-s+2*s*i/m,y0=-s+2*s*j/m,x1=r*Math.cos(ang(k)),y1=r*Math.sin(ang(k)),w=l/L;return b.node(x0+(x1-x0)*w,y0+(y1-y0)*w,z);};
    for(let l=0;l<L;l++)for(let k=0;k<around;k++)b.quad(at(l,k),at(l,k+1),at(l+1,k+1),at(l+1,k),out,t);};
  if(capBottom)cap(rings[0],pts[0][0],pts[0][1],capBottom,[0,0,-1]);
  if(capTop)cap(rings.at(-1),pts.at(-1)[0],pts.at(-1)[1],capTop,[0,0,1]);
  return b.mesh();
}

// The five test props (dimensions in metres).
export const PROPS={
  // Ceramic mug without its handle: 8 cm across, 9.5 cm tall, 4 mm wall, 6 mm base.
  mug:{label:'ceramic mug',material:'ceramic',mesh:()=>revolveMesh({profile:[[.038,0],[.040,.095]],around:32,thickness:.004,capBottom:.006}),maxHz:16000},
  // Wine bottle: 75 cl, 30 cm tall, 3 mm glass, thicker base, open neck.
  bottle:{label:'glass bottle',material:'glass',mesh:()=>revolveMesh({profile:[[.036,0,.004],[.037,.17,.003],[.033,.195,.003],[.018,.235,.0035],[.0135,.25,.004],[.0135,.30,.005]],around:32,thickness:.003,capBottom:.007}),maxHz:14000},
  // Scaffold tube: 1 m of 48 mm steel pipe, 3 mm wall, open ends.
  pipe:{label:'steel pipe',material:'steel',mesh:()=>revolveMesh({profile:[[.0225,0],[.0225,1]],around:16,facet:.0125,thickness:.003}),maxHz:14000},
  // Wooden crate: 50 × 35 × 30 cm of 12 mm pine boards.
  crate:{label:'wooden crate',material:'pine',mesh:()=>boxMesh({x:.5,y:.35,z:.3,thickness:.012,facet:.025}),maxHz:8000,count:420},
  // Cardboard box: 40 × 30 × 25 cm of 4 mm corrugated board, taped shut.
  box:{label:'cardboard box',material:'cardboard',mesh:()=>boxMesh({x:.4,y:.3,z:.25,thickness:.004,facet:.02}),sealed:true,maxHz:5000,count:420},
};
