// Soundboard vibration modes.
//
// 'rectangle': simply supported isotropic Kirchhoff plate, analytic sine modes.
// 'guitar': Rayleigh–Ritz over the same sine basis on the bounding rectangle.
//   - Orthotropic top (classical: cedar), grain along the string (x) direction.
//   - Guitar outline: the rim outside the outline is a stiff elastic foundation
//     (penalty support), so retained low modes vanish there to good approximation.
//   - Classical bracing: two transverse bars above and below the hole, and
//     seven fan struts below the lower bar running along the grain, each a
//     beam glued on the top (stiffness and mass along a line).
//   - The bridge: a stiff, heavy rosewood strip across the lower bout, at
//     BRIDGE_U, where the string couples to the top.
//   - A circular sound hole in the upper bout has no plate material (free edge).
// Every mode is mass normalized: w(u,v) = Σ coef_k sin(mπu) sin(nπv) is the
// physical displacement (m) per unit modal coordinate (sqrt(kg)·m).

export const BOARD_SHAPES=['guitar','rectangle'];
export const BRACE_POSITIONS=[.08,.36];           // transverse bars, fractions of body length (hole spans ≈.13–.31)
export const BRIDGE_U=.64;                        // saddle line (fraction of body length from the neck end)
// Typical classical values, estimates until measured: 22 g bridge over 180 mm,
// stiffness of a ≈28 × 7 mm rosewood section; 5 × 3.5 mm spruce fan struts.
export const BRIDGE={mass:.022,length:.18,EI:50};
export const FAN={positions:[-.24,-.16,-.08,0,.08,.16,.24],from:.40,to:.92,width:.005,height:.0035};
export const HOLE_U=.22,HOLE_RADIUS=.043;         // sound hole centre (body-length fraction) and radius (m)
export const BRACE_WIDTH=.006,BRACE_HEIGHT=.012;  // m
export const RIM_FOUNDATION_HZ=25000;             // penalty support natural frequency
export const BOARD_MAX_HZ=5000;                   // retain guitar-top modes up to this frequency
export const BASIS_U=24,BASIS_V=32;               // sine terms along the length and across the width
export const QUAD_U=240;                                 // midpoint points along the length; widthwise integrals are exact

// Half-width of the body (fraction of plate half-width) at body-length fraction u.
// Smooth union (8-norm) of an upper-bout and a lower-bout ellipse, giving a
// rounded waist rather than a kink; the neck side is u = 0.
export function outlineHalfWidth(u){
  const ellipse=(center,a,b)=>{const s=(u-center)/a;return Math.abs(s)<1?b*Math.sqrt(1-s*s):0;};
  return Math.min(1,(ellipse(.24,.24,.78)**8+ellipse(.66,.34,1)**8)**(1/8));
}
// Area of the top inside the outline (m²), before the sound hole is cut.
export function outlineArea(c,count=400){
  let s=0;for(let i=0;i<count;i++)s+=outlineHalfWidth((i+.5)/count);
  return s/count*c.plateLength*c.plateWidth;
}
export function insideBoard(c,u,v){
  if(c.board!=='guitar')return u>0&&u<1&&v>0&&v<1;
  return Math.abs(2*v-1)<outlineHalfWidth(u)&&!inSoundHole(c,u,v);
}
// The guitar top has a free-edged sound hole; whether air may pass is the cover's job.
export function inSoundHole(c,u,v){
  return c.board==='guitar'&&Math.hypot((u-HOLE_U)*c.plateLength,(v-.5)*c.plateWidth)<HOLE_RADIUS;
}
export function outlinePoints(c,count=96){
  if(c.board!=='guitar')return [[0,0],[1,0],[1,1],[0,1]];
  const top=[],bottom=[];
  for(let i=0;i<=count;i++){const u=i/count,w=outlineHalfWidth(u);top.push([u,.5+w/2]);bottom.push([u,.5-w/2]);}
  return [...bottom,...top.reverse()];
}

