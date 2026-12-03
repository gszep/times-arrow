# Owner reference (f64, numpy) for the combined page: the system's information on a moving observer's "now".
# Region R = {(x,t): c + floor(v t) <= x <= c + XR - t}; slice level s of f = t - u (x - c): links p->q with f(p) < s <= f(q), tail p in R.
import numpy as np, json, sys, math
n, T, A, hw, XR, R, STEPS = 2048, 768, 4.0, 12, 900, 52, 400
a = eval(sys.argv[1]) if len(sys.argv) > 1 else 1/64
c = n//2; centres = (c-20, c+40)
def phi(d):
    d = np.asarray(d, dtype=float); small = np.abs(d) < 1e-2
    return np.where(small, d*d/2 - d**3/6 + d**4/12 - d**5/20, (1+d)*np.log1p(d) - d)
x = np.arange(n)
blob = sum(np.where(np.abs(x-xc) < hw, A*np.cos(np.pi*(x-xc)/(2*hw))**2, 0.0) for xc in centres)
r = np.zeros((T+1, n)); l = np.zeros((T+1, n)); r[0] = blob; l[0] = blob
for t in range(T):
    rin, lin = np.roll(r[t], 1), np.roll(l[t], -1)
    r[t+1] = (1-a)*rin + a*lin; l[t+1] = a*rin + (1-a)*lin
nz = []
for P in (phi(r[:T]), phi(l[:T])):
    tt, xx = np.nonzero(P); nz.append((tt.astype(float), xx.astype(float), P[tt, xx]))
def curve(u, v):
    au = abs(u); s0 = math.ceil(R*au)+1; s1 = math.floor((T-1)*(1-au) - R*au)
    if v is not None: s1 = min(s1, STEPS)
    D = np.zeros(s1-s0+1)
    for side, (tt, xx, p) in enumerate(nz):
        d = 1 - 2*side
        if v is not None:
            m = (xx >= c + np.floor(v*tt)) & (xx <= c + XR - tt); tt, xx, p = tt[m], xx[m], p[m]
        fp = tt - u*(xx-c); fq = tt + 1 - u*(xx+d-c); s = np.floor(fp) + 1
        for k in (0, 1):
            sk = s + k; ok = (sk <= fq) & (sk >= s0) & (sk <= s1)
            D += np.bincount((sk[ok]-s0).astype(int), weights=p[ok], minlength=len(D))
    return s0, s1, D
def stats(u, v):
    s0, s1, D = curve(u, v); inc = np.diff(D); pos = inc[inc > 1e-12]
    return dict(s0=s0, s1=s1, first=float(D[0]), last=float(D[-1]), max=float(D.max()), rises=int(len(pos)), largest=float(inc.max()) if len(inc) else 0.0,
                total=float(pos.sum()), smallest_pos=float(pos.min()) if len(pos) else None, near=int(((inc > 1e-14) & (inc <= 1e-12)).sum()),
                D100=float(D[100-s0]) if s0 <= 100 <= s1 else None)
if __name__ == '__main__':
    us = [round(-0.75 + 0.05*i, 2) for i in range(31)]; vs = [round(0.05*i, 2) for i in range(31)]
    grid = {f'{u}|{v}': stats(u, v) for u in us for v in vs}
    whole = {str(u): stats(u, None) for u in us}
    json.dump(dict(a=a, grid=grid, whole=whole), open(f'ref5-{sys.argv[1].replace("/", "_") if len(sys.argv) > 1 else "1_64"}.json', 'w'))
    bad = [(k, g['rises'], g['largest']) for k, g in grid.items() if float(k.split('|')[1]) >= 1 and g['rises']]
    print('a', a, 'sealed (v>=1) combos with a rise:', bad[:5], len(bad), 'of', 31*11)
    print('whole-gas curves with a rise:', [(k, g['rises']) for k, g in whole.items() if g['rises']])
    print('largest increment over all sealed combos:', max(g['largest'] for k, g in grid.items() if float(k.split('|')[1]) >= 1))
    print('open (v<1) combos without any rise:', [k for k, g in grid.items() if float(k.split('|')[1]) < 1 and g['rises'] == 0][:40])
    print('empty system (max D == 0):', [k for k, g in grid.items() if g['max'] == 0][:60])
    print('fragile: combos with increments in (1e-14, 1e-12]:', sum(1 for g in grid.values() if g['near']), ' smallest counted rise overall:', min(g['smallest_pos'] for g in grid.values() if g['smallest_pos']))
    for k in ['0.0|0.0', '0.0|0.5', '0.0|0.95', '0.0|1.0', '0.5|0.5', '0.5|0.0', '-0.5|0.5', '0.75|0.75', '0.75|1.0', '-0.75|0.25', '0.25|0.9', '0.5|1.25']:
        print(k, grid[k])
    for k in ['0.0', '0.25', '0.5', '0.75', '-0.75']: print('whole', k, whole[k]['D100'], whole[k]['rises'])
