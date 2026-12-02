import {currentLocale,t} from './i18n';
import type {slabExperimentWith} from './slab-fdtd';

const lab=document.querySelector<HTMLDetailsElement>('#wave-lab')!;
const plot=lab.querySelector<HTMLCanvasElement>('#wave-plot')!;
const status=lab.querySelector<HTMLElement>('#wave-result')!;
const inputs=[...lab.querySelectorAll<HTMLSelectElement>('[data-wave-input]')];
const frequencyPicker=lab.querySelector<HTMLSelectElement>('#wave-frequency')!;
type WaveResult=ReturnType<typeof slabExperimentWith>;
let result:WaveResult|undefined;
let worker:Worker|undefined;
let requestId=0;
let running=false;
const parameters=()=>inputs.map(input=>Number(input.value));

function draw(){
  if(!result||!lab.open) return;
  const context=plot.getContext('2d');
  if(!context) throw new Error(t("当前浏览器无法绘制电场图。"));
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
  result=undefined;
  plot.hidden=true;
  running=true;
  status.textContent=t("正在浏览器中运行 WASM 求解器。");
  try{
    if(!worker){
      worker=new Worker('/wave-worker.js',{type:'module'});
      worker.addEventListener('message',({data}:MessageEvent<{id:number,result:WaveResult}|{id:number,error:string}>)=>{
        if(data.id!==requestId) return;
        running=false;
        if('error' in data){
          status.textContent=t("WASM 求解失败。 {0}", data.error);
          return;
        }
        result=data.result;
        refreshWaveLanguage();
        plot.hidden=false;
        draw();
      });
      worker.addEventListener('error',event=>{
        worker?.terminate();
        worker=undefined;
        running=false;
        status.textContent=t("无法启动 WASM 求解器。 {0}", event.message);
      });
    }
    worker.postMessage({id:++requestId,parameters:parameters(),locale:currentLocale()});
  }catch(error){
    running=false;
    status.textContent=t("无法启动 WASM 求解器。 {0}", error instanceof Error?error.message:String(error));
  }
}

export function refreshWaveLanguage(){
  const channel=frequencyPicker.querySelector<HTMLOptionElement>('[data-current-channel]');
  if(channel) channel.textContent=t("{0} GHz · 当前路由信道", (Number(channel.value)/1000).toFixed(3));
  if(running) status.textContent=t("正在浏览器中运行 WASM 求解器。");
  if(result){
    const {transmission,reference,dx}=result;
    status.textContent=t("浏览器 WASM · 透射功率 {0}% · 解析解 {1}% · 相差 {2} 个百分点 · 网格 {3} mm", (transmission*100).toFixed(2), (reference*100).toFixed(2), (Math.abs(transmission-reference)*100).toFixed(2), (dx*1000).toFixed(2));
  }
}

export function openWaveLab(){
  lab.open=true;
  lab.scrollIntoView({block:'start'});
  lab.querySelector('summary')?.focus({preventScroll:true});
}

export function useWaveFrequency(frequencyMHz:number){
  const value=String(frequencyMHz);
  frequencyPicker.querySelector('[data-current-channel]')?.remove();
  if(!Array.from(frequencyPicker.options).some(option=>option.value===value)){
    const option=new Option(t("{0} GHz · 当前路由信道", (frequencyMHz/1000).toFixed(3)),value);
    option.dataset.currentChannel='';
    frequencyPicker.add(option);
  }
  frequencyPicker.value=value;
  solve();
}

lab.addEventListener('toggle',()=>{if(lab.open&&!result) solve();});
for(const input of inputs) input.addEventListener('change',solve);
new ResizeObserver(draw).observe(plot);
