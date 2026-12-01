import {slabExperiment} from './slab-fdtd';

const lab=document.querySelector<HTMLDetailsElement>('#wave-lab')!;
const plot=lab.querySelector<HTMLCanvasElement>('#wave-plot')!;
const status=lab.querySelector<HTMLElement>('#wave-result')!;
const inputs=[...lab.querySelectorAll('select')];
let result:ReturnType<typeof slabExperiment>|undefined;

function draw(){
  if(!result||!lab.open) return;
  const context=plot.getContext('2d');
  if(!context) throw new Error('当前浏览器无法绘制电场图。');
  const {width,height}=plot.getBoundingClientRect();
  if(width<80||height<80) return;
  const dpi=Math.min(devicePixelRatio||1,2);
  plot.width=Math.round(width*dpi);plot.height=Math.round(height*dpi);
  context.scale(dpi,dpi);
  const {normalized,reference,slabStart,slabEnd,dx}=result;
  const top=16,bottom=height-29,left=37,right=width-17;
  const peak=Math.max(1.25,...normalized)*1.08;
  const x=(i:number)=>left+(right-left)*i/(normalized.length-1);
  const y=(v:number)=>bottom-(bottom-top)*v/peak;
  const line=(x1:number,y1:number,x2:number,y2:number)=>{
    context.beginPath();context.moveTo(x1,y1);context.lineTo(x2,y2);context.stroke();
  };
  context.fillStyle='#e2edf5';context.fillRect(x(slabStart-.5),top,x(slabEnd)-x(slabStart),bottom-top);
  context.font='11px system-ui';context.fillStyle='#4f6477';
  context.strokeStyle='#d5e3ec';
  for(const value of [0,.5,1,1.5,2]){
    if(value>peak) break;
    line(left,y(value),right,y(value));
    context.fillText(String(value),7,y(value)+4);
  }
  context.strokeStyle='#4b667a';context.setLineDash([5,4]);
  line(x(slabEnd),y(Math.sqrt(reference)),right,y(Math.sqrt(reference)));
  context.setLineDash([]);context.strokeStyle='#1566c8';context.lineWidth=2;
  context.beginPath();
  normalized.forEach((value,i)=>i?context.lineTo(x(i),y(value)):context.moveTo(x(i),y(value)));
  context.stroke();
  context.fillText('0 m',left,bottom+18);
  context.textAlign='right';context.fillText(`${((normalized.length-1)*dx).toFixed(2)} m`,right,bottom+18);
}

function solve(){
  const [frequency,epsilon,thickness,resolution]=inputs.map(input=>Number(input.value));
  result=slabExperiment(frequency,epsilon,thickness,resolution);
  const {transmission,reference,dx}=result;
  status.textContent=`FDTD 透射功率 ${(transmission*100).toFixed(2)}% · 解析解 ${(reference*100).toFixed(2)}% · 相差 ${(Math.abs(transmission-reference)*100).toFixed(2)} 个百分点 · 网格 ${(dx*1000).toFixed(2)} mm`;
  draw();
}

lab.addEventListener('toggle',()=>{if(lab.open&&!result) solve();});
for(const input of inputs) input.addEventListener('change',solve);
new ResizeObserver(draw).observe(plot);
