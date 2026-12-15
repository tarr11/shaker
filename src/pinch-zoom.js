// Capture both fingers at the scene wrapper so a pinch can start over a
// projected control as well as the canvas. Single touches keep their handlers.
export function installPinchZoom(scene, surface){
  const touches=new Map();
  let pinching=false,baseline;

  function distance(){
    const [a,b]=touches.values();
    return Math.max(1,Math.hypot(a.x-b.x,a.y-b.y));
  }
  function capture(event){
    event.preventDefault();
    event.stopPropagation();
    for(const pointer of touches.keys())surface.setPointerCapture(pointer);
  }
  surface.addEventListener('pointerdown',event=>{
    if(event.pointerType!=='touch')return;
    touches.set(event.pointerId,{x:event.clientX,y:event.clientY});
    if(touches.size<2)return;
    if(!pinching){
      pinching=true;
      cancelAnimationFrame(scene.cameraAnimation);
      scene.instrument?.cancel();
      scene.controls?.cancel();
    }
    baseline={distance:distance(),zoom:scene.zoom};
    capture(event);
  },true);

  surface.addEventListener('pointermove',event=>{
    if(!touches.has(event.pointerId))return;
    touches.set(event.pointerId,{x:event.clientX,y:event.clientY});
    if(!pinching)return;
    event.preventDefault();
    event.stopPropagation();
    if(baseline&&touches.size>=2)scene.setZoom(baseline.zoom*distance()/baseline.distance);
  },true);

  function release(event){
    if(!touches.delete(event.pointerId))return;
    if(!pinching)return;
    event.preventDefault();
    event.stopPropagation();
    baseline=touches.size>=2?{distance:distance(),zoom:scene.zoom}:undefined;
    if(!touches.size)pinching=false;
  }
  surface.addEventListener('pointerup',release,true);
  surface.addEventListener('pointercancel',release,true);
  surface.addEventListener('lostpointercapture',event=>{
    if(event.target===surface)release(event);
  });
}
