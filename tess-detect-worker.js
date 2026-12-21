import {parentPort} from 'node:worker_threads';
import {readFile,writeFile} from 'node:fs/promises';
import {prepare,searchTransits} from './public/science.js';
import {diagnostics} from './science3.js';
parentPort.on('message',async row=>{
  try{
    if(!/^\.cache\/tess-benchmark\/\d+-s\d+\.json$/.test(row.cache)||!/^\d+$/.test(row.tid)||!Number.isInteger(row.sector))throw Error('Geçersiz kayıt');
    const file='.cache/tess-benchmark/'+row.tid+'-s'+row.sector+'-detection-v1.json';
    let result;
    try{result=JSON.parse(await readFile(file,'utf8'));}catch{
      const points=prepare(JSON.parse(await readFile(row.cache,'utf8')).points);
      const stride=Math.max(1,Math.ceil(points.length/5000));
      const found=searchTransits(points.filter((_,i)=>i%stride===0),{minPeriod:.5,maxPeriod:20});
      result={found,diagnostic:diagnostics(points,found),span:points.at(-1)[0]-points[0][0]};
      await writeFile(file,JSON.stringify(result));
    }
    parentPort.postMessage({result});
  }catch(e){parentPort.postMessage({error:e.message});}
});
