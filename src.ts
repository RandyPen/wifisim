import {parseScene,materialNames,estimate,received,coverageByFloor,totalCoverage,placeRelay,floorsOf,floorName,levelOf,contains,elevations,doorOf,doorLoss,doorMaterialNames,cutDoor,signalBias,neutralBias,correction,type Bias,type Reading,type Footprint,type Wall,type Door,type DoorMaterial,type Scene,type Point,type Band,type Mode,type Material} from './radio';
import {examples} from './examples';
import {buildingCamera} from './camera';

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
let yaw=.70,sectionEnabled=false,sectionPosition=.55,volumeEnabled=true,weakOnly=false;
let frame=0;
let drag:{id:number,x:number}|undefined;
type HeatCell = {x:number,y:number,w:number,h:number,color:string};
let floorHeat: HeatCell[][]=[];
let sectionHeat: HeatCell[]|undefined;
type VolumePoint={point:Point,z:number,signal:number};
let volumeHeat:VolumePoint[]|undefined;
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
function paintBuilding(w:number,h:number){
  const levels=floorsOf(scene),elevation=elevations(scene),top=elevation.at(-1)!;
  project=buildingCamera(scene.width,scene.depth,top,w,h,yaw);
  const sliceY=scene.depth*sectionPosition;
  for(const [level,floor] of levels.entries()){
    const z=elevation[level],height=Math.min(floor.height,.9);
    map.globalAlpha=sectionEnabled||volumeEnabled?.24:level===floorLevel?.91:.67;
    for(const cell of floorCells(level)) polygon(roomRect(cell.x,cell.y,cell.w,cell.h,z),cell.color);
    map.globalAlpha=sectionEnabled?.59:.83;
    for(const r of floor.rooms){
      const border=roomRect(r.x,r.y,r.w,r.h,z);
      for(let i=0;i<4;i++) line(border[i],border[(i+1)%4],'#c6d9e2bc');
    }
    for(const item of floor.walls){
      if(item.material==='door') continue;
      const high=z+height;
      polygon([project(item.a,z),project(item.b,z),project(item.b,high),project(item.a,high)],'#a9c7d670','#adcbd985');
    }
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
  for(const [level,floor] of levels.entries()){
    for(const item of floor.walls) if(item.material==='door') paintDoor(item,floor.height,elevation[level]);
  }
  for(const [level,floor] of levels.entries()){
    const corners=floor.rooms.flatMap(r=>roomRect(r.x,r.y,r.w,r.h,elevation[level]));
    const p=corners.reduce((left,right)=>left.x<=right.x?left:right);
    map.font='650 11px system-ui';map.textBaseline='bottom';map.textAlign='left';map.fillStyle='#e4f3f9';
    map.fillText(floorName(scene,level),p.x+3,p.y-4);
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
  bg.addColorStop(0,'#203d4e');bg.addColorStop(1,'#0b1c2a');
  map.fillStyle=bg;map.fillRect(0,0,w,h);
  for(let x=10;x<w;x+=17) for(let y=10;y<h;y+=17){
    map.fillStyle='#a6cbdb23';map.fillRect(x,y,1,1);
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
  const whole=view==='building';
  canvas.classList.toggle('flat',view==='2d');
  canvas.classList.toggle('orbit',whole);
  canvas.setAttribute('aria-label',whole?'可旋转的整栋 WiFi 覆盖模型':'本层户型与预测热图');
  el('section-controls').hidden=!whole;el('building-controls').hidden=!whole;el('compass').hidden=whole;
  el('section-slider').hidden=!sectionEnabled;
  el('weak-filter').hidden=!volumeEnabled;
  el<HTMLInputElement>('weak-only').checked=weakOnly;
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
  el('point-readout').textContent=(whole?(sectionEnabled?'按接收高度估算 · 虚线标出各层高度':volumeEnabled?(weakOnly?`仅显示低于 ${target} dBm 的三维采样点`:'各点为不同位置和高度的 RSSI · 拖动旋转'):'楼层热图对应离地 1.15 m · 拖动旋转'):room?`${room.name}预测 ${db(sample(probe))}`:'点击图上任意房间测点')+(mode==='single'?'':` · 节点在${floorName(scene,levelOf(relay))} · 回程 ${db(upstream)}`);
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
  draw();
}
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
  if(sectionEnabled) volumeEnabled=false;
  render();
});
el<HTMLInputElement>('volume-toggle').addEventListener('change',event=>{
  volumeEnabled=(event.currentTarget as HTMLInputElement).checked;
  if(volumeEnabled) sectionEnabled=false;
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
el('export').addEventListener('click',()=>{
  const url=URL.createObjectURL(new Blob([JSON.stringify(scene,null,2)],{type:'application/json'}));
  const link=document.createElement('a');link.href=url;link.download='wifisim-scene.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),3000);
});
for(const button of document.querySelectorAll<HTMLButtonElement>('[data-close]')) button.addEventListener('click',()=>el<HTMLDialogElement>(button.dataset.close!).close());
const edit=el<HTMLDialogElement>('edit-dialog');
el('edit').addEventListener('click',()=>{
  const {width,depth,height,rooms,walls,notes,upperFloors}=scene;
  el<HTMLInputElement>('width').value=String(width);el<HTMLInputElement>('depth').value=String(depth);el<HTMLInputElement>('height').value=String(height);
  const geometry=el<HTMLTextAreaElement>('geometry');
  geometry.value=JSON.stringify({rooms,walls,notes,upperFloors},null,2);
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
    }
    for(const floor of draft.upperFloors??[]) floor.openings=floor.openings.map(scale);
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
  pending=new AbortController();generate.disabled=true;
  el('photo-status').textContent='Kimi 正在辨认房间和墙线，通常需要几十秒。';
  try{
    const response=await fetch('/api/reconstruct',{
      method:'POST',signal:pending.signal,
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+key.value.trim()},
      body:JSON.stringify({photos,description:el<HTMLTextAreaElement>('description').value,region:el<HTMLSelectElement>('region').value})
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
