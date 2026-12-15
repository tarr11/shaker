import {outlineArea,widthIntervals,cosineMoments,choleskyLower,symmetricEigen,boardModes,backPanel,QUAD_U} from './plate-modes.js';
import {CAVITY_DEPTH,cavityGas} from './cavity-model.js';
// Standing waves of the air inside the guitar body.
//
// The body is shallow (CAVITY_DEPTH) compared with its length and width, so
// below ≈1.7 kHz the pressure does not vary through the depth and the cavity
// modes are those of a 2D region with the body outline and rigid (Neumann)
// walls. They come from Rayleigh–Ritz over cos(aπu)·cos(bπv) on the bounding
// rectangle; the Neumann condition is natural, so this basis needs no edge
// constraint. Integrals across the width are exact, midpoint along the length.
//
// Each mode ψ_k (mean square 1 over the outline) is a spring between the wall
// motion it sees, W_k = ∫ψ_k w_out dA (top and back, outward), and an air
// coordinate ξ_k:
//   potential ½K(W_k − ξ_k)², K = ρc²/V, air mass K/ω_k².
// With rigid walls ξ_k oscillates at ω_k; with ψ = 1 and ω = 0 this is the
// lumped cavity spring already used for the uniform pressure. In mass-
// normalized form η = ξω/√K the jump is W_k − (ω/√K)η.
//
// The sound hole is treated as rigid wall for these modes (it is small next
// to their wavelengths), and their pressure is not radiated through the hole.
export const AIR_MODE={basisU:14,basisV:10,maxHz:1500,q:60,prune:1e-4};
// Keep modes below 1.5 kHz and below 90% of the first standing wave through the
// depth (c/2d: ≈1.7 kHz in air, ≈680 Hz in SF6), where the 2D assumption holds.
export function airMaxHz(c){return Math.min(c.airMaxHz??AIR_MODE.maxHz,.9*cavityGas(c).speed/(2*CAVITY_DEPTH));}
const cache=new Map();
export function airModes(c){
  if(c.board!=='guitar'||c.cavity==='none'||c.airModes===false)return {modes:[],stiffness:0};
  const key=[c.cavityGas,c.bodyMaterial,c.plateLength,c.plateWidth,c.plateModes,c.thickness,c.young,c.poisson,c.plateDensity,c.plateMass,c.airMaxHz??AIR_MODE.maxHz].join(':');
  if(cache.has(key))return cache.get(key);
  const Na=AIR_MODE.basisU,Nb=AIR_MODE.basisV,n=Na*Nb,Lx=c.plateLength,Ly=c.plateWidth;
  const M=new Float64Array(n*n),K=new Float64Array(n*n),F=new Float64Array(2*Nb+1),back=backPanel(c);
  const ca=new Float64Array(Na),sa=new Float64Array(Na);
  for(let i=0;i<QUAD_U;i++){
    const u=(i+.5)/QUAD_U,w=1/QUAD_U;
    // The air fills the whole outline, under the hole too: use the back's intervals.
    cosineMoments(widthIntervals(back,u).inside,2*Nb,F);
    for(let a=0;a<Na;a++){ca[a]=Math.cos(a*Math.PI*u);sa[a]=Math.sin(a*Math.PI*u);}
    for(let b=0;b<Nb;b++)for(let d=0;d<Nb;d++){
      const cc=.5*(F[Math.abs(b-d)]+F[b+d]),ss=.5*(F[Math.abs(b-d)]-F[b+d]);
      for(let a=0;a<Na;a++)for(let e=0;e<Na;e++){
        const row=a*Nb+b,col=e*Nb+d;
        M[row*n+col]+=w*ca[a]*ca[e]*cc;
        K[row*n+col]+=w*(a*e*Math.PI**2/(Lx*Lx)*sa[a]*sa[e]*cc+b*d*Math.PI**2/(Ly*Ly)*ca[a]*ca[e]*ss);
      }
    }
  }
  const L=choleskyLower(M,n),Y=new Float64Array(n*n),A=new Float64Array(n*n);
  for(let col=0;col<n;col++)for(let i=0;i<n;i++){let s=K[i*n+col];for(let k=0;k<i;k++)s-=L[i*n+k]*Y[k*n+col];Y[i*n+col]=s/L[i*n+i];}
  for(let row=0;row<n;row++)for(let i=0;i<n;i++){let s=Y[row*n+i];for(let k=0;k<i;k++)s-=L[i*n+k]*A[row*n+k];A[row*n+i]=s/L[i*n+i];}
  for(let i=0;i<n;i++)for(let j=0;j<i;j++){const s=.5*(A[i*n+j]+A[j*n+i]);A[i*n+j]=A[j*n+i]=s;}
  // Ritz vectors have ∫ψ² du dv = 1; scale to mean square 1 over the outline.
  const gas=cavityGas(c),fraction=outlineArea(c)/(Lx*Ly),kmax=2*Math.PI*airMaxHz(c)/gas.speed,modes=[];
  for(const e of symmetricEigen(A,n)){
    if(e.value>kmax**2)break;
    if(e.value<1)continue; // the uniform mode is the lumped cavity spring
    const coef=new Float64Array(n);
    for(let i=n-1;i>=0;i--){let s=e.vector[i];for(let k=i+1;k<n;k++)s-=L[k*n+i]*coef[k];coef[i]=s/L[i*n+i];}
    coef.forEach((x,i)=>coef[i]=x*Math.sqrt(fraction));
    modes.push({omega2:gas.speed**2*e.value,coef});
  }
  const result={basisU:Na,basisV:Nb,modes,stiffness:gas.density*gas.speed**2/(outlineArea(c)*CAVITY_DEPTH)};
  // Wall coupling ∫ψ_k φ_i dA for every top and back mode.
  for(const mode of modes){
    mode.top=wallCoupling(c,mode,Na,Nb);mode.back=wallCoupling(back,mode,Na,Nb);
    // Keep the largest couplings holding 99.99% of Σc² (about half of them); the
    // rest are tiny and only cost time. The pruned model is still exactly
    // energy conserving, just with a 1%-different coupling vector.
    const all=[...mode.top,...mode.back].map(x=>x*x).sort((a,b)=>b-a),total=all.reduce((s,x)=>s+x,0);
    let kept=0,floor=0;for(const x of all){if(kept>=(1-AIR_MODE.prune)*total)break;kept+=x;floor=x;}
    for(const panel of [mode.top,mode.back])panel.forEach((x,i)=>{if(x*x<floor)panel[i]=0;});
  }
  cache.set(key,result);if(cache.size>4)cache.delete(cache.keys().next().value);
  return result;
}
// ∫_panel ψ φ_i dA. φ = Σ coef[m,q] sin((m+1)πu) sin((q+1)πv); ψ = Σ b[a,b] cos(aπu) cos(bπv).
function wallCoupling(panel,air,Na,Nb){
  const {basisU:Nm,basisV:Nq,modes}=boardModes(panel),out=new Float64Array(modes.length);
  const S=new Float64Array(Nq*Nb),T=new Float64Array(Nq),B=new Float64Array(Nb),sm=new Float64Array(Nm);
  const sine=(k,a,b)=>k===0?0:(Math.cos(k*Math.PI*a)-Math.cos(k*Math.PI*b))/(k*Math.PI);
  for(let i=0;i<QUAD_U;i++){
    const u=(i+.5)/QUAD_U,{inside}=widthIntervals(panel,u);if(!inside.length)continue;
    // ∫ sin((q+1)πv) cos(bπv) dv over the wood.
    S.fill(0);for(const [a,b] of inside)for(let q=0;q<Nq;q++)for(let d=0;d<Nb;d++)S[q*Nb+d]+=.5*(sine(q+1+d,a,b)+sine(q+1-d,a,b));
    B.fill(0);for(let a=0;a<Na;a++){const ca=Math.cos(a*Math.PI*u);for(let d=0;d<Nb;d++)B[d]+=air.coef[a*Nb+d]*ca;}
    T.fill(0);for(let q=0;q<Nq;q++)for(let d=0;d<Nb;d++)T[q]+=S[q*Nb+d]*B[d];
    for(let m=0;m<Nm;m++)sm[m]=Math.sin((m+1)*Math.PI*u);
    modes.forEach((mode,j)=>{let s=0;for(let m=0;m<Nm;m++){if(!sm[m])continue;let t=0;for(let q=0;q<Nq;q++)t+=mode.coef[m*Nq+q]*T[q];s+=sm[m]*t;}out[j]+=s;});
  }
  const scale=panel.plateLength*panel.plateWidth/QUAD_U;out.forEach((x,j)=>out[j]=x*scale);
  return out;
}
