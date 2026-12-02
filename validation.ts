import {t} from './i18n';
import {contains,estimate,elevations,floorsOf,type Band,type Scene,type Point} from './radio';

export const csvHeader='floor,x_m,y_m,height_m,rssi_dbm,split';
export type Measurement={point:Point,measured:number,split:'calibration'|'holdout'};
export type Packet={index:number,value:number|null};
export type EvaluationRow=Measurement & {index:number,baseline:number,corrected:number,ray?:number,rayCorrected?:number};
export type MetricKey='baseline'|'corrected'|'ray'|'rayCorrected';

export function parseMeasurements(csv:string,scene:Scene){
  const lines=csv.replace(/^\uFEFF/,'').trim().split(/\r?\n/);
  if(lines.shift()?.split(',').map(v=>v.trim()).join(',')!==csvHeader) throw new Error(t("CSV 栏名须与模板一致。"));
  if(lines.length<3||lines.length>1000) throw new Error(t("请提供 3–1000 条测点。"));
  const levels=floorsOf(scene),seen=new Set<string>();
  const rows=lines.map((line,index):Measurement=>{
    const values=line.split(',').map(v=>v.trim());
    const message=(msg:string)=>new Error(t("第 {0} 行：{1}", index+2, msg));
    if(values.length!==6||values.slice(0,5).some(v=>v==='')) throw message(t("缺少测点字段。"));
    const [floor,x,y,height,measured]=values.slice(0,5).map(Number);
    const level=floor-1,story=levels[level],p={x,y,level,antennaHeight:height};
    const split=values[5];
    if(split!=='calibration'&&split!=='holdout') throw message(t("split 须为 calibration 或 holdout。"));
    if(!Number.isInteger(floor)||!story||!story.rooms.some(r=>contains(r,p))||scene.upperFloors?.[level-1]?.openings.some(o=>contains(o,p))) throw message(t("测点须位于指定楼层的室内。"));
    if(!Number.isFinite(height)||height<=0||height>=story.height) throw message(t("测量高度须大于 0 且低于本层层高。"));
    if(!Number.isFinite(measured)||measured<-130||measured>0) throw message(t("RSSI 须在 −130 至 0 dBm 之间。"));
    const key=[floor,x.toFixed(3),y.toFixed(3),height.toFixed(3)].join('/');
    if(seen.has(key)) throw message(t("同一测点出现多次；请先汇总重复读数。"));
    seen.add(key);
    return {point:p,measured,split};
  });
  if(rows.filter(p=>p.split==='calibration').length<1||rows.filter(p=>p.split==='holdout').length<2) throw new Error(t("至少需要 1 个校准点和 2 个独立留出点。"));
  return rows;
}

export function sampleMeasurements(scene:Scene,ap:Point,band:Band,power:number){
  const lines=[csvHeader];
  for(const [level,floor] of floorsOf(scene).entries()){
    for(const [i,room] of floor.rooms.entries()){
      for(const j of [0,1,2]){
        const x=Number((room.x+[.31,.68,.42][j]*room.w).toFixed(3));
        const y=Number((room.y+[.39,.64,.78][j]*room.h).toFixed(3));
        const height=j===0?1.15:.85;
        const p={x,y,level,antennaHeight:height};
        if(scene.upperFloors?.[level-1]?.openings.some(o=>contains(o,p))) continue;
        const delta=[-1,6,-8,3,4,-3,5][(i*2+j+level)%7];
        const rss=Math.max(-127,Math.min(-12,Math.round(estimate(scene,ap,p,band,power)-3+delta)));
        lines.push([level+1,x,y,height,rss,(i+j)%3===0?'calibration':'holdout'].join(','));
      }
    }
  }
  return lines.join('\n');
}

export function fitAndEvaluate(rows:Measurement[],scene:Scene,ap:Point,band:Band,power:number,predictions?:Packet[],frequencyMHz=band*1000,
  predict=(point:Point)=>estimate(scene,ap,point,band,power,frequencyMHz/1000)):EvaluationRow[]{
  const rays=new Map(predictions?.map(item=>[item.index,item.value])??[]);
  const drafted=rows.map((entry,index)=>{
    const baseline=predict(entry.point),signal=rays.get(index);
    return {...entry,index,baseline,corrected:baseline,ray:signal??undefined,rayCorrected:undefined as number|undefined};
  });
  for(const [model,output] of [['baseline','corrected'],['ray','rayCorrected']] as const){
    // When available, the traced comparator and baseline use the same calibration points.
    const fitting=drafted.filter(item=>item.split==='calibration'&&(!predictions||item.ray!==undefined));
    if(!fitting.length) continue;
    const offset=fitting.reduce((acc,item)=>acc+item.measured-item[model]!,0)/fitting.length;
    for(const row of drafted){
      if(row[model]!==undefined) row[output]=row[model]!+offset;
    }
  }
  return drafted;
}
export function stats(rows:EvaluationRow[],key:MetricKey,target:number){
  const values=rows.filter(row=>row[key]!==undefined);
  let absolute=0,squared=0,signed=0,misses=0;
  for(const row of values){
    const difference=row[key]!-row.measured;
    absolute+=Math.abs(difference);
    signed+=difference;
    squared+=difference**2;
    if((row[key]!>=target)!==(row.measured>=target)) misses++;
  }
  const n=values.length;
  return {n,mae:n?absolute/n:null,rmse:n?Math.sqrt(squared/n):null,bias:n?signed/n:null,misses};
}
export function validationReference(sceneId:string,rows:Measurement[],frequencyMHz:number,bandwidthMHz:number,scene:Scene){
  const z=elevations(scene);
  const points=rows.map(({point},index)=>{
    const level=point.level??0;
    return {index,position:[point.x,point.y,z[level]+point.antennaHeight!]};
  });
  // Solver input intentionally contains positions only, keeping measured RSSI and split labels local.
  const value=JSON.stringify([sceneId,frequencyMHz,bandwidthMHz,points]);
  let hash=2166136261;
  for(let i=0;i<value.length;i++) hash=Math.imul(hash^value.charCodeAt(i),16777619);
  return {id:(hash>>>0).toString(16).padStart(8,'0'),frequencyMHz,bandwidthMHz,points};
}

export function parsePredictions(data:unknown,expected:{sceneId:string,id:string,count:number}):Packet[]{
  const source=data as {format?:string,sceneId?:string,evaluationId?:string,predictions?:Packet[]};
  if(!source||source.format!=='wifisim-validation-predictions-v1'||source.sceneId!==expected.sceneId||source.evaluationId!==expected.id||!Array.isArray(source.predictions)||source.predictions.length!==expected.count) throw new Error(t("文件与当前户型、测点、频段或发射设置不匹配。"));
  const seen=new Set<number>();
  for(const packet of source.predictions){
    if(!packet||typeof packet!=='object') throw new Error(t("射线追踪预测包含无效或重复的测点。"));
    const {index,value}=packet;
    if(!Number.isInteger(index)||index<0||index>=expected.count||seen.has(index)||(value!==null&&(!Number.isFinite(value)||value>100||value<-400))) throw new Error(t("射线追踪预测包含无效或重复的测点。"));
    seen.add(index);
  }
  return source.predictions;
}
