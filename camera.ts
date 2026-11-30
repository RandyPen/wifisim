import type {Point} from './radio';

export function buildingCamera(width:number,depth:number,height:number,viewportWidth:number,viewportHeight:number,yaw:number){
  const tilt=.42;
  const sin=Math.sin(yaw),cos=Math.cos(yaw);
  const extentX=Math.abs(cos)*width+Math.abs(sin)*depth;
  const extentY=tilt*(Math.abs(sin)*width+Math.abs(cos)*depth)+height;
  const scale=Math.min((viewportWidth-43)/extentX,(viewportHeight-105)/extentY);
  return (point:Point,z=0):Point=>{
    const x=point.x-width/2,y=point.y-depth/2;
    return {
      x:viewportWidth/2+scale*(cos*x-sin*y),
      y:viewportHeight/2+scale*(tilt*(sin*x+cos*y)-z+height/2)
    };
  };
}
