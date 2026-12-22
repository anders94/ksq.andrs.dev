#!/usr/bin/env python3
"""Cambridge's surveyed 3D buildings (data/raw/city3d/Camb3D.gdb.zip) as data/raw/models.json.

Only those on the map. Each is a list of faces: [1 wall or 0 roof, ring, holes...], rings of
[x, y, z] in the map's metres, y up from the ground at the building, wound to face outward.
Needs: pip install fiona pyproj numpy (fiona for the GDAL inside it: the buildings are of a kind its own reader refuses).
"""
import ctypes as C, glob, json, math, os, struct
import fiona, numpy as np
from pyproj import Transformer

RAW = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../data/raw')
FT = 0.3048
LAT0, LON0 = 42.36245, -71.08620
S_, W_, N_, E_ = 42.3535, -71.1000, 42.3720, -71.0690  # as in build_map.py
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

data = f('GDALOpenEx', V, S, C.c_uint, V, V, V)(f'/vsizip/{RAW}/city3d/Camb3D.gdb.zip/Camb3D_Active_20220810.gdb'.encode(), 4, None, None, None)
layer = f('GDALDatasetGetLayerByName', V, V, S)(data, b'Camb3D_Bldg_Active_MP'); out = []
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
            out.append(dict(id=say(b'Model_ID'), name=say(b'Name'), date=say(b'Model_Date')[:4], base=round(max(base, 0), 2) if base >= 2 else 0,
                            faces=[[k, *[r.round(3).tolist() for r in rings]] for k, *rings in got]))
    drop(h)
with open(f'{RAW}/models.json', 'w') as o: json.dump(out, o, separators=(',', ':'))
print(len(out), 'models', sum(len(m['faces']) for m in out), 'faces')
