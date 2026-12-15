import {excitationDrive,excitationProfile,coupledConfig,modeProperties,coupledAnalysis,couplingCoreN} from './coupled-physics.js';
// CPU version of the coupled solver, in double precision. Same scheme as the
// WGSL kernel: implicit midpoint with a rank-3 Woodbury solve for the vertical
// bridge (g), saddle rocking (r) and cavity (h) springs. Outputs and frames have
// the same layout, so either engine can feed the views.
export async function runCoupledCpu(options={},onProgress=()=>{}){
  const cfg=coupledConfig(options),modes=modeProperties(cfg),n=cfg.modes,start=performance.now();
  const dt=cfg.dt,S=cfg.substeps,top0=cfg.boardOffset,top1=cfg.boardOffset+cfg.plateCount,air0=cfg.airOffset,air1=cfg.airOffset+cfg.airCount;
  const neck=cfg.airCavity.open?modes.at(-1).h:0,last=n-1;
  const w2=Float64Array.from(modes,m=>m.omega2),gam=Float64Array.from(modes,m=>m.gamma),pick=Float64Array.from(modes,m=>m.pickup),load=excitationDrive(cfg,modes),area=Float64Array.from(modes,m=>m.back?m.h:0);
  const d=Float64Array.from(modes,m=>1/(1+dt*m.gamma+.25*dt*dt*m.omega2));
  // Springs as sparse lists: 0 bridge (g), 1 saddle (r), 2 uniform cavity (h), then air standing waves.
  const {vectors,stiffness,kinds}=modes.couplings,R=vectors.length,bridgeKind=kinds.map(k=>k==='bridge');
  // Modes [p0,p1) are the top and back panels, which feel every spring: a
  // dense row of R coefficients each. Every other mode (string, air
  // coordinate, air plug) feels at most one spring: index sk, coefficient sx.
  const p0=cfg.boardOffset,p1=cfg.airOffset,P=p1-p0,X=new Float64Array(P*R),sk=new Int32Array(n).fill(-1),sx=new Float64Array(n);
  for(let i=0;i<n;i++)for(let k=0;k<R;k++){const x=vectors[k][i];if(!x)continue;if(i>=p0&&i<p1)X[(i-p0)*R+k]=x;else{if(sk[i]>=0)throw new Error('A non-panel mode feels two springs.');sk[i]=k;sx[i]=x;}}
  const core=couplingCoreN(vectors,d,stiffness.map(k=>.25*dt*dt*k)),w=stiffness.map(k=>.5*dt*Math.sqrt(k));
  const C=new Float64Array(R*R),G=new Float64Array(R*R),K=Float64Array.from(stiffness);
  // G = Xᵀ D X: lets the spring stretches J = X q and rates V = X v update in closed form.
  for(let a=0;a<R;a++)for(let b=0;b<R;b++){C[a*R+b]=w[a]*core[a][b]*w[b];let s=0;for(let i=0;i<n;i++)s+=vectors[a][i]*d[i]*vectors[b][i];G[a*R+b]=s;}
  const q=Float64Array.from(modes,m=>m.initial),v=new Float64Array(n),rhs=new Float64Array(n),f=new Float64Array(n);
  const J=new Float64Array(R),V=new Float64Array(R),F=new Float64Array(R),T=new Float64Array(R),cc=new Float64Array(R);
  const sync=()=>{J.fill(0);V.fill(0);for(let i=0;i<n;i++){if(i>=p0&&i<p1){const o=(i-p0)*R;for(let k=0;k<R;k++){J[k]+=X[o+k]*q[i];V[k]+=X[o+k]*v[i];}}else if(sk[i]>=0){J[sk[i]]+=sx[i]*q[i];V[sk[i]]+=sx[i]*v[i];}}};
  const frameEvery=4*Math.max(1,Math.ceil(cfg.duration)),frameCount=Math.ceil(cfg.samples/frameEvery),frames=new Float32Array(frameCount*n),plateAcceleration=new Float32Array(cfg.samples*cfg.plateCount);
  const names=['displacement','boardDisplacement','bridgeForce','stringEnergy','plateEnergy','bridgeEnergy','energy','dissipated','cavityPressure','holeFlow','holeAcceleration','cavityEnergy','backVolumeAcceleration'];
  const out=Object.fromEntries(names.map(k=>[k,new Float32Array(cfg.samples)]));
  let loss=0;
  sync();
  for(let sample=0;sample<cfg.samples;sample++){
    let es=0,ep=0,ec=0,pickup=0,board=0;
    for(let i=0;i<n;i++){const e=.5*(v[i]*v[i]+w2[i]*q[i]*q[i]);if(i<top0)es+=e;else if((neck&&i===last)||(i>=air0&&i<air1))ec+=e;else{ep+=e;if(i<top1)board-=vectors[0][i]*q[i];}pickup+=pick[i]*q[i];}
    const force=stiffness[0]*J[0],pressure=-stiffness[2]*J[2];let eb=0;
    for(let k=0;k<R;k++){const e=.5*stiffness[k]*J[k]*J[k];if(bridgeKind[k])eb+=e;else ec+=e;}
    out.displacement[sample]=pickup;out.boardDisplacement[sample]=board;out.bridgeForce[sample]=force;out.stringEnergy[sample]=es;out.plateEnergy[sample]=ep;out.bridgeEnergy[sample]=eb;
    out.energy[sample]=es+ep+eb+ec;out.dissipated[sample]=loss;out.cavityPressure[sample]=pressure;out.holeFlow[sample]=neck*v[last];out.holeAcceleration[sample]=neck*neck*pressure;out.cavityEnergy[sample]=ec;
    if(sample%frameEvery===0)frames.set(q,sample/frameEvery*n);
    // Top acceleration, including every spring's force on it, for the mics.
    const base=sample*cfg.plateCount,push=excitationProfile(cfg,sample*dt*S); // external force now, felt by the top
    for(let k=0;k<R;k++)F[k]=K[k]*J[k];
    for(let i=top0;i<top1;i++){const o=(i-p0)*R;let fi=0;for(let k=0;k<R;k++)fi+=F[k]*X[o+k];plateAcceleration[base+i-top0]=-w2[i]*q[i]-2*gam[i]*v[i]-fi+push*load[i];}
    // Outward volume acceleration of the back, for its sound at the mic.
    let backQ=0;for(let i=top1;i<p1;i++){const o=(i-p0)*R;let fi=0;for(let k=0;k<R;k++)fi+=F[k]*X[o+k];backQ+=area[i]*(-w2[i]*q[i]-2*gam[i]*v[i]-fi);}
    out.backVolumeAcceleration[sample]=backQ;
    for(let step=0;step<S;step++){
      // Finger force while it lets go; its work is booked against 'dissipated' so the balance still closes.
      const hold=excitationProfile(cfg,(sample*S+step+.5)*dt),h2=.5*dt*hold,dt2=.5*dt;
      for(let k=0;k<R;k++){F[k]=K[k]*(J[k]+dt2*V[k]);T[k]=0;}
      for(let i=0;i<p0;i++){const k=sk[i],r=(-dt*gam[i]*v[i]-dt2*(w2[i]*(q[i]+dt2*v[i])+(k>=0?F[k]*sx[i]:0))+h2*load[i])*d[i];rhs[i]=r;if(k>=0)T[k]+=sx[i]*r;}
      for(let i=p0;i<p1;i++){const o=(i-p0)*R;let fi=0;for(let k=0;k<R;k++)fi+=F[k]*X[o+k];const r=(-dt*gam[i]*v[i]-dt2*(w2[i]*(q[i]+dt2*v[i])+fi)+h2*load[i])*d[i];rhs[i]=r;for(let k=0;k<R;k++)T[k]+=X[o+k]*r;}
      for(let i=p1;i<n;i++){const k=sk[i],r=(-dt*gam[i]*v[i]-dt2*(w2[i]*(q[i]+dt2*v[i])+(k>=0?F[k]*sx[i]:0)))*d[i];rhs[i]=r;if(k>=0)T[k]+=sx[i]*r;}
      for(let a=0;a<R;a++){let s=0;for(let b=0;b<R;b++)s+=C[a*R+b]*T[b];cc[a]=s;}
      let work=0;
      for(let i=0;i<n;i++){
        let ci=0;if(i>=p0&&i<p1){const o=(i-p0)*R;for(let k=0;k<R;k++)ci+=cc[k]*X[o+k];}else if(sk[i]>=0)ci=cc[sk[i]]*sx[i];
        const inc=rhs[i]-d[i]*ci,mid=v[i]+inc;q[i]+=dt*mid;v[i]+=2*inc;work+=(2*gam[i]*mid-hold*load[i])*mid;
      }
      loss+=dt*work;
      for(let k=0;k<R;k++){let s=T[k];for(let l=0;l<R;l++)s-=G[k*R+l]*cc[l];J[k]+=dt*(V[k]+s);V[k]+=2*s;}
    }
    sync(); // re-sum exactly once per sample so rounding in the closed-form updates cannot build up
    if(sample%2048===2047){onProgress(sample/cfg.samples);await new Promise(res=>setTimeout(res,0));}
  }
  const result={cfg,frameEvery,frameCount,frames,plateAcceleration,elapsed:performance.now()-start,engine:'cpu',...out};
  result.analysis=coupledAnalysis(result);onProgress(1);return result;
}
