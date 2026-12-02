import {t} from './i18n';
import type {Point} from './radio';
import {archerC7,routerProfiles} from './router-profile';

type Vertex = [x:number, y:number, z:number];
type Face = {vertices:Vertex[], color:string, details?:Face[]};
function routerMesh(profile:typeof routerProfiles[number]){
  const faces:Face[]=[];
  const caseSide=['#444a52','#383e45','#2d3239','#333940','#373d45','#414750','#535b63','#4f565e'];
  const [width,depth,height]=profile.dimensions;
  const halfWidth=width/2000,halfDepth=depth/2000,lid=height/1000;
  const low=lid*.185, shoulder=lid*.677;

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

  if(profile.antennas===0){
    connect(outline(0,.003),outline(.008),'#242a2e');
    const body=connect(outline(.008),outline(lid-.006),caseSide);
    connect(outline(lid-.006),outline(lid,.004),'#59616a','#30363d');
    const ports:Face[]=[];
    body.sides[4].details=ports;
    for(let i=0;i<5;i++){
      const z=.03+i*.022,y=halfDepth+.00012;
      ports.push({color:i===4?'#5690b4':'#a5a8a3',vertices:[[.010,y,z],[-.010,y,z],[-.010,y,z+.014],[.010,y,z+.014]]});
      ports.push({color:'#16191d',vertices:[[.007,y,z+.002],[-.007,y,z+.002],[-.007,y,z+.011],[.007,y,z+.011]]});
    }
    const front:Face[]=[];
    body.sides[0].details=front;
    for(let i=0;i<6;i++){
      const y=-halfDepth-.00012,z=.067+i*.012;
      front.push({color:i<4?'#9bdabb':'#536664',vertices:[[-.003,y,z],[.003,y,z],[.003,y,z+.0025],[-.003,y,z+.0025]]});
    }
    return faces;
  }

  connect(outline(0,.004),outline(low), '#292e33');
  const portDetails:Face[]=[],lidDetails:Face[]=[];
  connect(outline(low),outline(shoulder),caseSide).sides[4].details=portDetails;
  connect(outline(shoulder),outline(lid,.009),'#59616a','#343b44').cap!.details=lidDetails;
  const modern=profile.id!==archerC7.id;
  for(const start of modern?[-.105,.017]:[-.096,.046]){
    for(let i=0;i<(modern?13:9);i++) plate(start+i*.006,-.021,lid+.0001,.0026,.051,'#22282f');
  }
  plate(-.089,-halfDepth+.012,lid+.0002,.178,.015,'#262c32');
  for(let i=0;i<8;i++) plate(-.042+i*.012,-halfDepth+.018,lid+.0003,.0055,.0025,i<5?'#9bdabb':'#596c69');
  rearPort(-.075,low+.002,.014,.010,'#a9bbc3');
  rearPort(-.073,low+.004,.010,.006,'#101318');
  for(let i=0;i<5;i++){
    const x=-.050+i*.019;
    rearPort(x,low+.001,.015,.013,i===0?'#4b93c4':'#d8b455');
    rearPort(x+.002,low+.003,.011,.009,'#171a20');
  }
  rearPort(.057,low+.003,.011,.010,'#101318');

  const antennaShades=['#22272d','#303740','#424b54','#57616c','#555d66','#414951','#333b43','#272c34'];
  const rearCount=Math.min(profile.antennas,4);
  const anchors=Array.from({length:rearCount},(_,i):[number,number]=>[(i/(rearCount-1)*2-1)*(halfWidth-.03),halfDepth-.014]);
  if(profile.antennas===6) anchors.push([-halfWidth+.01,.007],[halfWidth-.01,.007]);
  for(const [x,y] of anchors){
    const tipX=x+Math.sign(x)*.014, tipY=y+.004;
    connect(ring(x,y,shoulder,.0085),ring(x,y,lid+.011,.0085),'#454e58','#353c44');
    connect(ring(x,y,lid+.011,.0056,.009),ring(tipX,tipY,lid+.123,.0035,.006),antennaShades);
    connect(ring(tipX,tipY,lid+.123,.0035,.006),ring(tipX,tipY,lid+.127,.0025,.004),antennaShades,'#505962');
  }
  return faces;
}
const meshes=new Map(routerProfiles.map(profile=>[profile.id,routerMesh(profile)]));

export function paintRouter(
  id:string, context:CanvasRenderingContext2D, project:(point:Point,z:number)=>Point,
  camera:[x:number,y:number,z:number], azimuth:number, tilt:number
){
  const c=Math.cos(azimuth),s=Math.sin(azimuth), ct=Math.cos(tilt),st=Math.sin(tilt);
  function transform([x,y,z]:Vertex):Vertex{
    const dx=x*ct+z*st, dz=z*ct-x*st;
    return [c*dx-s*y,s*dx+c*y,dz];
  }
  const screen=([x,y,z]:Vertex)=>project({x,y},z);
  const faces=meshes.get(id);
  if(!faces) throw new Error(t("未知路由器模型 {0}。", id));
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
