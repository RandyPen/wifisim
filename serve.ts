import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import worker from './dist/server/index.js';

const python=process.env.WIFISIM_SOLVER_PYTHON;
let solving=false;
const error=(message:string,status:number)=>Response.json({error:message},{status});

async function solveLocally(request:Request,executable:string){
  if(solving) return error('已有一个本机求解正在运行。',409);
  solving=true;
  let folder:string|undefined;
  try{
    const body=(await request.json()) as {solver?:unknown,scene?:{format?:string,sceneId?:string}}|null;
    if(!body||!['radio-map','paths'].includes(String(body.solver))||body.scene?.format!=='wifisim-sionna-v1'||
        !/^[a-f0-9]{8}$/.test(body.scene.sceneId??'')) return error('场景包或计算算法无效。',400);
    folder=await mkdtemp(join(tmpdir(),'wifisim-solver-'));
    const input=join(folder,'scene.json'),output=join(folder,'result.json');
    await Bun.write(input,JSON.stringify(body.scene));
    const script=new URL('./run_sionna.py',import.meta.url);
    const child=Bun.spawn([executable,'-B',decodeURIComponent(script.pathname),input,
      '--grid-solver',String(body.solver),'--step','0.5','--samples','120000','--threads','4','--out',join(folder,'result.csv'),'--json',output],
      {stdout:'ignore',stderr:'pipe',signal:AbortSignal.any([request.signal,AbortSignal.timeout(120_000)])});
    const [status,stderr]=await Promise.all([child.exited,new Response(child.stderr).text()]);
    if(status!==0){
      console.error('Sionna RT:',stderr.trim());
      return error('本机求解未完成。请在终端查看 Sionna RT 输出。',422);
    }
    const result=await Bun.file(output).text();
    return new Response(result,{headers:{'Content-Type':'application/json'}});
  }catch(problem){
    console.error('WiFiSim local solver:',problem instanceof Error?problem.message:String(problem));
    return error('无法运行本机求解。请检查终端和 Python 路径。',500);
  }finally{
    try{if(folder) await rm(folder,{recursive:true,force:true});}
    finally{solving=false;}
  }
}

const server=Bun.serve({hostname:'127.0.0.1',port:Number(process.env.PORT||4173),idleTimeout:120,maxRequestBodySize:8*1024*1024,
  fetch(request,localServer){
    const url=new URL(request.url);
    if(python&&url.origin===localServer.url.origin){
      if(url.pathname==='/api/local-solver'&&request.method==='GET') return Response.json({available:true});
      if(url.pathname==='/api/local-solver'&&request.method==='POST'){
        if(request.headers.get('Origin')!==url.origin||!request.headers.get('Content-Type')?.startsWith('application/json')){
          return error('请从本机 WiFiSim 页面运行求解。',403);
        }
        localServer.timeout(request,0);
        return solveLocally(request,python);
      }
    }
    return worker.fetch(request);
  }
});
console.log('WiFiSim '+server.url);
