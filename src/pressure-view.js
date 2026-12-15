import {BOARD_REST_Y,bodyCenterX} from './bridge-view.js';

export const PRESSURE_DISPLAY_PA=.35;
export const COMPRESSION='#ffb374';
export const RAREFACTION='#80c8ff';

export function drawPressureVolume(scene,cfg,{volume,sample}){
  const values=volume.frame(sample),scale=3/cfg.length,ctx=scene.ctx;
  const visible=[];
  for(let i=0;i<volume.points.length;i++){
    const p=values[i],level=Math.min(1,Math.abs(p)/PRESSURE_DISPLAY_PA);
    if(level<.006)continue;
    const [x,y,z]=volume.points[i];
    const [px,py,depth,magnification]=scene.project([bodyCenterX(cfg)+x*scale,BOARD_REST_Y+y*scale,z*scale]);
    const radius=Math.max(1,Math.min(6,.043*magnification));
    if(px+radius<0||px-radius>scene.canvas.width||py+radius<0||py-radius>scene.canvas.height)continue;
    visible.push({px,py,depth,radius,level,color:p>0?COMPRESSION:RAREFACTION});
  }
  visible.sort((a,b)=>b.depth-a.depth);
  for(const dot of visible){
    ctx.globalAlpha=dot.level**.55*.50;
    ctx.fillStyle=dot.color;
    ctx.beginPath();
    ctx.arc(dot.px,dot.py,dot.radius,0,2*Math.PI);
    ctx.fill();
  }
  ctx.globalAlpha=1;
  scene.canvas.dataset.airSample=String(sample);
  scene.canvas.dataset.airPoints=String(visible.length);
}

// Vertical sheet of air pressure through the body centreline. Each cell is
// coloured by the mean of its four corner pressures; faint cells are omitted.
export function drawPressureSlice(scene,cfg,{slice,sample,grid,scalePa=PRESSURE_DISPLAY_PA}){
  const values=slice.field.frame(sample),scale=3/cfg.length,ctx=scene.ctx,{columns,rows,x0,x1,y0,y1}=grid;
  const world=(x,y)=>scene.project([bodyCenterX(cfg)+x*scale,BOARD_REST_Y+y*scale,0]);
  const xs=Array.from({length:columns},(_,c)=>x0+(x1-x0)*c/(columns-1)),ys=Array.from({length:rows},(_,r)=>y0+(y1-y0)*r/(rows-1));
  const screen=[];for(let r=0;r<rows;r++)for(let c=0;c<columns;c++)screen.push(world(xs[c],ys[r]));
  let drawn=0;
  for(let r=0;r<rows-1;r++)for(let c=0;c<columns-1;c++){
    const i=r*columns+c,p=(values[i]+values[i+1]+values[i+columns]+values[i+columns+1])/4,level=Math.min(1,Math.abs(p)/scalePa);
    if(level<.02)continue;
    ctx.globalAlpha=.4*level**.7;ctx.fillStyle=p>0?COMPRESSION:RAREFACTION;ctx.beginPath();
    for(const [k,j] of [i,i+1,i+columns+1,i+columns].entries()){const q=screen[j];k?ctx.lineTo(q[0],q[1]):ctx.moveTo(q[0],q[1]);}
    ctx.closePath();ctx.fill();drawn++;
  }
  ctx.globalAlpha=1;
  // Faint frame shows where the sheet is even when the air is quiet.
  const frame=[world(x0,y0),world(x1,y0),world(x1,y1),world(x0,y1)];
  ctx.strokeStyle='#a6cfdd40';ctx.lineWidth=1;ctx.beginPath();frame.forEach((q,k)=>k?ctx.lineTo(q[0],q[1]):ctx.moveTo(q[0],q[1]));ctx.closePath();ctx.stroke();
  scene.canvas.dataset.airSample=String(sample);scene.canvas.dataset.airPoints=String(drawn);
}

// Pressure along the straight path from the top up to the mic, drawn as a
// sideways graph. Above the capsule the same curve continues as the mic's
// recent signal, placed at height = mic height + c·(time ago): a wave
// travelling up the path runs straight on into what the mic recorded.
export const PATH_GRAPH_M=.1,PATH_HISTORY_S=.003;
export function drawPressurePath(scene,cfg,{slice,sample,distance,micPressure,recorded,speed=343,scalePa=PRESSURE_DISPLAY_PA}){
  const path=slice.paths.get(distance);if(!path)return;
  const values=slice.field.frame(sample),scale=3/cfg.length,ctx=scene.ctx;
  const offset=p=>Math.max(-1.5,Math.min(1.5,p/scalePa))*PATH_GRAPH_M;
  const at=(x,y)=>[bodyCenterX(cfg)+x*scale,BOARD_REST_Y+y*scale,path.z*scale];
  const micY=path.count*PATH_STEP_FOR_VIEW;
  scene.line([at(path.x,0),at(path.x,micY+speed*PATH_HISTORY_S)],'#ffffff30',1);
  const travelling=[at(path.x,0)];
  for(let i=0;i<path.count;i++)travelling.push(at(path.x+offset(values[path.start+i]),(i+1)*PATH_STEP_FOR_VIEW));
  scene.line(travelling,'#f4f0e6',2.5);
  const history=[];
  const steps=Math.round(PATH_HISTORY_S*cfg.sampleRate);
  for(let k=0;k<=steps;k++){const j=sample-k;history.push(at(path.x+offset(j>=0?micPressure[j]:0),micY+speed*k/cfg.sampleRate));}
  scene.line(history,recorded?'#c7a5ff':'#c7a5ff80',2.5);
  const label=(y,text,color)=>{const q=scene.project(at(path.x+.04,y));ctx.font='13px sans-serif';ctx.fillStyle=color;ctx.fillText(text,q[0],q[1]);};
  label(micY*.5,'Air pressure now, on the way up ↑','#f4f0e6');
  label(micY+speed*PATH_HISTORY_S*.6,recorded?'Already recorded by the mic ↑ (older)':'Mic signal ↑ (older) · not recorded here','#d9c6ff');
}
const PATH_STEP_FOR_VIEW=.005;
