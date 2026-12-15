// The waveform advances only after the corresponding WAV bytes commit.
// Completed files and their mechanical snapshots share one final transaction.
let database;
function open(){
  return database ||= new Promise((resolve,reject)=>{
    const request=indexedDB.open('soundlab-tapes',1);
    request.onupgradeneeded=()=>{for(const name of ['files','takes','catalog'])request.result.createObjectStore(name,{keyPath:'id'});};
    request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
  });
}
async function transaction(names,mode,action){
  const db=await open();return new Promise((resolve,reject)=>{
    const tx=db.transaction(names,mode);let value;
    tx.oncomplete=()=>resolve(value?.result);tx.onabort=()=>reject(tx.error||new Error('Tape write aborted'));tx.onerror=()=>{};
    try{value=action(tx);}catch(error){tx.abort();reject(error);}
  });
}
export async function listTakes(kind){return (await transaction(['catalog'],'readonly',tx=>tx.objectStore('catalog').getAll())).filter(t=>t.kind===kind).sort((a,b)=>a.takeNumber-b.takeNumber);}
export async function readTake(id){
  const result=await transaction(['takes'],'readonly',tx=>tx.objectStore('takes').get(id));
  const file=await transaction(['files'],'readonly',tx=>tx.objectStore('files').get(id));
  if(!result||!file)throw new Error('Saved tape file is missing.');
  return {result:result.result,wav:await file.blob.arrayBuffer()};
}
export async function writeTake(result,onCommit,{durationMs=0,meta={}}={}){
  const started=performance.now();
  const t=result.recording,id=crypto.randomUUID(),created=Date.now(),parts=[t.wav.slice(0,44)];
  const chunkSamples=Math.max(1,Math.ceil(t.samples/48)),frame=2*(t.channels||1);
  for(let from=0;from<t.samples;from+=chunkSamples){
    const end=Math.min(t.samples,from+chunkSamples);parts.push(t.wav.slice(44+from*frame,44+end*frame));
    await transaction(['files'],'readwrite',tx=>tx.objectStore('files').put({id,blob:new Blob(parts,{type:'audio/wav'})}));
    onCommit(end);
    // Pace actual commits for inspection; never announce bytes before they exist.
    do{await new Promise(resolve=>requestAnimationFrame(resolve));}while(performance.now()<started+durationMs*end/t.samples);
  }
  const entry={id,created,kind:t.kind,takeNumber:t.takeNumber,samples:t.samples,sampleRate:t.sampleRate,duration:t.duration,bytes:t.wav.byteLength,hasMic:!!result.micRecording,...meta};
  await transaction(['files','takes','catalog'],'readwrite',tx=>{
    tx.objectStore('files').put({id,blob:new Blob(parts,{type:'audio/wav'})});
    tx.objectStore('takes').put({id,result});tx.objectStore('catalog').put(entry);
  });return entry;
}
export function wavAudio(wav){
  const view=new DataView(wav),count=view.getUint16(22,true),samples=view.getUint32(40,true)/(2*count);
  const channels=Array.from({length:count},()=>new Float32Array(samples));
  for(let i=0;i<samples;i++)for(let c=0;c<count;c++)channels[c][i]=view.getInt16(44+2*(i*count+c),true)/32768;
  return {audio:channels[0],channels,samples,sampleRate:view.getUint32(24,true)};
}
