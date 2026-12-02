import {contains,elevations,estimate,floorsOf,levelOf,type Band,type Mode,type PathLoss,type Point,type Scene} from './radio';
import type {AntennaInput} from './ray-export';
import type {ExtraDeviceId} from './placement';
import {defaultNoiseFloor,linkRateMbps,relayedRateMbps} from './link-quality';

export type NetworkId='main'|'relay'|ExtraDeviceId;
type Radio={frequencyMHz:number,eirp:number,receiveGain?:number};
type RouterRadio={id:'main'|`router-${number}`,point:Point,access?:Radio,backhaul:Radio};
type RelayRadio={id:'relay'|`repeater-${number}`,point:Point};
export type ExtraRadio={kind:'router',radio:RouterRadio}|{kind:'repeater',radio:RelayRadio};
type Backhaul={relayId:RelayRadio['id'],routerId:RouterRadio['id'],dbm:number,returnDbm:number,snrDb:number,rateMbps:number,sharedAirtime:boolean,loss:PathLoss};
type Transmitter={id:NetworkId,point:Point,frequencyMHz:number,eirp:number,receiveGain?:number,backhaul?:Backhaul};

export type CoverageSettings={
  scene:Scene,main:Point,relay:Point,mode:Mode,band:Band,frequencyMHz:number,
  eirp:number,receiveGain?:number,backhaulMHz:number,backhaulEirp:number,backhaulReceiveGain?:number,
  antenna:AntennaInput,noiseFloorDbm?:number,extras?:ExtraRadio[],
};
export type SignalPoint={point:Point,z:number,signal:number,rateMbps:number};
export type CoverageGrid={step:number,points:SignalPoint[],upstream:number|null,backhauls:Backhaul[]};
export type CoverageReply={id:number,grid:CoverageGrid}|{id:number,error:string};
export const modelName="室内路径损耗模型";
const relayEirp=18;
const clientEirp=15;
const emptyLoss=():PathLoss=>({meters:0,distanceDb:0,wallDb:0,doorDb:0,floorDb:0});

export function comparisonContext({scene,band,frequencyMHz,noiseFloorDbm=defaultNoiseFloor}:CoverageSettings){
  return JSON.stringify([scene,band,frequencyMHz,noiseFloorDbm]);
}

export function coverageModel(settings:CoverageSettings){
  const {scene,main,relay,mode,band,frequencyMHz,eirp,receiveGain,backhaulMHz,backhaulEirp,
    backhaulReceiveGain,antenna,noiseFloorDbm=defaultNoiseFloor}=settings;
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
  const routers:RouterRadio[]=[{id:'main',point:main,access:{frequencyMHz,eirp,receiveGain},
    backhaul:{frequencyMHz:backhaulMHz,eirp:backhaulEirp,receiveGain:backhaulReceiveGain}}];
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
      const parts=emptyLoss();
      const loss=-estimate(scene,router.point,to,5,0,router.backhaul.frequencyMHz/1000,parts)
        +(router.id==='main'?antennaLoss(to):0);
      const dbm=router.backhaul.eirp-loss,returnDbm=relayEirp+(router.backhaul.receiveGain??0)-loss;
      const snrDb=Math.min(dbm,returnDbm)-noiseFloorDbm;
      const rateMbps=linkRateMbps(snrDb);
      const sharedAirtime=band===5&&Math.abs(router.access.frequencyMHz-router.backhaul.frequencyMHz)<20;
      if(!strongest||snrDb>strongest.snrDb){
        strongest={relayId:node.id,routerId:router.id,dbm,returnDbm,snrDb,rateMbps,sharedAirtime,loss:parts};
      }
    }
    return strongest!; // The main router always supports the selected access band.
  });
  const transmitters:Transmitter[]=[];
  for(const router of routers) if(router.access) transmitters.push({id:router.id,point:router.point,...router.access});
  for(const [index,link] of backhauls.entries()){
    if(link.rateMbps<=0) continue;
    const router=routers.find(item=>item.id===link.routerId)!;
    transmitters.push({...relays[index],frequencyMHz:router.access!.frequencyMHz,eirp:relayEirp,backhaul:link});
  }
  const lossFor=(id:NetworkId,point:Point)=>id==='main'?antennaLoss(point):0;
  function sampleAt(point:Point){
    let transmitter=transmitters[0],signal=-Infinity,angleLoss=0;
    let route=transmitters[0],rateMbps=-1,accessMbps=0,accessSnrDb=0;
    for(const candidate of transmitters){
      const directional=lossFor(candidate.id,point);
      const loss=directional-estimate(scene,candidate.point,point,band,0,candidate.frequencyMHz/1000);
      const received=candidate.eirp-loss;
      if(received>signal){transmitter=candidate;signal=received;angleLoss=directional;}
      const uplink=clientEirp+(candidate.receiveGain??0)-loss;
      const snrDb=Math.min(received,uplink)-noiseFloorDbm;
      const access=linkRateMbps(snrDb),link=candidate.backhaul;
      const rate=link?relayedRateMbps(link.rateMbps,access,link.sharedAirtime):access;
      if(rate>rateMbps){route=candidate;rateMbps=rate;accessMbps=access;accessSnrDb=snrDb;}
    }
    return {transmitter,signal,angleLoss,route,rateMbps,accessMbps,accessSnrDb};
  }
  function explain(point:Point){
    const {transmitter,signal,angleLoss,route,rateMbps,accessMbps,accessSnrDb}=sampleAt(point);
    const loss=emptyLoss();
    estimate(scene,transmitter.point,point,band,transmitter.eirp,transmitter.frequencyMHz/1000,loss);
    const id=transmitter.id,role=id==='main'||id.startsWith('router-')?'main':'relay';
    return {id,role,eirp:transmitter.eirp,signal,angleLoss,loss,
      bestRoute:{id:route.id,rateMbps,accessMbps,accessSnrDb,backhaul:route.backhaul}};
  }
  const upstream=backhauls.find(link=>link.relayId==='relay')?.dbm??null;
  return {upstream,backhauls,sampleAt,signalAt:(point:Point)=>sampleAt(point).signal,explain};
}

export function calculateCoverage(settings:CoverageSettings):CoverageGrid{
  const {scene}=settings;
  const step=Math.max(.5,Math.ceil(Math.max(scene.width,scene.depth)/36*4)/4);
  const {upstream,backhauls,sampleAt}=coverageModel(settings);
  const points:SignalPoint[]=[];
  const elevation=elevations(scene);
  for(const [level,floor] of floorsOf(scene).entries()){
    const occupied=(point:Point)=>floor.rooms.some(room=>contains(room,point))&&
      !scene.upperFloors?.[level-1]?.openings.some(opening=>contains(opening,point));
    const heights=[.55,1.15,Math.min(1.8,floor.height-.05)];
    const add=(point:Point)=>{
      for(const antennaHeight of heights){
        const receiver={...point,antennaHeight};
        const {signal,rateMbps}=sampleAt(receiver);
        points.push({point:receiver,z:elevation[level]+antennaHeight,signal,rateMbps});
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
