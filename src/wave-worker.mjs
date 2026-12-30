import { createWaveProcessor } from './wave.mjs';
const receiveWave=createWaveProcessor((value,transfer=[])=>self.postMessage(value,transfer));
self.onmessage=e=>receiveWave(e.data);
