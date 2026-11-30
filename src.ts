import {parseScene,materialNames,estimate,received,coverageByFloor,totalCoverage,placeRelay,floorsOf,floorName,levelOf,contains,elevations,doorOf,doorLoss,doorMaterialNames,cutDoor,signalBias,neutralBias,correction,type Bias,type Reading,type Footprint,type Room,type Wall,type Door,type DoorMaterial,type Stair,type Scene,type Point,type Band,type Mode,type Material} from './radio';
import {examples} from './examples';
import {buildingCamera} from './camera';
import {edgesOf,stairTread} from './structure';
import {rayTracePackage} from './ray-export';
import {csvHeader,parseMeasurements,sampleMeasurements,fitAndEvaluate,stats,validationReference,parsePredictions,type MetricKey,type Measurement,type EvaluationRow,type Packet} from './validation';
import {chart,metricNames,modelColors} from './validation-chart';
import publicBenchmark from './public-baseline.json';
import {finishColors,roomFinish,furnitureBoxes,partitionWall,type Box,type Panel} from './interior';

function el<T extends HTMLElement=HTMLElement>(id:string){return document.getElementById(id) as T;}
const canvas=el<HTMLCanvasElement>('map');
const ctx=canvas.getContext('2d');
if(!ctx) throw new Error('当前浏览器无法显示户型画布。');
const map = ctx;
const bands = el('bands'), modes=el('modes'), views=el('views'), mapTools=el('tools');
const config:Record<Mode,string>={single:'单路由器',repeater:'路由器 + 中继器',mesh:'双节点无线 Mesh'};
const modeList=Object.keys(config) as Mode[];
const examplePicker=el<HTMLSelectElement>('examples'), floorPicker=el<HTMLSelectElement>('floors');
const initial=examples.apartment;
let scene=structuredClone(initial.scene);
let example='apartment', floorLevel=0;
let origin=initial.name;
let band:Band=5, mode:Mode='single', view='building', mapTool='probe', power=20, target=-67;
let main=initial.main, relay=initial.relay, probe=initial.probe;
const readings:Record<Band,Reading[]>={2.4:[],5:[],6:[]};
const biases:Record<Band,Bias>={2.4:neutralBias,5:neutralBias,6:neutralBias};
let project:(p:Point,z?:number)=>Point;
let unproject:(p:Point)=>Point;
let yaw=.70,sectionEnabled=false,sectionPosition=.55,interiorView=true,volumeEnabled=false,weakOnly=false;
let frame=0;
let drag:{id:number,x:number}|undefined;
type HeatCell = {x:number,y:number,w:number,h:number,color:string};
let floorHeat: HeatCell[][]=[];
let sectionHeat: HeatCell[]|undefined;
type VolumePoint={point:Point,z:number,signal:number};
let volumeHeat:VolumePoint[]|undefined;
let traceResult:{sceneId:string,points:VolumePoint[]}|undefined;
const frequencyDefaults:Record<Band,number>={2.4:2412,5:5180,6:5975};
let experiment:{sceneId:string,source:string,synthetic:boolean,measurements:Measurement[],frequencyMHz:number,bandwidthMHz:number,rays?:Packet[],method?:unknown}|undefined;
let evaluated:EvaluationRow[]=[];
let chartKeys:MetricKey[]=[];
let evaluationModel:MetricKey='corrected',validationOverlay=false;
let scores: number[]=[];
let floorScores:number[][]=[];
const inside=(p:Point)=>floorsOf(scene)[levelOf(p)]?.rooms.some(r=>contains(r,p));
const center=(r:Scene['rooms'][number],level=0):Point=>({x:r.x+r.w/2,y:r.y+r.h/2,level});
const backhaul=()=>estimate(scene,main,relay,5,power)+signalBias(biases[5],main,relay);
function clearReadings(){
  for(const key of [2.4,5,6] as const) {readings[key]=[];biases[key]=neutralBias;}
  el<HTMLInputElement>('measurement').value='';
}
function syncFloors(){
  floorPicker.replaceChildren(...floorsOf(scene).map((_,i)=>new Option(floorName(scene,i),String(i))));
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
const heat=(signal:number)=>palette[Math.min(100,Math.max(0,Math.round((signal+90)*2.5)))];
const sample=(p:Point,kind=mode)=>received(scene,main,relay,p,band,kind,power,biases[band],biases[5]);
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
  const width=map.measureText(label).width+12;
  map.fillStyle='#142b3e';map.beginPath();map.roundRect(pin.x-width/2,pin.y-28,width,16,4);map.fill();
  map.fillStyle='#edf8ff';map.fillText(label,pin.x,pin.y-20);
}
function floorCells(level:number){
  if(floorHeat[level]) return floorHeat[level];
  const floor=floorsOf(scene)[level],openings=scene.upperFloors?.[level-1]?.openings??[];
  const cell=Math.max(scene.width,scene.depth)/(view==='building'?41:67);
  return floorHeat[level]=floor.rooms.flatMap(room=>{
    const nx=Math.ceil(room.w/cell),ny=Math.ceil(room.h/cell),w=room.w/nx,h=room.h/ny;
    const result:HeatCell[]=[];
    for(let i=0;i<nx;i++) for(let j=0;j<ny;j++){
      const x=room.x+i*w,y=room.y+j*h,p={x:x+w/2,y:y+h/2,level};
      if(!openings.some(opening=>contains(opening,p))) result.push({x,y,w,h,color:heat(sample(p))});
    }
    return result;
  });
}
function hasIndoorAir(p:Point,level:number,levels:ReturnType<typeof floorsOf>){
  const insideFloor=levels[level].rooms.some(room=>contains(room,p));
  const opening=scene.upperFloors?.[level-1]?.openings.some(area=>contains(area,p));
  return (insideFloor&&!opening)||(level>0&&levels[level-1].rooms.some(room=>contains(room,p)));
}
function volumePoints(){
  if(volumeHeat) return volumeHeat;
  if(traceResult) {
    const points=traceResult.points.filter(item=>!weakOnly||item.signal<target);
    const stride=Math.max(1,Math.ceil(points.length/6500));
    return volumeHeat=points.filter((_,index)=>index%stride===0);
  }
  const levels=floorsOf(scene),elevation=elevations(scene);
  const step=Math.max(scene.width,scene.depth)/20;
  const nx=Math.ceil(scene.width/step),ny=Math.ceil(scene.depth/step);
  const samples:VolumePoint[]=[];
  for(const [level,floor] of levels.entries()){
    const slices=Math.min(8,Math.max(3,Math.ceil(floor.height/.60)));
    for(let i=0;i<nx;i++) for(let j=0;j<ny;j++){
      const p={x:(i+.5)*scene.width/nx,y:(j+.5)*scene.depth/ny,level};
      if(!hasIndoorAir(p,level,levels)) continue;
      for(let k=0;k<slices;k++){
        const antennaHeight=(k+.5)*floor.height/slices;
        const signal=sample({...p,antennaHeight});
        if(!weakOnly||signal<target) samples.push({point:p,z:elevation[level]+antennaHeight,signal});
      }
    }
  }
  return volumeHeat=samples;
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
function sliceCells(y:number){
  if(sectionHeat) return sectionHeat;
  const z=elevations(scene),floors=floorsOf(scene);
  const result:HeatCell[]=[];
  for(let level=0;level<floors.length;level++){
    const floor=floors[level];
    const w=scene.width/70,h=floor.height/17;
    for(let i=0;i<70;i++){
      const x=i*w,p={x:x+w/2,y,level};
      if(!hasIndoorAir(p,level,floors)) continue;
      for(let j=0;j<17;j++){
        const antennaHeight=(j+.5)*h;
        result.push({x,y:z[level]+j*h,w,h,color:heat(sample({...p,antennaHeight}))});
      }
    }
  }
  return sectionHeat=result;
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
  const sliceY=scene.depth*sectionPosition;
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
      p:project(item.point,item.z),signal:item.signal,
      depth:sin*item.point.x+cos*item.point.y+.42*item.z
    }));
    dots.sort((a,b)=>a.depth-b.depth);
    for(const {p,signal} of dots){
      map.globalAlpha=signal<target?.78:.52;
      map.fillStyle=heat(signal);
      map.beginPath();map.arc(p.x,p.y,signal<target?2.35:1.6,0,2*Math.PI);map.fill();
    }
    map.globalAlpha=1;
  }
  if(sectionEnabled){
    for(const cell of sliceCells(sliceY)){
      const a={x:cell.x,y:sliceY},b={x:cell.x+cell.w,y:sliceY};
      polygon([project(a,cell.y),project(b,cell.y),project(b,cell.y+cell.h),project(a,cell.y+cell.h)],cell.color);
    }
    const start={x:0,y:sliceY},end={x:scene.width,y:sliceY};
    map.setLineDash([4,4]);
    for(const z of elevation) line(project(start,z),project(end,z),'#deedf893',1);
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
    map.fillText(floorName(scene,level),p.x+3,p.y-4);
  }
  if(validationOverlay&&experiment){
    for(const row of evaluated){
      const predicted=row[evaluationModel];
      if(row.split!=='holdout'||predicted===undefined||(experiment.rays&&row.ray===undefined)) continue;
      const difference=predicted-row.measured;
      const p=project(row.point,elevation[levelOf(row.point)]+row.point.antennaHeight!);
      map.beginPath();map.arc(p.x,p.y,Math.min(11,4+Math.abs(difference)*.4),0,2*Math.PI);
      map.fillStyle=difference<0?'#258ada':difference>0?'#e95e3c':'#5d896f';
      map.fill();map.strokeStyle='#fff';map.lineWidth=1.5;map.stroke();
    }
  }
  const mainZ=elevation[levelOf(main)],relayZ=elevation[levelOf(relay)];
  if(mode!=='single'){
    map.setLineDash([5,4]);
    line(project(main,mainZ+1.3),project(relay,relayZ+1.3),backhaul() < -75?'#ff7777':'#ffedb7',1.5);
    map.setLineDash([]);
    marker(relay,'无线节点','#f6b154',true,relayZ+1.3);
  }
  marker(main,'主路由','#54a4ff',false,mainZ+1.3);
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
  map.textAlign='center';map.textBaseline='middle';map.font='650 13px system-ui';
  for(const r of floor.rooms){
    const p=project(center(r));map.fillStyle='#122f44';
    const width=map.measureText(r.name).width;
    const maxWidth=Math.max(22,r.w*s*.71);
    const pill=Math.min(width,maxWidth)+12;
    map.beginPath();map.roundRect(p.x-pill/2,p.y-9,pill,18,5);map.fill();
    map.fillStyle='#fff';map.fillText(r.name,p.x,p.y,maxWidth);
  }
  if(mode!=='single'){
    if(levelOf(main)===floorLevel&&levelOf(relay)===floorLevel){
      map.setLineDash([5,4]);line(project(main),project(relay),'#ffedb7',1.5);map.setLineDash([]);
    }
    if(levelOf(relay)===floorLevel) marker(relay,'无线节点','#f6b154',true);
  }
  if(levelOf(main)===floorLevel) marker(main,'主路由','#54a4ff');
  for(const record of readings[band]){
    if(levelOf(record.point)!==floorLevel) continue;
    const p=project(record.point), color=record.validation?'#ffbc78':'#9bebff';
    polygon([{x:p.x,y:p.y-4},{x:p.x+4,y:p.y},{x:p.x,y:p.y+4},{x:p.x-4,y:p.y}],color,'#183b4d');
  }
  if(levelOf(probe)===floorLevel&&inside(probe)){
    const p=project(probe);map.beginPath();map.arc(p.x,p.y,6,0,2*Math.PI);
    map.strokeStyle='#fff';map.lineWidth=2;map.stroke();
    map.fillStyle='#16314e';map.fill();
  }
}
function pressed(root:HTMLElement, attribute:string,value:string){
  for(const button of root.querySelectorAll('button')) button.setAttribute('aria-pressed',String(button.dataset[attribute]===value));
}
function render(){
  pressed(bands,'band',String(band));pressed(modes,'mode',mode);pressed(views,'view',view);pressed(mapTools,'tool',mapTool);
  if(traceResult&&(mode!=='single'||traceResult.sceneId!==rayTracePackage(scene,main,band,power).sceneId)){
    traceResult=undefined;el('rt-status').textContent='场景或主路由设置已变化，现为浏览器快速估算。可重新导出追踪。';
  }
  const whole=view==='building';
  if(experiment&&experiment.sceneId!==rayTracePackage(scene,main,band,power).sceneId){
    experiment=undefined;validationOverlay=false;
    el('validation-status').textContent='户型、门状态、频段或主路由已变化，请为新设置重新加载测点。';
  }
  canvas.classList.toggle('flat',view==='2d');
  canvas.classList.toggle('orbit',whole);
  const stairCount=(scene.upperFloors??[]).reduce((count,floor)=>count+(floor.stairs?.length??0),0);
  canvas.setAttribute('aria-label',whole?'可旋转的整栋 WiFi 覆盖模型'+(stairCount?`，含 ${stairCount} 段楼梯`:''):'本层户型与预测热图');
  el('section-controls').hidden=!whole;el('building-controls').hidden=!whole;el('compass').hidden=whole;
  el('section-slider').hidden=!sectionEnabled;
  el('weak-filter').hidden=!volumeEnabled;
  el<HTMLInputElement>('weak-only').checked=weakOnly;
  el<HTMLInputElement>('interior-toggle').checked=interiorView;
  el('map-legend').hidden=whole&&(interiorView||validationOverlay);
  el('residual-legend').hidden=!(whole&&validationOverlay);
  el<HTMLInputElement>('volume-toggle').checked=volumeEnabled;
  el<HTMLInputElement>('section-toggle').checked=sectionEnabled;
  el('section-position').textContent=numberText(scene.depth*sectionPosition)+' m';
  floorHeat=[];sectionHeat=undefined;volumeHeat=undefined;
  el('source').lastChild!.textContent=' '+origin;
  const floor=floorsOf(scene)[floorLevel], floorCount=floorPicker.options.length;
  floorPicker.value=String(floorLevel);
  el('scene-meta').textContent=floorCount===1
    ? `${numberText(scene.width)} × ${numberText(scene.depth)} m · ${floor.rooms.length} 个区域`
    : `共 ${floorCount} 层 · 本层高 ${numberText(floor.height)} m · 主路由在${floorName(scene,levelOf(main))}`;

  renderDoors();
  el('map-band').textContent=band+' GHz';el('map-mode').textContent=config[mode];
  const room=levelOf(probe)===floorLevel?floor.rooms.find(r=>contains(r,probe)):undefined;
  const upstream=backhaul();
  el('point-readout').textContent=(whole?(sectionEnabled?'按接收高度估算 · 虚线标出各层高度':volumeEnabled?(weakOnly?`仅显示低于 ${target} dBm 的三维采样点`:traceResult?'Sionna RT 射线追踪点云 · 拖动旋转':'各点为不同位置和高度的 RSSI · 拖动旋转'):interiorView?'室内模型 · 可切换三维信号点云':'楼层热图对应离地 1.15 m · 拖动旋转'):room?`${room.name}预测 ${db(sample(probe))}`:'点击图上任意房间测点')+(mode==='single'?'':` · 节点在${floorName(scene,levelOf(relay))} · 回程 ${db(upstream)}`);
  if(whole&&validationOverlay&&experiment) el('point-readout').textContent=(experiment.synthetic?'合成数据 · ':'实测留出点 · ')+metricNames[evaluationModel]+'误差 · 拖动旋转';
  const calibrated=readings[band].filter(r=>!r.validation);
  const validation=readings[band].filter(r=>r.validation);
  const error=(bias:Bias)=>validation.reduce((total,r)=>total+Math.abs(r.signal-estimate(scene,main,r.point,band,power)-signalBias(bias,main,r.point)),0)/validation.length;
  el('cal-status').textContent=`校准点 ${calibrated.length} · 验证点 ${validation.length}`+(validation.length?` · 验证 MAE ${numberText(error(neutralBias))} → ${numberText(error(biases[band]))} dB（校准前后）`:'');
  const single=coverageByFloor(scene,main,relay,band,'single',power,biases[band],target,biases[5]);
  const withNode=coverageByFloor(scene,main,relay,band,'mesh',power,biases[band],target,biases[5]);
  const byFloor=[single,withNode,withNode];
  scores=byFloor.map(totalCoverage);
  floorScores=floorsOf(scene).map((_,i)=>byFloor.map(row=>row[i].percent));
  const notes=[
    '先试着把现有路由器移到中央或更开阔的位置。购新机时，优先核对终端支持的频段。',
    '适合补一个弱区。中继器插在主路由仍有稳定信号的位置，并核对频段兼容性。',
    '适合多个房间需要补强、又不便布线。优先选同系列节点，有条件可比较独立回程频段。'
  ];
  el('result-grid').replaceChildren(...modeList.map((item,index)=>{
    const article=document.createElement('article');
    article.className='result-item'+(mode===item?' current':'');
    article.innerHTML=`<div class="result-top"><strong>${config[item]}</strong><b>${scores[index]}%</b></div><div class="result-meter"><span style="width:${scores[index]}%"></span></div><p>${notes[index]}</p>`;
    if(floorCount>1){
      const list=document.createElement('p');
      list.className='floor-breakdown';
      list.textContent=floorScores.map((row,i)=>`${floorName(scene,i)} ${row[index]}%`).join(' · ');
      article.append(list);
    }
    return article;
  }));
  let summary:string;
  if(scores[0]>=95) summary='当前摆位下，现有单路由预计已覆盖大部分面积。先在最弱房间实测，再决定是否购买。';
  else if(upstream < -75) summary=floorCount>1?'当前无线回程偏弱。可把节点移到楼梯口附近重新估算，再用实测确认。':'当前无线节点位置的回程偏弱。先把节点移近主路由，再比较中继器和 Mesh。';
  else if(Math.max(scores[1],scores[2])<=scores[0]) summary='当前节点位置预计没有增加达标面积。可先试着移动主路由，或寻找新的无线节点位置。';
  else summary='目前有预计的弱覆盖区域。一个房间补强可先试中继器，多个房间或频繁走动可比较无线 Mesh。';
  el('recommendation').textContent=summary;
  el('method').textContent=`百分比为各层合计达到 ${target} dBm 的预测室内面积。同发射功率与摆位下，中继和 Mesh 的 RSSI 估算相同。节点使用 5 GHz 无线回程，低于 −75 dBm 时模型停用节点。`+(band===6?' 6 GHz 需要路由设备与终端均支持，查看本地频段开放情况。':'');
  renderValidation();
  draw();
}
function renderPublicBenchmark(){
  const cards=Object.entries(publicBenchmark.models).map(([id,value])=>{
    const box=document.createElement('article');box.className='metric-card';
    const title=document.createElement('strong');title.textContent=id==='fixed_exponent'?'固定距离指数 n = 3':'从训练摆位拟合距离指数';
    const metric=document.createElement('b');metric.textContent=`${value.mae.toFixed(2)} dB`;
    const description=document.createElement('span');description.textContent=`MAE · ${value.n} 个实测点 · RMSE ${value.rmse.toFixed(2)} dB`;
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
  if(!experiment){source.textContent='尚无实测数据';evaluated=[];return;}
  const dataset=experiment;
  evaluated=fitAndEvaluate(dataset.measurements,scene,main,band,power,dataset.rays,dataset.frequencyMHz);
  const holdout=evaluated.filter(row=>row.split==='holdout');
  const common=dataset.rays?holdout.filter(row=>row.ray!==undefined):holdout;
  const calibration=evaluated.length-holdout.length;
  source.textContent=(dataset.synthetic?'合成演示 · 非实测':'实测 CSV')+` · ${calibration} 校准 / ${holdout.length} 留出`;
  const models:MetricKey[]=dataset.rays?['baseline','corrected','ray','rayCorrected']:['baseline','corrected'];
  chartKeys=dataset.rays?['corrected','rayCorrected']:['corrected'];
  el('plot-legend').replaceChildren(...chartKeys.map(key=>{
    const caption=document.createElement('span'),dot=document.createElement('i');
    dot.style.backgroundColor=modelColors[key];caption.append(dot,metricNames[key]);
    return caption;
  }));
  const number=(v:number|null)=>v===null?'—':v.toFixed(1);
  el('validation-metrics').replaceChildren(...models.map(key=>{
    const metric=stats(common,key,target);
    const box=document.createElement('article');box.className='metric-card';
    const heading=document.createElement('strong');heading.textContent=metricNames[key];heading.style.color=modelColors[key];
    const value=document.createElement('b');value.textContent=number(metric.mae);
    const suffix=document.createElement('small');suffix.textContent=' dB MAE';value.append(suffix);
    const row=document.createElement('span');row.textContent=`RMSE ${number(metric.rmse)} dB · 偏差 ${number(metric.bias)} dB`;
    const coverage=document.createElement('span');coverage.textContent=metric.n?`${metric.n}/${holdout.length} 个留出点 · 门槛误判 ${metric.misses} 点`:`0/${holdout.length} 个留出点可评分`;
    box.append(heading,value,row,coverage);return box;
  }));
  const selector=el<HTMLSelectElement>('validation-model');
  if(!models.includes(evaluationModel)) evaluationModel='corrected';
  selector.replaceChildren(...models.map(key=>new Option(metricNames[key],key,false,key===evaluationModel)));
  const ranked=common.filter(row=>row[evaluationModel]!==undefined).sort((a,b)=>Math.abs(b[evaluationModel]!-b.measured)-Math.abs(a[evaluationModel]!-a.measured)).slice(0,7);
  const table=document.createElement('table');
  const headers=table.createTHead().insertRow();
  for(const label of ['测点','参考','预测','误差']){
    const th=document.createElement('th');th.scope='col';th.textContent=label;headers.append(th);
  }
  const body=table.createTBody();
  for(const row of ranked){
    const line=body.insertRow(),level=levelOf(row.point),pred=row[evaluationModel]!;
    for(const label of [`#${row.index+1} · ${floorName(scene,level)} · ${row.point.antennaHeight} m`,number(row.measured),number(pred),number(pred-row.measured)]){
      line.insertCell().textContent=label;
    }
  }
  if(!ranked.length) body.insertRow().insertCell().textContent='当前模型没有可评分的留出预测。';
  el('validation-points').replaceChildren(table);
  chart(el<HTMLCanvasElement>('validation-plot'),common,chartKeys);
}
function installMeasurements(csv:string,source:string,synthetic:boolean){
  const measurements=parseMeasurements(csv,scene);
  const {sceneId}=rayTracePackage(scene,main,band,power);
  experiment={source,synthetic,measurements,sceneId,frequencyMHz:frequencyDefaults[band],bandwidthMHz:20};
  el<HTMLInputElement>('validation-frequency').value=String(experiment.frequencyMHz);
  el<HTMLSelectElement>('validation-bandwidth').value='20';
  validationOverlay=false;evaluationModel='corrected';
  el('validation-status').textContent=synthetic?'合成参考值由快速模型加上已知扰动产生，只用来演示评测流程。':'已装载 CSV。请核对发射位置、中心频率、带宽和现场状态。';
  render();
}
function validationInput(){
  if(!experiment) throw new Error('请先准备测点。');
  const pkg=rayTracePackage(scene,main,band,power);
  return {...pkg,validation:validationReference(pkg.sceneId,experiment.measurements,experiment.frequencyMHz,experiment.bandwidthMHz,scene)};
}
function loadEvaluationFile(id:string,apply:(file:File)=>Promise<void>){
  el<HTMLInputElement>(id).addEventListener('change',async event=>{
    const field=event.currentTarget as HTMLInputElement,file=field.files?.[0];
    field.value='';
    if(!file) return;
    try{
      if(file.size>3*1024*1024) throw new Error('评测文件须小于 3 MB。');
      await apply(file);
    }catch(error){el('validation-status').textContent=error instanceof Error?error.message:'无法读入评测文件。';}
  });
}
loadEvaluationFile('validation-data',async file=>installMeasurements(await file.text(),file.name,false));
loadEvaluationFile('validation-rays',async file=>{
  const text=await file.text(),pkg=validationInput(),data=JSON.parse(text);
  experiment!.rays=parsePredictions(data,{sceneId:pkg.sceneId,id:pkg.validation.id,count:pkg.validation.points.length});
  experiment!.method=data.method;
  const n=experiment!.rays.filter(item=>item.value!==null).length;
  el('validation-status').textContent=`已导入 ${n}/${pkg.validation.points.length} 个有效追踪预测。两种模型使用相同的可比留出点评分。`;
  render();
});
el('validation-demo').addEventListener('click',()=>{
  try{installMeasurements(sampleMeasurements(scene,main,band,power),'合成演示',true);}
  catch(error){el('validation-status').textContent=error instanceof Error?error.message:'此户型没有足够的演示测点。';}
});
el('validation-template').addEventListener('click',()=>{
  saveFile(csvHeader+'\n1,1.0,1.0,1.15,-48,calibration\n1,2.0,1.0,1.15,-52,holdout\n1,1.0,2.0,1.15,-55,holdout\n','wifisim-measurement-template.csv','text/csv');
});
for(const id of ['validation-frequency','validation-bandwidth']){
  el(id).addEventListener('change',()=>{
    if(!experiment) return;
    const frequency=el<HTMLInputElement>('validation-frequency');
    const bandwidth=el<HTMLSelectElement>('validation-bandwidth');
    const f=frequency.valueAsNumber,b=Number(bandwidth.value);
    const [min,max]=band===2.4?[2400,2500]:band===5?[4900,5925]:[5925,7125];
    if(!Number.isFinite(f)||f-b/2<min||f+b/2>max){
      frequency.value=String(experiment.frequencyMHz);bandwidth.value=String(experiment.bandwidthMHz);
      el('validation-status').textContent='信道中心与带宽须落在当前频段内。';return;
    }
    experiment.frequencyMHz=f;experiment.bandwidthMHz=b;
    experiment.rays=undefined;experiment.method=undefined;
    el('validation-status').textContent='信道设置已更新。可重新导出并计算 Sionna 测点预测。';
    render();
  });
}
el('validation-export').addEventListener('click',()=>saveJson(validationInput(),'wifisim-validation.json'));
el('validation-report').addEventListener('click',()=>{
  if(!experiment) return;
  const pkg=validationInput(),holdout=evaluated.filter(row=>row.split==='holdout');
  const common=experiment.rays?holdout.filter(row=>row.ray!==undefined):holdout;
  const keys:MetricKey[]=['baseline','corrected','ray','rayCorrected'];
  saveJson({format:'wifisim-validation-report-v1',source:experiment.source,synthetic:experiment.synthetic,
    sceneId:pkg.sceneId,evaluationId:pkg.validation.id,assumptions:pkg.assumptions,transmitter:pkg.transmitter,
    frequencyMHz:experiment.frequencyMHz,bandwidthMHz:experiment.bandwidthMHz,target,method:experiment.method,
    holdoutCount:holdout.length,comparableCount:common.length,
    metrics:Object.fromEntries(keys.map(key=>[key,stats(common,key,target)])),points:evaluated},'wifisim-validation-report.json');
});
el<HTMLSelectElement>('validation-model').addEventListener('change',event=>{evaluationModel=(event.currentTarget as HTMLSelectElement).value as MetricKey;render();});
el('validation-map').addEventListener('click',()=>{
  if(!experiment) return;
  validationOverlay=true;view='building';interiorView=true;volumeEnabled=false;sectionEnabled=false;render();
  el('viewport').scrollIntoView({block:'center'});
});
new ResizeObserver(()=>{
  if(experiment) chart(el<HTMLCanvasElement>('validation-plot'),evaluated.filter(row=>row.split==='holdout'&&(!experiment?.rays||row.ray!==undefined)),chartKeys);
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
      label.textContent=`${floorName(scene,level)} · ${doorMaterialNames[door.material]} ${count}`;
      const loss=document.createElement('span');
      loss.textContent=door.open?`开门 · 0 dB`:`关门 · 估计 ${doorLoss(door.material,band)} dB`;
      const button=document.createElement('button');
      button.id=`door-${level}-${index}`;
      button.type='button';button.className='quiet';button.textContent=door.open?'关门':'开门';
      button.setAttribute('aria-label',`${label.textContent}：${button.textContent}`);
      button.addEventListener('click',()=>{
        wall.door={...door,open:!door.open};
        const hadReadings=Object.values(readings).some(values=>values.length>0);
        clearReadings();
        render();
        el(button.id).focus({preventScroll:true});
        if(hadReadings) el('notice').textContent='门状态已改变，已清除之前条件下的实测记录。';
      });
      label.append(loss);row.append(label,button);rows.push(row);
    });
  }
  const tip=document.createElement('p');tip.className='door-tip';
  tip.textContent=rows.length?'门洞损耗为估计值。门材和门高可在「编辑户型」中更改。':'此户型没有门。可在「编辑户型」选择墙段添加。';
  rows.push(tip);
  container.replaceChildren(...rows);
}
function setScene(next:Scene,label:string){
  scene=next;origin=label;example='';floorLevel=0;
  main=center(scene.rooms[0]);probe=center(scene.rooms.at(-1)!);
  clearReadings();
  relay=placeRelay(scene,main,band,'mesh',power,neutralBias,target)?.point??center(scene.rooms[Math.min(1,scene.rooms.length-1)]);
  el('notice').textContent=scene.notes.join('　');
  syncFloors();render();
}
function loadExample(id:string){
  const entry=examples[id];
  if(!entry) return;
  scene=structuredClone(entry.scene);example=id;origin=entry.name;
  floorLevel=0;view='building';mapTool='probe';
  main=entry.main;relay=entry.relay;probe=entry.probe;
  clearReadings();el('notice').textContent=scene.notes.join('　');
  syncFloors();render();
}
for(const [id,entry] of Object.entries(examples)) examplePicker.add(new Option(entry.name,id));
examplePicker.addEventListener('change',()=>{
  if(!examplePicker.value){examplePicker.value=example;return;}
  loadExample(examplePicker.value);
});
floorPicker.addEventListener('change',()=>{
  floorLevel=Number(floorPicker.value);
  if(view==='building') view='3d';
  probe=center(floorsOf(scene)[floorLevel].rooms[0],floorLevel);
  render();
});
function grouped(root:HTMLElement,key:string,fn:(value:string)=>void){
  root.addEventListener('click',event=>{
    const value=(event.target as HTMLElement).closest('button')?.dataset[key];
    if(value) {fn(value);render();}
  });
}
grouped(bands,'band',v=>band=Number(v) as Band);
grouped(modes,'mode',v=>mode=v as Mode);
grouped(views,'view',v=>view=v);
grouped(mapTools,'tool',v=>{mapTool=v;if(v!=='probe'||view==='building') view='2d';if(v==='relay'&&mode==='single') mode='mesh';});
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
  if(sectionEnabled){volumeEnabled=false;interiorView=false;validationOverlay=false;}
  render();
});
el<HTMLInputElement>('volume-toggle').addEventListener('change',event=>{
  volumeEnabled=(event.currentTarget as HTMLInputElement).checked;
  if(volumeEnabled){sectionEnabled=false;interiorView=false;validationOverlay=false;}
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
el<HTMLInputElement>('section-depth').addEventListener('input',event=>{
  sectionPosition=(event.currentTarget as HTMLInputElement).valueAsNumber/100;
  el('section-position').textContent=numberText(scene.depth*sectionPosition)+' m';
  sectionHeat=undefined;
  drawSoon();
});
canvas.addEventListener('click',event=>{
  if(view==='building') return;
  const rect=canvas.getBoundingClientRect(), p={...unproject({x:event.clientX-rect.left,y:event.clientY-rect.top}),level:floorLevel};
  if(!inside(p)) return;
  if(mapTool==='main'){main=p;clearReadings();}
  if(mapTool==='relay') relay=p;
  if(mapTool==='probe') probe=p;
  render();
});
for(const key of ['power','target'] as const) el<HTMLInputElement>(key).addEventListener('change',event=>{
  const input=event.currentTarget as HTMLInputElement;
  if(!input.checkValidity()||input.value===''){input.value=String(key==='power'?power:target);return;}
  if(key==='power') {power=input.valueAsNumber;clearReadings();}
  else target=input.valueAsNumber;
  render();
});
function saveReading(validation:boolean){
  const input=el<HTMLInputElement>('measurement');
  if(!input.value||!input.reportValidity()){el('cal-status').textContent='请填写 −110 至 −15 dBm 的主路由实测。';return;}
  if(!inside(probe)||levelOf(probe)!==floorLevel){el('cal-status').textContent='请先在本层点选实测位置。';return;}
  const previous=readings[band].findIndex(r=>levelOf(r.point)===floorLevel&&Math.hypot(r.point.x-probe.x,r.point.y-probe.y)<.55);
  if(previous>=0&&readings[band][previous].validation!==validation){
    el('cal-status').textContent='此处已有另一类记录。请选择离已记录点更远的位置。';return;
  }
  const reading={point:probe,signal:input.valueAsNumber,validation};
  if(previous>=0) readings[band][previous]=reading;
  else readings[band].push(reading);
  biases[band]=correction(readings[band],scene,main,band,power);
  input.value='';render();
}
el('calibrate').addEventListener('click',()=>saveReading(false));
el('validate-reading').addEventListener('click',()=>saveReading(true));
el('clear-readings').addEventListener('click',()=>{readings[band]=[];biases[band]=neutralBias;render();});
el('optimize').addEventListener('click',()=>{
  const active=mode==='single'?'mesh':mode;
  const best=placeRelay(scene,main,band,active,power,biases[band],target,biases[5]);
  if(!best) {el('recommendation').textContent='没有找到与主路由相隔至少 1.5 米且估算回程达到 −68 dBm 的候选点。请先尝试移动主路由。';return;}
  relay=best.point;mode=active;floorLevel=levelOf(relay);
  probe=relay;render();
});
el('reset').addEventListener('click',()=>{
  band=5;mode='single';power=20;target=-67;
  el<HTMLInputElement>('power').value='20';el<HTMLInputElement>('target').value='-67';
  loadExample(example||'apartment');
});
const importer=el<HTMLInputElement>('import');
el('load').addEventListener('click',()=>importer.click());
importer.addEventListener('change',async()=>{
  const file=importer.files?.[0];importer.value='';
  if(!file) return;
  try{if(file.size>1024*1024) throw new Error('户型文件须小于 1 MB。');setScene(parseScene(JSON.parse(await file.text())),'导入户型');}
  catch(error){el('notice').textContent=error instanceof Error?error.message:'无法读取户型。';}
});
function saveFile(content:string,name:string,type:string){
  const url=URL.createObjectURL(new Blob([content],{type}));
  const link=document.createElement('a');link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),3000);
}
function saveJson(data:unknown,name:string){saveFile(JSON.stringify(data,null,2),name,'application/json');}
el('export').addEventListener('click',()=>saveJson(scene,'wifisim-scene.json'));
el('rt-export').addEventListener('click',()=>{
  saveJson(rayTracePackage(scene,main,band,power),'wifisim-sionna.json');
  el('rt-status').textContent='已导出当前频段和主路由。默认外墙、楼板与天线参数需按实测核对。';
});
el<HTMLInputElement>('rt-import').addEventListener('change',async event=>{
  const input=event.currentTarget as HTMLInputElement,file=input.files?.[0];
  input.value='';
  if(!file) return;
  try{
    if(file.size>18*1024*1024) throw new Error('请使用较粗的采样间距重新生成，结果须小于 18 MB。');
    const data=JSON.parse(await file.text());
    const current=rayTracePackage(scene,main,band,power);
    if(data?.format!=='wifisim-sionna-result-v1'||!Array.isArray(data.points)) throw new Error('请选择脚本生成的 Sionna RT 结果 JSON。');
    if(data.sceneId!==current.sceneId) throw new Error('结果与当前户型、频段或主路由设置不匹配。');
    const max=elevations(scene).at(-1)!;
    const points:VolumePoint[]=data.points.map((item:unknown)=>{
      if(!Array.isArray(item)||item.length!==4||!item.every(v=>typeof v==='number'&&Number.isFinite(v))) throw new Error('射线追踪采样点格式无效。');
      const [x,y,z,signal]=item as [number,number,number,number];
      if(x<0||x>scene.width+.001||y<0||y>scene.depth+.001||z<0||z>max+.001) throw new Error('射线追踪采样点超出建筑尺寸。');
      return {point:{x,y},z,signal};
    });
    if(!points.length) throw new Error('结果中没有可显示的信号采样点。');
    traceResult={sceneId:data.sceneId,points};mode='single';view='building';
    interiorView=false;sectionEnabled=false;volumeEnabled=true;weakOnly=false;
    el('rt-status').textContent=`已导入 ${points.length} 个射线追踪样点。整栋点云显示追踪结果，覆盖率卡片继续显示快速估算。`;
    render();
    el('viewport').scrollIntoView({block:'center'});
  }catch(error){el('rt-status').textContent=error instanceof Error?error.message:'无法导入射线追踪结果。';}
});
for(const button of document.querySelectorAll<HTMLButtonElement>('[data-close]')) button.addEventListener('click',()=>el<HTMLDialogElement>(button.dataset.close!).close());
const edit=el<HTMLDialogElement>('edit-dialog');
el('edit').addEventListener('click',()=>{
  const {width,depth,height,rooms,walls,notes,upperFloors,furniture,windows}=scene;
  el<HTMLInputElement>('width').value=String(width);el<HTMLInputElement>('depth').value=String(depth);el<HTMLInputElement>('height').value=String(height);
  const geometry=el<HTMLTextAreaElement>('geometry');
  geometry.value=JSON.stringify({rooms,walls,notes,upperFloors,furniture,windows},null,2);
  const div=document.createElement('div');div.className='wall-fields';
  const editLevel=floorLevel;
  const heading=document.createElement('p');
  heading.textContent=`正在编辑 ${floorName(scene,editLevel)} 的墙与门`;
  const parseDraft=()=>JSON.parse(geometry.value) as Pick<Scene,'walls'|'upperFloors'>;
  const currentFloor=(draft:ReturnType<typeof parseDraft>)=>editLevel===0?draft:draft.upperFloors![editLevel-1];
  function editDraft(update:(draft:ReturnType<typeof parseDraft>)=>void,refresh=false){
    try{
      const draft=parseDraft();update(draft);
      geometry.value=JSON.stringify(draft,null,2);el('edit-status').textContent='';
      if(refresh) renderEntries();
    }catch(error){el('edit-status').textContent=error instanceof Error?error.message:'请检查场景 JSON。';}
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
      select.add(new Option('混凝土','concrete',false,slab==='concrete'));
      select.add(new Option('木结构','wood',false,slab==='wood'));
      select.addEventListener('change',()=>editDraft(draft=>{draft.upperFloors![editLevel-1].slab=select.value as 'wood'|'concrete';}));
      entries.push(field('本层楼板',select));
    }
    floor.walls.forEach((segment,index)=>{
      const material=document.createElement('select');
      for(const [type,name] of Object.entries(materialNames)) material.add(new Option(name,type,false,type===segment.material));
      material.addEventListener('change',()=>editDraft(draft=>{
        const wall=currentFloor(draft).walls[index];wall.material=material.value as Material;
        if(wall.material!=='door') delete wall.door;
      },true));
      const entry=document.createElement('div');entry.className='wall-entry';
      entry.append(field(`墙段 ${index+1} · (${numberText(segment.a.x)}, ${numberText(segment.a.y)}) 至 (${numberText(segment.b.x)}, ${numberText(segment.b.y)})`,material));
      entries.push(entry);
      if(segment.material==='door'){
        const door=doorOf(segment,storyHeight),fields=document.createElement('div');fields.className='door-fields';
        const state=document.createElement('select');state.add(new Option('关门','closed',false,!door.open));state.add(new Option('开门','open',false,door.open));
        const kind=document.createElement('select');
        for(const [value,name] of Object.entries(doorMaterialNames)) kind.add(new Option(name,value,false,value===door.material));
        const tall=numeric(door.height,1.5,8,'any');
        const updateDoor=()=>{
          if(!tall.reportValidity()) return;
          const next:Door={...door,open:state.value==='open',material:kind.value as DoorMaterial,height:tall.valueAsNumber};
          editDraft(draft=>{currentFloor(draft).walls[index].door=next;});
        };
        for(const input of [state,kind,tall]) input.addEventListener('change',updateDoor);
        fields.append(field('门状态',state),field('门材',kind),field('门高（m）',tall));
        entries.push(fields);
        return;
      }
      const length=Math.hypot(segment.a.x-segment.b.x,segment.a.y-segment.b.y);
      if(length<.58) return;
      const toggle=document.createElement('button');
      toggle.type='button';toggle.className='quiet';toggle.textContent='在此墙段开门';
      const controls=document.createElement('div');controls.className='door-add-fields';controls.hidden=true;
      const position=numeric(50,1,99,'1'),width=numeric(Math.min(.9,Math.floor((length-.13)*100)/100),.45,length,'any');
      const apply=document.createElement('button');apply.type='button';apply.className='quiet';apply.textContent='添加门';
      apply.addEventListener('click',()=>{
        if(!position.reportValidity()||!width.reportValidity()) return;
        editDraft(draft=>{
          const walls=currentFloor(draft).walls;
          walls.splice(index,1,...cutDoor(walls[index],position.valueAsNumber/100,width.valueAsNumber,storyHeight));
        },true);
      });
      toggle.addEventListener('click',()=>{controls.hidden=!controls.hidden;});
      controls.append(field('门中心（从墙段起点 %）',position),field('门宽（m）',width),apply);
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
    const next=parseScene(draft), current=floorLevel, old=[main,relay,probe].map(position);
    setScene(next,'已编辑户型');
    if(inside(old[0])) main=old[0];
    if(inside(old[1])) relay=old[1];
    if(inside(old[2])) probe=old[2];
    floorLevel=Math.min(current,floorPicker.options.length-1);
    render();edit.close();
  }catch(error){el('edit-status').textContent=error instanceof Error?error.message:'无法保存户型。';}
});
const photoDialog=el<HTMLDialogElement>('photo-dialog');
const key=el<HTMLInputElement>('api-key'), generate=el<HTMLButtonElement>('generate');
let photos:string[]=[];
let pending:AbortController|undefined;
el('openPhoto').addEventListener('click',()=>photoDialog.showModal());
photoDialog.addEventListener('close',()=>{pending?.abort();key.value='';});
function renderPhotos(){
  el('thumbnails').replaceChildren(...photos.map((data,index)=>{
    const div=document.createElement('div');div.className='thumb';
    const img=document.createElement('img');img.src=data;img.alt='照片 '+(index+1);
    const remove=document.createElement('button');remove.type='button';remove.textContent='×';remove.setAttribute('aria-label','移除照片 '+(index+1));
    remove.addEventListener('click',()=>{photos.splice(index,1);renderPhotos();});
    div.append(img,remove);return div;
  }));
}
async function prepare(file:File){
  const url=URL.createObjectURL(file);
  try{
    const image=new Image();image.src=url;await image.decode();
    const scale=Math.min(1,1440/Math.max(image.naturalWidth,image.naturalHeight));
    const imageCanvas=document.createElement('canvas');
    imageCanvas.width=Math.max(1,Math.round(scale*image.naturalWidth));imageCanvas.height=Math.max(1,Math.round(scale*image.naturalHeight));
    const context=imageCanvas.getContext('2d');
    if(!context) throw new Error('浏览器不支持图像转换。');
    context.fillStyle='#fff';context.fillRect(0,0,imageCanvas.width,imageCanvas.height);
    context.drawImage(image,0,0,imageCanvas.width,imageCanvas.height);
    return imageCanvas.toDataURL('image/jpeg',.83);
  }finally{URL.revokeObjectURL(url);}
}
for(const id of ['camera','photos']) el<HTMLInputElement>(id).addEventListener('change',async event=>{
  const input=event.currentTarget as HTMLInputElement;
  const files=Array.from(input.files||[]);input.value='';
  el('photo-status').textContent='';
  for(const file of files){
    if(photos.length===6){el('photo-status').textContent='一次最多使用 6 张照片。';break;}
    try{
      if(file.size>30*1024*1024) throw new Error('图片须小于 30 MB。');
      const data=await prepare(file);
      if(photos.length<6) photos.push(data);
      renderPhotos();
    }catch(error){el('photo-status').textContent=`无法加载 ${file.name}。请使用可在浏览器打开的 JPG 或 PNG。`;}
  }
});
el('photo-form').addEventListener('submit',async event=>{
  event.preventDefault();
  if(pending)return;
  if(!photos.length){el('photo-status').textContent='请先拍摄或选择一张照片。';return;}
  const scaleLength=el<HTMLInputElement>('reference-length'),scaleObject=el<HTMLInputElement>('reference-object').value.trim();
  if(Boolean(scaleLength.value)!==Boolean(scaleObject)){
    el('photo-status').textContent='请输入已知长度和对应墙段，或把两项都留空。';return;
  }
  const notes=el<HTMLTextAreaElement>('description').value;
  const description=scaleObject?`已知长度 ${scaleLength.value} 米，对应 ${scaleObject}。
${notes}`:notes;
  pending=new AbortController();generate.disabled=true;
  el('photo-status').textContent='Kimi 正在辨认房间和墙线，通常需要几十秒。';
  try{
    const response=await fetch('/api/reconstruct',{
      method:'POST',signal:pending.signal,
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+key.value.trim()},
      body:JSON.stringify({photos,description,region:el<HTMLSelectElement>('region').value})
    });
    const content=await response.json();
    if(!response.ok) throw new Error(content.error);
    setScene(parseScene(content.scene),'Kimi 照片草模');
    photos=[];renderPhotos();el('photo-status').textContent='';pending=undefined;
    photoDialog.close();
  }catch(error){el('photo-status').textContent=error instanceof Error&&error.name==='AbortError'?'已取消建模。':error instanceof Error?error.message:'建模请求失败。';}
  finally{generate.disabled=false;pending=undefined;}
});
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
  adviceStatus.textContent='Kimi 正在根据当前仿真比较组网方案。';
  try{
    const response=await fetch('/api/advise',{
      method:'POST',signal:adviceRequest.signal,
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+adviceKey.value.trim()},
      body:JSON.stringify({
        description:el<HTMLTextAreaElement>('needs').value,region:el<HTMLSelectElement>('advice-region').value,
        metrics:[band,target,...scores,Math.round(backhaul())],
        floors:floorScores.map((row,level)=>({name:floorName(scene,level),coverage:row})),
        mainFloor:floorName(scene,levelOf(main)),nodeFloor:floorName(scene,levelOf(relay))
      })
    });
    const result=await response.json();
    if(!response.ok) throw new Error(result.error);
    adviceText.textContent=result.advice;adviceText.hidden=false;adviceStatus.textContent='';adviceKey.value='';
  }catch(error){
    adviceStatus.textContent=error instanceof Error&&error.name==='AbortError'?'已取消生成。':error instanceof Error?error.message:'生成建议失败。';
  }finally{adviceRequest=undefined;askKimi.disabled=false;}
});
