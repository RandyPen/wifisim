import {currentLocale,label as localLabel,localeFrom,relabelNotice,setLocale,t,type Locale} from './i18n';
import {bindPageLanguage} from './page-language';
import {maxKimiRequestBytes,maxPhotoDataLength} from './request-limits';
import {parseScene,materialNames,floorsOf,floorName,levelOf,contains,elevations,doorOf,doorMaterialNames,cutDoor,type Footprint,type Room,type Wall,type Door,type DoorMaterial,type Stair,type Scene,type Point,type Band,type Mode,type Material} from './radio';
import {examples} from './examples';
import {buildingCamera} from './camera';
import {edgesOf,stairTread} from './structure';
import type {AntennaInput} from './ray-export';
import {comparisonContext,coverageModel,modelName,type CoverageGrid,type CoverageReply,type CoverageSettings,type ExtraRadio,type NetworkId,type SignalPoint} from './browser-coverage';
import {defaultNoiseFloor,maxRateMbps,recommendedSnr} from './link-quality';
import {archerC7,routerProfile,routerProfiles} from './router-profile';
import {paintRouter} from './router-model';
import {traceFloor,summarizeTrace} from './trace-display';
import {openWaveLab,refreshWaveLanguage,useWaveFrequency} from './wave-lab';
import {drawSectionPlan,drawSignalSection,signalSection,type CutAxis,type SignalSection} from './signal-section';
import {antennaHeight,compatibleCandidate,fitsNode,maxExtraDevices,onFloor,parsePlacement,placementTarget,samePosition,type Candidate,type ExtraDevice,type ExtraDeviceId,type Placement,type PlacementDevice,type PlacementPlan,type PlacementRule} from './placement';
import {csvHeader,parseMeasurements,sampleMeasurements,fitAndEvaluate,stats,validationReference,type MetricKey,type Measurement,type EvaluationRow} from './validation';
import {chart,metricNames,modelColors} from './validation-chart';
import publicBenchmark from './public-baseline.json';
import {finishColors,roomFinish,furnitureBoxes,partitionWall,type Box,type Panel} from './interior';

function el<T extends HTMLElement=HTMLElement>(id:string){return document.getElementById(id) as T;}
const applyPageLanguage=bindPageLanguage(document);
setLocale(localeFrom(new URL(location.href).searchParams.get('lang')));
applyPageLanguage(currentLocale());
const canvas=el<HTMLCanvasElement>('map');
const ctx=canvas.getContext('2d');
if(!ctx) throw new Error(t("当前浏览器无法显示户型画布。"));
const map = ctx;
const bands = el('bands'), modes=el('modes'), views=el('views');
const config:Record<Mode,string>={single:"单路由器",repeater:"路由器 + 中继器",mesh:"双节点无线 Mesh"};
const modeList=Object.keys(config) as Mode[];
const examplePicker=el<HTMLSelectElement>('examples'), floorPicker=el<HTMLSelectElement>('floors');
const placementDevices=['main','relay'] as const;
const targetFloors={main:el<HTMLSelectElement>('target-floor-main'),relay:el<HTMLSelectElement>('target-floor-relay')};
const moveButtons={main:el<HTMLButtonElement>('move-main'),relay:el<HTMLButtonElement>('move-relay')};
const initial=examples.apartment;
let scene=structuredClone(initial.scene);
let example='apartment', floorLevel=0;
let origin=initial.name;
let band:Band=5, mode:Mode='single', view='building', mapTool:NetworkId|'probe'='probe', power=20, target=-67;
let noiseFloorDbm=defaultNoiseFloor,mapMetric:'signal'|'rate'='signal';
const rateTargetMbps=10;
let moveFeedback='';
let main=initial.main, relay=initial.relay, probe=initial.probe;
const targetLevel:Record<NetworkId,number>={main:0,relay:0};
const newPlacement=():Placement=>({rule:'free',heightLocked:false,ethernetRequired:false});
const blankPlacement=():Record<PlacementDevice,Placement>=>({main:newPlacement(),relay:newPlacement()});
let placement=blankPlacement(), placementDevice:NetworkId='main', bearingLocked=false;
const extras=new Map<ExtraDeviceId,ExtraDevice>();
const extraCards=new Map<ExtraDeviceId,HTMLElement>();
let candidates:Candidate[]=[], markingCandidate:Pick<Candidate,'label'|'ethernet'>|undefined, focus:Point|undefined;
const isRouterId=(id:NetworkId):id is 'main'|`router-${number}`=>id==='main'||id.startsWith('router-');
const placed=(id:NetworkId)=>id==='main'?main:id==='relay'?relay:extras.get(id)!.point;
const rules=(id:NetworkId)=>id==='main'||id==='relay'?placement[id]:extras.get(id)!.placement;
const moveLabel=(id:NetworkId,scheme:Mode=mode)=>id==='main'?t("主路由"):id==='relay'?(scheme==='repeater'?t("中继器 1"):t("无线节点")):
  `${isRouterId(id)?t("路由器"):t("中继器")} ${id.split('-')[1]}`;
const activeDevices=():NetworkId[]=>mode==='single'?['main',...extras.keys()]:['main','relay',...extras.keys()];
function setPlaced(id:NetworkId,point:Point){
  if(id==='main') main=point;
  else if(id==='relay') relay=point;
  else extras.get(id)!.point=point;
}
function networkLabel(ids=activeDevices(),scheme:Mode=mode){
  const routers=ids.filter(isRouterId).length,relays=ids.length-routers;
  return ids.some(id=>id!=='main'&&id!=='relay')?t("{0} 台路由器{1}", routers, relays?t(" + {0} 台无线节点", relays):''):t(config[scheme]);
}
const defaultAntenna:AntennaInput={pattern:'iso',azimuth:0,tilt:0};
let antenna={...defaultAntenna};
let device:string|undefined=archerC7.id;
let project:(p:Point,z?:number)=>Point;
let unproject:(p:Point)=>Point;
let yaw=.70,sectionEnabled=false,interiorView=true,volumeEnabled=false,weakOnly=false;
let cutAxis:CutAxis='y',cutLocation:Point|undefined,sectionCut:SignalSection|undefined;
let sectionUnproject:((x:number,y:number)=>Point)|undefined;
const sectionPlan=el<HTMLCanvasElement>('section-plan'),sectionProfile=el<HTMLCanvasElement>('section-profile');
const sectionSlider=el<HTMLInputElement>('section-depth');
let frame=0;
let drag:{id:number,x:number}|undefined;
type HeatCell = {x:number,y:number,w:number,h:number,color:string};
let floorHeat: HeatCell[][]=[];
let traceResult:CoverageGrid|undefined;
let baseline:{context:string,grid:CoverageGrid,describe:()=>string}|undefined;
let coverageWorker:Worker|undefined, coverageKey='', coverageError='';
let coverageRequest=0;
const frequencyDefaults:Record<Band,number>={2.4:2412,5:5180,6:5975};
let experiment:{sceneId:string,source:string,synthetic:boolean,measurements:Measurement[],frequencyMHz:number,bandwidthMHz:number}|undefined;
let evaluated:EvaluationRow[]=[];
let chartKeys:MetricKey[]=[];
let evaluationModel:MetricKey='corrected',validationOverlay=false;
let traceSummary:ReturnType<typeof summarizeTrace>=[];
const selectedRouter=()=>device?routerProfile(device):undefined;
const selectedChannel=()=>selectedRouter()?.channels[band];
const usedPower=()=>selectedChannel()?.powerDbm??power;
function coverageSettings():CoverageSettings{
  const hardware=selectedRouter(),channel=selectedChannel(),backhaul=hardware?.channels[5];
  const extraRadios:ExtraRadio[]=[];
  for(const {id,point,profile} of extras.values()){
    if(isRouterId(id)){
      const other=profile?routerProfile(profile):undefined;
      const access=other?.channels[band],upstream=other?.channels[5];
      extraRadios.push({kind:'router',radio:{id,point,access:access?{frequencyMHz:access.frequencyMHz,eirp:access.powerDbm+access.peakGainDbi,receiveGain:access.peakGainDbi}:
        other?undefined:{frequencyMHz:frequencyDefaults[band],eirp:20},
        backhaul:upstream?{frequencyMHz:upstream.frequencyMHz,eirp:upstream.powerDbm+upstream.peakGainDbi,receiveGain:upstream.peakGainDbi}:{frequencyMHz:frequencyDefaults[5],eirp:20}}});
    }else extraRadios.push({kind:'repeater',radio:{id,point}});
  }
  return {scene,main,relay,mode,band,frequencyMHz:channel?.frequencyMHz??frequencyDefaults[band],
    eirp:channel?channel.powerDbm+channel.peakGainDbi:power,
    backhaulMHz:backhaul?.frequencyMHz??frequencyDefaults[5],backhaulEirp:backhaul?backhaul.powerDbm+backhaul.peakGainDbi:power,
    receiveGain:channel?.peakGainDbi,backhaulReceiveGain:backhaul?.peakGainDbi,noiseFloorDbm,
    antenna:hardware?{...antenna,pattern:'iso'}:antenna,extras:extraRadios};
}
function requestCoverage(settings:CoverageSettings,key:string){
  if(key===coverageKey) return;
  coverageKey=key;
  traceResult=undefined;
  coverageError='';
  try{
    if(!coverageWorker){
      coverageWorker=new Worker('/coverage-worker.js',{type:'module'});
      coverageWorker.addEventListener('message',({data}:MessageEvent<CoverageReply>)=>{
        if(data.id!==coverageRequest) return;
        if('error' in data) coverageError=data.error;
        else traceResult=data.grid;
        render();
      });
      coverageWorker.addEventListener('error',event=>{
        coverageWorker?.terminate();coverageWorker=undefined;
        coverageError=event.message||t("浏览器计算任务启动失败。");
        render();
      });
    }
    coverageWorker.postMessage({id:++coverageRequest,settings,locale:currentLocale()});
  }catch(error){
    coverageError=error instanceof Error?error.message:String(error);
  }
}
const inside=(p:Point)=>floorsOf(scene)[levelOf(p)]?.rooms.some(r=>contains(r,p));
const center=(r:Scene['rooms'][number],level=0):Point=>({x:r.x+r.w/2,y:r.y+r.h/2,level});
function vacantPosition(building:Scene,preferred:number,occupied:Point[]){
  const floors=floorsOf(building);
  for(const level of [preferred,...floors.map((_,index)=>index).filter(index=>index!==preferred)]){
    for(const room of floors[level]?.rooms??[]){
      for(const [x,y] of [[.5,.5],[.25,.25],[.75,.75],[.75,.25],[.25,.75]]){
        const point={x:room.x+x*room.w,y:room.y+y*room.h,level};
        if(fitsNode(building,point)&&!occupied.some(other=>samePosition(other,point))) return point;
      }
    }
  }
}
function localizeFloorOptions(){
  for(const picker of [floorPicker,...Object.values(targetFloors)]){
    picker.replaceChildren(...floorsOf(scene).map((_,i)=>new Option(floorName(scene,i),String(i))));
  }
}
function syncFloors(){
  localizeFloorOptions();
  for(const id of [...placementDevices,...extras.keys()]) targetLevel[id]=levelOf(placed(id));
  el('floor-control').hidden=floorPicker.options.length===1;
  examplePicker.value=example;
}
const numberText=(n:number)=>n.toFixed(1);
const db=(n:number)=>Math.round(n)+' dBm';
function polygon(points:Point[],fill:string,stroke?:string){
  map.beginPath();
  points.forEach((p,i)=>i?map.lineTo(p.x,p.y):map.moveTo(p.x,p.y));
  map.closePath();
  map.fillStyle=fill;
  map.fill();
  if(stroke){map.strokeStyle=stroke;map.lineWidth=1;map.stroke();}
}
function line(a:Point,b:Point,stroke:string,width=1){
  map.beginPath();
  map.moveTo(a.x,a.y);
  map.lineTo(b.x,b.y);
  map.strokeStyle=stroke;
  map.lineWidth=width;
  map.stroke();
}
const stops=[[65,78,166],[39,125,175],[38,157,148],[114,177,112],[201,195,90],[239,165,83]];
const palette=Array.from({length:101},(_,i)=>{
  const index=Math.min(4,Math.floor(i/20)), t=(i-index*20)/20;
  return 'rgb('+stops[index].map((c,j)=>Math.round(c+(stops[index+1][j]-c)*t)).join(',')+')';
});
const colorAt=(ratio:number)=>palette[Math.min(100,Math.max(0,Math.round(ratio*100)))];
const heat=(value:number)=>colorAt(mapMetric==='rate'?value/maxRateMbps:(value+90)/65);
const displayValue=(point:SignalPoint)=>mapMetric==='rate'?point.rateMbps:point.signal;
const displayTarget=()=>mapMetric==='rate'?rateTargetMbps:target;
const roomRect=(x:number,y:number,w:number,h:number,z=0)=>[project({x,y},z),project({x:x+w,y},z),project({x:x+w,y:y+h},z),project({x,y:y+h},z)];
function wall(a:Point,b:Point,height:number,fill:string){
  polygon([project(a),project(b),project(b,height),project(a,height)],fill,'#bed9e185');
  line(project(a,height),project(b,height),'#e3f2f2c9');
}
function marker(p:Point,label:string,color:string,diamond=false,z=0){
  const ground=project(p,z), pin={x:ground.x,y:ground.y-(view==='2d'?14:22)};
  line(ground,pin,color,1.6);
  map.shadowColor=color+'80';map.shadowBlur=10;
  if(diamond) polygon([{x:pin.x,y:pin.y-7},{x:pin.x+7,y:pin.y},{x:pin.x,y:pin.y+7},{x:pin.x-7,y:pin.y}],color,'#fff');
  else{map.beginPath();map.arc(pin.x,pin.y,7,0,Math.PI*2);map.fillStyle=color;map.fill();map.strokeStyle='#fff';map.lineWidth=1.5;map.stroke();}
  map.shadowBlur=0;
  map.font='600 11px system-ui';map.textAlign='center';map.textBaseline='middle';
  const width=Math.min(map.measureText(label).width+12,canvas.clientWidth-12);
  const x=Math.max(4+width/2,Math.min(canvas.clientWidth-4-width/2,pin.x));
  const y=Math.max(5,Math.min(canvas.clientHeight-21,pin.y-28));
  map.fillStyle='#142b3e';map.beginPath();map.roundRect(x-width/2,y,width,16,4);map.fill();
  map.fillStyle='#edf8ff';map.fillText(label,x,y+8,width-12);
}
function paintCandidates(elevation?:number[],onlyLevel?:number){
  if(!el<HTMLDetailsElement>('placement').open) return;
  for(const candidate of candidates){
    const level=levelOf(candidate);
    if(onlyLevel!==undefined&&level!==onlyLevel) continue;
    const p=project(candidate,elevation?.[level]);
    map.fillStyle=candidate.ethernet?'#08786d':'#a45324';map.strokeStyle='#fff';map.lineWidth=1.5;
    map.beginPath();map.roundRect(p.x-8,p.y-8,16,16,4);map.fill();map.stroke();
    map.font='700 10px system-ui';map.textAlign='center';map.textBaseline='middle';map.fillStyle='#fff';
    map.fillText(candidate.ethernet?t("网"):t("电"),p.x,p.y);
  }
}
const nodeLabel=(id:NetworkId)=>moveLabel(id)+(rules(id).rule==='fixed'?t(" · 已锁定"):'');
function paintMainRouter(z:number,camera:[number,number,number]){
  if(!device) return;
  paintRouter(device,map,(point,height)=>project({x:main.x+point.x,y:main.y+point.y},z-.09+height),
    camera,antenna.azimuth*Math.PI/180,antenna.tilt*Math.PI/180);
}
function floorCells(level:number){
  if(floorHeat[level]) return floorHeat[level];
  const trace=traceResult;
  if(!trace) return [];
  const size=trace.step;
  return floorHeat[level]=traceFloor(trace,scene,level).map(sample=>({
    x:sample.point.x-size/2,y:sample.point.y-size/2,w:size,h:size,color:heat(displayValue(sample))
  }));
}
function volumePoints(){
  const points=traceResult?.points.filter(point=>!weakOnly||displayValue(point)<displayTarget())??[];
  const stride=Math.max(1,Math.ceil(points.length/6500));
  return points.filter((_,index)=>index%stride===0);
}
function doorStyle(material:DoorMaterial){
  if(material==='glass') return '#7fdde29e';
  if(material==='metal') return '#a9b6ceb9';
  return '#d3a378ce';
}
function paintDoor(segment:Wall,height:number,z:number,flat=false){
  const {a,b}=segment,door=doorOf(segment,height);
  const doorColor=door.open?'#7af4dc':'#ffd18b';
  const angle=door.open?Math.PI/3:0,dx=b.x-a.x,dy=b.y-a.y;
  const leaf={x:a.x+dx*Math.cos(angle)-dy*Math.sin(angle),y:a.y+dx*Math.sin(angle)+dy*Math.cos(angle)};
  if(door.open){
    map.setLineDash([3,4]);line(project(a,z),project(b,z),'#7af4dc99');map.setLineDash([]);
  }
  if(flat){line(project(a),project(leaf),doorColor,3);return;}
  polygon([project(a,z),project(leaf,z),project(leaf,z+door.height),project(a,z+door.height)],doorStyle(door.material),doorColor);
  const frame=Math.min(height,door.height+.23);
  line(project(a,z+door.height),project(a,z+frame),doorColor);
  line(project(b,z),project(b,z+frame),doorColor);
  line(project(a,z+frame),project(b,z+frame),doorColor);
}
function cutEndpoints(cut:SignalSection):[Point,Point]{
  return cut.axis==='x'?[{x:cut.position,y:0},{x:cut.position,y:scene.depth}]:[{x:0,y:cut.position},{x:scene.width,y:cut.position}];
}
function drawSectionCharts(){
  const trace=traceResult;
  if(!sectionCut||!trace) return;
  sectionUnproject=drawSectionPlan(sectionPlan,scene,floorLevel,sectionCut,probe);
  drawSignalSection(sectionProfile,scene,sectionCut,trace.step,heat);
}
function updateSection(){
  const trace=traceResult;
  const points=sectionEnabled&&trace?(mapMetric==='rate'?trace.points.map(point=>({...point,signal:point.rateMbps})):trace.points):undefined;
  sectionCut=points?signalSection(points,cutAxis,(cutLocation??probe)[cutAxis]):undefined;
  el('section-panel').hidden=!sectionCut;
  if(!sectionCut) return;
  const cut=sectionCut;
  pressed(el('section-axes'),'axis',cutAxis);
  sectionSlider.max=String(cut.lines.length-1);sectionSlider.value=String(cut.index);
  const axisLabel=cut.axis==='x'?t("宽度"):t("进深");
  const position=`${axisLabel} ${cut.position.toFixed(2)} m · ${cut.index+1}/${cut.lines.length}`;
  el('section-position').textContent=position;sectionSlider.setAttribute('aria-valuetext',position);
  el('section-plan-caption').textContent=t("{0} · 点图选切线", floorName(scene,floorLevel));
  el('section-stair').hidden=!scene.upperFloors?.some(floor=>floor.stairs?.length);
  const levels=elevations(scene);
  const heights=levels.slice(0,-1).flatMap((height,level)=>{
    const samples=[...new Set(cut.points.filter(point=>levelOf(point.point)===level).map(point=>point.z))].sort((a,b)=>a-b);
    return samples.length?[t("{0}离地 {1} m", floorName(scene,level), samples.map(z=>(z-height).toFixed(2)).join(' / '))]:[];
  });
  el('section-heights').textContent=heights.join(' · ');
  drawSectionCharts();
}
function paintStair(stair:Stair,bottom:number,top:number){
  const rise=top-bottom,steps=stair.steps??Math.ceil(rise/.185);
  const sin=Math.sin(yaw),cos=Math.cos(yaw);
  const depth=(p:Point,z:number)=>sin*p.x+cos*p.y+.42*z;
  const faces:{vertices:{p:Point,z:number}[],tone:string}[]=[];
  for(let i=0;i<steps;i++){
    const [a,b]=stairTread(stair,i/steps),[c,d]=stairTread(stair,(i+1)/steps);
    const lower=bottom+rise*i/steps,upper=bottom+rise*(i+1)/steps;
    faces.push({vertices:[{p:a,z:upper},{p:b,z:upper},{p:d,z:upper},{p:c,z:upper}],tone:i%2?'#a49680':'#b2a38c'});
    faces.push({vertices:[{p:a,z:lower},{p:b,z:lower},{p:b,z:upper},{p:a,z:upper}],tone:'#6d6458'});
    for(const [p,q] of [[a,c],[b,d]]){
      faces.push({vertices:[{p,z:lower-.09},{p:q,z:upper-.09},{p:q,z:upper},{p,z:upper}],tone:'#746a5d'});
    }
  }
  const order=(face:typeof faces[number])=>face.vertices.reduce((sum,v)=>sum+depth(v.p,v.z),0)/face.vertices.length;
  faces.sort((a,b)=>order(a)-order(b));
  for(const {vertices,tone} of faces) polygon(vertices.map(v=>project(v.p,v.z)),tone,'#343b42a9');
  const inset=Math.min(.055,stair.width*.12);
  const foot=stairTread(stair,.04,inset),head=stairTread(stair,.98,inset),rail=.84;
  for(let side=0;side<2;side++){
    line(project(foot[side],bottom+rise*.04+rail),project(head[side],bottom+rise*.98+rail),'#d9c3a2',1.75);
    for(const fraction of [.04,.32,.64,.98]){
      const p=stairTread(stair,fraction,inset)[side],z=bottom+rise*fraction;
      line(project(p,z),project(p,z+rail),'#c2ad92',1.1);
    }
  }
}