export function orthotropicRigidities(c){
  if(c.isotropic){const t3=c.thickness**3,D=c.young*t3/(12*(1-c.poisson**2));return {D11:D,D22:D,D12:c.poisson*D,D66:c.young/(2*(1+c.poisson))*t3/12};}
  const t3=c.thickness**3,EL=c.young,ET=c.young/12,G=c.young/16,nuLT=c.poisson,nuTL=nuLT*ET/EL,den=12*(1-nuLT*nuTL);
  return {D11:EL*t3/den,D22:ET*t3/den,D12:nuLT*ET*t3/den,D66:G*t3/12};
}

export function choleskyLower(a,n){
  const l=new Float64Array(n*n);
  for(let i=0;i<n;i++)for(let j=0;j<=i;j++){
    let s=a[i*n+j];for(let k=0;k<j;k++)s-=l[i*n+k]*l[j*n+k];
    if(i===j){if(s<=0)throw new Error('Soundboard mass matrix is not positive definite.');l[i*n+i]=Math.sqrt(s);}
    else l[i*n+j]=s/l[j*n+j];
  }
  return l;
}
// Symmetric eigensolver: Householder tridiagonalization then implicit QL
// (the EISPACK tred2/tql2 pair). Returns ascending eigenvalues; V holds
// eigenvectors as columns.
export function symmetricEigen(A,n){
  const V=Float64Array.from(A),d=new Float64Array(n),e=new Float64Array(n),at=(i,j)=>i*n+j;
  for(let j=0;j<n;j++)d[j]=V[at(n-1,j)];
  for(let i=n-1;i>0;i--){
    let scale=0,h=0;for(let k=0;k<i;k++)scale+=Math.abs(d[k]);
    if(scale===0){e[i]=d[i-1];for(let j=0;j<i;j++){d[j]=V[at(i-1,j)];V[at(i,j)]=0;V[at(j,i)]=0;}}
    else{
      for(let k=0;k<i;k++){d[k]/=scale;h+=d[k]*d[k];}
      let f=d[i-1],g=Math.sqrt(h);if(f>0)g=-g;e[i]=scale*g;h-=f*g;d[i-1]=f-g;for(let j=0;j<i;j++)e[j]=0;
      for(let j=0;j<i;j++){f=d[j];V[at(j,i)]=f;g=e[j]+V[at(j,j)]*f;for(let k=j+1;k<=i-1;k++){g+=V[at(k,j)]*d[k];e[k]+=V[at(k,j)]*f;}e[j]=g;}
      f=0;for(let j=0;j<i;j++){e[j]/=h;f+=e[j]*d[j];}
      const hh=f/(h+h);for(let j=0;j<i;j++)e[j]-=hh*d[j];
      for(let j=0;j<i;j++){f=d[j];g=e[j];for(let k=j;k<=i-1;k++)V[at(k,j)]-=f*e[k]+g*d[k];d[j]=V[at(i-1,j)];V[at(i,j)]=0;}
    }
    d[i]=h;
  }
  for(let i=0;i<n-1;i++){
    V[at(n-1,i)]=V[at(i,i)];V[at(i,i)]=1;const h=d[i+1];
    if(h!==0){for(let k=0;k<=i;k++)d[k]=V[at(k,i+1)]/h;for(let j=0;j<=i;j++){let g=0;for(let k=0;k<=i;k++)g+=V[at(k,i+1)]*V[at(k,j)];for(let k=0;k<=i;k++)V[at(k,j)]-=g*d[k];}}
    for(let k=0;k<=i;k++)V[at(k,i+1)]=0;
  }
  for(let j=0;j<n;j++){d[j]=V[at(n-1,j)];V[at(n-1,j)]=0;}
  V[at(n-1,n-1)]=1;e[0]=0;
  for(let i=1;i<n;i++)e[i-1]=e[i];e[n-1]=0;
  let f=0,tst1=0;const eps=2**-52;
  for(let l=0;l<n;l++){
    tst1=Math.max(tst1,Math.abs(d[l])+Math.abs(e[l]));let m=l;while(m<n&&Math.abs(e[m])>eps*tst1)m++;
    if(m>l){
      let iter=0;
      do{
        if(++iter>60)throw new Error('Soundboard eigenmode calculation did not converge.');
        let g=d[l],p=(d[l+1]-g)/(2*e[l]),r=Math.hypot(p,1);if(p<0)r=-r;
        d[l]=e[l]/(p+r);d[l+1]=e[l]*(p+r);const dl1=d[l+1];let h=g-d[l];for(let i=l+2;i<n;i++)d[i]-=h;f+=h;
        p=d[m];let c=1,c2=c,c3=c,el1=e[l+1],s=0,s2=0;
        for(let i=m-1;i>=l;i--){
          c3=c2;c2=c;s2=s;g=c*e[i];h=c*p;r=Math.hypot(p,e[i]);e[i+1]=s*r;s=e[i]/r;c=p/r;p=c*d[i]-s*g;d[i+1]=h+s*(c*g+s*d[i]);
          for(let k=0;k<n;k++){h=V[at(k,i+1)];V[at(k,i+1)]=s*V[at(k,i)]+c*h;V[at(k,i)]=c*V[at(k,i)]-s*h;}
        }
        p=-s*s2*c3*el1*e[l]/dl1;e[l]=s*p;d[l]=c*p;
      }while(Math.abs(e[l])>eps*tst1);
    }
    d[l]+=f;e[l]=0;
  }
  const order=Array.from({length:n},(_,i)=>i).sort((a,b)=>d[a]-d[b]);
  return order.map(j=>({value:d[j],vector:Float64Array.from({length:n},(_,i)=>V[at(i,j)])}));
}

