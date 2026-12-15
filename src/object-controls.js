// Parameter sliders in a flat overlay panel over the 3D scene. Each row shows
// the name, the current value and a range slider; the panel can be collapsed.
export class ObjectControls {
  constructor(scene, definitions, {changed=()=>{}}={}) {
    this.scene=scene;this.definitions=definitions;this.changed=changed;
    const wrapper=document.createElement('div');wrapper.className='scene-object';
    scene.canvas.before(wrapper);wrapper.append(scene.canvas);
    this.layer=document.createElement('div');this.layer.className='control-overlay';
    const toggle=document.createElement('button');toggle.type='button';toggle.className='control-overlay-toggle';toggle.setAttribute('aria-expanded','true');toggle.textContent='Controls ▾';
    const list=document.createElement('div');list.className='control-overlay-list';
    toggle.onclick=()=>{const open=list.hidden;list.hidden=!open;toggle.setAttribute('aria-expanded',String(open));toggle.textContent=open?'Controls ▾':'Controls ▸';};
    this.layer.append(toggle,list);wrapper.append(this.layer);
    this.items=definitions.map(def=>{
      const row=document.createElement('label');row.className='control-row';row.dataset.control=def.id;
      const name=document.createElement('span');name.textContent=def.label.replace(/\s*[↕↔]$/,'');
      const output=document.createElement('output');
      const input=document.createElement('input');input.type='range';input.setAttribute('aria-label',def.label);input.dataset.control=def.id;
      if(def.values){input.min=0;input.max=def.values.length-1;input.step=1;}else{input.min=def.min;input.max=def.max;input.step=def.step;}
      row.append(name,output,input);list.append(row);
      const item={...def,row,button:input,output};
      input.addEventListener('input',()=>this.set(item,def.values?def.values[Number(input.value)]:Number(input.value)));
      return item;
    });
    scene.controls=this;
    scene.draw();
  }
  set(item,value){
    if(this.disabled||item.disabled?.()||!Number.isFinite(value))return;
    const snapped=item.values?item.values.reduce((a,b)=>Math.abs(b-value)<Math.abs(a-value)?b:a):Math.round((value-item.min)/item.step)*item.step+item.min;
    const next=Math.max(item.min,Math.min(item.max,Number(snapped.toFixed(6))));
    if(next===item.get())return;
    item.set(next);this.changed(item);this.scene.draw();
  }
  setDisabled(disabled){this.disabled=disabled;this.scene.draw();}
  draw(){
    const overview=this.scene.bench&&this.scene.focus==='bench'&&!this.scene.zoomedFromOverview;
    this.layer.hidden=overview;if(overview)return;
    for(const item of this.items){
      const value=item.get(),text=item.format?item.format(value):`${value}${item.unit||''}`;
      item.output.textContent=text;
      const position=item.values?item.values.indexOf(value):value;
      if(document.activeElement!==item.button)item.button.value=position;
      item.button.disabled=!!(this.disabled||item.disabled?.());
      item.button.setAttribute('aria-valuetext',text);
    }
  }
}
export const SPEEDS=[.01,.1,.25,1];
