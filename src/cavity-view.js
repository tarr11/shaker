import {BAFFLE_EXTENSION,CAVITY_DEPTH,HOLE_RADIUS,holePosition} from './cavity-model.js';
import {BOARD_REST_Y,drawBox,bodyCenterX,bodyCenterZ} from './bridge-view.js';
import {outlinePoints} from './plate-modes.js';

export function drawCavity(scene,cfg,pressure,flow){
  if(!cfg.airCavity?.volume){scene.cavityPoint=undefined;return;}
  const scale=3/cfg.length,length=cfg.plateLength*scale,depth=CAVITY_DEPTH*scale;
  const guitar=cfg.board==='guitar',extension=guitar?0:BAFFLE_EXTENSION*scale,zFront=-(cfg.plateWidth/2+(guitar?0:BAFFLE_EXTENSION))*scale;
  const zBack=cfg.plateWidth/2*scale,top=BOARD_REST_Y;
  const project=point=>scene.project(point),ctx=scene.ctx;
  if(guitar){drawGuitarBody(scene,cfg,pressure);scene.cavityPoint=[bodyCenterX(cfg)+holePosition(cfg)[0]*scale,top,0];return;}
  // Transparent front wall shows the uniform cavity pressure as a single tint.
  const corners=[[.7-length/2,top,zFront],[.7+length/2,top,zFront],
    [.7+length/2,top-depth,zFront],[.7-length/2,top-depth,zFront]];
  const strength=Math.min(1,Math.abs(pressure)/8);
  ctx.fillStyle=pressure>=0?`rgba(231,128,66,${.10+.55*strength})`:`rgba(88,174,237,${.10+.55*strength})`;
  ctx.beginPath();
  corners.forEach((point,i)=>{const [x,y]=project(point);if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);});
  ctx.closePath();ctx.fill();
  scene.line([...corners,corners[0]],'#a2a998',2);
  scene.line([corners[3],[corners[3][0],top-depth,zBack],[corners[2][0],top-depth,zBack],corners[2]],'#a2a998',2);
  if(!guitar)drawBox(ctx,project,[.7,top-.016,zFront+extension/2],[length,.032,extension],['#574637','#806345','#423932']);
  drawSoundHole(scene,cfg,flow);
}
// Drawn after the board so the opening and its cover sit on top of the plate.
export function drawSoundHole(scene,cfg,flow){
  if(!cfg.airCavity?.volume)return;
  const scale=3/cfg.length,top=BOARD_REST_Y,project=point=>scene.project(point),ctx=scene.ctx,guitar=cfg.board==='guitar';
  const [hx,hz]=holePosition(cfg),x=bodyCenterX(cfg)+hx*scale,z=bodyCenterZ(cfg)+hz*scale;
  const radius=HOLE_RADIUS*scale;
  scene.cavityPoint=[x,top,z];
  function disc(cx,cy,cz,color){
    ctx.beginPath();
    for(let i=0;i<=48;i++){
      const angle=i/48*2*Math.PI;
      const [px,py]=project([cx+radius*Math.cos(angle),cy,cz+radius*Math.sin(angle)]);
      if(i)ctx.lineTo(px,py);else ctx.moveTo(px,py);
    }
    ctx.strokeStyle='#c9bd9f';ctx.fillStyle=color;ctx.lineWidth=1.5;ctx.closePath();ctx.fill();ctx.stroke();
  }
  disc(x,top+.008,z,'#101e25');
  if(guitar){if(!cfg.airCavity.open)disc(x,top+.024,z,'#9e784a');}
  else disc(cfg.airCavity.open?x-.58:x,top+.024,z,'#9e784a');
  if(cfg.airCavity.open&&Math.abs(flow)>1e-7){
    const direction=Math.sign(flow),head=top+direction*Math.min(.37,.08+2500*Math.abs(flow));
    const color=direction>0?'#ffbd80':'#8bd7ff';
    scene.line([[x,top,z],[x,head,z]],color,2);
    scene.line([[x-.07,head-.07*direction,z],[x,head,z],[x+.07,head-.07*direction,z]],color,2);
  }
}

// Sides follow the outline down to a matching back. Side panels are tinted by
// the uniform cavity pressure; they are drawn before the top so it sits over them.
function drawGuitarBody(scene,cfg,pressure){
  const scale=3/cfg.length,depth=CAVITY_DEPTH*scale,top=BOARD_REST_Y,ctx=scene.ctx;
  const at=([u,v],y)=>[bodyCenterX(cfg)+(u-.5)*cfg.plateLength*scale,y,bodyCenterZ(cfg)+(v-.5)*cfg.plateWidth*scale];
  const outline=outlinePoints(cfg,64),strength=Math.min(1,Math.abs(pressure)/8);
  const tint=pressure>=0?`rgba(231,128,66,${.12+.5*strength})`:`rgba(88,174,237,${.12+.5*strength})`;
  const polygon=(points,fill,stroke)=>{ctx.beginPath();points.forEach((p,i)=>{const [x,y]=scene.project(p);i?ctx.lineTo(x,y):ctx.moveTo(x,y);});ctx.closePath();ctx.fillStyle=fill;ctx.fill();if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=1;ctx.stroke();}};
  polygon(outline.map(p=>at(p,top-depth)),'#3a2c20','#a2a99860');
  const sides=outline.map((p,i)=>{const q=outline[(i+1)%outline.length],pts=[at(p,top),at(q,top),at(q,top-depth),at(p,top-depth)];return {pts,depth:pts.reduce((s,x)=>s+scene.project(x)[2],0)};});
  sides.sort((a,b)=>b.depth-a.depth);
  for(const side of sides){polygon(side.pts,'#6b4d32');polygon(side.pts,tint);}
  scene.line([...outline,outline[0]].map(p=>at(p,top-depth)),'#c9b48a',1.5);
}
