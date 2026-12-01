import {contains,floorsOf,levelOf,type Point,type Scene} from './radio';

export type PlacementRule='free'|'fixed'|'candidates';
export type Candidate=Point & {label:string,ethernet:boolean};
export type Placement={rule:PlacementRule,heightLocked:boolean,ethernetRequired:boolean};
export type PlacementDevice='main'|'relay';
export type PlacementPlan={version:1,main:Point,relay:Point,settings:Record<PlacementDevice,Placement>,
  bearingLocked:boolean,azimuth:number,tilt:number,candidates:Candidate[],focus?:Point};

export const antennaHeight=(point:Point)=>point.antennaHeight??1.3;
export const samePosition=(a:Point,b:Point)=>levelOf(a)===levelOf(b)&&Math.hypot(a.x-b.x,a.y-b.y)<.001;
export const compatibleCandidate=(candidate:Candidate,placement:Placement)=>placement.rule!=='candidates'||!placement.ethernetRequired||candidate.ethernet;
export function onFloor(scene:Scene,point:Point){
  const level=levelOf(point);
  return floorsOf(scene)[level]?.rooms.some(room=>contains(room,point))&&
    !scene.upperFloors?.[level-1]?.openings.some(opening=>contains(opening,point));
}
export function fitsNode(scene:Scene,point:Point){
  return onFloor(scene,point)&&antennaHeight(point)>=.1&&antennaHeight(point)<floorsOf(scene)[levelOf(point)].height;
}

export function placementTarget(point:Point,placement:Placement,candidates:Candidate[]):Point|undefined{
  if(placement.rule==='fixed') return undefined;
  if(placement.rule==='free') return point;
  let nearest:Candidate|undefined, distance=.8;
  for(const candidate of candidates){
    if(levelOf(candidate)!==levelOf(point)||!compatibleCandidate(candidate,placement)) continue;
    const offset=Math.hypot(candidate.x-point.x,candidate.y-point.y);
    if(offset>distance) continue;
    nearest=candidate;distance=offset;
  }
  return nearest;
}

export function parsePlacement(value:unknown,scene:Scene):PlacementPlan{
  const plan=value as Partial<PlacementPlan>|null;
  const validPoint=(point:Point|undefined):point is Point=>Boolean(point&&Number.isFinite(point.x)&&Number.isFinite(point.y)&&
    Number.isInteger(levelOf(point))&&onFloor(scene,point));
  const validRule=(item:Placement|undefined)=>Boolean(item&&['free','fixed','candidates'].includes(item.rule)&&
    typeof item.heightLocked==='boolean'&&typeof item.ethernetRequired==='boolean');
  if(!plan||plan.version!==1||!validPoint(plan.main)||!fitsNode(scene,plan.main)||!validPoint(plan.relay)||!fitsNode(scene,plan.relay)||
      !validRule(plan.settings?.main)||!validRule(plan.settings?.relay)||typeof plan.bearingLocked!=='boolean'||
      !Number.isFinite(plan.azimuth)||Math.abs(plan.azimuth!)>180||!Number.isFinite(plan.tilt)||Math.abs(plan.tilt!)>90||
      (plan.focus!==undefined&&!validPoint(plan.focus))||!Array.isArray(plan.candidates)||
      plan.candidates.some(candidate=>!validPoint(candidate)||typeof candidate.label!=='string'||!candidate.label.trim()||
        candidate.label.length>24||typeof candidate.ethernet!=='boolean')) throw new Error('摆位方案与户型不匹配，或包含无效的摆位数据。');
  return plan as PlacementPlan;
}
