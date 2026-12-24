#!/usr/bin/env python3
"""Cambridge's surveyed 3D buildings (data/raw/city3d/Camb3D.gdb.zip) as data/raw/models.json.

Only those on the map. Each is a list of faces: [1 wall or 0 roof, ring, holes...], rings of
[x, y, z] in the map's metres, y up from the ground at the building, wound to face outward.
Needs: pip install fiona pyproj numpy shapely (fiona for the GDAL inside it: the buildings are of a kind its own reader refuses).
"""
import ctypes as C, glob, json, math, os, struct
import fiona, numpy as np
import shapely
from shapely.geometry import LineString, Point, Polygon
from pyproj import Transformer

RAW = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../data/raw')
FT = 0.3048
LAT0, LON0 = 42.36245, -71.08620
S_, W_, N_, E_ = 42.3515, -71.1130, 42.3720, -71.0690  # as in build_map.py
KX, KZ = 111320 * math.cos(math.radians(LAT0)), 111132
here = os.path.dirname(fiona.__file__)
lib = C.CDLL((glob.glob(here + '/.dylibs/libgdal*') + glob.glob(here + '/../fiona.libs/libgdal*'))[0])
V, S, I = C.c_void_p, C.c_char_p, C.c_int
def f(name, res, *args): x = getattr(lib, name); x.restype, x.argtypes = res, args; return x
f('GDALAllRegister', None)()
following, shape_of, field = f('OGR_L_GetNextFeature', V, V), f('OGR_F_GetGeometryRef', V, V), f('OGR_F_GetFieldIndex', I, V, S)
text, number, drop = f('OGR_F_GetFieldAsString', S, V, I), f('OGR_F_GetFieldAsDouble', C.c_double, V, I), f('OGR_F_Destroy', None, V)
size, wkb = f('OGR_G_WkbSize', I, V), f('OGR_G_ExportToIsoWkb', I, V, I, S)

def faces(b):
    """The polygons, however deep, in a well-known binary."""
    out, p = [], 0
    def one():
        nonlocal p
        e = '<' if b[p] else '>'; t, n = struct.unpack_from(e + 'II', b, p + 1); p += 9
        if t % 1000 not in (3, 17):
            for _ in range(n): one()
            return
        dim, rings = 3 if t // 1000 in (1, 3) else 2, []
        for _ in range(n):
            m = struct.unpack_from(e + 'I', b, p)[0]; p += 4
            rings.append(np.array(struct.unpack_from(f'{e}{m * dim}d', b, p)).reshape(m, dim)); p += 8 * m * dim
        out.append(rings)
    one(); return out
to = Transformer.from_crs(2249, 4326, always_xy=True)
def place(a, ground):
    lon, lat = to.transform(a[:, 0], a[:, 1])
    return np.column_stack(((lon - LON0) * KX, (a[:, 2] - ground) * FT, -(lat - LAT0) * KZ))[:-1]
def normal(a): return sum((np.cross(p - a[0], q - a[0]) for p, q in zip(a[1:-1], a[2:])), np.zeros(3))

def settle(got, base):
    """Brings outer walls down to the street where the survey starts them above it. Streets are level here and land is not:
    a building on a rise would hover. What is high enough to pass under (skybridges, arcades) is left. True if all stands."""
    roof = shapely.union_all([Polygon(r[:, [0, 2]]).buffer(0) for k, r, *_ in got if not k]).buffer(.1).buffer(-.1); shapely.prepare(roof)
    walls = [r for k, r, *_ in got if k]; lines = [LineString(r[:, [0, 2]]) for r in walls]; tree = shapely.STRtree(lines)
    low, high = np.array([r[:, 1].min() for r in walls]), np.array([r[:, 1].max() for r in walls])
    whole = base >= 2 and roof.area > 300; PASS = 1e9 if whole else 2.6; down = []
    for i, r in enumerate(walls):
        if not .02 < low[i] < (base + 1 if whole else PASS): continue
        n = normal(r)[[0, 2]]; l = np.hypot(*n); long = lines[i].length / 2       # the ring runs out and back
        if l < 1e-6 or long < .05: continue
        a, b = max(((p, q) for p in r for q in r), key=lambda e: np.hypot(*(e[0] - e[1])[[0, 2]])); many = max(3, int(long)); bare = 0
        for t in (np.arange(many) + .5) / many:                                   # is there any stretch with air outside and nothing lower?
            x, z = (a + (b - a) * t)[[0, 2]]
            if all(roof.contains(Point(x + s * n[0] / l * .5, z + s * n[1] / l * .5)) for s in (-1, 1)): continue
            if any(j != i and low[j] < low[i] - .2 and high[j] > low[i] - .5 for j in tree.query(Point(x, z), predicate='dwithin', distance=.25)): continue
            bare += 1
        if not bare: continue
        down.append(i)
    for i in down:
        r = walls[i]; top = r.copy()
        for k, (x, y, z) in enumerate(top):
            if y < min(PASS, low[i] + 3) and any(abs(x - p[0]) < .03 and abs(z - p[2]) < .03 and p[1] > y + .05 for p in top): r[k, 1] = 0
    return bool(down) and whole, len(down)

