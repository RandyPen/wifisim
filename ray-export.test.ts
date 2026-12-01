import {expect,test} from 'bun:test';
import {examples} from './examples';
import {partitionWall,furnitureBoxes} from './interior';
import {rayTracePackage} from './ray-export';

test('blank wall panels above and below a window remain separate from glass',()=>{
  const a={x:0,y:0},b={x:5,y:0};
  const panels=partitionWall(a,b,2.7,[{a:{x:1,y:0},b:{x:3,y:0},sill:.7,height:1.5}]);
  const glazing=panels.find(panel=>panel.glass)!;
  expect(glazing).toMatchObject({a:{x:1,y:0},b:{x:3,y:0},bottom:.7,top:2.2});
  expect(panels.filter(panel=>!panel.glass)).toHaveLength(4);
});

test('ray export includes material geometry and scene identity changes with door state',()=>{
  const source=examples.loft;
  const scene=structuredClone(source.scene);
  const exported=rayTracePackage(scene,source.main,5,20);
  expect(exported.meshes.some(mesh=>mesh.material==='glass'&&mesh.thickness===.012)).toBe(true);
  expect(exported.levels.map(level=>level.elevation)).toEqual([0,2.65]);
  expect(exported.meshes.every(mesh=>mesh.faces.every(face=>face.every(index=>index<mesh.vertices.length)))).toBe(true);
  const opening=scene.upperFloors![0].openings[0];
  expect(exported.meshes.filter(m=>m.material==='wood'&&m.thickness===.16).every(mesh=>mesh.faces.every(face=>{
    const points=face.map(index=>mesh.vertices[index]);
    const center=points.reduce((acc,p)=>[acc[0]+p[0]/3,acc[1]+p[1]/3],[0,0]);
    return center[0]<opening.x||center[0]>=opening.x+opening.w||center[1]<opening.y||center[1]>=opening.y+opening.h;
  }))).toBe(true);
  scene.walls.find(wall=>wall.door)!.door!.open=true;
  expect(rayTracePackage(scene,source.main,5,20).sceneId).not.toBe(exported.sceneId);
});

test('rotated furnishings remain within their declared footprint',()=>{
  const item={kind:'sofa' as const,x:3,y:2,w:.8,h:2.4,rotation:90 as const};
  const boxes=furnitureBoxes(item);
  expect(boxes.length).toBeGreaterThan(5);
  expect(boxes.every(b=>b.x>=item.x&&b.y>=item.y&&b.x+b.w<=3.800001&&b.y+b.d<=4.400001)).toBe(true);
});

test('changing antenna pattern or angle invalidates compatible coverage',()=>{
  const {scene,main}=examples.loft;
  const iso=rayTracePackage(scene,main,5,20);
  const directional=rayTracePackage(scene,main,5,20,{pattern:'tr38901',azimuth:90,tilt:10});
  expect(directional.sceneId).not.toBe(iso.sceneId);
  expect(directional.transmitter.antenna.orientation[0]).toBeCloseTo(Math.PI/2);
});
