export const median = a => {
  if(!a.length) return NaN;
  const s=[...a].sort((x,y)=>x-y), n=s.length;
  return n%2?s[(n-1)/2]:(s[n/2-1]+s[n/2])/2;
};
export function prepare(raw) {
  const p=raw.filter(v=>Array.isArray(v)&&Number.isFinite(v[0])&&Number.isFinite(v[1])&&v[1]>0).sort((a,b)=>a[0]-b[0]);
  if(p.length<20) throw Error('En az 20 geçerli zaman ve akı ölçümü gerekli.');
  const origin=p[0][0], span=p.at(-1)[0]-origin;
  if(span<=0) throw Error('Zaman aralığı sıfır olamaz.');
  const step=Math.max(0.5,span/600), groups=new Map();
  for(const [t,f] of p) {
    const k=Math.floor((t-origin)/step);
    if(!groups.has(k)) groups.set(k,[]);
    groups.get(k).push(f);
  }
  const keys=[...groups.keys()], med=new Map(keys.map(k=>[k,median(groups.get(k))]));
  const smooth=new Map(keys.map(k=>[k,median(keys.filter(j=>Math.abs(j-k)<=4).map(j=>med.get(j)))]));
  return p.map(([t,f])=>{
    const x=(t-origin)/step-0.5, k=Math.floor(x), a=smooth.get(k)??smooth.get(k+1)??median([f]), b=smooth.get(k+1)??a;
    return [t,f/(a+(b-a)*(x-k))];
  });
}
export function fold(t,period,epoch) {
  return ((t-epoch+period/2)%period+period)%period-period/2;
}
export function parseLightCurve(text) {
  const lines=text.replace(/^\uFEFF/,'').trim().split(/\r?\n/).filter(l=>l.trim()&&!l.trim().startsWith('#'));
  const split=l=>l.trim().split(/[,;\t ]+/).map(s=>s.replace(/^"|"$/g,''));
  const first=split(lines[0]||''), lower=first.map(x=>x.toLowerCase());
  const ti=lower.findIndex(x=>['time','t','bkjd','btjd','jd','bjd'].includes(x));
  const fi=lower.findIndex(x=>['flux','pdcsap_flux','sap_flux','brightness','akı'].includes(x));
  const start=ti>=0&&fi>=0?1:0, a=ti>=0&&fi>=0?ti:0, b=ti>=0&&fi>=0?fi:1;
  const points=lines.slice(start).map(split).map(v=>[Number(v[a]),Number(v[b])]).filter(v=>v.every(Number.isFinite));
  if(points.length<20) throw Error('CSV en az 20 ölçüm ve time, flux sütunları içermeli.');
  if(points.length>100000) throw Error('En fazla 100.000 ölçüm yüklenebilir.');
  return points;
}
// A coarse, circular box search. Scores are screening heuristics, not false-alarm probabilities.
export function searchTransits(points, options={}) {
  const p=points, t0=p[0][0], span=p.at(-1)[0]-t0;
  const min=Math.max(0.3,Number(options.minPeriod)||0.5);
  const max=Math.min(span/2.5,Number(options.maxPeriod)||20);
  if(max<=min) throw Error('Tarama için daha uzun bir zaman aralığı gerekli.');
  const n=p.length, mean=p.reduce((s,v)=>s+v[1],0)/n;
  const center=median(p.map(v=>v[1]));
  const noise=Math.max(1e-8,1.4826*median(p.map(v=>Math.abs(v[1]-center))));
  let best=null;
  const steps=1200, low=1/max, high=1/min, delta=(high-low)/steps;
  function evaluate(freq,fine=false) {
    if(freq<low||freq>high)return null;
    const period=1/freq, bins=fine?240:80;
    const sums=new Float64Array(bins), counts=new Uint32Array(bins);
    for(const [t,f] of p) {
      const k=Math.floor((((t-t0)/period)%1+1)%1*bins)%bins;
      sums[k]+=f;counts[k]++;
    }
    let local=null;
    for(const width of (fine?[1,2,3,4,6,9,13,21]:[1,2,4,7])) {
      let sum=0,count=0;
      for(let k=0;k<width;k++){sum+=sums[k];count+=counts[k];}
      for(let k=0;k<bins;k++) {
        if(count>=5&&n-count>=5) {
          const depth=(n*mean-sum)/(n-count)-sum/count;
          const snr=depth/(noise*Math.sqrt(1/count+1/(n-count)));
          if(depth>0&&(!local||snr>local.snr)) {
            const epoch=t0+((k+width/2)/bins)*period;
            local={period,epoch,depth:depth/mean,snr,duration:width/bins*period*24,count};
          }
        }
        const next=(k+width)%bins;
        sum+=sums[next]-sums[k];count+=counts[next]-counts[k];
      }
    }
    return local;
  }
  const coarse=[];
  for(let j=0;j<=steps;j++){
    const candidate=evaluate(low+j*delta);
    if(candidate)coarse.push(candidate);
  }
  coarse.sort((a,b)=>b.snr-a.snr);
  const seeds=[];
  for(const c of coarse){
    const f=1/c.period;
    if(seeds.every(s=>Math.abs(s-f)>2*delta))seeds.push(f);
    if(seeds.length===12)break;
  }
  const trial=[...seeds];
  for(const f of seeds.slice(0,5))for(const factor of [.5,2,1/3,3])trial.push(f*factor);
  for(const f of trial){
    let centerFreq=f,localBest=null;
    for(let round=0;round<3;round++){
      const radius=delta/Math.pow(12,round);
      for(let k=-12;k<=12;k++){
        const candidate=evaluate(centerFreq+radius*k/12,true);
        if(candidate&&(!localBest||candidate.snr>localBest.snr))localBest=candidate;
      }
      if(localBest)centerFreq=1/localBest.period;
    }
    if(localBest&&(!best||localBest.snr>best.snr))best=localBest;
  }
  if(!best) throw Error('Uygun geçiş sinyali bulunamadı.');
  return best;
}