function rectangleModes(c){
  const N=c.plateModes,mass=c.plateMass??c.plateDensity*c.thickness*c.plateLength*c.plateWidth/4,modes=[];
  for(let m=1;m<=N;m++)for(let n=1;n<=N;n++){
    const omega=Math.PI**2*Math.sqrt(c.rigidity/(c.plateDensity*c.thickness))*((m/c.plateLength)**2+(n/c.plateWidth)**2);
    const coef=new Float64Array(N*N);coef[(m-1)*N+n-1]=1/Math.sqrt(mass);
    modes.push({omega2:omega**2,coef,m,n});
  }
  return {basisU:N,basisV:N,modes};
}

// Widthwise sets at body-length fraction u, as lists of [v0,v1] intervals.
export function widthIntervals(c,u){
  const w=outlineHalfWidth(u),a=.5-w/2,b=.5+w/2,du=(u-HOLE_U)*c.plateLength;
  const chord=c.panel!=='back'&&Math.abs(du)<HOLE_RADIUS?Math.sqrt(HOLE_RADIUS**2-du*du)/c.plateWidth:0;
  const inside=w<=0?[]:chord>0?[[a,.5-chord],[.5+chord,b]]:[[a,b]];
  const outside=w<=0?[[0,1]]:[[0,a],[b,1]];
  return {inside,outside};
}
// F[k] = ∫ cos(kπv) dv over the intervals, k = 0..kmax (exact).
export function cosineMoments(intervals,kmax,out){
  out.fill(0);
  for(const [a,b] of intervals){if(b<=a)continue;out[0]+=b-a;for(let k=1;k<=kmax;k++)out[k]+=(Math.sin(k*Math.PI*b)-Math.sin(k*Math.PI*a))/(k*Math.PI);}
  return out;
}

