import {contains,doorOf,elevations,floorName,floorsOf,levelOf,type Band,type Footprint,type Point,type Scene,type SolidMaterial} from './radio';
import {partitionWall} from './interior';
import {edgesOf} from './structure';
import {routerProfile} from './router-profile';

type Vertex=[number,number,number];
type Mesh={name:string,material:string,thickness:number,vertices:Vertex[],faces:Vertex[]};
const materials:Record<SolidMaterial,{type:string,thickness:number}>={
  light:{type:'plasterboard',thickness:.10},brick:{type:'brick',thickness:.15},
  concrete:{type:'concrete',thickness:.20},glass:{type:'glass',thickness:.012}
};

function floorRegions(rooms:Footprint[],holes:Footprint[]){
  const regions=[...rooms,...holes];
  const xs=[...new Set(regions.flatMap(r=>[r.x,r.x+r.w]))].sort((a,b)=>a-b);
  const ys=[...new Set(regions.flatMap(r=>[r.y,r.y+r.h]))].sort((a,b)=>a-b);
  const result:Footprint[]=[];
  for(let y=1;y<ys.length;y++){
    let current:Footprint|undefined;
    for(let x=1;x<xs.length;x++){
      const p={x:(xs[x]+xs[x-1])/2,y:(ys[y]+ys[y-1])/2};
      if(!rooms.some(r=>contains(r,p))||holes.some(r=>contains(r,p))){
        current=undefined;
        continue;
      }
      if(current) current.w=xs[x]-current.x;
      else {
        current={x:xs[x-1],y:ys[y-1],w:xs[x]-xs[x-1],h:ys[y]-ys[y-1]};
        result.push(current);
      }
    }
  }
  return result;
}

export type AntennaInput={pattern:'iso'|'dipole'|'tr38901',azimuth:number,tilt:number};
export const defaultAntenna:AntennaInput={pattern:'iso',azimuth:0,tilt:0};
export function rayTracePackage(scene:Scene,ap:Point,band:Band,power:number,antenna=defaultAntenna,device?:string){
  const hardware=device?routerProfile(device):undefined;
  const preset=hardware?.channels[band];
  if(hardware&&!preset) throw new Error(`${hardware.name} 不支持 ${band} GHz。`);
  if(preset) power=preset.powerDbm;
  const levels=floorsOf(scene),height=elevations(scene),meshes=new Map<string,Mesh>();
  const quad=(material:string,thickness:number,vertices:Vertex[])=>{
    const key=material+'-'+thickness;
    let mesh=meshes.get(key);
    if(!mesh){
      mesh={name:'mesh_'+meshes.size,material,thickness,vertices:[],faces:[]};
      meshes.set(key,mesh);
    }
    const n=mesh.vertices.length;
    mesh.vertices.push(...vertices);
    mesh.faces.push([n,n+1,n+2],[n,n+2,n+3]);
  };
  const wall=(a:Point,b:Point,bottom:number,top:number,material:string,thickness:number)=>{
    if(top-bottom<=.001) return;
    quad(material,thickness,[[a.x,a.y,bottom],[b.x,b.y,bottom],[b.x,b.y,top],[a.x,a.y,top]]);
  };
  const slab=(level:number,z:number,rooms:Footprint[],holes:Footprint[])=>{
    const wood=scene.upperFloors?.[level-1]?.slab==='wood';
    for(const {x,y,w,h} of floorRegions(rooms,holes)){
      quad(wood?'wood':'concrete',wood?.16:.22,[[x,y,z],[x+w,y,z],[x+w,y+h,z],[x,y+h,z]]);
    }
  };
  const onSegment=(p:Point,a:Point,b:Point)=>{
    const dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy);
    const offset=((p.x-a.x)*dx+(p.y-a.y)*dy)/length;
    return offset>=-.002&&offset<=length+.002&&Math.abs(dx*(p.y-a.y)-dy*(p.x-a.x))/length<.002;
  };
  for(const [level,floor] of levels.entries()){
    const z=height[level],windows=floor.windows??[];
    slab(level,z,floor.rooms,scene.upperFloors?.[level-1]?.openings??[]);
    for(const edge of edgesOf(floor)){
      const {a,b}=edge;
      if(level>0&&!edgesOf(levels[0]).some(base=>onSegment(a,base.a,base.b)&&onSegment(b,base.a,base.b))) continue;
      for(const panel of partitionWall(a,b,floor.height,windows)){
        wall(panel.a,panel.b,z+panel.bottom,z+panel.top,panel.glass?'glass':'concrete',panel.glass?.012:.20);
      }
    }
    for(const segment of floor.walls){
      const {a,b,material,thickness}=segment;
      if(material==='door'){
        const door=doorOf(segment,floor.height),lintel=materials[door.lintel??'light'];
        if(!door.open) wall(a,b,z,z+door.height,door.material,door.material==='glass'?.012:.045);
        wall(a,b,z+door.height,height[level+1],lintel.type,thickness??lintel.thickness);
      }else{
        const base=materials[material];
        for(const panel of partitionWall(a,b,floor.height,windows)){
          wall(panel.a,panel.b,z+panel.bottom,z+panel.top,panel.glass?'glass':base.type,panel.glass?.012:(thickness??base.thickness));
        }
      }
    }
  }
  const ceilingRooms=levels.flatMap(floor=>floor.rooms);
  slab(0,height.at(-1)!,ceilingRooms,[]);
  const meshList=[...meshes.values()];
  const orientation=[antenna.azimuth*Math.PI/180,antenna.tilt*Math.PI/180,0];
  const profile=antenna.pattern==='iso'&&antenna.azimuth===0&&antenna.tilt===0?[]:[antenna.pattern,...orientation];
  const deviceConfig=preset?[device,preset.frequencyMHz,preset.peakGainDbi,...orientation]:[];
  const identity=JSON.stringify([band,power,ap.x,ap.y,height[levelOf(ap)]+(ap.antennaHeight??1.3),meshList,...(preset?deviceConfig:profile)]);
  let hash=2166136261;
  for(let i=0;i<identity.length;i++) hash=Math.imul(hash^identity.charCodeAt(i),16777619);
  return {
    format:'wifisim-sionna-v1',sceneId:(hash>>>0).toString(16).padStart(8,'0'),lengthUnit:'m',bandGHz:band,frequencyMHz:preset?.frequencyMHz,
    device:hardware&&preset?{id:hardware.id,name:hardware.name,fccId:hardware.fccId,...preset}:undefined,
    transmitter:{position:[ap.x,ap.y,height[levelOf(ap)]+(ap.antennaHeight??1.3)],powerDbm:power,antenna:{pattern:preset?'certified_gain_envelope':antenna.pattern,orientation,peakGainDbi:preset?.peakGainDbi}},
    bounds:[scene.width,scene.depth],levels:levels.map((floor,i)=>({
      name:floorName(scene,i),elevation:height[i],height:floor.height,rooms:floor.rooms
    })),
    assumptions:[
      'Exterior and ceiling are modeled as concrete defaults. Review dimensions and materials against site measurements.',
      'Walls use thin radio surfaces with material thickness; furniture and stair treads are visual only.',
      preset?'Certified conducted total power and peak gain; normalized dipole-shaped envelope. No per-port phase or measured 3D pattern.':'Main router only, generic antenna pattern. Grid mode uses nominal frequency; validation uses the selected channel.'
    ],
    meshes:meshList
  };
}
