"""The walls of the finished map (public/data/kendall.json) that face a street: what street photos can go on."""
import json, math, os
import numpy as np, shapely
from shapely.geometry import LineString, Point, Polygon

HERE = os.path.dirname(os.path.abspath(__file__))
RAW, MAP = os.path.join(HERE, '../data/raw'), os.path.join(HERE, '../public/data/kendall.json')
LAT0, LON0 = 42.36245, -71.08620  # as in build_map.py: x east, z south, in metres
KX, KZ = 111320 * math.cos(math.radians(LAT0)), 111132
MAIN = ['Main Street', 'Broadway', 'Third Street', 'Binney Street', 'Ames Street', 'Vassar Street', 'First Street', 'Cambridge Street', 'Massachusetts Avenue',
        'Memorial Drive', 'Amherst Street', 'Amherst Alley', 'Albany Street', 'Wadsworth Street', 'Hayward Street', 'Carleton Street', 'Danforth Street', 'Audrey Street', 'Endicott Street', 'Fowler Street',
        'Landsdowne Street', 'Sidney Street', 'Pacific Street', 'State Street', 'Osborn Street', 'Portland Street', 'Windsor Street', 'Brookline Street', 'Waverly Street', 'Green Street', 'Franklin Street', 'Cross Street', 'Front Street', 'Blanche Street']
FAR = 32  # metres from a wall to the middle of its street, at most

def xz(lon, lat): return (lon - LON0) * KX, -(lat - LAT0) * KZ
def lonlat(x, z): return x / KX + LON0, -z / KZ + LAT0

class Town:
    def __init__(self, path=MAP):
        with open(path) as f: m = json.load(f)
        self.unit = 1 / m['unit']; self.box = m['box']; self.names = m['names']
        self.edges = [(self.names[e[2]] if e[2] >= 0 else '', LineString(self.line(e[8]))) for e in m['edges']]
        self.buildings = m['buildings']; self.solid = []
        for b in self.buildings:
            r = [self.line(q) for q in b['r']]; p = Polygon(r[0], r[1:]).buffer(0)
            if b.get('l', 0) < 2.5 and not p.is_empty: self.solid.append(p)
        self.tree = shapely.STRtree(self.solid)
    def line(self, a): return [tuple(p) for p in np.cumsum(np.array(a, float).reshape(-1, 2), axis=0) * self.unit]
    def faces(self, b):
        """Every upright face as a ring of [x, y, z] facing outward, just as src/map.js and src/city.js draw them."""
        if not any(k in b for k in 'fqp'):
            r, lo, hi = self.line(b['r'][0]), b.get('l', 0), max(b.get('l', 0) + .4, b['h'] - (b['o'][0] if 'o' in b else 0))
            for ring in [r, *[self.line(q) for q in b['r'][1:]]]:
                for p, q in zip(ring, ring[1:] + ring[:1]): yield np.array([(q[0], lo, q[1]), (p[0], lo, p[1]), (p[0], hi, p[1]), (q[0], hi, q[1])])
            return
        all_, n = np.cumsum(np.array(b.get('v', []), float).reshape(-1, 3), axis=0) / 20, 0
        for wall, *rings in b.get('f', []):
            got = []
            for r in rings:
                ids = []
                for k in r:
                    if k: ids.append(n - k)
                    else: ids.append(n); n += 1
                got.append(all_[ids])
            if wall: yield got[0]
        x = z = lo = hi = 0; q = b.get('q', [])
        for i in range(0, len(q), 6):
            X, Z = x + q[i], z + q[i + 1]; x, z = X + q[i + 2], Z + q[i + 3]; lo += q[i + 4]; hi += q[i + 5]
            yield np.array([(X / 20, lo / 10, Z / 20), (x / 20, lo / 10, z / 20), (x / 20, hi / 10, z / 20), (X / 20, hi / 10, Z / 20)])
    def clear(self, a, b, start=.4):
        """Whether nothing is built between a point on a wall and one in the street."""
        d = math.dist(a, b); k = min(1, start / max(d, .01)); l = LineString([(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k), b])
        return not any(self.solid[i].intersection(l).length > .3 for i in self.tree.query(l, predicate='intersects'))
    def walls(self, streets=MAIN):
        """Ground-floor walls that look onto one of these streets: dicts of a, b (its feet, left to right as seen from the street), n (the way out), height, street, building."""
        near = [(n, l) for n, l in self.edges if n in streets]; tree = shapely.STRtree([l for _, l in near]); out = []
        for k, b in enumerate(self.buildings):
            if b.get('x') or b.get('l', 0) > 1: continue
            for r in self.faces(b):
                y0, y1 = r[:, 1].min(), r[:, 1].max()
                if y0 > .5 or y1 - y0 < 2.5: continue
                s = np.roll(r, -1, axis=0); n = np.array([((r[:, 1] - s[:, 1]) * (r[:, 2] + s[:, 2])).sum(), ((r[:, 0] - s[:, 0]) * (r[:, 1] + s[:, 1])).sum()]); l = np.hypot(*n)
                if l < 1e-6: continue
                n /= l; u = np.array([-n[1], n[0]]); foot = r[:, [0, 2]]; at = foot @ u; a, c = foot[at.argmax()], foot[at.argmin()]
                if math.dist(a, c) < 1: continue
                mid = (a + c) / 2; best = None
                for i in tree.query(Point(mid), predicate='dwithin', distance=FAR):
                    p = near[i][1].interpolate(near[i][1].project(Point(mid))); v = np.array([p.x, p.y]) - mid; d = np.hypot(*v)
                    if d > .5 and v @ n / d > .5 and (best is None or d < best[0]): best = (d, near[i][0], (p.x, p.y))
                if best and self.clear(tuple(mid + n * .05), best[2]): out.append(dict(a=a, b=c, n=n, y0=float(y0), h=float(y1), street=best[1], building=k))
        return out
