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

import {archerC7,c7Channel,routerProfiles} from './router-profile';
import c7A24 from './solver-examples/c7-apartment-24ghz.json';
import c7A5 from './solver-examples/c7-apartment-5ghz.json';
import c7L24 from './solver-examples/c7-loft-24ghz.json';
import c7L5 from './solver-examples/c7-loft-5ghz.json';
import catalogApartment from './solver-examples/catalog-apartment.json';
import catalogLoft from './solver-examples/catalog-loft.json';
import pathsApartment from './solver-examples/paths-apartment.json';
import pathsLoft from './solver-examples/paths-loft.json';
import demoDefaults from './solver-examples/demo-defaults.json';
import {exampleTraces} from './example-traces';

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

test('catalog results match each router and its supported bands in both demo homes',()=>{
  for(const [home,results] of [['apartment',catalogApartment],['loft',catalogLoft]] as const){
    const {scene,main}=examples[home];
    const matched=new Set<string>();
    for(const profile of routerProfiles.slice(1)) for(const band of [2.4,5,6] as const){
      const channel=profile.channels[band];
      const input=()=>rayTracePackage(scene,main,band,20,undefined,profile.id);
      if(!channel){expect(input).toThrow();continue;}
      const pack=input();
      const run=results.find(result=>result.sceneId===pack.sceneId);
      expect(run).toBeDefined();
      expect(run!.deviceId).toBe(profile.id);
      expect(run!.frequencyMHz).toBe(channel.frequencyMHz);
      expect(pack.transmitter.powerDbm).toBe(channel.powerDbm);
      const sum=10*Math.log10(channel.portPowerDbm.reduce((total,dbm)=>total+10**(dbm/10),0));
      expect(Math.abs(sum-channel.powerDbm)).toBeLessThan(.02);
      const trace=parseTrace(run,scene,pack.sceneId,'test');
      expect(trace.complete).toBe(true);
      expect(trace.points.some(point=>point.signal!==null)).toBe(true);
      matched.add(pack.sceneId);
    }
    expect(matched.size).toBe(results.length);
  }
});

test('both coverage solvers use the same sample locations in the demo scenes',()=>{
  for(const [home,paths,maps] of [
    ['apartment',pathsApartment,[c7A24,c7A5,...catalogApartment]],
    ['loft',pathsLoft,[c7L24,c7L5,...catalogLoft]]
  ] as const){
    const {scene}=examples[home];
    expect(paths).toHaveLength(4);
    for(const run of paths){
      const path=parseTrace(run,scene,run.sceneId,'test');
      const map=parseTrace(maps.find(result=>result.sceneId===run.sceneId),scene,run.sceneId,'test');
      expect(path.solver).toBe('paths');
      expect(path.bandwidthMHz).toBe(20);
      expect(map.solver).toBe('radio-map');
      expect(path.points.map(({point,z})=>[point.x,point.y,z])).toEqual(map.points.map(({point,z})=>[point.x,point.y,z]));
      expect(path.points.filter(point=>point.signal!==null)).not.toHaveLength(0);
      expect(()=>parseTrace({...run,bandwidthMHz:undefined},scene,run.sceneId,'test')).toThrow();
    }
  }
});

test('every remaining demo has both solvers available at the default configuration',()=>{
  for(const [home,runs] of Object.entries(demoDefaults)){
    const {scene,main}=examples[home];
    const {sceneId}=rayTracePackage(scene,main,5,20,undefined,archerC7.id);
    const [map,paths]=runs.map(run=>parseTrace(run,scene,sceneId,'test'));
    expect(map.solver).toBe('radio-map');
    expect(paths.solver).toBe('paths');
    expect(map.points.length).toBeGreaterThan(100);
    expect(paths.points.map(({point,z})=>[point.x,point.y,z])).toEqual(map.points.map(({point,z})=>[point.x,point.y,z]));
  }
});

test('every example, stock router and supported band has a default coverage run',()=>{
  for(const [home,{scene,main}] of Object.entries(examples)){
    for(const router of routerProfiles) for(const band of [2.4,5,6] as const){
      if(!router.channels[band]) continue;
      const {sceneId}=rayTracePackage(scene,main,band,20,undefined,router.id);
      const matches=exampleTraces[home].filter(run=>run.sceneId===sceneId&&(run.solver??'radio-map')==='radio-map');
      expect(matches).toHaveLength(1);
      const trace=parseTrace(matches[0],scene,sceneId,'test');
      expect(trace.complete&&trace.points.some(point=>point.signal!==null)).toBe(true);
    }
  }
});
