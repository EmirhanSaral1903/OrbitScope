import importlib.util
from pathlib import Path
import unittest
import numpy as np

spec=importlib.util.spec_from_file_location("long_search",Path(__file__).resolve().parents[1]/"long-search.py")
module=importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

class LongSearchTests(unittest.TestCase):
    def test_known_mask(self):
        a=np.array([[0,1],[.2,1],[1,1],[2,1]],dtype=float)
        masked=module.remove_known(a,[dict(period=2,epoch=0,duration=2)])
        self.assertEqual(len(masked),2)
    def test_sparse_recovery(self):
        rng=np.random.default_rng(5)
        period,epoch,duration=83.2,11.3,.24
        sectors=[]
        for start in [0,75,160,240,330,410,490]:
            t=np.arange(start,start+22,.02)
            phase=np.abs((t-epoch+period/2)%period-period/2)
            y=1+rng.normal(0,.00025,len(t))-.01*(phase<duration/2)
            sectors.append(dict(points=np.column_stack((t,y)).tolist()))
        result=module.search(dict(sectors=sectors,minPeriod=10,maxPeriod=150))
        self.assertIsNotNone(result["found"])
        self.assertAlmostEqual(result["found"]["period"],period,delta=.15)

if __name__=="__main__":unittest.main()
