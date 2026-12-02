import html from './dist/client/index.html' with { type: 'text' };
import englishHtml from './dist/client/en.html' with { type: 'text' };
import css from './style.css' with { type: 'text' };
import js from './dist/client/app.js' with { type: 'text' };
import benchmark from './benchmark_public.py' with { type: 'text' };
import slabSource from './slab-fdtd.ts' with { type: 'text' };
import wasmSource from './slab-fdtd-wasm.rs' with { type: 'text' };
import waveWorker from './dist/client/wave-worker.js' with { type: 'text' };
import coverageWorker from './dist/client/coverage-worker.js' with { type: 'text' };
import wasmBase64 from './dist/server/slab-fdtd.wasm.base64' with { type: 'text' };
import {kimiRequest} from './server';

const wasmBinary=Uint8Array.from(atob(wasmBase64),character=>character.charCodeAt(0));

export default {
  fetch(request:Request){
    const path=new URL(request.url).pathname;
    if(path==='/api/reconstruct'||path==='/api/advise'){
      return kimiRequest(request,path==='/api/reconstruct'?'reconstruct':'advise');
    }
    if(request.method!=='GET'&&request.method!=='HEAD') return new Response('Method not allowed',{status:405,headers:{Allow:'GET, HEAD'}});
    if(path==='/slab-fdtd.wasm'){
      return new Response(request.method==='HEAD'?null:wasmBinary,{headers:{'Content-Type':'application/wasm','X-Content-Type-Options':'nosniff'}});
    }
    const assets:Record<string,[string,string]>={'/':[html,'text/html'],'/en':[englishHtml,'text/html'],'/en/':[englishHtml,'text/html'],
      '/style.css':[css,'text/css'],'/app.js':[js,'text/javascript'],'/wave-worker.js':[waveWorker,'text/javascript'],
      '/coverage-worker.js':[coverageWorker,'text/javascript'],'/benchmark_public.py':[benchmark,'text/plain'],
      '/slab-fdtd.ts':[slabSource,'text/plain'],'/slab-fdtd-wasm.rs':[wasmSource,'text/plain']};
    if(!Object.hasOwn(assets,path)) return new Response('Not found',{status:404});
    const [body,type]=assets[path];
    return new Response(request.method==='HEAD'?null:body,{headers:{'Content-Type':type+'; charset=utf-8','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});
  }
};
