import {drawBox} from './bridge-view.js';

const INPUT_JACK=[-405,32,-12];
export const RECORDER_CABLE_END=[INPUT_JACK[0]-49,INPUT_JACK[1],INPUT_JACK[2]];
const MIC_JACK=[INPUT_JACK[0],INPUT_JACK[1]+70,INPUT_JACK[2]];
export const MIC_CABLE_END=[MIC_JACK[0]-49,MIC_JACK[1],MIC_JACK[2]];
const TAPE_HALF_WIDTH=21;
const REEL_Y=-47;
const TAPE_Y=125;
const TAPE_DEPTH=-35;
const FLANGE_FRONT=TAPE_DEPTH-TAPE_HALF_WIDTH-4;
const FLANGE_BACK=TAPE_DEPTH+TAPE_HALF_WIDTH+4;
const GUIDE_X=335;
const DISPLAY_END=225;
const rollRadius=fraction=>Math.sqrt(28**2+fraction*(94**2-28**2));

function reelLead(side,radius){
  const reelX=-245;
  const guide=[-376,92];
  const dx=guide[0]-reelX,dy=guide[1]-REEL_Y;
  // Leave the wound roll tangentially so the strip can wrap around it.
  const angle=Math.atan2(dy,dx)-Math.acos(radius/Math.hypot(dx,dy));
  const contact=[reelX+radius*Math.cos(angle),REEL_Y+radius*Math.sin(angle)];
  const tangent=contact.map((v,k)=>(v+guide[k])/2);
  const turn=[-405,TAPE_Y],exit=[-GUIDE_X,TAPE_Y];
  return Array.from({length:33},(_,i)=>{
    const t=i/32,u=1-t;
    const [x,y]=[0,1].map(k=>u**3*contact[k]+3*u*u*t*tangent[k]+3*u*t*t*turn[k]+t**3*exit[k]);
    return {point:[side*x,y],twist:0};
  });
}

function displayTwist(x){
  const portion=Math.min(1,(GUIDE_X-Math.abs(x))/(GUIDE_X-DISPLAY_END));
  return portion*portion*(3-2*portion)*Math.PI/2;
}

function tapePath(leftRadius,rightRadius){
  const center=reelLead(1,leftRadius);
  for(let x=-GUIDE_X+5;x<GUIDE_X;x+=5){
    center.push({point:[x,TAPE_Y],twist:displayTwist(x)});
  }
  center.push(...reelLead(-1,rightRadius).reverse());
  // The width vector rotates about the path tangent. It runs along the reel
  // axle at the guides and lies in the recorder face across the display span.
  return center.map(({point:[x,y],twist},i)=>{
    const [ax,ay]=center[Math.max(0,i-1)].point;
    const [bx,by]=center[Math.min(center.length-1,i+1)].point;
    const length=Math.hypot(bx-ax,by-ay);
    const across=TAPE_HALF_WIDTH*Math.sin(twist);
    const depth=TAPE_HALF_WIDTH*Math.cos(twist);
    return {
      edges:[
        [x-across*(by-ay)/length,y+across*(bx-ax)/length,TAPE_DEPTH-depth],
        [x+across*(by-ay)/length,y-across*(bx-ax)/length,TAPE_DEPTH+depth],
      ],
      twist,
    };
  });
}

