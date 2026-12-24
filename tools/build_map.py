#!/usr/bin/env python3
"""Turns the open data in data/raw into public/data/kendall.json, the game's map.

Everything is in metres about the Kendall/MIT T stop: x to the east, z to the
south (three.js axes). Coordinates are whole numbers of 5 cm, stored as deltas.
The ground is cut into kinds that never overlap, so nothing fights for depth.
Run tools/fetch.sh first. Needs: pip install shapely numpy
"""
import json, math, os, re, sys, time
import shapely.affinity
from concurrent.futures import ThreadPoolExecutor
from collections import Counter, defaultdict
import numpy as np
import shapely
from shapely import STRtree
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box, shape
from shapely.ops import linemerge, polygonize, unary_union

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
RAW, OUT = os.path.join(ROOT, 'data/raw'), os.path.join(ROOT, 'public/data/kendall.json')
LAT0, LON0 = 42.36245, -71.08620
KX, KZ = 111320 * math.cos(math.radians(LAT0)), 111132
S, W, N, E = 42.3515, -71.1130, 42.3720, -71.0690
FT, UNIT = 0.3048, 20
t0 = time.time()
def say(*a): print(f'{time.time()-t0:5.1f}s', *a, file=sys.stderr)

def xz(lon, lat): return ((lon - LON0) * KX, -(lat - LAT0) * KZ)
def xzs(a):
    a = np.asarray(a, float)
    return np.column_stack(((a[:, 0] - LON0) * KX, -(a[:, 1] - LAT0) * KZ))
x0, z1 = xz(W, S); x1, z0 = xz(E, N)
BOX = box(x0, z0, x1, z1)

def load(n):
    with open(os.path.join(RAW, n)) as f: return json.load(f)
def polys(g):
    """Only the areas in a geometry."""
    if g.is_empty: return []
    if g.geom_type == 'Polygon': return [g]
    return [p for q in getattr(g, 'geoms', []) for p in polys(q)]
def lines(g):
    if g.is_empty: return []
    if g.geom_type in ('LineString', 'LinearRing'): return [LineString(g.coords)]
    return [p for q in getattr(g, 'geoms', []) for p in lines(q)]
def city(n):
    for f in load(n + '.geojson')['features']:
        if not f['geometry'] or f['geometry']['type'] not in ('Polygon', 'MultiPolygon'): continue
        c = f['geometry']['coordinates']; many = c if f['geometry']['type'] == 'MultiPolygon' else [c]
        # A few surveyed rings have too few points to be areas; and most of the city is out of sight.
        many = [[r for r in p if len(r) > 3] for p in many if p and len(p[0]) > 3]
        many = [p for p in many if any(W < q[0] < E and S < q[1] < N for q in p[0]) or len(p[0]) > 200]
        if not many: continue
        g = shapely.transform(MultiPolygon([(p[0], p[1:]) for p in many]), xzs)
        if g.intersects(BOX): yield shapely.make_valid(g), f['properties']
def geo(e): return [xz(p['lon'], p['lat']) for p in e.get('geometry') or [] if p]
def area(e):
    """The area of an OSM way or multipolygon, or None."""
    if e['type'] == 'way':
        c = geo(e)
        return shapely.make_valid(Polygon(c)) if len(c) > 3 and c[0] == c[-1] else None
    if e['type'] != 'relation': return None
    ring = {'outer': [], 'inner': []}
    for m in e['members']:
        c = geo(m)
        if m['type'] == 'way' and len(c) > 1: ring['inner' if m['role'] == 'inner' else 'outer'].append(LineString(c))
    if not ring['outer']: return None
    o = unary_union([p for p in polygonize(unary_union(ring['outer']))])
    i = unary_union([p for p in polygonize(unary_union(ring['inner']))]) if ring['inner'] else None
    return shapely.make_valid(o.difference(i) if i else o)
def boston(x, z):
    """Whether a place is among the brick rows on the far side of the river."""
    return z > np.interp(x, [-2250, -2000, -1600, -1200, -800, -400, 0], [1130, 1118, 1115, 1050, 1000, 860, 700])
def num(v, d=None):
    try: return float(str(v).replace('m', '').replace("'", '').strip())
    except ValueError: return d

built, ground, far = (load(n)['elements'] for n in ('osm_built.json', 'osm_ground.json', 'osm_far.json'))

# ---------------------------------------------------------------- water, streets
water = unary_union([a for e in ground if e['tags'].get('natural') == 'water' and e['tags'].get('water') not in ('moat', 'pond')
                     for a in [area(e)] if a]).intersection(BOX)
MOTOR = {'motorway': 11, 'trunk': 11, 'primary': 11, 'secondary': 10, 'tertiary': 9, 'unclassified': 8, 'residential': 7.5,
         'motorway_link': 6, 'trunk_link': 6, 'primary_link': 6, 'secondary_link': 6, 'busway': 7, 'living_street': 6}
ways = [e for e in ground if e['type'] == 'way' and e['tags'].get('highway') in MOTOR
        and e['tags'].get('tunnel') in (None, 'no') and (num(e['tags'].get('layer'), 0) >= 0 or e['tags'].get('name') == 'Storrow Drive') and len(geo(e)) > 1
        and e['tags'].get('name') != 'Massachusetts Turnpike']  # only a corner of it is on the map
def wide(t):
    n = num(t.get('lanes'))
    return n * 3.3 + 1.5 if n else MOTOR[t['highway']] * (.7 if t.get('oneway') == 'yes' else 1)

paved, islands, spans = [], [], []
for g, p in city('Roads'):
    k = p.get('TYPE'); (islands if k == 'RD-TRAF-ISLAND' else spans if k == 'RD-BRIDGE' else paved).append(g.simplify(.06))
walk = defaultdict(list); trees, raised = [], []
for g, p in city('Sidewalks'):
    k = p.get('TYPE')
    if k == 'TREE-WELL': c = g.centroid; trees.append((c.x, c.y)); continue
    g = g.simplify(.06)
    if p.get('GRADE') == 'Above-Grade': raised.append(g)
    walk['brick' if k == 'SW-BRICK' else 'path' if k == 'SW-BITMINOUS' else 'concrete'].append(g)

# ---------------------------------------------------------------- bridges and underpasses
# The land is flat but for these. A strip is a surface with a height of its own along a line; it may lie over or under
# the ground. A ramp is where the ground itself rises to meet one. Heights are judged from the clearances, not surveyed.
def level(points, reach=24):
    """A smooth run of heights through [distance, height] points, every 4 m."""
    d, y = zip(*points); at = np.arange(d[0], d[-1] + 4, 4.0); w = np.arange(-reach / 2, reach / 2 + 1, 2)
    y = np.interp(at[:, None] + w, d, y).mean(1)
    return [round(float(at[0]), 1), 4, [round(float(v), 2) for v in y]]
def upto(l, x):
    """How far along a line that runs east x is."""
    c = np.asarray(l.coords); r = np.r_[0, np.cumsum(np.hypot(*np.diff(c, axis=0).T))]
    return float(np.interp(x, c[:, 0], r))
def tagged(k, *v): return [e for e in ground if e['type'] == 'way' and e['tags'].get(k) in v and len(geo(e)) > 1]
def within(gs, b): return unary_union([g for g in gs if box(*b).contains(g.centroid)])
def shut(g, d=.6): return g.buffer(d).buffer(-d)
strips, ramps, piers = [], [], []
def strip(name, line, prof, kinds, solid=(), hole=None, flat=False, shut=False, look='', half=4):
    whole = unary_union(list(kinds.values()))
    strips.append(dict(name=name, line=line, prof=prof, kinds=kinds, whole=whole, solid=solid, hole=hole, flat=flat, shut=shut, look=look))

