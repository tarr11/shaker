import test from 'node:test';import assert from 'node:assert/strict';
import {renderVoice,areaFunction,formants,VOWELS,VOWEL_TARGETS} from '../src/voice.js';
test('vowel area functions give measured male formants (Peterson & Barney) within 3%',()=>{
  for(const [v,t] of Object.entries(VOWEL_TARGETS)){const F=formants(areaFunction(VOWELS[v],44),.175);
    t.forEach((f,i)=>assert.ok(Math.abs(F[i]/f-1)<.03,`${v} F${i+1} ${F[i]} vs ${f}`));}
});
test('the folds self-oscillate at speaking pitch; size and gas change the voice as physics says',()=>{
  const adult=renderVoice({vowel:'a',seconds:.6}),child=renderVoice({voice:'child',vowel:'a',seconds:.6}),helium=renderVoice({voice:'helium',vowel:'a',seconds:.6});
  assert.ok(adult.f0>110&&adult.f0<160,`adult ${adult.f0}`);
  assert.ok(child.f0>250&&child.f0<350,`child ${child.f0}`);
  // Helium raises the formants far more than the pitch: the folds are the same
  // (the lighter gas loads them less, so the pitch rises a little).
  assert.ok(Math.abs(helium.f0/adult.f0-1)<.2,`helium ${helium.f0}`);
  const giant=renderVoice({voice:'giant',vowel:'a',seconds:1.2});
  assert.ok(giant.f0>30&&giant.f0<80,`giant ${giant.f0}`);
});
test('the folds can vibrate without closing (soft phonation) and the singer tracks a pitch contour',()=>{
  const soft=renderVoice({vowel:'a',seconds:.8,pressure:400,fold:{gapBack:1e-3}});
  assert.ok(soft.f0>90&&soft.f0<150&&soft.closedFraction<.02,`f0 ${soft.f0} closed ${soft.closedFraction}`);
  const tracked=renderVoice({vowel:'a',seconds:1,f0Contour:new Float32Array(100).fill(117),wander:0,jitter:0});
  const late=tracked.cycles.filter(c=>c.t>.6),mean=late.reduce((a,c)=>a+c.f0,0)/late.length;
  assert.ok(Math.abs(mean/117-1)<.02,`tracked ${mean}`);
});
