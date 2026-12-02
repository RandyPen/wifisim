import {expect,test} from 'bun:test';
import {examples} from './examples';
import {parsePlacement,placementTarget,type Placement,type PlacementPlan} from './placement';

test('candidate rules enforce floor, power location, distance and wired access',()=>{
  const loft=examples.loft;
  const {candidates}=loft.placement!;
  const settings:Placement={rule:'candidates',heightLocked:false,ethernetRequired:false};
  expect(placementTarget({x:4.9,y:3.2},settings,candidates)).toBe(candidates[1]);
  expect(placementTarget({x:5.5,y:5.3},settings,candidates)).toBeUndefined();
  expect(placementTarget({x:5.5,y:5.3,level:1},settings,candidates)).toBe(candidates[2]);
  expect(placementTarget({x:4.75,y:3.15},{...settings,ethernetRequired:true},candidates)).toBeUndefined();
  expect(placementTarget(loft.main,{...settings,rule:'fixed'},candidates)).toBeUndefined();
});

test('exported layouts preserve placement locks and reject candidates over the loft opening',()=>{
  const loft=examples.loft;
  const plan:PlacementPlan={version:1,main:loft.main,relay:loft.relay,candidates:loft.placement!.candidates,
    focus:loft.placement!.focus,bearingLocked:true,azimuth:15,tilt:0,
    settings:{main:{rule:'fixed',heightLocked:true,ethernetRequired:true},relay:{rule:'candidates',heightLocked:false,ethernetRequired:false}}};
  expect(parsePlacement(JSON.parse(JSON.stringify(plan)),loft.scene)).toEqual(plan);
  const invalid={...plan,candidates:[{x:4.75,y:5,level:1,label:'挑空',ethernet:false}]};
  expect(()=>parsePlacement(invalid,loft.scene)).toThrow();
});

test('multi-device exports preserve models and independently locked placements',()=>{
  const loft=examples.loft, settings:Placement={rule:'free',heightLocked:false,ethernetRequired:false};
  const plan:PlacementPlan={version:1,main:loft.main,relay:loft.relay,candidates:[],bearingLocked:false,azimuth:0,tilt:0,
    settings:{main:settings,relay:settings},network:{mode:'repeater',band:5,primaryPower:20,devices:[
      {id:'router-2',point:{x:7,y:2,level:1},profile:'tplink-archer-c7-v5-us',placement:{...settings,rule:'fixed'}},
      {id:'repeater-2',point:{x:3.5,y:3},placement:settings}
    ]}};
  expect(parsePlacement(JSON.parse(JSON.stringify(plan)),loft.scene)).toEqual(plan);
  const duplicate=structuredClone(plan);
  duplicate.network!.devices.push(duplicate.network!.devices[0]);
  expect(()=>parsePlacement(duplicate,loft.scene)).toThrow();
});
