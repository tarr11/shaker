import {wireRigidity,pinnedEquilibrium,pinnedModes} from './string-contact.js';
// Stiff string: u_tt + 2*gamma*u_t = (T/mu)*u_xx - (EI/mu)*u_xxxx.
// Both ends fixed. SI units; no body, bending stiffness, or radiation yet.
export function stringConfig(options = {}) {
  const cfg = { length: .65, tension: 72, density: .000398, amplitude: .001, pluck: .2, pickup: .37, damping: 1, segments: 240, contactWidth:.012, sampleRate: 48000, duration: 1, ...options };
  for (const key of ['length','tension','density','sampleRate','duration']) if (!Number.isFinite(cfg[key]) || cfg[key] <= 0) throw new Error(`String ${key} must be positive.`);
  if (!Number.isFinite(cfg.damping) || cfg.damping < 0 || cfg.damping > 3 || ![60,120,240].includes(cfg.segments) || cfg.sampleRate !== 48000 || cfg.duration > 2 || !Number.isFinite(cfg.amplitude) || Math.abs(cfg.amplitude) > .003 || cfg.tension > 120 || cfg.tension < 20 || ![cfg.pluck,cfg.pickup].every(x=>Number.isFinite(x)&&x>0&&x<1)) throw new Error('Unsupported string parameters.');
  cfg.bendingRigidity=options.bendingRigidity??wireRigidity(cfg.density);
  if(!Number.isFinite(cfg.bendingRigidity)||cfg.bendingRigidity<0||cfg.bendingRigidity>.001||!Number.isFinite(cfg.contactWidth)||cfg.contactWidth<0||cfg.contactWidth>.05)throw new Error('Invalid bending stiffness or contact width.');
  cfg.speed = Math.sqrt(cfg.tension/cfg.density);
  cfg.fundamental = cfg.speed/(2*cfg.length);
  cfg.dx = cfg.length/cfg.segments;
  cfg.substeps = Math.ceil(Math.sqrt(cfg.speed**2/cfg.dx**2+4*cfg.bendingRigidity/(cfg.density*cfg.dx**4))/(.9*cfg.sampleRate));
  cfg.dt = 1/(cfg.sampleRate*cfg.substeps);
  cfg.samples = Math.round(cfg.duration*cfg.sampleRate);
  cfg.steps = cfg.samples*cfg.substeps;
  cfg.bendingLambda2=cfg.bendingRigidity*cfg.dt**2/(cfg.density*cfg.dx**4);
  cfg.lambda2 = (cfg.speed*cfg.dt/cfg.dx)**2;
  return cfg;
}
export function pluckShape(x,cfg){const field=pinnedEquilibrium(cfg).field,p=Math.max(0,Math.min(cfg.segments,x/cfg.dx)),i=Math.floor(p),f=p-i;return field[i]*(1-f)+field[Math.min(i+1,cfg.segments)]*f;}
export function modalDisplacement(x,t,cfg,modes=256){
  let value=0;
  for(const m of pinnedModes(cfg,modes)){
    const squared=m.omega2-cfg.damping**2;let evolution;
    if(squared>0){const w=Math.sqrt(squared);evolution=Math.exp(-cfg.damping*t)*(Math.cos(w*t)+cfg.damping/w*Math.sin(w*t));}
    else if(squared===0)evolution=Math.exp(-cfg.damping*t)*(1+cfg.damping*t);
    else{const w=Math.sqrt(-squared);evolution=.5*((1+cfg.damping/w)*Math.exp((-cfg.damping+w)*t)+(1-cfg.damping/w)*Math.exp((-cfg.damping-w)*t));}
    value+=m.b*Math.sin(m.k*x)*evolution;
  }
  return value;
}
// Measured spectral maximum, with no expected pitch supplied. Hann window,
// zero-padded radix-2 FFT, quadratic interpolation of log magnitudes.
export function measuredFrequency(samples, rate) {
  if(samples.every(x=>x===0))return 0;
  let n=1;while(n<samples.length*2)n*=2;
  const real=new Float64Array(n),imag=new Float64Array(n);
  for(let i=0;i<samples.length;i++) real[i]=samples[i]*.5*(1-Math.cos(2*Math.PI*i/(samples.length-1)));
  for(let i=1,j=0;i<n;i++) {let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;if(i<j)[real[i],real[j]]=[real[j],real[i]];}
  for(let size=2;size<=n;size*=2) {
    const angle=-2*Math.PI/size;
    for(let start=0;start<n;start+=size)for(let j=0;j<size/2;j++) {
      const a=start+j,b=a+size/2,c=Math.cos(angle*j),s=Math.sin(angle*j),r=real[b]*c-imag[b]*s,v=real[b]*s+imag[b]*c;
      real[b]=real[a]-r;imag[b]=imag[a]-v;real[a]+=r;imag[a]+=v;
    }
  }
  const power=i=>real[i]**2+imag[i]**2;
  let peak=1;for(let i=2;i<n/2;i++) if(power(i)>power(peak))peak=i;
  const a=Math.log(power(peak-1)+1e-100),b=Math.log(power(peak)+1e-100),c=Math.log(power(peak+1)+1e-100);
  return (peak+.5*(a-c)/(a-2*b+c))*rate/n;
}
export function stringAnalysis(result) {
  const { cfg, displacement }=result;
  // Compare a short interval to a continuum modal reference without feeding it
  // into the time-domain solver. Exclude neither attack nor high harmonics.
  let difference=0,norm=0;
  const reference=[];
  for(let i=0;i<Math.min(displacement.length,4800);i+=8) {
    const expected=modalDisplacement(cfg.pickup*cfg.length,i/cfg.sampleRate,cfg);
    difference+=(displacement[i]-expected)**2;norm+=expected**2;
    reference.push({sample:i,value:expected});
  }
  return { frequency:measuredFrequency(displacement,cfg.sampleRate),expectedFrequency:Math.sqrt(pinnedModes(cfg,1)[0].omega2-cfg.damping**2)/(2*Math.PI),relativeError:norm?Math.sqrt(difference/norm):0,reference };
}
