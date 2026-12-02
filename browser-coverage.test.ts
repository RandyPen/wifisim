import {expect,test} from 'bun:test';
import {backhaulMinimum,calculateCoverage,coverageModel,type CoverageSettings} from './browser-coverage';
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
