import {TUNER,tuningState,turnsForTension,boundedTurns} from './tuning.js';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export class StringHandling {
  constructor(scene,{get,change,release,status}){
    this.scene=scene;this.get=get;this.change=change;this.release=release;this.status=status;
    this.start=scene.kind==='coupled'?-2.3:-1.65;this.span=scene.kind==='coupled'?3:3.3;
    this.layer=document.createElement('div');this.layer.className='instrument-layer';scene.canvas.parentElement.append(this.layer);
    this.peg=document.createElement('button');this.peg.type='button';this.peg.className='instrument-target peg-target';this.peg.dataset.action='tune';this.peg.setAttribute('aria-label','Turn tuning peg');this.peg.title='Turn the tuning key in a circle. Arrow keys turn 10°; Page Up/Down turn once.';
    this.grip=document.createElement('button');this.grip.type='button';this.grip.className='instrument-target grip-target';this.grip.dataset.action='pluck';this.grip.setAttribute('aria-label','Grab and release string');this.grip.title='Grab, pull and release. Keyboard: Space holds/releases; arrows move the grip; Escape cancels.';
    this.readout=document.createElement('output');this.readout.className='instrument-readout';this.layer.append(this.peg,this.grip,this.readout);
    for(const [button,kind] of [[this.peg,'peg'],[this.grip,'string']]){
      button.addEventListener('pointerdown',e=>this.begin(e,kind));button.addEventListener('pointermove',e=>this.move(e));button.addEventListener('pointerup',e=>this.end(e));button.addEventListener('pointercancel',()=>this.cancel());button.addEventListener('lostpointercapture',()=>this.cancel());
    }
    this.peg.addEventListener('keydown',e=>{
      if(this.disabled)return;
      const increments={ArrowRight:1/36,ArrowUp:1/36,ArrowLeft:-1/36,ArrowDown:-1/36,PageUp:1,PageDown:-1};
      if(e.key in increments||['Home','End'].includes(e.key)){e.preventDefault();const turns=e.key==='Home'?turnsForTension(20):e.key==='End'?turnsForTension(120):turnsForTension(this.get().tension)+increments[e.key];this.turn(turns);}
    });
    this.grip.addEventListener('keydown',e=>{
      if(this.disabled)return;
      if(e.key==='Escape'){e.preventDefault();this.cancel();return;}
      if([' ','Enter'].includes(e.key)){e.preventDefault();if(this.active?.kind==='string')this.finish();else this.holdKeyboard();return;}
      if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();if(!this.active)this.holdKeyboard();const g=this.get();this.change({pluck:clamp(g.pluck+(e.key==='ArrowLeft'?-.01:e.key==='ArrowRight'?.01:0),.1,.9),amplitude:clamp(g.amplitude+(e.key==='ArrowUp'?.00005:e.key==='ArrowDown'?-.00005:0),-.002,.002)});this.scene.draw();}
    });
    window.addEventListener('blur',()=>this.cancel());document.addEventListener('visibilitychange',()=>{if(document.hidden)this.cancel();});
    scene.instrument=this;scene.draw();
  }
  setDisabled(value){this.disabled=value;if(value)this.cancel();this.peg.disabled=value;this.grip.disabled=value;this.scene.draw();}
  screen(point){const p=this.scene.project(point),r=this.scene.canvas.getBoundingClientRect();return [r.left+p[0]*r.width/this.scene.canvas.width,r.top+p[1]*r.height/this.scene.canvas.height];}
  hit(event){
    if(this.disabled)return;
    const peg=this.screen(this.keyTip());if(Math.hypot(event.clientX-peg[0],event.clientY-peg[1])<22)return {kind:'peg'};
    const points=this.scene.stringPoints;if(!points)return;
    let best;
    for(let i=0;i<points.length-1;i++){
      const a=this.screen(points[i]),b=this.screen(points[i+1]),dx=b[0]-a[0],dy=b[1]-a[1],t=clamp(((event.clientX-a[0])*dx+(event.clientY-a[1])*dy)/(dx*dx+dy*dy||1),0,1);
      const distance=Math.hypot(event.clientX-a[0]-t*dx,event.clientY-a[1]-t*dy),fraction=(i+t)/(points.length-1);
      if(fraction>=.1&&fraction<=.9&&distance<14&&(!best||distance<best.distance))best={kind:'string',distance,fraction,point:points[i].map((x,k)=>x+t*(points[i+1][k]-x))};
    }
    return best;
  }
  begin(event,forced){
    if(this.disabled||this.active)return false;
    const hit=forced?{kind:forced}:this.hit(event);if(!hit)return false;
    event.preventDefault();event.stopPropagation();
    const world=this.scene.unprojectPlane(event.clientX,event.clientY);if(!world){this.status('Rotate the view to face the string before grabbing it.');return true;}
    const initial={...this.get()};
    this.active={kind:hit.kind,initial,element:event.currentTarget,pointer:event.pointerId,start:[event.clientX,event.clientY],dragging:!this.scene.bench};
    this.active.element.setPointerCapture(event.pointerId);
    if(hit.kind==='peg'){
      this.active.angle=Math.atan2(world[1]-.9,world[0]-(this.start+.08));this.active.turns=turnsForTension(initial.tension);if(this.active.dragging)this.status('Turning the key winds and stretches the string.');
    }else{
      const fraction=hit.fraction??initial.pluck;
      const point=hit.point??this.gripPoint();
      this.active.offset=[world[0]-point[0],world[1]-point[1]];
      if(this.active.dragging){
        this.change({pluck:fraction,amplitude:clamp(point[1]/400,-.002,.002)});
        this.grip.setAttribute('aria-pressed','true');
      }
    }
    this.scene.draw();return true;
  }
  move(event){
    if(!this.active||this.active.keyboard)return false;
    event.preventDefault();const world=this.scene.unprojectPlane(event.clientX,event.clientY);if(!world)return true;
    const a=this.active;
    if(!a.dragging){
      if(Math.hypot(event.clientX-a.start[0],event.clientY-a.start[1])<5)return true;
      a.dragging=true;
      if(a.kind==='string')this.grip.setAttribute('aria-pressed','true');
    }
    if(a.kind==='peg'){
      const angle=Math.atan2(world[1]-.9,world[0]-(this.start+.08));let delta=angle-a.angle;delta=Math.atan2(Math.sin(delta),Math.cos(delta));a.angle=angle;a.turns=boundedTurns(a.turns-delta/(2*Math.PI));this.turn(a.turns);
    }else{
      this.change({pluck:clamp((world[0]-a.offset[0]-this.start)/this.span,.1,.9),amplitude:clamp((world[1]-a.offset[1])/400,-.002,.002)});this.status('String held · pull sideways, then release to hear it.');this.scene.draw();
    }
    return true;
  }
  turn(turns){const t=tuningState(boundedTurns(turns));this.change({tension:clamp(t.tension,20,120)});this.status(`Key ${t.turns.toFixed(2)} turns · tension ${t.tension.toFixed(2)} N. Pluck to hear the tuning.`);this.scene.draw();}
  holdKeyboard(){this.active={kind:'string',initial:{...this.get()},keyboard:true};this.change({});this.grip.setAttribute('aria-pressed','true');this.status('String held · arrows move/pull; Space releases; Escape cancels.');this.scene.draw();}
  detach(){const a=this.active;this.active=undefined;this.grip.setAttribute('aria-pressed','false');if(a?.element?.hasPointerCapture(a.pointer))a.element.releasePointerCapture(a.pointer);return a;}
  finish(){const a=this.detach();if(!a)return;
    if(!a.keyboard&&!a.dragging){this.scene.focusOn('instrument');return;}
    if(a.kind==='string'){
    if(Math.abs(this.get().amplitude)<.00005){this.status('No pluck: pull the string farther before releasing.');return;}
    Promise.resolve(this.release()).catch(e=>this.status('Release failed: '+e.message));
  }this.scene.draw();}
  end(){if(!this.active)return false;this.finish();return true;}
  cancel(){const a=this.detach();if(a&&(a.keyboard||a.dragging)){this.change(a.initial);this.status('Grab cancelled · no release was played.');this.scene.draw();}}
  keyTip(){const angle=-2*Math.PI*turnsForTension(this.get().tension);return [this.start+.08+.23*Math.cos(angle),.9+.23*Math.sin(angle),0];}
  gripPoint(){
    const g=this.get(),points=this.scene.stringPoints;
    if(points){const f=g.pluck*(points.length-1),i=Math.floor(f),t=f-i;return points[i].map((v,k)=>v+t*(points[Math.min(points.length-1,i+1)][k]-v));}
    return [this.start+this.span*g.pluck,g.amplitude*400,0];
  }
  draw(){
    const s=this.scene,g=this.get(),turns=turnsForTension(g.tension),stretch=tuningState(turns).extension,postAngle=-2*Math.PI*turns/TUNER.gearRatio;
    // Enlarged mechanism: the actual 2 mm post radius is used by tuningState.
    const center=[this.start,.35,0],gear=[];
    for(let i=0;i<=48;i++){const a=postAngle+i*Math.PI/24,r=i%3===0?.18:.145;gear.push([center[0]+r*Math.cos(a),center[1]+r*Math.sin(a),0]);}s.line(gear,'#c9b37a',2);
    const coil=Array.from({length:121},(_,i)=>{const a=i/120*6*Math.PI+postAngle;return [this.start+.09*Math.cos(a),.02+i/120*.28,.09*Math.sin(a)];});s.line(coil,'#b9dde0',2);s.line([[this.start,0,0],coil[0]],'#75e4d8',2);
    const tip=this.keyTip(),keyCenter=[this.start+.08,.9,0];s.line([center,keyCenter,tip],'#adbec1',5);
    const angle=-turns*2*Math.PI,tangent=[-Math.sin(angle)*.12,Math.cos(angle)*.12,0];s.line([tip.map((x,i)=>x-tangent[i]),tip.map((x,i)=>x+tangent[i])],'#e3bf7c',9);
    const grip=this.gripPoint();
    if(s.preview||this.active?.kind==='string'){
      const cfg=s.kind==='coupled'?s.setup:(s.preview||s.result?.cfg),width=cfg?.contactWidth??.012,length=cfg?.length??.65;
      const half=this.span*width/length/2,points=s.stringPoints;
      const patch=points?.filter(p=>Math.abs(p[0]-grip[0])<=half);
      if(patch?.length>1)s.line(patch,'#ffdc98',6);
      for(const sign of [-1,1]){const pad=Array.from({length:25},(_,i)=>{const angle=Math.PI*i/24;return [grip[0]+half*Math.cos(angle),grip[1]+sign*(.035+.065*Math.sin(angle)),0];});s.line(pad,this.active?'#ffe4a7':'#d5b979',3);}
    }
    const rect=s.canvas.getBoundingClientRect(),contact=(s.kind==='coupled'?s.setup:(s.preview||s.result?.cfg))?.contactWidth??.012;
    for(const [button,point] of [[this.peg,tip],[this.grip,grip]]){const p=this.screen(point);button.style.left=p[0]-rect.left+'px';button.style.top=p[1]-rect.top+'px';button.disabled=!!this.disabled;}
    const c=this.screen(keyCenter);this.peg.dataset.centerX=c[0]-rect.left;this.peg.dataset.centerY=c[1]-rect.top;this.peg.dataset.turns=turns;this.peg.dataset.tension=g.tension;
    this.grip.dataset.pluck=g.pluck;this.grip.dataset.amplitude=g.amplitude;
    this.readout.textContent=`Key ${turns.toFixed(2)} turns · stretch ${(stretch*1000).toFixed(2)} mm · tension ${g.tension.toFixed(2)} N · grip ${(g.pluck*100).toFixed(1)}% · pull ${(g.amplitude*1000).toFixed(2)} mm · contact ${(contact*1000).toFixed(1)} mm`;
    this.peg.setAttribute('aria-description',`${g.tension.toFixed(2)} newtons, ${turns.toFixed(2)} key turns. Arrow keys rotate ten degrees.`);
  }
}
