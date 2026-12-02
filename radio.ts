import {t} from './i18n';
export type Point = {x:number,y:number,level?:number,antennaHeight?:number};
export type Material = 'light'|'brick'|'concrete'|'glass'|'door';
export type Footprint = {x:number,y:number,w:number,h:number};
export type Finish = 'oak'|'tile'|'stone';
export type Room = Footprint & {name:string,finish?:Finish};
export const furnishings={sofa:t("沙发"),bed:t("床"),table:t("餐桌"),desk:t("书桌"),cabinet:t("橱柜"),island:t("中岛"),rug:t("地毯"),plant:t("盆栽"),chair:t("椅子")} as const;
export type FurnishingKind=keyof typeof furnishings;
export type Furnishing=Footprint & {kind:FurnishingKind,rotation?:0|90|180|270,height?:number};
export type Window={a:Point,b:Point,sill:number,height:number};
export const finishes:Record<Finish,string>={oak:t("木地板"),tile:t("瓷砖"),stone:t("石材")};
export type DoorMaterial = 'wood'|'glass'|'metal';
export type SolidMaterial = Exclude<Material,'door'>;
export type Door = {open:boolean,material:DoorMaterial,height:number,lintel?:SolidMaterial};
export type Wall = {a:Point,b:Point,material:Material,door?:Door,thickness?:number};
export const doorMaterialNames:Record<DoorMaterial,string>={wood:t("木门"),glass:t("玻璃门"),metal:t("金属门")};
export const doorOf=(wall:Wall,floorHeight:number):Door=>wall.door??{open:false,material:'wood',height:Math.min(2.05,floorHeight)};
const doorLosses:Record<DoorMaterial,number[]>={wood:[2,3,4],glass:[2,3,5],metal:[12,18,22]};
export const doorLoss=(material:DoorMaterial,band:Band)=>doorLosses[material][bandIndex(band)];
export function cutDoor(wall:Wall,center:number,width:number,floorHeight:number):Wall[]{
  if(wall.material==='door') throw new Error(t("请选择普通墙段开门。"));
  if(!Number.isFinite(center)||!Number.isFinite(width)||width<.45) throw new Error(t("门宽至少为 0.45 米。"));
  const length=Math.hypot(wall.a.x-wall.b.x,wall.a.y-wall.b.y);
  if(!Number.isFinite(length)||length<width+.12) throw new Error(t("墙段太短，无法在两侧保留墙面。"));
  const left=center-width/(2*length),right=center+width/(2*length);
  if(left*length<.06||(1-right)*length<.06) throw new Error(t("门洞两侧请各保留至少 0.06 米墙面。"));
  const a=interpolate(wall.a,wall.b,left),b=interpolate(wall.a,wall.b,right);
  return [
    {...wall,b:a},
    {a,b,material:'door',thickness:wall.thickness,door:{open:false,material:'wood',height:Math.min(2.05,floorHeight),lintel:wall.material}},
    {...wall,a:b}
  ];
}
export type Slab = 'wood'|'concrete';
export type Floor = {height:number,rooms:Room[],walls:Wall[],furniture?:Furnishing[],windows?:Window[]};
export type Stair = {from:Point,to:Point,width:number,steps?:number};
export type UpperFloor = Floor & {name:string,slab:Slab,openings:Footprint[],stairs?:Stair[]};
export type Scene = Floor & {width:number,depth:number,notes:string[],upperFloors?:UpperFloor[]};
export const levelOf = (p:Point) => p.level ?? 0;
export const floorsOf = (scene:Scene):Floor[] => [scene,...(scene.upperFloors ?? [])];
export const floorName = (scene:Scene,level:number) => level===0?t("1 楼"):scene.upperFloors![level-1].name;
export const contains = (area:Footprint,p:Point) => p.x>=area.x&&p.x<area.x+area.w&&p.y>=area.y&&p.y<area.y+area.h;
export type Band = 2.4|5|6;
export type Mode = 'single'|'repeater'|'mesh';
export const materialNames:Record<Material,string> = {light:t("轻质墙"),brick:t("砖墙"),concrete:t("混凝土"),glass:t("玻璃"),door:t("门洞")};
export const defaultScene:Scene = {
  width:12,depth:9,height:2.7,notes:[],
  rooms:[
    {name:t("客厅"),x:0,y:0,w:6.7,h:5.2},
    {name:t("书房"),x:0,y:5.2,w:4,h:3.8},
    {name:t("过道"),x:4,y:5.2,w:2.7,h:3.8},
    {name:t("卧室"),x:6.7,y:0,w:5.3,h:4.2},
    {name:t("餐厅"),x:6.7,y:4.2,w:5.3,h:4.8}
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
const losses:Record<SolidMaterial,number[]> = {light:[3,4,5],brick:[7,11,14],concrete:[11,17,21],glass:[2,3,4]};
const bandIndex=(band:Band)=>band===2.4?0:band===5?1:2;
const slabLoss:Record<Slab,number[]> = {wood:[7,10,12],concrete:[16,22,25]};
const cross = (a:Point,b:Point,c:Point) => (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
const interpolate = (a:Point,b:Point,t:number):Point => ({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});

const elevationCache = new WeakMap<Scene,number[]>();
export function elevations(scene:Scene){
  const cached=elevationCache.get(scene);
  if(cached) return cached;
  const z=[0];
  for(const floor of floorsOf(scene)) z.push(z.at(-1)!+floor.height);
  elevationCache.set(scene,z);
  return z;
}
export function verticalDistance(scene:Scene,from:Point,to:Point){
  const z=elevations(scene);
  return Math.hypot(from.x-to.x,from.y-to.y,z[levelOf(from)]-z[levelOf(to)]);
}
export type PathLoss={meters:number,distanceDb:number,wallDb:number,doorDb:number,floorDb:number};
export function estimate(scene:Scene,from:Point,to:Point,band:Band,power=20,frequencyGHz=band as number,parts?:PathLoss){
  const index=bandIndex(band);
  const fromLevel=levelOf(from),toLevel=levelOf(to);
  const z=elevations(scene);
  const fromHeight=z[fromLevel]+(from.antennaHeight??1.3),toHeight=z[toLevel]+(to.antennaHeight??1.15);
  const dz=toHeight-fromHeight;
  const meters=Math.hypot(from.x-to.x,from.y-to.y,dz);
  const distanceDb=32.44+20*Math.log10(frequencyGHz)+30*Math.log10(Math.max(1,meters));
  let wallDb=0,doorDb=0,floorDb=0;
  const low=Math.min(fromLevel,toLevel),high=Math.max(fromLevel,toLevel);
  for(let level=low;level<=high;level++){
    const t0=fromLevel===toLevel?0:(z[level]-fromHeight)/dz;
    const t1=fromLevel===toLevel?1:(z[level+1]-fromHeight)/dz;
    const start=Math.max(0,Math.min(t0,t1)),end=Math.min(1,Math.max(t0,t1));
    const a=interpolate(from,to,start),b=interpolate(from,to,end);
    const floor=level===0?scene:scene.upperFloors![level-1];
    for(const wall of floor.walls){
      const sideA=cross(wall.a,wall.b,a),sideB=cross(wall.a,wall.b,b);
      if(cross(a,b,wall.a)*cross(a,b,wall.b)>=0||sideA*sideB>=0) continue;
      if(wall.material!=='door'){wallDb+=losses[wall.material][index];continue;}
      const door=doorOf(wall,floor.height);
      const t=start+(end-start)*sideA/(sideA-sideB);
      const intersectionHeight=fromHeight+t*dz-z[level];
      if(intersectionHeight>door.height) wallDb+=losses[door.lintel??'light'][index];
      else if(!door.open) doorDb+=doorLoss(door.material,band);
    }
    if(level===low) continue;
    const upper=scene.upperFloors![level-1];
    const intersection=interpolate(from,to,t0);
    if(!upper.openings.some(opening=>contains(opening,intersection))&&upper.rooms.some(room=>contains(room,intersection))) floorDb+=slabLoss[upper.slab][index];
  }
  if(parts) Object.assign(parts,{meters,distanceDb,wallDb,doorDb,floorDb});
  return power-distanceDb-wallDb-doorDb-floorDb;
}

export type Bias = {same:number,cross:number};
export type Reading = {point:Point,signal:number,validation:boolean};
export function correction(readings:Reading[],scene:Scene,main:Point,band:Band,power:number):Bias{
  const sum:Bias={same:0,cross:0},count:Bias={same:0,cross:0};
  for(const {point,signal,validation} of readings){
    if(validation) continue;
    const group=levelOf(point)===levelOf(main)?'same':'cross';
    sum[group]+=signal-estimate(scene,main,point,band,power);
    count[group]++;
  }
  return {same:count.same?sum.same/count.same:0,cross:count.cross?sum.cross/count.cross:0};
}
export const signalBias = (bias:Bias,main:Point,p:Point) => levelOf(main)===levelOf(p)?bias.same:bias.cross;
export const neutralBias:Bias = {same:0,cross:0};
export function received(scene:Scene, main:Point, relay:Point, p:Point, band:Band, mode:Mode,power=20,bias=neutralBias,backhaulBias=neutralBias){
  const direct=estimate(scene,main,p,band,power)+signalBias(bias,main,p);
  if(mode==='single') return direct;
  const upstream=estimate(scene,main,relay,5,power)+signalBias(backhaulBias,main,relay);
  if(upstream < -75) return direct;
  // With identical client radios and the same viable backhaul, both topologies
  // have the same estimated RSSI. Airtime and roaming are outside this model.
  return Math.max(direct,estimate(scene,relay,p,band,power-2));
}
export function coverageByFloor(scene:Scene, main:Point,relay:Point,band:Band,mode:Mode,power=20,bias=neutralBias,target=-67,backhaulBias=neutralBias,resolution=30){
  return floorsOf(scene).map((floor,level)=>{
    let total=0,good=0;
    const cell=Math.max(scene.width,scene.depth)/resolution;
    floor.rooms.forEach((room,index)=>{
      const nx=Math.ceil(room.w/cell),ny=Math.ceil(room.h/cell);
      const dx=room.w/nx,dy=room.h/ny,weight=dx*dy;
      for(let i=0;i<nx;i++) for(let j=0;j<ny;j++){
        const p={x:room.x+(i+.5)*dx,y:room.y+(j+.5)*dy,level};
        if(floor.rooms.some((earlier,k)=>k<index&&contains(earlier,p))) continue;
        total+=weight;
        if(received(scene,main,relay,p,band,mode,power,bias,backhaulBias)>=target) good+=weight;
      }
    });
    return {good,total,percent:total?Math.round(good*100/total):0};
  });
}
export function totalCoverage(floors:ReturnType<typeof coverageByFloor>){
  const {good,total}=floors.reduce((acc,row)=>({good:acc.good+row.good,total:acc.total+row.total}),{good:0,total:0});
  return total?Math.round(good*100/total):0;
}
export function placeRelay(scene:Scene, main:Point,band:Band,mode:Mode,power:number,bias:Bias,target:number,backhaulBias=neutralBias){
  let best:{point:Point,score:number,upstream:number}|undefined;
  floorsOf(scene).forEach((floor,level)=>{
    for(let x=1;x<9;x++) for(let y=1;y<7;y++){
      const point={x:x*scene.width/9,y:y*scene.depth/7,level};
      if(!floor.rooms.some(r=>point.x>r.x+.12&&point.x<r.x+r.w-.12&&point.y>r.y+.12&&point.y<r.y+r.h-.12)) continue;
      if(verticalDistance(scene,main,point)<1.5) continue;
      const upstream=estimate(scene,main,point,5,power)+signalBias(backhaulBias,main,point);
      if(upstream < -68) continue;
      const score=totalCoverage(coverageByFloor(scene,main,point,band,mode,power,bias,target,backhaulBias,16));
      if(!best || score>best.score || (score===best.score&&upstream>best.upstream)) best={point,score,upstream};
    }
  });
  return best;
}
export function parseScene(data:unknown,translate=t):Scene{
  if(!data||typeof data!=='object') throw new Error(translate("场景必须是 JSON 对象。"));
  const s=data as Scene;
  const number=(n:unknown,min:number,max:number)=>typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max;
  if(!number(s.width,1.5,100)||!number(s.depth,1.5,100)) throw new Error(translate("场景长宽超出可用范围。"));
  const point=(p:Point)=>p&&number(p.x,0,s.width)&&number(p.y,0,s.depth);
  const rect=(r:Footprint)=>point(r)&&number(r.w,.2,s.width)&&number(r.h,.2,s.depth)&&r.x+r.w<=s.width+.001&&r.y+r.h<=s.depth+.001;
  const title=(name:unknown)=>typeof name==='string'&&name.trim()&&name.length<=50;
  const validateFloor=(f:Floor)=>{
    if(!f||!number(f.height,1.7,8)) throw new Error(translate("楼层高度必须在 1.7 至 8 米之间。"));
    if(!Array.isArray(f.rooms)||!f.rooms.length||f.rooms.length>30||f.rooms.some(r=>!r||!title(r.name)||!rect(r)||(r.finish!==undefined&&!Object.hasOwn(finishes,r.finish)))) throw new Error(translate("房间位置或尺寸无效。"));
    if(!Array.isArray(f.walls)||f.walls.length>100||f.walls.some(w=>!w||!point(w.a)||!point(w.b)||!Object.hasOwn(materialNames,w.material)||Math.hypot(w.a.x-w.b.x,w.a.y-w.b.y)<.05)) throw new Error(translate("墙线坐标或墙材无效。"));
    for(const wall of f.walls){
      if(wall.thickness!==undefined&&!number(wall.thickness,.04,.8)) throw new Error(translate("墙体厚度必须在 0.04 至 0.8 米之间。"));
      const door=wall.door;
      if(door!==undefined&&(wall.material!=='door'||!door||typeof door.open!=='boolean'||!Object.hasOwn(doorMaterialNames,door.material)||!number(door.height,1.5,f.height)||(door.lintel!==undefined&&!Object.hasOwn(losses,door.lintel)))) throw new Error(translate("门的状态、材质或门高无效。"));
    }
    if(f.furniture!==undefined&&(!Array.isArray(f.furniture)||f.furniture.length>80||f.furniture.some(item=>!item||!rect(item)||!Object.hasOwn(furnishings,item.kind)||(item.rotation!==undefined&&![0,90,180,270].includes(item.rotation))||(item.height!==undefined&&!number(item.height,.015,f.height))))) throw new Error(translate("家具类别、位置或尺寸无效。"));
    if(f.windows!==undefined&&(!Array.isArray(f.windows)||f.windows.length>30||f.windows.some(item=>!item||!point(item.a)||!point(item.b)||Math.hypot(item.a.x-item.b.x,item.a.y-item.b.y)<.15||!number(item.sill,0,f.height)||!number(item.height,.2,f.height)||item.sill+item.height>f.height+.001))) throw new Error(translate("窗户位置、窗台或高度无效。"));
  };
  validateFloor(s);
  if(s.upperFloors!==undefined){
    if(!Array.isArray(s.upperFloors)||s.upperFloors.length>3) throw new Error(translate("最多支持 4 层。"));
    for(const f of s.upperFloors){
      validateFloor(f);
      if(!title(f.name)||!Object.hasOwn(slabLoss,f.slab)) throw new Error(translate("楼层名称或楼板材料无效。"));
      if(!Array.isArray(f.openings)||f.openings.length>12||f.openings.some(r=>!r||!rect(r))) throw new Error(translate("楼板开口的位置或尺寸无效。"));
      if(f.stairs!==undefined){
        if(!Array.isArray(f.stairs)||f.stairs.length>6) throw new Error(translate("每层最多支持 6 段楼梯。"));
        for(const stair of f.stairs){
          if(!stair||!point(stair.from)||!point(stair.to)||!number(stair.width,.3,5)||Math.hypot(stair.from.x-stair.to.x,stair.from.y-stair.to.y)<.5) throw new Error(translate("楼梯起终点或宽度无效。"));
          if(stair.steps!==undefined&&(!Number.isInteger(stair.steps)||!number(stair.steps,2,55))) throw new Error(translate("楼梯踏步数量无效。"));
        }
      }
    }
  }
  if(!Array.isArray(s.notes)||s.notes.length>20||s.notes.some(n=>typeof n!=='string'||n.length>300)) throw new Error(translate("场景说明无效。"));
  return s;
}
