import type {Point} from './radio';

export const c7CaseMm = {width:243, depth:160.6, height:32.5};
type Vertex = [x:number, y:number, z:number];
type Face = {vertices:Vertex[], color:string, details?:Face[]};
const faces:Face[]=[];
const caseSide=['#444a52','#383e45','#2d3239','#333940','#373d45','#414750','#535b63','#4f565e'];
const halfWidth=c7CaseMm.width/2000, halfDepth=c7CaseMm.depth/2000;
const lid=c7CaseMm.height/1000;

function connect(lower:Vertex[],upper:Vertex[],side:string|string[],top?:string){
  const sides:Face[]=[];
  for(let i=0;i<lower.length;i++){
    const next=(i+1)%lower.length;
    sides.push({vertices:[lower[i],lower[next],upper[next],upper[i]],color:typeof side==='string'?side:side[i]});
  }
  const cap:Face|undefined=top?{vertices:upper,color:top}:undefined;
  faces.push(...sides);
  if(cap) faces.push(cap);
  return {sides,cap};
}
function outline(z:number,inset=0):Vertex[]{
  const w=halfWidth-inset,d=halfDepth-inset,cut=.017;
  return [[-w+cut,-d,z],[w-cut,-d,z],[w,-d+cut,z],[w,d-cut,z],
    [w-cut,d,z],[-w+cut,d,z],[-w,d-cut,z],[-w,-d+cut,z]];
}
function plate(x:number,y:number,z:number,w:number,d:number,color:string){
  lidDetails.push({vertices:[[x,y,z],[x+w,y,z],[x+w,y+d,z],[x,y+d,z]],color});
}
function rearPort(x:number,z:number,w:number,h:number,color:string){
  const y=halfDepth+.00012;
  portDetails.push({vertices:[[x+w,y,z],[x,y,z],[x,y,z+h],[x+w,y,z+h]],color});
}
function ring(x:number,y:number,z:number,rx:number,ry=rx):Vertex[]{
  return Array.from({length:8},(_,i)=>{
    const angle=i*Math.PI/4;
    return [x+rx*Math.cos(angle),y+ry*Math.sin(angle),z];
  });
}

connect(outline(0,.004),outline(.006), '#292e33');
const portDetails:Face[]=[],lidDetails:Face[]=[];
connect(outline(.006),outline(.022),caseSide).sides[4].details=portDetails;
connect(outline(.022),outline(lid,.009),'#59616a','#343b44').cap!.details=lidDetails;
for(const start of [-.096,.046]){
  for(let i=0;i<9;i++) plate(start+i*.006,-.018,lid+.0001,.0026,.055,'#22282f');
}
plate(-.089,-.068,lid+.0002,.178,.017,'#262c32');
for(let i=0;i<8;i++) plate(-.042+i*.012,-.061,lid+.0003,.0055,.0025,i<5?'#9bdabb':'#596c69');
rearPort(-.075,.008,.014,.010,'#a9bbc3');
rearPort(-.073,.010,.010,.006,'#101318');
for(let i=0;i<5;i++){
  const x=-.050+i*.019;
  rearPort(x,.007,.015,.013,i===0?'#4b93c4':'#d8b455');
  rearPort(x+.002,.009,.011,.009,'#171a20');
}
rearPort(.057,.009,.011,.010,'#101318');

const antennaShades=['#22272d','#303740','#424b54','#57616c','#555d66','#414951','#333b43','#272c34'];
for(const x of [-.091,0,.091]){
  const splay=Math.sign(x)*.018;
  connect(ring(x,.066,.020,.0085),ring(x,.066,.043,.0085),'#454e58','#353c44');
  connect(ring(x,.066,.043,.0056,.009),ring(x+splay,.070,.156,.0035,.006),antennaShades);
  connect(ring(x+splay,.070,.156,.0035,.006),ring(x+splay,.070,.160,.0025,.004),antennaShades,'#505962');
}

export function paintC7(
  context:CanvasRenderingContext2D, project:(point:Point,z:number)=>Point,
  camera:[x:number,y:number,z:number], azimuth:number, tilt:number
){
  const c=Math.cos(azimuth),s=Math.sin(azimuth), ct=Math.cos(tilt),st=Math.sin(tilt);
  function transform([x,y,z]:Vertex):Vertex{
    const dx=x*ct+z*st, dz=z*ct-x*st;
    return [c*dx-s*y,s*dx+c*y,dz];
  }
  const screen=([x,y,z]:Vertex)=>project({x,y},z);
  const projected=faces.map(face=>{
    const vertices=face.vertices.map(transform);
    const points=vertices.map(screen);
    const [a,b,d]=points;
    const facing=(b.x-a.x)*(d.y-a.y)-(b.y-a.y)*(d.x-a.x);
    const depth=vertices.reduce((sum,[x,y,z])=>sum+camera[0]*x+camera[1]*y+camera[2]*z,0)/points.length;
    return {face,points,depth,facing};
  });
  function fill(points:Point[],color:string){
    context.beginPath();
    context.moveTo(points[0].x,points[0].y);
    for(const p of points.slice(1)) context.lineTo(p.x,p.y);
    context.closePath();
    context.fillStyle=color;
    context.fill();
  }
  for(const {face,points,facing} of projected.sort((a,b)=>a.depth-b.depth)){
    if(facing<=0) continue;
    fill(points,face.color);
    for(const detail of face.details??[]) fill(detail.vertices.map(transform).map(screen),detail.color);
  }
}
