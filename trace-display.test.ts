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
