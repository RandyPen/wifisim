import {calculateCoverage,type CoverageReply,type CoverageSettings} from './browser-coverage';

const scope=self as unknown as {
  onmessage:((event:MessageEvent<{id:number,settings:CoverageSettings}>)=>void)|null;
  postMessage:(reply:CoverageReply)=>void;
};
scope.onmessage=({data:{id,settings}})=>{
  try{
    scope.postMessage({id,grid:calculateCoverage(settings)});
  }catch(error){
    scope.postMessage({id,error:error instanceof Error?error.message:String(error)});
  }
};
