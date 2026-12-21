"""Search sparse, multi-sector observations by matching independently detected events.

Scores are ranking statistics, not calibrated false-alarm probabilities.
"""
import json
import math
import sys
import numpy as np

def mad(x):
    return 1.4826 * np.median(np.abs(x - np.median(x))) if len(x) else 0.0

def remove_known(a, known):
    keep=np.ones(len(a),dtype=bool)
    for ep in known:
        p,e,d=float(ep["period"]),float(ep["epoch"]),float(ep["duration"])
        if p<=0 or d<=0: continue
        phase=np.abs((a[:,0]-e+p/2)%p-p/2)
        keep &= phase>max(d/24*1.5,.08)
    return a[keep]

def binned(sectors, width=.02, known=None):
    ts, ys, ws = [], [], []
    for sector in sectors:
        a = np.asarray(sector["points"], dtype=float)
        a = a[np.isfinite(a).all(axis=1)]
        a = remove_known(a,known or [])
        if len(a) < 30:
            continue
        a = a[np.argsort(a[:, 0])]
        t, y = a.T
        y = y / np.median(y) - 1
        k = np.floor((t - t[0]) / width).astype(int)
        starts = np.r_[0, np.flatnonzero(np.diff(k)) + 1, len(k)]
        bt = np.array([np.median(t[l:r]) for l,r in zip(starts[:-1],starts[1:])])
        by = np.array([np.median(y[l:r]) for l,r in zip(starts[:-1],starts[1:])])
        if len(by) < 10:
            continue
        # Estimate the scatter of neighbouring bins within a sector.
        close = np.diff(bt) < 2.5 * width
        noise = max(2e-6, mad(np.diff(by)[close]) / np.sqrt(2))
        ts.extend(bt); ys.extend(by); ws.extend(np.full(len(by), 1 / noise**2))
    if not ts:
        raise ValueError("Yeterli sektör ölçümü yok.")
    order = np.argsort(ts)
    return np.asarray(ts)[order], np.asarray(ys)[order], np.asarray(ws)[order]

def events(t, y, w, limit=80):
    # Evaluate boxes only where measurements exist, using prefix sums.
    wy = w*y
    sw, sy = np.r_[0,np.cumsum(w)], np.r_[0,np.cumsum(wy)]
    found = []
    for d in [.06,.12,.24,.48,.96]:
        left = np.searchsorted(t,t-d/2)
        right = np.searchsorted(t,t+d/2,side="right")
        weight = sw[right]-sw[left]
        depth = -(sy[right]-sy[left])/np.maximum(weight,1e-30)
        snr = depth*np.sqrt(np.maximum(weight,0))
        valid = (right-left >= 3) & (snr >= 5)
        for i in np.flatnonzero(valid):
            found.append((float(snr[i]),float(t[i]),d,float(depth[i])))
    found.sort(reverse=True)
    result=[]
    for snr,epoch,d,depth in found:
        if any(abs(epoch-e["epoch"]) < max(.4,(d+e["duration"])/2) for e in result):
            continue
        result.append(dict(epoch=epoch,duration=d,depth=depth,snr=snr))
        if len(result)>=limit: break
    return result

def search(req):
    lo=max(2.,float(req.get("minPeriod",10)))
    hi=min(300.,float(req.get("maxPeriod",300)))
    if not lo<hi: raise ValueError("Geçersiz periyot aralığı.")
    t,y,w=binned(req["sectors"],known=req.get("known",[]))
    ev=events(t,y,w)
    span=float(t[-1]-t[0])
    seeds=[]
    for i,a in enumerate(ev):
        for b in ev[i+1:]:
            delta=abs(a["epoch"]-b["epoch"])
            if delta<lo: continue
            for k in range(max(1,math.ceil(delta/hi)), min(100,math.floor(delta/lo))+1):
                p=delta/k
                seeds.append((min(a["snr"],b["snr"]),p,a["epoch"],(a["duration"]+b["duration"])/2))
    seeds.sort(reverse=True)
    unique=[]
    # Deduplicate ephemerides by their drift across the observed baseline.
    for strength,p,epoch,d in seeds:
        if any(abs(p/q-1)*span < .04 and abs((epoch-e+p/2)%p-p/2)<.08 for _,q,e,_ in unique):
            continue
        unique.append((strength,p,epoch,d))
        if len(unique)>=1000: break
    def score(p,epoch,d):
        phase=np.abs((t-epoch+p/2)%p-p/2)
        best=None
        for duration in sorted(set([max(.06,d*.75),d,min(1.2,d*1.5)])):
            mask=phase<=duration/2
            weight=float(w[mask].sum())
            if weight<=0: continue
            depth=float(-(w[mask]*y[mask]).sum()/weight)
            if depth<=0: continue
            snr=depth*math.sqrt(weight)
            cycles=np.rint((t[mask]-epoch)/p).astype(int)
            _,inverse=np.unique(cycles,return_inverse=True)
            cw=np.bincount(inverse,weights=w[mask])
            cy=np.bincount(inverse,weights=-w[mask]*y[mask])
            count=np.bincount(inverse)
            support=int(np.sum((count>=3)&(cy/np.sqrt(cw)>=3)))
            if support<2: continue
            candidate=dict(period=float(p),epoch=float(epoch),duration=float(duration*24),
                           depth=depth,snr=snr,events=int(support))
            if best is None or snr>best["snr"]: best=candidate
        return best
    ranked=[]
    for _,p,epoch,d in unique:
        best=score(p,epoch,d)
        if best: ranked.append(best)
    ranked.sort(key=lambda r:(r["snr"],r["events"]),reverse=True)
    # Refine the strongest aliases on the time scale of a transit.
    refined=[]
    for r in ranked[:12]:
        p,e,d=r["period"],r["epoch"],r["duration"]/24
        width=min(p*.002, d*p/max(span,p)*.8)
        best=r
        for dp in np.linspace(-width,width,7):
            for de in np.linspace(-d*.3,d*.3,5):
                if not lo<=p+dp<=hi: continue
                candidate=score(p+dp,e+de,d)
                if candidate and candidate["snr"]>best["snr"]: best=candidate
        refined.append(best)
    ranked=refined+ranked[12:]
    ranked.sort(key=lambda r:(r["snr"],r["events"]),reverse=True)
    alternatives=[]
    for r in ranked:
        if any(abs(r["period"]/a["period"]-1)*span < .08 for a in alternatives): continue
        alternatives.append(r)
        if len(alternatives)==8: break
    return dict(found=alternatives[0] if alternatives else None,alternatives=alternatives,
                events=ev,span=span,binDays=.02,seedsTested=len(unique),
                method="Sector-binned event-pair search; two-event minimum; uncalibrated SNR")

if __name__=="__main__":
    try:
        print(json.dumps(search(json.load(sys.stdin)),allow_nan=False,separators=(",",":")))
    except Exception as exc:
        print(json.dumps({"error":str(exc)}));sys.exit(1)
