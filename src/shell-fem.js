// Vibration modes of an arbitrary thin-walled object.
//
// The object is a surface mesh of flat four-sided facets with a wall
// thickness. Each facet is a shell finite element: in-plane stretching
// (bilinear, with the shear term integrated at the centre so it does not
// lock), bending and transverse shear (Mindlin plate with the MITC4 assumed
// shear field of Bathe & Dvorkin 1985, which stays accurate for thin walls),
// and a small penalty tying the in-plane rotation of each corner to the
// rotation of the material (Hughes & Brezzi 1989). Six degrees of freedom per
// corner: three displacements and three rotations, so facets can meet at any
// angle (a box's edges, a cylinder's curvature).
//
// Modes come from a shift-and-invert Lanczos iteration on a banded Cholesky
// factor, with full reorthogonalization. The object is free in space; its six
// rigid-body motions are found and discarded.
import {ordering,bandedModes} from './banded-eigen.js';

const XI=[-1,1,1,-1],ETA=[-1,-1,1,1],GP=1/Math.sqrt(3);

function shape(xi,eta,x,y){
  const N=[0,0,0,0],dx=[0,0,0,0],dy=[0,0,0,0],dXi=[0,0,0,0],dEta=[0,0,0,0];
  let J11=0,J12=0,J21=0,J22=0;
  for(let i=0;i<4;i++){
    N[i]=.25*(1+xi*XI[i])*(1+eta*ETA[i]);dXi[i]=.25*XI[i]*(1+eta*ETA[i]);dEta[i]=.25*ETA[i]*(1+xi*XI[i]);
    J11+=dXi[i]*x[i];J12+=dXi[i]*y[i];J21+=dEta[i]*x[i];J22+=dEta[i]*y[i];
  }
  const det=J11*J22-J12*J21;
  for(let i=0;i<4;i++){dx[i]=(J22*dXi[i]-J12*dEta[i])/det;dy[i]=(-J21*dXi[i]+J11*dEta[i])/det;}
  return {N,dx,dy,dXi,dEta,J11,J12,J21,J22,det};
}
const addOuter=(K,r,s)=>{for(let a=0;a<24;a++){const ra=r[a];if(ra===0)continue;const f=ra*s;for(let b=0;b<24;b++)K[a*24+b]+=f*r[b];}};
const addOuter2=(K,r,q,s)=>{for(let a=0;a<24;a++)for(let b=0;b<24;b++)K[a*24+b]+=s*(r[a]*q[b]+q[a]*r[b]);};

// Element stiffness (24×24, local axes; per corner u,v,w,θx,θy,θz) and lumped corner masses.
export function elementMatrices(x,y,h,mat){
  const {young:E,poisson:nu,density:rho}=mat,G=E/(2*(1+nu)),Cm=E*h/(1-nu*nu),Cb=E*h**3/(12*(1-nu*nu)),Cs=5/6*(mat.coreShear??G)*h;   // coreShear: a sandwich wall (corrugated card, foam core) shears far more easily than a solid one
  const K=new Float64Array(576),mass=[0,0,0,0];
  // Covariant shear strains at the four edge midpoints.
  const tie=(xi,eta,alongXi)=>{const s=shape(xi,eta,x,y),r=new Float64Array(24),dN=alongXi?s.dXi:s.dEta,xs=alongXi?s.J11:s.J21,ys=alongXi?s.J12:s.J22;
    for(let i=0;i<4;i++){r[6*i+2]=dN[i];r[6*i+4]=xs*s.N[i];r[6*i+3]=-ys*s.N[i];}return r;};
  const eA=tie(0,-1,true),eC=tie(0,1,true),eD=tie(-1,0,false),eB=tie(1,0,false);
  for(const xi of [-GP,GP])for(const eta of [-GP,GP]){
    const s=shape(xi,eta,x,y),w=s.det;
    const ex=new Float64Array(24),ey=new Float64Array(24),kx=new Float64Array(24),ky=new Float64Array(24),kxy=new Float64Array(24),gx=new Float64Array(24),gy=new Float64Array(24);
    for(let i=0;i<4;i++){
      ex[6*i]=s.dx[i];ey[6*i+1]=s.dy[i];
      kx[6*i+4]=s.dx[i];ky[6*i+3]=-s.dy[i];kxy[6*i+4]=s.dy[i];kxy[6*i+3]=-s.dx[i];
      mass[i]+=rho*h*s.N[i]*w;
    }
    addOuter(K,ex,Cm*w);addOuter(K,ey,Cm*w);addOuter2(K,ex,ey,Cm*nu*w);
    addOuter(K,kx,Cb*w);addOuter(K,ky,Cb*w);addOuter2(K,kx,ky,Cb*nu*w);addOuter(K,kxy,Cb*(1-nu)/2*w);
    for(let a=0;a<24;a++){const exi=.5*(1-eta)*eA[a]+.5*(1+eta)*eC[a],eet=.5*(1-xi)*eD[a]+.5*(1+xi)*eB[a];
      gx[a]=(s.J22*exi-s.J12*eet)/s.det;gy[a]=(-s.J21*exi+s.J11*eet)/s.det;}
    addOuter(K,gx,Cs*w);addOuter(K,gy,Cs*w);
    // Keep the in-plane rotations of a facet's corners together, so no pattern of them is left without stiffness.
    {const hg=new Float64Array(24);for(let i=0;i<4;i++)hg[6*i+5]=s.N[i]-.25;addOuter(K,hg,.1*G*h*w);}
  }
  {const s=shape(0,0,x,y),w=4*s.det,sh=new Float64Array(24),dr=new Float64Array(24);
    for(let i=0;i<4;i++){sh[6*i]=s.dy[i];sh[6*i+1]=s.dx[i];dr[6*i+5]=s.N[i];dr[6*i+1]=-.5*s.dx[i];dr[6*i]=.5*s.dy[i];}
    addOuter(K,sh,G*h*w);addOuter(K,dr,.1*G*h*w);}
  return {K,mass};
}

