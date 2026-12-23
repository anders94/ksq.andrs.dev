#!/usr/bin/env python3
"""Street photos from Mapillary (CC BY-SA), for the walls along the main streets.

    photos_fetch.py survey                  what there is: writes data/raw/mapillary/images.json, coverage.png and samples.jpg
    photos_fetch.py photos x0 z0 x1 z1 MB [street] [each]
                                            the best photos of the walls in that part of the map, no more than so many MB,
                                            with their 3D points (sfm/) and the outlines of what is in them (det/)
    photos_fetch.py previews (the same)     small copies only, to line up and choose from
    photos_fetch.py things                  where signs, manholes, bins, poles and so on stand: things.json, at most 30 MB
    photos_fetch.py picked MB [mid] [ID ...]  full-size copies of those chosen in photos_walls.json, or 2048 wide

Needs a client token from mapillary.com/dashboard/developers in data/raw/mapillary.token. It goes to
graph.mapillary.com in a header and nowhere else: not into addresses, not into what is printed.
"""
import concurrent.futures as cf, json, math, os, shutil, sys, threading, time, urllib.error, urllib.parse, urllib.request
from collections import Counter, defaultdict
import cv2, numpy as np
from shapely.geometry import LineString, box
from shapely.ops import unary_union
sys.dont_write_bytecode = True
from walls import FAR, MAIN, RAW, Town, lonlat, xz

DIR, API, AGENT = os.path.join(RAW, 'mapillary'), 'https://graph.mapillary.com/', 'city-map-build/1.0'
FIELDS = 'id,geometry,computed_geometry,computed_rotation,computed_compass_angle,compass_angle,computed_altitude,camera_parameters,camera_type,captured_at,width,height,is_pano,quality_score,on_foot,sequence,merge_cc,creator'
KEEP_FREE, LIMIT, LARGE = 4e9, 2000, 16e6

class NoEntry(Exception): pass
def token():
    try:
        with open(os.path.join(RAW, 'mapillary.token')) as f: t = f.read().strip()
    except FileNotFoundError: t = ''
    if not t: sys.exit('No token: put a Mapillary client token in data/raw/mapillary.token')
    return t
GOT, ROOM = [0, 0], threading.Lock()  # bytes received, and those that may still come from what is under way
def count(n):
    with ROOM: GOT[0] += n
class Stay(urllib.request.HTTPRedirectHandler):  # a redirect would carry the token along
    def redirect_request(self, *a): return None
ask_ = urllib.request.build_opener(Stay)
def ask(path, **q):
    """The API's answer. Raises ValueError with its message if it says no."""
    r = urllib.request.Request(API + path + '?' + urllib.parse.urlencode(q), headers={'Authorization': 'OAuth ' + KEY, 'User-Agent': AGENT})
    for wait in (2, 5, 12, 25, None):
        try:
            with ask_.open(r, timeout=60) as f: b = f.read()
            count(len(b)); return json.loads(b)
        except urllib.error.HTTPError as e:
            try: err = json.loads(e.read()).get('error', {})
            except ValueError: err = {}
            if e.code in (401, 403) or err.get('code') == 190: raise NoEntry(f"Mapillary did not accept the token ({e.code}): {err.get('message', '')}"[:200].replace(KEY, '***')) from None
            if err.get('code') == 100 or wait is None: raise ValueError(f"{e.code} {err.get('message', '')}"[:200].replace(KEY, '***')) from None
        except (urllib.error.URLError, TimeoutError) as e:
            if wait is None: raise ValueError('no answer from Mapillary') from None
        time.sleep(wait)
def download(url, most=60e6):
    """A picture from Mapillary's own stores. No token goes along."""
    host = urllib.parse.urlparse(url)
    if host.scheme != 'https' or not host.hostname.endswith(('.fbcdn.net', '.mapillary.com')): raise ValueError('unexpected address for a picture: ' + str(host.hostname))
    if shutil.disk_usage(RAW).free < KEEP_FREE: sys.exit('Stopped: less than 4 GB left on the disk')
    with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': AGENT}), timeout=60) as f: b = f.read(int(most) + 1)
    count(len(b))
    if len(b) > most: raise ValueError('picture too large')
    return b