function planStair(stair:Stair){
  const start=stairTread(stair,0),end=stairTread(stair,1);
  polygon([project(start[0]),project(start[1]),project(end[1]),project(end[0])],'#514d4a96','#d6c0a0db');
  for(let i=1;i<8;i++){
    const [a,b]=stairTread(stair,i/8);
    line(project(a),project(b),'#e4cfabca');
  }
  const tip=project(stair.to),middle=project(stair.from);
  line(middle,tip,'#f8e3c4',1.5);
  const angle=Math.atan2(tip.y-middle.y,tip.x-middle.x);
  for(const sign of [-1,1]){
    line(tip,{x:tip.x-7*Math.cos(angle+sign*.48),y:tip.y-7*Math.sin(angle+sign*.48)},'#f8e3c4',1.5);
  }
}
function shade(color:string,factor:number){
  const value=parseInt(color.slice(1),16);
  return `rgb(${[value>>16,(value>>8)&255,value&255].map(n=>Math.min(255,Math.round(n*factor))).join(',')})`;
}

function paintFinish(room:Room,z:number){
  const {x,y,w,h}=room;
  const [base,seam,light]=finishColors(room);
  polygon(roomRect(x,y,w,h,z),base,'#9a8e79');
  const type=roomFinish(room);
  const step=Math.max(type==='oak'?.24:.63,Math.max(w,h)/80);
  for(let row=0;row*step<h;row++){
    const y0=y+row*step,y1=Math.min(y+h,y0+step);
    if(type==='oak'&&row%3===0) polygon(roomRect(x,y0,w,y1-y0,z),'#f8ce9e69');
    if(row) line(project({x,y:y0},z),project({x:x+w,y:y0},z),seam,.7);
    const run=type==='oak'?1.45:step,initial=type==='oak'?(row%3)*run/3:run;
    for(let dx=initial;dx<w;dx+=run){
      line(project({x:x+dx,y:y0},z),project({x:x+dx,y:y1},z),seam,.7);
      if(type==='oak'&&dx+.016<w) line(project({x:x+dx+.016,y:y0},z),project({x:x+dx+.016,y:y1},z),light,.4);
    }
  }
}

function paintBox(box:Box,levelHeight:number,normalX:number,normalY:number){
  const {x,y,w,d,z,h,color}=box;
  const lo=z+levelHeight,hi=lo+h;
  const face=(a:Point,b:Point,tone:string)=>polygon([project(a,lo),project(b,lo),project(b,hi),project(a,hi)],tone);
  const frontX=normalX>=0?x+w:x,frontY=normalY>=0?y+d:y;
  face({x:frontX,y},{x:frontX,y:y+d},shade(color,.77));
  face({x,y:frontY},{x:x+w,y:frontY},shade(color,.89));
  polygon(roomRect(x,y,w,d,hi),shade(color,1.04));
}

function paintPanel(panel:Panel,z:number,normal?:Point,thickness=.14){
  const {a,b,bottom,top,glass}=panel,low=z+bottom,high=z+top;
  if(glass){
    polygon([project(a,low),project(b,low),project(b,high),project(a,high)],'#a4d5df9e','#e5f0ef');
    const p={x:(a.x+b.x)/2,y:(a.y+b.y)/2},base=project(p,low),up=project(p,high);
    line(base,up,'#496b76',1.6);
    line(project(a,low),project(b,low),'#faf9ec',1.6);
    line(project(a,high),project(b,high),'#faf9ec',1.6);
    return;
  }
  const color=interiorView?'#ded9cd':'#8fa5aa80';
  const offset=(p:Point)=>normal?{x:p.x+normal.x*thickness,y:p.y+normal.y*thickness}:p;
  polygon([project(a,low),project(b,low),project(b,high),project(a,high)],color,interiorView?'#b8b0a4':'#adcbd985');
  if(normal&&interiorView){
    polygon([project(a,high),project(b,high),project(offset(b),high),project(offset(a),high)],'#f7f2e7','#c2bbae');
    polygon([project(b,low),project(offset(b),low),project(offset(b),high),project(b,high)],'#b8b3aa');
  }
}

