import {drawCavity,drawSoundHole} from './cavity-view.js';
import {drawGuitarNeck} from './guitar-view.js';
import {drawPressureSlice,drawPressurePath} from './pressure-view.js';
import {microphonePoint,pressureSliceFor,MIC_DISTANCES,SLICE,MIC_PLAYBACK_FULL_SCALE_PA} from './board-radiation.js';
import {cameraScale,focusBench,inspectAt} from './bench-camera.js';
import {drawSignalHardware} from './signal-view.js';
import {bodyCenterZ,BOARD_REST_Y,bridgeGeometry,drawBridge,drawBridgeDetail,drawBox} from './bridge-view.js';
import {pinnedEquilibrium} from './string-contact.js';
import {stringConfig} from './string-physics.js';
import {stringFieldCoefficients,ritzValue,sampleRitz} from './string-ritz.js';
import { coupledConfig,modeProperties } from './coupled-physics.js';
import {bridgeU} from './coupled-physics.js';
import {boardDisplacement,insideBoard,inSoundHole,outlinePoints,outlineHalfWidth,BRACE_POSITIONS,FAN} from './plate-modes.js';
// Perspective projection of simulation geometry. Canvas is only the renderer;
// all moving positions/pressures come from recorded GPU states.
export class Scene {
  constructor(canvas, kind) {
    this.canvas=canvas;this.kind=kind;this.yaw=kind==='string'?.4:.65;this.pitch=-.48;this.zoom=1;
    this.time=0;this.frame=0;if(kind==='coupled'){this.zoom=.85;this.yaw=.4;this.pitch=-.48;this.setup=coupledConfig();}
    canvas.style.touchAction='none';
    this.target=[0,0,0];
    let tap;
    canvas.addEventListener('pointerdown',e=>{
      if(e.button!==0||!e.isPrimary)return;
      cancelAnimationFrame(this.cameraAnimation);
      if(this.instrument?.begin(e))return;
      tap={pointer:e.pointerId,x:e.clientX,y:e.clientY,moved:false};
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove',e=>{
      if(!e.isPrimary||this.instrument?.move(e)||tap?.pointer!==e.pointerId)return;
      if(Math.hypot(e.clientX-tap.x,e.clientY-tap.y)>=6)tap.moved=true;
    });
    canvas.addEventListener('pointerup',e=>{
      if(!e.isPrimary)return;
      this.instrument?.end();
      if(tap?.pointer!==e.pointerId)return;
      const tapped=!tap.moved&&Math.hypot(e.clientX-tap.x,e.clientY-tap.y)<6;
      tap=undefined;
      if(tapped)inspectAt(this,e);
    });
    for(const type of ['pointercancel','lostpointercapture'])canvas.addEventListener(type,e=>{
      if(!e.isPrimary)return;
      this.instrument?.cancel();
      if(tap?.pointer===e.pointerId)tap=undefined;
    });
    canvas.addEventListener('wheel',e=>{e.preventDefault();this.setZoom(this.zoom*Math.exp(-e.deltaY*.001));},{passive:false});
    canvas.tabIndex=0;
    canvas.addEventListener('keydown',e=>{
      if(!['+','-','Home'].includes(e.key))return;
      e.preventDefault();
      if(e.key==='Home'){this.focusOn('bench');return;}
      this.setZoom(this.zoom*(e.key==='+'?1.1:1/1.1));
    });
    this.resizeObserver=new ResizeObserver(()=>{const rect=canvas.getBoundingClientRect();if(rect.width>0&&rect.height>0){canvas.width=Math.round(rect.width);canvas.height=Math.round(rect.height);this.draw();}});this.resizeObserver.observe(canvas);
    this.draw();
  }
  setZoom(zoom){
    cancelAnimationFrame(this.cameraAnimation);
    this.zoom=Math.max(.5,Math.min(this.bench?6:2,zoom));
    const zoomed=this.focus==='bench'&&this.zoom>this.overviewZoom*1.01;
    if(zoomed!==this.zoomedFromOverview){
      this.zoomedFromOverview=zoomed;
      this.onFocus?.(this.focus);
    }
    this.draw();
  }
  focusOn(name,animate=true){focusBench(this,name,animate);}
  setResult(result){this.result=result;this.frame=0;this.setTime(0);}
  setTime(seconds){this.time=seconds;this.draw();}
  project([x,y,z]) {
    const target=this.target||[0,0,0];x-=target[0];y-=target[1];z-=target[2];
    const c=Math.cos(this.yaw),s=Math.sin(this.yaw),cp=Math.cos(this.pitch),sp=Math.sin(this.pitch);
    const u=c*x+s*z,v=-s*x+c*z,yy=cp*y-sp*v,zz=sp*y+cp*v;
    const scale=cameraScale(this)/(6+zz);
    return [this.canvas.width/2+u*scale,this.canvas.height*.51-yy*scale,zz,scale];
  }
  unprojectPlane(clientX,clientY,z=0){
    const rect=this.canvas.getBoundingClientRect(),k=cameraScale(this);
    const dx=((clientX-rect.left)*this.canvas.width/rect.width-this.canvas.width/2)/k;
    const dy=-( (clientY-rect.top)*this.canvas.height/rect.height-this.canvas.height*.51)/k;
    const c=Math.cos(this.yaw),s=Math.sin(this.yaw),cp=Math.cos(this.pitch),sp=Math.sin(this.pitch);
    const inverse=(u,y,z)=>{const v=-sp*y+cp*z;return [c*u-s*v,cp*y+sp*z,s*u+c*v];};
    const offset=this.target||[0,0,0],origin=inverse(0,0,-6).map((v,i)=>v+offset[i]),direction=inverse(dx,dy,1);if(Math.abs(direction[2])<.05)return null;
    const t=(z-origin[2])/direction[2];if(t<=0)return null;return origin.map((x,i)=>x+t*direction[i]);
  }
  line(points,color,width=1){const ctx=this.ctx;ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();points.forEach((p,i)=>{const q=this.project(p);i?ctx.lineTo(q[0],q[1]):ctx.moveTo(q[0],q[1]);});ctx.stroke();}
  marker(p,label,color){const q=this.project(p),ctx=this.ctx;ctx.fillStyle=color;ctx.beginPath();ctx.arc(q[0],q[1],5,0,Math.PI*2);ctx.fill();ctx.font='15px sans-serif';ctx.fillText(label,Math.max(6,Math.min(this.canvas.width-ctx.measureText(label).width-6,q[0]+9)),Math.max(18,Math.min(this.canvas.height-6,q[1]-10)));}
  draw(){
    const ctx=this.canvas.getContext('2d');this.ctx=ctx;ctx.fillStyle='#101e25';ctx.fillRect(0,0,this.canvas.width,this.canvas.height);
    if(this.bench&&this.kind!=='air'){
      const project=point=>this.project(point);
      for(const x of [-2.7,4.7])for(const z of [-1.4,1.5])
        drawBox(ctx,project,[x,-1.35,z],[.1,.7,.1],['#253b42','#324d53','#1a2b30']);
      drawBox(ctx,project,[1,-.94,.1],[8.4,.16,3.8],['#1a2c31','#20373b','#15272d']);
    }
    for(let i=-2;i<=2;i++){this.line([[-2,-.8,i],[2,-.8,i]],'#263c45');this.line([[i,-.8,-2],[i,-.8,2]],'#263c45');}
    if(this.kind==='string')this.drawString();else if(this.kind==='coupled')this.drawCoupled();else this.drawAir();
    if(this.kind!=='air')drawSignalHardware(this);
    this.recorderControls?.draw();
    this.cavityControl?.draw();
    this.controls?.draw();this.instrument?.draw();
    this.canvas.dataset.frame=String(this.frame);this.canvas.dataset.time=String(this.time);
    this.canvas.dataset.yaw=String(this.yaw);this.canvas.dataset.pitch=String(this.pitch);this.canvas.dataset.zoom=String(this.zoom);this.onDraw?.();
  }
  drawString(){
    const r=this.result,pending=this.preview,cfg=pending?stringConfig(pending):r?.cfg,n=cfg?.segments||240;
    this.frame=r?Math.min(r.frameCount-1,Math.max(0,Math.floor(this.time*r.cfg.sampleRate/r.frameEvery))):0;
    for(const x of [-1.65,1.65]){this.line([[x,-.8,-.25],[x,.35,-.25],[x,.35,.25],[x,-.8,.25]],'#819ca4',3);this.line([[x,0,-.25],[x,0,.25]],'#b4c5c8',4);}
    const held=pending?pinnedEquilibrium(cfg).field:undefined;
    const points=Array.from({length:n+1},(_,i)=>[-1.65+3.3*i/n,held?held[i]*400:(r?r.frames[this.frame*(n+1)+i]*400:0),0]);
    this.stringPoints=points;this.line(points,'#75e4d8',3);
    const pickup=.37*n,base=Math.floor(pickup),fraction=pickup-base;
    const y=points[base][1]*(1-fraction)+points[base+1][1]*fraction;
    this.marker([-1.65+3.3*.37,y,0],'Sensed point · 37%','#f4c282');
    this.marker([-1.65,0,0],'Nut','#b7cbd0');this.marker([1.65,0,0],'Fixed bridge','#b7cbd0');
    this.line([[-1.65,0,0],[-1.65,.6,0]],'#ffffff20');
  }
  drawCoupled(){
    const r=this.result,c=this.preview?this.setup:(r?.cfg||this.setup),scale=3/c.length;
    this.frame=r?Math.min(r.frameCount-1,Math.max(0,Math.floor(this.time*r.cfg.sampleRate/r.frameEvery))):0;
    const q=r&&!this.preview?r.frames.subarray(this.frame*c.modes,(this.frame+1)*c.modes):Float64Array.from(modeProperties(c),m=>m.initial);
    const coefficients=stringFieldCoefficients(c,q),field=sampleRitz(coefficients),sideways=sampleRitz(stringFieldCoefficients(c,q,c.stringModes));
    const stringAt=f=>ritzValue(coefficients,f);
    const boardAt=(x,z)=>q?boardDisplacement(c,q,x,z):0;
    const bu=bridgeU(c),point=(x,z)=>[.7+(x-bu)*c.plateLength*scale,BOARD_REST_Y+boardAt(x,z)*400,bodyCenterZ(c)+(z-.5)*c.plateWidth*scale];
    const audioSample=r?Math.min(r.cfg.samples-1,Math.max(0,Math.floor(this.time*r.cfg.sampleRate))):0;
    drawCavity(this,c,this.preview?0:(r?.cavityPressure?.[audioSample]||0),this.preview?0:(r?.holeFlow?.[audioSample]||0));
    const faces=[];
    // Guitar body: columns along the length, rows spanning the local outline width.
    const guitar=c.board==='guitar',cols=guitar?32:12,rows=10;
    const at=(i,j)=>{const u=i/cols;if(!guitar)return [u,j/rows];const w=outlineHalfWidth(u);return [u,.5+w*(j/rows-.5)];};
    for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
      const corners=[at(i,j),at(i+1,j),at(i+1,j+1),at(i,j+1)],points=corners.map(([u,v])=>point(u,v));
      const [cu,cv]=at(i+.5,j+.5);
      faces.push({points,depth:points.reduce((s,p)=>s+this.project(p)[2],0),w:boardAt(cu,cv)});
    }
    faces.sort((a,b)=>b.depth-a.depth);
    for(const face of faces){const ctx=this.ctx,a=Math.max(-1,Math.min(1,face.w/.000002));ctx.fillStyle=c.bodyMaterial?.startsWith('diamond')?`rgba(${225+Math.round(a*25)},${235+Math.round(Math.abs(a)*15)},${245},.45)`:c.bodyMaterial==='glass'?`rgba(${150+Math.round(a*40)},${200+Math.round(Math.abs(a)*30)},${225+Math.round(-a*20)},.55)`:`rgb(${104+Math.round(a*25)},${83+Math.round(Math.abs(a)*40)},${52+Math.round(-a*20)})`;ctx.strokeStyle='#d4b88640';ctx.lineWidth=.5;ctx.beginPath();face.points.forEach((p,i)=>{const q=this.project(p);i?ctx.lineTo(q[0],q[1]):ctx.moveTo(q[0],q[1]);});ctx.closePath();ctx.fill();ctx.stroke();}
    this.boardCorners=[point(0,0),point(1,0),point(1,1),point(0,1)];
    if(c.board!=='guitar')this.line([...this.boardCorners,this.boardCorners[0]],'#b6b9ac',3);
    if(c.board==='guitar'){
      const outline=outlinePoints(c).map(([u,v])=>point(u,v));this.line([...outline,outline[0]],'#e2cfa0',3);
      drawSoundHole(this,c,this.preview?0:(r?.holeFlow?.[audioSample]||0));
      // Bracing is under the top: faint dashed "x-ray" lines.
      this.ctx.save();this.ctx.setLineDash([4,4]);
      if(!c.unbraced)for(const u of BRACE_POSITIONS){const w=outlineHalfWidth(u)*.96;this.line(Array.from({length:9},(_,i)=>point(u,.5-w/2+w*i/8)),'#e8d2a055',2);}
      if(!c.unbraced)for(const dv of FAN.positions)this.line(Array.from({length:9},(_,i)=>point(FAN.from+(FAN.to-FAN.from)*i/8,.5+dv)),'#e8d2a055',1.5);
      this.ctx.restore();
    }
    if(r&&!this.preview&&r.plateAcceleration){
      const slice=pressureSliceFor(r);
      let sample=Math.min(r.cfg.samples-1,Math.max(0,Math.floor(this.time*r.cfg.sampleRate)));
      if(this.pressureInspection&&Math.abs(this.time-this.pressureInspection.sample/r.cfg.sampleRate)<1e-9)
        sample=this.pressureInspection.sample;
      if(this.signal?.mode==='playing'||this.listeningMic){
        // Limit display work by wall-clock cadence, keeping slow playback fine-grained.
        const interval=Math.max(1,Math.round(r.cfg.sampleRate*(this.recorder?.getSpeed?.()||1)/30));
        sample-=sample%interval;
      }
      // One display scale per take: the loudest pressure the selected mic records.
      const scalePa=r.airMics?Math.max(1e-6,...r.airMics.map(m=>m.peak)):undefined;
      drawPressureSlice(this,c,{slice,sample,grid:SLICE,scalePa});
      this.airView={slice,sample,scalePa};
    } else{
      delete this.canvas.dataset.airSample;
      delete this.canvas.dataset.airPoints;
      this.airView=undefined;
    }
    if(c.board==='guitar')drawGuitarNeck(this,c);
    // Vertical polarization on y, horizontal (parallel to the top) on z.
    const points=Array.from(field,(value,i)=>[-2.3+3*i/(field.length-1),value*400,sideways?sideways[i]*400:0]);
    this.stringPoints=points;this.line(points,'#82eee1',3);
    if(c.board!=='guitar')this.line([[-2.3,-.8,-.2],[-2.3,.15,-.2],[-2.3,.15,.2],[-2.3,-.8,.2]],'#829ca4',3);
    const stringMotion=stringAt(1),boardMotion=boardAt(bridgeU(c),.5),force=c.bridgeStiffness*(stringMotion-boardMotion);
    const bridge=bridgeGeometry(stringMotion,boardMotion);
    drawBridge(this.ctx,p=>this.project(p),bridge,force);
    // Keep the final string segment visible where it enters the saddle eye.
    this.line(points.slice(-24),'#82eee1',3);
    this.marker([-2.3+3*c.pickup,stringAt(c.pickup)*400,0],'Motion probe','#b4edf0');
    this.piezoPoint=[.7,bridge.mount[1],0];this.marker(this.piezoPoint,'Piezo pickup','#f5d4a3');
    if(this.microphoneDistance){
      const mic=microphonePoint(c,this.microphoneDistance);
      this.microphonePosition=mic;
      const inspection=this.pressureInspection;
      const listening=this.listeningMic;
      const i=listening?Math.min(listening.pressure.length-1,Math.floor(this.time*listening.sampleRate)):0;
      const pressure=inspection?inspection.mic.pressure[inspection.sample]:(listening?.pressure[i]||0);
      const color=pressure>0?'#82e6ed':pressure<0?'#eaae83':'#a6cfdd';
      drawMicrophone(this,c,mic,color);
      if(this.airView&&r){
        // Prefer the recorded track (PCM back to pascals) when it was taken here.
        const track=r.micRecording,recorded=track?.distance===this.microphoneDistance;
        const micPressure=recorded?(track.pascals||=Float32Array.from(track.audio,x=>x*MIC_PLAYBACK_FULL_SCALE_PA)):r.airMics?.find(m=>m.distance===this.microphoneDistance)?.pressure;
        if(micPressure)drawPressurePath(this,c,{...this.airView,distance:this.microphoneDistance,micPressure,recorded});
      }
      this.marker(mic,inspection?'':listening?`Mic · ${(pressure*1000).toFixed(1)} mPa`:'Microphone',color);
    }
    if(this.bridgeDetailCanvas)drawBridgeDetail(this,this.bridgeDetailCanvas,stringMotion,boardMotion,force,this.preview?undefined:r);

  }
  drawAir(){
    const r=this.result;
    const vertices=[];for(let z of [-1.65,1.65])for(let y of [-1.65,1.65])for(let x of [-1.65,1.65])vertices.push([x,y,z]);
    for(let i=0;i<8;i++)for(let bit of [1,2,4])if(!(i&bit))this.line([vertices[i],vertices[i|bit]],'#54707b99');
    if(r?.volumeFrames){
      const n=r.volumeN;this.frame=Math.min(r.frameCount-1,Math.max(0,Math.floor(this.time/(r.frameEvery*r.cfg.dt))));
      const dots=[],offset=this.frame*n*n*n;
      for(let z=0;z<n;z++)for(let y=0;y<n;y++)for(let x=0;x<n;x++){
        const pressure=r.volumeFrames[offset+x+n*(y+n*z)];if(Math.abs(pressure)<.003)continue;
        const stride=r.cfg.n/n;
        const coord=i=>((i*stride+Math.floor(stride/2)+.5)/r.cfg.n-.5)*3.3;
        const q=this.project([coord(x),coord(y),coord(z)]);dots.push([q,pressure]);
      }
      dots.sort((a,b)=>b[0][2]-a[0][2]);
      for(const [q,p] of dots){const a=Math.min(1,Math.abs(p)/.15);this.ctx.fillStyle=p>0?`rgba(235,167,100,${.08+.4*a})`:`rgba(61,204,209,${.08+.4*a})`;this.ctx.beginPath();this.ctx.arc(q[0],q[1],Math.max(1,q[3]*.013),0,Math.PI*2);this.ctx.fill();}
    }
    this.marker([0,0,0],'Source','#ffe0a6');
    for(const [r,label] of [[.48,'Mic 1'],[.96,'Mic 2']]){
      const x=r/3.84*3.3;this.line([[x,-.8,0],[x,0,0]],'#b4cbd0',2);this.marker([x,0,0],label,'#b4edf0');
    }
  }
}