def search(b, depth=0, what='images', fields=FIELDS):
    """All photos (or other things) in a box of degrees (west, south, east, north), in quarters where there are too many."""
    try:
        got = ask(what, fields=fields, bbox=','.join(f'{v:.6f}' for v in b), limit=LIMIT)['data']
        if len(got) < LIMIT: return got
        why = 'full'
    except ValueError as e: got, why = [], str(e)
    if depth > 5: print('gave up on a box:', why, file=sys.stderr); return got
    w, s, e, n = b; x, y = (w + e) / 2, (s + n) / 2
    return [i for q in ((w, s, x, y), (x, s, e, y), (w, y, x, n), (x, y, e, n)) for i in search(q, depth + 1, what, fields)]

def camera(i):
    """Where a photo was taken and what it takes in: x, z, the middle of the view as a direction, half its width in radians."""
    g = i.get('computed_geometry') or i.get('geometry')
    if not g: return None
    x, z = xz(*g['coordinates'][:2]); a = math.radians(i.get('computed_compass_angle', i.get('compass_angle')) or 0)
    if i.get('is_pano') or i.get('camera_type') in ('spherical', 'equirectangular'): half = math.pi
    else: f = (i.get('camera_parameters') or [.85])[0] or .85; half = math.atan(.5 * i['width'] / max(i['width'], i['height']) / f)
    return x, z, math.sin(a), -math.cos(a), half
def solved(i): return bool(i.get('computed_geometry') and i.get('computed_rotation') and (i.get('camera_parameters') or i.get('is_pano')))

def seen(town, walls, images, step=2, near=4, far=30, slant=60):
    """For each wall, every `step` metres along it, the photos that look at it: lists of (index of the photo, distance, slant in degrees)."""
    cams = [camera(i) for i in images]; ok = [k for k, c in enumerate(cams) if c]; C = np.array([cams[k] for k in ok], float).reshape(-1, 5); out = []
    for w in walls:
        l = math.dist(w['a'], w['b']); n = max(1, round(l / step)); spots = []
        for t in (np.arange(n) + .5) / n:
            p = w['a'] + (w['b'] - w['a']) * t; v = C[:, :2] - p; d = np.hypot(*v.T); face = v @ w['n'] / np.maximum(d, .01)
            look = -(v * C[:, 2:4]).sum(1) / np.maximum(d, .01)
            hit = np.flatnonzero((d > near) & (d < far) & (face > math.cos(math.radians(slant))) & (look > np.cos(np.minimum(C[:, 4], math.pi)) - 1e-6))
            hit = hit[np.argsort(d[hit] / face[hit])][:40]  # squarest and nearest first
            spots.append([(ok[h], float(d[h]), math.degrees(math.acos(min(1, face[h])))) for h in hit if town.clear(p, tuple(C[h, :2]))][:12])
        out.append(spots)
    return out

def report(town, walls, images, views):
    year = lambda k: time.gmtime(images[k]['captured_at'] / 1000).tm_year; street = defaultdict(lambda: np.zeros(4)); used = set()
    for w, spots in zip(walls, views):
        l = math.dist(w['a'], w['b']) / len(spots)
        for s in spots:
            good = [k for k, *_ in s if solved(images[k])]; used.update(good)
            street[w['street']] += l * np.array([1, len(good) >= 1, len(good) >= 3, any(year(k) >= 2021 for k in good)])
    print(f"{len(images)} photos, {sum(map(solved, images))} with a solved position, {sum(bool(i.get('is_pano')) for i in images)} all-round; {len(used)} look at a wall we want")
    print('by year', dict(sorted(Counter(year(k) for k in range(len(images))).items())))
    print('of those used:', dict(sorted(Counter(year(k) for k in used).items())), 'people', len({images[k]['creator']['username'] for k in used if images[k].get('creator')}))
    print(f"{'street':24}{'wall m':>8}{'1+ photo':>10}{'3+':>7}{'2021 on':>9}")
    for n, v in sorted(street.items(), key=lambda e: -e[1][0]) + [('all', sum(street.values(), np.zeros(4)))]: print(f'{n:24}{v[0]:8.0f}' + ''.join(f'{100 * x / max(v[0], 1):{c}.0f}%' for x, c in zip(v[1:], (9, 6, 8))))
