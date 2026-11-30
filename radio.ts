export type Point = {x:number,y:number};
export type Material = 'light'|'brick'|'concrete'|'glass'|'door';
export type Room = {name:string,x:number,y:number,w:number,h:number};
export type Wall = {a:Point,b:Point,material:Material};
export type Scene = {width:number,depth:number,height:number,rooms:Room[],walls:Wall[],notes:string[]};
export type Band = 2.4|5|6;
export type Mode = 'single'|'repeater'|'mesh';
export const materialNames:Record<Material,string> = {light:'轻质墙',brick:'砖墙',concrete:'混凝土',glass:'玻璃',door:'木门'};
export const defaultScene:Scene = {
  width:12,depth:9,height:2.7,notes:[],
  rooms:[
    {name:'客厅',x:0,y:0,w:6.7,h:5.2},
    {name:'书房',x:0,y:5.2,w:4,h:3.8},
    {name:'过道',x:4,y:5.2,w:2.7,h:3.8},
    {name:'卧室',x:6.7,y:0,w:5.3,h:4.2},
    {name:'餐厅',x:6.7,y:4.2,w:5.3,h:4.8}
  ],
  walls:[
    {a:{x:0,y:5.2},b:{x:3,y:5.2},material:'brick'},
    {a:{x:3,y:5.2},b:{x:4,y:5.2},material:'door'},
    {a:{x:4,y:5.2},b:{x:4,y:9},material:'light'},
    {a:{x:6.7,y:0},b:{x:6.7,y:3},material:'concrete'},
    {a:{x:6.7,y:3},b:{x:6.7,y:4.2},material:'door'},
    {a:{x:6.7,y:4.2},b:{x:6.7,y:6.2},material:'light'},
    {a:{x:6.7,y:7.4},b:{x:6.7,y:9},material:'light'},
    {a:{x:6.7,y:4.2},b:{x:12,y:4.2},material:'brick'}
  ]
};
const losses:Record<Material,number[]> = {light:[3,4,5],brick:[7,11,14],concrete:[11,17,21],glass:[2,3,4],door:[2,3,4]};
const cross = (a:Point,b:Point,c:Point) => (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
export function estimate(scene:Scene,from:Point,to:Point,band:Band,power=20){
  const index = [2.4,5,6].indexOf(band);
  const meters = Math.max(1,Math.hypot(from.x-to.x,from.y-to.y,0.25));
  let result = power - (32.44+20*Math.log10(band)) - 30*Math.log10(meters);
  for(const wall of scene.walls){
    if(cross(from,to,wall.a)*cross(from,to,wall.b)<0 && cross(wall.a,wall.b,from)*cross(wall.a,wall.b,to)<0) result-=losses[wall.material][index];
  }
  return result;
}
export function received(scene:Scene, main:Point, relay:Point, p:Point, band:Band, mode:Mode,power=20,offset=0){
  const direct=estimate(scene,main,p,band,power)+offset;
  if(mode==='single') return direct;
  // A dual-band repeater or Mesh node needs a viable 5 GHz upstream link.
  const upstream=estimate(scene,main,relay,5,power);
  if(upstream < -75) return direct;
  return Math.max(direct,Math.min(estimate(scene,relay,p,band,power-2),upstream-(mode==='repeater'?5:2))+offset);
}
export function coverage(scene:Scene, main:Point,relay:Point,band:Band,mode:Mode,power=20,offset=0,target=-67){
  let total=0,good=0;
  for(let i=0;i<40;i++) for(let j=0;j<30;j++){
    const p={x:(i+.5)*scene.width/40,y:(j+.5)*scene.depth/30};
    if(!scene.rooms.some(r=>p.x>=r.x&&p.x<r.x+r.w&&p.y>=r.y&&p.y<r.y+r.h)) continue;
    total++;
    if(received(scene,main,relay,p,band,mode,power,offset)>=target) good++;
  }
  return total?Math.round(good*100/total):0;
}
export function placeRelay(scene:Scene, main:Point,band:Band,mode:Mode,power:number,offset:number,target:number){
  let best:{point:Point,score:number,upstream:number}|undefined;
  for(let x=1;x<10;x++) for(let y=1;y<9;y++){
    const point={x:x*scene.width/10,y:y*scene.depth/9};
    if(!scene.rooms.some(r=>point.x>r.x+.12&&point.x<r.x+r.w-.12&&point.y>r.y+.12&&point.y<r.y+r.h-.12)) continue;
    if(Math.hypot(point.x-main.x,point.y-main.y)<1.5) continue;
    const upstream=estimate(scene,main,point,5,power);
    if(upstream < -68) continue;
    const score=coverage(scene,main,point,band,mode,power,offset,target);
    if(!best || score>best.score || (score===best.score&&upstream>best.upstream)) best={point,score,upstream};
  }
  return best;
}
export function parseScene(data:unknown):Scene{
  if(!data||typeof data!=='object') throw new Error('场景必须是 JSON 对象。');
  const s=data as Scene;
  const number=(n:unknown,min:number,max:number)=>typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max;
  if(!number(s.width,1.5,100)||!number(s.depth,1.5,100)||!number(s.height,1.7,6)) throw new Error('场景长宽或层高超出可用范围。');
  const point=(p:Point)=>p&&number(p.x,0,s.width)&&number(p.y,0,s.depth);
  if(!Array.isArray(s.rooms)||!s.rooms.length||s.rooms.length>30||s.rooms.some(r=>!r||typeof r.name!=='string'||!r.name.trim()||r.name.length>50||!point(r)||!number(r.w,.4,s.width)||!number(r.h,.4,s.depth)||r.x+r.w>s.width+.001||r.y+r.h>s.depth+.001)) throw new Error('房间位置或尺寸无效。');
  if(!Array.isArray(s.walls)||s.walls.length>100||s.walls.some(w=>!w||!point(w.a)||!point(w.b)||!Object.hasOwn(materialNames,w.material)||Math.hypot(w.a.x-w.b.x,w.a.y-w.b.y)<.05)) throw new Error('墙线坐标或墙材无效。');
  if(!Array.isArray(s.notes)||s.notes.length>20||s.notes.some(n=>typeof n!=='string'||n.length>300)) throw new Error('场景说明无效。');
  return s;
}
