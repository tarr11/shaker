// Plain circular steel wire. EI follows material and cross-section, not an
// output filter or a visual smoothing radius.
export function wireRigidity(linearDensity=.000398,young=200e9,materialDensity=7850){const area=linearDensity/materialDensity;return young*area*area/(4*Math.PI);}
const sinc=x=>Math.abs(x)<1e-8?1:Math.sin(x)/x;
// Normalized raised-cosine contact pressure over a finite width, centred at p.
export function contactSine(k,p,width){if(width===0)return Math.sin(k*p);const a=k*width/2;return Math.sin(k*p)*(sinc(a)+.5*(sinc(a+Math.PI)+sinc(a-Math.PI)));}
export function contactCDF(x,p,width){const s=x-p;if(width===0)return s<0?0:1;if(s<=-width/2)return 0;if(s>=width/2)return 1;return .5+s/width+Math.sin(2*Math.PI*s/width)/(2*Math.PI);}
function tridiagonal(diagonal,offDiagonal,rhs){
  const n=rhs.length,b=new Float64Array(n).fill(diagonal),x=Float64Array.from(rhs);
  for(let i=1;i<n;i++){const factor=offDiagonal/b[i-1];b[i]-=factor*offDiagonal;x[i]-=factor*x[i-1];}
  x[n-1]/=b[n-1];for(let i=n-2;i>=0;i--)x[i]=(x[i]-offDiagonal*x[i+1])/b[i];return x;
}
const cache=new Map();
export function pinnedEquilibrium(c){
  const key=[c.segments,c.length,c.tension,c.bendingRigidity,c.contactWidth,c.pluck,c.amplitude].join(':');if(cache.has(key))return cache.get(key);
  const n=c.segments,h=c.length/n,p=c.pluck*c.length,load=new Float64Array(n-1);
  if(c.contactWidth===0){const pos=p/h,i=Math.floor(pos),f=pos-i;if(i>0&&i<n)load[i-1]+=(1-f)/h;if(i+1>0&&i+1<n)load[i]+=f/h;}
  else for(let i=1;i<n;i++)load[i-1]=(contactCDF((i+.5)*h,p,c.contactWidth)-contactCDF((i-.5)*h,p,c.contactWidth))/h;
  // (-T D2 + EI D2²) = (-D2)(T I + EI(-D2)); pinned moments make
  // D4 = D2². This solves exactly the spatial operator used by the GPU.
  const first=tridiagonal(2/h**2,-1/h**2,load);
  const unit=tridiagonal(c.tension+2*c.bendingRigidity/h**2,-c.bendingRigidity/h**2,first);
  const field=new Float64Array(n+1);field.set(unit,1);const pos=p/h,i=Math.floor(pos),f=pos-i,compliance=field[i]*(1-f)+field[i+1]*f;
  const force=c.amplitude/compliance;for(let i=0;i<field.length;i++)field[i]*=force;
  const result={field,force,load};cache.set(key,result);if(cache.size>24)cache.delete(cache.keys().next().value);return result;
}
const modesCache=new Map();
export function pinnedModes(c,count=256){
  const key=[c.length,c.tension,c.density,c.bendingRigidity,c.contactWidth,c.pluck,c.amplitude,count].join(':');if(modesCache.has(key))return modesCache.get(key);
  const mass=c.density*c.length/2,p=c.pluck*c.length,modes=[];let compliance=0;
  for(let n=1;n<=count;n++){const k=n*Math.PI/c.length,omega2=(c.tension*k*k+c.bendingRigidity*k**4)/c.density,unit=contactSine(k,p,c.contactWidth)/(mass*omega2);modes.push({k,omega2,b:unit});compliance+=unit*Math.sin(k*p);}
  const force=c.amplitude/compliance;for(const m of modes)m.b*=force;
  modesCache.set(key,modes);if(modesCache.size>24)modesCache.delete(modesCache.keys().next().value);return modes;
}
