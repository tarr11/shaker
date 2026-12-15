import {microphoneLabel,pressureVolumeFor} from './board-radiation.js';

export function createPressureInspector(scene,panel,onSample){
  const slider=panel.querySelector('input'),output=panel.querySelector('output');
  let result,volume,previousTime,mic;

  function render(){
    const sample=Number(slider.value);
    const pressure=mic.pressure[sample],milliseconds=sample/volume.sampleRate*1000;
    output.textContent=`${milliseconds.toFixed(3)} ms · mic ${microphoneLabel(mic.distance)} · ${(pressure*1000).toFixed(1)} mPa`;
    output.dataset.sample=String(sample);
    output.dataset.pressure=String(pressure);
    scene.pressureInspection={sample,volume,mic};
    scene.setTime(sample/volume.sampleRate);
    onSample(result.airMics,{sample,mic});
  }
  function close(){
    if(panel.hidden)return;
    panel.hidden=true;
    scene.pressureInspection=undefined;
    scene.setTime(previousTime);
  }
  slider.oninput=()=>{scene.stopPressurePlayback?.();render();};
  return {close,
    suspend(){scene.pressureInspection=undefined;},
    resume(){
      if(!panel.hidden)render();
    },
    open(recording,distance){
      if(!panel.hidden)return;
      previousTime=scene.time;
      if(result!==recording){volume=pressureVolumeFor(recording);result=recording;}
      mic=result.airMics.find(m=>m.distance===distance);
      slider.max=String(volume.inspectionLastSample);
      let peakSample=0;
      for(let i=1;i<=volume.inspectionLastSample;i++){
        if(Math.abs(mic.pressure[i])>Math.abs(mic.pressure[peakSample]))peakSample=i;
      }
      slider.value=String(peakSample);
      panel.hidden=false;
      render();
    },
    setDistance(distance){
      if(panel.hidden)return;
      mic=result.airMics.find(m=>m.distance===distance);
      render();
    },
  };
}
