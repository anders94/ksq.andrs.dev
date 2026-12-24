"""Where each photo was really taken: Mapillary's solved positions, fitted to the walls of the map.

A set of photos comes with the points it was solved from. Those on buildings should lie on our walls and those on
the ground at the foot of them, so around each photo the set is slid, turned and stretched a little until they do.
"""
import concurrent.futures as cf, glob, hashlib, json, math, os, pickle, zlib
from collections import defaultdict
import cv2, numpy as np
from walls import KX, KZ, MAP, RAW, xz

DIR = os.path.join(RAW, 'mapillary'); CELL = .2  # metres a square, in the picture of how far the nearest wall is

def turn(v):
    """An axis and angle as a matrix."""
    return cv2.Rodrigues(np.array(v, float))[0]

class Photo:
    """A camera in the map: `c` its place (x, y up, z), `R` from map to camera (x right, y down, z ahead)."""
    def __init__(self, i, cam, R, c, sfm): self.i, self.cam, self.R, self.c, self.sfm = i, cam, R, c, sfm; self.id = i['id']; self.miss = None; self.ball = cam['projection_type'] in ('spherical', 'equirectangular')
    def see(self, p, w, h):
        """Pixels in a picture w by h of points in the map (n, 3), and how far ahead of the camera each is."""
        x, y, z = ((np.asarray(p, float) - self.c) @ self.R.T).T; big = max(w, h); k = self.cam
        if self.ball: return (np.arctan2(x, z) / (2 * math.pi) + .5) * w - .5, (np.arctan2(y, np.hypot(x, z)) / math.pi + .5) * h - .5, np.sqrt(x * x + y * y + z * z)
        f, f2 = k.get('focal', k.get('focal_x', .85)), k.get('focal_y', k.get('focal', .85)); ahead = np.where(z > .05, z, np.nan)
        if k['projection_type'].startswith('fisheye'): r = np.hypot(x, y); a = np.arctan2(r, z); m = a * (1 + k.get('k1', 0) * a ** 2 + k.get('k2', 0) * a ** 4) / np.maximum(r, 1e-9); u, v = x * m, y * m
        else: u, v = x / ahead, y / ahead; q = u * u + v * v; m = 1 + q * (k.get('k1', 0) + q * (k.get('k2', 0) + q * k.get('k3', 0))); u, v = u * m, v * m; ahead = np.where(m > .3, ahead, np.nan)
        return u * f * big + w / 2 - .5 + k.get('c_x', 0) * big, v * f2 * big + h / 2 - .5 + k.get('c_y', 0) * big, ahead

class Field:
    """How far each place is from the nearest wall, and which way."""
    def __init__(self, town):
        self.x0, self.z0, x1, z1 = town.box; g = np.full((int((z1 - self.z0) / CELL) + 1, int((x1 - self.x0) / CELL) + 1), 255, np.uint8)
        for b in town.buildings:
            if b.get('l', 0) > 3: continue
            for r in b['r']: cv2.polylines(g, [np.rint((np.array(town.line(r)) - (self.x0, self.z0)) / CELL * 16).astype(np.int32)], True, 0, 1, cv2.LINE_8, 4)
        self.d = cv2.distanceTransform(g, cv2.DIST_L2, 5) * CELL; self.gz, self.gx = np.gradient(self.d, CELL)
    def at(self, x, z):
        i, j = ((z - self.z0) / CELL).astype(int), ((x - self.x0) / CELL).astype(int); ok = (i >= 0) & (j >= 0) & (i < self.d.shape[0]) & (j < self.d.shape[1]); i, j = np.where(ok, i, 0), np.where(ok, j, 0)
        return np.where(ok, self.d[i, j], 50), np.where(ok, self.gx[i, j], 0), np.where(ok, self.gz[i, j], 0)

def put(v, p, about):
    """Flat points slid by v[0], v[1], turned by v[2] and stretched by v[3] about a middle."""
    q = p - about; c, s, k = math.cos(v[2]), math.sin(v[2]), 1 + v[3]; return about + v[:2] + k * np.column_stack((q[:, 0] * c - q[:, 1] * s, q[:, 0] * s + q[:, 1] * c))
def shift(v, a, b):
    """The same change, told about another middle."""
    return np.array([*(put(v, np.array([b]), a)[0] - b), v[2], v[3]])
