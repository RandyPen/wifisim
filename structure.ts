import {contains,type Floor,type Point,type Stair} from './radio';

type Edge={a:Point,b:Point,normal:Point};
const outlines=new WeakMap<Floor,Edge[]>();
export function edgesOf(floor:Floor){
  const saved=outlines.get(floor);
  if(saved) return saved;
  const {rooms}=floor;
  const xs=[...new Set(rooms.flatMap(room=>[room.x,room.x+room.w]))].sort((a,b)=>a-b);
  const ys=[...new Set(rooms.flatMap(room=>[room.y,room.y+room.h]))].sort((a,b)=>a-b);
  const inside=(x:number,y:number)=>rooms.some(room=>contains(room,{x,y}));
  const result:Edge[]=[];
  for(const x of xs) for(let i=1;i<ys.length;i++){
    const from=ys[i-1],to=ys[i],y=(from+to)/2;
    const left=inside(x-.001,y),right=inside(x+.001,y);
    if(left!==right) result.push({a:{x,y:from},b:{x,y:to},normal:{x:left?1:-1,y:0}});
  }
  for(const y of ys) for(let i=1;i<xs.length;i++){
    const from=xs[i-1],to=xs[i],x=(from+to)/2;
    const above=inside(x,y-.001),below=inside(x,y+.001);
    if(above!==below) result.push({a:{x:from,y},b:{x:to,y},normal:{x:0,y:above?1:-1}});
  }
  outlines.set(floor,result);
  return result;
}
export function stairTread(stair:Stair,fraction:number,inset=0):[Point,Point]{
  const dx=stair.to.x-stair.from.x,dy=stair.to.y-stair.from.y;
  const halfWidth=stair.width/2-inset,length=Math.hypot(dx,dy);
  const center={x:stair.from.x+dx*fraction,y:stair.from.y+dy*fraction};
  const offset={x:-dy*halfWidth/length,y:dx*halfWidth/length};
  return [{x:center.x+offset.x,y:center.y+offset.y},{x:center.x-offset.x,y:center.y-offset.y}];
}
