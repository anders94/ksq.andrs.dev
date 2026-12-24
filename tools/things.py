#!/usr/bin/env python3
"""What stands and lies in the street: manholes, drains, hydrants, bins, signs, poles and wires.

    things.py          reads data/raw/mapillary/things.json and data/raw/osm_things.json, writes public/data/things.json

The places are real, to a metre or two: made out by Mapillary in street photos, or mapped by OpenStreetMap volunteers.
Here the doubles are joined, and everything is moved to where it can stand: by the kerb, clear of walls, doors, trees
and the lines people walk on. The two sources stay apart in the file, as their licences ask.
"""
import json, math, os, random, sys
from collections import Counter, defaultdict
import numpy as np, shapely
from shapely.geometry import LineString, Point, Polygon
sys.dont_write_bytecode = True
from walls import HERE, MAP, RAW, Town, xz

OUT = os.path.join(HERE, '../public/data/things.json')
SEEN = '2017'  # older sightings may be gone
# What Mapillary calls it: our name, how far apart two of them are at least.
KINDS = {'object--street-light': ('lamp', 7), 'object--manhole': ('manhole', 2.2), 'object--catch-basin': ('drain', 6), 'object--water-valve': ('valve', 1.5), 'object--fire-hydrant': ('hydrant', 14), 'object--trash-can': ('bin', 5),
         'object--bench': ('bench', 3), 'object--support--utility-pole': ('pole', 9), 'object--junction-box': ('cabinet', 7), 'object--parking-meter': ('meter', 5), 'object--mailbox': ('mailbox', 8), 'object--bike-rack': ('rack', 2.5)}
OSM = {('amenity', 'bench'): ('bench', 1.5), ('amenity', 'waste_basket'): ('bin', 3), ('amenity', 'recycling'): ('bin', 3), ('emergency', 'fire_hydrant'): ('hydrant', 14), ('amenity', 'post_box'): ('mailbox', 4), ('amenity', 'bicycle_parking'): ('rack', 2.5),
       ('emergency', 'phone'): ('phone', 8), ('barrier', 'bollard'): ('bollard', .8), ('highway', 'bus_stop'): ('bus', 8), ('highway', 'street_lamp'): ('lamp', 4), ('man_made', 'manhole'): ('manhole', 2.2), ('man_made', 'street_cabinet'): ('cabinet', 5)}