def picture(town, walls, images, views, path, scale=1.1):
    x0, z0, x1, z1 = town.box; at = lambda p: (round((p[0] - x0) * scale), round((p[1] - z0) * scale)); g = np.full((int((z1 - z0) * scale), int((x1 - x0) * scale), 3), 245, np.uint8)
    for p in town.solid: cv2.fillPoly(g, [np.array([at(q) for q in p.exterior.coords])] if p.geom_type == 'Polygon' else [np.array([at(q) for q in o.exterior.coords]) for o in p.geoms], (222, 222, 222))
    for i in images:
        c = camera(i)
        if c: cv2.circle(g, at(c), 1, (200, 150, 90), -1)
    for w, spots in zip(walls, views):
        for k, s in enumerate(spots):
            n = sum(solved(images[i]) for i, *_ in s); a, b = (w['a'] + (w['b'] - w['a']) * t / len(spots) for t in (k, k + 1))
            cv2.line(g, at(a), at(b), (60, 60, 220) if n < 1 else (40, 170, 240) if n < 3 else (70, 160, 40), 4)  # red none, orange one or two, green three or more
    cv2.imwrite(path, g)

def samples(walls, images, views, path, count=12):
    """The best photo at each of a dozen places, Main Street first."""
    picks = []
    for want in ('Main Street', None):
        for w, spots in sorted(zip(walls, views), key=lambda e: -math.dist(e[0]['a'], e[0]['b'])):
            if want and w['street'] != want: continue
            s = [v for v in spots[len(spots) // 2] if solved(images[v[0]])]; c = max(s, key=lambda v: (images[v[0]].get('quality_score') or .4) - v[2] / 120 - v[1] / 90, default=None)
            if c and all(math.dist(camera(images[c[0]])[:2], camera(images[k])[:2]) > 35 for k in picks): picks.append(c[0])
            if len(picks) >= (count * 2 // 3 if want else count): break
    def one(k):
        i = images[k]; b = download(ask(i['id'], fields='thumb_1024_url')['thumb_1024_url']); g = cv2.imdecode(np.frombuffer(b, np.uint8), cv2.IMREAD_COLOR); s = min(640 / g.shape[1], 420 / g.shape[0]); g = cv2.resize(g, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
        t = np.zeros((450, 640, 3), np.uint8); t[:g.shape[0], :g.shape[1]] = g; cv2.putText(t, f"{time.strftime('%Y-%m', time.gmtime(i['captured_at'] / 1000))}  {i['width']}x{i['height']}{' 360' if i.get('is_pano') else ''}  q {i.get('quality_score') or 0:.2f}  {i['id']}", (6, 442), cv2.FONT_HERSHEY_SIMPLEX, .5, (255, 255, 255), 1, cv2.LINE_AA); return t
    with cf.ThreadPoolExecutor(4) as ex: t = list(ex.map(one, picks))
    if t: t += [np.zeros_like(t[0])] * (-len(t) % 3); cv2.imwrite(path, np.vstack([np.hstack(t[i:i + 3]) for i in range(0, len(t), 3)]), [cv2.IMWRITE_JPEG_QUALITY, 85])

def survey():
    town = Town(); walls = town.walls(); print(len(walls), 'walls,', round(sum(math.dist(w['a'], w['b']) for w in walls)), 'm'); os.makedirs(DIR, exist_ok=True)
    x0, z0, x1, z1 = town.box; area = unary_union([LineString([w['a'], w['b']]).buffer(FAR) for w in walls]); size = 200
    cells = [b for x in np.arange(x0, x1, size) for z in np.arange(z0, z1, size) if (b := box(x, z, min(x + size, x1), min(z + size, z1))).intersects(area)]
    have = f'{DIR}/images.json'
    def one(c): a, b, d, e = c.bounds; w, n = lonlat(a, b); q, s = lonlat(d, e); return search((w, s, q, n))
    if os.path.exists(have):  # delete it to ask again
        with open(have) as f: images = json.load(f)
    else:
        with cf.ThreadPoolExecutor(12) as ex: images = list({i['id']: i for got in ex.map(one, cells) for i in got}.values())
        with open(have, 'w') as f: json.dump(images, f, separators=(',', ':'))
    views = seen(town, walls, images); report(town, walls, images, views); picture(town, walls, images, views, f'{DIR}/coverage.png'); samples(walls, images, views, f'{DIR}/samples.jpg')

def things():
    """What Mapillary has made out in the photos, each put where several photos agree it stands."""
    x0, z0, x1, z1 = Town().box; size = 250; cells = [(x, z) for x in np.arange(x0, x1, size) for z in np.arange(z0, z1, size)]; most = 30e6
    def one(c):
        if GOT[0] > most: raise SystemExit('Stopped: more than 30 MB')
        w, n = lonlat(*c); e, s = lonlat(min(c[0] + size, x1), min(c[1] + size, z1)); return search((w, s, e, n), 0, 'map_features', 'id,geometry,object_value,object_type,aligned_direction,first_seen_at,last_seen_at')
    with cf.ThreadPoolExecutor(8) as ex: got = list({i['id']: i for g in ex.map(one, cells) for i in g}.values())
    with open(f'{DIR}/things.json', 'w') as f: json.dump(got, f, separators=(',', ':'))
    print(len(got), 'things,', round(GOT[0] / 1e6, 1), 'MB;', Counter(i['object_value'] for i in got).most_common(70))

def year(i): return time.gmtime(i['captured_at'] / 1000).tm_year
def sharp(i, d): return (max(i['width'], i['height']) / (2 * math.pi) if i.get('is_pano') else (i.get('camera_parameters') or [.85])[0] * min(2048, max(i['width'], i['height']))) / d
def worth(i, d, slant):
    """How much a photo is worth for a spot on a wall: sharp, square on, good, and recent."""
    new = year(i); return min(1, sharp(i, d) / 60) * math.cos(math.radians(slant)) ** 1.5 * (.35 + (i.get('quality_score') or .4)) * (1 if new >= 2022 else .8 if new == 2021 else .15)
def choose(walls, images, views, each=9):
    """Photos such that every spot has its best few, taking those that serve many spots first."""
    want = [sorted(((worth(images[k], d, a), k) for k, d, a in s if solved(images[k])), reverse=True)[:each * 2] for spots in views for s in spots]; got, need = [], [each] * len(want)
    while True:
        gain = defaultdict(float)
        for s, n in zip(want, need):
            if n > 0:
                for v, k in s:
                    if k not in got: gain[k] += v * n / each
        if not gain or max(gain.values()) < .3: return got
        k = max(gain, key=gain.get); got.append(k)
        for j, s in enumerate(want): need[j] -= any(k == o for _, o in s)
def photos(x0, z0, x1, z1, most, street='', each=9, small=False):
    town = Town(); walls = [w for w in town.walls() if street in w['street'] and (not street or math.dist(w['a'], w['b']) > 4) and x0 <= (w['a'][0] + w['b'][0]) / 2 <= x1 and z0 <= (w['a'][1] + w['b'][1]) / 2 <= z1]
    with open(f'{DIR}/images.json') as f: images = json.load(f)
    picks = choose(walls, images, seen(town, walls, images), int(each)); fetch(picks, images, most, small); print(len(walls), 'walls;', len(picks), 'photos chosen', dict(sorted(Counter(year(images[k]) for k in picks).items())))
def fetch(picks, images, most, small=False, mid=False):
    [os.makedirs(f'{DIR}/{d}', exist_ok=True) for d in ('img', 'mid', 'small', 'sfm', 'det')]; top = 1.5e6 if mid else 4e6 if small else LARGE
    def one(k):
        i = images[k]; at, big = f"{DIR}/{'small' if small else 'mid' if mid else 'img'}/{i['id']}.jpg", 'thumb_1024_url' if small else 'thumb_original_url' if i.get('is_pano') and not mid else 'thumb_2048_url'; note = f"{DIR}/det/{i['id']}.json"
        if (os.path.exists(at) or small and os.path.exists(f"{DIR}/img/{i['id']}.jpg")) and os.path.exists(note): return 'had'
        large = 6e6 if not small and not mid and i['width'] < 8000 and os.path.exists(note) else top
        with ROOM:  # what is under way counts too, as if each were a large one
            if GOT[0] + GOT[1] + large > most * 1e6: return 'over the limit'
            GOT[1] += large
        try:
            if os.path.exists(note):
                b = download(ask(i['id'], fields=big)[big], large - 1e5)
                with open(at, 'wb') as f: f.write(b)
                return 'new'
            d = ask(i['id'], fields=f'{big},sfm_cluster,detections.value,detections.geometry'); c = d['sfm_cluster']; points = f"{DIR}/sfm/{c['id']}.z"
            if not os.path.exists(points):
                b = download(c['url']); part = f"{points}.{i['id']}"
                with open(part, 'wb') as f: f.write(b)
                os.replace(part, points)
            b = download(d[big])
            with open(at, 'wb') as f: f.write(b)
            with open(note, 'w') as f: json.dump(dict(sfm=str(c['id']), what=[[q['value'], q['geometry']] for q in d.get('detections', {}).get('data', [])]), f)
            return 'new'
        except (ValueError, KeyError, OSError) as e: return repr(e)[:90]
        finally:
            with ROOM: GOT[1] -= large
    with cf.ThreadPoolExecutor(8) as ex: how = Counter(ex.map(one, picks))
    print(dict(how), f'{GOT[0] / 1e6:.1f} MB')
def picked(most, *which):
    """Full-size copies of the photos named in photos_walls.json of which there is only a small one: all, or those
    whose numbers end as given. With 'mid', copies 2048 wide of those still without a full-size one."""
    mid = which[:1] == ('mid',); which = which[mid:]
    with open(f'{DIR}/images.json') as f: images = json.load(f)
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'photos_walls.json')) as f: ends = tuple({e for w in json.load(f)['walls'] for e in w.get('photos', []) if not which or e in which})
    fetch([k for k, i in enumerate(images) if i['id'].endswith(ends) and os.path.exists(f"{DIR}/small/{i['id']}.jpg") and not os.path.exists(f"{DIR}/img/{i['id']}.jpg")], images, most, mid=mid)

if __name__ == '__main__':
    what = sys.argv[1] if len(sys.argv) > 1 else ''
    if not (what in ('survey', 'things') or what == 'picked' and len(sys.argv) > 2 or what in ('photos', 'previews') and 7 <= len(sys.argv) <= 9): sys.exit(__doc__)
    KEY = token()
    try: survey() if what == 'survey' else things() if what == 'things' else picked(float(sys.argv[2]), *sys.argv[3:]) if what == 'picked' else photos(*map(float, sys.argv[2:7]), *sys.argv[7:], **({'small': True} if what == 'previews' else {}))
    except NoEntry as e: sys.exit(str(e))