def score(field, v, p, about, w=.6): return float(np.maximum(0, 1 - field.at(*put(v, p, about).T)[0] / w).mean())
def search(field, p, about, reach=14):
    """The best few rough places for a set of points, looking far and wide."""
    few = p[:700]; grid = sorted(((score(field, (dx, dz, a, 0), few, about, 1.2) - .004 * math.hypot(dx, dz), dx, dz, a) for a in np.radians([-4, -2, 0, 2, 4]) for dx in np.arange(-reach, reach + .1, 1) for dz in np.arange(-reach, reach + .1, 1)), reverse=True); out = []
    for _, dx, dz, a in grid:
        if all(math.hypot(dx - o[0], dz - o[1]) > 1.8 for o in out): out.append((dx, dz, a, 0))
        if len(out) == 4: return [settle(field, p, about, o) for o in out]
def settle(field, p, about, v, reaches=(2, 1.2, 1.2, .8, .8, .5, .5, .5)):
    """Slides, turns and (barely) stretches the points onto the walls from close by."""
    v = np.array(v, float)
    for reach in reaches:
        at = put(v, p, about); d, gx, gz = field.at(*at.T); w = (d < reach) * (1 - (d / reach) ** 2) ** 2; r = at - about - v[:2]; J = np.column_stack((gx, gz, -gx * r[:, 1] + gz * r[:, 0], gx * r[:, 0] + gz * r[:, 1]))
        n = max(w.sum(), 1); H = (J * w[:, None]).T @ J / n + np.diag([1e-3, 1e-3, .5, 60.]); v = v + np.clip(-np.linalg.solve(H, (J * w[:, None]).T @ np.maximum(d - CELL / 2, 0) / n + [0, 0, 0, 60. * v[3]]), -.8, .8)
    return v

def load():
    """The photos that have been fetched, by set."""
    with open(f'{DIR}/images.json') as f: images = {i['id']: i for i in json.load(f)}
    sets = defaultdict(list)
    for p in glob.glob(f'{DIR}/det/*.json'):
        k = os.path.basename(p)[:-5]
        with open(p) as f: sets[json.load(f)['sfm']].append(images[k])
    return sets

FIELD = None
def ready(town): global FIELD; FIELD = Field(town); cv2.setNumThreads(1)
def place(a):
    """One set of photos, put where it fits the walls best: the photos placed, and those that could not be."""
    name, want, near = a; field, out, lost = FIELD, [], []
    for _ in (1,):
        try:
            with open(f'{DIR}/sfm/{name}.z', 'rb') as f: rec = json.loads(zlib.decompress(f.read()))
        except (FileNotFoundError, zlib.error): lost += [(i['id'], 'no points') for i in want]; continue
        for r in rec if isinstance(rec, list) else [rec]:
            o = r['reference_lla']; ox, oz = xz(o['longitude'], o['latitude']); K = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float)  # east, north, up to x, y up, z south
            pts = np.array([p['coordinates'] for p in r['points'].values()], float).reshape(-1, 3) @ K.T + [ox, 0, oz]; hue = np.array([p['color'] for p in r['points'].values()], float).reshape(-1, 3); leaf = (hue[:, 1] > hue[:, 0] * 1.03) & (hue[:, 1] > hue[:, 2] * 1.12); when = {(s['skey'], round(s['capture_time'] * 1000)): s for s in r['shots'].values() if 'skey' in s}; mine = []
            for i in want:
                s = when.get((i['sequence'], i['captured_at'])) or next((s for (k, t), s in when.items() if k == i['sequence'] and abs(t - i['captured_at']) < 40), None)
                if s: R = turn(s['rotation']); mine.append((i, s, R @ K.T, (-R.T @ np.array(s['translation'])) @ K.T + [ox, 0, oz]))
            if not mine: continue
            got = []
            for i, s, R, c in mine:
                d = np.hypot(*(pts - c)[:, [0, 2]].T); near_by = (d > .8) & (d < 9) & (pts[:, 1] < c[1] - .9) & (pts[:, 1] > c[1] - 4); low = pts[near_by, 1]; tall = None
                if len(low) >= 12: h, e = np.histogram(low, np.arange(low.min() - .15, low.max() + .3, .1), weights=1 / (2 + d[near_by])); h = np.convolve(h, [1, 1, 1], 'same'); tall = c[1] - e[np.flatnonzero(h >= .6 * h.max())[0]] - .05  # how high the camera was held over the street
                base = c[1] - (tall or 2.2); up = pts[(d < near) & ~leaf & (pts[:, 1] > base + 2.5) & (pts[:, 1] < base + 25)][:, [0, 2]]
                if len(up) < 60: lost.append((i['id'], f'{len(up)} points on walls')); continue
                got.append([i, s, R, c, tall, up[np.random.default_rng(1).permutation(len(up))[:2000]]])
            # A person or a car carries the camera at one height all the way.
            hold = {k: np.median(v) for k in {g[0]['sequence'] for g in got} if (v := [g[4] for g in got if g[0]['sequence'] == k and g[4]])}
            tries = [search(field, g[5], g[3][[0, 2]]) for g in got]
            for n, (i, s, R, c, tall, p) in enumerate(got):
                if i['sequence'] not in hold: lost.append((i['id'], 'no ground')); continue
                # Photos of one set taken close together must agree: whatever fits all of them best.
                me = c[[0, 2]]; by = [m for m, g in enumerate(got) if math.dist(g[3][[0, 2]], me) < 25]; by = sorted(by, key=lambda m: math.dist(got[m][3][[0, 2]], me))[:7]
                best = max((shift(v, got[m][3][[0, 2]], me) for m in by for v in tries[m]), key=lambda v: sum(score(field, shift(v, me, got[m][3][[0, 2]]), got[m][5], got[m][3][[0, 2]]) / (1 + math.dist(got[m][3][[0, 2]], me) / 12) for m in by))
                v = settle(field, p, me, best, (.8, .6, .5, .5)); v = v if math.hypot(*(v - best)[:2]) < .7 else best; a = v[2]; d = field.at(*put(v, p, me).T)[0]
                spin = np.array([[math.cos(a), 0, -math.sin(a)], [0, 1, 0], [math.sin(a), 0, math.cos(a)]])  # turns places in the map
                high = hold[i['sequence']]; high = tall if tall and abs(tall - high) < .35 else high
                q = Photo(i, r['cameras'][s['camera']], R @ spin.T, np.array([c[0] + v[0], high, c[2] + v[1]]), name); q.moved, q.miss, q.share, q.points, q.tall = v, float(d[d < 1].mean()) if (d < 1).any() else 9., float((d < .5).mean()), len(p), tall; out.append(q)
    return out, lost