function paintBuilding(w:number,h:number){
  const levels=floorsOf(scene),elevation=elevations(scene),top=elevation.at(-1)!;
  project=buildingCamera(scene.width,scene.depth,top,w,h,yaw);
  const vx=Math.sin(yaw),vy=Math.cos(yaw);
  for(const [level,floor] of levels.entries()){
    const z=elevation[level],height=Math.min(floor.height,2.65);
    const base=z-(level===0?.23:scene.upperFloors![level-1].slab==='concrete'?.25:.16);
    const outline=edgesOf(floor);
    const panelColors=interiorView?{side:'#8d9390',front:'#78817f'}:{side:'#3e5868',front:'#566d78'};
    const windows=floor.windows??[];
    for(const {a,b,normal} of outline){
      const facing=vx*normal.x+vy*normal.y;
      if(facing<-.03){
        for(const panel of partitionWall(a,b,height,windows)) paintPanel(panel,z,normal);
      }
      polygon([project(a,z),project(b,z),project(b,base),project(a,base)],facing<0?panelColors.side:panelColors.front,'#8aa0ad8f');
    }
    if(interiorView){
      for(const room of floor.rooms) paintFinish(room,z);
    }else{
      map.globalAlpha=sectionEnabled||volumeEnabled?.24:level===floorLevel?.91:.67;
      for(const cell of floorCells(level)) polygon(roomRect(cell.x,cell.y,cell.w,cell.h,z),cell.color);
      map.globalAlpha=sectionEnabled?.59:.83;
      for(const r of floor.rooms){
        const border=roomRect(r.x,r.y,r.w,r.h,z);
        for(let i=0;i<4;i++) line(border[i],border[(i+1)%4],'#c6d9e2bc');
      }
    }
    const order:(Point&{depth:number,paint:()=>void})[]=[];
    const schedule=(p:Point,paint:()=>void)=>order.push({...p,depth:p.x*vx+p.y*vy,paint});
    for(const item of floor.walls){
      if(item.material==='door') continue;
      const height=interiorView?1.23:1.16;
      schedule({x:(item.a.x+item.b.x)/2,y:(item.a.y+item.b.y)/2},()=>{
        for(const panel of partitionWall(item.a,item.b,height,windows)) paintPanel(panel,z);
      });
    }
    for(const item of floor.furniture??[]){
      const boxes=furnitureBoxes(item);
      if(item.kind==='rug') {for(const box of boxes) paintBox(box,z,vx,vy);continue;}
      for(const box of boxes){
        schedule({x:box.x+box.w/2,y:box.y+box.d/2},()=>paintBox(box,z,vx,vy));
      }
    }
    map.globalAlpha=interiorView?1:sectionEnabled?.2:.4;
    order.sort((a,b)=>a.depth-b.depth);for(const item of order) item.paint();
    map.globalAlpha=1;
    for(const opening of scene.upperFloors?.[level-1]?.openings??[]){
      const border=roomRect(opening.x,opening.y,opening.w,opening.h,z);
      map.setLineDash([4,4]);
      for(let i=0;i<4;i++) line(border[i],border[(i+1)%4],'#c8e9f6');
      map.setLineDash([]);
    }
  }
  if(volumeEnabled){
    const sin=Math.sin(yaw),cos=Math.cos(yaw);
    const dots=volumePoints().map(item=>({
      p:project(item.point,item.z),value:displayValue(item),
      depth:sin*item.point.x+cos*item.point.y+.42*item.z
    }));
    dots.sort((a,b)=>a.depth-b.depth);
    for(const {p,value} of dots){
      const weak=value<displayTarget();
      map.globalAlpha=weak?.78:.52;
      map.fillStyle=heat(value);
      map.beginPath();map.arc(p.x,p.y,weak?2.35:1.6,0,2*Math.PI);map.fill();
    }
    map.globalAlpha=1;
  }
  if(sectionCut){
    for(const item of sectionCut.points){
      const p=project(item.point,item.z);
      map.beginPath();map.arc(p.x,p.y,3.7,0,2*Math.PI);
      map.fillStyle=item.signal===null?'#778899':heat(item.signal);map.fill();
    }
    const [start,end]=cutEndpoints(sectionCut);
    map.setLineDash([4,4]);
    for(const z of elevation) line(project(start,z),project(end,z),'#d6acf9c0',1.5);
    map.setLineDash([]);
  }
  for(const [i,floor] of (scene.upperFloors??[]).entries()){
    for(const stair of floor.stairs??[]) paintStair(stair,elevation[i],elevation[i+1]);
  }
  for(const [level,floor] of levels.entries()){
    for(const item of floor.walls) if(item.material==='door') paintDoor(item,floor.height,elevation[level]);
  }
  for(const [level,floor] of levels.entries()){
    const corners=floor.rooms.flatMap(r=>roomRect(r.x,r.y,r.w,r.h,elevation[level]));
    const p=corners.reduce((left,right)=>left.x<=right.x?left:right);
    map.font='700 11px system-ui';map.textBaseline='bottom';map.textAlign='left';map.fillStyle=interiorView?'#2b4651':'#e4f3f9';
    const x=Math.max(5,Math.min(p.x+3,canvas.clientWidth-55));
    map.fillText(floorName(scene,level),x,p.y-4,Math.min(115,canvas.clientWidth-x-5));
  }
  if(validationOverlay&&experiment){
    for(const row of evaluated){
      const predicted=row[evaluationModel];
      if(row.split!=='holdout'||predicted===undefined) continue;
      const difference=predicted-row.measured;
      const p=project(row.point,elevation[levelOf(row.point)]+row.point.antennaHeight!);
      map.beginPath();map.arc(p.x,p.y,Math.min(11,4+Math.abs(difference)*.4),0,2*Math.PI);
      map.fillStyle=difference<0?'#258ada':difference>0?'#e95e3c':'#5d896f';
      map.fill();map.strokeStyle='#fff';map.lineWidth=1.5;map.stroke();
    }
  }
  paintCandidates(elevation);
  const mainZ=elevation[levelOf(main)]+antennaHeight(main);
  drawNetworkLinks(undefined,elevation);
  for(const id of activeDevices()){
    if(id==='main') continue;
    const point=placed(id),isRouter=isRouterId(id);
    marker(point,nodeLabel(id),isRouter?'#54a4ff':'#f6b154',!isRouter,elevation[levelOf(point)]+antennaHeight(point));
  }
  paintMainRouter(mainZ,[vx,vy,.42]);
  marker(main,nodeLabel('main'),'#54a4ff',false,mainZ);
}
function draw(){
  const {width:w,height:h}=canvas.getBoundingClientRect();
  if(!w||!h) return;
  const dpi=Math.min(devicePixelRatio||1,2);
  canvas.width=Math.round(w*dpi);canvas.height=Math.round(h*dpi);
  map.scale(dpi,dpi);
  const bg=map.createRadialGradient(w*.53,h*.43,10,w*.53,h*.43,w*.7);
  const studio=view==='building'&&interiorView;
  bg.addColorStop(0,studio?'#f5f3ee':'#203d4e');bg.addColorStop(1,studio?'#dce5e6':'#0b1c2a');
  map.fillStyle=bg;map.fillRect(0,0,w,h);
  for(let x=10;x<w;x+=17) for(let y=10;y<h;y+=17){
    map.fillStyle=studio?'#47636a25':'#a6cbdb23';map.fillRect(x,y,1,1);
  }
  if(view==='building'){paintBuilding(w,h);return;}
  const floor=floorsOf(scene)[floorLevel];
  const iso=view==='3d', W=scene.width,D=scene.depth;
  const ax=iso?.87:1, ay=iso?.37:0, bx=iso?-.73:0, by=iso?.47:1;
  const s=Math.min((w-(w<500?45:72))/(ax*W-bx*D),(h-(w<500?94:112))/(ay*W+by*D+(iso?floor.height*.8:0)));
  const ox=w/2-(ax*W+bx*D)*s/2,oy=h/2-(ay*W+by*D)*s/2+(iso?11:0);
  project=(p,z=0)=>({x:ox+s*(ax*p.x+bx*p.y),y:oy+s*(ay*p.x+by*p.y-(iso?z*.72:0))});
  unproject=p=>{
    const x=(p.x-ox)/s,y=(p.y-oy)/s, determinant=ax*by-ay*bx;
    return {x:(x*by-y*bx)/determinant,y:(y*ax-x*ay)/determinant};
  };
  if(iso){
    for(const r of floor.rooms){
      const a={x:r.x,b:r.x+r.w,y:r.y+r.h}, right={x:r.x+r.w,y:r.y};
      polygon([project({x:a.x,y:a.y}),project({x:a.b,y:a.y}),project({x:a.b,y:a.y},-.23),project({x:a.x,y:a.y},-.23)],'#3b657d','#7799a2');
      polygon([project(right),project({x:a.b,y:a.y}),project({x:a.b,y:a.y},-.23),project(right,-.23)],'#23465e','#688da2');
    }
  }
  for(const r of floor.rooms) polygon(roomRect(r.x,r.y,r.w,r.h),'#374f61');
  for(const cell of floorCells(floorLevel)) polygon(roomRect(cell.x,cell.y,cell.w,cell.h),cell.color);
  for(const r of floor.rooms){
    const shape=roomRect(r.x,r.y,r.w,r.h);
    for(let i=0;i<4;i++) line(shape[i],shape[(i+1)%4],'#dceeed9b',1);
  }
  if(floorLevel>0){
    const upper=scene.upperFloors![floorLevel-1];
    for(const opening of upper.openings){
      const shape=roomRect(opening.x,opening.y,opening.w,opening.h);
      map.setLineDash([4,4]);
      for(let i=0;i<4;i++) line(shape[i],shape[(i+1)%4],'#bad9ed',1.3);
      map.setLineDash([]);
    }
  }
  if(iso){
    const height=Math.min(floor.height,.21*Math.max(W,D));
    for(const r of floor.rooms){
      if(r.y===0) wall({x:r.x,y:0},{x:r.x+r.w,y:0},height,'#abc8c9a0');
      if(r.x===0) wall({x:0,y:r.y},{x:0,y:r.y+r.h},height,'#91b7c3a0');
    }
    for(const item of [...floor.walls].sort((a,b)=>project(a.a).y+project(a.b).y-project(b.a).y-project(b.b).y)){
      if(item.material==='door') paintDoor(item,floor.height,0);
      else wall(item.a,item.b,height*.78,item.material==='glass'?'#c6eff446':item.material==='concrete'?'#adc7c8c7':'#b2cbcb91');
    }
  }else{
    for(const item of floor.walls){
      if(item.material==='door') paintDoor(item,floor.height,0,true);
      else line(project(item.a),project(item.b),'#e8f5fb',3);
    }
  }
  const stairs=[...(scene.upperFloors?.[floorLevel-1]?.stairs??[]),...(scene.upperFloors?.[floorLevel]?.stairs??[])];
  for(const stair of stairs) planStair(stair);
  if(sectionCut){
    const [start,end]=cutEndpoints(sectionCut);
    map.setLineDash([6,4]);line(project(start),project(end),'#d7a2ff',2);map.setLineDash([]);
  }
  map.textAlign='center';map.textBaseline='middle';map.font='650 13px system-ui';
  for(const r of floor.rooms){
    const p=project(center(r));map.fillStyle='#122f44';
    const name=localLabel(r.name),width=map.measureText(name).width;
    const maxWidth=Math.max(22,r.w*s*.71);
    const pill=Math.min(width,maxWidth)+12;
    map.beginPath();map.roundRect(p.x-pill/2,p.y-9,pill,18,5);map.fill();
    map.fillStyle='#fff';map.fillText(name,p.x,p.y,maxWidth);
  }
  paintCandidates(undefined,floorLevel);
  drawNetworkLinks(floorLevel,undefined,iso);
  for(const id of activeDevices()){
    const point=placed(id),isRouter=isRouterId(id);
    if(id!=='main'&&levelOf(point)===floorLevel) marker(point,nodeLabel(id),isRouter?'#54a4ff':'#f6b154',!isRouter,iso?antennaHeight(point):0);
  }
  if(levelOf(main)===floorLevel){
    const z=main.antennaHeight??1.3;
    if(iso) paintMainRouter(z,[-bx,ax,(ay*(-bx)+by*ax)/.72]);
    marker(main,nodeLabel('main'),'#54a4ff',false,iso&&device?z:0);
  }
  if(levelOf(probe)===floorLevel&&inside(probe)){
    const p=project(probe);map.beginPath();map.arc(p.x,p.y,6,0,2*Math.PI);
    map.strokeStyle='#fff';map.lineWidth=2;map.stroke();
    map.fillStyle='#16314e';map.fill();
  }
}
function drawNetworkLinks(floor?:number,elevation?:number[],iso=false){
  map.setLineDash([5,4]);
  for(const link of traceResult?.backhauls??[]){
    const router=placed(link.routerId),node=placed(link.relayId);
    if(floor!==undefined&&(levelOf(router)!==floor||levelOf(node)!==floor)) continue;
    const height=(point:Point)=>elevation?elevation[levelOf(point)]+antennaHeight(point):iso?antennaHeight(point):0;
    const color=link.snrDb>=recommendedSnr?'#6bc7a4':link.rateMbps>0?'#ecbe77':'#8d9bad';
    line(project(router,height(router)),project(node,height(node)),color,1.5);
  }
  map.setLineDash([]);
}
function pressed(root:HTMLElement, attribute:string,value:string){
  for(const button of root.querySelectorAll('button')) button.setAttribute('aria-pressed',String(button.dataset[attribute]===value));
}
function availableCandidates(id:NetworkId){
  const others=activeDevices().filter(other=>other!==id).map(placed);
  return candidates.filter(candidate=>compatibleCandidate(candidate,rules(id))&&!others.some(other=>samePosition(candidate,other)));
}
function moveNode(id:NetworkId,position:Point){
  const current=placed(id), rule=rules(id).rule;
  if(rule==='fixed') return t("{0}的位置已锁定。", moveLabel(id));
  const destination=placementTarget(position,rules(id),availableCandidates(id));
  if(!destination) return t("请点击当前楼层的可用候选点，或从下方列表选择。");
  if(!onFloor(scene,destination)) return t("请在有楼板的房间内选择位置。");
  if(activeDevices().some(other=>other!==id&&samePosition(placed(other),destination))) return t("该位置已有设备，请选择邻近位置。");
  if(antennaHeight(current)>=floorsOf(scene)[levelOf(destination)].height) return t("当前天线高度高于目标楼层可用范围。");
  const next={x:destination.x,y:destination.y,level:levelOf(destination),antennaHeight:current.antennaHeight};
  setPlaced(id,next);
  targetLevel[id]=levelOf(next);
  return '';
}
function renderDevicePlacement(){
  el('placement-card-relay').hidden=mode==='single';
  el('relay-placement-name').textContent=moveLabel('relay');
  const moving=mapTool!=='probe';
  el('probe-tool').setAttribute('aria-pressed',String(!moving));
  for(const role of placementDevices){
    const rule=placement[role].rule,locked=rule==='fixed',active=mapTool===role,label=moveLabel(role);
    const restriction=locked?t(" · 位置已锁定"):rule==='candidates'?t(" · 仅限候选点"):'';
    el(`placement-card-${role}`).classList.toggle('active',active);
    el(`current-floor-${role}`).textContent=t("当前在 {0}{1}", floorName(scene,levelOf(placed(role))), restriction);
    el(`placement-rules-${role}`).hidden=rule==='free';
    el(`target-floor-label-${role}`).hidden=targetFloors[role].options.length===1;
    targetFloors[role].value=String(targetLevel[role]);
    targetFloors[role].disabled=locked;
    targetFloors[role].setAttribute('aria-label',t("{0}目标楼层", label));
    moveButtons[role].textContent=t("放置{0}", label);
    moveButtons[role].disabled=locked;
    moveButtons[role].setAttribute('aria-pressed',String(active));
  }
  renderExtraCards();
  el('network-device-count').textContent=networkLabel();
  const full=extras.size>=maxExtraDevices;
  el<HTMLButtonElement>('add-router').disabled=full;
  el<HTMLButtonElement>('add-repeater').disabled=full&&mode!=='single';
  el('network-device-count').title=full?t("已达附加设备数量上限。"):'';
  const status=el('move-floor-status');
  let instruction=moveFeedback;
  if(!instruction&&mapTool!=='probe'){
    const role=mapTool,level=targetLevel[role];
    const floor=floorName(scene,level),label=moveLabel(role);
    instruction=rules(role).rule==='candidates'
      ? availableCandidates(role).some(candidate=>levelOf(candidate)===level)
        ? t("点击{0}的候选点放置{1}。", floor, label)
        : t("{0}没有符合条件的候选点。可改选楼层，或在「摆位与插座」中添加。", floor)
      : t("点击{0}平面图上的房间放置{1}。", floor, label);
  }
  if(status.textContent!==instruction) status.textContent=instruction;
  el('move-floor-tools').hidden=!instruction;
  el('cancel-move').hidden=!moving;
}
function renderExtraCards(){
  for(const [id,card] of extraCards){
    if(extras.has(id)) continue;
    card.remove();extraCards.delete(id);
  }
  for(const item of extras.values()){
    const {id,point,profile,placement:settings}=item,label=moveLabel(id),isRouter=isRouterId(id);
    let card=extraCards.get(id);
    if(!card){
      card=document.createElement('div');card.className='device-placement-card';card.dataset.device=id;
      card.innerHTML=t("<div class=\"device-placement-name\"><strong></strong><span></span></div><label data-model>型号<select></select></label>")+
        t("<label data-floor>目标楼层<select></select></label><button class=\"quiet\" type=\"button\" data-place>放置</button>")+
        t("<button class=\"quiet\" type=\"button\" data-rules>摆位规则</button><button class=\"quiet\" type=\"button\" data-remove>移除</button><p class=\"extra-device-detail\"></p>");
      const profilePicker=card.querySelector<HTMLSelectElement>('[data-model] select')!;
      profilePicker.add(new Option(t("通用路由器 · 20 dBm"),''));
      for(const model of routerProfiles) profilePicker.add(new Option(model.name,model.id));
      profilePicker.addEventListener('change',()=>{item.profile=profilePicker.value||undefined;render();});
      const floorSelect=card.querySelector<HTMLSelectElement>('[data-floor] select')!;
      for(const [level] of floorsOf(scene).entries()) floorSelect.add(new Option(floorName(scene,level),String(level)));
      floorSelect.addEventListener('change',()=>beginPlacement(id,Number(floorSelect.value)));
      card.querySelector('[data-place]')!.addEventListener('click',()=>beginPlacement(id,targetLevel[id]));
      card.querySelector('[data-rules]')!.addEventListener('click',()=>openPlacementRules(id));
      card.querySelector('[data-remove]')!.addEventListener('click',()=>{
        extras.delete(id);delete targetLevel[id];
        if(mapTool===id) mapTool='probe';
        if(placementDevice===id) placementDevice='main';
        moveFeedback=t("已移除{0}。", label);render();
      });
      extraCards.set(id,card);el('extra-device-cards').append(card);
    }
    card.classList.toggle('active',mapTool===id);
    card.querySelector('strong')!.textContent=label;
    const locked=settings.rule==='fixed',restriction=locked?t(" · 位置已锁定"):settings.rule==='candidates'?t(" · 仅限候选点"):'';
    card.querySelector('span')!.textContent=t("当前在 {0}{1}", floorName(scene,levelOf(point)), restriction);
    card.querySelector<HTMLElement>('[data-model]')!.hidden=!isRouter;
    const profileSelect=card.querySelector<HTMLSelectElement>('[data-model] select')!;
    profileSelect.value=profile??'';profileSelect.setAttribute('aria-label',t("{0}型号", label));
    const floorSelect=card.querySelector<HTMLSelectElement>('[data-floor] select')!;
    floorSelect.value=String(targetLevel[id]);floorSelect.disabled=locked;floorSelect.setAttribute('aria-label',t("{0}目标楼层", label));
    card.querySelector<HTMLElement>('[data-floor]')!.hidden=floorSelect.options.length===1;
    const place=card.querySelector<HTMLButtonElement>('[data-place]')!;
    place.disabled=locked;place.setAttribute('aria-label',t("放置{0}", label));place.setAttribute('aria-pressed',String(mapTool===id));
    card.querySelector('[data-remove]')!.setAttribute('aria-label',t("移除{0}", label));
    const supported=!profile||Boolean(routerProfile(profile)?.channels[band]);
    card.querySelector('.extra-device-detail')!.textContent=isRouter
      ? supported?t("有线接入 · 计入当前频段"):t("有线接入 · 型号不支持 {0} GHz", band)
      : t("无线接入 · 自动选择最佳回程路由器");
  }
}
function renderPlacement(){
  const role=placementDevice,node=placed(role),settings=rules(role),active=availableCandidates(role);
  const picker=el<HTMLSelectElement>('placement-device');
  const ids=activeDevices();
  if(picker.options.length!==ids.length||ids.some((id,index)=>picker.options[index]?.value!==id||picker.options[index]?.text!==moveLabel(id))){
    picker.replaceChildren(...ids.map(id=>new Option(moveLabel(id),id)));
  }
  picker.value=role;
  el<HTMLSelectElement>('placement-rule').value=settings.rule;
  const height=el<HTMLInputElement>('placement-height');
  height.value=String(antennaHeight(node));height.disabled=settings.heightLocked;
  height.max=String(Math.floor((floorsOf(scene)[levelOf(node)].height-.01)*20)/20);
  el<HTMLInputElement>('placement-height-lock').checked=settings.heightLocked;
  el<HTMLInputElement>('placement-bearing-lock').checked=bearingLocked;
  el<HTMLInputElement>('placement-wire').checked=settings.ethernetRequired;
  el('placement-bearing-control').hidden=role!=='main';
  el('placement-wire-control').hidden=!isRouterId(role)||settings.rule!=='candidates';
  for(const id of ['antenna-azimuth','antenna-tilt']) el<HTMLInputElement>(id).disabled=bearingLocked;
  el('candidate-cancel').hidden=!markingCandidate;
  el('placement-focus').hidden=!focus;
  const current=candidates.find(candidate=>samePosition(candidate,node));
  const warning=settings.rule==='candidates'&&!active.some(candidate=>samePosition(candidate,node))?t(" · 请选择一个合规候选点"):'';
  el('placement-location').textContent=`${nodeLabel(role)} · ${floorName(scene,levelOf(node))} · ${current?localLabel(current.label):`${node.x.toFixed(2)}, ${node.y.toFixed(2)} m`}${warning}`;
  const list=el('placement-candidates');
  const rows=candidates.map((candidate,index)=>{
    const row=document.createElement('div');row.className='placement-candidate';
    const label=document.createElement('span');label.textContent=`${localLabel(candidate.label)} · ${floorName(scene,levelOf(candidate))} · ${candidate.ethernet?t("电源 + 网口"):t("电源")}`;
    const move=document.createElement('button');move.type='button';move.className='quiet';move.dataset.candidate=String(index);
    move.textContent=samePosition(candidate,node)?t("当前位置"):t("摆在这里");move.setAttribute('aria-label',move.textContent+' '+candidate.label);
    move.disabled=settings.rule==='fixed'||!active.includes(candidate)||samePosition(candidate,node);
    const remove=document.createElement('button');remove.type='button';remove.className='quiet';remove.dataset.removeCandidate=String(index);
    remove.textContent=t("移除");remove.setAttribute('aria-label',t("移除候选点 ")+candidate.label);
    row.append(label,move,remove);return row;
  });
  list.replaceChildren(...rows);
}
function renderProbe(settings:CoverageSettings,visible:boolean){
  const details=el<HTMLDetailsElement>('probe-explain');
  const canMeasure=visible&&levelOf(probe)===floorLevel&&onFloor(scene,probe);
  details.hidden=!canMeasure;
  if(!canMeasure) return '';
  const room=floorsOf(scene)[floorLevel].rooms.find(item=>contains(item,probe))!;
  const {id,eirp,signal,angleLoss,loss,bestRoute}=coverageModel(settings).explain(probe);
  const terms=[
    [t("最强信号设备"),moveLabel(id)],
    [t("等效发射功率"),`${eirp.toFixed(1)} dBm`],
    [t("距离损耗 · {0} m", loss.meters.toFixed(1)),`${loss.distanceDb.toFixed(1)} dB`],
    [t("墙体损耗"),`${loss.wallDb} dB`],[t("门扇损耗"),`${loss.doorDb} dB`],[t("楼板损耗"),`${loss.floorDb} dB`],
  ];
  if(angleLoss>0) terms.push([t("方向损耗"),`${angleLoss.toFixed(1)} dB`]);
  const route=bestRoute.rateMbps>0?moveLabel(bestRoute.id):t("无可用路径");
  terms.push([t("估算速率最佳路径"),route],[t("端到端速率（估算）"),`${bestRoute.rateMbps.toFixed(1)} Mbps`]);
  if(bestRoute.backhaul&&bestRoute.rateMbps>0){
    const link=bestRoute.backhaul;
    terms.push([t("两段链路模式"),link.sharedAirtime?t("同频分时"):t("异频独立")],
      [t("接入段 / 回程段"),`${bestRoute.accessMbps.toFixed(1)} / ${link.rateMbps.toFixed(1)} Mbps`]);
  }
  el('probe-losses').replaceChildren(...terms.map(([name,value])=>{
    const row=document.createElement('div'),term=document.createElement('dt'),number=document.createElement('dd');
    term.textContent=name;number.textContent=value;row.append(term,number);return row;
  }));
  return mapMetric==='rate'
    ? t("{0} · 离地 1.15 m · {1} Mbps · {2}",localLabel(room.name),bestRoute.rateMbps.toFixed(1),route)
    : t("{0} · 离地 1.15 m · {1} · {2}", localLabel(room.name), db(signal), moveLabel(id));
}
function sumFloors(rows:ReturnType<typeof summarizeTrace>){
  return rows.reduce((sum,row)=>({good:sum.good+row.good,total:sum.total+row.total,missing:sum.missing+row.missing}),{good:0,total:0,missing:0});
}
function renderComparison(settings:CoverageSettings){
  const results=el('compare-results'),save=el<HTMLButtonElement>('compare-save');
  const hasSamples=traceSummary.some(row=>row.total>0);
  save.disabled=!hasSamples;
  save.textContent=baseline?t("更新基准"):t("保存为基准");
  el('compare-clear').hidden=!baseline;
  results.hidden=true;
  const status=el('compare-status');
  if(!baseline){
    status.textContent=t("保存当前方案，再移动设备或更换路由器。");
    return;
  }
  if(baseline.context!==comparisonContext(settings)){
    status.textContent=t("户型、门状态、信道或噪声假设已改变。恢复原配置继续比较，或保存新的基准。");
    return;
  }
  if(!hasSamples){status.textContent=t("正在等待当前覆盖结果。");return;}
  const previous=summarizeTrace(baseline.grid,scene,displayTarget(),displayValue);
  const current=summarizeTrace(traceResult!,scene,displayTarget(),displayValue);
  const withWhole=(rows:typeof previous)=>[sumFloors(rows),...rows];
  const before=withWhole(previous),after=withWhole(current);
  const rate=({good,total}:typeof before[number])=>total?100*good/total:null;
  el('compare-rows').replaceChildren(...after.map((row,index)=>{
    const tr=document.createElement('tr'),label=document.createElement('th');
    label.scope='row';label.textContent=index===0?t("整栋"):floorName(scene,index-1);tr.append(label);
    const a=rate(before[index]),b=rate(row);
    const delta=a===null||b===null?null:Math.round((b-a)*10)/10;
    for(const value of [a,b]) tr.insertCell().textContent=value===null?'—':`${value.toFixed(1)}%`;
    const change=tr.insertCell();
    change.textContent=delta===null?'—':t("{0}{1} 个百分点", delta>0?'+':'', delta.toFixed(1));
    if(delta) change.className=delta>0?'positive':'negative';
    return tr;
  }));
  el('compare-reference').textContent=t("基准 · {0}", baseline.describe());
  status.textContent=mapMetric==='rate'?
    t("同一户型及噪声假设 · 离地 1.15 m · 估算速率 ≥ {0} Mbps",rateTargetMbps):
    t("同一户型及主路由信道 · 离地 1.15 m · 统一门槛 {0} dBm", target);
  results.hidden=false;
}
function render(){
  renderPlacement();
  renderDevicePlacement();
  pressed(bands,'band',String(band));pressed(modes,'mode',mode);pressed(views,'view',view);
  const settings=coverageSettings(),id=JSON.stringify(settings);
  requestCoverage(settings,id);
  renderWorkflow();
  const trace=traceResult;
  const whole=view==='building';
  if(experiment&&experiment.sceneId!==id){
    experiment=undefined;validationOverlay=false;
    el('validation-status').textContent=t("仿真设置已变更，请重新加载测点。");
  }
  canvas.classList.toggle('flat',view==='2d');
  canvas.classList.toggle('orbit',whole);
  const stairCount=(scene.upperFloors??[]).reduce((count,floor)=>count+(floor.stairs?.length??0),0);
  canvas.setAttribute('aria-label',whole?t("可旋转的整栋 WiFi 覆盖模型")+(stairCount?t("，含 {0} 段楼梯", stairCount):''):t("本层户型与预测热图"));
  el('building-controls').hidden=!whole;el('compass').hidden=whole;
  el('interior-control').hidden=!whole;
  el('weak-filter').hidden=!whole||!volumeEnabled;
  el<HTMLInputElement>('weak-only').checked=weakOnly;
  el<HTMLInputElement>('interior-toggle').checked=interiorView;
  const rateView=mapMetric==='rate',low=rateView?'0':'≤−90',high=rateView?`${maxRateMbps.toFixed(1)} Mbps`:'≥−25 dBm';
  el('map-legend-title').textContent=t(rateView?"端到端速率（估算）":"信号强度");
  el('map-legend-low').textContent=el('section-legend-low').textContent=low;
  el('map-legend-high').textContent=el('section-legend-high').textContent=high;
  el('section-metric-label').textContent=t(rateView?"各高度的估算端到端速率":"各高度的接收功率");
  el('weak-filter-label').textContent=rateView?t("只看低于 {0} Mbps",rateTargetMbps):t("只看弱信号");
  el('map-legend').hidden=!trace?.points.length||(whole&&(interiorView||validationOverlay));
  el('residual-legend').hidden=!(whole&&validationOverlay);
  const volumeToggle=el<HTMLInputElement>('volume-toggle');
  volumeToggle.checked=whole&&volumeEnabled;
  el<HTMLInputElement>('section-toggle').checked=sectionEnabled;
  updateSection();
  floorHeat=[];
  const hasVolume=Boolean(trace?.points.some(point=>point.signal!==null));
  volumeToggle.disabled=!hasVolume;
  const volumeStatus=el('volume-status');
  const links=trace?.backhauls??[],readyLinks=links.filter(link=>link.snrDb>=recommendedSnr);
  volumeStatus.textContent=links.length?t("5 GHz 回程 · {0}/{1} 台无线节点达到建议余量（{2} dB SNR）",readyLinks.length,links.length,recommendedSnr):'';
  volumeStatus.hidden=!volumeStatus.textContent;
  el('network-backhaul').hidden=!links.length;
  const backhaulRows=links.map(link=>{
    const row=document.createElement('li');
    const state=link.snrDb>=recommendedSnr?t("回程充足"):link.rateMbps>0?t("回程偏弱"):t("回程不可用");
    const linkText=document.createElement('span'),pathText=document.createElement('small');
    linkText.textContent=t("{0} ↔ {1} · 正向 {2} / 反向 {3} · 最低 SNR {4} dB · 回程估算 {5} Mbps · {6}",
      moveLabel(link.relayId),moveLabel(link.routerId),db(link.dbm),db(link.returnDbm),link.snrDb.toFixed(1),link.rateMbps.toFixed(1),state);
    const {meters,wallDb,doorDb,floorDb}=link.loss;
    pathText.textContent=t("三维距离 {0} m · 墙 {1} dB · 门 {2} dB · 楼板 {3} dB",meters.toFixed(1),wallDb,doorDb,floorDb);
    row.append(linkText,pathText);
    return row;
  });
  el('network-backhaul-links').replaceChildren(...backhaulRows);
  const sectionToggle=el<HTMLInputElement>('section-toggle');
  sectionToggle.disabled=!hasVolume;
  const solverStatus=el('solver-status');
  const solverText=coverageStatus();
  if(solverStatus.textContent!==solverText) solverStatus.textContent=solverText;
  el('source').lastChild!.textContent=' '+localLabel(origin);
  el('scene-notes').textContent=scene.notes.map(localLabel).join('　');
  const floor=floorsOf(scene)[floorLevel], floorCount=floorPicker.options.length;
  floorPicker.value=String(floorLevel);
  el('scene-meta').textContent=floorCount===1
    ? t("{0} × {1} m · {2} 个区域", numberText(scene.width), numberText(scene.depth), floor.rooms.length)
    : t("共 {0} 层 · 本层高 {1} m · 主路由在{2}", floorCount, numberText(floor.height), floorName(scene,levelOf(main)));

  renderDoors();
  const hardware=selectedRouter(),channel=hardware?.channels[band];
  el('router-evidence').hidden=!channel;
  el('generic-pattern').hidden=Boolean(device);
  const powerField=el<HTMLInputElement>('power');
  powerField.readOnly=Boolean(channel);powerField.value=String(usedPower());
  for(const button of bands.querySelectorAll<HTMLButtonElement>('[data-band]')){
    const frequency=Number(button.dataset.band) as Band;
    const unsupported=hardware&&!hardware.channels[frequency];
    button.disabled=Boolean(unsupported);
    button.title=unsupported?t("{0} 不支持 {1} GHz。", hardware.name, frequency):'';
  }
  if(hardware&&channel){
    el('router-metadata').textContent=t("{0} · FCC {1} · 信道 {2} · {3} · {4} dBm 传导总功率 · {5} dBi 峰值增益", hardware.standard, hardware.fccId, channel.channel, channel.mode, channel.powerDbm, channel.peakGainDbi);
    const report=el<HTMLAnchorElement>('router-report');report.href=channel.source;report.title=localLabel(channel.report);
    const gainReport=el<HTMLAnchorElement>('router-gain-report');
    gainReport.hidden=!channel.gainSource;
    if(channel.gainSource) gainReport.href=channel.gainSource;
    for(const link of document.querySelectorAll<HTMLAnchorElement>('[data-router-spec]')) link.href=hardware.manufacturer;
  }
  el('map-band').textContent=channel?`${band} GHz · ch ${channel.channel}`:band+' GHz';el('map-mode').textContent=networkLabel();
  const point=renderProbe(settings,!whole&&mapTool==='probe'&&!markingCandidate);
  const readout=trace
    ? whole?(sectionEnabled?t("紫色虚线是当前切线。"):volumeEnabled?(weakOnly&&!trace.points.some(point=>displayValue(point)<displayTarget())?t("没有低于门槛的采样点。取消筛选可查看全部。"):t("三维采样点 · 拖动旋转")):'')
      : point||(mapTool==='probe'&&!markingCandidate?t("点房间查看信号"):'')
    : '';
  el('point-readout').textContent=whole&&validationOverlay&&experiment?(experiment.synthetic?t("合成数据 · "):t("实测留出点 · "))+t(metricNames[evaluationModel])+t("误差 · 拖动旋转"):readout;
  traceSummary=trace?summarizeTrace(trace,scene,target):[];
  const totals=sumFloors(traceSummary);
  const rateRows=trace?summarizeTrace(trace,scene,rateTargetMbps,point=>point.rateMbps):[];
  const rateTotals=sumFloors(rateRows);
  const configText=[hardware?.name??t("自定义天线"),`${band} GHz`,networkLabel(),t("门槛 {0} dBm", target)].join(' · ');
  el('coverage-config').textContent=configText;
  const result=document.createElement('article');result.className='result-item current coverage-total';
  const mainMetric=document.createElement('strong'),detail=document.createElement('p');
  if(trace&&totals.total){
    mainMetric.textContent=t("{0}/{1} 个预测采样点达标", totals.good, totals.total);
    detail.textContent=t("低于门槛 {0} 点", totals.total-totals.good);
  }else{
    mainMetric.textContent=coverageStatus();
  }
  result.append(mainMetric);if(detail.textContent) result.append(detail);
  const service=document.createElement('article');service.className='result-item';
  const serviceMetric=document.createElement('strong'),serviceNote=document.createElement('p');
  serviceMetric.textContent=t("{0}/{1} 个采样点估算速率 ≥ {2} Mbps",rateTotals.good,rateTotals.total,rateTargetMbps);
  serviceNote.textContent=t("20 MHz · 单终端 · 单空间流");
  service.append(serviceMetric,serviceNote);
  el('result-grid').replaceChildren(...(rateTotals.total?[result,service]:[result]));
  const coverageFloors=el('coverage-floors');
  coverageFloors.hidden=!trace||!totals.total;
  coverageFloors.replaceChildren(...(trace?traceSummary.map((row,level)=>{
    const samples=traceFloor(trace,scene,level).flatMap(point=>point.signal===null?[]:[point.signal]).sort((a,b)=>a-b);
    const middle=Math.floor(samples.length/2);
    const median=samples.length?(samples[Math.floor((samples.length-1)/2)]+samples[middle])/2:undefined;
    const button=document.createElement('button');button.type='button';button.className='coverage-floor';button.dataset.coverageFloor=String(level);
    button.setAttribute('aria-label',t("查看{0}热图", floorName(scene,level)));
    const heading=document.createElement('strong');heading.textContent=floorName(scene,level);
    const counts=document.createElement('span');counts.textContent=row.total?t("达标 {0}/{1}", row.good, row.total):t("无采样点");
    const signal=document.createElement('span');signal.textContent=median===undefined?t("信号中位数 —"):t("信号中位数 {0} · 余量 {1}{2} dB", db(median), median-target>=0?'+':'', Math.round(median-target));
    const rate=document.createElement('span');rate.textContent=t("估算速率 ≥ {0} Mbps · {1}/{2}",rateTargetMbps,rateRows[level].good,row.total);
    button.append(heading,counts,signal,rate);return button;
  }):[]));
  el('method').hidden=!trace;
  el('method').textContent=t("按离地 1.15 m 的采样面统计。余量为信号中位数与覆盖门槛的差值。");
  renderComparison(settings);
  el('science-input').textContent=t("户型来源 · {0}", localLabel(origin));
  el('science-solver').textContent=trace?t("{0} · {1} m 网格 · 浏览器计算", t(modelName), trace.step):coverageStatus();
  el('science-validation').textContent=experiment?(experiment.synthetic?t("当前使用合成数据"):t("已导入本宅实测")):t("尚无本宅实测");
  renderValidation();
  draw();
}
function renderPublicBenchmark(){
  const cards=Object.entries(publicBenchmark.models).map(([id,value])=>{
    const box=document.createElement('article');box.className='metric-card';
    const title=document.createElement('strong');title.textContent=id==='fixed_exponent'?t("固定距离指数 n = 3"):t("从训练摆位拟合距离指数");
    const metric=document.createElement('b');metric.textContent=`${value.mae.toFixed(2)} dB`;
    const description=document.createElement('span');description.textContent=t("MAE · {0} 个实测点 · RMSE {1} dB", value.n, value.rmse.toFixed(2));
    box.append(title,metric,description);return box;
  });
  el('public-metrics').replaceChildren(...cards);
  const limit=Math.ceil(Math.max(...publicBenchmark.folds.map(item=>item.fixed_exponent)));
  el('public-folds').replaceChildren(...publicBenchmark.folds.map(item=>{
    const row=document.createElement('div');
    const text=document.createElement('span');text.textContent='AP '+item.ap_id;
    const track=document.createElement('span');track.className='public-track';
    const bar=document.createElement('i');bar.style.width=`${item.fixed_exponent*100/limit}%`;track.append(bar);
    const value=document.createElement('span');value.textContent=item.fixed_exponent.toFixed(2)+' dB';
    row.append(text,track,value);return row;
  }));
}
renderPublicBenchmark();

