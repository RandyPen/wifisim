import worker from './dist/server/index.js';

const server=Bun.serve({
  hostname:'127.0.0.1',
  port:Number(process.env.PORT||4173),
  maxRequestBodySize:8*1024*1024,
  fetch:worker.fetch,
});
console.log('WiFiSim '+server.url);
