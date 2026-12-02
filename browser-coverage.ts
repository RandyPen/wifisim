import {contains,elevations,estimate,floorsOf,levelOf,type Band,type Mode,type PathLoss,type Point,type Scene} from './radio';
import type {AntennaInput} from './ray-export';

export type CoverageSettings={
  scene:Scene,main:Point,relay:Point,mode:Mode,band:Band,frequencyMHz:number,
  eirp:number,backhaulMHz:number,backhaulEirp:number,antenna:AntennaInput,
};
export type SignalPoint={point:Point,z:number,signal:number};
export type CoverageGrid={step:number,points:SignalPoint[],upstream:number|null};
export type CoverageReply={id:number,grid:CoverageGrid}|{id:number,error:string};
export const backhaulMinimum=-75;
export const modelName='室内路径损耗模型';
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
  const upstream=mode==='single'?null:estimate(scene,main,relay,5,backhaulEirp,backhaulMHz/1000)-antennaLoss(relay);
  const relayAvailable=upstream!==null&&upstream>=backhaulMinimum;
  const mainSignal=(point:Point,loss?:PathLoss,angleLoss=antennaLoss(point))=>
    estimate(scene,main,point,band,eirp,frequencyMHz/1000,loss)-angleLoss;
  const relaySignal=(point:Point,loss?:PathLoss)=>estimate(scene,relay,point,band,relayEirp,frequencyMHz/1000,loss);
  function signalAt(point:Point){
    const direct=mainSignal(point);
    return relayAvailable?Math.max(direct,relaySignal(point)):direct;
  }
  function explain(point:Point){
    const directLoss:PathLoss={meters:0,distanceDb:0,wallDb:0,doorDb:0,floorDb:0};
    const angleLoss=antennaLoss(point);
    const direct=mainSignal(point,directLoss,angleLoss);
    if(relayAvailable){
      const loss={...directLoss};
      const signal=relaySignal(point,loss);
      if(signal>direct) return {role:'relay' as const,eirp:relayEirp,signal,angleLoss:0,loss};
    }
    return {role:'main' as const,eirp,signal:direct,angleLoss,loss:directLoss};
  }
  return {upstream,signalAt,explain};
}

export function calculateCoverage(settings:CoverageSettings):CoverageGrid{
  const {scene}=settings;
  const step=Math.max(.5,Math.ceil(Math.max(scene.width,scene.depth)/36*4)/4);
  const {upstream,signalAt}=coverageModel(settings);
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
  return {step,points,upstream};
}
