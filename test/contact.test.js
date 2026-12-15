import {test} from 'node:test';
import assert from 'node:assert/strict';
import {stringConfig} from '../src/string-physics.js';
import {pinnedEquilibrium,pinnedModes,wireRigidity} from '../src/string-contact.js';
test('held string solves its bending-plus-tension equilibrium with finite physical contact',()=>{
  const c=stringConfig(),{field:u,force,load}=pinnedEquilibrium(c),h=c.dx,N=c.segments;
  const at=i=>i<0?-u[-i]:i>N?-u[2*N-i]:u[i];let error=0,norm=0,total=0;
  for(let i=1;i<N;i++){const lap=(at(i-1)-2*at(i)+at(i+1))/h**2,bi=(at(i-2)-4*at(i-1)+6*at(i)-4*at(i+1)+at(i+2))/h**4,lhs=-c.tension*lap+c.bendingRigidity*bi,rhs=force*load[i-1];error+=(lhs-rhs)**2;norm+=rhs*rhs;total+=load[i-1]*h;}
  assert.ok(Math.sqrt(error/norm)<1e-8);assert.ok(Math.abs(total-1)<1e-12);
  const reaction=c.tension*(u[1]+u[N-1])/h+c.bendingRigidity*(2*u[1]-u[2]+2*u[N-1]-u[N-2])/h**3;
  assert.ok(Math.abs(reaction/force-1)<1e-8);
  assert.ok(load.filter(x=>x>0).length>=4);
});
test('ideal point-contact limit recovers the triangle; stiffness creates inharmonic modes',()=>{
  const c=stringConfig({bendingRigidity:0,contactWidth:0}),u=pinnedEquilibrium(c).field;
  for(let i=0;i<u.length;i++){const f=i/c.segments,want=c.amplitude*(f<=c.pluck?f/c.pluck:(1-f)/(1-c.pluck));assert.ok(Math.abs(u[i]-want)<1e-14);}
  const physical=stringConfig(),m=pinnedModes(physical,8);assert.ok(Math.sqrt(m[7].omega2/m[0].omega2)>8);
  const area=physical.density/7850;assert.ok(Math.abs(physical.bendingRigidity-200e9*area**2/(4*Math.PI))<1e-15);
  assert.ok(wireRigidity(physical.density*2)>physical.bendingRigidity*3.99);
});
test('local bend curvature converges, rather than merely matching the global silhouette',()=>{
  const errors=[];
  for(const segments of [60,120,240]){
    const c=stringConfig({segments}),u=pinnedEquilibrium(c).field,i=segments*c.pluck;
    const curvature=(u[i-1]-2*u[i]+u[i+1])/c.dx**2;
    const reference=pinnedModes(c,1024).reduce((s,m)=>s-m.b*m.k*m.k*Math.sin(m.k*c.pluck*c.length),0);
    errors.push(Math.abs(curvature/reference-1));
  }
  assert.ok(errors[1]<errors[0]&&errors[2]<errors[1]&&errors[2]<.04);
});
