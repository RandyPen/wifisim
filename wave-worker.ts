import {slabExperimentWith,type SlabKernel} from './slab-fdtd';
import {slabWasmImports,slabWasmKernel} from './slab-wasm';
type Request={id:number,parameters:[number,number,number,number]};
type Reply={id:number,result:ReturnType<typeof slabExperimentWith>}|{id:number,error:string};
const scope=self as unknown as {
  onmessage:((event:MessageEvent<Request>)=>void)|null;
  postMessage:(reply:Reply)=>void;
};

function loadKernel(){
  return WebAssembly.instantiateStreaming(fetch('/slab-fdtd.wasm'),slabWasmImports)
    .then(({instance})=>slabWasmKernel(instance));
}
let kernel:Promise<SlabKernel>|undefined;

scope.onmessage=async({data:{id,parameters}})=>{
  try{
    kernel??=loadKernel();
    const result=slabExperimentWith(await kernel,...parameters);
    scope.postMessage({id,result});
  }catch(error){
    scope.postMessage({id,error:error instanceof Error?error.message:String(error)});
  }
};