function renderValidation(){
  const frame=el('validation-body'),source=el('validation-source');
  frame.hidden=!experiment;
  source.classList.toggle('validation-source-synthetic',Boolean(experiment?.synthetic));
  if(!experiment){source.textContent=t("尚无实测数据");evaluated=[];return;}
  const dataset=experiment;
  const model=coverageModel({...coverageSettings(),frequencyMHz:dataset.frequencyMHz});
  evaluated=fitAndEvaluate(dataset.measurements,scene,main,band,usedPower(),undefined,dataset.frequencyMHz,model.signalAt);
  const holdout=evaluated.filter(row=>row.split==='holdout');
  const common=holdout;
  const calibration=evaluated.length-holdout.length;
  source.textContent=(dataset.synthetic?t("合成演示 · 非实测"):t("实测 CSV"))+t(" · {0} 校准 / {1} 留出", calibration, holdout.length);
  const models:MetricKey[]=['baseline','corrected'];
  if(!models.includes(evaluationModel)) evaluationModel='corrected';
  const selected=stats(common,evaluationModel,target);
  el('validation-overview').replaceChildren(...[
    [t("平均绝对误差"),selected.mae===null?'—':`${selected.mae.toFixed(1)} dB`],
    [t("独立验证点"),`${selected.n}/${holdout.length}`],
    [t("门槛误判"),selected.n?t("{0} 点", selected.misses):'—']
  ].map(([label,value])=>{
    const card=document.createElement('article');card.className='metric-card';
    const heading=document.createElement('strong');heading.textContent=label;
    const figure=document.createElement('b');figure.textContent=value;
    card.append(heading,figure);return card;
  }));
  chartKeys=['corrected'];
  el('plot-legend').replaceChildren(...chartKeys.map(key=>{
    const caption=document.createElement('span'),dot=document.createElement('i');
    dot.style.backgroundColor=modelColors[key];caption.append(dot,t(metricNames[key]));
    return caption;
  }));
  const number=(v:number|null)=>v===null?'—':v.toFixed(1);
  el('validation-metrics').replaceChildren(...models.map(key=>{
    const metric=stats(common,key,target);
    const box=document.createElement('article');box.className='metric-card';
    const heading=document.createElement('strong');heading.textContent=t(metricNames[key]);heading.style.color=modelColors[key];
    const value=document.createElement('b');value.textContent=number(metric.mae);
    const suffix=document.createElement('small');suffix.textContent=' dB MAE';value.append(suffix);
    const row=document.createElement('span');row.textContent=t("RMSE {0} dB · 偏差 {1} dB", number(metric.rmse), number(metric.bias));
    const coverage=document.createElement('span');coverage.textContent=metric.n?t("{0}/{1} 个留出点 · 门槛误判 {2} 点", metric.n, holdout.length, metric.misses):t("0/{0} 个留出点可评分", holdout.length);
    box.append(heading,value,row,coverage);return box;
  }));
  const selector=el<HTMLSelectElement>('validation-model');
  selector.replaceChildren(...models.map(key=>new Option(t(metricNames[key]),key,false,key===evaluationModel)));
  const ranked=common.filter(row=>row[evaluationModel]!==undefined).sort((a,b)=>Math.abs(b[evaluationModel]!-b.measured)-Math.abs(a[evaluationModel]!-a.measured)).slice(0,7);
  const table=document.createElement('table');
  const headers=table.createTHead().insertRow();
  for(const label of [t("测点"),t("参考"),t("预测"),t("误差")]){
    const th=document.createElement('th');th.scope='col';th.textContent=label;headers.append(th);
  }
  const body=table.createTBody();
  for(const row of ranked){
    const line=body.insertRow(),level=levelOf(row.point),pred=row[evaluationModel]!;
    for(const label of [`#${row.index+1} · ${floorName(scene,level)} · ${row.point.antennaHeight} m`,number(row.measured),number(pred),number(pred-row.measured)]){
      line.insertCell().textContent=label;
    }
  }
  if(!ranked.length) body.insertRow().insertCell().textContent=t("当前模型没有可评分的留出预测。");
  el('validation-points').replaceChildren(table);
  chart(el<HTMLCanvasElement>('validation-plot'),common,chartKeys);
}
function installMeasurements(csv:string,source:string,synthetic:boolean){
  const measurements=parseMeasurements(csv,scene);
  const sceneId=JSON.stringify(coverageSettings());
  const channel=selectedChannel();
  experiment={source,synthetic,measurements,sceneId,frequencyMHz:channel?.frequencyMHz??frequencyDefaults[band],bandwidthMHz:channel?.bandwidthMHz??20};
  const frequency=el<HTMLInputElement>('validation-frequency'),bandwidth=el<HTMLSelectElement>('validation-bandwidth');
  frequency.value=String(experiment.frequencyMHz);frequency.readOnly=Boolean(channel);
  bandwidth.value=String(experiment.bandwidthMHz);bandwidth.disabled=Boolean(channel);
  validationOverlay=false;evaluationModel='corrected';
  el('validation-status').textContent=synthetic?t("合成参考值由路径损耗模型加扰动生成，用于演示评测流程。"):t("已装载 CSV。请核对发射位置、中心频率、带宽和现场状态。");
  render();
}
function loadEvaluationFile(id:string,apply:(file:File)=>Promise<void>){
  el<HTMLInputElement>(id).addEventListener('change',async event=>{
    const field=event.currentTarget as HTMLInputElement,file=field.files?.[0];
    field.value='';
    if(!file) return;
    try{
      if(file.size>3*1024*1024) throw new Error(t("评测文件须小于 3 MB。"));
      await apply(file);
    }catch(error){el('validation-status').textContent=error instanceof Error?error.message:t("无法读入评测文件。");}
  });
}
loadEvaluationFile('validation-data',async file=>installMeasurements(await file.text(),file.name,false));
el('validation-demo').addEventListener('click',()=>{
  try{installMeasurements(sampleMeasurements(scene,main,band,usedPower()),t("合成演示"),true);}
  catch(error){el('validation-status').textContent=error instanceof Error?error.message:t("此户型没有足够的演示测点。");}
});
el('validation-template').addEventListener('click',()=>{
  saveFile(csvHeader+'\n1,1.0,1.0,1.15,-48,calibration\n1,2.0,1.0,1.15,-52,holdout\n1,1.0,2.0,1.15,-55,holdout\n','wifisim-measurement-template.csv','text/csv');
});
for(const id of ['validation-frequency','validation-bandwidth']){
  el(id).addEventListener('change',()=>{
    if(!experiment||selectedChannel()) return;
    const frequency=el<HTMLInputElement>('validation-frequency');
    const bandwidth=el<HTMLSelectElement>('validation-bandwidth');
    const f=frequency.valueAsNumber,b=Number(bandwidth.value);
    const [min,max]=band===2.4?[2400,2500]:band===5?[4900,5925]:[5925,7125];
    if(!Number.isFinite(f)||f-b/2<min||f+b/2>max){
      frequency.value=String(experiment.frequencyMHz);bandwidth.value=String(experiment.bandwidthMHz);
      el('validation-status').textContent=t("信道中心与带宽须落在当前频段内。");return;
    }
    experiment.frequencyMHz=f;experiment.bandwidthMHz=b;
    el('validation-status').textContent=t("已按当前信道重新预测测点。");
    render();
  });
}
el('validation-report').addEventListener('click',()=>{
  if(!experiment) return;
  const settings=coverageSettings(), common=evaluated.filter(row=>row.split==='holdout');
  const reference=validationReference(experiment.sceneId,experiment.measurements,experiment.frequencyMHz,experiment.bandwidthMHz,scene);
  const keys:MetricKey[]=['baseline','corrected'];
  saveJson({format:'wifisim-validation-report-v1',source:experiment.source,synthetic:experiment.synthetic,
    evaluationId:reference.id,model:modelName,device,settings,
    frequencyMHz:experiment.frequencyMHz,bandwidthMHz:experiment.bandwidthMHz,target,
    holdoutCount:common.length,comparableCount:common.length,
    metrics:Object.fromEntries(keys.map(key=>[key,stats(common,key,target)])),points:evaluated},'wifisim-validation-report.json');
});
el<HTMLSelectElement>('validation-model').addEventListener('change',event=>{evaluationModel=(event.currentTarget as HTMLSelectElement).value as MetricKey;render();});
el('validation-map').addEventListener('click',()=>{
  if(!experiment) return;
  validationOverlay=true;view='building';interiorView=true;volumeEnabled=false;sectionEnabled=false;render();
  el('viewport').scrollIntoView({block:'center'});
});
new ResizeObserver(()=>{
  if(experiment) chart(el<HTMLCanvasElement>('validation-plot'),evaluated.filter(row=>row.split==='holdout'),chartKeys);
}).observe(el('validation-plot'));

