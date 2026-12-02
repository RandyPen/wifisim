import {expect,test} from 'bun:test';
import {slabExperiment,slabExperimentWith,slabTransmission} from './slab-fdtd';
import {slabWasmImports,slabWasmKernel} from './slab-wasm';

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
test('WASM reproduces the independent TypeScript Yee solver for air and dielectric grids',async()=>{
  const bytes=await Bun.file(new URL('./slab-fdtd.wasm',import.meta.url)).arrayBuffer();
  const {instance}=await WebAssembly.instantiate(bytes,slabWasmImports);
  const kernel=slabWasmKernel(instance);
  for(const parameters of [[2437,1,.03,16],[5180,4,.09,32],[6175,6,.18,48]] as const){
    const actual=slabExperimentWith(kernel,...parameters);
    const expected=slabExperiment(...parameters);
    expect(actual.transmission).toBeCloseTo(expected.transmission,11);
    expect(actual.normalized.length).toBe(expected.normalized.length);
    expect(Math.max(...actual.normalized.map((value,index)=>Math.abs(value-expected.normalized[index])))).toBeLessThan(1e-11);
  }
});