# The Red Line: up out of its tunnel in the middle of Main Street, over the river, and on to Charles/MGH in the air.
red = [LineString(geo(e)) for e in tagged('railway', 'subway') if e['tags'].get('tunnel') in (None, 'no')]
red = [l if l.coords[0][0] < l.coords[-1][0] else l.reverse() for l in lines(linemerge(red)) if l.length > 300]
bed = shut(unary_union([l.buffer(2.7, cap_style='flat') for l in red]), 1.5)
LW = LineString([(350, 48.5), (571, 71), (1205, 136), (1245, 140)]); X = lambda x: upto(LW, x)
lw_y = level([(X(x), y) for x, y in ((350, 0), (462, 0), (571, 4.9), (640, 6.1), (760, 7.7), (880, 8.6), (1000, 7.9), (1100, 6.4), (1157, 5.4), (1238, 0), (1245, 0))])
WEST, EAST = 577, 1152
def past_line(l, s, far=400):
    """Everything beyond a straight cut across a line."""
    p, q = l.interpolate(s), l.interpolate(s + 1); ux, uz = q.x - p.x, q.y - p.y
    return Polygon([(p.x - uz * 60, p.y + ux * 60), (p.x + uz * 60, p.y - ux * 60), (p.x + uz * 60 + ux * far, p.y - ux * 60 + uz * far), (p.x - uz * 60 + ux * far, p.y + ux * 60 + uz * far)])
LONG = past_line(LW, X(WEST), 700).difference(past_line(LW, X(EAST), 700))
deck_road = within(spans, (571, 50, 1165, 150)); deck_walk = within(raised, (560, 50, 1165, 152))
mid = bed.intersection(LONG); side = shut(unary_union([deck_road, deck_walk, bed.intersection(box(560, 0, 1165, 300))]), 1.5).intersection(LONG); deck_road = deck_road.intersection(LONG)
abut = side.difference(past_line(LW, X(584), 700))
strip('Longfellow Bridge', LW, lw_y, {'road': deck_road.difference(mid), 'bed': mid, 'concrete': side.difference(unary_union([deck_road, mid]))}, solid=[(0, X(584))], hole=abut, flat=True, look='longfellow')
ramps += [dict(line=LineString([c for c in LW.coords if c[0] < WEST] + [(571, 71), (588, 72.7)]), prof=lw_y, half=15, fall=24)]
E0 = LW.interpolate(X(EAST - 3)); ramps += [dict(line=LineString([(E0.x, E0.y), (1205, 136), (1245, 140)]), prof=[lw_y[0] - X(EAST - 3), 4, lw_y[2]], half=23, fall=20)]
rl = red[0]; RX = lambda x: upto(rl, x)
west = bed.intersection(box(372, 0, 620, 300)).difference(past_line(LW, X(WEST), 700))
strip('Red Line', rl, level([(RX(x), y) for x, y in ((350, -5.4), (388, -5.4), (440, -2.4), (571, 4.9), (600, 5.4))], 12), {'bed': west}, hole=west, shut=True, look='cut')
past = bed.intersection(past_line(LW, X(EAST), 400)).intersection(box(1100, 0, 1396, 300))
strip('Red Line', rl, level([(RX(x), y) for x, y in ((1100, 5.4), (1157, 5.4), (1260, 6.2), (1400, 6.2))]), {'bed': past}, solid=[(0, RX(1212))], shut=True, look='viaduct')

# Mass Ave: the bridge itself, a low one, and Memorial Drive ducking under its foot.
hv = [e for e in ways if e['tags'].get('name') == 'Massachusetts Avenue' and e['tags'].get('bridge') == 'yes']
HV = LineString([(-519, 607), (-440, 821), (-314, 1169), (-299, 1212), (-293, 1230)])
hv_end = LineString([(-318, 1158), *HV.coords[2:]])  # the city's survey stops short of the Boston bank
hv_road = unary_union([within(spans, (-530, 600, -300, 1170)), hv_end.buffer(8, cap_style='flat')]).intersection(BOX); hv_all = shut(unary_union([hv_road, within(raised, (-540, 600, -300, 1170)), hv_end.buffer(11.5, cap_style='flat')]).intersection(BOX), 1.5)
strip('Harvard Bridge', HV, level([(-10, 0), (10, 0), (110, 1.9), (420, 2.6), (560, 5), (680, 5.2)]), {'road': hv_road, 'concrete': hv_all.difference(hv_road)}, solid=[(-20, 6)], flat=True, look='girder')
MD = LineString([(-530 - .927 * 98, 580 + .376 * 98), (-530 + .927 * 98, 580 - .376 * 98)])
over = unary_union([within(spans, (-545, 565, -510, 595)), within(raised, (-548, 560, -508, 597))]); over = shut(over, 1.5)
c = over.centroid; over = unary_union([over, LineString([(c.x - 11, c.y - 38), (c.x + 11, c.y + 38)]).buffer(12.5, cap_style='flat')])  # wide enough to span the cut
duck = shut(unary_union([LineString(geo(e)).buffer(4.7) for e in ways if e['tags'].get('name') == 'Memorial Drive']), 3.6).intersection(MD.buffer(16, cap_style='flat'))
strip('Memorial Drive', MD, level([(0, 0), (6, 0), (80, -4.8), (116, -4.8), (190, 0), (196, 0)], 20), {'road': duck}, hole=duck.difference(over), look='cut')

# Boston University's bridge, from the rotary at the end of Memorial Drive.
BU = LineString([(-2000, 997), (-2024, 1239)])
bu_road = unary_union([within(spans, (-2030, 990, -1985, 1160)), LineString([BU.interpolate(140), BU.coords[-1]]).buffer(6.2, cap_style='flat')]).intersection(BOX)
bu_all = shut(unary_union([bu_road, within(raised, (-2035, 990, -1985, 1160)), LineString([BU.interpolate(140), BU.coords[-1]]).buffer(9.5, cap_style='flat')]).intersection(BOX), 1.5)
strip('BU Bridge', BU, level([(-10, 0), (8, 0), (70, 2.6), (150, 5.6), (260, 6)]), {'road': bu_road, 'concrete': bu_all.difference(bu_road)}, solid=[(-20, 8)], flat=True, look='girder')

# Memorial Drive goes over that rotary; the ground climbs to meet it at either end.
RO = LineString([(-2204, 775), (-2170, 800), (-2130, 831), (-2096, 856), (-2050, 888), (-1988, 936), (-1945, 960), (-1900, 978), (-1850, 990), (-1820, 995)])
ro_at = lambda x: upto(RO, x); RA, RB = ro_at(-2092), ro_at(-1950)
ro_y = level([(0, 0), (20, 0), (ro_at(-2066), 5.9), (ro_at(-1978), 5.9), (ro_at(-1858), 0), (RO.length, 0)], 20)
ro_road = shut(within(spans, (-2160, 805, -1910, 985)), 1.2).intersection(LineString([RO.interpolate(s) for s in np.arange(RA, RB + 1, 2)]).buffer(24, cap_style='flat'))
ro_all = shut(ro_road.buffer(.7, join_style='mitre'), 3)
strip('Reid Overpass', RO, ro_y, {'road': ro_road, 'concrete': ro_all.difference(ro_road)}, solid=[(RA - 6, RA + 14), (RB - 14, RB + 6)],
      hole=unary_union([ro_all.intersection(LineString([RO.interpolate(a), RO.interpolate(b)]).buffer(30, cap_style='flat')) for a, b in ((RA - 4, RA + 14), (RB - 14, RB + 4))]), flat=True, look='girder')
for s0, s1 in ((0, RA + 5), (RB - 5, RO.length)):
    c = [RO.interpolate(s) for s in np.arange(s0, s1 + 1, 4)]
    ramps += [dict(line=LineString(c).offset_curve(.9), prof=[round(ro_y[0] - s0, 1), 4, ro_y[2]], half=8.4, fall=3)]  # a steep bank: the slip roads stay down beside it

# The Gilmore Bridge, off O'Brien Highway over the yards.
GB = LineString([(1127, -834), (1261, -1045), (1290, -1090)])
gb_road = within(spans, (1120, -1085, 1295, -825)).intersection(BOX); gb_all = shut(unary_union([gb_road, within(raised, (1100, -1200, 1340, -810)).intersection(gb_road.buffer(6))]).intersection(BOX), 1.5)
gb_y = [(0, 3.1), (75, 6.3), (300, 8.4)]
strip('Gilmore Bridge', GB, level([(-24, 2)] + gb_y), {'road': gb_road, 'concrete': gb_all.difference(gb_road)}, solid=[(-20, 52)], hole=gb_all.intersection(LineString([(1127, -834), GB.interpolate(52)]).buffer(25, cap_style='flat')), flat=True, look='girder')
ramps += [dict(line=LineString([(1086, -771), (1127, -834), GB.interpolate(12)]), prof=level([(0, 0), (6, 0), (75.2, 3.1), (99.2, 4.1)]), half=11, fall=12)]

