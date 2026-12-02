import {t} from './i18n';
import {elevations,type Scene,type Point} from './radio';

export type TracePoint={point:Point,z:number,signal:number|null};
export type GridSolver='radio-map'|'paths';
export const solverNames:Record<GridSolver,string>={'radio-map':'Sionna RT RadioMapSolver',paths:'Sionna RT PathSolver'};
export type TraceResult={sceneId:string,step:number,complete:boolean,points:TracePoint[],source:string,solver:GridSolver,bandwidthMHz?:number};
export function parseTrace(data:unknown,scene:Scene,sceneId:string,source:string):TraceResult{
  const file=data as {format?:string,sceneId?:string,step?:number,points?:unknown[],solver?:GridSolver,bandwidthMHz?:number};
  if(!file||!['wifisim-sionna-result-v1','wifisim-sionna-result-v2'].includes(file.format??'')||!Array.isArray(file.points)) throw new Error(t("请选择运行脚本生成的 Sionna RT 结果。"));
  if(file.sceneId!==sceneId) throw new Error(t("结果与当前户型、频段、天线或主路由设置不匹配。"));
  const complete=file.format==='wifisim-sionna-result-v2';
  // Result files from before solver selection were produced by RadioMapSolver.
  const solver=file.solver===undefined?'radio-map':file.solver;
  if(solver!=='radio-map'&&solver!=='paths') throw new Error(t("无法识别结果中的求解器。"));
  if(solver==='paths'&&(!complete||!Number.isFinite(file.bandwidthMHz)||file.bandwidthMHz!<=0)) throw new Error(t("PathSolver 结果须记录信道带宽。"));
  if(complete&&(!Number.isFinite(file.step)||file.step!<=0)) throw new Error(t("射线追踪网格间距无效。"));
  const z=elevations(scene),seen=new Set<string>();
  const points:TracePoint[]=file.points.map(row=>{
    if(!Array.isArray(row)||row.length!==4||!row.slice(0,3).every(v=>typeof v==='number'&&Number.isFinite(v))) throw new Error(t("射线追踪采样点格式无效。"));
    const [x,y,h,signal]=row as [number,number,number,number|null];
    if((signal!==null&&!Number.isFinite(signal))||(!complete&&signal===null)) throw new Error(t("射线追踪信号格式无效。"));
    if(x<0||x>scene.width+.001||y<0||y>scene.depth+.001||h<0||h>=z.at(-1)!) throw new Error(t("射线追踪采样点超出建筑尺寸。"));
    const key=[x,y,h].join('/');
    if(seen.has(key)) throw new Error(t("射线追踪结果包含重复采样点。"));
    seen.add(key);
    return {point:{x,y,level:z.findIndex(top=>h<top)-1},z:h,signal};
  });
  if(!points.length) throw new Error(t("结果中没有可显示的采样点。"));
  const xs=[...new Set(points.map(p=>p.point.x))].sort((a,b)=>a-b);
  return {sceneId,step:complete?file.step!:xs.length>1?xs[1]-xs[0]:.3,complete,points,source,solver,bandwidthMHz:file.bandwidthMHz};
}
export function traceFloor<T extends TracePoint>(result:{points:T[]},scene:Scene,level:number){
  const points=result.points.filter(entry=>entry.point.level===level);
  if(!points.length) return [];
  const target=elevations(scene)[level]+1.15;
  const selected=points.reduce((a,b)=>Math.abs(a.z-target)<=Math.abs(b.z-target)?a:b);
  return points.filter(row=>row.z===selected.z);
}
export function summarizeTrace<T extends TracePoint>(result:{points:T[]},scene:Scene,target:number,read:(point:T)=>number|null=point=>point.signal){
  return elevations(scene).slice(0,-1).map((_,level)=>{
    const points=traceFloor(result,scene,level);
    const values=points.map(read);
    const good=values.filter(value=>value!==null&&value>=target).length;
    return {good,total:points.length,missing:values.filter(value=>value===null).length};
  });
}
