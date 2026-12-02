import {t} from './i18n';
import type {SlabKernel} from './slab-fdtd';

type WasmExports={
  memory:WebAssembly.Memory;
  output:()=>number;
  solve:(nodes:number,padding:number,slabCells:number,steps:number,recordFrom:number,source:number,
    omega:number,courant:number,epsilon:number)=>number;
};

export const slabWasmImports={math:{sin:Math.sin,cos:Math.cos}};

export function slabWasmKernel(instance:WebAssembly.Instance):SlabKernel{
  const wasm=instance.exports as WasmExports;
  return (epsilon,mesh)=>{
    const {nodes,padding,slabCells,steps,recordFrom,source,omega,courant}=mesh;
    if(!wasm.solve(nodes,padding,slabCells,steps,recordFrom,source,omega,courant,epsilon)){
      throw new Error(t("网格超出 WASM 求解器范围。"));
    }
    const output=new Float64Array(wasm.memory.buffer,wasm.output(),nodes*2);
    return Float64Array.from(output.subarray(0,nodes),(real,index)=>Math.hypot(real,output[index+nodes]));
  };
}
