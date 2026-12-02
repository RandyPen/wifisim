import {expect,test} from 'bun:test';
import {backhaulMinimum,calculateCoverage,comparisonContext,coverageModel,type CoverageSettings} from './browser-coverage';
import {examples} from './examples';
import {contains,elevations} from './radio';

function configuration(name:string):CoverageSettings{
  const {scene,main,relay}=examples[name];
  return {scene:structuredClone(scene),main,relay,mode:'single',band:5,frequencyMHz:5180,eirp:25,
    backhaulMHz:5180,backhaulEirp:25,antenna:{pattern:'iso',azimuth:0,tilt:0}};
}

test('samples three levels of height on each occupied floor and excludes loft openings',()=>{
  const settings=configuration('loft');
  const grid=calculateCoverage(settings);
  for(const level of [0,1]){
    const points=grid.points.filter(item=>item.point.level===level);
    expect(points.length).toBeGreaterThan(0);
    expect(new Set(points.map(item=>item.z-elevations(settings.scene)[level])).size).toBe(3);
    expect(points.every(item=>Number.isFinite(item.signal))).toBe(true);
  }
  const openings=settings.scene.upperFloors![0].openings;
  expect(grid.points.some(item=>item.point.level===1&&openings.some(opening=>contains(opening,item.point)))).toBe(false);
});

test('an upstairs relay increases available coverage only with viable backhaul',()=>{
  const settings=configuration('duplex');
  const point={...settings.relay,antennaHeight:1.15};
  const direct=coverageModel(settings).signalAt(point);
  const connected=coverageModel({...settings,mode:'repeater',backhaulEirp:40});
  expect(connected.upstream!).toBeGreaterThan(backhaulMinimum);
  expect(connected.signalAt(point)).toBeGreaterThan(direct);
  const disconnected=coverageModel({...settings,mode:'mesh',backhaulEirp:0});
  expect(disconnected.upstream!).toBeLessThan(backhaulMinimum);
  expect(disconnected.signalAt(point)).toBe(direct);
});

test('the probe accounts for all losses on the same link selected for the coverage grid',()=>{
  const settings=configuration('duplex');
  const point={...settings.relay,antennaHeight:1.15};
  const model=coverageModel(settings);
  const {loss,eirp,angleLoss,signal,role}=model.explain(point);
  expect(role).toBe('main');
  expect(loss.floorDb).toBeGreaterThan(0);
  expect(eirp-loss.distanceDb-loss.wallDb-loss.doorDb-loss.floorDb-angleLoss).toBeCloseTo(signal,10);
  expect(signal).toBeCloseTo(model.signalAt(point),10);
  const relay=coverageModel({...settings,mode:'repeater',backhaulEirp:40});
  expect(relay.explain(point).role).toBe('relay');
  expect(relay.explain(point).signal).toBeCloseTo(relay.signalAt(point),10);
});

test('placement comparisons accept a different layout of devices and require the same house and channel',()=>{
  const settings=configuration('loft'), key=comparisonContext(settings);
  expect(comparisonContext({...settings,mode:'repeater',main:settings.relay,eirp:30})).toBe(key);
  expect(comparisonContext({...settings,frequencyMHz:5200})).not.toBe(key);
  settings.scene.walls[0].door!.open=!settings.scene.walls[0].door!.open;
  expect(comparisonContext(settings)).not.toBe(key);
});

test('multiple repeaters choose their strongest compatible router across floors',()=>{
  const settings=configuration('duplex');
  settings.mode='repeater';
  settings.relay={x:2.6,y:2.3,level:0};
  settings.backhaulEirp=10;
  const secondRouter={id:'router-2' as const,point:{x:8.2,y:1.2,level:1},
    access:{frequencyMHz:5180,eirp:25},backhaul:{frequencyMHz:5180,eirp:25}};
  const secondRepeater={id:'repeater-2' as const,point:{x:8.3,y:2,level:1}};
  settings.extras=[{kind:'router',radio:secondRouter},{kind:'repeater',radio:secondRepeater}];
  const model=coverageModel(settings);
  expect(model.backhauls.map(link=>[link.relayId,link.routerId])).toEqual([['relay','main'],['repeater-2','router-2']]);
  expect(model.backhauls.every(link=>link.dbm>=backhaulMinimum)).toBe(true);
  expect(model.explain(secondRouter.point).id).toBe('router-2');
  const incompatible=coverageModel({...settings,extras:[{kind:'router',radio:{...secondRouter,access:undefined}},
    {kind:'repeater',radio:secondRepeater}]});
  expect(incompatible.backhauls[1].routerId).toBe('main');
  expect(incompatible.backhauls[1].dbm).toBeLessThan(backhaulMinimum);
  expect(incompatible.explain(secondRepeater.point).id).toBe('main');
});
