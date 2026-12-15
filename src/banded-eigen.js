// Lowest vibration modes of a free object from its banded stiffness matrix and lumped (diagonal) mass:
// node ordering to keep the band narrow, banded Cholesky, and shift-invert Lanczos.
import {symmetricEigen} from './plate-modes.js';

// Reverse Cuthill–McKee node ordering. conn: flat node indices, `per` nodes per element.
export function ordering(nn,conn,per){
  const adj=Array.from({length:nn},()=>new Set());
  for(let e=0;e<conn.length;e+=per)for(let a=0;a<per;a++)for(let b=0;b<per;b++)if(a!==b)adj[conn[e+a]].add(conn[e+b]);
  const deg=adj.map(s=>s.size),bfs=start=>{const level=new Int32Array(nn).fill(-1),q=[start];level[start]=0;for(let i=0;i<q.length;i++)for(const v of adj[q[i]])if(level[v]<0){level[v]=level[q[i]]+1;q.push(v);}return q;};
  const order=[],seen=new Uint8Array(nn);
  for(let s0=0;s0<nn;s0++){if(seen[s0]||deg[s0]===0)continue;
    let start=s0;for(let k=0;k<3;k++){const q=bfs(start);start=q[q.length-1];}
    const q=[start];seen[start]=1;
    for(let i=0;i<q.length;i++){const nb=[...adj[q[i]]].filter(v=>!seen[v]).sort((a,b)=>deg[a]-deg[b]);for(const v of nb){seen[v]=1;q.push(v);}}
    order.push(...q);}
  order.reverse();const rank=new Int32Array(nn).fill(-1);order.forEach((v,i)=>rank[v]=i);return {order,rank};
}

// A: the lower band of the stiffness matrix, row i holding K[i][i-bw..i] in A[i*(bw+1)..]; it is overwritten.
// M: diagonal mass. options: count, maxHz, minHz (rigid-body motions below it are dropped), shiftHz, steps.
// Returns [{hz, x (mass-normalised), residual}] from the lowest up.
export function bandedModes(A,M,n,bw,o={}){
  const W=bw+1;
  // Shift so the free object's stiffness can be factored: (K + σM) x = (λ + σ) M x.
  const sigma=(2*Math.PI*(o.shiftHz??30))**2;for(let i=0;i<n;i++)A[i*W+bw]+=sigma*M[i];
  // Banded Cholesky, in place (row i holds L[i][i-bw..i]).
  for(let i=0;i<n;i++){const ri=i*W+bw-i,j0=Math.max(0,i-bw);
    for(let j=j0;j<=i;j++){const rj=j*W+bw-j,k0=Math.max(j0,j-bw);let s=A[ri+j];for(let k=k0;k<j;k++)s-=A[ri+k]*A[rj+k];
      if(j===i){if(s<=0)throw new Error('Stiffness is not positive definite (degenerate mesh?).');A[ri+i]=Math.sqrt(s);}else A[ri+j]=s/A[rj+j];}}
  const solve=b=>{for(let i=0;i<n;i++){const ri=i*W+bw-i;let s=b[i];for(let k=Math.max(0,i-bw);k<i;k++)s-=A[ri+k]*b[k];b[i]=s/A[ri+i];}
    for(let i=n-1;i>=0;i--){const v=b[i]/=A[i*W+bw];const ri=i*W+bw-i;for(let k=Math.max(0,i-bw);k<i;k++)b[k]-=A[ri+k]*v;}return b;};
  // Lanczos on (K+σM)⁻¹M in the M inner product, with full reorthogonalisation.
  let seed=o.seed??1;const rnd=()=>(seed=(seed*1664525+1013904223)>>>0)/2**32;
  const want=(o.count??100)+6,steps=Math.min(n,o.steps??Math.round(2.2*want+40)),V=[],al=[],be=[];
  let v=new Float64Array(n);for(let i=0;i<n;i++)v[i]=rnd()-.5;
  const mdot=(a,b)=>{let s=0;for(let i=0;i<n;i++)s+=a[i]*M[i]*b[i];return s;};
  {const s=1/Math.sqrt(mdot(v,v));for(let i=0;i<n;i++)v[i]*=s;}
  let m=0;
  for(let j=0;j<steps;j++){V.push(v);m++;
    const w=new Float64Array(n);for(let i=0;i<n;i++)w[i]=M[i]*v[i];solve(w);
    al.push(mdot(w,v));
    for(let pass=0;pass<2;pass++)for(let k=V.length-1;k>=0;k--){const c=mdot(w,V[k]),vk=V[k];for(let i=0;i<n;i++)w[i]-=c*vk[i];}
    const b=Math.sqrt(mdot(w,w));be.push(b);if(b<1e-14*Math.abs(al[0]))break;
    for(let i=0;i<n;i++)w[i]/=b;v=w;}
  const Tm=new Float64Array(m*m);for(let j=0;j<m;j++){Tm[j*m+j]=al[j];if(j+1<m){Tm[j*m+j+1]=be[j];Tm[(j+1)*m+j]=be[j];}}
  const eig=symmetricEigen(Tm,m).reverse(),modes=[],maxHz=o.maxHz??Infinity;
  for(const {value,vector} of eig){
    if(value<=0)continue;const lam=1/value-sigma,hz=Math.sqrt(Math.max(0,lam))/(2*Math.PI),residual=Math.abs(be[m-1]*vector[m-1])/value;
    if(hz<(o.minHz??8))continue;                 // rigid-body motions
    if(hz>maxHz||modes.length>=(o.count??100))break;
    if(residual>1e-5)continue;                    // not converged; would be a ghost
    const x=new Float64Array(n);for(let j=0;j<m;j++){const s=vector[j],vj=V[j];if(s!==0)for(let i=0;i<n;i++)x[i]+=s*vj[i];}
    modes.push({hz,x,residual});
  }
  return modes;
}
