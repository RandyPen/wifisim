import type {Furnishing,Point,Room,Window} from './radio';

export type Box={x:number,y:number,z:number,w:number,d:number,h:number,color:string};
type Palette=[string,string,string];
const wood:Palette=['#c59154','#ae7440','#8d5e38'];
const cream:Palette=['#f3e9d4','#dcc7a7','#baa186'];
const blue:Palette=['#6a969e','#527880','#42636b'];
const olive:Palette=['#91a085','#6f8669','#5c7157'];
const ink:Palette=['#566477','#485365','#354251'];
const clay:Palette=['#d6a081','#b77959','#90634c'];

export function roomFinish(room:Room){
  if(room.finish) return room.finish;
  return /厨|浴|卫/.test(room.name)?'tile':/玄关|过道|平台|走廊/.test(room.name)?'stone':'oak';
}
const rectColors={oak:['#d8b58b','#bf946d','#f7daba'],tile:['#dddcd7','#b4b8b1','#f4f2e9'],stone:['#c1c3b8','#9ca59b','#e5e6dd']};
export const finishColors=(room:Room)=>rectColors[roomFinish(room)];

function localBoxes(kind:Furnishing['kind']){
  const boxes:{x:number,y:number,z:number,w:number,d:number,h:number,palette:Palette}[]=[];
  const put=(x:number,y:number,z:number,w:number,d:number,h:number,palette:Palette)=>boxes.push({x,y,z,w,d,h,palette});
  const legs=(height:number,color=ink)=>{
    for(const x of [.09,.84]) for(const y of [.11,.82]) put(x,y,0,.07,.07,height,color);
  };
  switch(kind){
    case 'sofa':
      put(.035,.015,.10,.93,.95,.29,cream);
      put(.055,.02,.33,.89,.21,.63,cream);
      put(0,.20,.27,.12,.69,.40,cream);put(.88,.20,.27,.12,.69,.40,cream);
      for(const x of [.136,.385,.635]){
        put(x,.29,.39,.222,.59,.11,cream);
        put(x,.195,.49,.22,.16,.36,x===.385?clay:blue);
      }
      break;
    case 'bed':
      put(.02,.02,.08,.96,.96,.27,wood);
      put(0,0,.10,1,.08,.87,wood);
      put(.04,.085,.31,.92,.87,.25,cream);
      put(.04,.375,.55,.92,.53,.093,blue);
      for(const x of [.14,.54]) put(x,.126,.56,.32,.19,.10,cream);
      break;
    case 'chair':
      legs(.43);put(.03,.06,.43,.94,.88,.13,olive);put(.04,0,.53,.91,.12,.44,olive);
      break;
    case 'cabinet':
    case 'island':
      put(.035,.035,.055,.93,.89,.84,kind==='island'?blue:wood);
      put(0,0,.88,1,1,.10,cream);
      for(const x of [.15,.48,.8]) put(x,.93,.64,.055,.012,.047,ink);
      break;
    case 'plant':
      put(.24,.22,0,.52,.55,.33,clay);
      put(.45,.43,.30,.11,.11,.31,olive);
      for(const [x,y,z] of [[.08,.27,.46],[.47,.04,.57],[.42,.52,.48],[.53,.27,.65],[.22,.24,.72]]) put(x,y,z,.33,.37,.19,olive);
      break;
    case 'rug':
      put(0,0,0,1,1,.67,olive);
      put(.03,.04,.62,.94,.92,.06,cream);
      break;
    case 'desk':
    case 'table':
      legs(.85);put(.025,.025,.83,.95,.95,.14,wood);
      if(kind==='desk'){
        put(.35,.12,.96,.32,.14,.022,ink);
        put(.465,.154,.95,.075,.075,.31,ink);
        put(.24,.11,1.17,.52,.073,.31,ink);
      }
      break;
  }
  return boxes;
}
const defaultHeights:Record<Furnishing['kind'],number>={sofa:.85,bed:.77,chair:.85,cabinet:1.02,island:.91,plant:1.11,rug:.023,desk:.74,table:.45};
function rotate(x:number,y:number,turn:Furnishing['rotation']){
  if(turn===90) return {x:1-y,y:x};
  if(turn===180) return {x:1-x,y:1-y};
  if(turn===270) return {x:y,y:1-x};
  return {x,y};
}
export function furnitureBoxes(item:Furnishing):Box[]{
  const height=item.height??(item.kind==='table'&&item.w*item.h>1.02?.75:defaultHeights[item.kind]);
  return localBoxes(item.kind).map(box=>{
    const a=rotate(box.x,box.y,item.rotation),b=rotate(box.x+box.w,box.y+box.d,item.rotation);
    return {x:item.x+Math.min(a.x,b.x)*item.w,y:item.y+Math.min(a.y,b.y)*item.h,
      z:box.z*height,w:Math.abs(b.x-a.x)*item.w,d:Math.abs(b.y-a.y)*item.h,
      h:box.h*height,color:box.palette[0]};
  });
}

export type Panel={a:Point,b:Point,bottom:number,top:number,glass:boolean};
export function partitionWall(a:Point,b:Point,height:number,windows:Window[]):Panel[]{
  const dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy);
  const along=(p:Point)=>((p.x-a.x)*dx+(p.y-a.y)*dy)/length**2;
  const distance=(p:Point)=>Math.abs(dx*(p.y-a.y)-dy*(p.x-a.x))/length;
  const relevant=windows.filter(window=>distance(window.a)<.04&&distance(window.b)<.04)
    .map(window=>{
      const t1=along(window.a),t2=along(window.b);
      return {start:Math.max(0,Math.min(t1,t2)),end:Math.min(1,Math.max(t1,t2)),bottom:window.sill,top:window.sill+window.height};
    }).filter(window=>window.end-window.start>.001);
  const ts=[...new Set([0,1,...relevant.flatMap(window=>[window.start,window.end])])].sort((a,b)=>a-b);
  const point=(t:number):Point=>({x:a.x+dx*t,y:a.y+dy*t});
  const out:Panel[]=[];
  for(let i=1;i<ts.length;i++){
    const middle=(ts[i]+ts[i-1])/2;
    const spans=relevant.filter(window=>middle>=window.start&&middle<window.end);
    const heights=[...new Set([0,height,...spans.flatMap(window=>[window.bottom,Math.min(height,window.top)]).filter(z=>z>0&&z<height)])].sort((a,b)=>a-b);
    for(let j=1;j<heights.length;j++){
      const z=(heights[j]+heights[j-1])/2;
      out.push({a:point(ts[i-1]),b:point(ts[i]),bottom:heights[j-1],top:heights[j],glass:spans.some(window=>z>=window.bottom&&z<window.top)});
    }
  }
  return out;
}
