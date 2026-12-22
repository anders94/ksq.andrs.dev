"""Makes the photos agree: finds the same details in every two photos of a wall, and moves all the cameras together,
and the real depth of each stretch of wall, until they fall on the same spot."""
import concurrent.futures as cf, itertools, json, math, os
import cv2, numpy as np, shapely
import photos_align

PX, STRETCH = 20, 8   # pixels a metre when matching; metres of wall that share one depth
SHARED = None

def details(im, ok):
    g = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY); g = cv2.createCLAHE(3, (8, 8)).apply(g); m = cv2.erode(ok.astype(np.uint8), np.ones((9, 9), np.uint8))
    if m.sum() < 400: return None
    k, d = cv2.SIFT_create(2500, contrastThreshold=.02).detectAndCompute(g, m)
    if d is None or len(k) < 12: return None
    d = np.sqrt(d / np.maximum(d.sum(1, keepdims=True), 1e-6)); return np.array([p.pt for p in k]), np.array([p.angle for p in k]), np.array([p.size for p in k]), d.astype(np.float32)
def pairs(a, b, reach):
    """Details of a and b that look alike and lie within reach (pixels), with nothing else there as like."""
    (p, pa, ps, pd), (q, qa, qs, qd) = a, b; far = np.hypot(p[:, None, 0] - q[None, :, 0], p[:, None, 1] - q[None, :, 1]); lean = np.abs((pa[:, None] - qa[None] + 180) % 360 - 180)
    ok = (far < reach) & (lean < 22) & (np.abs(np.log(ps[:, None] / qs[None])) < .45); like = np.where(ok, pd @ qd.T, -1); j = like.argmax(1); i = np.arange(len(p)); best = like[i, j]
    apart = np.hypot(q[j][:, None, 0] - q[None, :, 0], q[j][:, None, 1] - q[None, :, 1]) > 4; next_ = np.where(apart, like, -1).max(1); back = like.argmax(0)[j] == i
    good = back & (best > .8) & (np.sqrt(np.maximum(0, 2 - 2 * best)) < .85 * np.sqrt(np.maximum(1e-9, 2 - 2 * np.maximum(next_, 0)))); return p[good], q[j[good]]

def ready(town, photos, deep): global SHARED; import photos_bake; SHARED = town, photos, photos_bake.Wall, deep; cv2.setNumThreads(1)
def look(a):
    """All matches on one wall: photo, photo, band, stretch, place in each."""
    n, w, reach, search = a; town, photos, Wall, deep = SHARED; s = Wall(town, w, photos)
    if n in deep: s.deep = deep[n]
    if len(s.views) < 2: return n, [], s.deep
    s.views = s.views[:10]  # more of nearly the same take long and add little
    if search: s.depths()
    index = {id(p): k for k, p in enumerate(photos)}; seen = []
    for q, _ in s.views: im, ok, _ = s.flat(q, PX); seen.append((index[id(q)], ok))
    cut, out = (s.top - s.first) * PX, []; flats = [s.flat(q, PX) for q, _ in s.views]
    for band in (0, 1):
        part = [];
        for im, ok, _ in flats: m = ok.copy(); m[:max(0, int(cut))] &= band == 1; m[max(0, int(cut)):] &= band == 0; part.append(details(im, m))
        for i, j in itertools.combinations(range(len(part)), 2):
            if part[i] is None or part[j] is None: continue
            p, q = pairs(part[i], part[j], reach * PX)
            if len(p) < 8: continue
            _, keep = cv2.estimateAffine2D(p.astype(np.float32), q.astype(np.float32), method=cv2.RANSAC, ransacReprojThreshold=2.5, maxIters=1500, confidence=.99)
            if keep is None or keep.sum() < 8 or keep.mean() < .3: continue
            p, q = p[keep[:, 0] > 0], q[keep[:, 0] > 0]
            if len(p) > 60: c = np.random.default_rng(0).permutation(len(p))[:60]; p, q = p[c], q[c]
            for a, b in zip(p, q): out.append((seen[i][0], seen[j][0], band, (a[0] + .5) / PX, s.top - (a[1] + .5) / PX, (b[0] + .5) / PX, s.top - (b[1] + .5) / PX))
    return n, out, s.deep

