import {expect,test} from 'bun:test';
import {examples} from './examples';
import {rayTracePackage} from './ray-export';
import {parseTrace,summarizeTrace} from './trace-display';
import loft from './solver-examples/loft-5ghz.json';

test('loads actual example data and separates floors and missing coverage samples',()=>{
  const {scene,main}=examples.loft;
  const source=parseTrace(loft,scene,rayTracePackage(scene,main,5,20).sceneId,'test');
  expect(source.complete).toBe(true);
  expect(source.points.length).toBeGreaterThan(400);
  const total=summarizeTrace(source,scene,-67);
  expect(total).toHaveLength(2);
  expect(total.every(row=>row.total>40&&row.good+row.missing<=row.total)).toBe(true);
  const missing=parseTrace({...loft,points:[[1,2,1.15,null],[2,2,1.15,-55]]},scene,loft.sceneId,'test');
  expect(summarizeTrace(missing,scene,-67)[0]).toEqual({good:1,total:2,missing:1});
  expect(()=>parseTrace(loft,scene,'wrong','test')).toThrow();
});

import {archerC7,c7Channel} from './router-profile';
import c7A24 from './solver-examples/c7-apartment-24ghz.json';
import c7A5 from './solver-examples/c7-apartment-5ghz.json';
import c7L24 from './solver-examples/c7-loft-24ghz.json';
import c7L5 from './solver-examples/c7-loft-5ghz.json';

test('C7 dual-band examples match the certified laboratory radio settings',()=>{
  for(const [house,band,result] of [['apartment',2.4,c7A24],['apartment',5,c7A5],['loft',2.4,c7L24],['loft',5,c7L5]] as const){
    const {scene,main}=examples[house],row=c7Channel(band)!;
    const pack=rayTracePackage(scene,main,band,20,undefined,archerC7.id);
    expect(pack.device?.fccId).toBe('TE7C7V5');
    expect(pack.frequencyMHz).toBe(row.frequencyMHz);
    expect(pack.transmitter.powerDbm).toBe(row.powerDbm);
    expect(pack.transmitter.antenna.peakGainDbi).toBe(row.peakGainDbi);
    expect(pack.transmitter.antenna.pattern).toBe('certified_gain_envelope');
    expect(parseTrace(result,scene,pack.sceneId,'test').points.length).toBeGreaterThan(400);
    expect(rayTracePackage(scene,main,band,20,undefined).sceneId).not.toBe(pack.sceneId);
    const sum=10*Math.log10(row.portPowerDbm.reduce((total,dbm)=>total+10**(dbm/10),0));
    expect(Math.abs(sum-row.powerDbm)).toBeLessThan(.01);
  }
  expect(()=>rayTracePackage(examples.loft.scene,examples.loft.main,6,20,undefined,archerC7.id)).toThrow();
});