function renderDoors(){
  const container=el('door-list');
  const rows:HTMLElement[]=[];
  for(const [level,floor] of floorsOf(scene).entries()){
    let count=0;
    floor.walls.forEach((wall,index)=>{
      if(wall.material!=='door') return;
      count++;
      const door=doorOf(wall,floor.height);
      const row=document.createElement('div');row.className='door-row';
      const label=document.createElement('div');
      label.textContent=`${floorName(scene,level)} · ${t(doorMaterialNames[door.material])} ${count}`;
      const loss=document.createElement('span');
      loss.textContent=door.open?t("开启"):t("关闭");
      const button=document.createElement('button');
      button.id=`door-${level}-${index}`;
      button.type='button';button.className='quiet';button.textContent=door.open?t("关门"):t("开门");
      button.setAttribute('aria-label',`${label.textContent}：${button.textContent}`);
      button.addEventListener('click',()=>{
        wall.door={...door,open:!door.open};
        render();
        el(button.id).focus({preventScroll:true});
      });
      label.append(loss);row.append(label,button);rows.push(row);
    });
  }
  const tip=document.createElement('p');tip.className='door-tip';
  tip.textContent=rows.length?t("开关状态随场景导出。门材和门高可在「编辑户型」中更改。"):t("此户型没有门。可在「编辑户型」选择墙段添加。");
  rows.push(tip);
  container.replaceChildren(...rows);
}
function currentPlacement():PlacementPlan{
  return {version:1,main,relay,settings:placement,bearingLocked,azimuth:antenna.azimuth,tilt:antenna.tilt,candidates,focus,
    network:{mode,devices:structuredClone([...extras.values()]),primaryProfile:device,primaryPower:power,primaryPattern:antenna.pattern,band,noiseFloorDbm}};
}
function setScene(next:Scene,label:string,plan?:PlacementPlan,level=0,previousProbe?:Point){
  scene=next;origin=label;example='';floorLevel=level;
  sectionEnabled=false;cutLocation=undefined;
  resetPlacement();
  main=plan?.main??center(scene.rooms[0]);relay=plan?.relay??center(scene.rooms[Math.min(1,scene.rooms.length-1)]);
  probe=previousProbe&&inside(previousProbe)?previousProbe:center(floorsOf(scene)[level].rooms.at(-1)!,level);
  if(plan){
    placement=plan.settings;bearingLocked=plan.bearingLocked;candidates=plan.candidates;focus=plan.focus;
    antenna={...antenna,azimuth:plan.azimuth,tilt:plan.tilt};
    el<HTMLInputElement>('antenna-azimuth').value=String(antenna.azimuth);
    el<HTMLInputElement>('antenna-tilt').value=String(antenna.tilt);
    if(plan.network){
      const configuration=plan.network;
      mode=configuration.mode;device=configuration.primaryProfile;power=configuration.primaryPower;band=configuration.band;
      noiseFloorDbm=configuration.noiseFloorDbm??defaultNoiseFloor;
      el<HTMLInputElement>('noise-floor').value=String(noiseFloorDbm);
      el<HTMLSelectElement>('router-profile').value=device??'generic';
      if(configuration.primaryPattern) antenna.pattern=configuration.primaryPattern;
      el<HTMLSelectElement>('antenna').value=antenna.pattern;
      for(const item of configuration.devices) extras.set(item.id,item);
    }
    el<HTMLDetailsElement>('placement').open=Boolean(candidates.length||placement.main.rule!=='free'||placement.relay.rule!=='free');
  }
  el('notice').textContent='';
  syncFloors();render();
}
function loadExample(id:string){
  const entry=examples[id];
  if(!entry) return;
  scene=structuredClone(entry.scene);example=id;origin=entry.name;
  floorLevel=0;view='building';mapTool='probe';
  sectionEnabled=false;cutLocation=undefined;
  main=entry.main;relay=entry.relay;probe=entry.probe;
  resetPlacement();
  if(entry.placement){
    candidates=structuredClone(entry.placement.candidates);focus=entry.placement.focus;
  }
  el<HTMLDetailsElement>('placement').open=Boolean(entry.placement);
  el('notice').textContent='';
  syncFloors();render();
}
function resetPlacement(){
  placement=blankPlacement();placementDevice='main';bearingLocked=false;
  for(const [id,card] of extraCards){card.remove();delete targetLevel[id];}
  extraCards.clear();extras.clear();
  candidates=[];focus=undefined;markingCandidate=undefined;
  mapTool='probe';moveFeedback='';
  el('placement-status').textContent='';
  el<HTMLFormElement>('candidate-form').reset();
}
function localizeExampleOptions(){
  examplePicker.replaceChildren(new Option(t("自定义户型"),''),
    ...Object.entries(examples).map(([id,entry])=>new Option(t(entry.name),id)));
  examplePicker.value=example;
}
localizeExampleOptions();
examplePicker.addEventListener('change',()=>{
  if(!examplePicker.value){examplePicker.value=example;return;}
  loadExample(examplePicker.value);
});
floorPicker.addEventListener('change',()=>{
  floorLevel=Number(floorPicker.value);
  moveFeedback='';
  if(mapTool!=='probe'){targetLevel[mapTool]=floorLevel;view='2d';}
  else if(view==='building') view='3d';
  probe=center(floorsOf(scene)[floorLevel].rooms[0],floorLevel);
  render();
});
function grouped(root:HTMLElement,key:string,fn:(value:string)=>void){
  root.addEventListener('click',event=>{
    const value=(event.target as HTMLElement).closest('button')?.dataset[key];
    if(value) {fn(value);render();}
  });
}
grouped(bands,'band',v=>{band=Number(v) as Band;});
const routerPicker=el<HTMLSelectElement>('router-profile');
routerPicker.replaceChildren(...routerProfiles.map(profile=>new Option(profile.name,profile.id)),new Option(t("自定义天线"),'generic'));
routerPicker.value=archerC7.id;
routerPicker.addEventListener('change',()=>{
  const hardware=routerPicker.value==='generic'?undefined:routerProfile(routerPicker.value);
  device=hardware?.id;
  if(hardware&&!hardware.channels[band]) band=5;
  render();
});

