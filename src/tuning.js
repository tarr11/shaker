// Quasi-static axial elasticity of an unwound steel string. The freely
// stretched span is L; at zero turns its natural length is also L.
export const TUNER={length:.65,linearDensity:.000398,materialDensity:7850,young:200e9,radius:.002,gearRatio:18,minTension:20,maxTension:120};
export function tuningState(turns, model=TUNER){
  if(!Number.isFinite(turns))throw new Error('Key turns must be finite.');
  const area=model.linearDensity/model.materialDensity;
  const takeup=2*Math.PI*model.radius*turns/model.gearRatio;
  const naturalLength=model.length-takeup;
  if(naturalLength<=0)throw new Error('Winding exceeds the available string length.');
  const strain=Math.max(0,model.length/naturalLength-1);
  return {turns,postTurns:turns/model.gearRatio,takeup,naturalLength,strain,extension:Math.max(0,model.length-naturalLength),area,tension:model.young*area*strain};
}
export function turnsForTension(tension,model=TUNER){
  const axialStiffness=model.young*model.linearDensity/model.materialDensity;
  return (model.length-model.length/(1+tension/axialStiffness))*model.gearRatio/(2*Math.PI*model.radius);
}
export function boundedTurns(turns,model=TUNER){return Math.max(turnsForTension(model.minTension,model),Math.min(turnsForTension(model.maxTension,model),turns));}
