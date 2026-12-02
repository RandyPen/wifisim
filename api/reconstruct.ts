import {kimiRequest} from '../server';

export default {
  fetch(request:Request){return kimiRequest(request,'reconstruct');}
};
