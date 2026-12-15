import {contactSine} from './string-contact.js';
// Rayleigh–Ritz trial functions: x/L and sin(n*pi*x/L). Only nut displacement
// is essential; endpoint displacement and rotation remain free. Bending moments
// have the natural zero condition. In particular, no zero bridge slope is imposed.
function symmetricEigen(matrix,n){
  const a=Float64Array.from(matrix),v=new Float64Array(n*n);for(let i=0;i<n;i++)v[i*n+i]=1;
  const tolerance=Math.max(...Array.from({length:n},(_,i)=>a[i*n+i]))*1e-14;
  for(let sweep=0;sweep<60;sweep++){
    let biggest=0;
    for(let p=0;p<n-1;p++)for(let q=p+1;q<n;q++){
      const off=a[p*n+q];biggest=Math.max(biggest,Math.abs(off));if(Math.abs(off)<tolerance)continue;
      const tau=(a[q*n+q]-a[p*n+p])/(2*off),t=(tau>=0?1:-1)/(Math.abs(tau)+Math.sqrt(1+tau*tau)),c=1/Math.sqrt(1+t*t),s=t*c;
      const pp=a[p*n+p],qq=a[q*n+q];a[p*n+p]=pp-t*off;a[q*n+q]=qq+t*off;a[p*n+q]=a[q*n+p]=0;
      for(let k=0;k<n;k++){
        if(k!==p&&k!==q){const x=a[k*n+p],y=a[k*n+q];a[k*n+p]=a[p*n+k]=c*x-s*y;a[k*n+q]=a[q*n+k]=s*x+c*y;}
        const x=v[k*n+p],y=v[k*n+q];v[k*n+p]=c*x-s*y;v[k*n+q]=s*x+c*y;
      }
    }
    if(biggest<tolerance)break;
    if(sweep===59)throw new Error('String eigenmode calculation did not converge.');
  }
  return Array.from({length:n},(_,i)=>({value:a[i*n+i],vector:Float64Array.from({length:n},(_,j)=>v[j*n+i])})).sort((a,b)=>b.value-a.value);
}
const cache=new Map();
export function stringRitzModes(c){
  const key=[c.stringModes,c.length,c.tension,c.density,c.bendingRigidity].join(':');if(cache.has(key))return cache.get(key);
  // Retain the low half of a larger trial space, avoiding its unresolved tail.
  const n=2*c.stringModes+1,L=c.length,mu=c.density,k=new Float64Array(n),mass=mu*L/2;
  k[0]=c.tension/L;
  for(let i=1;i<n;i++)k[i]=c.tension*(i*Math.PI)**2/(2*L)+c.bendingRigidity*(i*Math.PI)**4/(2*L**3);
  const b=new Float64Array(n*n);b[0]=mu*L/3/k[0];
  for(let i=1;i<n;i++){b[i*n+i]=mass/k[i];b[i]=b[i*n]=mu*L*(i%2?1:-1)/(i*Math.PI*Math.sqrt(k[0]*k[i]));}
  const eigen=symmetricEigen(b,n).slice(0,c.stringModes);
  const result=eigen.map(e=>{if(e.value<=0)throw new Error('String mass/stiffness matrix is not positive definite.');return {omega2:1/e.value,coefficients:Float64Array.from(e.vector,(x,i)=>x/Math.sqrt(k[i]*e.value))};});
  cache.set(key,result);if(cache.size>12)cache.delete(cache.keys().next().value);return result;
}
export function ritzValue(coefficients,fraction){let value=coefficients[0]*fraction;for(let i=1;i<coefficients.length;i++)value+=coefficients[i]*Math.sin(i*Math.PI*fraction);return value;}
export function ritzContact(coefficients,c){let value=coefficients[0]*c.pluck;for(let i=1;i<coefficients.length;i++)value+=coefficients[i]*contactSine(i*Math.PI/c.length,c.pluck*c.length,c.contactWidth);return value;}
// offset 0: vertical polarization; offset c.stringModes: horizontal polarization.
export function stringFieldCoefficients(c,state,offset=0){const modes=stringRitzModes(c),coefficients=new Float64Array(modes[0].coefficients.length);for(let i=0;i<c.stringModes;i++)for(let j=0;j<coefficients.length;j++)coefficients[j]+=state[offset+i]*modes[i].coefficients[j];return coefficients;}

const gridCache=new Map();
export function sampleRitz(coefficients,count=512){
  const n=coefficients.length,key=n+':'+count;let grid=gridCache.get(key);
  if(!grid){grid=new Float64Array((count+1)*n);for(let i=0;i<=count;i++){grid[i*n]=i/count;for(let j=1;j<n;j++)grid[i*n+j]=Math.sin(j*Math.PI*i/count);}gridCache.set(key,grid);}
  const field=new Float64Array(count+1);for(let i=0;i<=count;i++)for(let j=0;j<n;j++)field[i]+=coefficients[j]*grid[i*n+j];return field;
}