// Pencil condenser on a boom stand, pointing down. The capsule tip is the sampled point.
export const MIC_STAND_Z=-1.1;
function drawMicrophone(scene,c,mic,tipColor){
  const ctx=scene.ctx,[x,y,z]=mic,top=y+.5,floor=-.8;
  scene.microphoneStandBase=[x,floor,MIC_STAND_Z];
  // Faint marks show every selectable capsule position.
  for(const distance of MIC_DISTANCES){
    const p=microphonePoint(c,distance);if(Math.hypot(p[0]-x,p[1]-y,p[2]-z)<1e-6)continue;
    const q=scene.project(p);ctx.strokeStyle='#a6cfdd70';ctx.lineWidth=1.5;ctx.setLineDash([3,3]);ctx.beginPath();ctx.arc(q[0],q[1],7,0,2*Math.PI);ctx.stroke();ctx.setLineDash([]);
  }
  // Stand, boom and cable.
  scene.line([[x-.25,floor,MIC_STAND_Z-.2],[x,floor,MIC_STAND_Z],[x+.25,floor,MIC_STAND_Z-.2]],'#6f8d97',3);
  scene.line([[x,floor,MIC_STAND_Z],[x,top,MIC_STAND_Z],[x,top,z]],'#7f9ca6',4);
  // Body: tapered cylinder drawn in screen space around its projected axis.
  const a=scene.project([x,top,z]),b=scene.project([x,y+.08,z]);
  const width=p=>Math.max(3,.07*cameraScale(scene)/(6+p[2]));
  const dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy)||1,nx=-dy/len,ny=dx/len,wa=width(a),wb=width(b)*.85;
  ctx.fillStyle='#3b5866';ctx.strokeStyle='#9cc3cf';ctx.lineWidth=1.5;ctx.beginPath();
  ctx.moveTo(a[0]+nx*wa,a[1]+ny*wa);ctx.lineTo(b[0]+nx*wb,b[1]+ny*wb);ctx.lineTo(b[0]-nx*wb,b[1]-ny*wb);ctx.lineTo(a[0]-nx*wa,a[1]-ny*wa);ctx.closePath();ctx.fill();ctx.stroke();
  // Grille capsule with mesh hatching.
  const t=scene.project([x,y+.04,z]),r=width(t)*1.05;
  ctx.fillStyle='#86a9b4';ctx.beginPath();ctx.arc(t[0],t[1],r,0,2*Math.PI);ctx.fill();
  ctx.save();ctx.clip();ctx.strokeStyle='#2c434d';ctx.lineWidth=1;
  for(let k=-r;k<=r;k+=3.5){ctx.beginPath();ctx.moveTo(t[0]+k-r,t[1]-r);ctx.lineTo(t[0]+k+r,t[1]+r);ctx.moveTo(t[0]+k+r,t[1]-r);ctx.lineTo(t[0]+k-r,t[1]+r);ctx.stroke();}
  ctx.restore();ctx.strokeStyle=tipColor;ctx.lineWidth=2;ctx.beginPath();ctx.arc(t[0],t[1],r,0,2*Math.PI);ctx.stroke();
}
