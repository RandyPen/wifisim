import {t} from './i18n';
import type {EvaluationRow,MetricKey} from './validation';

export const metricNames:Record<MetricKey,string>={
  baseline:t("路径损耗模型"),corrected:t("校准后路径损耗模型"),ray:t("对照模型"),rayCorrected:t("校准后对照模型")
};
export const modelColors:Record<MetricKey,string>={
  baseline:'#6f879b',corrected:'#196bd0',ray:'#a74927',rayCorrected:'#ce5e31'
};
export function chart(canvas:HTMLCanvasElement,rows:EvaluationRow[],keys:MetricKey[]){
  const prefs=canvas.getBoundingClientRect(),w=prefs.width,h=prefs.height,ratio=Math.min(devicePixelRatio||1,2);
  if(w<110||h<100) return;
  const ctx=canvas.getContext('2d');
  if(!ctx) return;
  canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);
  ctx.scale(ratio,ratio);
  if(!rows.length) return;
  const range=rows.flatMap(row=>[row.measured,...keys.map(key=>row[key]??row.measured)]);
  const scaleMin=Math.floor((Math.min(...range)-1)/10)*10,scaleMax=Math.ceil((Math.max(...range)+1)/10)*10;
  const a=49,b=w-15,c=18,d=h-46;
  const x=(v:number)=>a+(b-a)*(v-scaleMin)/(scaleMax-scaleMin);
  const y=(v:number)=>d-(d-c)*(v-scaleMin)/(scaleMax-scaleMin);
  const drawLine=(x0:number,y0:number,x1:number,y1:number,color:string)=>{
    ctx.beginPath();ctx.moveTo(x0,y0);ctx.lineTo(x1,y1);ctx.strokeStyle=color;ctx.stroke();
  };
  ctx.font='11px system-ui';ctx.fillStyle='#486273';
  const tick=scaleMax-scaleMin>80?20:10;
  for(let v=scaleMin;v<=scaleMax;v+=tick){
    drawLine(x(v),c,x(v),d,'#e2edf4');drawLine(a,y(v),b,y(v),'#e2edf4');
    ctx.textAlign='center';ctx.fillText(String(v),x(v),d+15);
    ctx.textAlign='right';ctx.fillText(String(v),a-6,y(v)+3);
  }
  ctx.setLineDash([4,4]);drawLine(x(scaleMin),y(scaleMin),x(scaleMax),y(scaleMax),'#7892a2');ctx.setLineDash([]);
  ctx.textAlign='center';ctx.fillText(t("参考 RSSI / dBm"),(a+b)/2,h-9);
  ctx.save();ctx.translate(12,(c+d)/2);ctx.rotate(-Math.PI/2);ctx.fillText(t("预测 RSSI / dBm"),0,0);ctx.restore();
  for(const key of keys){
    ctx.fillStyle=modelColors[key];
    for(const row of rows){
      const result=row[key];
      if(result===undefined) continue;
      ctx.beginPath();ctx.arc(x(row.measured),y(result),key==='rayCorrected'?4:3,0,2*Math.PI);ctx.fill();
    }
  }
}
