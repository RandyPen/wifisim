import {localizeHtml} from './localize-html';

const markup=await Bun.file('index.html').text();
await Bun.write('dist/client/index.html',localizeHtml(markup,'zh-Hans'));
await Bun.write('dist/client/en.html',localizeHtml(markup,'en'));
for(const file of ['style.css','slab-fdtd.wasm','benchmark_public.py','slab-fdtd.ts','slab-fdtd-wasm.rs']){
  await Bun.write(`dist/client/${file}`,Bun.file(file));
}
const wasm=Buffer.from(await Bun.file('slab-fdtd.wasm').arrayBuffer());
await Bun.write('dist/server/slab-fdtd.wasm.base64',wasm.toString('base64'));
for(const [entry,out,name] of [['src.ts','dist/client','app.js'],['wave-worker.ts','dist/client','wave-worker.js'],['coverage-worker.ts','dist/client','coverage-worker.js'],['worker.ts','dist/server','index.js']]){
  const result=await Bun.build({entrypoints:[entry],outdir:out,naming:name,target:'browser'});
  if(!result.success) throw new Error(result.logs.join('\n'));
}