// Put the roller axis across the ribbon at the same angle as its twist.
// The center sits one radius behind the tape so the cylinder meets its surface.
function drawGuideRoller(line,project,x,twist,radius=11){
  const sine=Math.sin(twist),cosine=Math.cos(twist);
  const axis=[0,sine,-cosine],back=[0,cosine,sine];
  const center=[x,TAPE_Y+radius*cosine,TAPE_DEPTH+radius*sine];
  const halfLength=TAPE_HALF_WIDTH+7;
  const rings=[-halfLength,halfLength].map(end=>Array.from({length:24},(_,i)=>{
    const angle=i/24*2*Math.PI;
    return center.map((value,k)=>value+end*axis[k]+radius*Math.sin(angle)*back[k]+(k===0?radius*Math.cos(angle):0));
  }));
  const [first,last]=rings;
  const faces=[
    {points:first,color:'#69818a'},
    {points:last,color:'#abc0c3'},
    ...first.map((point,i)=>{
      const next=(i+1)%first.length;
      const light=Math.round(37+13*Math.sin(i/first.length*2*Math.PI));
      return {points:[point,first[next],last[next],last[i]],color:`hsl(195 18% ${light}%)`};
    }),
  ];
  function depth(face){return face.points.reduce((sum,point)=>sum+project(point)[2],0)/face.points.length;}
  const mount=center.map((value,k)=>value-halfLength*axis[k]);
  line([[mount[0],mount[1],-1],mount],'#45616b',5);
  faces.sort((a,b)=>depth(b)-depth(a));
  for(const {points,color} of faces)line(points,color,1,color);
}

// A perspective view of the recorder. Tape is a drawing of stored PCM, not
// another acoustic model. During writing only acknowledged samples are visible.
export class TapeView{
  constructor(canvas){
    this.canvas=canvas;this.yaw=-.08;this.pitch=.36;this.draw();canvas.tabIndex=0;let point;
    canvas.addEventListener('pointerdown',e=>{point=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId);});
    canvas.addEventListener('pointermove',e=>{if(!point)return;this.yaw=Math.max(-.5,Math.min(.5,this.yaw+(e.clientX-point[0])*.003));this.pitch=Math.max(.12,Math.min(.65,this.pitch+(e.clientY-point[1])*.003));point=[e.clientX,e.clientY];this.draw();});
    for(const event of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(event,()=>point=undefined);
    canvas.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home'].includes(e.key))return;e.preventDefault();if(e.key==='Home'){this.yaw=-.08;this.pitch=.36;}else if(e.key==='ArrowLeft')this.yaw-=.05;else if(e.key==='ArrowRight')this.yaw+=.05;else this.pitch+=e.key==='ArrowUp'?.04:-.04;this.yaw=Math.max(-.5,Math.min(.5,this.yaw));this.pitch=Math.max(.12,Math.min(.65,this.pitch));this.draw();});
  }
  set(take,sample=0,written=take?.samples||0,mode='ready'){this.take=take;this.sample=sample;this.written=written;this.mode=mode;this.draw();}
  draw(){
    const {canvas,take:t,sample=0,written=0,mode}=this,ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
    ctx.fillStyle='#0b171e';ctx.fillRect(0,0,w,h);
    const project=([x,y,z=0])=>{const cy=Math.cos(this.yaw),sy=Math.sin(this.yaw),cp=Math.cos(this.pitch),sp=Math.sin(this.pitch),a=x*cy+z*sy,b=z*cy-x*sy,depth=b*cp-y*sp,s=1/(1+depth/1600);return [w/2+a*s,h/2+(y*cp+b*sp)*s,depth];};
    const volts=mode==='writing'?Math.abs(t?.voltage[Math.max(0,sample-1)]||0):0;
    drawTapeGeometry(ctx,project,{take:t,sample,written,mode,inputLevel:volts/(volts+.04)});
    canvas.dataset.written=String(written);canvas.dataset.head=String(sample);canvas.dataset.mode=mode||'empty';
  }
}

