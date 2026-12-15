// One audio-clock timeline for sound and graphics, including source lead-in,
// repetitions, playback speed, device latency, pause/stop and end cleanup.
export function timelineTime(bufferTime, starts, duration) {
  let last=0;
  for(const start of starts){if(bufferTime<start)return last;if(bufferTime<=start+duration)return bufferTime-start;last=duration;}
  return last;
}
export function playScene(context, buffer, {speed=1, starts=[.35], duration, update, ended}) {
  const source=context.createBufferSource();source.buffer=buffer;source.playbackRate.value=speed;source.connect(context.destination);
  const start=context.currentTime+.05;let raf,finished=false,stopped=false;
  function tick(){
    const stamp=context.getOutputTimestamp?.();
    const clock=stamp?.contextTime>0?stamp.contextTime:Math.max(0,context.currentTime-(context.outputLatency||context.baseLatency||0));
    const t=timelineTime((clock-start)*speed,starts,duration);update(t);raf=requestAnimationFrame(tick);
  }
  function finish(){if(finished)return;finished=true;cancelAnimationFrame(raf);source.disconnect();ended?.(stopped);}
  source.onended=finish;
  source.start(start);tick();
  return {source,stop(){if(!finished){stopped=true;source.stop();finish();}},get speed(){return speed;}};
}