# The signs that are drawn, in the order of the picture in src/things.js.
SIGNS = ['stop', 'no-entry', 'one-way-left', 'one-way-right', 'no-turn-on-red', 'pedestrians-crossing', 'no-left-turn', 'no-right-turn', 'no-u-turn', 'no-parking', 'parking-restrictions', 'maximum-speed-limit-20', 'maximum-speed-limit-25', 'maximum-speed-limit-30', 'yield', 'keep-right', 'no-heavy-goods-vehicles', 'bicycles-only']
SAME = {'no-stopping': 'no-parking', 'no-parking-or-no-stopping': 'no-parking', 'maximum-speed-limit-35': 'maximum-speed-limit-30'}
ARROWS = ['straight', 'left', 'right', 'split-left-or-straight', 'split-right-or-straight']
# Street lamps, and what they look like in our street photos: x, z and kind. A lamp is of the kind seen nearest on its own street.
LAMPS = ['cobra', 'bell', 'acorn', 'saucer', 'lantern']  # in the order of src/lamps.js
LOOKS = [[(525, -983), (535, -1030), (-1031, -655), (-976, -626), (433, -604), (457, -648), (481, -710), (-690, -492), (-636, -446), (-596, -424), (-552, -418), (-524, -384), (-1105, -103), (-944, -89), (-637, -54), (-583, -46), (-368, -45), (272, 25), (-747, 279), (-2117, -799), (-2069, -768), (-1999, -735), (-1952, -718), (-1881, -679), (-1834, -647), (-1762, -601), (-1718, -562), (-1132, -725), (-1083, -699), (-647, 218), (-1086, 340), (-979, 280), (-937, 255), (-885, 373), (-772, 297), (-734, 260), (-1546, 463), (-1509, 422), (-1471, 381), (-1704, 663), (-1671, 621), (-1640, 582), (-1762, 737), (-1295, 645), (-1176, 566), (-1375, 697), (-1663, 887), (-1605, 845), (-1056, 490), (-583, 173)],
         [(-80, -1061), (162, -1020), (752, -852), (756, -894), (727, -694), (746, -806), (-178, -438), (15, -401), (64, -411), (352, -438), (656, -388), (331, -349), (369, -362), (412, -338), (649, -318), (-228, -224), (195, -92), (215, -133), (235, -187), (629, -121), (645, -168), (-1089, -42), (-1033, 1), (-998, 36), (-956, 69), (35, 13), (199, 9), (325, 32), (366, 56), (473, 45), (-560, 489), (24, -95), (-1153, -91), (-1185, 42), (-1320, 211), (-837, 171), (-782, 193), (-754, 151), (-162, 182), (-26, 221), (-1390, 289), (-1355, 249), (-1265, 287), (-1227, 323), (-612, 348), (-123, 266), (-72, 240), (-58, 349), (-10, 328), (-1335, 508), (-1284, 472), (-1232, 440), (-1177, 400), (-575, 428), (-560, 480), (-304, 459), (-169, 397), (-122, 408), (-729, 651), (-669, 633), (-540, 537), (-1072, 807), (-978, 765), (-870, 716), (-793, 680), (-1938, 948), (-1301, 906), (-1214, 867), (-1762, 1005), (-1645, 991), (-1538, 984), (-1597, -457)],
         [(-13, -1046), (210, -1010), (281, -996), (370, -980), (430, -971), (-1452, 763)],
         [(-192, -109), (-183, -148), (-155, -89), (-117, -107), (-71, -140), (-15, -112), (-132, -7), (-64, 7), (-18, 4), (74, -67), (89, -3), (-423, -52), (-1374, -281), (-1322, -238), (-1424, -313), (-1499, -378), (-1380, 538)],
         [(-516, -40)]]
KERB = {'lamp': .6, 'hydrant': .55, 'pole': .5, 'meter': .5, 'mailbox': .75, 'bin': .75, 'cabinet': .85, 'sign': .5, 'bus': .5, 'rack': .8}  # how far behind the kerb each stands
WIDE = {'lamp': .16, 'hydrant': .25, 'pole': .2, 'meter': .12, 'mailbox': .4, 'bin': .35, 'cabinet': .55, 'sign': .1, 'bus': .1, 'rack': .5, 'bench': .85, 'phone': .3, 'bollard': .12}

def join(items, apart):
    """Sightings closer together than that are one thing, at their middle; [x, z, heading or None, times seen]."""
    left, out = sorted(items, key=lambda i: i[3], reverse=True), []
    for x, z, a, _ in left:
        for o in out:
            if math.dist(o[0][0], (x, z)) < apart: o[1].append((x, z)); o[0] = (tuple(np.mean(o[1], 0)), o[0][1] if o[0][1] is not None else a); break
        else: out.append([((x, z), a), [(x, z)]])
    return [[*p, a, len(all_)] for (p, a), all_ in out]

