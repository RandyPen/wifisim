import {t} from './i18n';
import {contains,elevations,estimate,floorsOf,levelOf,type Band,type Mode,type PathLoss,type Point,type Scene} from './radio';
import type {AntennaInput} from './ray-export';
import type {ExtraDeviceId} from './placement';

export type NetworkId='main'|'relay'|ExtraDeviceId;
type RouterRadio={id:'main'|`router-${number}`,point:Point,access?:{frequencyMHz:number,eirp:number},backhaul:{frequencyMHz:number,eirp:number}};
type RelayRadio={id:'relay'|`repeater-${number}`,point:Point};
export type ExtraRadio={kind:'router',radio:RouterRadio}|{kind:'repeater',radio:RelayRadio};
type Backhaul={relayId:RelayRadio['id'],routerId:RouterRadio['id'],dbm:number};

export type CoverageSettings={
  scene:Scene,main:Point,relay:Point,mode:Mode,band:Band,frequencyMHz:number,
  eirp:number,backhaulMHz:number,backhaulEirp:number,antenna:AntennaInput,extras?:ExtraRadio[],
};
export type SignalPoint={point:Point,z:number,signal:number};
export type CoverageGrid={step:number,points:SignalPoint[],upstream:number|null,backhauls:Backhaul[]};
export type CoverageReply={id:number,grid:CoverageGrid}|{id:number,error:string};
export const backhaulMinimum=-75;
export const modelName=t("室内路径损耗模型");
const relayEirp=18;

export function comparisonContext({scene,band,frequencyMHz}:CoverageSettings){
  return JSON.stringify([scene,band,frequencyMHz]);
}

export function coverageModel(settings:CoverageSettings){
  const {scene,main,relay,mode,band,frequencyMHz,eirp,backhaulMHz,backhaulEirp,antenna}=settings;
  const z=elevations(scene),toRadians=Math.PI/180;
  const boresight=antenna.azimuth*toRadians,pitch=antenna.tilt*toRadians;
  const mainHeight=z[levelOf(main)]+(main.antennaHeight??1.3);
  function antennaLoss(point:Point){
    if(antenna.pattern==='iso') return 0;
    const x=point.x-main.x,y=point.y-main.y,dz=z[levelOf(point)]+(point.antennaHeight??1.15)-mainHeight;
    const forward=x*Math.cos(boresight)+y*Math.sin(boresight);
    const side=y*Math.cos(boresight)-x*Math.sin(boresight);
    const along=forward*Math.cos(pitch)-dz*Math.sin(pitch);
    const up=forward*Math.sin(pitch)+dz*Math.cos(pitch);
    if(antenna.pattern==='dipole'){
      const distance=Math.hypot(along,side,up);
      if(distance===0) return 0;
      return -10*Math.log10(Math.max(.001,1-(up/distance)**2));
    }
    const horizontal=Math.atan2(side,along)/toRadians;
    const vertical=Math.atan2(up,Math.hypot(along,side))/toRadians;
    return Math.min(30,12*((horizontal/65)**2+(vertical/65)**2));
  }
  const routers:RouterRadio[]=[{id:'main',point:main,access:{frequencyMHz,eirp},backhaul:{frequencyMHz:backhaulMHz,eirp:backhaulEirp}}];
  const relays:RelayRadio[]=mode==='single'?[]:[{id:'relay',point:relay}];
  for(const device of settings.extras??[]){
    if(device.kind==='router') routers.push(device.radio);
    else relays.push(device.radio);
  }
  const backhauls=relays.map(node=>{
    const to={...node.point,antennaHeight:node.point.antennaHeight??1.3};
    let strongest:Backhaul|undefined;
    for(const router of routers){
      // A relay repeats the serving router's selected band, with direct 5 GHz backhaul.
      if(!router.access) continue;
      const dbm=estimate(scene,router.point,to,5,router.backhaul.eirp,router.backhaul.frequencyMHz/1000)
        -(router.id==='main'?antennaLoss(to):0);
      if(!strongest||dbm>strongest.dbm) strongest={relayId:node.id,routerId:router.id,dbm};
    }
    return strongest!; // The main router always supports the selected access band.
  });
  const transmitters:{id:NetworkId,point:Point,frequencyMHz:number,eirp:number}[]=[];
  for(const router of routers) if(router.access) transmitters.push({id:router.id,point:router.point,...router.access});
  for(const [index,link] of backhauls.entries()){
    if(link.dbm<backhaulMinimum) continue;
    const router=routers.find(item=>item.id===link.routerId)!;
    transmitters.push({...relays[index],frequencyMHz:router.access!.frequencyMHz,eirp:relayEirp});
  }
  const lossFor=(id:NetworkId,point:Point)=>id==='main'?antennaLoss(point):0;
  function strongestAt(point:Point){
    let transmitter=transmitters[0],signal=-Infinity,angleLoss=0;
    for(const candidate of transmitters){
      const loss=lossFor(candidate.id,point);
      const received=estimate(scene,candidate.point,point,band,candidate.eirp,candidate.frequencyMHz/1000)-loss;
      if(received>signal){transmitter=candidate;signal=received;angleLoss=loss;}
    }
    return {transmitter,signal,angleLoss};
  }
  function explain(point:Point){
    const {transmitter,signal,angleLoss}=strongestAt(point);
    const loss:PathLoss={meters:0,distanceDb:0,wallDb:0,doorDb:0,floorDb:0};
    estimate(scene,transmitter.point,point,band,transmitter.eirp,transmitter.frequencyMHz/1000,loss);
    const id=transmitter.id,role=id==='main'||id.startsWith('router-')?'main':'relay';
    return {id,role,eirp:transmitter.eirp,signal,angleLoss,loss};
  }
  const upstream=backhauls.find(link=>link.relayId==='relay')?.dbm??null;
  return {upstream,backhauls,signalAt:(point:Point)=>strongestAt(point).signal,explain};
}

export function calculateCoverage(settings:CoverageSettings):CoverageGrid{
  const {scene}=settings;
  const step=Math.max(.5,Math.ceil(Math.max(scene.width,scene.depth)/36*4)/4);
  const {upstream,backhauls,signalAt}=coverageModel(settings);
  const points:SignalPoint[]=[];
  const elevation=elevations(scene);
  for(const [level,floor] of floorsOf(scene).entries()){
    const occupied=(point:Point)=>floor.rooms.some(room=>contains(room,point))&&
      !scene.upperFloors?.[level-1]?.openings.some(opening=>contains(opening,point));
    const heights=[.55,1.15,Math.min(1.8,floor.height-.05)];
    const add=(point:Point)=>{
      for(const antennaHeight of heights){
        const receiver={...point,antennaHeight};
        points.push({point:receiver,z:elevation[level]+antennaHeight,signal:signalAt(receiver)});
      }
    };
    const start=points.length;
    for(let x=step/2;x<scene.width;x+=step){
      for(let y=step/2;y<scene.depth;y+=step){
        const point={x,y,level};
        if(occupied(point)) add(point);
      }
    }
    if(points.length===start){
      for(const room of floor.rooms){
        const point={x:room.x+room.w/2,y:room.y+room.h/2,level};
        if(occupied(point)){add(point);break;}
      }
    }
  }
  return {step,points,upstream,backhauls};
}
