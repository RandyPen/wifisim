import {expect,test} from 'bun:test';
import {examples} from './examples';
import {contains,parseScene,type Floor} from './radio';
import {edgesOf,stairTread} from './structure';

test('draws the building outline without treating adjacent rooms as exterior walls',()=>{
  const floor:Floor={height:2.65,walls:[],rooms:[{name:'A',x:0,y:0,w:2,h:2},{name:'B',x:2,y:0,w:2,h:2}]};
  const edges=edgesOf(floor);
  expect(edges.some(edge=>edge.a.x===2&&edge.b.x===2)).toBe(false);
  expect(edges.reduce((m,edge)=>m+Math.hypot(edge.a.x-edge.b.x,edge.a.y-edge.b.y),0)).toBeCloseTo(12);
});

test('sample stair flights join the lower floor through an opening to an upper platform',()=>{
  for(const {scene} of [examples.loft,examples.duplex]){
    const upper=scene.upperFloors![0];
    const stair=upper.stairs![0];
    expect(scene.rooms.some(room=>contains(room,stair.from))).toBe(true);
    const end=stairTread(stair,1);
    const afterTop={x:stair.to.x+.01*(stair.to.x-stair.from.x),y:stair.to.y+.01*(stair.to.y-stair.from.y)};
    expect(upper.rooms.some(room=>contains(room,afterTop))).toBe(true);
    expect(stairTread(stair,.65).every(point=>upper.openings.some(area=>contains(area,point)))).toBe(true);
    expect(Math.hypot(end[0].x-end[1].x,end[0].y-end[1].y)).toBeCloseTo(stair.width);
    const invalid=structuredClone(scene);
    invalid.upperFloors![0].stairs![0].to=stair.from;
    expect(()=>parseScene(invalid)).toThrow();
  }
});