// Local axes of a facet: e1, e2 in its plane, n along its normal (corner order sets the outward side).
export function facetFrame(p){
  const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],unit=a=>{const l=Math.hypot(...a);return [a[0]/l,a[1]/l,a[2]/l];};
  const n=unit(cross(sub(p[2],p[0]),sub(p[3],p[1])));let e1=[p[1][0]+p[2][0]-p[0][0]-p[3][0],p[1][1]+p[2][1]-p[0][1]-p[3][1],p[1][2]+p[2][2]-p[0][2]-p[3][2]];
  const d=dot(e1,n);e1=unit([e1[0]-d*n[0],e1[1]-d*n[1],e1[2]-d*n[2]]);const e2=cross(n,e1);
  const c=[0,1,2].map(k=>(p[0][k]+p[1][k]+p[2][k]+p[3][k])/4);
  const x=p.map(q=>dot(sub(q,c),e1)),y=p.map(q=>dot(sub(q,c),e2));
  let area=0;for(let i=0;i<4;i++){const j=(i+1)%4;area+=.5*(x[i]*y[j]-x[j]*y[i]);}
  return {R:[e1,e2,n],x,y,centre:c,normal:n,area};
}

// mesh: {nodes: flat xyz, quads: flat corner indices (4 per facet, counter-clockwise seen from outside),
// thickness: number or one per facet}. material: {young, poisson, density}.
// options: count (modes wanted), maxHz, irregularity (random ± fraction on each facet's thickness, as in
// any real object; it also separates the paired modes of a perfectly symmetric shape), seed.
export function shellModes(mesh,mat,o={}){
  const nodes=mesh.nodes,quads=mesh.quads,ne=quads.length/4,nn=nodes.length/3;
  const {order,rank}=ordering(nn,quads,4),used=order.length,n=6*used;
  let span=0;for(let e=0;e<ne;e++){let lo=1e9,hi=-1;for(let a=0;a<4;a++){const r=rank[quads[4*e+a]];lo=Math.min(lo,r);hi=Math.max(hi,r);}span=Math.max(span,hi-lo);}
  const bw=6*span+5,W=bw+1,A=new Float64Array(n*W),M=new Float64Array(n);
  let seed=o.seed??1;const rnd=()=>(seed=(seed*1664525+1013904223)>>>0)/2**32,irr=o.irregularity??.01;
  const frames=[];
  for(let e=0;e<ne;e++){
    const idx=[0,1,2,3].map(a=>quads[4*e+a]),p=idx.map(i=>[nodes[3*i],nodes[3*i+1],nodes[3*i+2]]),fr=facetFrame(p);frames.push(fr);
    const h=(typeof mesh.thickness==='number'?mesh.thickness:mesh.thickness[e])*(1+irr*(2*rnd()-1)),{K,mass}=elementMatrices(fr.x,fr.y,h,mat),R=fr.R;
    // Rotate each 3×3 block into world axes: Kg = Rᵀ Kl R.
    const T=new Float64Array(576);
    for(let a=0;a<8;a++)for(let b=0;b<8;b++){
      for(let i=0;i<3;i++)for(let j=0;j<3;j++){let s=0;for(let k=0;k<3;k++){let t=0;for(let l=0;l<3;l++)t+=K[(3*a+k)*24+3*b+l]*R[l][j];s+=R[k][i]*t;}T[(3*a+i)*24+3*b+j]=s;}}
    for(let a=0;a<4;a++){const ra=6*rank[idx[a]];for(let i=0;i<3;i++){M[ra+i]+=mass[a];M[ra+3+i]+=mass[a]*h*h/12;}
      for(let b=0;b<4;b++){const rb=6*rank[idx[b]];for(let i=0;i<6;i++)for(let j=0;j<6;j++){const gi=ra+i,gj=rb+j;if(gj<=gi)A[gi*W+gj-gi+bw]+=T[(6*a+i)*24+6*b+j];}}}
  }
  const modes=bandedModes(A,M,n,bw,o).map(({hz,x,residual})=>{const shape=new Float64Array(3*nn);for(let r=0;r<used;r++){const node=order[r];for(let k=0;k<3;k++)shape[3*node+k]=x[6*r+k];}return {hz,shape,residual};});
  const nodeMass=new Float64Array(nn);for(let r=0;r<used;r++)nodeMass[order[r]]=M[6*r];
  return {modes,frames,nodeMass,dof:n,bandwidth:bw};
}