# The Green Line on its viaduct past Lechmere.
green = [LineString(geo(e)) for e in tagged('railway', 'light_rail') if num(e['tags'].get('layer'), 0) > 0]
green = [l if l.coords[0][0] < l.coords[-1][0] else l.reverse() for l in lines(linemerge(green))]
green = [q for l in green for q in lines(l.intersection(BOX)) if q.length > 250]
gl = shut(unary_union([l.buffer(2.3, cap_style='flat') for l in green]), 2.5)
strip('Green Line', max(green, key=lambda l: l.length), level([(0, 7.6), (900, 7.6)]), {'bed': gl}, shut=True, look='viaduct')

# Footbridges over Storrow Drive.
def footway(name, pts, ys, wide=1.9):
    l = LineString(pts); d = [l.project(Point(p)) for p in pts]
    strip(name, l, level([(-20, ys[0][1])] + [(d[i], y) for i, y in ys] + [(l.length + 20, ys[-1][1])], 14), {'concrete': l.buffer(wide, cap_style='flat', join_style='round')}, look='foot')
def chain(name):
    m = [l for l in lines(linemerge([LineString(geo(e)) for e in ground if e['type'] == 'way' and e['tags'].get('name') == name and e['tags'].get('highway') == 'cycleway'])) if l.length > 30]
    return max(m, key=lambda l: l.length)
ap = chain('Frances Appleton Bridge'); ap = ap if ap.coords[0][0] > ap.coords[-1][0] else ap.reverse(); ac = list(ap.coords)
def arc(l, ramp, top): return [(0, .06), (ramp, top), (l.length - ramp, top), (l.length, .06)]
for name, l in (('Appleton Bridge', ap), ('Fiedler Footbridge', chain('Arthur Fiedler Footbridge'))):
    r = min(75, l.length * .4); top = min(5.6, r * .085)
    strip(name, l, level([(-10, .06)] + arc(l, r, top) + [(l.length + 10, .06)], 14), {'concrete': l.buffer(1.9, cap_style='flat')}, look='foot')
    say(name, int(l.length), [(round(x), round(z)) for x, z in (l.coords[0], l.coords[-1])], 'top', round(top, 1))
GO = LineString([(110, 973), (126, 1015), (139, 1036), (139, 1052), (144, 1067), (191, 1050), (236, 1034)])
strip('Gloucester Street Overpass', GO, level([(-10, .06), (0, .06), (55, 5.2), (102, 5.2), (GO.length, .06), (GO.length + 10, .06)], 14), {'concrete': GO.buffer(1.9, cap_style='flat', join_style='round')}, look='foot')
decks = unary_union([t['whole'] for t in strips if t['flat']]); holes = unary_union([t['hole'] for t in strips if t['hole'] is not None])

UP, DOWN = {'Longfellow Bridge', 'Charlestown Avenue', 'Boston University Bridge'}, {'Memorial Drive', 'First Street', 'Storrow Drive'}
def goes_along(l, m):
    """Not merely across: a short path under a bridge can lie wholly beneath the deck."""
    return abs(m.project(Point(l.coords[0])) - m.project(Point(l.coords[-1]))) > .5 * math.dist(l.coords[0], l.coords[-1])
def storey(t, l):
    """1 for what runs over, -1 for what runs under, 0 for the ground."""
    n = t.get('name')
    if n == 'Boston University Bridge' and t.get('bridge') != 'yes': return 0
    if n in UP or (n in ('Massachusetts Avenue', 'Memorial Drive') and t.get('bridge') == 'yes'): return 1
    if n == 'Memorial Drive' and l.centroid.x < -1800: return 1  # the ramps of the Reid Overpass
    if n in DOWN: return -1
    if t.get('highway') in ('footway', 'cycleway', 'path', 'steps') and any(l.intersection(q['whole']).length > .6 * l.length and goes_along(l, q['line']) for q in strips if not q['shut'] and q['name'] != 'Memorial Drive'): return 1
    return 0

paved = unary_union(paved + spans).difference(decks).intersection(BOX)
# Where the city's survey has no street (Boston, new streets) the centre line gets a width.
near = paved.buffer(3).difference(decks.buffer(1)); shapely.prepare(near)
extra = [LineString(geo(e)).difference(near).buffer(wide(e['tags']) / 2, cap_style='round') if storey(e['tags'], LineString(geo(e))) < 1
         else LineString(geo(e)).difference(unary_union([near, decks])).buffer(wide(e['tags']) / 2, cap_style='flat') for e in ways]
# The deck's road is carried on past the Boston end of the Longfellow, to where the streets from centre lines begin.
E1, E2 = LW.interpolate(X(EAST)), LW.interpolate(X(EAST) + 1)
last = deck_road.difference(past_line(LW, X(EAST), 700)).intersection(past_line(LW, X(EAST - 2), 400))
extra += [shapely.affinity.translate(last, (E2.x - E1.x) * k, (E2.y - E1.y) * k).difference(unary_union([decks, bed])) for k in range(1, 11)]
extra = unary_union([g for g in extra if not g.is_empty]).intersection(BOX)
road = unary_union([paved, extra]).difference(unary_union(islands).buffer(0)).difference(unary_union([holes, west]))
say('streets')

walk['concrete'] = [g.difference(decks) for g in walk['concrete']] + islands + [extra.buffer(3).difference(road)]
walk['path'] += [g.simplify(.08) for g, _ in city('Public_Footpaths')]
feet_up = []
lots = [g.simplify(.1) for g, _ in city('Parking_Lots')]
plaza = [g.simplify(.1) for g, _ in city('Plazas')]
grass, pitch = [], []
for e in ground:
    t = e['tags']; l, u = t.get('leisure'), t.get('landuse')
    if e['type'] == 'node' or t.get('indoor') == 'yes': continue
    if l in ('park', 'garden', 'playground', 'pitch', 'dog_park', 'common') or u in ('grass', 'recreation_ground', 'cemetery'):
        a = area(e)
        if a: (pitch if l == 'pitch' else grass).append(a.simplify(.1))
    elif t.get('highway') == 'pedestrian' and (t.get('area') == 'yes'):
        a = area(e)
        if a: plaza.append(a)
feet = [e for e in ground if e['type'] == 'way' and e['tags'].get('highway') in ('footway', 'cycleway', 'path', 'pedestrian', 'steps')
        and e['tags'].get('tunnel') in (None, 'no') and e['tags'].get('indoor') != 'yes' and num(e['tags'].get('layer'), 0) >= 0
        and e['tags'].get('area') != 'yes' and len(geo(e)) > 1]
walk['path'] += [LineString(geo(e)).buffer(1.6 if e['tags']['highway'] in ('cycleway', 'pedestrian') else 1.0, cap_style='flat', quad_segs=2)
                 for e in feet if e['tags'].get('footway') not in ('sidewalk', 'crossing') and not storey(e['tags'], LineString(geo(e)))]

# The Grand Junction freight track: a bed of gravel along Vassar Street, broken by the streets it crosses.
rail = unary_union([LineString(geo(e)) for e in tagged('railway', 'rail') if e['tags'].get('name') == 'Grand Junction Running Track' and e['tags'].get('tunnel') in (None, 'no')]).intersection(BOX)
freight = [l.simplify(.15) for l in lines(linemerge(rail)) if l.length > 20]
walk['gravel'] = [rail.buffer(2.1, cap_style='flat')]
say('freight track', [int(l.length) for l in freight])

river = water
SNAP = 1 / UNIT
def fit(g): return shapely.set_precision(shapely.make_valid(g).buffer(0), SNAP)
def cut(layers, taken=None):  # noqa
    """Each layer without what the layers before it cover."""
    got = {}
    for name, parts in layers:
        g = fit(unary_union(parts).intersection(BOX))
        if taken is not None: g = fit(g.difference(taken))
        got[name] = g = MultiPolygon([p for p in polys(g) if p.area > .3])
        taken = g if taken is None else unary_union([taken, g])
        say(name, len(g.geoms), int(g.area))
    return got, taken
