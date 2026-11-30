import {defaultScene,parseScene,materialNames,estimate,received,coverage,placeRelay,type Scene,type Point,type Band,type Mode,type Material} from './radio';

function el<T extends HTMLElement=HTMLElement>(id:string){return document.getElementById(id) as T;}
const canvas=el<HTMLCanvasElement>('map');
const ctx=canvas.getContext('2d');
if(!ctx) throw new Error('当前浏览器无法显示户型画布。');
const map = ctx;
const bands = el('bands'), modes=el('modes'), views=el('views'), mapTools=el('tools');
const config:Record<Mode,string>={single:'单路由器',repeater:'路由器 + 中继器',mesh:'双节点无线 Mesh'};
const modeList=Object.keys(config) as Mode[];
let scene=structuredClone(defaultScene);
let origin='示例户型';
let band:Band=5, mode:Mode='single', view='3d', mapTool='probe', power=20, target=-67;
let main:Point={x:2.7,y:2.1}, relay:Point={x:5.5,y:5.7}, probe:Point={x:9.1,y:2.2};
const offsets:Record<Band,number>={2.4:0,5:0,6:0};
let project:(p:Point,z?:number)=>Point;
let unproject:(p:Point)=>Point;
let scores: number[]=[];
const inside=(p:Point)=>scene.rooms.some(r=>p.x>=r.x&&p.x<=r.x+r.w&&p.y>=r.y&&p.y<=r.y+r.h);
const center=(r:Scene['rooms'][number])=>({x:r.x+r.w/2,y:r.y+r.h/2});
const numberText=(n:number)=>n.toFixed(1);
const db=(n:number)=>Math.round(n)+' dBm';
function polygon(points:Point[],fill:string,stroke?:string){
  map.beginPath();
  points.forEach((p,i)=>i?map.lineTo(p.x,p.y):map.moveTo(p.x,p.y));
  map.closePath();
  map.fillStyle=fill;
  map.fill();
  if(stroke){map.strokeStyle=stroke;map.lineWidth=1;map.stroke();}
}
function line(a:Point,b:Point,stroke:string,width=1){
  map.beginPath();
  map.moveTo(a.x,a.y);
  map.lineTo(b.x,b.y);
  map.strokeStyle=stroke;
  map.lineWidth=width;
  map.stroke();
}
const stops=[[65,78,166],[39,125,175],[38,157,148],[114,177,112],[201,195,90],[239,165,83]];
const palette=Array.from({length:101},(_,i)=>{
  const index=Math.min(4,Math.floor(i/20)), t=(i-index*20)/20;
  return 'rgb('+stops[index].map((c,j)=>Math.round(c+(stops[index+1][j]-c)*t)).join(',')+')';
});
const heat=(signal:number)=>palette[Math.min(100,Math.max(0,Math.round((signal+90)*2.5)))];
const sample=(p:Point,kind=mode)=>received(scene,main,relay,p,band,kind,power,offsets[band]);
const roomRect=(x:number,y:number,w:number,h:number,z=0)=>[project({x,y},z),project({x:x+w,y},z),project({x:x+w,y:y+h},z),project({x,y:y+h},z)];
function wall(a:Point,b:Point,height:number,fill:string){
  polygon([project(a),project(b),project(b,height),project(a,height)],fill,'#bed9e185');
  line(project(a,height),project(b,height),'#e3f2f2c9');
}
function marker(p:Point,label:string,color:string,diamond=false){
  const ground=project(p), pin={x:ground.x,y:ground.y-(view==='3d'?22:14)};
  line(ground,pin,color,1.6);
  map.shadowColor=color+'80';map.shadowBlur=10;
  if(diamond) polygon([{x:pin.x,y:pin.y-7},{x:pin.x+7,y:pin.y},{x:pin.x,y:pin.y+7},{x:pin.x-7,y:pin.y}],color,'#fff');
  else{map.beginPath();map.arc(pin.x,pin.y,7,0,Math.PI*2);map.fillStyle=color;map.fill();map.strokeStyle='#fff';map.lineWidth=1.5;map.stroke();}
  map.shadowBlur=0;
  map.font='600 11px system-ui';map.textAlign='center';map.textBaseline='middle';
  const width=map.measureText(label).width+12;
  map.fillStyle='#142b3e';map.beginPath();map.roundRect(pin.x-width/2,pin.y-28,width,16,4);map.fill();
  map.fillStyle='#edf8ff';map.fillText(label,pin.x,pin.y-20);
}
function draw(){
  const {width:w,height:h}=canvas.getBoundingClientRect();
  if(!w||!h) return;
  const dpi=Math.min(devicePixelRatio||1,2);
  canvas.width=Math.round(w*dpi);canvas.height=Math.round(h*dpi);
  map.scale(dpi,dpi);
  const bg=map.createRadialGradient(w*.53,h*.43,10,w*.53,h*.43,w*.7);
  bg.addColorStop(0,'#203d4e');bg.addColorStop(1,'#0b1c2a');
  map.fillStyle=bg;map.fillRect(0,0,w,h);
  for(let x=10;x<w;x+=17) for(let y=10;y<h;y+=17){
    map.fillStyle='#a6cbdb23';map.fillRect(x,y,1,1);
  }
  const iso=view==='3d', W=scene.width,D=scene.depth;
  const ax=iso?.87:1, ay=iso?.37:0, bx=iso?-.73:0, by=iso?.47:1;
  const s=Math.min((w-(w<500?45:72))/(ax*W-bx*D),(h-(w<500?94:112))/(ay*W+by*D+(iso?scene.height*.8:0)));
  const ox=w/2-(ax*W+bx*D)*s/2,oy=h/2-(ay*W+by*D)*s/2+(iso?11:0);
  project=(p,z=0)=>({x:ox+s*(ax*p.x+bx*p.y),y:oy+s*(ay*p.x+by*p.y-(iso?z*.72:0))});
  unproject=p=>{
    const x=(p.x-ox)/s,y=(p.y-oy)/s, determinant=ax*by-ay*bx;
    return {x:(x*by-y*bx)/determinant,y:(y*ax-x*ay)/determinant};
  };
  if(iso){
    for(const r of scene.rooms){
      const a={x:r.x,b:r.x+r.w,y:r.y+r.h}, right={x:r.x+r.w,y:r.y};
      polygon([project({x:a.x,y:a.y}),project({x:a.b,y:a.y}),project({x:a.b,y:a.y},-.23),project({x:a.x,y:a.y},-.23)],'#3b657d','#7799a2');
      polygon([project(right),project({x:a.b,y:a.y}),project({x:a.b,y:a.y},-.23),project(right,-.23)],'#23465e','#688da2');
    }
  }
  const cell=Math.max(W,D)/67;
  for(const r of scene.rooms){
    for(let x=r.x;x<r.x+r.w-1e-6;x+=cell) for(let y=r.y;y<r.y+r.h-1e-6;y+=cell){
      const cw=Math.min(cell,r.x+r.w-x), ch=Math.min(cell,r.y+r.h-y);
      polygon(roomRect(x,y,cw,ch),heat(sample({x:x+cw/2,y:y+ch/2})));
    }
    const shape=roomRect(r.x,r.y,r.w,r.h);
    for(let i=0;i<4;i++) line(shape[i],shape[(i+1)%4],'#dceeed9b',1);
  }
  if(iso){
    const height=Math.min(scene.height,.21*Math.max(W,D));
    for(const r of scene.rooms){
      if(r.y===0) wall({x:r.x,y:0},{x:r.x+r.w,y:0},height,'#abc8c9a0');
      if(r.x===0) wall({x:0,y:r.y},{x:0,y:r.y+r.h},height,'#91b7c3a0');
    }
    for(const item of [...scene.walls].sort((a,b)=>project(a.a).y+project(a.b).y-project(b.a).y-project(b.b).y)){
      wall(item.a,item.b,item.material==='door'?height*.18:height*.78,item.material==='glass'?'#c6eff446':item.material==='concrete'?'#adc7c8c7':'#b2cbcb91');
    }
  }else{
    for(const item of scene.walls) line(project(item.a),project(item.b),item.material==='door'?'#e1d7ae':'#e8f5fb',item.material==='door'?2:3);
  }
  map.textAlign='center';map.textBaseline='middle';map.font='650 13px system-ui';
  for(const r of scene.rooms){
    const p=project(center(r));map.fillStyle='#122f44';
    const width=map.measureText(r.name).width;
    const maxWidth=Math.max(22,r.w*s*.71);
    const pill=Math.min(width,maxWidth)+12;
    map.beginPath();map.roundRect(p.x-pill/2,p.y-9,pill,18,5);map.fill();
    map.fillStyle='#fff';map.fillText(r.name,p.x,p.y,maxWidth);
  }
  if(mode!=='single'){
    map.setLineDash([5,4]);line(project(main),project(relay),'#ffedb7',1.5);map.setLineDash([]);
    marker(relay,'无线节点','#f6b154',true);
  }
  marker(main,'主路由','#54a4ff');
  if(inside(probe)){
    const p=project(probe);map.beginPath();map.arc(p.x,p.y,6,0,2*Math.PI);
    map.strokeStyle='#fff';map.lineWidth=2;map.stroke();
    map.fillStyle='#16314e';map.fill();
  }
}
function pressed(root:HTMLElement, attribute:string,value:string){
  for(const button of root.querySelectorAll('button')) button.setAttribute('aria-pressed',String(button.dataset[attribute]===value));
}
function render(){
  pressed(bands,'band',String(band));pressed(modes,'mode',mode);pressed(views,'view',view);pressed(mapTools,'tool',mapTool);
  canvas.classList.toggle('flat',view==='2d');
  el('source').lastChild!.textContent=' '+origin;
  el('scene-meta').textContent=`${numberText(scene.width)} × ${numberText(scene.depth)} m · 层高 ${numberText(scene.height)} m · ${scene.rooms.length} 个区域`;
  el('map-band').textContent=band+' GHz';el('map-mode').textContent=config[mode];
  const room=scene.rooms.find(r=>probe.x>=r.x&&probe.x<=r.x+r.w&&probe.y>=r.y&&probe.y<=r.y+r.h);
  const upstream=estimate(scene,main,relay,5,power);
  el('point-readout').textContent=(room?`${room.name}预测 ${db(sample(probe))}`:'点击图上任意房间测点')+(mode==='single'?'':` · 回程 ${db(upstream)}`);
  const calibrated=offsets[band];
  el('cal-status').textContent=calibrated?`本频段修正 ${calibrated>0?'+':''}${calibrated.toFixed(1)} dB`:'填写主路由实测 RSSI 后可校准。';
  scores=modeList.map(item=>coverage(scene,main,relay,band,item,power,offsets[band],target));
  const notes=[
    '先试着把现有路由器移到中央或更开阔的位置。购新机时，优先核对终端支持的频段。',
    '适合补一个弱区。中继器插在主路由仍有稳定信号的位置，并核对频段兼容性。',
    '适合多个房间需要补强、又不便布线。优先选同系列节点，有条件可比较独立回程频段。'
  ];
  el('result-grid').replaceChildren(...modeList.map((item,index)=>{
    const article=document.createElement('article');
    article.className='result-item'+(mode===item?' current':'');
    article.innerHTML=`<div class="result-top"><strong>${config[item]}</strong><b>${scores[index]}%</b></div><div class="result-meter"><span style="width:${scores[index]}%"></span></div><p>${notes[index]}</p>`;
    return article;
  }));
  let summary:string;
  if(scores[0]>=95) summary='当前摆位下，现有单路由预计已覆盖大部分面积。先在最弱房间实测，再决定是否购买。';
  else if(upstream < -75) summary='当前无线节点位置的回程太弱。先把节点移近主路由，再比较中继器和 Mesh。';
  else if(Math.max(scores[1],scores[2])<=scores[0]) summary='当前节点位置预计没有增加达标面积。可先试着移动主路由，或寻找新的无线节点位置。';
  else summary='目前有预计的弱覆盖区域。一个房间补强可先试中继器，多个房间或频繁走动可比较无线 Mesh。';
  el('recommendation').textContent=summary;
  el('method').textContent=`百分比为达到 ${target} dBm 的室内预测面积。使用距离、墙材与估算的 5 GHz 无线回程，无线回程低于 −75 dBm 时判作不可用。数值用于方案比较。`+(band===6?' 6 GHz 需要路由设备与终端均支持，查看本地频段开放情况。':'');
  draw();
}
function setScene(next:Scene,label:string){
  scene=next;origin=label;
  main=center(scene.rooms[0]);probe=center(scene.rooms.at(-1)!);
  power=Number(el<HTMLInputElement>('power').value);
  for(const key of [2.4,5,6] as const) offsets[key]=0;
  relay=placeRelay(scene,main,band,'mesh',power,0,target)?.point??center(scene.rooms[Math.min(1,scene.rooms.length-1)]);
  el('notice').textContent=scene.notes.length?scene.notes.join('　'):'';
  render();
}
function grouped(root:HTMLElement,key:string,fn:(value:string)=>void){
  root.addEventListener('click',event=>{
    const value=(event.target as HTMLElement).closest('button')?.dataset[key];
    if(value) {fn(value);render();}
  });
}
grouped(bands,'band',v=>band=Number(v) as Band);
grouped(modes,'mode',v=>mode=v as Mode);
grouped(views,'view',v=>view=v);
grouped(mapTools,'tool',v=>{mapTool=v;if(v!=='probe') view='2d';if(v==='relay'&&mode==='single') mode='mesh';});
canvas.addEventListener('click',event=>{
  const rect=canvas.getBoundingClientRect(), p=unproject({x:event.clientX-rect.left,y:event.clientY-rect.top});
  if(!inside(p)) return;
  if(mapTool==='main'){main=p;for(const key of [2.4,5,6] as const) offsets[key]=0;}
  if(mapTool==='relay') relay=p;
  if(mapTool==='probe') probe=p;
  render();
});
for(const key of ['power','target'] as const) el<HTMLInputElement>(key).addEventListener('change',event=>{
  const input=event.currentTarget as HTMLInputElement;
  if(!input.checkValidity()||input.value===''){input.value=String(key==='power'?power:target);return;}
  if(key==='power') {power=input.valueAsNumber;for(const band of [2.4,5,6] as const) offsets[band]=0;}
  else target=input.valueAsNumber;
  render();
});
el('calibrate').addEventListener('click',()=>{
  const input=el<HTMLInputElement>('measurement');
  if(!input.value||!input.reportValidity()){el('cal-status').textContent='请填写 −110 至 −15 dBm 的主路由实测。';return;}
  offsets[band]=input.valueAsNumber-estimate(scene,main,probe,band,power);
  render();
});
el('optimize').addEventListener('click',()=>{
  const active=mode==='single'?'mesh':mode;
  const best=placeRelay(scene,main,band,active,power,offsets[band],target);
  if(!best) {el('recommendation').textContent='没有找到与主路由相隔至少 1.5 米且估算回程达到 −68 dBm 的候选点。请先尝试移动主路由。';return;}
  relay=best.point;mode=active;render();
});
el('reset').addEventListener('click',()=>{
  scene=structuredClone(defaultScene);
  origin='示例户型';band=5;mode='single';view='3d';mapTool='probe';power=20;target=-67;
  main={x:2.7,y:2.1};relay={x:5.5,y:5.7};probe={x:9.1,y:2.2};
  for(const key of [2.4,5,6] as const) offsets[key]=0;
  el<HTMLInputElement>('power').value='20';el<HTMLInputElement>('target').value='-67';
  el<HTMLInputElement>('measurement').value='';el('notice').textContent='';render();
});
const importer=el<HTMLInputElement>('import');
el('load').addEventListener('click',()=>importer.click());
importer.addEventListener('change',async()=>{
  const file=importer.files?.[0];importer.value='';
  if(!file) return;
  try{if(file.size>1024*1024) throw new Error('户型文件须小于 1 MB。');setScene(parseScene(JSON.parse(await file.text())),'导入户型');}
  catch(error){el('notice').textContent=error instanceof Error?error.message:'无法读取户型。';}
});
el('export').addEventListener('click',()=>{
  const url=URL.createObjectURL(new Blob([JSON.stringify(scene,null,2)],{type:'application/json'}));
  const link=document.createElement('a');link.href=url;link.download='wifisim-scene.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),3000);
});
for(const button of document.querySelectorAll<HTMLButtonElement>('[data-close]')) button.addEventListener('click',()=>el<HTMLDialogElement>(button.dataset.close!).close());
const edit=el<HTMLDialogElement>('edit-dialog');
el('edit').addEventListener('click',()=>{
  const {width,depth,height,rooms,walls,notes}=scene;
  el<HTMLInputElement>('width').value=String(width);el<HTMLInputElement>('depth').value=String(depth);el<HTMLInputElement>('height').value=String(height);
  const geometry=el<HTMLTextAreaElement>('geometry');
  geometry.value=JSON.stringify({rooms,walls,notes},null,2);
  const div=document.createElement('div');div.className='wall-fields';
  walls.forEach((wall,index)=>{
    const label=document.createElement('label');
    label.textContent=`墙段 ${index+1} · (${wall.a.x}, ${wall.a.y}) 至 (${wall.b.x}, ${wall.b.y})`;
    const select=document.createElement('select');
    for(const [type,name] of Object.entries(materialNames)) select.add(new Option(name,type,type===wall.material,type===wall.material));
    select.addEventListener('change',()=>{
      try{
        const draft=JSON.parse(geometry.value);draft.walls[index].material=select.value as Material;
        geometry.value=JSON.stringify(draft,null,2);el('edit-status').textContent='';
      }catch{el('edit-status').textContent='请先修复 JSON 中的墙段数据。';}
    });
    label.append(select);div.append(label);
  });
  el('wall-editor').replaceChildren(div);el('edit-status').textContent='';edit.showModal();
});
el('edit-form').addEventListener('submit',event=>{
  event.preventDefault();
  const width=el<HTMLInputElement>('width').valueAsNumber,depth=el<HTMLInputElement>('depth').valueAsNumber,height=el<HTMLInputElement>('height').valueAsNumber;
  try{
    const draft=parseScene({...JSON.parse(el<HTMLTextAreaElement>('geometry').value),width:scene.width,depth:scene.depth,height});
    const sx=width/scene.width,sy=depth/scene.depth;
    draft.width=width;draft.depth=depth;
    draft.rooms=draft.rooms.map(r=>({...r,x:r.x*sx,y:r.y*sy,w:r.w*sx,h:r.h*sy}));
    draft.walls=draft.walls.map(w=>({...w,a:{x:w.a.x*sx,y:w.a.y*sy},b:{x:w.b.x*sx,y:w.b.y*sy}}));
    setScene(parseScene(draft),'已编辑户型');edit.close();
  }catch(error){el('edit-status').textContent=error instanceof Error?error.message:'无法保存户型。';}
});
const photoDialog=el<HTMLDialogElement>('photo-dialog');
const key=el<HTMLInputElement>('api-key'), generate=el<HTMLButtonElement>('generate');
let photos:string[]=[];
let pending:AbortController|undefined;
el('openPhoto').addEventListener('click',()=>photoDialog.showModal());
photoDialog.addEventListener('close',()=>{pending?.abort();key.value='';});
function renderPhotos(){
  el('thumbnails').replaceChildren(...photos.map((data,index)=>{
    const div=document.createElement('div');div.className='thumb';
    const img=document.createElement('img');img.src=data;img.alt='照片 '+(index+1);
    const remove=document.createElement('button');remove.type='button';remove.textContent='×';remove.setAttribute('aria-label','移除照片 '+(index+1));
    remove.addEventListener('click',()=>{photos.splice(index,1);renderPhotos();});
    div.append(img,remove);return div;
  }));
}
async function prepare(file:File){
  const url=URL.createObjectURL(file);
  try{
    const image=new Image();image.src=url;await image.decode();
    const scale=Math.min(1,1440/Math.max(image.naturalWidth,image.naturalHeight));
    const imageCanvas=document.createElement('canvas');
    imageCanvas.width=Math.max(1,Math.round(scale*image.naturalWidth));imageCanvas.height=Math.max(1,Math.round(scale*image.naturalHeight));
    const context=imageCanvas.getContext('2d');
    if(!context) throw new Error('浏览器不支持图像转换。');
    context.fillStyle='#fff';context.fillRect(0,0,imageCanvas.width,imageCanvas.height);
    context.drawImage(image,0,0,imageCanvas.width,imageCanvas.height);
    return imageCanvas.toDataURL('image/jpeg',.83);
  }finally{URL.revokeObjectURL(url);}
}
for(const id of ['camera','photos']) el<HTMLInputElement>(id).addEventListener('change',async event=>{
  const input=event.currentTarget as HTMLInputElement;
  const files=Array.from(input.files||[]);input.value='';
  el('photo-status').textContent='';
  for(const file of files){
    if(photos.length===6){el('photo-status').textContent='一次最多使用 6 张照片。';break;}
    try{
      if(file.size>30*1024*1024) throw new Error('图片须小于 30 MB。');
      const data=await prepare(file);
      if(photos.length<6) photos.push(data);
      renderPhotos();
    }catch(error){el('photo-status').textContent=`无法加载 ${file.name}。请使用可在浏览器打开的 JPG 或 PNG。`;}
  }
});
el('photo-form').addEventListener('submit',async event=>{
  event.preventDefault();
  if(pending)return;
  if(!photos.length){el('photo-status').textContent='请先拍摄或选择一张照片。';return;}
  pending=new AbortController();generate.disabled=true;
  el('photo-status').textContent='Kimi 正在辨认房间和墙线，通常需要几十秒。';
  try{
    const response=await fetch('/api/reconstruct',{
      method:'POST',signal:pending.signal,
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+key.value.trim()},
      body:JSON.stringify({photos,description:el<HTMLTextAreaElement>('description').value,region:el<HTMLSelectElement>('region').value})
    });
    const content=await response.json();
    if(!response.ok) throw new Error(content.error);
    setScene(parseScene(content.scene),'Kimi 照片草模');
    photos=[];renderPhotos();el('photo-status').textContent='';pending=undefined;
    photoDialog.close();
  }catch(error){el('photo-status').textContent=error instanceof Error&&error.name==='AbortError'?'已取消建模。':error instanceof Error?error.message:'建模请求失败。';}
  finally{generate.disabled=false;pending=undefined;}
});
new ResizeObserver(draw).observe(canvas);
render();
const adviceDialog=el<HTMLDialogElement>('advice-dialog'), adviceKey=el<HTMLInputElement>('advice-key');
const adviceText=el('advice-text'), adviceStatus=el('advice-status'), askKimi=el<HTMLButtonElement>('ask-kimi');
let adviceRequest:AbortController|undefined;
el('open-advice').addEventListener('click',()=>{
  adviceText.hidden=true;adviceText.textContent='';adviceStatus.textContent='';
  adviceDialog.showModal();
});
adviceDialog.addEventListener('close',()=>{adviceRequest?.abort();adviceKey.value='';});
el('advice-form').addEventListener('submit',async event=>{
  event.preventDefault();
  if(adviceRequest) return;
  adviceRequest=new AbortController();askKimi.disabled=true;adviceText.hidden=true;
  adviceStatus.textContent='Kimi 正在根据当前仿真比较组网方案。';
  try{
    const response=await fetch('/api/advise',{
      method:'POST',signal:adviceRequest.signal,
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+adviceKey.value.trim()},
      body:JSON.stringify({
        description:el<HTMLTextAreaElement>('needs').value,region:el<HTMLSelectElement>('advice-region').value,
        metrics:[band,target,...scores,Math.round(estimate(scene,main,relay,5,power))]
      })
    });
    const result=await response.json();
    if(!response.ok) throw new Error(result.error);
    adviceText.textContent=result.advice;adviceText.hidden=false;adviceStatus.textContent='';adviceKey.value='';
  }catch(error){
    adviceStatus.textContent=error instanceof Error&&error.name==='AbortError'?'已取消生成。':error instanceof Error?error.message:'生成建议失败。';
  }finally{adviceRequest=undefined;askKimi.disabled=false;}
});
