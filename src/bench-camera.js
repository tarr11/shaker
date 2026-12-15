// Camera bookmarks frame the same world. Picking uses the inverse
// of that camera, so moving closer never changes a physical control's plane.
export const RECORDER_CENTER=[3.35,.14,.35];
export const RECORDER_SCALE=.0032;
export function recorderPoint([x,y,z=0]){return [RECORDER_CENTER[0]+x*RECORDER_SCALE,RECORDER_CENTER[1]-y*RECORDER_SCALE,RECORDER_CENTER[2]+z*RECORDER_SCALE];}
export function cameraScale(scene){return scene.bench?Math.min(scene.canvas.width/9,scene.canvas.height/3)*6*scene.zoom:Math.min(scene.canvas.width,scene.canvas.height)*(scene.kind==='air'?.85:1.6)*scene.zoom;}
export function focusBench(scene,name,animate=true){
  const air=scene.kind==='air';
  const cable=scene.pickupCable;
  const cableCenter=cable?.[0].map((start,i)=>(start+cable.at(-1)[i])/2);
  // Negative pitch puts the camera above the scene in this projection.
  const views={
    bench:{target:air?[0,0,0]:[1.05,-.1,.25],zoom:air?1.5:1,yaw:air?.55:.12,pitch:-.48},
    instrument:{target:[-.55,.05,0],zoom:1.7,yaw:.25,pitch:-.32},
    bridge:{target:[.7,-.12,0],zoom:3.5,yaw:.5,pitch:-.42},
    microphone:{target:[.7,.7,.15],zoom:1.75,yaw:.22,pitch:-.42},
    pickup:{target:[-1.65+3.3*.37,-.2,0],zoom:3,yaw:.15,pitch:-.28},
    board:{target:[.7,-.24,0],zoom:2.4,yaw:.34,pitch:-.72},
    cable:{target:cableCenter||[1,-.35,0],zoom:scene.kind==='coupled'?2.6:1.8,yaw:.12,pitch:-.53},
    airPoint:{target:scene.airFocusPoint||[.42,0,0],zoom:3,yaw:.55,pitch:-.48},
    recorder:{target:RECORDER_CENTER,zoom:2.45,yaw:.12,pitch:-.14},
  };
  scene.overviewZoom=views.bench.zoom;scene.zoomedFromOverview=false;
  const next=views[name]||views.bench;cancelAnimationFrame(scene.cameraAnimation);scene.focus=name;scene.canvas.dataset.focus=name;scene.canvas.parentElement.dataset.camera=name;
  const before={target:[...(scene.target||[0,0,0])],zoom:scene.zoom,yaw:scene.yaw,pitch:scene.pitch},start=performance.now();
  function tick(){const p=animate?Math.min(1,(performance.now()-start)/380):1,t=p*p*(3-2*p);scene.target=next.target.map((v,i)=>before.target[i]+(v-before.target[i])*t);for(const key of ['zoom','yaw','pitch'])scene[key]=before[key]+(next[key]-before[key])*t;scene.draw();if(p<1)scene.cameraAnimation=requestAnimationFrame(tick);}
  tick();scene.onFocus?.(name);
}
export function inspectAt(scene,event){
  if(!scene.bench)return;
  const rect=scene.canvas.getBoundingClientRect();
  const x=(event.clientX-rect.left)*scene.canvas.width/rect.width;
  const y=(event.clientY-rect.top)*scene.canvas.height/rect.height;
  const near=(point,radius)=>{
    const [px,py]=scene.project(point);
    return Math.hypot(x-px,y-py)<radius;
  };
  if(scene.kind==='air'){
    const point=[[0,0,0],[.48/3.84*3.3,0,0],[.96/3.84*3.3,0,0]].find(p=>near(p,15));
    if(point){scene.airFocusPoint=point;scene.focusOn('airPoint');}
    else scene.focusOn('bench');
    return;
  }
  if(scene.microphonePosition&&near(scene.microphonePosition,21)){
    scene.focusOn('microphone');return;
  }
  const recorder=scene.unprojectPlane(event.clientX,event.clientY,RECORDER_CENTER[2]);
  if(recorder&&Math.abs(recorder[0]-RECORDER_CENTER[0])<1.47&&Math.abs(recorder[1]-RECORDER_CENTER[1])<.7){
    scene.focusOn('recorder');return;
  }
  const cable=scene.pickupCable;
  if(cable){
    const projected=cable.map(point=>scene.project(point));
    for(let i=1;i<projected.length;i++){
      const [ax,ay]=projected[i-1],[bx,by]=projected[i];
      const dx=bx-ax,dy=by-ay;
      const t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy||1)));
      if(Math.hypot(x-ax-t*dx,y-ay-t*dy)<(event.pointerType==='touch'?15:9)){
        scene.focusOn('cable');return;
      }
    }
  }
  if(scene.kind==='string'){
    if(near([-1.65+3.3*.37,-.32,0],22))scene.focusOn('pickup');
    else if([-1.65,1.65].some(end=>near([end,0,0],25)))scene.focusOn('instrument');
    else scene.focusOn('bench');
    return;
  }
  if(near(scene.piezoPoint||[.7,-.35,0],24)||near([.7,0,0],19)){
    scene.focusOn('bridge');return;
  }
  const corners=scene.boardCorners?.map(p=>scene.project(p));
  if(!corners){scene.focusOn('bench');return;}
  // A projected rectangle contains the tap when every edge has the same sign.
  const sides=corners.map(([ax,ay],i)=>{
    const [bx,by]=corners[(i+1)%corners.length];
    return (bx-ax)*(y-ay)-(by-ay)*(x-ax);
  });
  if(sides.every(v=>v>0)||sides.every(v=>v<0))scene.focusOn('board');
  else scene.focusOn('bench');
}
