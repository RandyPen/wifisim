import {label,t} from './i18n';
import {elevations,floorName,floorsOf,type Point,type Scene} from './radio';
import type {TracePoint} from './trace-display';

export type CutAxis='x'|'y';
export type SignalSection={axis:CutAxis,position:number,points:TracePoint[],lines:number[],index:number};
export const along=(axis:CutAxis)=>axis==='x'?'y':'x';

export function signalSection(points:TracePoint[],axis:CutAxis,position:number):SignalSection|undefined{
  const lines=[...new Set(points.map(point=>point.point[axis]))].sort((a,b)=>a-b);
  if(!lines.length) return undefined;
  const selected=lines.reduce((best,line)=>Math.abs(line-position)<Math.abs(best-position)?line:best);
  return {axis,position:selected,lines,index:lines.indexOf(selected),points:points.filter(point=>point.point[axis]===selected)};
}

function setup(canvas:HTMLCanvasElement){
  const {width,height}=canvas.getBoundingClientRect();
  if(!width||!height) return undefined;
  const ctx=canvas.getContext('2d');
  if(!ctx) throw new Error(t("当前浏览器无法显示剖面画布。"));
  const dpi=Math.min(devicePixelRatio||1,2);
  canvas.width=Math.round(width*dpi);canvas.height=Math.round(height*dpi);ctx.scale(dpi,dpi);
  ctx.font='11px system-ui';ctx.textBaseline='middle';
  return {ctx,width,height};
}

export function drawSectionPlan(canvas:HTMLCanvasElement,scene:Scene,level:number,cut:SignalSection,probe:Point){
  const surface=setup(canvas);
  if(!surface) return undefined;
  const {ctx,width,height}=surface;
  const scale=Math.min((width-24)/scene.width,(height-24)/scene.depth);
  const left=(width-scene.width*scale)/2,top=(height-scene.depth*scale)/2;
  const floor=floorsOf(scene)[level];
  for(const room of floor.rooms){
    const x=left+room.x*scale,y=top+room.y*scale;
    ctx.fillStyle='#e2eaf0';ctx.fillRect(x,y,room.w*scale,room.h*scale);
    ctx.strokeStyle='#72869b';ctx.strokeRect(x,y,room.w*scale,room.h*scale);
    if(room.h*scale>25&&room.w*scale>38){
      ctx.textAlign='center';ctx.fillStyle='#324e68';
      ctx.fillText(label(room.name),x+room.w*scale/2,y+room.h*scale/2,room.w*scale-6);
    }
  }
  for(const opening of scene.upperFloors?.[level-1]?.openings??[]){
    ctx.fillStyle='#f5f8fa';ctx.fillRect(left+opening.x*scale,top+opening.y*scale,opening.w*scale,opening.h*scale);
    ctx.strokeStyle='#8fa1ad';ctx.setLineDash([3,3]);
    ctx.strokeRect(left+opening.x*scale,top+opening.y*scale,opening.w*scale,opening.h*scale);ctx.setLineDash([]);
  }
  const vertical=cut.axis==='x',a=vertical?left+cut.position*scale:left,b=vertical?top:top+cut.position*scale;
  ctx.strokeStyle='#783cd0';ctx.lineWidth=2;ctx.setLineDash([5,4]);
  ctx.beginPath();ctx.moveTo(a,b);ctx.lineTo(vertical?a:left+scene.width*scale,vertical?top+scene.depth*scale:b);ctx.stroke();ctx.setLineDash([]);
  if((probe.level??0)===level){
    ctx.beginPath();ctx.arc(left+probe.x*scale,top+probe.y*scale,4,0,Math.PI*2);
    ctx.fillStyle='#263b50';ctx.fill();ctx.strokeStyle='#fff';ctx.stroke();
  }
  return (x:number,y:number)=>({x:(x-left)/scale,y:(y-top)/scale});
}

export function drawSignalSection(canvas:HTMLCanvasElement,scene:Scene,cut:SignalSection,step:number,heat:(signal:number)=>string){
  const surface=setup(canvas);
  if(!surface) return;
  const {ctx,width,height}=surface;
  const axis=along(cut.axis),span=axis==='x'?scene.width:scene.depth;
  const levels=elevations(scene),start=47,end=width-19,base=height-30,ceiling=17;
  const x=(metres:number)=>start+metres*(end-start)/span;
  const y=(metres:number)=>base-metres*(base-ceiling)/levels.at(-1)!;
  for(const [level,floor] of floorsOf(scene).entries()){
    for(const room of floor.rooms){
      if(cut.position<room[cut.axis]||cut.position>=room[cut.axis]+(cut.axis==='x'?room.w:room.h)) continue;
      const right=room[axis]+(axis==='x'?room.w:room.h);
      ctx.fillStyle='#e9eff4';ctx.fillRect(x(room[axis]),y(levels[level+1]),x(right)-x(room[axis]),y(levels[level])-y(levels[level+1]));
      ctx.strokeStyle='#9eafbe';ctx.strokeRect(x(room[axis]),y(levels[level+1]),x(right)-x(room[axis]),y(levels[level])-y(levels[level+1]));
    }
    for(const hole of scene.upperFloors?.[level-1]?.openings??[]){
      if(cut.position<hole[cut.axis]||cut.position>=hole[cut.axis]+(cut.axis==='x'?hole.w:hole.h)) continue;
      ctx.fillStyle='#f6f8fa';ctx.fillRect(x(hole[axis]),y(levels[level])-2,x(hole[axis]+(axis==='x'?hole.w:hole.h))-x(hole[axis]),4);
    }
    ctx.textAlign='left';ctx.fillStyle='#3a5269';ctx.fillText(floorName(scene,level),4,y(levels[level])-(level===0?7:0),40);
  }
  for(const point of cut.points){
    const left=x(Math.max(0,point.point[axis]-step/2)),right=x(Math.min(span,point.point[axis]+step/2));
    const top=y(point.z)-2.5;
    ctx.fillStyle=point.signal===null?'#a0adba':heat(point.signal);
    ctx.fillRect(left,top,Math.max(1,right-left-.5),5);
    if(point.signal===null){
      ctx.strokeStyle='#48596c';ctx.beginPath();ctx.moveTo(left,top+5);ctx.lineTo(Math.min(left+5,right),top);ctx.stroke();
    }
  }
  ctx.fillStyle='#3a5269';ctx.textAlign='left';ctx.fillText('0 m',start,base+16);
  ctx.textAlign='right';ctx.fillText(`${span.toFixed(1)} m`,end,base+16);
}