def align(town, near=45, say=True):
    """All photos that have been fetched. A set is placed once and kept, until it, the walls of the map or this file change."""
    with open(__file__, 'rb') as f: code = f.read()
    with open(MAP) as f: m = json.load(f)
    code += json.dumps([m['box'], [[b.get(k) for k in 'rlhvfqpgo'] for b in m['buildings']]]).encode()  # its walls, not its colours or shops
    code = hashlib.sha256(code).hexdigest(); sets = [(k, v, near) for k, v in load().items()]; os.makedirs(f'{DIR}/placed', exist_ok=True); known = {}
    for name, want, _ in sets:
        try:
            with open(f'{DIR}/placed/{name}.pkl', 'rb') as f: old = pickle.load(f)
            if old[0] == (code, near, sorted(i['id'] for i in want)): known[name] = old[1]
        except (FileNotFoundError, EOFError, pickle.UnpicklingError): pass
    todo = sorted((s for s in sets if s[0] not in known), key=lambda s: -len(s[1]))
    if todo:
        with cf.ProcessPoolExecutor(8, initializer=ready, initargs=(town,)) as ex:
            for (name, want, _), got in zip(todo, ex.map(place, todo)):
                known[name] = got; at = f'{DIR}/placed/{name}.{os.getpid()}'
                with open(at, 'wb') as f: pickle.dump(((code, near, sorted(i['id'] for i in want)), got), f)
                os.replace(at, f'{DIR}/placed/{name}.pkl')
    out, lost = [q for s in sets for q in known[s[0]][0]], [o for s in sets for o in known[s[0]][1]]
    # The camera was carried at one height all along a walk or a drive, whichever set its photos fell into.
    tall = {k: np.median([q.tall for q in out if q.i['sequence'] == k and q.tall]) for k in {q.i['sequence'] for q in out}}; walks = {k: v if v < 2.7 else 2.3 for k, v in tall.items()}
    for q in out: h = walks[q.i['sequence']]; q.c[1] = q.tall if q.tall and abs(q.tall - h) < .3 else h
    if say:
        print(len(out), 'placed;', 'left out', lost)
    return out
