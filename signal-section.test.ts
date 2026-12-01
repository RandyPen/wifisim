import {expect,test} from 'bun:test';
import {signalSection} from './signal-section';
import type {TracePoint} from './trace-display';

test('a cut snaps to an actual sample line and retains missing samples across floors',()=>{
  const points:TracePoint[]=[
    {point:{x:1.25,y:3.25,level:1},z:3.5,signal:null},
    {point:{x:.25,y:3.25,level:0},z:.55,signal:-55},
    {point:{x:1.25,y:2.75,level:0},z:1.15,signal:-65}
  ];
  const heightwise=signalSection(points,'y',3.17)!;
  expect(heightwise.position).toBe(3.25);
  expect(heightwise.index).toBe(1);
  expect(heightwise.points).toEqual(points.slice(0,2));
  expect(signalSection(points,'x',1.02)?.points).toEqual([points[0],points[2]]);
  expect(signalSection([],'y',0)).toBeUndefined();
});