def turn(got):
    """Turns round the walls from the ground up that face into their own building: from the street one would see through them."""
    roof = shapely.union_all([Polygon(r[:, [0, 2]]).buffer(0) for k, r, *_ in got if not k]).buffer(.1).buffer(-.1); shapely.prepare(roof); turned = 0
    walls = [(i, f[1], normal(f[1])[[0, 2]]) for i, f in enumerate(got) if f[0] and f[1][:, 1].min() < .05]
    walls = [(i, r, n / np.hypot(*n)) for i, r, n in walls if np.hypot(*n) > 1e-6]; lines = [LineString(r[:, [0, 2]]) for _, r, _ in walls]; tree = shapely.STRtree(lines)
    for i, r, n in walls:
        a, b = max(((p, q) for p in r for q in r), key=lambda e: np.hypot(*(e[0] - e[1])[[0, 2]])); a, b = a[[0, 2]], b[[0, 2]]
        if np.hypot(*(a - b)) < .3: continue
        at = [a + (b - a) * t for t in (.1, .3, .5, .7, .9)]
        into = [roof.contains(Point(p + n * .5)) and not roof.contains(Point(p - n * .5)) for p in at]
        if sum(into) < 4: continue
        if any(walls[j][0] != i and walls[j][2] @ n < -.9 for j in tree.query(Point(at[2]), predicate='dwithin', distance=.6)): continue   # its outside is there as well
        got[i] = type(got[i])([got[i][0], *[h[::-1] for h in got[i][1:]]]); turned += 1
    return turned

data = f('GDALOpenEx', V, S, C.c_uint, V, V, V)(f'/vsizip/{RAW}/city3d/Camb3D.gdb.zip/Camb3D_Active_20220810.gdb'.encode(), 4, None, None, None)
layer = f('GDALDatasetGetLayerByName', V, V, S)(data, b'Camb3D_Bldg_Active_MP'); out, moved, inside = [], [], []
while h := following(layer):
    val = lambda k: number(h, field(h, k)); say = lambda k: (text(h, field(h, k)) or b'').decode(errors='replace').strip()
    g = shape_of(h)
    if g and W_ < val(b'Center_Long') < E_ and S_ < val(b'Center_Lat') < N_:
        b = C.create_string_buffer(size(g)); wkb(g, 1, b); got = []
        for rings in faces(b.raw):
            rings = [place(r, val(b'Ground_Elev_Ft')) for r in rings if len(r) > 3]
            if not rings: continue
            n = normal(rings[0]); a = np.linalg.norm(n) / 2
            if a < .05: continue
            up = n[1] / a / 2                       # the survey winds its faces inward: down is a roof, up the underside
            if up < -.2 or abs(up) <= .2: got.append([int(abs(up) <= .2), *[r[::-1] for r in rings]])
        walls = [r for k, r, *_ in got if k]
        if walls:
            base = min(r[:, 1].min() for r in walls)
            if base < 2:                            # it stands on the ground, which here is level
                for _, *rings in got:
                    for r in rings: r[r[:, 1] < max(base + .3, .3), 1] = 0
            stands, n = settle(got, base)
            t = turn(got); inside.append((t, say(b'Name') or say(b'Model_ID')))
            if stands: base = 0
            if n: moved.append((n, say(b'Name') or say(b'Model_ID')))
            out.append(dict(id=say(b'Model_ID'), name=say(b'Name'), date=say(b'Model_Date')[:4], base=round(max(base, 0), 2) if base >= 2 else 0,
                            faces=[[k, *[r.round(3).tolist() for r in rings]] for k, *rings in got]))
    drop(h)
with open(f'{RAW}/models.json', 'w') as o: json.dump(out, o, separators=(',', ':'))
print(len(out), 'models', sum(len(m['faces']) for m in out), 'faces;', len(moved), 'brought down to the street:', *[m for _, m in sorted(moved, reverse=True)[:12]], sep=' ')
print(sum(t for t, _ in inside), 'walls turned round in', sum(t > 0 for t, _ in inside), 'models:', [m for m in sorted(inside, reverse=True)[:12] if m[0]])