class Ground:
    def __init__(self):
        self.town = T = Town()
        with open(MAP) as f: self.m = m = json.load(f)
        poly = lambda p: Polygon(T.line(p[0]), [T.line(h) for h in p[1:]]).buffer(0)
        self.road = shapely.union_all([poly(p) for p in m['ground']['road']]); self.kerb = self.road.boundary
        self.parts = list(self.kerb.geoms) if hasattr(self.kerb, 'geoms') else [self.kerb]; self.near = shapely.STRtree(self.parts)
        water = [poly(p) for p in m['ground'].get('water', [])]
        self.over = shapely.union_all([poly(p) for t in m['strips'] for p in t['whole']])
        self.wet = shapely.union_all(water); self.walls = shapely.STRtree(T.solid)
        self.green = shapely.union_all([poly(p) for k in ('grass', 'bed', 'pitch', 'yard') for p in m['ground'].get(k, [])])
        for g in (self.road, self.over, self.wet, self.green): shapely.prepare(g)
        self.lines = [LineString(T.line(e[8])) for e in m['edges']]; self.edges = m['edges']; self.ways = shapely.STRtree(self.lines)
        self.walks = shapely.STRtree([LineString(T.line(l)) for l, up in m['walks']]); self.walkers = self.walks.geometries
        self.zebra = [LineString(T.line(l)) for l in m['zebra']]; self.cross = shapely.STRtree(self.zebra)
        t = np.array(m['trees'], float).reshape(-1, 2) / 10; d = np.array(m['doors'], float).reshape(-1, 4)
        doors = np.stack([d[:, 0] / 20 + np.cos(d[:, 2] / 100) * .8, d[:, 1] / 20 + np.sin(d[:, 2] / 100) * .8], 1)
        lights = [(x - math.sin(a) * (side + .5), z + math.cos(a) * (side + .5)) for _, _, _, x, z, a, _, _, side in m['signals']]
        docks = [(x + math.cos(a) * o, z + math.sin(a) * o) for x, z, a, n, _ in m['docks'] for o in np.arange(-n / 2, n / 2, 1.5) * .78]
        self.full = [(p, r) for ps, r in ((t, .3), (doors, .9), (lights, .3), (docks, .9), ([(x, z) for x, z in m['stops']], 2.8)) for p in map(tuple, ps)]
        self.grid = defaultdict(list)
        for p, r in self.full: self.grid[int(p[0] // 4), int(p[1] // 4)].append((p, r))
    def add(self, p, r): self.grid[int(p[0] // 4), int(p[1] // 4)].append((p, r))
    def inside(self, p): x0, z0, x1, z1 = self.town.box; return x0 + 6 < p[0] < x1 - 6 and z0 + 6 < p[1] < z1 - 6
    def dry(self, p): q = Point(p); return self.inside(p) and not self.over.contains(q) and not self.wet.contains(q)
    def bare(self, p):
        """Whether this is a sidewalk, not a lawn or a building."""
        q = Point(p); return self.dry(p) and not self.green.contains(q) and not any(self.town.solid[k].distance(q) < .6 for k in self.walls.query(q.buffer(.7)))
    def edge(self, p, far=22):
        """The street beside a spot: which, the way it runs there, the place on it, and the side (1 is right of that way)."""
        q = Point(p); k = int(self.ways.nearest(q)); l = self.lines[k]; s = l.project(q)
        if l.distance(q) > far: return None
        a, b, c = l.interpolate(max(0, s - .8)), l.interpolate(min(l.length, s + .8)), l.interpolate(s); d = math.hypot(b.x - a.x, b.y - a.y) or 1; u = ((b.x - a.x) / d, (b.y - a.y) / d)
        return k, u, (c.x, c.y), 1 if (p[0] - c.x) * -u[1] + (p[1] - c.y) * u[0] > 0 else -1
    def kerbed(self, p, back, far, slide=0):
        """The spot so far behind the nearest kerb, away from the road, and the way the kerb runs there."""
        q = Point(p); l = self.parts[int(self.near.nearest(q))]
        if l.distance(q) > far: return None
        s = (l.project(q) + slide) % l.length; c = l.interpolate(s); a, b = l.interpolate(max(0, s - .7)), l.interpolate(min(l.length, s + .7)); d = math.hypot(b.x - a.x, b.y - a.y)
        if d < .9: return None  # a sharp corner
        u = ((b.x - a.x) / d, (b.y - a.y) / d); n = (-u[1], u[0])
        if self.road.contains(Point(c.x + n[0] * .3, c.y + n[1] * .3)): n = (-n[0], -n[1])
        o = (c.x + n[0] * back, c.y + n[1] * back)
        return None if self.road.contains(Point(o)) else (o, math.atan2(-n[1], -n[0]))  # facing the road
    def free(self, p, r):
        q = Point(p)
        if not self.dry(p) or self.road.contains(q): return False
        if any(self.town.solid[k].distance(q) < r + .25 for k in self.walls.query(q.buffer(r + .3))): return False
        if any(self.walkers[k].distance(q) < r + .35 for k in self.walks.query(q.buffer(r + .4))): return False
        if any(self.zebra[k].distance(q) < 1.5 + r for k in self.cross.query(q.buffer(3))): return False
        i, j = int(p[0] // 4), int(p[1] // 4)
        return not any(math.dist(p, o) < r + s for a in (-1, 0, 1) for b in (-1, 0, 1) for o, s in self.grid[i + a, j + b])
    def stand(self, kind, p, a):
        """Where a thing can stand near where it was seen, and the way it faces; None if there is no room."""
        r = WIDE[kind]; q = Point(p)
        if kind in KERB and (self.road.contains(q) or self.kerb.distance(q) < 2.6 or kind in ('hydrant', 'pole', 'meter', 'sign', 'bus')):
            for slide in (0, .8, -.8, 1.6, -1.6, 2.6, -2.6, 3.8, -3.8):
                k = self.kerbed(p, KERB[kind], 4.5, slide)
                if k and self.free(k[0], r): self.add(k[0], r); return k
            return None
        for d in (0, .5, 1, 1.6):
            for t in range(8 if d else 1):
                o = (p[0] + math.cos(t * .785) * d, p[1] + math.sin(t * .785) * d)
                if self.free(o, r) and self.kerb.distance(Point(o)) > r + .1:
                    e = self.edge(o, 40); face = a if a is not None else math.atan2(e[2][1] - o[1], e[2][0] - o[0]) if e else 0; self.add(o, r); return o, face
        return None

def lamps(G, raw, poles):
    """Lamps by the kerb, on a utility pole if one is near, and beside paths: [spot, facing, kind, on a pole]."""
    looks = []; out = {'osm': [], 'mapillary': []}; stood = []; lost = 0
    for kind, spots in enumerate(LOOKS):
        for p in spots: e = G.edge(p, 30); looks.append((p, G.edges[e[0]][2] if e else None, kind))
    def look(p, name):
        near = [(math.dist(p, q), k) for q, n, k in looks if n == name and k < 4]; return min(near)[1] if name and near and min(near)[0] < 350 else 0
    for source in ('osm', 'mapillary'):
        for x, z, a, times in sorted(raw[source], key=lambda i: -i[3]):
            p = (x, z); q = Point(p)
            if not G.inside(p): continue
            far = G.kerb.distance(q); street = far < (6 if G.road.contains(q) else 4.5); e = G.edge(p, 22)
            gap = (13 if source == 'osm' or times > 1 else 17) if street else 11
            if any(math.dist(p, o) < gap * (1 if s else .8) for o, s in stood): continue
            if street and e:
                pole = min(poles, key=lambda o: math.dist(o[0], p), default=None)
                if pole and math.dist(pole[0], p) < 5.5: spot, face, on = *pole, 1
                else:
                    c = next((c for slide in (0, 1, -1, 2, -2, 3.2, -3.2, 4.5, -4.5) if (c := G.kerbed(p, KERB['lamp'], 7, slide)) and G.free(c[0], WIDE['lamp'])), None)
                    if not c: lost += 1; continue
                    spot, face, on = *c, 0; G.add(spot, WIDE['lamp'])
                if any(math.dist(spot, o) < 10 for o, _ in stood): continue
                kind = 0 if on else look(spot, G.edges[e[0]][2])
            else:  # beside a path; lights on walls and in yards are left out
                c = G.free(p, WIDE['lamp']) and any(G.walkers[k].distance(q) < 6 for k in G.walks.query(q.buffer(6)))
                if not c: lost += 1; continue
                w = min((G.walkers[k] for k in G.walks.query(q.buffer(6))), key=lambda l: l.distance(q)); n = w.interpolate(w.project(q)); spot, face, on = p, math.atan2(n.y - z, n.x - x), 0
                near = min((math.dist(p, o), k) for o, _, k in looks); kind = near[1] if near[1] in (2, 3) and near[0] < 90 else 4; G.add(spot, WIDE['lamp'])
            stood.append((spot, street)); out[source].append([cm(spot[0]), cm(spot[1]), cm(face), kind, on])
    return out, lost

def heading(compass): return math.radians(compass - 90)  # from degrees east of north to the game's own: x east, z south
def turn(a, b): return abs((a - b + math.pi) % (2 * math.pi) - math.pi)
def cm(v): return round(float(v), 2)

def main():
    G = Ground(); lost, dice = Counter(), random.Random(5)
    with open(f'{RAW}/mapillary/things.json') as f: seen = [i for i in json.load(f) if i['last_seen_at'] >= SEEN]
    with open(f'{RAW}/osm_things.json') as f: mapped = json.load(f)['elements']
    raw = {'osm': defaultdict(list), 'mapillary': defaultdict(list)}; apart = {}; signs, arrows = defaultdict(list), defaultdict(list)
    for e in mapped:
        t = e.get('tags', {}); at = (e['lon'], e['lat']) if 'lon' in e else tuple(np.mean([(g['lon'], g['lat']) for g in e['geometry']], 0)) if 'geometry' in e else None
        for (k, v), (name, far) in OSM.items():
            if at and t.get(k) == v:
                try: a = heading(float(t.get('direction', '')))
                except ValueError: a = None
                raw['osm'][name].append((*xz(*at), a, 1)); apart['osm', name] = far
    for i in seen:
        v = i['object_value']; p = xz(*i['geometry']['coordinates']); a = heading(i['aligned_direction']) if i.get('aligned_direction') is not None else None; when = i['last_seen_at']
        if v in KINDS: name, far = KINDS[v]; raw['mapillary'][name].append((*p, a, when)); apart['mapillary', name] = far
        part = v.split('--')
        if part[0] in ('regulatory', 'warning', 'complementary') and a is not None:
            s = SAME.get(part[1], part[1])
            if s in SIGNS: signs[s].append((*p, a, when))
        if v.startswith('marking--discrete--arrow--') and part[-1] in ARROWS: arrows[part[-1]].append((*p, a, when))

    out = {'osm': defaultdict(list), 'mapillary': defaultdict(list)}; lids = []
    order = ['pole', 'hydrant', 'bus', 'mailbox', 'phone', 'cabinet', 'meter', 'bollard', 'bin', 'rack', 'bench']
    for source in ('osm', 'mapillary'):
        for name in raw[source]: raw[source][name] = join(raw[source][name], apart[source, name])
    known = {n: [(x, z) for x, z, *_ in raw['osm'][n]] for n in raw['osm']}
    def new(source, n, p): return source == 'osm' or all(math.dist(p, o) > apart['mapillary', n] for o in known.get(n, []))

    # What lies in the road.
    for source in ('osm', 'mapillary'):
        for n in ('manhole', 'drain', 'valve'):
            for x, z, a, k in raw[source].get(n, []):
                p = (x, z)
                if not G.dry(p) or not new(source, n, p): lost[n] += 1; continue
                e = G.edge(p, 16)
                if n == 'drain':  # set in the gutter
                    c = G.kerbed(p, .01, 4)
                    if not c or not e: lost[n] += 1; continue
                    (x, z), face = c; p = (x + math.cos(face) * .36, z + math.sin(face) * .36); a = face + math.pi / 2
                    if not G.road.contains(Point(p)): lost[n] += 1; continue
                else:
                    if not e or G.kerb.distance(Point(p)) < .6 or not G.road.contains(Point(p)) and not G.bare(p): lost[n] += 1; continue
                    a = math.atan2(e[1][1], e[1][0])
                r = .5 if n != 'valve' else .15
                if any(math.dist(p, o[:2]) < r + o[2] + .1 for o in lids): lost[n] += 1; continue
                lids.append((*p, r)); out[source][n].append([cm(p[0]), cm(p[1]), cm(a)])

    # What stands beside it. A pole is only a utility pole if there is another along the street to carry a wire to.
    links = []
    for n in order:
        for source in ('osm', 'mapillary'):
            if n == 'pole': continue
            for x, z, a, k in raw[source].get(n, []):
                if not new(source, n, (x, z)): continue
                s = G.stand(n, (x, z), a)
                if s: out[source][n].append([cm(s[0][0]), cm(s[0][1]), cm(s[1])])
                else: lost[n] += 1
        if n == 'pole':
            P = []
            for x, z, a, k in raw['mapillary'][n]:
                c = G.kerbed((x, z), KERB[n], 4.5); e = c and G.edge(c[0], 14)
                if e and G.free(c[0], WIDE[n]) and all(math.dist(c[0], q[0]) > 12 for q in P): P.append((c[0], c[1], e))
            found = set()
            for i, (p, _, e) in enumerate(P):
                for way in (1, -1):
                    best = None
                    for j, (q, _, f) in enumerate(P):
                        dx, dz = q[0] - p[0], q[1] - p[1]; d = math.hypot(dx, dz)
                        if not 14 < d < 58 or f[3] * (f[1][0] * e[1][0] + f[1][1] * e[1][1]) * e[3] <= 0: continue
                        if (dx * e[1][0] + dz * e[1][1]) * way / d < .975 or best and best[0] < d: continue
                        l = LineString([p, q])
                        if any(G.town.solid[k].intersects(l) for k in G.walls.query(l)): continue
                        best = d, j
                    if best: found.add((min(i, best[1]), max(i, best[1])))
            kin = defaultdict(set)
            for i, j in found: kin[i].add(j); kin[j].add(i)
            def row(i):
                got, todo = {i}, [i]
                while todo:
                    for j in kin[todo.pop()]:
                        if j not in got: got.add(j); todo.append(j)
                return got
            keep = [i for i in range(len(P)) if len(row(i)) >= 3]; at = {i: k for k, i in enumerate(keep)}; lost[n] += len(raw['mapillary'][n]) - len(keep)
            for i in keep: G.add(P[i][0], WIDE[n]); out['mapillary'][n].append([cm(P[i][0][0]), cm(P[i][0][1]), cm(P[i][1])])
            links = sorted([at[i], at[j]] for i, j in found if i in at)
            lit, lost['lamp'] = lamps(G, {q: raw[q]['lamp'] for q in raw}, [P[i][:2] for i in keep])
            for q in lit: out[q]['lamp'] = lit[q]

    # Signs, several to a post. Each faces along the street it stands on, or across it, whichever is nearer to what was seen.
    posts = []; lights = [p for p, r in G.full if r == .3][-len(G.m['signals']):]
    for s in SIGNS:
        for x, z, a, k in join(signs[s], 11):
            p = (x, z); e = G.edge(p, 16)
            if not e or not G.dry(p): lost['sign'] += 1; continue
            u = math.atan2(e[1][1], e[1][0]); f = min((u + q * math.pi / 2 for q in range(4)), key=lambda v: turn(v, a)); i = SIGNS.index(s)
            o = next((o for o in posts if math.dist(o[0], p) < 3.2 and turn(o[1], f) < .5 and len(o[2]) < 2), None)
            if o: o[2].append(i); continue
            light = next((l for l in lights if math.dist(l, p) < 2.6), None)
            if light and all(math.dist(light, o[0]) > .1 for o in posts): posts.append((light, f, [i], 1)); continue
            c = G.stand('sign', p, None)
            if c: posts.append((c[0], f, [i], 0))
            else: lost['sign'] += 1
    out['mapillary']['sign'] = [[cm(p[0]), cm(p[1]), cm((f + math.pi) % (2 * math.pi) - math.pi), on, *i] for p, f, i, on in posts]

    # Arrows, each in the middle of the half of the road it is on.
    marks = []
    for s in ARROWS:
        for x, z, a, k in join(arrows[s], 5):
            p = (x, z); e = G.edge(p, 11)
            if not e or not G.dry(p) or not G.road.contains(Point(p)) or G.kerb.distance(Point(p)) < 1.4: continue
            one = G.edges[e[0]][3]; u = e[1] if one or e[3] > 0 else (-e[1][0], -e[1][1]); off = math.dist(p, e[2])
            if (not one and off < 1.2) or any(math.dist(p, q) < 5.5 for q, *_ in marks) or any(z_.distance(Point(p)) < 3.5 for z_ in (G.zebra[k] for k in G.cross.query(Point(p).buffer(4)))): continue
            marks.append((p, math.atan2(u[1], u[0]), ARROWS.index(s)))
    out['mapillary']['arrow'] = [[cm(p[0]), cm(p[1]), cm(a), i] for p, a, i in marks]

    # Mends in the asphalt are made up: over pipes round some of the manholes, and trenches along and across the street.
    mends = []; clear = lambda p, l, w, a: all(G.road.contains(Point(p[0] + math.cos(a) * i * l / 2 - math.sin(a) * j * w / 2, p[1] + math.sin(a) * i * l / 2 + math.cos(a) * j * w / 2)) for i in (-1, 0, 1) for j in (-1, 1)) and G.dry(p) and all(math.dist(p, q[0]) > (l + q[1]) / 2 for q in mends)
    for x, z, a in [m for s in out.values() for m in s['manhole']]:
        if dice.random() < .42:
            l, w = dice.uniform(1.8, 5.5), dice.uniform(1.5, 2.4); p = (x + math.cos(a) * dice.uniform(-.8, .8), z + math.sin(a) * dice.uniform(-.8, .8))
            if clear(p, l, w, a): mends.append((p, l, w, a))
    for k, l in enumerate(G.lines):
        s = dice.uniform(6, 40)
        while s < l.length - 6:
            c = l.interpolate(s); b = l.interpolate(s + .5); a = math.atan2(b.y - c.y, b.x - c.x); R, L = G.edges[k][5], G.edges[k][6]
            if dice.random() < .35: o, long, w = (R - L) / 2, dice.uniform(.7, 1.3), max(3, R + L - .5); size = (long, w)
            else: o = dice.uniform(-L + 1.2, R - 1.2) if L + R > 3 else 0; size = (dice.uniform(3, 16), dice.uniform(.7, 1.6))
            p = (c.x - math.sin(a) * o, c.y + math.cos(a) * o)
            if clear(p, *size, a): mends.append((p, *size, a))
            s += dice.uniform(22, 75)

    # Pads of studs where a crossing meets the kerb.
    pads = []
    for l in G.zebra:
        for p, q in ((l.coords[0], l.coords[1]), (l.coords[-1], l.coords[-2])):
            d = math.dist(p, q) or 1; w = ((p[0] - q[0]) / d, (p[1] - q[1]) / d); ray = LineString([(p[0] - w[0] * 1.5, p[1] - w[1] * 1.5), (p[0] + w[0] * 3, p[1] + w[1] * 3)]).intersection(G.kerb)
            if ray.is_empty: continue
            c = min((g for g in getattr(ray, 'geoms', [ray])), key=lambda g: g.distance(Point(p))).centroid; k = G.kerbed((c.x, c.y), .55, 1)
            if k and G.dry(k[0]) and math.cos(k[1]) * w[0] + math.sin(k[1]) * w[1] < -.7 and all(math.dist(k[0], o) > 1.8 for o, _ in pads): pads.append(k)

    fix = lambda d: {k: v for k, v in sorted(d.items())}
    data = dict(osm=dict(licence='ODbL 1.0, OpenStreetMap contributors', **fix(out['osm'])), mapillary=dict(licence='CC BY-SA 4.0, Mapillary contributors; changed: joined, moved to the kerb, thinned out', **fix(out['mapillary']), wires=links),
                made=dict(mends=[[cm(p[0]), cm(p[1]), cm(a), cm(l), cm(w)] for p, l, w, a in mends], pads=[[cm(p[0]), cm(p[1]), cm(a)] for p, a in pads]))
    with open(OUT, 'w') as f: json.dump(data, f, separators=(',', ':'))
    for s, v in data.items(): print(s, {k: len(i) for k, i in v.items() if k != 'licence'})
    print('no room or not there:', dict(lost)); print(os.path.getsize(OUT) // 1024, 'KB')

if __name__ == '__main__': main()