// Rayleigh–Ritz with widthwise integrals done exactly per lengthwise point and
// the outline's left–right symmetry splitting the basis into odd/even blocks.
function guitarModes(c){
  const Nm=c.basisU??BASIS_U,Nq=c.basisV??BASIS_V,Lx=c.plateLength,Ly=c.plateWidth,rho=c.plateDensity,h=c.thickness;
  const {D11,D22,D12,D66}=orthotropicRigidities(c);
  const foundation=rho*h*(2*Math.PI*RIM_FOUNDATION_HZ)**2;
  const braceI=BRACE_WIDTH*BRACE_HEIGHT**3/12+BRACE_WIDTH*BRACE_HEIGHT*((BRACE_HEIGHT+h)/2)**2;
  const braceEI=c.young*braceI,braceMass=rho*BRACE_WIDTH*BRACE_HEIGHT;
  const kx=Float64Array.from({length:Nm},(_,m)=>(m+1)*Math.PI/Lx),ky=Float64Array.from({length:Nq},(_,q)=>(q+1)*Math.PI/Ly);
  const kmax=2*Nq,Fi=new Float64Array(kmax+1),Fo=new Float64Array(kmax+1),Fa=new Float64Array(kmax+1);
  const blocks=[0,1].map(parity=>{const qs=[];for(let q=parity;q<Nq;q+=2)qs.push(q);const n=Nm*qs.length;return {qs,n,K:new Float64Array(n*n),M:new Float64Array(n*n)};});
  const su=new Float64Array(Nm),cu=new Float64Array(Nm);
  // Adds w·[plate, foundation, mass, brace] contributions at one lengthwise point.
  function addPoint(u,weight,{plate,braceLine,span}){
    for(let m=0;m<Nm;m++){su[m]=Math.sin((m+1)*Math.PI*u);cu[m]=Math.cos((m+1)*Math.PI*u);}
    const {inside,outside}=widthIntervals(c,u);
    cosineMoments(span?[span]:inside,kmax,Fi);cosineMoments(outside,kmax,Fo);for(let k=0;k<=kmax;k++)Fa[k]=Fi[k]+Fo[k];
    const SS=(F,q,r)=>.5*(F[Math.abs(q-r)]-F[q+r+2]),CC=(F,q,r)=>.5*(F[Math.abs(q-r)]+F[q+r+2]);
    for(const B of blocks){
      const nq=B.qs.length,n=B.n;
      for(let qi=0;qi<nq;qi++)for(let ri=qi;ri<nq;ri++){
        const q=B.qs[qi],r=B.qs[ri];
        const ssI=SS(Fi,q,r),ccI=CC(Fi,q,r),ssO=SS(Fo,q,r),ssA=SS(Fa,q,r);
        const kq2=ky[q]*ky[q],kr2=ky[r]*ky[r];
        for(let m=0;m<Nm;m++)for(let mm=0;mm<Nm;mm++){
          const row=m*nq+qi,col=mm*nq+ri;if(ri===qi&&mm<m)continue;
          const A=su[m]*su[mm];let k,ms;
          if(plate){
            const km2=kx[m]*kx[m],kn2=kx[mm]*kx[mm];
            k=A*(ssI*(D11*km2*kn2+D22*kq2*kr2+D12*(km2*kr2+kq2*kn2))+foundation*ssO)+cu[m]*cu[mm]*ccI*4*D66*kx[m]*kx[mm]*ky[q]*ky[r];
            ms=A*rho*h*ssA;
          }else{k=A*braceLine.EI*kq2*kr2*ssI;ms=A*braceLine.mass*ssI;}
          k*=weight;ms*=weight;
          B.K[row*n+col]+=k;B.M[row*n+col]+=ms;
          if(row!==col){B.K[col*n+row]+=k;B.M[col*n+row]+=ms;}
        }
      }
    }
  }
  for(let i=0;i<QUAD_U;i++)addPoint((i+.5)/QUAD_U,Lx*Ly/QUAD_U,{plate:true});
  for(const u of (c.unbraced&&c.panel!=='back')?[]:c.braces??BRACE_POSITIONS)addPoint(u,Ly,{plate:false,braceLine:{EI:braceEI,mass:braceMass}});
  if(c.panel!=='back'){
    const half=BRIDGE.length/(2*Ly);
    addPoint(BRIDGE_U,Ly,{plate:false,braceLine:{EI:BRIDGE.EI,mass:BRIDGE.mass/BRIDGE.length},span:[.5-half,.5+half]});
    if(!c.unbraced){
    // Fan struts run along x: EI ∫ w_xx² dx and λ ∫ w² dx on lines v = vₛ.
    const I=FAN.width*FAN.height**3/12+FAN.width*FAN.height*((FAN.height+h)/2)**2,EI=c.young*I,lambda=rho*FAN.width*FAN.height;
    const Suu=(m,mm)=>{const a=FAN.from,b=FAN.to,f=(k,x)=>k===0?x:Math.sin(k*Math.PI*x)/(k*Math.PI);return .5*((f(m-mm,b)-f(m-mm,a))-(f(m+mm+2,b)-f(m+mm+2,a)));};
    for(const B of blocks){
      const nq=B.qs.length,n=B.n;
      for(let qi=0;qi<nq;qi++)for(let ri=0;ri<nq;ri++){
        const q=B.qs[qi],r=B.qs[ri];let sv=0;
        for(const dv of FAN.positions){const v=.5+dv;sv+=Math.sin((q+1)*Math.PI*v)*Math.sin((r+1)*Math.PI*v);}
        if(Math.abs(sv)<1e-14)continue;
        for(let m=0;m<Nm;m++)for(let mm=0;mm<Nm;mm++){
          const S=Suu(m,mm)*sv*Lx;if(!S)continue;
          B.K[(m*nq+qi)*n+mm*nq+ri]+=EI*kx[m]*kx[m]*kx[mm]*kx[mm]*S;
          B.M[(m*nq+qi)*n+mm*nq+ri]+=lambda*S;
        }
      }
    }
    }
  }
  const omegaMax=2*Math.PI*(c.maxHz??BOARD_MAX_HZ),modes=[];
  for(const B of blocks){
    const n=B.n,L=choleskyLower(B.M,n),Y=new Float64Array(n*n),A=new Float64Array(n*n);
    for(let col=0;col<n;col++)for(let i=0;i<n;i++){let s=B.K[i*n+col];for(let k=0;k<i;k++)s-=L[i*n+k]*Y[k*n+col];Y[i*n+col]=s/L[i*n+i];}
    for(let row=0;row<n;row++)for(let i=0;i<n;i++){let s=Y[row*n+i];for(let k=0;k<i;k++)s-=L[i*n+k]*A[row*n+k];A[row*n+i]=s/L[i*n+i];}
    for(let i=0;i<n;i++)for(let j=0;j<i;j++){const s=.5*(A[i*n+j]+A[j*n+i]);A[i*n+j]=A[j*n+i]=s;}
    for(const e of symmetricEigen(A,n)){
      if(e.value>omegaMax**2)break;
      const local=new Float64Array(n);
      for(let i=n-1;i>=0;i--){let s=e.vector[i];for(let k=i+1;k<n;k++)s-=L[k*n+i]*local[k];local[i]=s/L[i*n+i];}
      const coef=new Float64Array(Nm*Nq);
      for(let m=0;m<Nm;m++)B.qs.forEach((q,qi)=>{coef[m*Nq+q]=local[m*B.qs.length+qi];});
      modes.push({omega2:e.value,coef,symmetric:B.qs[0]===0});
    }
  }
  modes.sort((a,b)=>a.omega2-b.omega2);
  // Sign convention: positive at the bridge, or positive bridge slope for antisymmetric modes.
  for(const mode of modes){const v=evaluate(mode.coef,Nm,Nq,BRIDGE_U,.5),s=slopeV(mode.coef,Nm,Nq,BRIDGE_U,.5);if((mode.symmetric?v:s)<0)mode.coef.forEach((x,i)=>mode.coef[i]=-x);}
  return {basisU:Nm,basisV:Nq,modes};
}

