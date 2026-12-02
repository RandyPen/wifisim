import {calculateCoverage,type CoverageReply,type CoverageSettings} from './browser-coverage';
import {setLocale,type Locale} from './i18n';

const scope=self as unknown as {
  onmessage:((event:MessageEvent<{id:number,settings:CoverageSettings,locale:Locale}>)=>void)|null;
  postMessage:(reply:CoverageReply)=>void;
};
scope.onmessage=({data:{id,settings,locale}})=>{
  setLocale(locale);
  try{
    scope.postMessage({id,grid:calculateCoverage(settings)});
  }catch(error){
    scope.postMessage({id,error:error instanceof Error?error.message:String(error)});
  }
};
