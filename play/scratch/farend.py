# Bounded check for the 4 December round: how much of each curve's fall is information leaving through the far (right) end?
import sys, numpy as np
sys.argv = ['ref5.py', sys.argv[1]]
import importlib.util
spec = importlib.util.spec_from_file_location('ref5', 'ref5.py'); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
for u, v in [(0.5, 0.5), (0.25, 0.5), (0.75, 0.75), (0.0, 0.5), (-0.5, 0.5), (0.5, 1.0)]:
    m.XR = 900; s0, s1, D = m.curve(u, v)
    m.XR = 100000; _, _, E = m.curve(u, v)
    gap = E - D; i = int(np.argmax(gap))
    first = next((s0 + k for k in range(len(gap)) if gap[k] > 1e-9), None)
    print(f'a={sys.argv[1]} u={u} v={v}: largest shortfall from the far end {gap.max():.3e} at level {s0+i} (curve there {D[i]:.3e}); first level with any shortfall {first}; rises with/without far end {int((np.diff(D)>1e-12).sum())}/{int((np.diff(E)>1e-12).sum())}')