function evaluate(coef,Nm,Nq,u,v){
  let s=0;const sv=new Float64Array(Nq);for(let q=0;q<Nq;q++)sv[q]=Math.sin((q+1)*Math.PI*v);
  for(let m=0;m<Nm;m++){const a=Math.sin((m+1)*Math.PI*u);if(a===0)continue;let t=0;for(let q=0;q<Nq;q++)t+=coef[m*Nq+q]*sv[q];s+=a*t;}
  return s;
}
// ∂w/∂v (per unit v); divide by plate width for a physical slope.
function slopeV(coef,Nm,Nq,u,v){
  let s=0;
  for(let m=0;m<Nm;m++){const a=Math.sin((m+1)*Math.PI*u);if(a===0)continue;let t=0;for(let q=0;q<Nq;q++)t+=coef[m*Nq+q]*(q+1)*Math.PI*Math.cos((q+1)*Math.PI*v);s+=a*t;}
  return s;
}

const cache=new Map();
export function boardModes(c){
  const key=[c.panel,c.board,c.plateModes,c.plateLength,c.plateWidth,c.thickness,c.young,c.poisson,c.plateDensity,c.plateMass,!!c.isotropic,!!c.unbraced].join(':');
  if(cache.has(key))return cache.get(key);
  const result=c.board==='guitar'?guitarModes(c):rectangleModes(c);
  // Area integrals over the vibrating region drive the cavity volume change.
  result.modes.forEach(mode=>{
    if(c.board!=='guitar'){const N=result.basisU,m=mode.m,n=mode.n;mode.area=c.plateLength*c.plateWidth*(1-(-1)**m)*(1-(-1)**n)/(m*n*Math.PI**2)*mode.coef[(m-1)*N+n-1];return;}
    // Exact widthwise ∫ sin(qπv) over the inside intervals, midpoint lengthwise.
    let s=0;const Nm=result.basisU,Nq=result.basisV;
    for(let i=0;i<QUAD_U;i++){
      const u=(i+.5)/QUAD_U,{inside}=widthIntervals(c,u);
      for(let q=0;q<Nq;q++){let iv=0;for(const [a,b] of inside)iv+=(Math.cos((q+1)*Math.PI*a)-Math.cos((q+1)*Math.PI*b))/((q+1)*Math.PI);if(!iv)continue;for(let m=0;m<Nm;m++)s+=mode.coef[m*Nq+q]*Math.sin((m+1)*Math.PI*u)*iv;}
    }
    mode.area=s*c.plateLength*c.plateWidth/QUAD_U;
  });
  cache.set(key,result);if(cache.size>8)cache.delete(cache.keys().next().value);
  return result;
}
// The back: a flat mahogany plate with the same outline, four ladder braces and
// no hole. Its displacement is measured outward (away from the cavity), so
// like the top a positive area enlarges the cavity. Only the low modes matter
// here: the back is driven by cavity pressure, which is uniform in this model.
export const BACK={thickness:.0025,young:10e9,density:550,braces:[.2,.42,.62,.84],maxHz:1500,basisU:16,basisV:20};
export function backPanel(c){const m=c.backMaterial??{young:BACK.young,density:BACK.density};return {...c,panel:'back',thickness:m.thickness??BACK.thickness,young:m.young,plateDensity:m.density,isotropic:!!m.isotropic,braces:m.unbraced?[]:BACK.braces,maxHz:BACK.maxHz,basisU:BACK.basisU,basisV:BACK.basisV};}
export function backModes(c){return c.board==='guitar'&&c.cavity!=='none'?boardModes(backPanel(c)).modes:[];}
// Mass-normalized displacement of every board mode at (u,v). Zero on the rigid rim.
// Shape values are cached per board and point: display meshes and radiators
// ask for the same points every frame.
const shapeCache=new WeakMap();
function cachedShapes(c,u,v){
  const board=boardModes(c);let points=shapeCache.get(board);if(!points)shapeCache.set(board,points=new Map());
  const key=u+','+v;let values=points.get(key);
  if(!values){
    values=new Float64Array(board.modes.length);
    if(insideBoard(c,u,v))board.modes.forEach((mode,i)=>{values[i]=evaluate(mode.coef,board.basisU,board.basisV,u,v);});
    if(points.size>20000)points.clear();
    points.set(key,values);
  }
  return values;
}
export function boardShapes(c,u,v,out=new Float64Array(boardModes(c).modes.length)){
  out.set(cachedShapes(c,u,v));return out;
}
// Raw expansion value (no rim mask), for independent checks.
export function boardModeValue(c,mode,u,v){const {basisU,basisV}=boardModes(c);return evaluate(mode.coef,basisU,basisV,u,v);}
// Physical widthwise slope ∂w/∂y (1/m per modal unit) of every mode at (u,v).
export function boardSlopesY(c,u,v){
  const {basisU,basisV,modes}=boardModes(c);
  return Float64Array.from(modes,mode=>slopeV(mode.coef,basisU,basisV,u,v)/c.plateWidth);
}
export function boardDisplacement(c,q,u,v){
  if(!insideBoard(c,u,v))return 0;
  const shapes=cachedShapes(c,u,v),offset=c.boardOffset??c.stringModes;let s=0;
  for(let i=0;i<shapes.length;i++){const x=q[offset+i];if(x)s+=x*shapes[i];}
  return s;
}
