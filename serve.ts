import worker from './dist/server/index.js';
const server=Bun.serve({hostname:'127.0.0.1',port:Number(process.env.PORT||4173),idleTimeout:120,fetch:worker.fetch});
console.log('WiFiSim '+server.url);