kinds, taken = cut([('road', [road]), ('brick', walk['brick']), ('concrete', walk['concrete']), ('water', [water.difference(rail.buffer(2.1))]), ('gravel', walk['gravel']), ('path', walk['path'])], fit(holes))
# The rest is slow and nothing below needs it before the end, so it is cut on the side (shapely lets other threads run).
aside = ThreadPoolExecutor(1).submit(cut, [('plaza', plaza), ('lot', lots), ('pitch', pitch), ('grass', grass), ('yard', [BOX])], taken)
road, water = kinds['road'], kinds['water']

# Kerbs: every edge of the road that is not the edge of the map. Shores: every edge of the water.
rim = BOX.boundary.buffer(.3)
kerbs = lines(linemerge(lines(road.boundary.difference(rim))))
shores = lines(linemerge(lines(water.boundary.difference(rim))))
# Bridges: what stands where the river would be. Their sides get arches and a railing, not a sea wall.
deck = unary_union([p for p in polys(unary_union([road, kinds['concrete'], kinds['brick'], kinds['path'], kinds['gravel']]).intersection(river)) if p.area > 60])
deck = deck.buffer(.3); decks, banks = [], []
for l in shores: decks += lines(l.intersection(deck)); banks += lines(l.difference(deck))
decks, shores = [l for l in lines(linemerge(decks)) if l.length > 1], lines(linemerge(banks))
say('flat bridges', len(decks))
# No railing along the water where a bridge leaves the bank at street height.
free = unary_union([t['whole'].buffer(.5) for t in strips if t['look'] == 'girder'])
rails, decks = lines(unary_union(shores).difference(free)), [q for l in decks for q in lines(l.difference(free))]

# ---------------------------------------------------------------- buildings
class B: pass
osm = []
for e in built:
    a = area(e)
    if a is None or a.area < 6 or e['tags'].get('location') == 'underground' or e['tags'].get('building') in ('roof', 'no', 'construction'): continue
    if num(e['tags'].get('layer'), 0) < 0 or e['tags'].get('name') == 'Charles/MGH': continue
    if a.centroid.distance(LW) < 45 and river.contains(a.centroid): continue  # the bridge's own towers
    b = B(); b.g, b.t, b.part = a, e['tags'], 'building:part' in e['tags']; osm.append(b)
# These are modelled by hand (src/landmarks.js): 1 keeps the outline as something to bump into, 2 only on the little map.
BYHAND = {'32 Stata Center': 1, '54 Green Building': 2, 'W16 Kresge Auditorium': 1, 'W15 MIT Chapel': 1}
own = unary_union([b.g for b in osm if not b.part and b.t.get('name') in BYHAND]); portico = Point(-468.3, 329.7)
osm = [b for b in osm if not (b.part and (b.g.intersection(own).area > .5 * b.g.area or (b.g.area < 120 and b.g.contains(portico))) and b.t.get('height') != '3')]
whole, parts = [b for b in osm if not b.part], [b for b in osm if b.part and b.t['building:part'] != 'no']
def tall(t, d):
    h = num(t.get('height'))
    if h: return h
    n = num(t.get('building:levels'))
    return n * 3.5 + 1 if n else d
def low(t):
    h = num(t.get('min_height'))
    return h if h is not None else (num(t.get('building:min_level'), 0) * 3.5)
def join(small, tree, pool):
    """The one of pool that covers most of small, and how much of it."""
    best, much = None, 0
    for i in tree.query(small, predicate='intersects'):
        s = pool[i].g.intersection(small).area / small.area
        if s > much: best, much = pool[i], s
    return best, much
wt = STRtree([b.g for b in whole])

raw = []
for g, p in city('Buildings'):
    if p.get('TYPE') == 'RUIN' or not p.get('TOP_GL'): continue
    for q in polys(g):
        if q.area < 8: continue
        b = B(); b.g = q.simplify(.12); b.eave = (p.get('ELEV_GL') or p['TOP_GL']) * FT; b.top = p['TOP_GL'] * FT
        o, s = join(q, wt, whole); b.t = o.t if s > .4 else {}
        if q.area > 200 and s < .1 and wt.query(q.buffer(60)).size: continue  # surveyed in 2018, gone from the map since
        h = num(b.t.get('height'))
        if h and h > b.top * 1.3 and s > .7: b.eave = b.top = h
        raw.append(b)
ct = STRtree([b.g for b in raw]); seen = unary_union([b.g for b in raw]); shapely.prepare(seen)
new = 0
for b in whole:
    if b.g.intersection(seen).area < .4 * b.g.area:
        for q in polys(b.g.difference(seen)):
            if q.area < 12: continue
            c = B(); c.g, c.t = q.simplify(.12), b.t
            c.top = c.eave = tall(b.t, 12 if b.t.get('building') in ('apartments', 'residential', 'terrace', 'yes') and boston(q.centroid.x, q.centroid.y) else 8); raw.append(c); new += 1
# Where the map knows a building's parts, they stand instead of the one plain block.
pu = unary_union([p.g for p in parts]); shapely.prepare(pu)
kept = [b for b in raw if b.g.intersection(pu).area < .5 * b.g.area]
gone = [b for b in raw if b.g.intersection(pu).area >= .5 * b.g.area]
gt = STRtree([b.g for b in gone]); used = 0
for p in parts:
    host, s = join(p.g, gt, gone)
    if not host or s < .3: continue
    c = B(); c.g = p.g.simplify(.08) if p.g.geom_type == 'Polygon' else max(polys(p.g), key=lambda q: q.area)
    c.t = {**host.t, **{k: v for k, v in p.t.items()}}; c.low = low(p.t); c.top = c.eave = tall(p.t, host.eave)
    if c.top <= c.low: continue
    kept.append(c); used += 1
