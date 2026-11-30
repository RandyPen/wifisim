import {expect,test} from 'bun:test';
import {examples} from './examples';
import {csvHeader,fitAndEvaluate,parseMeasurements,parsePredictions,sampleMeasurements,stats,validationReference} from './validation';
import {rayTracePackage} from './ray-export';

const {scene,main}=examples.loft;
const measurements=()=>parseMeasurements(sampleMeasurements(scene,main,5,20),scene);

test('scores held-out points without using their measured readings to calibrate either model',()=>{
  const inputs=measurements();
  const predictions=inputs.map((_,index)=>({index,value:-55-index}));
  const before=fitAndEvaluate(inputs,scene,main,5,20,predictions,5180);
  const updated=inputs.map(row=>row.split==='holdout'?{...row,measured:row.measured-12}:row);
  const after=fitAndEvaluate(updated,scene,main,5,20,predictions,5180);
  const [a,b]=[before,after].map(rows=>rows.filter(row=>row.split==='holdout'));
  expect(a.map(row=>row.corrected)).toEqual(b.map(row=>row.corrected));
  expect(a.map(row=>row.rayCorrected)).toEqual(b.map(row=>row.rayCorrected));
  expect(stats(a,'rayCorrected',-67).mae).not.toBe(stats(b,'rayCorrected',-67).mae);
});

test('predictor receives identical input when only reference RSSI or split changes',()=>{
  const rows=measurements(),{sceneId}=rayTracePackage(scene,main,5,20);
  const first=validationReference(sceneId,rows,5180,20,scene);
  expect(JSON.stringify(first)).not.toContain('measured');
  expect(JSON.stringify(first)).not.toContain('holdout');
  expect(validationReference(sceneId,rows.map(row=>({...row,measured:-70,split:'holdout'})),5180,20,scene)).toEqual(first);
  expect(validationReference(sceneId,rows,5200,20,scene).id).not.toBe(first.id);
});

test('rejects duplicate samples and mismatched prediction files',()=>{
  const duplicate=csvHeader+'\n1,1,1,1.15,-53,calibration\n1,1,1,1.15,-50,holdout\n1,2,1,1.15,-70,holdout';
  expect(()=>parseMeasurements(duplicate,scene)).toThrow(/出现多次/);
  const expected={sceneId:'scene',id:'exp',count:2};
  const data={format:'wifisim-validation-predictions-v1',sceneId:'scene',evaluationId:'exp',predictions:[{index:0,value:-54},{index:1,value:null}]};
  expect(parsePredictions(data,expected)).toEqual(data.predictions);
  expect(()=>parsePredictions(data,{...expected,id:'old'})).toThrow();
  expect(()=>parsePredictions({...data,predictions:[{index:0,value:-54},{index:0,value:-60}]},expected)).toThrow();
});
