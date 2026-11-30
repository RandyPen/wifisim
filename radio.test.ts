import {expect,test} from 'bun:test';
import {examples} from './examples';
import {correction,coverageByFloor,cutDoor,estimate,neutralBias,parseScene,placeRelay,received,type Scene,type Wall} from './radio';

const twoFloors:Scene={
  width:8,depth:8,height:3,rooms:[{name:'客厅',x:0,y:0,w:8,h:8}],walls:[],notes:[],
  upperFloors:[{name:'二楼',height:2.5,slab:'concrete',openings:[],rooms:[{name:'书房',x:0,y:0,w:8,h:8}],walls:[]}]
};
const main={x:2,y:2},upper={x:2,y:2,level:1};

test('each preset validates and generates one coverage result per floor',()=>{
  for(const entry of Object.values(examples)){
    const scene=parseScene(structuredClone(entry.scene));
    const results=coverageByFloor(scene,entry.main,entry.relay,5,'single');
    expect(results).toHaveLength(1+(scene.upperFloors?.length??0));
    expect(results.every(result=>result.total>0&&result.percent>=0&&result.percent<=100)).toBe(true);
  }
});

test('an aligned opening removes slab attenuation in both directions',()=>{
  const open=structuredClone(twoFloors);
  open.upperFloors![0].openings=[{x:1,y:1,w:2,h:2}];
  const wood=structuredClone(twoFloors);
  wood.upperFloors![0].slab='wood';
  for(const [from,to] of [[main,upper],[upper,main]]){
    const concrete=estimate(twoFloors,from,to,5);
    expect(estimate(open,from,to,5)-concrete).toBeCloseTo(22);
    expect(estimate(wood,from,to,5)-concrete).toBeCloseTo(12);
  }
  expect(estimate(open,main,upper,5)).toBeLessThan(estimate(open,main,main,5));
});

test('a loft without a slab at the crossing adds no slab loss',()=>{
  const loft=structuredClone(twoFloors);
  loft.upperFloors![0].rooms=[{name:'夹层',x:4,y:0,w:4,h:8}];
  const target={x:4.3,y:2,level:1};
  expect(estimate(loft,main,target,5)-estimate(twoFloors,main,target,5)).toBeCloseTo(22);
});

test('calibration separates same-floor and cross-floor data and excludes validation',()=>{
  const readings=[
    {point:main,signal:estimate(twoFloors,main,main,5)+4,validation:false},
    {point:upper,signal:estimate(twoFloors,main,upper,5)-7,validation:false},
    {point:{x:4,y:4},signal:-110,validation:true}
  ];
  const bias=correction(readings,twoFloors,main,5,20);
  expect(bias.same).toBeCloseTo(4);
  expect(bias.cross).toBeCloseTo(-7);
});

test('wireless nodes require backhaul and repeater and Mesh share the same radio model',()=>{
  for(const scene of [twoFloors,examples.loft.scene]){
    expect(received(scene,main,upper,upper,5,'mesh')).toBe(received(scene,main,upper,upper,5,'repeater'));

  }
  const blocked={x:7,y:7,level:1};
  expect(estimate(twoFloors,main,blocked,5,0)).toBeLessThan(-75);
  expect(received(twoFloors,main,blocked,blocked,5,'mesh',0)).toBe(received(twoFloors,main,blocked,blocked,5,'single',0));
  const {scene,main:router}=examples.duplex;
  const best=placeRelay(scene,router,5,'mesh',20,neutralBias,-67);
  expect(best?.upstream).toBeGreaterThanOrEqual(-68);
});

test('height-specific sampling keeps wall loss at equal antenna heights',()=>{
  const scene=structuredClone(twoFloors);
  scene.walls=[{a:{x:3,y:0},b:{x:3,y:8},material:'brick'}];
  const point={x:5,y:2,antennaHeight:1.3};
  const clear=estimate(twoFloors,main,point,5);
  expect(estimate(scene,main,point,5)).toBeCloseTo(clear-11);
  expect(estimate(twoFloors,main,{...point,antennaHeight:2.8},5)).toBeLessThan(clear);
});

test('opening a door affects only paths within the opening height',()=>{
  const floor=structuredClone(twoFloors);
  const solid:Wall={a:{x:3,y:0},b:{x:3,y:8},material:'brick'};
  floor.walls=cutDoor(solid,.25,1,3);
  const door=floor.walls[1].door!;
  const across={x:4,y:2},high={...across,antennaHeight:2.95},beside={x:4,y:3.8};
  const closed=estimate(floor,main,across,5);
  const aboveClosed=estimate(floor,main,high,5);
  const wallClosed=estimate(floor,main,beside,5);
  door.open=true;
  expect(estimate(floor,main,across,5)-closed).toBeCloseTo(3);
  expect(estimate(floor,main,high,5)).toBeCloseTo(aboveClosed);
  expect(estimate(floor,main,beside,5)).toBeCloseTo(wallClosed);
  expect(estimate(twoFloors,main,high,5)-aboveClosed).toBeCloseTo(11);
  door.open=false;door.material='metal';
  expect(closed-estimate(floor,main,across,5)).toBeCloseTo(15);
  expect(()=>cutDoor(solid,.1,3,3)).toThrow();
  expect(parseScene(floor)).toBe(floor);
});