def fit(town, walls, photos, rounds=(1.5, .9, .6), workers=6, say=True):
    """Moves the photos in place; returns the depths found, by wall."""
    deep, N = {}, len(photos); moved = np.zeros((N, 6)); rng = np.random.default_rng(3)
    chains = {}
    for k, q in enumerate(photos): chains.setdefault((q.i['sequence'], q.sfm), []).append(k)
    links = [(a, b) for c in chains.values() for c in [sorted(c, key=lambda k: photos[k].i['captured_at'])] for a, b in zip(c, c[1:])]
    for turn_, reach in enumerate(rounds):
        with cf.ProcessPoolExecutor(workers, initializer=ready, initargs=(town, photos, deep)) as ex: found = list(ex.map(look, [(n, w, reach, turn_ == 1) for n, w in enumerate(walls)]))
        cells, M = {}, []
        for n, ms, d in found:
            deep[n] = d; w = walls[n]; l = math.dist(w['a'], w['b']); k = len(d[0])
            for m in ms: cell = lambda s: min(k - 1, int(s / l * k)); M.append((*m, n, cells.setdefault((n, m[2], cell(m[3])), len(cells))))
        for n, d in deep.items():
            for band in (0, 1):
                for c in range(len(d[0])): cells.setdefault((n, band, c), len(cells))
        if len(M) < 8:
            if say: print(f'round {turn_ + 1}: nothing to compare, photos left as they were')
            return deep
        A = np.array(M, float); i, j, band, si, yi, sj, yj, wn, cell = A.T; i, j, wn, cell, band = (v.astype(int) for v in (i, j, wn, cell, band)); K = len(M); size = 6 * N + len(cells)
        a, n_ = (np.array([w[k] for w in walls])[wn] for k in ('a', 'n'))
        u = np.array([(w['b'] - w['a']) / math.dist(w['a'], w['b']) for w in walls])[wn]; D = np.array([deep[M[k][7]][M[k][2]][min(len(deep[M[k][7]][0]) - 1, int(M[k][3] / math.dist(walls[M[k][7]]['a'], walls[M[k][7]]['b']) * len(deep[M[k][7]][0])))] for k in range(K)])
        def rows(ph, s, y):
            """How a spot on the wall slides (along, up) as its photo moves (3), turns (3), and the wall stands further out."""
            P = np.column_stack((a[:, 0] + u[:, 0] * s + n_[:, 0] * D, y, a[:, 1] + u[:, 1] * s + n_[:, 1] * D)); r = P - np.array([photos[k].c for k in ph]); n3, u3 = np.column_stack((n_[:, 0], 0 * s, n_[:, 1])), np.column_stack((u[:, 0], 0 * s, u[:, 1])); nr = (n3 * r).sum(1); out = np.zeros((K, 2, 7))
            for c in range(7):
                if c < 3: d = np.tile(np.eye(3)[c], (K, 1))
                elif c < 6: d = np.cross(np.eye(3)[c - 3], r)
                else: d = np.zeros((K, 3))
                full = d + r * ((float(c == 6) - (n3 * d).sum(1)) / nr)[:, None]; out[:, 0, c], out[:, 1, c] = (full * u3).sum(1), full[:, 1]
            return out
        Ji, Jj = rows(i, si, yi), rows(j, sj, yj); gap = np.stack((si - sj, yi - yj), 1); test = rng.random(K) < .15; x = np.zeros(size); base = np.array([deep[n][b][c] for n, b, c in cells])
        J = np.zeros((K, 2, 13)); J[:, :, :6], J[:, :, 6:12], J[:, :, 12] = Ji[:, :, :6], -Jj[:, :, :6], Ji[:, :, 6] - Jj[:, :, 6]; at = np.column_stack((6 * i[:, None] + np.arange(6), 6 * j[:, None] + np.arange(6), 6 * N + cell))
        per = np.unique(np.stack((i, j)), axis=1, return_inverse=True, return_counts=True); share = np.minimum(1, 25 / per[2][per[1].ravel()])
        hold = np.array([.35, .12, .35, .008, .015, .008]); tie = np.array([.06, .04, .06, .004, .006, .004])
        for scale in (.5, .3, .2, .12, .08, .08, .08):
            e = gap + (J * x[at][:, None, :]).sum(2); miss = np.hypot(*e.T); w = share / (1 + (miss / scale) ** 2) ** 2 * ~test / .05 ** 2 / 8
            H, g = np.zeros((size, size)), np.zeros(size); np.add.at(H, (at[:, :, None], at[:, None, :]), np.einsum('kra,krb,k->kab', J, J, w)); np.add.at(g, at, np.einsum('kra,kr,k->ka', J, gap, w))
            for k in range(N): c = np.arange(6) + 6 * k; H[c, c] += 1 / hold ** 2; g[c] += moved[k] / hold ** 2
            for p, q in links:
                c, d = np.arange(6) + 6 * p, np.arange(6) + 6 * q; far = 1 + np.linalg.norm(photos[p].c - photos[q].c) / 10; v = 1 / (tie * far) ** 2; H[c, c] += v; H[d, d] += v; H[c, d] -= v; H[d, c] -= v; o = (moved[p] - moved[q]) * v; g[c] += o; g[d] -= o
            for (n, b, c), k in cells.items():
                k0 = 6 * N + k; H[k0, k0] += 1 / 1. ** 2; o = cells.get((n, b, c + 1))
                if o is not None: v = 1 / .35 ** 2; k1 = 6 * N + o; H[k0, k0] += v; H[k1, k1] += v; H[k0, k1] -= v; H[k1, k0] -= v; t = (base[k] - base[o]) * v; g[k0] += t; g[k1] -= t
            for (n, b, c), k in cells.items():  # one flat wall from top to bottom, unless the ground floor clearly stands back
                o = cells.get((n, 1, c)) if b == 0 else None
                if o is not None and abs(base[k] - base[o]) < 1.8: k0, k1 = 6 * N + k, 6 * N + o; v = 1 / .12 ** 2 / (1 + ((base[k] + x[k0] - base[o] - x[k1]) / .3) ** 2) ** 2; H[k0, k0] += v; H[k1, k1] += v; H[k0, k1] -= v; H[k1, k0] -= v; t = (base[k] - base[o]) * v; g[k0] += t; g[k1] -= t
            x = np.linalg.solve(H, -g)
        after = np.hypot(*(gap + (J * x[at][:, None, :]).sum(2)).T); before = np.hypot(*gap.T)
        for k, q in enumerate(photos): v = x[6 * k:6 * k + 6]; q.c = q.c + v[:3]; q.R = q.R @ cv2.Rodrigues(v[3:])[0].T; moved[k] += v
        for (n, b, c), k in cells.items(): deep[n][b][c] += x[6 * N + k]
        if say: print(f'round {turn_ + 1}: {K} matches, {len(set(i) | set(j))} of {N} photos; kept-out ones miss by {np.median(before[test]) * 100:.0f} cm, now {np.median(after[test]) * 100:.0f} (nine in ten {np.percentile(after[test], 90) * 100:.0f}); photos moved {np.median(np.hypot(*moved[:, [0, 2]].T)) * 100:.0f} cm in all')
    return deep

def fitted(town, walls, photos, path, make):
    """The photos where they belong and the depth of each wall: from last time if there is a file (delete it to fit again)."""
    here = [[float(v) for v in (*w['a'], *w['b'])] for w in walls]
    if os.path.exists(path):
        with open(path) as f: old = json.load(f)
        if np.shape(old['walls']) == np.shape(here) and np.allclose(old['walls'], here, atol=.02):
            return [make(q) for q in old['photos'] if q['id'] in photos], {int(n): [np.array(v) for v in d] for n, d in old['deep'].items()}
    near = lambda q: min(shapely.distance(shapely.linestrings([[w['a'], w['b']] for w in walls]), shapely.points(q.c[0], q.c[2]))) < 42
    use = [q for q in photos_align.align(town, say=False) if near(q)]; deep = fit(town, walls, use)
    with open(path, 'w') as f: json.dump(dict(walls=here, photos=[dict(id=q.id, cam=q.cam, sfm=q.sfm, c=q.c.tolist(), R=q.R.tolist()) for q in use], deep={n: [v.tolist() for v in d] for n, d in deep.items()}), f)
    return use, deep
