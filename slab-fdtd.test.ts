import {expect,test} from 'bun:test';
import {slabExperiment,slabTransmission} from './slab-fdtd';

test('lossless matched media transmit all power',()=>{
  const result=slabExperiment(2437,1,.09,32);
  expect(result.reference).toBe(1);
  expect(result.transmission).toBeCloseTo(1,10);
});

test('FDTD converges toward the analytic dielectric slab result',()=>{
  const low=slabExperiment(5180,4,.09,16);
  const high=slabExperiment(5180,4,.09,48);
  expect(high.dx).toBeLessThan(low.dx);
  expect(Math.abs(high.transmission-high.reference)).toBeLessThan(.006);
  expect(Math.abs(high.transmission-high.reference)).toBeLessThan(Math.abs(low.transmission-low.reference));
  expect(slabTransmission(5180,4,299_792_458/(4*5.18e9))).toBeCloseTo(1,10);
});
