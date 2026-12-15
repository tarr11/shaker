// Explicit weak-loading transducer circuits and a fixed-range ADC.
// Parameters are illustrative physical values, not fitted audio corrections.
export const PIEZO=Object.freeze({chargeSensitivity:300e-12,capacitance:2e-9,inputResistance:10e6,gain:4,fullScale:1});
export const MAGNETIC=Object.freeze({turns:1000,fluxGradient:50e-6,coilResistance:6000,inductance:2,inputResistance:1e6,gain:4,fullScale:1});
// Ideal flat omnidirectional pressure condenser into a fixed-gain recorder input.
// 10 mV/Pa × 12.5 into ±1 V puts 8 Pa at full scale. No self-noise, proximity or
// capsule-size effects are modeled.
export const MICROPHONE=Object.freeze({sensitivity:.01,gain:12.5,fullScale:1});
export function recordMicrophone(mic,takeNumber=1,p=MICROPHONE){
  const voltage=Float32Array.from(mic.pressure,x=>x*p.sensitivity),adc=quantize(voltage,p);
  return {kind:'mic',distance:mic.distance,takeNumber,sampleRate:mic.sampleRate,bits:16,channels:1,samples:voltage.length,duration:voltage.length/mic.sampleRate,parameters:p,pressure:mic.pressure,voltage,...adc,wav:pcmWav(adc.codes,mic.sampleRate)};
}
export function pcmWav(codes,sampleRate){
  const buffer=new ArrayBuffer(44+codes.length*2),v=new DataView(buffer);
  const str=(offset,s)=>[...s].forEach((c,i)=>v.setUint8(offset+i,c.charCodeAt(0)));
  str(0,'RIFF');v.setUint32(4,buffer.byteLength-8,true);str(8,'WAVE');str(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,sampleRate,true);v.setUint32(28,sampleRate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);str(36,'data');v.setUint32(40,codes.length*2,true);codes.forEach((x,i)=>v.setInt16(44+2*i,x,true));return buffer;
}
export function quantize(voltage,{gain=4,fullScale=1}={}){
  if(!(gain>0&&fullScale>0&&Number.isFinite(gain)&&Number.isFinite(fullScale)))throw new Error('Invalid recorder voltage range or gain.');
  const codes=new Int16Array(voltage.length),audio=new Float32Array(voltage.length),inputVoltage=new Float32Array(voltage.length);let clipped=0,peak=0;
  for(let i=0;i<voltage.length;i++){
    if(!Number.isFinite(voltage[i]))throw new Error('Pickup produced a non-finite voltage.');
    const input=voltage[i]*gain,raw=Math.round(input/fullScale*32768);inputVoltage[i]=input;peak=Math.max(peak,Math.abs(input));
    if(raw>32767||raw< -32768)clipped++;
    codes[i]=Math.max(-32768,Math.min(32767,raw));audio[i]=codes[i]/32768;
  }
  return {codes,audio,inputVoltage,clipped,peak,gain,fullScale};
}
export function piezoVoltage(force,rate,p=PIEZO){
  const dt=1/rate,tau=p.capacitance*p.inputResistance,x=dt/tau,decay=Math.exp(-x),slope=-Math.expm1(-x)/x,voltage=new Float32Array(force.length),chargeChange=new Float32Array(force.length);let v=0,loss=0;
  for(let i=1;i<force.length;i++){
    // Exact circuit solution for linearly interpolated force on this interval:
    // C dV/dt + V/R = d33 dF/dt. A long static hold has V(0)=0.
    const previous=v;v=decay*v+p.chargeSensitivity/p.capacitance*(force[i]-force[i-1])*slope;
    voltage[i]=v;chargeChange[i]=p.chargeSensitivity*(force[i]-force[0]);loss+=dt*(previous*previous+previous*v+v*v)/(3*p.inputResistance);
  }
  const stored=.5*p.capacitance*v*v;
  return {voltage,chargeChange,loadEnergy:loss+stored};
}
export function magneticVoltage(velocity,rate,p=MAGNETIC){
  const total=p.coilResistance+p.inputResistance,tau=p.inductance/total,dt=1/rate,decay=Math.exp(-dt/tau),a=-Math.expm1(-dt/tau),ramp=1-tau/dt*a,voltage=new Float32Array(velocity.length),emf=new Float32Array(velocity.length);let current=0,previousE=0,loss=0;
  for(let i=0;i<velocity.length;i++){
    const e=-p.turns*p.fluxGradient*velocity[i],previous=current;emf[i]=e;
    if(i>0)current=decay*current+(previousE*a+(e-previousE)*ramp)/total;
    voltage[i]=p.inputResistance*current;loss+=dt*total*(previous*previous+previous*current+current*current)/3;previousE=e;
  }
  return {voltage,emf,loadEnergy:loss+.5*p.inductance*current*current};
}
export function recordPickup(result,kind,takeNumber=1){
  const rate=result.cfg.sampleRate,parameters=kind==='piezo'?PIEZO:MAGNETIC;
  const source=kind==='piezo'?result.bridgeForce:result.velocity;
  if(!source)throw new Error('The pickup has no mechanical input. Recompute the simulation.');
  const circuit=kind==='piezo'?piezoVoltage(source,rate):magneticVoltage(source,rate),adc=quantize(circuit.voltage,parameters);
  return {kind,takeNumber,sampleRate:rate,bits:16,channels:1,samples:source.length,duration:source.length/rate,parameters,mechanicalInput:source,...circuit,...adc,wav:pcmWav(adc.codes,rate)};
}
export function recordingMetadata(take){return {kind:take.kind,takeNumber:take.takeNumber,sampleRate:take.sampleRate,bits:take.bits,channels:take.channels,samples:take.samples,duration:take.duration,parameters:take.parameters,clipped:take.clipped,peakInputVolts:take.peak,estimatedPickupLoadEnergy:take.loadEnergy,voltage:Array.from(take.voltage),chargeChangeC:take.chargeChange?Array.from(take.chargeChange):undefined,inducedEmfV:take.emf?Array.from(take.emf):undefined,adcInputVolts:Array.from(take.inputVoltage),pcmCodes:Array.from(take.codes)};}
// Interleaved multichannel 16-bit PCM: one channel per recorder track.
export function multitrackWav(tracks,sampleRate){
  const channels=tracks.length,frames=tracks[0].length,buffer=new ArrayBuffer(44+frames*channels*2),v=new DataView(buffer);
  const str=(offset,s)=>[...s].forEach((c,i)=>v.setUint8(offset+i,c.charCodeAt(0)));
  str(0,'RIFF');v.setUint32(4,buffer.byteLength-8,true);str(8,'WAVE');str(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,channels,true);v.setUint32(24,sampleRate,true);v.setUint32(28,sampleRate*2*channels,true);v.setUint16(32,2*channels,true);v.setUint16(34,16,true);str(36,'data');v.setUint32(40,frames*channels*2,true);
  for(let i=0;i<frames;i++)for(let c=0;c<channels;c++)v.setInt16(44+2*(i*channels+c),tracks[c][i],true);
  return buffer;
}
// Two-track take: track 1 is the pickup input, track 2 the mic input. The
// pickup fields stay at the top level so single-track displays keep working.
export function attachMicTrack(take,mic){
  if(mic.samples!==take.samples||mic.sampleRate!==take.sampleRate)throw new Error('Mic and pickup tracks must share the sample clock.');
  take.tracks=[{name:take.kind==='piezo'?'Piezo':'Magnetic',input:'PICKUP INPUT',codes:take.codes,audio:take.audio,clipped:take.clipped},
    {name:'Mic',input:'MIC INPUT',codes:mic.codes,audio:mic.audio,clipped:mic.clipped,distance:mic.distance}];
  take.channels=2;take.wav=multitrackWav([take.codes,mic.codes],take.sampleRate);return take;
}
// Unity-gain sum of the enabled tracks, as a mixing desk would; no limiter.
export function mixTracks(tracks,enabled=tracks.map(()=>true)){
  const out=new Float32Array(tracks[0].audio.length);
  tracks.forEach((track,c)=>{if(enabled[c])for(let i=0;i<out.length;i++)out[i]+=track.audio[i];});
  return out;
}
export function recordingBuffer(context,take,enabled){const audio=take.tracks?mixTracks(take.tracks,enabled):take.audio,lead=Math.round(.35*take.sampleRate),buffer=context.createBuffer(1,audio.length+Math.round(.6*take.sampleRate),take.sampleRate);buffer.getChannelData(0).set(audio,lead);return buffer;}