export function drawTapeGeometry(ctx,project,{take:t,sample=0,written=0,mode='ready',inputLevel=0,micInput=false}={},frontVisible=true){
  const state={micInput};
    const line=(points,color,width=1,fill)=>{ctx.beginPath();points.map(project).forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));if(fill){ctx.closePath();ctx.fillStyle=fill;ctx.fill();}ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();};
    const circle=(x,y,r,color,width=1,z=-12,fill)=>line(Array.from({length:97},(_,i)=>[x+Math.cos(i/96*2*Math.PI)*r,y+Math.sin(i/96*2*Math.PI)*r,z]),color,width,fill);
    const label=(x,y,text,color='#aac0c7',size=14)=>{const p=project([x,y,-24]),px=project([x+1,y,-24]),py=project([x,y+1,-24]);ctx.save();ctx.transform(px[0]-p[0],px[1]-p[1],py[0]-p[0],py[1]-p[1],p[0],p[1]);ctx.fillStyle=color;ctx.font=`${size}px monospace`;ctx.fillText(text,0,0);ctx.restore();};
    drawBox(ctx,project,[0,24,17],[910,392,34],['#263b44','#182a33','#314b57']);
    if(!frontVisible)return;
    line([[-450,-167,-1],[450,-167,-1],[450,215,-1],[-450,215,-1]],'#47616b',1,'#263b44');
    const progress=t?Math.min(1,sample/t.samples):0;
    const leftRadius=rollRadius(1-progress),rightRadius=rollRadius(progress);
    const tape=tapePath(leftRadius,rightRadius);
    for(const x of [-GUIDE_X,-280,280,GUIDE_X]){
      drawGuideRoller(line,project,x,displayTwist(x),Math.abs(x)===GUIDE_X?10:13);
    }
    for(const x of [-245,245])circle(x,REEL_Y,112,'#314a55',3,FLANGE_BACK);
    for(let i=1;i<tape.length;i++){
      const previous=tape[i-1],current=tape[i];
      // Face brightens as the tape turns toward the viewer.
      const light=Math.round(49+25*Math.sin(current.twist));
      const color=`hsl(39 48% ${light}%)`;
      line([previous.edges[0],current.edges[0],current.edges[1],previous.edges[1]],color,1,color);
    }
    for(const edge of [0,1])line(tape.map(section=>section.edges[edge]),'#ad936a',1);
    for(const [x,r,sign] of [[-245,leftRadius,1],[245,rightRadius,-1]]){
      const packDepth=TAPE_DEPTH-TAPE_HALF_WIDTH;
      circle(x,REEL_Y,r,'#a68c67',1,packDepth,'#695946');
      if(r>36)circle(x,REEL_Y,r-5,'#887352',1,packDepth-1);
      circle(x,REEL_Y,114,'#718c98',3,FLANGE_FRONT);
      for(let a=0;a<6;a++){
        const theta=a*Math.PI/3+sign*sample/15000;
        line([[x+30*Math.cos(theta),REEL_Y+30*Math.sin(theta),FLANGE_FRONT],[x+103*Math.cos(theta),REEL_Y+103*Math.sin(theta),FLANGE_FRONT]],'#8ca2ac',8);
      }
      circle(x,REEL_Y,29,'#bbc9cc',3,FLANGE_FRONT-1,'#263f4c');
      circle(x,REEL_Y,8,'#d8c9a5',9,FLANGE_FRONT-2);
    }
    drawBox(ctx,project,INPUT_JACK,[27,30,22],['#7e9aa4','#b9d3d7','#435e69']);
    drawBox(ctx,project,[INPUT_JACK[0]-26,INPUT_JACK[1],INPUT_JACK[2]],[38,18,18],['#415c66','#88adbc','#223a45']);
    line([RECORDER_CABLE_END,[INPUT_JACK[0]-37,INPUT_JACK[1],INPUT_JACK[2]]],'#7fb9d1',3);
    label(-442,4,'PICKUP INPUT','#a9e6f1',13);
    if(state.micInput){
      drawBox(ctx,project,MIC_JACK,[27,30,22],['#7e9aa4','#b9d3d7','#435e69']);
      drawBox(ctx,project,[MIC_JACK[0]-26,MIC_JACK[1],MIC_JACK[2]],[38,18,18],['#415c66','#88adbc','#223a45']);
      line([MIC_CABLE_END,[MIC_JACK[0]-37,MIC_JACK[1],MIC_JACK[2]]],'#c7b6e8',3);
      label(-442,MIC_JACK[1]-28,'MIC INPUT','#d9cdf2',13);
      // Track 2 route into the same converter.
      line([[MIC_JACK[0]+13,MIC_JACK[1],-12],[-370,MIC_JACK[1],-12],[-340,90,-12],[-218,90,-12]],'#b9a6e0',2);
    }
    if(t){
      // One lane per recorder track: track 1 (pickup) above, track 2 (mic) below.
      const lanes=t.tracks?t.tracks.map(track=>track.codes):[t.codes],count=lanes.length,density=t.sampleRate/650; // 1 s of tape spans 650 view units.
      const laneHalf=(TAPE_HALF_WIDTH-2)/count;
      lanes.forEach((codes,lane)=>{
        const points=[],center=count===1?0:(lane===0?laneHalf:-laneHalf);
        for(let x=-GUIDE_X+1;x<GUIDE_X;x++){
          const i=Math.floor(sample-(x+55)*density);if(i<0||i>=written)continue;
          const end=Math.min(written,i+Math.ceil(density));let lo=0,hi=0;
          for(let j=i;j<end;j++){lo=Math.min(lo,codes[j]/32768);hi=Math.max(hi,codes[j]/32768);}
          const twist=displayTwist(x),face=Math.sin(twist),edge=Math.cos(twist);
          for(const value of [lo,hi]){
            const offset=center+value*(laneHalf-1);
            points.push([x,TAPE_Y-offset*face-1.5*edge,TAPE_DEPTH+offset*edge-1.5*face]);
          }
        }
        const color=lane===0?(mode==='writing'?'#a5361f':'#24474e'):(mode==='writing'?'#7a3fb0':'#4a3570');
        for(let i=0;i<points.length;i+=2)line(points.slice(i,i+2),color,mode==='writing'?1.6:1);
      });
    }
    const recording=mode==='writing';
    // Expose the recorder's schematic connection on the face of the case.
    const analogRoute=[[-392,32,-12],[-382,32,-12],[-354,83,-12],[-218,83,-12]];
    const digitalRoute=[[-158,83,-12],[-116,83,-12],[-98,104,-12],[-71,104,FLANGE_FRONT]];
    for(const [path,color,glow] of [
      [analogRoute,'#6ca4b7','100,226,255'],
      [digitalRoute,'#ae8a60','255,184,112'],
    ]){
      line(path,'#182d36',5);
      line(path,color,2);
      if(recording&&inputLevel>0)line(path,`rgba(${glow},${inputLevel})`,6);
    }
    line([[-218,72,-15],[-158,72,-15],[-158,94,-15],[-218,94,-15]],
      recording?'#efba84':'#8aa9ad',1,'#18303b');
    label(-203,88,'ADC',recording?'#ffe0ae':'#d4e4e2',13);
    line([[-71,84,FLANGE_FRONT],[-39,84,FLANGE_FRONT],[-39,157,FLANGE_FRONT],[-71,157,FLANGE_FRONT]],recording?'#efa895':'#91bcb9',2,'#203b46');
    if(recording){
      circle(-36,125,5,'#ffd0a0',5,TAPE_DEPTH-4);label(10,83,'→ WAVEFORM WRITTEN HERE','#ffd0a0',14);
    }
    label(-97,75,recording?'WRITE HEAD':mode==='playing'?'READ HEAD':'READ / WRITE HEAD',recording?'#ffab96':'#bce2cf',13);
    label(-307,-144,'SUPPLY REEL','#dce4e0',14);
    label(179,-144,'TAKE-UP REEL','#dce4e0',14);
    label(-417,178,t?`TAKE ${String(t.takeNumber).padStart(3,'0')}   ${(sample/t.sampleRate).toFixed(3)} s   ${recording?'WRITING':mode==='playing'?'PLAYING':'STOPPED'}`:'READY · PLUCK TO RECORD','#e2d3b4',14);
}
