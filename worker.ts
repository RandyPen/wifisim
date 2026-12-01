import html from './index.html' with { type: 'text' };
import css from './style.css' with { type: 'text' };
import js from './dist/client/app.js' with { type: 'text' };
import runner from './run_sionna.py' with { type: 'text' };
import benchmark from './benchmark_public.py' with { type: 'text' };
import slabSource from './slab-fdtd.ts' with { type: 'text' };
import {kimiRequest} from './server';

export default {
  fetch(request:Request){
    const path=new URL(request.url).pathname;
    if(path==='/api/reconstruct'||path==='/api/advise'){
      if(request.method!=='POST') return new Response('Method not allowed',{status:405,headers:{Allow:'POST'}});
      return kimiRequest(request,path==='/api/reconstruct'?'reconstruct':'advise');
    }
    if(request.method!=='GET'&&request.method!=='HEAD') return new Response('Method not allowed',{status:405,headers:{Allow:'GET, HEAD'}});
    const assets:Record<string,[string,string]>={'/':[html,'text/html'],'/style.css':[css,'text/css'],'/app.js':[js,'text/javascript'],'/run_sionna.py':[runner,'text/plain'],'/benchmark_public.py':[benchmark,'text/plain'],'/slab-fdtd.ts':[slabSource,'text/plain']};
    if(!Object.hasOwn(assets,path)) return new Response('Not found',{status:404});
    const [body,type]=assets[path];
    return new Response(request.method==='HEAD'?null:body,{headers:{'Content-Type':type+'; charset=utf-8','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});
  }
};