say('buildings', len(kept), 'only on OSM', new, 'parts', used)
# In Cambridge the city's surveyed models (tools/models.py) stand instead, where the map still has a building.
models = load('models.json') if os.path.exists(os.path.join(RAW, 'models.json')) else []
MADE_OF = {'Marriott Hotel': 1, '3 Cambridge Center': 1, '4 Cambridge Center': 1, '10 Cambridge Center': 1, 'Whitehead': 1, 'One Broadway': 4, 'David H. Koch': 3}  # known by sight, where OSM does not say
fresh, skipped = 0, Counter(); pool = list(kept); kt = STRtree([b.g for b in pool]); lost = set()
MAIN = re.compile(r'([1-8]|10|11|14)( |$)|MIT Building')  # MIT's main group, which the porticos are fitted to
for mo in models:
    roofs = [Polygon([(p[0], p[2]) for p in f[1]], [[(p[0], p[2]) for p in r] for r in f[2:]]).buffer(0) for f in mo['faces'] if not f[0]]
    foot = unary_union(roofs).buffer(.1, join_style='mitre').buffer(-.1, join_style='mitre')
    top = max((p[1] for f in mo['faces'] for p in f[1]), default=0)
    if foot.area < 12 or top - mo['base'] < 2.5 or 'E14' in mo['name']: skipped['small'] += 1; continue
    if own.intersection(foot).area > .2 * foot.area: skipped['by hand'] += 1; continue
    hits = [(pool[k].g.intersection(foot).area, pool[k]) for k in kt.query(foot, predicate='intersects') if k not in lost]
    if sum(a for a, _ in hits) < .3 * foot.area: skipped['gone'] += 1; continue  # gone since the survey, or built over
    # An older survey does not know what has been built since.
    host = max(hits, key=lambda o: o[0])[1]
    if any(b.t.get('roof:shape') == 'dome' or MAIN.match(b.t.get('name', '')) and -660 < b.g.centroid.x < -300 and 180 < b.g.centroid.y < 480 for a, b in hits if a > 20): skipped['main group'] += 1; continue
    if host.top > top * 1.35 and mo['date'] < '2020' and host.t: skipped['older'] += 1; continue
    for a, b in hits:
        if a > .5 * b.g.area: kept.remove(b); lost.add(pool.index(b))
        elif a > 2: b.g = max(polys(b.g.difference(foot.buffer(.1))), key=lambda q: q.area)
    c = B(); c.g, c.t, c.faces = foot.simplify(.1), dict(host.t), mo['faces']; c.low, c.top = mo['base'], top; fresh += 1
    # The roof most of the walls reach is the one the floors are counted to.
    reach = Counter()
    for k, r, *_ in mo['faces']:
        if k: reach[round(max(p[1] for p in r))] += math.dist((r[0][0], r[0][2]), (r[len(r) // 2][0], r[len(r) // 2][2])) * (max(p[1] for p in r) - min(p[1] for p in r))
    c.eave = max(reach, key=reach.get) if reach else top
    c.made = next((v for k, v in MADE_OF.items() if k in mo['name']), None); kept.append(c)
say('surveyed models', fresh, 'of', len(models), dict(skipped))

HOUSE = {'house', 'detached', 'semidetached_house', 'terrace', 'residential', 'garage', 'shed', 'garages'}
def colour(v):
    v = (v or '').strip().lower()
    named = {'brown': '#7a5a44', 'red': '#8e4a3c', 'white': '#dcdad2', 'grey': '#8e9092', 'gray': '#8e9092', 'black': '#34363a', 'tan': '#c0a988', 'beige': '#cfc2a6', 'silver': '#b4bac0', 'yellow': '#d3b250', 'blue': '#5b7690', 'green': '#6c8570', 'orange': '#c07a45'}
    v = named.get(v, v)
    if len(v) == 4 and v[0] == '#': v = '#' + ''.join(c * 2 for c in v[1:])
    try: return int(v[1:], 16) if len(v) == 7 and v[0] == '#' else -1
    except ValueError: return -1
# styles: 0 wooden house, 1 brick, 2 limestone, 3 glass, 4 concrete, 5 metal panels and glass
def style(b, seed):
    m, k, n, a = (b.t.get('building:material') or '').lower(), b.t.get('building', ''), b.t.get('name', ''), b.g.area
    for w, s in (('brick', 1), ('limestone', 2), ('stone', 2), ('masonry', 2), ('glass', 3), ('concrete', 4), ('cement', 4), ('metal', 5), ('alum', 5), ('wood', 0)):
        if w in m: return s
    if boston(b.g.centroid.x, b.g.centroid.y): return 1
    # The mix is that of the buildings in tools/looks.json, by size.
    if k in HOUSE or (a < 260 and b.top < 14): return 0 if seed % 10 < 8 else 1
    if k in ('university', 'college', 'dormitory'): return (2, 2, 4, 1, 1)[seed % 5]
    if b.top > 24: return (1, 5, 3, 1, 2, 1, 4, 5, 3, 1)[seed % 10]
    if a < 500: return (0, 1)[seed % 2]
    return (1, 1, 4, 1, 1, 1, 4, 1, 1, 2)[seed % 10]

def enc(c):
    """A line of points as whole numbers, each from the one before."""
    a = np.rint(np.asarray(c)[:, :2] * UNIT).astype(int)
    keep = np.r_[True, np.any(np.diff(a, axis=0) != 0, axis=1)]; a = a[keep]
    return np.vstack((a[:1], np.diff(a, axis=0))).ravel().tolist()
def rings(p):
    p = shapely.geometry.polygon.orient(p)
    return [enc(r.coords[:-1]) for r in [p.exterior, *p.interiors] if len(r.coords) > 3]

names, name_at = [], {}
def called(n):
    if not n: return -1
    if n not in name_at: name_at[n] = len(names); names.append(n)
    return name_at[n]
# What was seen in street photos goes before any guess.
MATTER = ['wood', 'brick', 'stone', 'glass', 'concrete', 'metal']
with open(os.path.join(ROOT, 'tools/looks.json')) as f: looks = [dict(l, p=Point(l['at']), used=0) for l in json.load(f)['buildings']]
stops = [[round(v, 1) for v in xz(e['lon'], e['lat'])] for e in ground if e['type'] == 'node' and e['tags'].get('railway') == 'subway_entrance']
houses = []
for b in kept:
    pieces = polys(b.g)
    for q in pieces:
        if q.area < 6 or not q.intersects(BOX): continue
        c = q.centroid; seed = int(abs(c.x * 7.3 + c.y * 13.7) * 10) % 9973
        mine = [l for l in looks if q.contains(l['p'])]
        st, lo = style(b, seed), getattr(b, 'low', 0)
        row = {'r': rings(q), 'h': round(b.eave, 1), 's': st, 'd': seed}
        if not row['r']: continue
        if lo: row['l'] = round(lo, 1)
        for k, f in (('c', 'building:colour'), ('t', 'roof:colour')):
            v = colour(b.t.get(f))
            if v >= 0: row[k] = v
        sh = b.t.get('roof:shape'); mr = q.minimum_rotated_rectangle
        if sh == 'dome': row['o'] = [round(num(b.t.get('roof:height'), math.sqrt(q.area / math.pi)), 1)]
        elif mr.geom_type == 'Polygon' and q.area / mr.area > .86 and q.area < 420 and b.top < 17 and (sh in ('gabled', 'half-hipped', 'saltbox', 'quadruple_saltbox') or (st == 0 and not sh and b.top - b.eave > 1)):
            m = list(mr.exterior.coords)[:4]
            if math.dist(m[0], m[1]) < math.dist(m[1], m[2]): m = m[1:] + m[:1]   # the ridge runs along the first side
            row['g'] = enc(m); up = max(1.2, min(4, b.top - b.eave)); row['u'] = round(up, 1)
        n = b.t.get('name', '')
        if n in BYHAND: row['x'] = BYHAND[n]
        if n == 'E14 Media Lab': row['s'], row['c'] = 3, 0xe4e8e8
        if q.area < 14 and b.top < 4.5 and any(q.distance(Point(p)) < 40 for p in stops): row['s'] = 3  # a station's lift is of glass
        # MIT's main group is all of one stone and one height.
        if re.match(r'([1-8]|10|11|14)( |$)|MIT Building', n) and -660 < c.x < -300 and 180 < c.y < 480: row['s'], row['c'], row['h'] = 2, 0xc4bdae, min(row['h'], 24 if '10' not in n else 31)
        if n: row['n'] = called(n)
        if hasattr(b, 'faces'):
            if q is not max(pieces, key=lambda o: o.area): row['x'] = 1; houses.append(row); continue  # another piece of it: an outline to bump into
            # Most of it is upright rectangles (q, height in tenths: each from the foot where the last one ended, to its other foot, then
            # bottom and top from the last one's) and level roofs (p: height, rings). The rest is in f.
            f, level_, plain, UP_ = [], [], [], 10
            for k, *rs in b.faces:
                g = [np.rint(np.array(r) * UNIT).astype(int) for r in rs]; u = g[0]
                if k and len(rs) == 1 and len(u) == 4 and len({tuple(p) for p in u[:, [0, 2]]}) == 2 and np.ptp(np.sort(u[:, 1])[:2]) < 3 and np.ptp(np.sort(u[:, 1])[2:]) < 3:
                    lo = np.sort(u[:, 1])[1]; m = next((m for m in range(4) if u[m][1] <= lo and u[m - 3][1] <= lo), None)
                    if m is not None and tuple(u[m][[0, 2]]) != tuple(u[m - 3][[0, 2]]): plain.append((tuple(map(int, u[m][[0, 2]])), tuple(map(int, u[m - 3][[0, 2]])), round(u[:, 1].min() / UNIT * UP_), round(u[:, 1].max() / UNIT * UP_))); continue
                if not k and all(np.ptp(q[:, 1]) < 3 for q in g): level_.append([round(float(np.median(u[:, 1])) / UNIT * UP_), *[enc(q[:, [0, 2]] / UNIT) for q in g]]); continue
                f.append((k, g))
            if f:  # each corner once (v), and faces by how far back in that list their corners are: 0 is a new one
                seen_, corners, row['f'] = {}, [], []
                for k, g in f:
                    one = [k]
                    for q in g:
                        ids = []
                        for c3 in map(tuple, q.tolist()):
                            if c3 not in seen_: seen_[c3] = len(corners); corners.append(c3); ids.append(0)
                            else: ids.append(len(corners) - seen_[c3])
                        one.append(ids)
                    row['f'].append(one)
                row['v'] = np.diff(np.array(corners), axis=0, prepend=0).ravel().tolist()
            if level_: row['p'] = level_
            q, at, y, starts = [], (0, 0), (0, 0), defaultdict(list)
            for w in sorted(plain, key=lambda w: (w[2], w[3])): starts[w[0]].append(w)
            left = len(plain)
            while left:
                w = starts[at].pop(0) if starts.get(at) else next(v for v in starts.values() if v).pop(0); left -= 1
                q += [w[0][0] - at[0], w[0][1] - at[1], w[1][0] - w[0][0], w[1][1] - w[0][1], w[2] - y[0], w[3] - y[1]]; at, y = w[1], w[2:]
            if q: row['q'] = q
            row.pop('g', None); row.pop('u', None)
            if b.made is not None and not b.t.get('building:material'): row['s'] = b.made
        for l in mine:
            l['used'] += 1; row['s'], row['c'] = MATTER.index(l['of']), colour(l['colour'])
            if 'floors' in l: row['j'] = l['floors']
            if 'bay' in l: row['w'] = l['bay']
            if 'edge' in l: row['y'] = l['edge']
            if 'base' in l: row['e'] = [MATTER.index(l['base'][0]), colour(l['base'][1])]
            if 'high' in l and not hasattr(b, 'faces'): row['h'] = l['high']
        houses.append(row)
say('looks', len(looks), 'of which not on just one building:', [l['at'] for l in looks if l['used'] != 1])
solid = unary_union([b.g for b in kept if getattr(b, 'low', 0) < 2.5]); shapely.prepare(solid)

# ---------------------------------------------------------------- the street graph
used_by = Counter()
for e in ways:
    for n in set(e['nodes']): used_by[n] += 1
    used_by[e['nodes'][0]] += 1; used_by[e['nodes'][-1]] += 1
node_id, nodes = {}, []
def node(n, p):
    if n not in node_id: node_id[n] = len(nodes); nodes.append(p)
    return node_id[n]
def tops(ks): return unary_union([fit(t['kinds']['road']) for t in strips if 'road' in t['kinds'] and t['name'] in ks])
roads = {0: road, 1: unary_union([road, tops({'Longfellow Bridge', 'Harvard Bridge', 'Gilmore Bridge', 'BU Bridge', 'Reid Overpass'})]).buffer(.05), -1: unary_union([road, tops({'Memorial Drive'})]).buffer(.05)}
roads = {k: g if g.is_valid else unary_union(polys(shapely.make_valid(g))) for k, g in roads.items()}
edges_of = {k: g.boundary for k, g in roads.items()}
for g in (*roads.values(), *edges_of.values()): shapely.prepare(g)
def reach(p, d, edge):
    """How far the road goes from p along d."""
    ray = LineString([p, (p[0] + d[0] * 16, p[1] + d[1] * 16)]).intersection(edge)
    return min((Point(p).distance(g) for g in getattr(ray, 'geoms', [ray]) if not g.is_empty), default=16)
edges, INNER = [], BOX.buffer(-3, join_style='mitre')
for e in ways:
    t, c = e['tags'], geo(e); back = t.get('oneway') == '-1'; ids = e['nodes']
    if back: c, ids = c[::-1], ids[::-1]
    cut = [i for i, n in enumerate(ids) if i in (0, len(ids) - 1) or used_by[n] > 1]
    for i, j in zip(cut, cut[1:]):
        whole = LineString(c[i:j + 1]); l = whole if BOX.contains(whole) else max(lines(whole.intersection(INNER)), key=lambda q: q.length, default=None)  # a street that leaves the map is cut at its edge
        if l is None or l.length < (.5 if l is whole else 12): continue
        if l is not whole and whole.project(Point(l.coords[0])) > whole.project(Point(l.coords[-1])): l = l.reverse()
        p = l.coords; na, nb = [n if math.dist(q, r) < .01 else ('edge', e['id'], i, n) for n, q, r in ((ids[i], p[0], c[i]), (ids[j], p[-1], c[j]))]
        L, R = [], []; up = storey(t, l)
        for f in (.3, .4, .5, .6, .7):
            q, r = l.interpolate(f, normalized=True), l.interpolate(min(1, f + .02), normalized=True)
            d = math.dist((q.x, q.y), (r.x, r.y)) or 1; ux, uz = (r.x - q.x) / d, (r.y - q.y) / d
            if roads[up].contains(q): R.append(reach((q.x, q.y), (-uz, ux), edges_of[up])); L.append(reach((q.x, q.y), (uz, -ux), edges_of[up]))
        w = wide(t) / 2
        x = B(); x.a, x.b = node(na, p[0]), node(nb, p[-1]); x.l, x.t, x.up = l, t, up
        x.R, x.L = (min(np.median(R), w + 5), min(np.median(L), w + 5)) if R else (w, w)
        x.one = t.get('oneway') in ('yes', '-1') or t['highway'].startswith('motorway') or t.get('junction') == 'roundabout'
        edges.append(x)
at = defaultdict(list)
for i, x in enumerate(edges): at[x.a].append(i); at[x.b].append(i)
say('graph', len(nodes), len(edges))

# ---------------------------------------------------------------- signals
sig = [Point(xz(e['lon'], e['lat'])) for e in ground if e['type'] == 'node' and e['tags'].get('highway') == 'traffic_signals']
joints = [i for i in at if len(at[i]) > 2 and any(Point(nodes[i]).distance(s) < 26 for s in sig)]
groups = polys(unary_union([Point(nodes[i]).buffer(13) for i in joints])); signals = []
group_of = {i: k for k, g in enumerate(groups) for i in joints if g.contains(Point(nodes[i]))}
first = {}
for i, x in enumerate(edges):
    for end, other, fwd in ((x.b, x.a, True), (x.a, x.b, False)):
        k = group_of.get(end)
        if k is None or group_of.get(other) == k or (not fwd and x.one) or x.l.length < 14: continue
        l = x.l if fwd else LineString(list(x.l.coords)[::-1])
        gap = max((max(edges[j].R, edges[j].L) for j in at[end] if j != i), default=5) + 4
        s = max(3, l.length - min(gap, 16)); q, r = l.interpolate(s - 2), l.interpolate(s)
        a = math.atan2(r.y - q.y, r.x - q.x); first.setdefault(k, a)
        d = abs((a - first[k] + math.pi / 2) % math.pi - math.pi / 2)
        signals.append([i, int(fwd), round(s, 1), round(r.x, 1), round(r.y, 1), round(a, 3), int(d > math.pi / 4), k, round(x.R if fwd else x.L, 1)])

# ---------------------------------------------------------------- paint
zebra = []
for e in feet:
    t = e['tags']
    if (t.get('footway') == 'crossing' or t.get('path') == 'crossing' or t.get('cycleway') == 'crossing') and t.get('crossing') != 'unmarked' and t.get('crossing:markings') != 'no':
        zebra += [l for l in lines(LineString(geo(e)).intersection(road)) if l.length > 3]
keep_off = [l.buffer(2.6, cap_style='flat') for l in zebra]
for i in at:
    if len(at[i]) > 2: keep_off.append(Point(nodes[i]).buffer(max(max(edges[j].R, edges[j].L) for j in at[i]) + 1.5))
keep_off = unary_union(keep_off); shapely.prepare(keep_off)
paint = []  # [kind, line]: 0 yellow pair, 1 white dashes, 2 white line, 3 bike lane, 4 parked cars
def draw(k, l, off=0, least=4, back=False, up=0):
    if off: l = l.offset_curve(off)
    if back: l = l.reverse()  # the arrows in a lane point the way it goes
    for q in lines(l.difference(keep_off).intersection(roads[up])):
        if q.length > least: paint.append([k, enc(q.simplify(.05).coords), up])
for x in edges:
    t, h = x.t, x.t['highway']; W2 = x.R + x.L; mid = (x.R - x.L) / 2   # + is to the right; offset_curve + is to the right here (z points down)
    if W2 < 5.5: continue
    def lane(side):
        v = t.get('cycleway:' + side) or t.get('cycleway:both') or (t.get('cycleway') if not x.one or side == 'right' else None)
        return v in ('lane', 'track', 'opposite_lane')
    rb, lb = lane('right'), lane('left')
    big = h in ('primary', 'secondary', 'tertiary', 'trunk')
    if not x.one and big: draw(0, x.l, mid if abs(mid) < 2.5 else 0, up=x.up)
    n = num(t.get('lanes'), 2)
    if x.one and n >= 2 and big:
        for i in range(1, int(n)): draw(1, x.l, mid + (i - n / 2) * 3.2, up=x.up)
    elif not x.one and n >= 4:
        for s in (-1, 1): draw(1, x.l, mid + s * 3.3, up=x.up)
    park = 2.3 if (h in ('residential', 'unclassified') and W2 > 8) or (h in ('secondary', 'tertiary') and W2 > 14.5) else 0
    if x.t.get('bridge') == 'yes' or h in ('trunk', 'motorway'): park = 0
    for s, on, reach_ in ((1, rb, x.R), (-1, lb, x.L)):
        if on and reach_ > 4.4: draw(3, x.l, s * (reach_ - park - 1.0), back=s < 0 and not x.one, up=x.up); draw(2, x.l, s * (reach_ - park - 1.85), up=x.up)
        if park and not (h == 'residential' and x.one and W2 < 9.5 and s < 0): draw(4, x.l, s * (reach_ - 1.15), 8, up=x.up)

# ---------------------------------------------------------------- trees, walks, docks
for e in ground:
    if e['type'] == 'node' and e['tags'].get('natural') == 'tree': trees.append(xz(e['lon'], e['lat']))
grid, wood = set(), []
for x, z in trees:
    k = (int(x // 3), int(z // 3)); p = Point(x, z)
    if any((k[0] + a, k[1] + b) in grid for a in (-1, 0, 1) for b in (-1, 0, 1)): continue
    if not BOX.contains(p) or road.contains(p) or water.contains(p) or solid.distance(p) < 1.2: continue
    grid.add(k); wood += [round(x * 10), round(z * 10)]
walks = []
keep_out = unary_union([solid, holes])
for up in (0, 1):
    some = [LineString(geo(e)) for e in feet if e['tags']['highway'] != 'steps' and e['tags'].get('footway') != 'crossing' and max(0, storey(e['tags'], LineString(geo(e)))) == up]
    for l in lines(linemerge(some)):
        for q in lines(l.intersection(BOX).difference(solid if up else keep_out)):
            if q.length > 25: walks.append([enc(q.simplify(.2).coords), up])
docks = []
et = STRtree([x.l for x in edges])
def beside(p):
    x = edges[et.nearest(p)]; s = x.l.project(p); q, r = x.l.interpolate(max(0, s - 1)), x.l.interpolate(min(x.l.length, s + 1))
    return x, x.l.interpolate(s), math.atan2(r.y - q.y, r.x - q.x)
for e in ground:
    t = e['tags']
    if e['type'] == 'node' and t.get('amenity') == 'bicycle_rental':
        p = Point(xz(e['lon'], e['lat']))
        if BOX.contains(p): docks.append([round(p.x, 1), round(p.y, 1), round(beside(p)[2], 3), int(min(23, num(t.get('capacity'), 15))), called(t.get('name', 'Bike dock'))])

# ---------------------------------------------------------------- places to fly to
# ---------------------------------------------------------------- shops and doors
def ground_floors():
    wet = water.buffer(0); shapely.prepare(wet)
    def outside(b):
        """The straight stretches of a building's wall that reach the ground with open air before them: a, b, the way out."""
        g = max(polys(b.g), key=lambda q: q.area).simplify(.15); g = shapely.geometry.polygon.orient(g); c = list(g.exterior.coords); feet = None
        if hasattr(b, 'faces'):
            feet = shapely.MultiLineString([LineString([(p[0], p[2]) for p in f[1]]) for f in b.faces if f[0] and min(p[1] for p in f[1]) < .5 and max(p[1] for p in f[1]) > 3])
        for p, q in zip(c, c[1:]):
            l = math.dist(p, q)
            if l < 1.8: continue
            n = ((q[1] - p[1]) / l, -(q[0] - p[0]) / l)
            if g.contains(Point((p[0] + q[0]) / 2 + n[0] * .3, (p[1] + q[1]) / 2 + n[1] * .3)): n = (-n[0], -n[1])
            if feet is not None and (feet.is_empty or np.mean(shapely.distance(feet, shapely.points(np.linspace(p, q, 14))) < .3) < .92): continue
            yield p, q, l, n
    def clear(p, q, n, u0, u1, far=1.3):
        """Whether nothing is built before this stretch, nor is it over water."""
        l = math.dist(p, q)
        for u in (u0 + .3, (u0 + u1) / 2, u1 - .3):
            o = Point(p[0] + (q[0] - p[0]) * u / l + n[0] * far, p[1] + (q[1] - p[1]) * u / l + n[1] * far)
            if solid.contains(o) or wet.contains(o) or not BOX.contains(o): return False
        return True
    def street_off(x, z): p = Point(x, z); return p.distance(edges[et.nearest(p)].l)
    low_ones = [b for b in kept if getattr(b, 'low', 0) < 1 and b.t.get('name') not in BYHAND and b.top > 3.6]
    lt = STRtree([b.g for b in low_ones]); walls_of, taken_up, served = {}, defaultdict(list), set()
    def walls(k):
        if k not in walls_of: walls_of[k] = list(outside(low_ones[k]))
        return walls_of[k]
    def free(k, i, u0, u1): return all(u1 < a or u0 > b for a, b in taken_up[k, i])
    def spot(x, z, wide, reach, least):
        """The best stretch of wall for something at x, z: near it, and near a street."""
        best = None
        for k in lt.query(Point(x, z).buffer(reach)):
            for i, (p, q, l, n) in enumerate(walls(k)):
                w = min(wide, l - .5)
                if w < least: continue
                u = max(w / 2 + .25, min(l - w / 2 - .25, ((x - p[0]) * (q[0] - p[0]) + (z - p[1]) * (q[1] - p[1])) / l))
                for v in (u, u + w + .3, u - w - .3, u + 2 * w + .6, u - 2 * w - .6):
                    if v < w / 2 + .2 or v > l - w / 2 - .2 or not free(k, i, v - w / 2, v + w / 2): continue
                    at = (p[0] + (q[0] - p[0]) * v / l, p[1] + (q[1] - p[1]) * v / l); d = math.dist(at, (x, z))
                    if d > reach or (best and d + .5 * min(40, street_off(at[0] + n[0] * 2, at[1] + n[1] * 2)) >= best[0]) or not clear(p, q, n, v - w / 2, v + w / 2): continue
                    best = (d + .5 * min(40, street_off(at[0] + n[0] * 2, at[1] + n[1] * 2)), k, i, v, w, at, n)
        return best
    SHOP = {'restaurant': (0, 10), 'cafe': (1, 8), 'fast_food': (1, 7), 'ice_cream': (1, 6), 'bakery': (1, 7), 'bar': (2, 8), 'pub': (2, 9), 'bank': (3, 9), 'pharmacy': (3, 9), 'supermarket': (3, 14), 'hotel': (4, 8), 'museum': (4, 9), 'cinema': (4, 9), 'fitness_centre': (3, 9), 'gallery': (3, 7), 'post_office': (3, 7), 'dentist': (3, 6)}
    shops, seen_names, dropped = [], [], Counter()
    for e in sorted(load('osm_shops.json')['elements'], key=lambda e: e['id']):
        t = e['tags']; n = t.get('name'); kind = t.get('amenity') or t.get('shop') or t.get('tourism') or t.get('leisure')
        if not n or 'entrance' in t or kind in ('library', 'theatre', 'clinic', 'childcare', 'vacant', 'parking_entrance', 'loading_dock', None): continue
        if t.get('level') and not {'0', '1'} & set(t['level'].split(';')): dropped['upstairs'] += 1; continue
        b = e.get('bounds'); x, z = xz(e['lon'], e['lat']) if 'lat' in e else xz((b['minlon'] + b['maxlon']) / 2, (b['minlat'] + b['maxlat']) / 2)
        if not BOX.contains(Point(x, z)) or any(m == n[:8] and math.dist((x, z), o) < 60 for m, o in seen_names): continue
        look, wide = SHOP.get(kind, (3, 7)); s = spot(x, z, wide, 40 if 'lat' not in e or look == 4 else 17, 3.4)
        if not s: dropped['no wall near'] += 1; continue
        _, k, i, v, w, at, out = s; taken_up[k, i].append((v - w / 2 - .15, v + w / 2 + .15)); seen_names.append((n[:8], (x, z))); served.add(k)
        shops.append([round(at[0], 2), round(at[1], 2), round(math.atan2(out[1], out[0]), 3), round(w, 1), look, n])
    # Doors: 1 a glass one with a canopy, 0 the front door of a house with its steps.
    doors = []
    def door(k, i, v, w, at, out, kind): taken_up[k, i].append((v - w / 2, v + w / 2)); served.add(k); doors.append([round(at[0], 2), round(at[1], 2), round(math.atan2(out[1], out[0]), 3), kind])
    for e in load('osm_shops.json')['elements']:
        if e['tags'].get('entrance') not in ('yes', 'main', 'shop', 'secondary', 'home') or 'lat' not in e: continue
        s = spot(*xz(e['lon'], e['lat']), 2.8, 5, 2)
        if s: door(*s[1:], 0 if low_ones[s[1]].g.area < 260 else 1)
    mapped = len(doors)
    for k, b in enumerate(low_ones):
        if k in served or b.g.area < 38 or b.t.get('building') in ('garage', 'garages', 'shed', 'industrial', 'parking'): continue
        house, best = b.g.area < 420 and b.top < 17, None
        for i, (p, q, l, n) in enumerate(walls(k)):
            w = 2.2 if house else 3
            if l < w + .4: continue
            v = l * (.27 if int(p[0] * 7 + p[1] * 3) % 2 else .73) if house and l > 5.5 else l / 2; v = max(w / 2 + .1, min(l - w / 2 - .1, v)); at = (p[0] + (q[0] - p[0]) * v / l, p[1] + (q[1] - p[1]) * v / l)
            near, far = street_off(at[0] + n[0] * 2, at[1] + n[1] * 2), street_off(*at)
            if near < 32 and near < far - 1.2 and (not best or near - min(l, 12) * .2 < best[0]) and clear(p, q, n, v - w / 2, v + w / 2): best = (near - min(l, 12) * .2, k, i, v, w, at, n)
        if best: door(*best[1:], 0 if house else 1)
    say('shops', len(shops), dict(dropped), 'doors mapped', mapped, 'and guessed', len(doors) - mapped)
    return shops, doors
shops, doors = ground_floors()

PLACES = [  # name on the map, a line about it, OSM building name or [lat, lon]
    ('Kendall Square', 'Main Street, over the Red Line', [42.36245, -71.0862]),
    ('Stata Center', 'Frank Gehry, 2004', '32 Stata Center'), ('Great Dome', 'Killian Court and the Infinite Corridor', 'Great Dome'),
    ('Green Building', 'I. M. Pei, 1964', '54 Green Building'), ('Media Lab', 'Ames and Amherst Streets', 'E14 Media Lab'),
    ('Longfellow Bridge', 'The salt-and-pepper bridge to Boston', [42.36155, -71.0757]),
    ('Mass Ave Bridge', 'Measured in Smoots', [42.35475, -71.0914]), ('Kresge Oval', 'The auditorium and the chapel, Eero Saarinen, 1955', 'W16 Kresge Auditorium'),
    ('Simmons Hall', 'The sponge: Steven Holl, 2002', 'W79 Simmons Hall'), ('Briggs Field', 'Playing fields between Vassar Street and the river', [42.3563, -71.1030]),
    ('Central Square', 'Mass Ave at Prospect Street', [42.36535, -71.10345]), ('BU Bridge', 'The west end of Memorial Drive', [42.3536, -71.1103]), ('Technology Square', 'Main Street at Portland Street', '200 Technology Square'),
    ('Broad Canal', 'Kayaks below Third Street', [42.36275, -71.0822]), ('One Kendall Square', 'Brick mills on Hampshire Street', [42.3668, -71.0911]),
    ('Lechmere Canal', 'The fountain by First Street', [42.3684, -71.0760]), ('East Cambridge', 'Courthouse and triple-deckers', 'Middlesex County Courthouse')]
where = {b.t['name']: b.g.centroid for b in osm if 'name' in b.t}
places = []
for n, line, w in PLACES:
    p = where.get(w) if isinstance(w, str) else Point(xz(w[1], w[0]))
    if p is None: say('NO PLACE', n, w); continue
    x, q, a = beside(p); places.append([n, line, round(p.x, 1), round(p.y, 1), round(q.x, 1), round(q.y, 1), round(a, 3)])

skyline = []
for e in far:
    a = area(e)
    if a and not a.intersects(BOX):
        q = max(polys(a), key=lambda g: g.area).simplify(1); skyline.append([rings(q)[0], round(num(e['tags']['height'], 80)), round(low(e['tags']))])

kinds.update(aside.result()[0])
strips_out = []
for t in strips:
    ks, done = {}, None
    for k, g in t['kinds'].items():
        g = fit(g.intersection(BOX)); g = g if done is None else fit(g.difference(done)); done = g if done is None else unary_union([done, g])
        ks[k] = [rings(p) for p in polys(g) if p.area > .5]
    kb = lines(linemerge(lines(fit(t['kinds']['road'].intersection(BOX)).boundary.intersection(fit(t['kinds']['concrete'].intersection(BOX)).buffer(.1))))) if 'road' in t['kinds'] and 'concrete' in t['kinds'] else []
    fence = lines(fit(t['kinds']['bed']).boundary) if t['look'] == 'longfellow' else []
    strips_out.append(dict(name=t['name'], line=enc(t['line'].coords), prof=t['prof'], kinds=ks, whole=[rings(p) for p in polys(fit(t['whole'].intersection(BOX))) if p.area > 5], solid=[[round(v, 1) for v in q] for q in t['solid']],
                           flat=int(t['flat']), shut=int(t['shut']), look=t['look'], kerbs=[enc(l.coords) for l in kb if l.length > .5], fence=[enc(l.coords) for l in fence],
                           lid=[rings(p) for p in polys(fit(t['whole'].intersection(over)))] if t['name'] == 'Memorial Drive' else []))
out = {'unit': UNIT, 'box': [round(v, 1) for v in BOX.bounds], 'names': names,
       'ground': {k: [rings(p) for p in g.geoms] for k, g in kinds.items()},
       'kerbs': [enc(l.coords) for l in kerbs], 'shores': [enc(l.coords) for l in shores], 'decks': [enc(l.coords) for l in decks], 'rails': [enc(l.coords) for l in rails], 'strips': strips_out, 'ramps': [dict(line=enc(r['line'].coords), prof=r['prof'], half=r['half'], fall=r['fall']) for r in ramps],
       'holes': [rings(p) for p in polys(fit(holes))], 'red': [enc(l.coords) for l in red], 'freight': [enc(l.coords) for l in freight], 'green': [enc(l.coords) for l in green], 'buildings': houses, 'skyline': skyline,
       'nodes': [[round(v, 1) for v in p] for p in nodes],
       'edges': [[x.a, x.b, called(x.t.get('name')), int(x.one), round(num(x.t.get('lanes'), 1 if x.one else 2)), round(float(x.R), 1), round(float(x.L), 1),
                  list(MOTOR).index(x.t['highway']), enc(x.l.coords), x.up] for x in edges],
       'signals': signals, 'zebra': [enc(l.coords) for l in zebra], 'paint': paint, 'trees': wood, 'walks': walks, 'docks': docks, 'shops': shops, 'doors': np.rint(np.array(doors) * [UNIT, UNIT, 100, 1]).astype(int).ravel().tolist(), 'stops': stops, 'places': places}
os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, 'w') as f: json.dump(out, f, separators=(',', ':'))
say('done', os.path.getsize(OUT) // 1024, 'KB')
for k, v in out.items():
    if isinstance(v, (list, dict)): print(k, len(v), end='; ')
print('\nstyles', Counter(b['s'] for b in houses), 'gabled', sum('g' in b for b in houses), 'domes', sum('o' in b for b in houses), 'tallest', sorted((b['h'] for b in houses), reverse=True)[:8])
print(places); print('trees', len(wood) // 2)
