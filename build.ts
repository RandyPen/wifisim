for(const [entry,out,name] of [['src.ts','dist/client','app.js'],['worker.ts','dist/server','index.js']]){
  const result=await Bun.build({entrypoints:[entry],outdir:out,naming:name,target:entry==='src.ts'?'browser':'browser'});
  if(!result.success) throw new Error(result.logs.join('\n'));
}