grouped(modes,'mode',v=>{
  mode=v as Mode;
  moveFeedback='';
  if(mode==='single'&&mapTool==='relay') mapTool='probe';
  if(mode==='single'&&placementDevice==='relay') placementDevice='main';
});
grouped(views,'view',v=>{
  view=v;
  if(view!=='2d'&&mapTool!=='probe'){mapTool='probe';moveFeedback='';}
});
function beginPlacement(role:NetworkId,level:number){
  if(rules(role).rule==='fixed'||(role==='relay'&&mode==='single')) return;
  mapTool=placementDevice=role;
  targetLevel[role]=floorLevel=level;
  view='2d';sectionEnabled=false;volumeEnabled=false;validationOverlay=false;
  moveFeedback='';markingCandidate=undefined;el('placement-status').textContent='';
  if(rules(role).rule==='candidates') el<HTMLDetailsElement>('placement').open=true;
  render();
}
function openPlacementRules(id:NetworkId){
  placementDevice=id;
  el<HTMLDetailsElement>('placement').open=true;
  renderPlacement();
  el('placement-rule').focus();
}
function addNetworkDevice(kind:'router'|'repeater'){
  if(kind==='repeater'&&mode==='single'){
    mode='repeater';
    if(rules('relay').rule==='fixed') render();
    else beginPlacement('relay',levelOf(relay));
    return;
  }
  if(extras.size>=maxExtraDevices) return;
  const point=vacantPosition(scene,floorLevel,activeDevices().map(placed));
  if(!point){moveFeedback=t("户型内找不到空闲的设备位置。");render();return;}
  let index=2;
  while(extras.has(`${kind}-${index}`)) index++;
  const id:ExtraDeviceId=`${kind}-${index}`;
  extras.set(id,{id,point,placement:newPlacement(),profile:kind==='router'?device:undefined});
  beginPlacement(id,levelOf(point));
}
el('add-router').addEventListener('click',()=>addNetworkDevice('router'));
el('add-repeater').addEventListener('click',()=>addNetworkDevice('repeater'));
el('remove-default-relay').addEventListener('click',()=>{
  mode='single';
  if(mapTool==='relay') mapTool='probe';
  if(placementDevice==='relay') placementDevice='main';
  moveFeedback=t("已移除基础无线节点。");render();
  el('add-repeater').focus({preventScroll:true});
});
for(const role of placementDevices){
  targetFloors[role].addEventListener('change',()=>beginPlacement(role,Number(targetFloors[role].value)));
  moveButtons[role].addEventListener('click',()=>beginPlacement(role,targetLevel[role]));
  el(`placement-rules-${role}`).addEventListener('click',()=>openPlacementRules(role));
}
el('cancel-move').addEventListener('click',()=>{
  if(mapTool==='probe') return;
  const role=mapTool;
  targetLevel[role]=levelOf(placed(role));
  mapTool='probe';moveFeedback='';render();
  const button=role==='main'||role==='relay'?moveButtons[role]:extraCards.get(role)?.querySelector<HTMLButtonElement>('[data-place]');
  button?.focus({preventScroll:true});
});
el('probe-tool').addEventListener('click',()=>{
  mapTool='probe';markingCandidate=undefined;moveFeedback='';
  if(view==='building') view='2d';
  render();
});
el('placement').addEventListener('toggle',drawSoon);
el<HTMLSelectElement>('placement-device').addEventListener('change',event=>{
  placementDevice=(event.currentTarget as HTMLSelectElement).value as NetworkId;render();
});
el<HTMLSelectElement>('placement-rule').addEventListener('change',event=>{
  const rule=(event.currentTarget as HTMLSelectElement).value as PlacementRule;
  rules(placementDevice).rule=rule;
  if(rule==='fixed'){
    targetLevel[placementDevice]=levelOf(placed(placementDevice));
    if(mapTool===placementDevice){mapTool='probe';moveFeedback='';}
  }
  el('placement-status').textContent='';render();
});
for(const [id,key] of [['placement-height-lock','heightLocked'],['placement-wire','ethernetRequired']] as const){
  el<HTMLInputElement>(id).addEventListener('change',event=>{
    rules(placementDevice)[key]=(event.currentTarget as HTMLInputElement).checked;render();
  });
}
el<HTMLInputElement>('placement-bearing-lock').addEventListener('change',event=>{
  bearingLocked=(event.currentTarget as HTMLInputElement).checked;render();
});
el<HTMLInputElement>('placement-height').addEventListener('change',event=>{
  const field=event.currentTarget as HTMLInputElement;
  if(!rules(placementDevice).heightLocked&&field.checkValidity()&&Number.isFinite(field.valueAsNumber)){
    const node={...placed(placementDevice),antennaHeight:field.valueAsNumber};
    setPlaced(placementDevice,node);
    el('placement-status').textContent=t("已更新天线高度。");
  }else el('placement-status').textContent=t("请输入此楼层可用的天线高度。");
  render();
});
el('placement-candidates').addEventListener('click',event=>{
  const button=(event.target as HTMLElement).closest('button');
  if(!button||button.disabled) return;
  if(button.dataset.removeCandidate!==undefined){
    candidates.splice(Number(button.dataset.removeCandidate),1);el('placement-status').textContent=t("已移除候选点。");render();return;
  }
  const candidate=candidates[Number(button.dataset.candidate)];
  if(!candidate) return;
  const error=moveNode(placementDevice,candidate);
  if(!error){
    floorLevel=levelOf(placed(placementDevice));view='2d';mapTool='probe';markingCandidate=undefined;
    moveFeedback=t("已将{0}放在{1}。", moveLabel(placementDevice), floorName(scene,floorLevel));
  }
  el('placement-status').textContent=error||t("已将{0}摆到{1}。", moveLabel(placementDevice), candidate.label);render();
});
el<HTMLFormElement>('candidate-form').addEventListener('submit',event=>{
  event.preventDefault();
  const label=el<HTMLInputElement>('candidate-name').value.trim();
  if(!label){el('placement-status').textContent=t("请填写候选点名称。");return;}
  markingCandidate={label,ethernet:el<HTMLSelectElement>('candidate-access').value==='ethernet'};
  view='2d';mapTool='probe';moveFeedback='';
  el('placement-status').textContent=t("在所选楼层的平面图上点击，标记「{0}」。", label);render();
  el('viewport').scrollIntoView({block:'nearest'});
});
el('candidate-cancel').addEventListener('click',()=>{
  markingCandidate=undefined;el('placement-status').textContent=t("已取消标记。");render();
});
el('placement-focus').addEventListener('click',()=>{
  if(!focus) return;
  probe=focus;floorLevel=levelOf(probe);view='2d';mapTool='probe';markingCandidate=undefined;moveFeedback='';
  if(sectionEnabled) cutLocation=probe;
  el('placement-status').textContent=t("已定位到夹层书桌。");render();
});
function drawSoon(){
  if(frame) return;
  frame=requestAnimationFrame(()=>{frame=0;draw();});
}
function rotate(delta:number){yaw=(yaw+delta)%(2*Math.PI);drawSoon();}
el('rotate-left').addEventListener('click',()=>rotate(-Math.PI/6));
el('rotate-right').addEventListener('click',()=>rotate(Math.PI/6));
canvas.addEventListener('pointerdown',event=>{
  if(view!=='building'||event.button!==0) return;
  canvas.setPointerCapture(event.pointerId);
  drag={id:event.pointerId,x:event.clientX};
});
canvas.addEventListener('pointermove',event=>{
  if(view!=='building'||drag?.id!==event.pointerId) return;
  rotate((event.clientX-drag.x)*.012);
  drag.x=event.clientX;
});
canvas.addEventListener('lostpointercapture',()=>{drag=undefined;});
el<HTMLInputElement>('section-toggle').addEventListener('change',event=>{
  sectionEnabled=(event.currentTarget as HTMLInputElement).checked;
  if(sectionEnabled){volumeEnabled=false;interiorView=false;validationOverlay=false;cutLocation??=probe;}
  render();
  if(sectionEnabled) el('section-panel').scrollIntoView({block:'nearest'});
});
function openVolume(){
  view='building';volumeEnabled=true;sectionEnabled=false;interiorView=false;validationOverlay=false;
  markingCandidate=undefined;mapTool='probe';
}
el<HTMLInputElement>('volume-toggle').addEventListener('change',event=>{
  volumeEnabled=(event.currentTarget as HTMLInputElement).checked;
  if(volumeEnabled) openVolume();
  render();
});
el<HTMLInputElement>('interior-toggle').addEventListener('change',event=>{
  interiorView=(event.currentTarget as HTMLInputElement).checked;validationOverlay=false;
  if(interiorView){sectionEnabled=false;volumeEnabled=false;}
  render();
});
el<HTMLInputElement>('weak-only').addEventListener('change',event=>{
  weakOnly=(event.currentTarget as HTMLInputElement).checked;
  render();
});
el<HTMLSelectElement>('map-metric').addEventListener('change',event=>{
  mapMetric=(event.currentTarget as HTMLSelectElement).value==='rate'?'rate':'signal';
  validationOverlay=false;
  if(view==='building'&&interiorView) interiorView=false;
  render();
});
function refreshSection(){updateSection();drawSoon();}
sectionSlider.addEventListener('input',()=>{
  if(!sectionCut) return;
  cutLocation={...(cutLocation??probe),[cutAxis]:sectionCut.lines[sectionSlider.valueAsNumber]};
  refreshSection();
});
el('section-axes').addEventListener('click',event=>{
  const axis=(event.target as HTMLElement).closest('button')?.dataset.axis;
  if(axis!=='x'&&axis!=='y') return;
  cutAxis=axis;refreshSection();
});
sectionPlan.addEventListener('click',event=>{
  if(!sectionUnproject) return;
  const rect=sectionPlan.getBoundingClientRect();
  const point=sectionUnproject(event.clientX-rect.left,event.clientY-rect.top);
  if(point.x<0||point.x>scene.width||point.y<0||point.y>scene.depth) return;
  cutLocation=point;refreshSection();
});
el('section-probe').addEventListener('click',()=>{cutLocation=probe;refreshSection();});
el('section-stair').addEventListener('click',()=>{
  const stairs=(scene.upperFloors??[]).flatMap((floor,level)=>(floor.stairs??[]).map(stair=>({stair,level:level+1})));
  const choice=stairs.sort((a,b)=>Math.abs(a.level-floorLevel)-Math.abs(b.level-floorLevel))[0];
  if(!choice) return;
  const {from,to}=choice.stair;
  cutLocation={x:(from.x+to.x)/2,y:(from.y+to.y)/2};
  cutAxis=Math.abs(to.x-from.x)>=Math.abs(to.y-from.y)?'y':'x';
  refreshSection();
});
const sectionResize=new ResizeObserver(drawSectionCharts);
sectionResize.observe(sectionPlan);sectionResize.observe(sectionProfile);
canvas.addEventListener('click',event=>{
  if(view==='building') return;
  const rect=canvas.getBoundingClientRect(), p={...unproject({x:event.clientX-rect.left,y:event.clientY-rect.top}),level:floorLevel};
  if(markingCandidate){
    if(view!=='2d') return;
    if(!onFloor(scene,p)||candidates.some(candidate=>samePosition(candidate,p))){
      el('placement-status').textContent=t("请在有楼板的位置标记一个新候选点。");return;
    }
    candidates.push({...p,...markingCandidate});
    el('placement-status').textContent=t("已标记「{0}」。", markingCandidate.label);
    markingCandidate=undefined;el<HTMLFormElement>('candidate-form').reset();
  }else if(mapTool!=='probe'){
    const role=mapTool,error=moveNode(role,p);
    moveFeedback=error||t("已将{0}放在{1}。", moveLabel(role), floorName(scene,levelOf(placed(role))));
    if(!error) mapTool='probe';
  }else if(inside(p)){
    probe=p;
    if(sectionEnabled) cutLocation=probe;
  }
  render();
});
for(const key of ['power','target'] as const) el<HTMLInputElement>(key).addEventListener('change',event=>{
  const input=event.currentTarget as HTMLInputElement;
  if(!input.checkValidity()||input.value===''){input.value=String(key==='power'?power:target);return;}
  if(key==='power'){if(!device) power=input.valueAsNumber;}
  else target=input.valueAsNumber;
  render();
});
el<HTMLInputElement>('noise-floor').addEventListener('change',event=>{
  const input=event.currentTarget as HTMLInputElement;
  if(!input.checkValidity()||!Number.isFinite(input.valueAsNumber)){
    input.value=String(noiseFloorDbm);
    return;
  }
  noiseFloorDbm=input.valueAsNumber;
  render();
});
el<HTMLSelectElement>('antenna').addEventListener('change',event=>{
  antenna.pattern=(event.currentTarget as HTMLSelectElement).value as AntennaInput['pattern'];render();
});
for(const [id,key] of [['antenna-azimuth','azimuth'],['antenna-tilt','tilt']] as const){
  el<HTMLInputElement>(id).addEventListener('change',event=>{
    const field=event.currentTarget as HTMLInputElement;
    if(bearingLocked||!field.value||!field.checkValidity()){field.value=String(antenna[key]);return;}
    antenna[key]=field.valueAsNumber;render();
  });
}
function coverageStatus(){
  if(coverageError) return t("浏览器求解失败 · {0}", coverageError);
  if(!traceResult) return t("正在浏览器计算覆盖");
  return traceResult.points.length?t(modelName)+t(" · 浏览器计算"):t("当前户型没有可计算的室内采样点");
}
function renderWorkflow(){
  el('flow-scene').textContent=localLabel(origin);
  el('flow-device').textContent=`${selectedRouter()?.name??t("自定义路由器")} · ${band} GHz`;
  el('flow-status').textContent=coverageStatus();
  el('flow-action').textContent=coverageError?t("重新计算"):t("查看覆盖图");
}
function showCoverage(){
  if(coverageError){coverageKey='';render();}
  const viewer=el('workbench');viewer.focus({preventScroll:true});viewer.scrollIntoView({block:'start'});
}
el('flow-action').addEventListener('click',showCoverage);
el('science-solve').addEventListener('click',showCoverage);
el('science-wave').addEventListener('click',openWaveLab);
el('wave-use-channel').addEventListener('click',()=>useWaveFrequency(selectedChannel()?.frequencyMHz??frequencyDefaults[band]));
el('science-edit').addEventListener('click',()=>el('edit').click());
el('compare-save').addEventListener('click',()=>{
  if(!traceResult||!traceSummary.some(row=>row.total>0)) return;
  const settings=coverageSettings();
  const ids=activeDevices(),positions=ids.map(placed),routerName=selectedRouter()?.name,scheme=mode;
  const describe=()=>[routerName??t("自定义路由器"),networkLabel(ids,scheme),...ids.map((id,index)=>{
    const point=positions[index];
    return `${moveLabel(id,scheme)} ${floorName(settings.scene,levelOf(point))} (${point.x.toFixed(1)}, ${point.y.toFixed(1)} m)`;
  })].join(' · ');
  baseline={context:comparisonContext(settings),grid:traceResult,describe};
  renderComparison(settings);
});
el('compare-clear').addEventListener('click',()=>{baseline=undefined;renderComparison(coverageSettings());});
el('coverage-floors').addEventListener('click',event=>{
  const level=(event.target as HTMLElement).closest<HTMLButtonElement>('[data-coverage-floor]')?.dataset.coverageFloor;
  if(level===undefined) return;
  view='2d';mapTool='probe';moveFeedback='';sectionEnabled=false;validationOverlay=false;
  floorPicker.value=level;floorPicker.dispatchEvent(new Event('change'));
  el('workbench').focus({preventScroll:true});el('workbench').scrollIntoView({block:'start'});
});
el('reset').addEventListener('click',()=>{
  band=5;mode='single';power=20;target=-67;noiseFloorDbm=defaultNoiseFloor;antenna={...defaultAntenna};
  device=archerC7.id;el<HTMLSelectElement>('router-profile').value=device;
  el<HTMLSelectElement>('antenna').value='iso';el<HTMLInputElement>('antenna-azimuth').value='0';el<HTMLInputElement>('antenna-tilt').value='0';
  el<HTMLInputElement>('power').value='20';el<HTMLInputElement>('target').value='-67';
  el<HTMLInputElement>('noise-floor').value=String(defaultNoiseFloor);
  loadExample(example||'apartment');
});
const importer=el<HTMLInputElement>('import');
el('load').addEventListener('click',()=>importer.click());
importer.addEventListener('change',async()=>{
  const file=importer.files?.[0];importer.value='';
  if(!file) return;
  try{
    if(file.size>1024*1024) throw new Error(t("户型文件须小于 1 MB。"));
    const raw=JSON.parse(await file.text());
    const validated=parseScene(raw);
    const {placementPlan,...geometry}=validated as Scene&{placementPlan?:unknown};
    const next:Scene=geometry;
    const plan=placementPlan===undefined?undefined:parsePlacement(placementPlan,next);
    setScene(next,"导入户型",plan);
  }
  catch(error){el('notice').textContent=error instanceof Error?error.message:t("无法读取户型。");}
});
function saveFile(content:string,name:string,type:string){
  const url=URL.createObjectURL(new Blob([content],{type}));
  const link=document.createElement('a');link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),3000);
}
function saveJson(data:unknown,name:string){saveFile(JSON.stringify(data,null,2),name,'application/json');}
el('export').addEventListener('click',()=>saveJson({...scene,placementPlan:currentPlacement()},'wifisim-scene.json'));
for(const button of document.querySelectorAll<HTMLButtonElement>('[data-close]')) button.addEventListener('click',()=>el<HTMLDialogElement>(button.dataset.close!).close());
const routerDialog=el<HTMLDialogElement>('router-dialog'),routerCanvas=el<HTMLCanvasElement>('router-canvas');
const routerContext=routerCanvas.getContext('2d');
if(!routerContext) throw new Error(t("当前浏览器无法显示路由器画布。"));
const routerView=routerContext;
let routerYaw=2.7,routerDrag:{id:number,x:number}|undefined;
function drawRouterPreview(){
  const hardware=selectedRouter();
  if(!hardware) return;
  const {width,height}=routerCanvas.getBoundingClientRect();
  if(!width||!height) return;
  const dpi=Math.min(devicePixelRatio||1,2);
  routerCanvas.width=Math.round(width*dpi);routerCanvas.height=Math.round(height*dpi);
  routerView.scale(dpi,dpi);
  const scale=Math.min(width/.39,height/.35),sin=Math.sin(routerYaw),cos=Math.cos(routerYaw), pitch=.52;
  const baseY=height/2+scale*.084;
  const shadow=routerView.createRadialGradient(0,0,.01,0,0,.13);
  shadow.addColorStop(0,'#13294132');shadow.addColorStop(1,'#13294100');
  routerView.save();routerView.translate(width/2,baseY);routerView.scale(scale,scale*.33);
  routerView.fillStyle=shadow;routerView.fillRect(-.13,-.13,.26,.26);routerView.restore();
  paintRouter(hardware.id,routerView,(p,z)=>({x:width/2+scale*(cos*p.x-sin*p.y),y:baseY+scale*(pitch*(sin*p.x+cos*p.y)-z)}),[sin,cos,pitch],0,0);
}
function rotateRouter(delta:number){routerYaw=(routerYaw+delta)%(2*Math.PI);drawRouterPreview();}
el('show-router').addEventListener('click',()=>{
  const hardware=selectedRouter();
  if(!hardware) return;
  el('router-title').textContent=hardware.name;
  el('router-size').textContent=hardware.dimensions.join(' × ')+' mm';
  el('router-description').textContent=hardware.antennas
    ? t("拖动模型查看 {0} 根外置天线、前面板和背面接口。", hardware.antennas)
    : t("这款路由器采用内置天线。拖动模型查看立式机身和背面接口。");
  routerCanvas.setAttribute('aria-label',hardware.name+t(" 三维外观"));
  routerYaw=2.7;
  routerDialog.showModal();drawRouterPreview();
});
el('router-left').addEventListener('click',()=>rotateRouter(-Math.PI/4));
el('router-right').addEventListener('click',()=>rotateRouter(Math.PI/4));
routerCanvas.addEventListener('pointerdown',event=>{
  if(event.button!==0) return;
  routerCanvas.setPointerCapture(event.pointerId);
  routerDrag={id:event.pointerId,x:event.clientX};
});
routerCanvas.addEventListener('pointermove',event=>{
  if(routerDrag?.id!==event.pointerId) return;
  rotateRouter((event.clientX-routerDrag.x)*.012);
  routerDrag.x=event.clientX;
});
routerCanvas.addEventListener('lostpointercapture',()=>{routerDrag=undefined;});
new ResizeObserver(drawRouterPreview).observe(routerCanvas);
const edit=el<HTMLDialogElement>('edit-dialog');
el('edit').addEventListener('click',()=>{
  const {width,depth,height,rooms,walls,notes,upperFloors,furniture,windows}=scene;
  el<HTMLInputElement>('width').value=String(width);el<HTMLInputElement>('depth').value=String(depth);el<HTMLInputElement>('height').value=String(height);
  const geometry=el<HTMLTextAreaElement>('geometry');
  geometry.value=JSON.stringify({rooms,walls,notes,upperFloors,furniture,windows},null,2);
  const div=document.createElement('div');div.className='wall-fields';
  const editLevel=floorLevel;
  const heading=document.createElement('p');
  heading.textContent=t("正在编辑 {0} 的墙与门", floorName(scene,editLevel));
  const parseDraft=()=>JSON.parse(geometry.value) as Pick<Scene,'walls'|'upperFloors'>;
  const currentFloor=(draft:ReturnType<typeof parseDraft>)=>editLevel===0?draft:draft.upperFloors![editLevel-1];
  function editDraft(update:(draft:ReturnType<typeof parseDraft>)=>void,refresh=false){
    try{
      const draft=parseDraft();update(draft);
      geometry.value=JSON.stringify(draft,null,2);el('edit-status').textContent='';
      if(refresh) renderEntries();
    }catch(error){el('edit-status').textContent=error instanceof Error?error.message:t("请检查场景 JSON。");}
  }
  function field(text:string,control:HTMLElement){
    const label=document.createElement('label');label.textContent=text;label.append(control);
    return label;
  }
  function numeric(value:number,min:number,max:number,step:string){
    const input=document.createElement('input');input.type='number';input.value=String(value);input.min=String(min);input.max=String(max);input.step=step;input.required=true;
    return input;
  }
  function renderEntries(){
    const current=parseDraft();
    const storyHeight=editLevel===0?height:current.upperFloors![editLevel-1].height;
    const floor=currentFloor(current);
    const entries:HTMLElement[]=[];
    if(editLevel>0){
      const select=document.createElement('select');
      const slab=current.upperFloors![editLevel-1].slab;
      select.add(new Option(t("混凝土"),'concrete',false,slab==='concrete'));
      select.add(new Option(t("木结构"),'wood',false,slab==='wood'));
      select.addEventListener('change',()=>editDraft(draft=>{draft.upperFloors![editLevel-1].slab=select.value as 'wood'|'concrete';}));
      entries.push(field(t("本层楼板"),select));
    }
    floor.walls.forEach((segment,index)=>{
      const material=document.createElement('select');
      for(const [type,name] of Object.entries(materialNames)) material.add(new Option(t(name),type,false,type===segment.material));
      material.addEventListener('change',()=>editDraft(draft=>{
        const wall=currentFloor(draft).walls[index];wall.material=material.value as Material;
        if(wall.material!=='door') delete wall.door;
      },true));
      const entry=document.createElement('div');entry.className='wall-entry';
      entry.append(field(t("墙段 {0} · ({1}, {2}) 至 ({3}, {4})", index+1, numberText(segment.a.x), numberText(segment.a.y), numberText(segment.b.x), numberText(segment.b.y)),material));
      entries.push(entry);
      if(segment.material==='door'){
        const door=doorOf(segment,storyHeight),fields=document.createElement('div');fields.className='door-fields';
        const state=document.createElement('select');state.add(new Option(t("关门"),'closed',false,!door.open));state.add(new Option(t("开门"),'open',false,door.open));
        const kind=document.createElement('select');
        for(const [value,name] of Object.entries(doorMaterialNames)) kind.add(new Option(t(name),value,false,value===door.material));
        const tall=numeric(door.height,1.5,8,'any');
        const updateDoor=()=>{
          if(!tall.reportValidity()) return;
          const next:Door={...door,open:state.value==='open',material:kind.value as DoorMaterial,height:tall.valueAsNumber};
          editDraft(draft=>{currentFloor(draft).walls[index].door=next;});
        };
        for(const input of [state,kind,tall]) input.addEventListener('change',updateDoor);
        fields.append(field(t("门状态"),state),field(t("门材"),kind),field(t("门高（m）"),tall));
        entries.push(fields);
        return;
      }
      const length=Math.hypot(segment.a.x-segment.b.x,segment.a.y-segment.b.y);
      if(length<.58) return;
      const toggle=document.createElement('button');
      toggle.type='button';toggle.className='quiet';toggle.textContent=t("在此墙段开门");
      const controls=document.createElement('div');controls.className='door-add-fields';controls.hidden=true;
      const position=numeric(50,1,99,'1'),width=numeric(Math.min(.9,Math.floor((length-.13)*100)/100),.45,length,'any');
      const apply=document.createElement('button');apply.type='button';apply.className='quiet';apply.textContent=t("添加门");
      apply.addEventListener('click',()=>{
        if(!position.reportValidity()||!width.reportValidity()) return;
        editDraft(draft=>{
          const walls=currentFloor(draft).walls;
          walls.splice(index,1,...cutDoor(walls[index],position.valueAsNumber/100,width.valueAsNumber,storyHeight));
        },true);
      });
      toggle.addEventListener('click',()=>{controls.hidden=!controls.hidden;});
      controls.append(field(t("门中心（从墙段起点 %）"),position),field(t("门宽（m）"),width),apply);
      entry.append(toggle,controls);
    });
    div.replaceChildren(...entries);
  }
  renderEntries();
  el('wall-editor').replaceChildren(heading,div);el('edit-status').textContent='';edit.showModal();
});
el('edit-form').addEventListener('submit',event=>{
  event.preventDefault();
  const width=el<HTMLInputElement>('width').valueAsNumber,depth=el<HTMLInputElement>('depth').valueAsNumber,height=el<HTMLInputElement>('height').valueAsNumber;
  try{
    const draft=parseScene({...JSON.parse(el<HTMLTextAreaElement>('geometry').value),width:scene.width,depth:scene.depth,height});
    const sx=width/scene.width,sy=depth/scene.depth;
    draft.width=width;draft.depth=depth;
    const position=(p:Point)=>({...p,x:p.x*sx,y:p.y*sy});
    const scale=<T extends Footprint>(r:T)=>({...r,...position(r),w:r.w*sx,h:r.h*sy});
    for(const floor of floorsOf(draft)){
      floor.rooms=floor.rooms.map(scale);
      floor.walls=floor.walls.map(w=>({...w,a:position(w.a),b:position(w.b)}));
      floor.furniture=floor.furniture?.map(scale);
      floor.windows=floor.windows?.map(window=>({...window,a:position(window.a),b:position(window.b)}));
    }
    for(const floor of draft.upperFloors??[]){
      floor.openings=floor.openings.map(scale);
      floor.stairs=floor.stairs?.map(stair=>{
        const dx=stair.to.x-stair.from.x,dy=stair.to.y-stair.from.y;
        const widthScale=Math.hypot(dy*sx,dx*sy)/Math.hypot(dx,dy);
        return {...stair,from:position(stair.from),to:position(stair.to),width:stair.width*widthScale};
      });
    }
    const next=parseScene(draft), plan=currentPlacement();
    for(const role of ['main','relay'] as const){
      const node=position(plan[role]);
      if(fitsNode(next,node)){plan[role]=node;continue;}
      if(rules(role).rule==='fixed'||rules(role).heightLocked) throw new Error(t("编辑后的户型无法容纳已锁定的{0}。请先调整其摆位约束。", moveLabel(role)));
      plan[role]=center(next.rooms[role==='main'?0:Math.min(1,next.rooms.length-1)]);
    }
    const occupied=[plan.main,plan.relay];
    for(const item of plan.network?.devices??[]){
      const projected=position(item.point);
      if(fitsNode(next,projected)){item.point=projected;occupied.push(projected);continue;}
      if(item.placement.rule!=='free'||item.placement.heightLocked) throw new Error(t("编辑后的户型无法容纳{0}。请先调整其摆位约束。", moveLabel(item.id)));
      const point=vacantPosition(next,levelOf(item.point),occupied);
      if(!point) throw new Error(t("编辑后的户型没有{0}的可用位置。", moveLabel(item.id)));
      item.point=point;occupied.push(point);
    }
    const count=plan.candidates.length;
    plan.candidates=plan.candidates.map(candidate=>({...candidate,...position(candidate)})).filter(candidate=>onFloor(next,candidate));
    if(plan.focus){const point=position(plan.focus);plan.focus=onFloor(next,point)?point:undefined;}
    setScene(next,"已编辑户型",plan,Math.min(floorLevel,floorsOf(next).length-1),position(probe));
    if(plan.candidates.length<count) el('placement-status').textContent=t("已移除超出新户型范围的候选点。");
    edit.close();
  }catch(error){el('edit-status').textContent=error instanceof Error?error.message:t("无法保存户型。");}
});
const photoDialog=el<HTMLDialogElement>('photo-dialog');
const key=el<HTMLInputElement>('api-key'), generate=el<HTMLButtonElement>('generate');
const photoInputs=['camera','photos'].map(id=>el<HTMLInputElement>(id));
let photos:string[]=[];
let pending:AbortController|undefined;
let preparingPhotos=false;
el('openPhoto').addEventListener('click',()=>photoDialog.showModal());
photoDialog.addEventListener('close',()=>{pending?.abort();key.value='';});
function syncPhotoControls(){
  const busy=preparingPhotos||Boolean(pending);
  generate.disabled=busy||!photos.length;
  for(const input of photoInputs) input.disabled=busy||photos.length===6;
  for(const button of el('thumbnails').querySelectorAll('button')) button.disabled=busy;
}
function renderPhotos(){
  el('photo-count').textContent=t("已选 {0}/6 张", photos.length);
  el('thumbnails').replaceChildren(...photos.map((data,index)=>{
    const div=document.createElement('div');div.className='thumb';
    const img=document.createElement('img');img.src=data;img.alt=t("照片 ")+(index+1);
    const order=document.createElement('span');order.className='thumb-index';order.textContent=String(index+1);order.setAttribute('aria-hidden','true');
    const remove=document.createElement('button');remove.type='button';remove.textContent='×';remove.setAttribute('aria-label',t("移除照片 ")+(index+1));
    remove.addEventListener('click',()=>{photos.splice(index,1);renderPhotos();});
    div.append(img,order,remove);return div;
  }));
  syncPhotoControls();
}
async function prepare(file:File){
  const url=URL.createObjectURL(file);
  try{
    const image=new Image();image.src=url;await image.decode();
    const scale=Math.min(1,1440/Math.max(image.naturalWidth,image.naturalHeight));
    const imageCanvas=document.createElement('canvas');
    imageCanvas.width=Math.max(1,Math.round(scale*image.naturalWidth));imageCanvas.height=Math.max(1,Math.round(scale*image.naturalHeight));
    const context=imageCanvas.getContext('2d');
    if(!context) throw new Error(t("浏览器不支持图像转换。"));
    context.fillStyle='#fff';context.fillRect(0,0,imageCanvas.width,imageCanvas.height);
    context.drawImage(image,0,0,imageCanvas.width,imageCanvas.height);
    for(const quality of [.83,.70,.55,.40]){
      const data=imageCanvas.toDataURL('image/jpeg',quality);
      if(data.length<=maxPhotoDataLength) return data;
    }
    throw new Error(t("请减少照片数量或分辨率后重试。"));
  }finally{URL.revokeObjectURL(url);}
}
for(const input of photoInputs) input.addEventListener('change',async()=>{
  const files=Array.from(input.files||[]);input.value='';
  if(!files.length||preparingPhotos||pending) return;
  preparingPhotos=true;syncPhotoControls();
  el('photo-status').textContent='';
  try{
    for(const file of files){
      if(photos.length===6){el('photo-status').textContent=t("最多 6 张，已保留前 6 张。");break;}
      if(file.size>30*1024*1024){el('photo-status').textContent=t("{0} 超过 30 MB。", file.name);continue;}
      try{photos.push(await prepare(file));renderPhotos();}
      catch{el('photo-status').textContent=t("无法打开 {0}。请尝试 JPG 或 PNG。", file.name);}
    }
  }finally{
    preparingPhotos=false;syncPhotoControls();
  }
});
el('photo-form').addEventListener('submit',async event=>{
  event.preventDefault();
  if(pending||preparingPhotos)return;
  if(!photos.length){el('photo-status').textContent=t("请先拍摄或选择一张照片。");return;}
  const scaleLength=el<HTMLInputElement>('reference-length'),scaleObject=el<HTMLInputElement>('reference-object').value.trim();
  if(Boolean(scaleLength.value)!==Boolean(scaleObject)){
    el('photo-status').textContent=t("请输入已知长度和对应墙段，或把两项都留空。");return;
  }
  const notes=el<HTMLTextAreaElement>('description').value;
  const description=scaleObject?t("已知长度 {0} 米，对应 {1}。\n{2}", scaleLength.value, scaleObject, notes):notes;
  pending=new AbortController();syncPhotoControls();
  el('photo-status').textContent=t("Kimi 正在辨认房间和墙线，通常需要几十秒。");
  try{
    const body=JSON.stringify({photos,description,region:el<HTMLSelectElement>('region').value});
    if(new TextEncoder().encode(body).byteLength>maxKimiRequestBytes){
      throw new Error(t("请求包含的照片超过 4 MB。请选择更少的照片后重试。"));
    }
    const response=await fetch('/api/reconstruct',{
      method:'POST',signal:pending.signal,
      headers:{'Content-Type':'application/json','Accept-Language':currentLocale(),Authorization:'Bearer '+key.value.trim()},
      body
    });
    const content=await response.json();
    if(!response.ok) throw new Error(content.error);
    setScene(parseScene(content.scene),"Kimi 照片草模");
    photos=[];renderPhotos();el('photo-status').textContent='';pending=undefined;
    photoDialog.close();
  }catch(error){el('photo-status').textContent=error instanceof Error&&error.name==='AbortError'?t("已取消建模。"):error instanceof Error?error.message:t("建模请求失败。");}
  finally{pending=undefined;syncPhotoControls();}
});
syncPhotoControls();
if(matchMedia('(max-width:700px)').matches) el<HTMLDetailsElement>('network-panel').open=false;
new ResizeObserver(draw).observe(canvas);
syncFloors();render();
const adviceDialog=el<HTMLDialogElement>('advice-dialog'), adviceKey=el<HTMLInputElement>('advice-key');
const adviceText=el('advice-text'), adviceStatus=el('advice-status'), askKimi=el<HTMLButtonElement>('ask-kimi');
let adviceRequest:AbortController|undefined;
el('open-advice').addEventListener('click',()=>{
  adviceText.hidden=true;adviceText.textContent='';adviceStatus.textContent='';
  adviceDialog.showModal();
});
adviceDialog.addEventListener('close',()=>{adviceRequest?.abort();adviceKey.value='';});
el('advice-form').addEventListener('submit',async event=>{
  event.preventDefault();
  if(adviceRequest) return;
  adviceRequest=new AbortController();askKimi.disabled=true;adviceText.hidden=true;
  adviceStatus.textContent=t("Kimi 正在整理选购与验证建议。");
  try{
    const response=await fetch('/api/advise',{
      method:'POST',signal:adviceRequest.signal,
      headers:{'Content-Type':'application/json','Accept-Language':currentLocale(),Authorization:'Bearer '+adviceKey.value.trim()},
      body:JSON.stringify({
        description:el<HTMLTextAreaElement>('needs').value,region:el<HTMLSelectElement>('advice-region').value,
        radio:{band,target,mode,upstreamDbm:traceResult?.upstream??null,source:traceResult?t(modelName):undefined,
          nodes:activeDevices().map(id=>({name:moveLabel(id),type:isRouterId(id)?'wired-router':'wireless-node',floor:floorName(scene,levelOf(placed(id)))})),
          backhauls:traceResult?.backhauls.map(link=>({node:moveLabel(link.relayId),router:moveLabel(link.routerId),dbm:link.dbm,returnDbm:link.returnDbm,snrDb:link.snrDb,sharedAirtime:link.sharedAirtime})),
          floors:traceResult?traceSummary.map((item,level)=>({name:floorName(scene,level),...item})):[]},
        mainFloor:floorName(scene,levelOf(main)),nodeFloor:floorName(scene,levelOf(relay))
      })
    });
    const result=await response.json();
    if(!response.ok) throw new Error(result.error);
    adviceText.textContent=result.advice;adviceText.hidden=false;adviceStatus.textContent='';adviceKey.value='';
  }catch(error){
    adviceStatus.textContent=error instanceof Error&&error.name==='AbortError'?t("已取消生成。"):error instanceof Error?error.message:t("生成建议失败。");
  }finally{adviceRequest=undefined;askKimi.disabled=false;}
});

function switchLanguage(next:Locale){
  const previous=currentLocale();
  if(next===previous) return;
  setLocale(next);
  applyPageLanguage(next);
  const url=new URL(location.href);
  if(next==='en') url.searchParams.set('lang','en');
  else url.searchParams.delete('lang');
  history.replaceState(history.state,'',url);
  localizeExampleOptions();
  localizeFloorOptions();
  routerPicker.querySelector<HTMLOptionElement>('[value="generic"]')!.textContent=t("自定义天线");
  for(const card of extraCards.values()) card.remove();
  extraCards.clear();
  moveFeedback='';
  for(const id of ['notice','placement-status','validation-status','photo-status','advice-status']){
    const status=el(id);
    if(status.textContent) status.textContent=relabelNotice(status.textContent,previous);
  }
  renderPhotos();
  renderPublicBenchmark();
  refreshWaveLanguage();
  render();
}

for(const button of document.querySelectorAll<HTMLButtonElement>('button[data-language]')){
  button.addEventListener('click',()=>switchLanguage(localeFrom(button.dataset.language)));
}
