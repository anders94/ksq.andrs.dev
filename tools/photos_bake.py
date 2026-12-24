#!/usr/bin/env python3
"""Flattens the fetched street photos onto the walls of the map, without the cars and people before them.

    photos_bake.py part NAME [sheet.jpg]    one part of the map, as listed in photos_walls.json; the sheet shows every wall
    photos_bake.py views NAME views.jpg     the best photos of each wall in it, to choose from
    photos_bake.py join                     puts all the finished parts in the game

Writes public/photos/*.webp and public/data/photos.json. In the pictures' alpha 0 is open, 255 wall and 170 glass; where windows are marked, 102 to 162 is glass, by when it is lit at night.
"""
import base64, concurrent.futures as cf, functools, json, math, os, pickle, re, sys, time
import cv2, numpy as np
sys.dont_write_bytecode = True
from walls import Town
from photos_align import DIR, Photo
from photos_fit import fitted

WIDE, PX, HIGH = 12, 48, 28   # most metres in a piece; pixels a metre by the street and above
FLOOR = [3, 3.5, 4, 3.9, 3.8, 3.9]  # as in src/city.js
IN_THE_WAY = ('void--ground', 'human--', 'animal--', 'object--', 'nature--', 'construction--flat', 'construction--barrier--fence', 'construction--barrier--guard', 'construction--barrier--concrete', 'construction--barrier--temporary', 'construction--barrier--road', 'construction--barrier--curb', 'construction--barrier--other', 'void--ego', 'void--dynamic', 'void--car', 'marking--')
ON_THE_WALL = ('object--sign--store', 'object--sign--information', 'object--banner', 'object--cctv', 'object--junction', 'object--mailbox')

# ---------------------------------------------------------------- photos and what is in them
def number(b, p):
    v = k = 0
    while True:
        c = b[p]; p += 1; v |= (c & 127) << k; k += 7
        if c < 128: return v, p
def fields(b):
    p = 0
    while p < len(b):
        t, p = number(b, p)
        if t & 7 == 0: v, p = number(b, p)
        elif t & 7 == 2: n, p = number(b, p); v = b[p:p + n]; p += n
        elif t & 7 == 5: v = b[p:p + 4]; p += 4
        else: v = b[p:p + 8]; p += 8
        yield t >> 3, v
def outline(text):
    """The rings of a detection (a vector tile in base64), 0 to 1 across and down the photo."""
    out = []
    for k, layer in fields(base64.b64decode(text)):
        if k != 3: continue
        got = list(fields(layer)); size = next((v for k, v in got if k == 5), 4096)
        for k, f in got:
            if k != 2: continue
            for k, g in fields(f):
                if k != 4 or not isinstance(g, bytes): continue
                p, x, y, ring = 0, 0, 0, []
                while p < len(g):
                    c, p = number(g, p); do, n = c & 7, c >> 3
                    if do == 7: continue
                    for _ in range(n):
                        a, p = number(g, p); b, p = number(g, p); x += (a >> 1) ^ -(a & 1); y += (b >> 1) ^ -(b & 1)
                        if do == 1: ring = []; out.append(ring)
                        ring.append((x / size, y / size))
    return [np.array(r) for r in out if len(r) > 2]
@functools.lru_cache(maxsize=110)
def picture(k): return cv2.imread(next(p for p in (f'{DIR}/{d}/{k}.jpg' for d in ('img', 'mid', 'small')) if os.path.exists(p)))
@functools.lru_cache(maxsize=None)
def cover(k, w=1024):
    """255 where something stands in the way in a photo, a little widened."""
    g = picture(k); h = round(w * g.shape[0] / g.shape[1]); m = np.zeros((h, w), np.uint8)
    with open(f'{DIR}/det/{k}.json') as f: what = json.load(f)['what']
    for name, shape in what:
        if name.startswith(IN_THE_WAY) and not name.startswith(ON_THE_WALL):
            for r in outline(shape): cv2.fillPoly(m, [np.rint(r * (w, h)).astype(np.int32)], 255)
    ground = np.zeros((h, w), np.uint8)
    for name, shape in what:
        if name.startswith(('construction--flat', 'void--ground')):
            for r in outline(shape): cv2.fillPoly(ground, [np.rint(r * (w, h)).astype(np.int32)], 255)
    ground[:h // 3] = 0; ground = np.maximum.accumulate(ground, 0); return np.maximum(cv2.dilate(m, np.ones((7, 7), np.uint8)), ground)

# ---------------------------------------------------------------- whole walls
@functools.lru_cache(maxsize=160)
def shrunk(k, n):
    g = picture(k)
    for _ in range(min(n, 4)): g = cv2.pyrDown(g)
    return g
def smooth(a, s): return cv2.GaussianBlur(a.astype(np.float32), (0, 0), s)
def small(a, k): return cv2.resize(a.astype(np.float32), None, fx=k, fy=k, interpolation=cv2.INTER_AREA)

class Wall:
    """One wall, seen flat from every photo that shows some of it."""
    def __init__(self, town, w, photos, chosen=False):
        self.chosen = chosen; self.w = w; self.a, self.b, self.n = w['a'], w['b'], w['n']; self.l = math.dist(self.a, self.b); self.u = (self.b - self.a) / self.l; b = town.buildings[w['building']]
        fh = b['h'] / (b.get('j') or max(1, round(b['h'] / FLOOR[b['s']]))); self.first = fh
        while self.first < 3.7 and self.first + fh <= w['h'] + .1: self.first += fh
        self.top = min(w['h'], 20); self.top = self.top if self.top == w['h'] or fh > 6 else math.floor(self.top / fh + .01) * fh; self.first = min(self.first, self.top); n = max(1, round(self.l / 8)); self.deep = [np.zeros(n), np.zeros(n)]; self.sure = 0  # by stretches, for the ground floor and above
        # Every three metres: how good each photo is for that stretch.
        n = max(1, round(self.l / 3)); mids = (np.arange(n) + .5) / n * self.l; good = np.zeros((len(photos), n)); aged = np.zeros(len(photos), bool); y = min(4, self.top / 2)
        for k, q in enumerate(photos):
            v = q.c[[0, 2]] - (self.a + self.u * mids[:, None]); out = v @ self.n; d = np.sqrt((v ** 2).sum(1) + (y - q.c[1]) ** 2); slant = out / d
            if not ((out > 1.2) & (d < 40) & (slant > .28)).any(): continue
            g = picture(q.id); big = max(g.shape); fine = (big / 2 / math.pi if q.ball else q.cam.get('focal', q.cam.get('focal_x', .85)) * big) / d; x, z, ahead = q.see(np.column_stack((self.a[0] + self.u[0] * mids, np.full(n, y), self.a[1] + self.u[1] * mids)), g.shape[1], g.shape[0])
            year = time.gmtime(q.i['captured_at'] / 1000).tm_year; ok = np.isfinite(x) & (x > 0) & (x < g.shape[1]) & (z > 0) & (z < g.shape[0]) & (out > 1.2) & (d < 40) & (slant > .28)
            for m in np.flatnonzero(ok): ok[m] = town.clear(tuple(self.a + self.u * mids[m] + self.n * .05), tuple(q.c[[0, 2]]))
            aged[k] = year < 2021; good[k] = ok * np.minimum(1, fine * slant / PX) * slant * (.4 + .6 * (q.i.get('quality_score') or .4)) * (1 if year >= 2022 else .7 if year == 2021 else .12 if not chosen else 1)
        if aged.any() and not chosen and good[~aged].max(initial=0) < .1: good[aged] *= 5  # nothing newer: then the old ones will do
        want = set()
        for m in range(n):
            took = []
            for k in np.argsort(-good[:, m]):
                if good[k, m] < .06 or len(took) == 6: break
                if all(math.dist(photos[k].c[[0, 2]], photos[o].c[[0, 2]]) > 1.5 for o in took): took.append(k)
            want.update(took)
        self.views = [(photos[k], good[k]) for k in sorted(want, key=lambda k: -good[k].sum())[:26]]; self.mids = mids; self.best = good.max(0) if len(photos) else np.zeros(n)
    def size(self, px): return max(2, round(self.l * px)), max(2, round(self.top * px))
    def flat(self, q, px, deep=None, warp=None):
        """This wall in photo q at px a metre: the picture, and where the wall is really seen in it."""
        w, h = self.size(px); s, y = np.meshgrid((np.arange(w) + .5) / px, self.top - (np.arange(h) + .5) / px); low = y < self.first; deep = deep or self.deep; mid = (np.arange(len(deep[0])) + .5) / len(deep[0]) * self.l; D = np.where(low, *(np.interp(s[0], mid, d)[None] for d in deep))
        if warp is not None: B = np.stack((np.ones_like(s), (s - self.l / 2) / 10, (y - self.top / 2) / 10), -1); s, y = s + B @ warp[0], y + B @ warp[1]
        P = np.stack((self.a[0] + self.u[0] * s + self.n[0] * D, y, self.a[1] + self.u[1] * s + self.n[1] * D), -1).reshape(-1, 3); g = picture(q.id); m = cover(q.id); H, W = g.shape[:2]; x, v, d = (e.reshape(h, w) for e in q.see(P, W, H))
        off = (P[:, [0, 2]] - q.c[[0, 2]]).reshape(h, w, 2); slant = -(off @ self.n) / d; fine = (W / 2 / math.pi if q.ball else q.cam.get('focal', q.cam.get('focal_x', .85)) * max(W, H)) / d
        ok = np.isfinite(x) & (v > 0) & (v < H - 1) & (q.ball | ((x > 0) & (x < W - 1))) & (slant > .2) & (d < 45); x, v = np.where(ok, x, 0).astype(np.float32), np.where(ok, v, 0).astype(np.float32)
        step = float(np.median(fine[ok])) / px if ok.any() else 1; edge = cv2.BORDER_WRAP if q.ball else cv2.BORDER_REPLICATE; n = max(0, round(math.log2(max(step, 1)))); g = shrunk(q.id, n) if n else g; z = g.shape[1] / W; im = cv2.remap(g, x * z, v * z, cv2.INTER_LINEAR if n else cv2.INTER_CUBIC, borderMode=edge); z = m.shape[1] / W
        ok &= cv2.remap(m, x * z, v * z, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE) < 100; return im, ok, np.where(ok, np.minimum(1, fine * slant / px) * np.maximum(slant, 0) ** 1.3, 0).astype(np.float32)
    def depths(self):
        """How far behind (or before) the surveyed face the ground floor and the rest really stand: where the photos agree best."""
        for part in (0, 1):
            if part and self.top - self.first < 2: continue
            tries = np.arange(-6, 1.6, .25) if part == 0 else np.arange(-2, 2.1, .25); got = []
            for d in tries:
                deep = [self.deep[0] + d, self.deep[1]] if part == 0 else [self.deep[0], self.deep[1] + d]; fs = []
                for q, g in self.views[:12]:
                    im, ok, w = self.flat(q, 10, deep); cut = min(im.shape[0] - 3, round((self.top - self.first) * 10)); keep = slice(cut, None) if part == 0 else slice(0, max(cut, 3)); e = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY)[keep].astype(np.float32); fs.append((smooth(e, .7) - smooth(e, 9), ok[keep], w[keep]))
                tot = n = 1e-6
                for i, (g, a, v) in enumerate(fs):
                    for h, b, w in fs[i + 1:]:
                        m = a & b
                        if m.sum() < 150: continue
                        x, y = g[m], h[m]; c = math.sqrt(float(v[m].mean() * w[m].mean())) * math.sqrt(m.sum()); tot += c * float(x @ y) / (math.sqrt(float(x @ x) * float(y @ y)) + 1); n += c
                got.append(tot / n if n > 1e-3 else -1)
            got = np.array(got); plain = got[np.abs(tries) < .3].max(); fair = got - .02 * np.abs(tries); k = int(fair.argmax()); self.deep[part] = self.deep[part] + (float(tries[k]) if got[k] > plain + .05 and 0 < k < len(tries) - 1 else 0.); self.sure = max(self.sure, float(got.max()))

def match(A, a, B, b, l, top):
    """The slide, varying evenly over the wall, that lays picture B on A (both at 10 px a metre, a and b where they count)."""
    H, W = A.shape; r = 5; rows, dx, dy, ws = [], [], [], []; high = [(0, H)] if H < 90 else [(0, H // 2), (H // 2, H)]
    for c in range(30, max(31, W - 20), 40):
        x0, x1 = max(0, c - 35), min(W, c + 35)
        for y0, y1 in high:
            sub, m = A[y0:y1, x0:x1], a[y0:y1, x0:x1]; best = (-1, 0, 0)
            if m.sum() < 250: continue
            for ddy in range(-r, r + 1):
                for ddx in range(-r, r + 1):
                    ya, yb, xa, xb = max(y0, -ddy, 0), min(y1, H - ddy), max(x0, -ddx), min(x1, W - ddx); t, n = B[ya + ddy:yb + ddy, xa + ddx:xb + ddx], b[ya + ddy:yb + ddy, xa + ddx:xb + ddx] & a[ya:yb, xa:xb]
                    k = n.sum()
                    if k < 250: continue
                    x, y = A[ya:yb, xa:xb][n], t[n]; v = float(x @ y) / (math.sqrt(float(x @ x) * float(y @ y)) + 1) - .005 * math.hypot(ddx, ddy)
                    if v > best[0]: best = (v, ddx, ddy)
            if best[0] > .3 and max(abs(best[1]), abs(best[2])) < r: rows.append([1, (c / 10 - l / 2) / 10, (top / 2 - (y0 + y1) / 20) / 10]); dx.append(best[1] / 10); dy.append(-best[2] / 10); ws.append(best[0])
    if not rows: return None, 0
    R, w = np.array(rows, float), np.array(ws); fix = np.diag([.02, .6, .6]); G = (R * w[:, None]).T @ R + fix; return np.array([np.linalg.solve(G, (R * w[:, None]).T @ np.array(v)) for v in (dx, dy)]), float(np.mean(w))

def bake(town, wall, photos, deep=None):
    mark = told(wall); mine = [k for e in mark.get('photos', []) for k in photos if k.id.endswith(e)]; s = Wall(town, wall, mine or photos, bool(mine)); s.deep = deep or s.deep; out = dict(wall=wall, w=s, im=None, seen=0.)
    if mark.get('skip') or not (mark or AUTO): return out | dict(why='kept drawn')
    if mine: s.views.sort(key=lambda v: mine.index(v[0]))
    if not s.views or np.mean(s.best > .12) < .35 and not mine: return out | dict(why='no good photos')
    k = [s.flat(q, 10) for q, _ in s.views]; rank = [mine.index(q) for q, _ in s.views] if mine else [0] * len(s.views); year = [time.gmtime(q.i['captured_at'] / 1000).tm_year for q, _ in s.views]; care = [(.4 + .6 * (q.i.get('quality_score') or .4)) * (1 if y >= 2022 else .7 if y == 2021 else .12) if not mine else 1.6 ** -rank[n] for n, ((q, _), y) in enumerate(zip(s.views, year))]
    edges = [(lambda e: smooth(e, .7) - smooth(e, 9))(cv2.cvtColor(im, cv2.COLOR_BGR2GRAY).astype(np.float32)) for im, _, _ in k]; w10 = [w * c for (_, _, w), c in zip(k, care)]; left = set(range(len(k))); first = max(left, key=lambda i: w10[i].sum()); warps, fits, gains = {first: None}, {first: 1.}, {first: np.ones(3)}; left.remove(first)
    base, light, best = edges[first].copy(), smooth(k[first][0], 1), w10[first].copy()
    while left:  # each next photo is laid on what is already there
        i = max(left, key=lambda i: (np.minimum(w10[i], best)).sum()); left.remove(i); warp, fit = match(base, best > 0, edges[i], k[i][1], s.l, s.top)
        if warp is None: continue
        im, ok, w = s.flat(s.views[i][0], 10, warp=warp); both = ok & (best > 0); w = w * care[i] * (.3 + .7 * fit)
        if both.sum() < 200: continue
        gain = np.clip(np.median((light[both] + 4) / (smooth(im, 1)[both] + 4), 0), .3, 3.5); g = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY).astype(np.float32); warps[i], fits[i], gains[i] = warp, fit * math.exp(-(float(np.abs(smooth(im, 1) * gain - light)[both].mean()) / 30) ** 2), gain; new = w > best * 1.15
        base[new] = (smooth(g, .7) - smooth(g, 9))[new]; light[new] = (smooth(im, 1) * gain)[new]; best = np.maximum(best, w)
    # As few photos as will do: each further one must show enough that the others do not, or show it much better.
    val = {i: np.sqrt(np.clip(w10[i], 0, 1)) * (.3 + .7 * fits[i]) for i in warps}; use, now = [], np.zeros_like(best); area = now.size
    while len(use) < 7 and not mine:
        i = max((i for i in val if i not in use), key=lambda i: np.maximum(val[i] - now, 0).sum(), default=None)
        if i is None: break
        fresh = ((now == 0) & (val[i] > .1)).sum() / area; more = np.maximum(val[i] - now, 0).sum() / area
        if use and fresh < .05 and more < .07: break
        use.append(i); now = np.maximum(now, val[i])
    use = use or sorted(warps); ims, ws = [], []
    for i in use: im, ok, w = s.flat(s.views[i][0], PX, warp=warps[i]); ims.append(np.clip(im * gains[i], 0, 255).astype(np.uint8)); ws.append(w * care[i] * (.3 + .7 * fits[i]))
    # What most of them show; then, place by place, the best photo that shows about that, changing photo as seldom as may be.
    q = 8 / PX; S = np.stack([small(cv2.GaussianBlur(i, (0, 0), PX / 12), q) for i in ims]); V = np.stack([small(w, q) for w in ws]); O = V > .015; seen = O.any(0)
    with np.errstate(all='ignore'): import warnings; warnings.simplefilter('ignore'); mid = np.nanmedian(np.where(O[..., None], S, np.nan), 0)
    off = np.nan_to_num(np.abs(S - mid).mean(-1), nan=99); like = np.stack([smooth(v * np.exp(-(o / 30) ** 2), 4) for v, o in zip(V, off)]) * O; much = like.reshape(len(like), -1).sum(1); like = np.sqrt(like) * (1 + 1.2 * much / much.max())[:, None, None]; pick = like.argmax(0); W, H = s.size(PX); im, tot = np.zeros((H, W, 3), np.float32), np.zeros((H, W), np.float32)
    for n, (g, w) in enumerate(zip(ims, ws)):
        a = smooth(cv2.resize(((pick == n) & seen).astype(np.float32), (W, H), interpolation=cv2.INTER_LINEAR), PX / 10) * (w > .01); im += g * a[..., None]; tot += a
    ok = tot > .05; im /= np.maximum(tot, 1e-6)[..., None]; return out | tidy(im, ok, s) | dict(off=[float(np.hypot(*warps[i][:, 0])) for i in use if warps[i] is not None], ids=[s.views[i][0].id for i in use], fit=float(np.mean([fits[i] for i in use])), why='')

def copy(im, ok, px, most=34):
    """Fills what is hidden with a like part of the same wall: the slide along (or up a bit) under which what is round the gap agrees best."""
    k = 8 / px; a, m = small(im * ok[..., None], k), small(ok, k); a = a / np.maximum(m, 1e-3)[..., None]; m = m > .85; H, W = m.shape; n, lab = cv2.connectedComponents((~m).astype(np.uint8)); im, ok = im.copy(), ok.copy(); told = []
    big = cv2.resize(lab.astype(np.uint8 if n < 256 else np.int16), im.shape[1::-1], interpolation=cv2.INTER_NEAREST)
    for c in sorted(range(1, n), key=lambda c: (lab == c).sum()):
        hole = lab == c; ring = (cv2.dilate(hole.astype(np.uint8), np.ones((13, 13), np.uint8)) > 0) & m; best = None
        if ring.sum() < 12: continue
        hy, hx = np.nonzero(hole); ry, rx = np.nonzero(ring)
        for dy in range(-6, 7, 2) if H < 60 else range(-32, 33, 2):
            for dx in range(-W + 4, W - 3):
                if abs(dx) < 4 and abs(dy) < 8: continue
                y, x = hy + dy, hx + dx; good = (y >= 0) & (y < H) & (x >= 0) & (x < W)
                if good.mean() < .75: continue
                have = m[y[good], x[good]].sum() / len(hy)
                if have < .75: continue
                y, x = ry + dy, rx + dx; g = (y >= 0) & (y < H) & (x >= 0) & (x < W); g[g] &= m[y[g], x[g]]
                if g.sum() < .4 * len(ry): continue
                d = float(np.abs(a[y[g], x[g]] - a[ry[g], rx[g]]).mean()) + 14 * (1 - have) + .25 * abs(dy)
                if best is None or d < best[0]: best = (d, dx, dy)
        if best is None or best[0] > most: continue
        dx, dy = round(best[1] / k), round(best[2] / k); M = np.float32([[1, 0, -dx], [0, 1, -dy]]); src = cv2.warpAffine(im, M, im.shape[1::-1]); have = cv2.warpAffine(ok.astype(np.uint8), M, im.shape[1::-1]) > 0
        want = (big == c) | (~ok & (cv2.dilate((big == c).astype(np.uint8), np.ones((9, 9), np.uint8)) > 0)); put = want & have; near = ok & (cv2.dilate(want.astype(np.uint8), np.ones((px // 2 * 2 + 1,) * 2, np.uint8)) > 0) & have
        if near.sum() > 40: src = src * np.clip((np.median(im[near], 0) + 6) / (np.median(src[near], 0) + 6), .6, 1.7)
        soft = np.clip(smooth(put, px / 12) * 2, 0, 1) * have; soft[put & ~ok] = 1; im = im * (1 - soft[..., None]) + src * soft[..., None]; told.append((put, 0)); ok = ok | put
    return im, ok
def feet(im, ok, s):
    """Draws doors and windows down to the ground where the pavement, bikes or cars hid their lowest part."""
    H, W = ok.shape; reach = int(1.5 * PX); body = int(2.6 * PX)
    if H < reach + body: return im, ok
    seen = ok[::-1]; up = np.where(seen[:reach + body].any(0), seen[:reach + body].argmax(0), reach + body).astype(np.float32); fine = up <= reach
    if not fine.any(): return im, ok
    up = np.interp(np.arange(W), np.flatnonzero(fine), up[fine]); n = max(2, W // (PX // 2)); at = (np.arange(n) + .5) * W / n; low = [np.percentile(up[max(0, int(c - 4 * PX)):int(c + 4 * PX)], 45) for c in at]  # the line of the pavement, not each bike before it
    low = cv2.GaussianBlur(np.array(low, np.float32)[None], (0, 0), 3, borderType=cv2.BORDER_REPLICATE)[0]; up = np.interp(np.arange(W), at, low).astype(np.float32)
    y = np.arange(H)[:, None].repeat(W, 1).astype(np.float32); x = np.arange(W, dtype=np.float32)[None].repeat(H, 0); top = H - reach - body; k = (H - up - top) / (H - top); y = np.where(y > top, top + (y - top) * k[None], y).astype(np.float32)
    return cv2.remap(im.astype(np.float32), x, y, cv2.INTER_LINEAR), cv2.remap(ok.astype(np.uint8), x, y, cv2.INTER_NEAREST) > 0
def tidy(im, ok, s):
    im, ok = feet(im, ok, s)
    seen = float(ok.mean()); low = round(s.top * PX - s.first * PX); street = float(ok[low:].mean()) if low < ok.shape[0] - 2 else seen
    if (seen < .5 or street < .3) and not s.chosen: return dict(im=None, seen=seen)
    hole = (~ok).astype(np.uint8); deep = cv2.distanceTransform(np.pad(hole, 1, mode='edge'), cv2.DIST_L2, 3)[1:-1, 1:-1]; thin = ((hole > 0) & (cv2.dilate((deep > PX * .15).astype(np.uint8), np.ones((3, 3), np.uint8), iterations=PX // 6) == 0)).astype(np.uint8)
    if thin.any(): im = cv2.inpaint(np.clip(im, 0, 255).astype(np.uint8), thin, 3, cv2.INPAINT_TELEA).astype(np.float32); ok = ok | (thin > 0)
    im, ok = copy(im.astype(np.float32), ok, PX, 60 if s.chosen else 34); full = float(ok.mean())
    if full < .8 and not s.chosen: return dict(im=None, seen=seen)
    return dict(im=np.clip(spread(im, ok), 0, 255).astype(np.uint8), seen=seen, full=full)

with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'photos_walls.json')) as f: TOLD = json.load(f)
PARTS, TOLD = TOLD['parts'], TOLD['walls']
def told(wall):
    """What was settled by eye about a wall."""
    m = (wall['a'] + wall['b']) / 2; return next((t for t in TOLD if math.hypot(m[0] - t['at'][0], m[1] - t['at'][1]) < 1 and math.dist(wall['a'], wall['b']) > 2), {})
def trim(done):
    """Cuts off what belongs to a neighbour."""
    for b in done:
        s = b['w']; s.a0, s.b0 = s.a, s.b; t = told(b['wall'])
        if b['im'] is None or not any(k in t for k in ('cut', 'top', 'foot')): continue
        H, W = b['im'].shape[:2]; x0, x1 = t.get('cut', (0, 1)); top = t.get('top', 1) * s.top; b['im'] = b['im'][round((s.top - top) * PX):H - round(t.get('foot', 0) * H), round(x0 * W):round(x1 * W)]; s.top = top; s.first = min(s.first, top)
        if not t.get('stretch', 1): s.a, s.b = s.a + s.u * s.l * x0, s.a + s.u * s.l * x1
        s.l = math.dist(s.a, s.b); b['im'] = cv2.resize(b['im'], (round(s.l * PX), round(top * PX)), interpolation=cv2.INTER_AREA)
def cut(done):
    """The finished walls in pieces small enough for the sheets, coarser above the ground floor."""
    out = []
    for b in done:
        if b['im'] is None: continue
        s = b['w']; n = max(1, math.ceil(s.l / WIDE)); H, W = b['im'].shape[:2]; mid = round((s.top - s.first) * PX)
        kept = []
        for k in range(n):
            x0, x1 = W * k // n, W * (k + 1) // n
            kept.append(k)
            for y0, y1, ya, yb, px in ((0, s.first, mid, H, PX), (s.first, s.top, 0, mid, HIGH))[0 if told(b['wall']).get('ground', 1) else 1:]:
                if yb - ya < 8: continue
                im = b['im'][ya:yb, x0:x1]; im = im if px == PX else cv2.resize(im, None, fx=px / PX, fy=px / PX, interpolation=cv2.INTER_AREA)
                al = b.get('alpha'); al = None if al is None else cv2.resize(al[ya:yb, x0:x1], im.shape[1::-1], interpolation=cv2.INTER_NEAREST)
                out.append(dict(alpha=al, a=s.a + s.u * s.l * k / n, b=s.a + s.u * s.l * (k + 1) / n, y0=y0, y1=y1, px=px, im=im, open=np.zeros(im.shape[:2], bool), dull=(k + .5) / n < told(b['wall']).get('dull', 0), ids=b['ids'], building=b['wall']['building'], street=b['wall']['street']))
        # Where a photo stops part of the way along or up a wall, a pilaster or a ledge covers the join.
        hue = lambda g: '#%02x%02x%02x' % tuple(int(v * .8) for v in np.median(g.reshape(-1, 3), 0)[::-1]); at = lambda t: [round(float(v), 2) for v in s.a + s.u * s.l * t]
        for k in kept:
            x0, x1 = W * k // n, W * (k + 1) // n
            for t, side, far in ((k / n, k - 1, s.a0), ((k + 1) / n, k + 1, s.b0)):
                if side in kept or math.dist(at(t), far) < .5: continue
                JOINS.append([*at(t), *at(t), 0 if told(b['wall']).get('ground', 1) else round(float(s.first), 2), round(float(s.top), 2), *[round(float(v), 3) for v in s.n], hue(b['im'][:, max(0, x0 if side < k else x1 - PX):x0 + PX if side < k else x1])])
            if s.top < b['wall']['h'] - .6: JOINS.append([*at(k / n), *at((k + 1) / n), round(float(s.top), 2), round(float(s.top), 2), *[round(float(v), 3) for v in s.n], hue(b['im'][:PX, x0:x1])])
    return out
JOINS = []

def spread(im, ok):
    """Fills what is open from what is round it, coarser the farther in."""
    if min(im.shape[:2]) < 3 or ok.all(): return im
    k = ok.astype(np.float32); a = cv2.resize(im * k[..., None], None, fx=.5, fy=.5, interpolation=cv2.INTER_AREA); b = cv2.resize(k, None, fx=.5, fy=.5, interpolation=cv2.INTER_AREA); a = a / np.maximum(b, 1e-6)[..., None]
    return np.where(ok[..., None], im, cv2.resize(spread(a, b > .02), im.shape[1::-1], interpolation=cv2.INTER_LINEAR))
LIGHT = lambda v: (np.asarray(v, float) / 255) ** 2.2
def even(done):
    """Brings each wall to a fair daylight, all walls of a building alike, and takes out most of a tint."""
    by = {}
    for b in done:
        if b['im'] is not None: by.setdefault(b['wall']['building'], []).append(b)
    for bs in by.values():
        for b in bs: v = small(LIGHT(b['im']), .12).reshape(-1, 3); l = v.mean(1); b['mid'] = np.median(v[l >= np.percentile(l, 40)], 0) + .004
        whole = np.exp(np.average([np.log(b['mid']) for b in bs], axis=0, weights=[b['w'].l for b in bs]))
        for b in bs:
            m = b['mid']; own = .5 * np.log(whole / m); grey = (m * np.exp(own)).mean(); g = own + .75 * math.log(.24 / grey) - .3 * np.log(m * np.exp(own) / grey); v = LIGHT(b['im']) * np.exp(np.clip(g, -1, 1.7)) * (1 + told(b['wall']).get('warm', 0) * np.array([-.3, 0, .2])); v = np.where(v > .5, .5 + .4 * (1 - np.exp(-(v - .5) / .4)), v); b['im'] = np.clip(255 * v ** (1 / 2.2), 0, 255).astype(np.uint8)

def glass(b):
    """A guess at which parts are windows: smooth places clearly darker or bluer than the wall."""
    v = smooth(b['im'], b['px'] / 16); l = v.mean(-1); wall = np.percentile(l, 70); blue = v[..., 0] - v[..., 2]; m = (np.clip((.62 * wall - l) / (.16 * wall + 1), 0, 1) + np.clip((blue - 12) / 14, 0, 1)).clip(0, 1)
    return cv2.morphologyEx(smooth(m, b['px'] / 14), cv2.MORPH_OPEN, np.ones((max(3, b['px'] // 5),) * 2))

def panes(b):
    """The windows marked by eye on a wall, each with a number of its own (0 is no window), and the same with the bars between those side by side."""
    H, W = b['im'].shape[:2]; at, whole = np.zeros((2, H, W), np.int32); n = m = 0; line = .03 * PX
    for xs, ys, drop, *one in told(b['wall'])['windows']:
        first = n
        for y0, y1 in ys:
            for e, (x0, x1, *many) in enumerate(xs):
                k = many[0] if many else 1; m += 1; cv2.fillPoly(whole, [np.round([[W * x, H * y + H * drop * x] for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]).astype(np.int32)], m)
                for i in range(k):
                    a, c = (W * (x0 + (x1 - x0) * j / k) + d for j, d in ((i, line * (i > 0)), (i + 1, -line * (i < k - 1)))); own = first + e // one[0] + 1 if one else n + 1; n = max(n, own)
                    cv2.fillPoly(at, [np.round([[a, H * y0 + H * drop * a / W], [c, H * y0 + H * drop * c / W], [c, H * y1 + H * drop * c / W], [a, H * y1 + H * drop * a / W]]).astype(np.int32)], own)
    return at, n, whole, m
def relight(b):
    """Takes the light of the day the photo was taken out of a wall whose windows are marked: lamps behind the glass, and sun, shade and glow on the wall round it."""
    if b['im'] is None or 'windows' not in told(b['wall']): return
    at, n, whole, m = panes(b); v = LIGHT(b['im']) + .002; l = v @ np.array([.07, .72, .21]); wall = whole == 0; H = at.shape[0]; k = 6 / PX
    # The wall: what changes slowly along it is mostly light, not paint.
    w = small(wall, k); s = 2.2 * 6; near = smooth(w, s); mid = np.median(np.log(v[wall][::23]), 0); f = np.dstack([smooth(small(np.log(v[..., c]) * wall, k), s) / np.maximum(near, .02) - mid[c] for c in range(3)]); one = f.mean(2, keepdims=True)
    f = .5 * np.clip(one, -.8, .8) + .4 * np.clip(f - one, -.25, .25); f *= np.clip(near / .15, 0, 1)[..., None]; out = v * np.exp(-cv2.resize(f.astype(np.float32), at.shape[::-1], interpolation=cv2.INTER_LINEAR))
    # The glass: alike by day whether or not a lamp was on, but keeping its blinds, bars and rooms.
    alpha = np.full(at.shape, 255, np.uint8); dice = np.random.default_rng(b['wall']['building'] * 1000 + int(abs(b['wall']['a'][0])) % 1000)
    if told(b['wall']).get('warm'):  # taken at dusk: the glow on the frames goes too
        rim = wall & (cv2.dilate((~wall).astype(np.uint8), np.ones((PX // 2 + 1,) * 2, np.uint8)) > 0); base = np.exp(mid); lum = base @ np.array([.07, .72, .21]); lit = rim * np.clip((l / lum - 1.1) / .5, 0, 1) * np.clip((v[..., 2] / v[..., 0] / (base[2] / base[0]) - 1.1) / .4, 0, 1); out = out * (1 - lit[..., None]) + base * .8 * lit[..., None]
    def each(at, n):
        """Where each number is, without searching the whole wall for it."""
        y, x = np.nonzero(at); k = at[y, x]; o = np.argsort(k, kind='stable'); return [(y[i], x[i]) for i in np.split(o, np.searchsorted(k[o], np.arange(2, n + 1))) if len(i)]
    for y, x in each(whole, m):
        g = l[y, x]; mean = np.median(g); to = min(.06 * min((mean / .06) ** .35, 1.7), 2.2 * mean); d = to * np.clip(g / mean, .1, 6) ** (.15 if told(b['wall']).get('mirror') and y.max() > H - 1.5 * PX else .6); hue = np.clip(v[y, x] / g[:, None], .5, 2); keep = np.where(hue[:, :1] > hue[:, 2:], .65, .3); out[y, x] = d[:, None] * (keep * hue + (1 - keep) * np.array([1.22, 1.02, .85]))
    # When each is lit: the lower, the sooner, so that a window's edge, half wall, counts as dark. The times are dealt out evenly, so that no wall is all dark or all lit by luck.
    rooms = each(at, n); street = np.array([y.max() > H - 1.5 * PX for y, x in rooms], bool)
    for low in (True, False):
        own = np.flatnonzero(street == low); turn = (dice.permutation(len(own)) + dice.random(len(own))) / max(len(own), 1)
        for i, t in zip(own, turn): alpha[rooms[i]] = round(102 + 60 * t * (.6 if low else 1))
    b['im'] = np.clip(255 * np.clip(out, 0, 1) ** (1 / 2.2), 0, 255).astype(np.uint8); b['alpha'] = alpha

def gaps(open_):
    """Where a piece is open, as pairs of 0 to 1 along it."""
    e = np.flatnonzero(np.diff(np.concatenate(([0], open_.astype(int), [0])))); return [round(float(v) / len(open_), 3) for v in e]

SIDE, CELL = 2048, 130
def save(town, done, images):
    """Sheets of pieces by map square, and the list of where each goes."""
    os.makedirs(PUBLIC + '/photos', exist_ok=True); on = [b for b in done if b['im'] is not None]; squares = {}; out, names = [], []; ids = sorted({i for b in on for i in b['ids']}); pens, jobs = cf.ThreadPoolExecutor(4), []
    for b in on: m = (b['a'] + b['b']) / 2; squares.setdefault((math.floor(m[0] / CELL), math.floor(m[1] / CELL)), []).append(b)
    small = []
    for (i, j), bs in sorted(squares.items()):
        page = None
        def close():
            if page is None: return
            name = f'{i}_{j}_{len([n for n in names if n[0].startswith(f"{i}_{j}_")])}'; h = min(SIDE, 2 ** math.ceil(math.log2(max(page['y'] + page['row'], 64)))); jobs.append(pens.submit(cv2.imwrite, f'{PUBLIC}/photos/{name}.webp', page['g'][:h], [cv2.IMWRITE_WEBP_QUALITY, 80]))
            names.append([name, SIDE, h]); out.extend(page['list']); small.append(cv2.resize(page['g'][:h], (SIDE // 8, h // 8), interpolation=cv2.INTER_AREA))
        for b in sorted(bs, key=lambda b: -b['im'].shape[0]):
            g = np.dstack([b['im'], b['alpha'] if b['alpha'] is not None else np.where(b['open'], 2, 255 - 85 * glass(b) * (not b['dull'])).astype(np.uint8)]); g = cv2.copyMakeBorder(g, 6, 6, 6, 6, cv2.BORDER_REPLICATE); h, w = g.shape[:2]
            if page is not None and page['x'] + w > SIDE: page.update(x=0, y=page['y'] + page['row'], row=0)
            if page is None or page['y'] + h > SIDE: close(); page = dict(g=np.full((SIDE, SIDE, 4), (90, 90, 90, 2), np.uint8), x=0, y=0, row=0, list=[], n=0)
            page['g'][page['y']:page['y'] + h, page['x']:page['x'] + w] = g
            page['list'].append([len(names), *[round(float(v), 2) for v in (*b['a'], *b['b'], b['y0'], b['y1'])], page['x'] + 6, page['y'] + 6, w - 12, h - 12, gaps(b['open'][0]), b['building'], [ids.index(k) for k in b['ids']], int(b['alpha'] is not None)]); page['x'] += w; page['row'] = max(page['row'], h)
        close()
    assert all(j.result() for j in jobs); total = sum(os.path.getsize(f'{PUBLIC}/photos/{n[0]}.webp') for n in names)
    wide = np.zeros((sum(s.shape[0] for s in small), SIDE // 8, 4), np.uint8); y = 0; rows = []
    for s in small: wide[y:y + len(s)] = s; rows.append(y); y += len(s)
    cv2.imwrite(f'{PUBLIC}/photos/small.webp', wide, [cv2.IMWRITE_WEBP_QUALITY, 70]); tone = {}
    # The drawn floors above take the photos' shade, unless those show only the foot of a tower.
    for k in {b['building'] for b in on if max(c['y1'] for c in on if c['building'] == b['building']) > .4 * town.buildings[b['building']]['h']}: p = np.vstack([b['im'][~b['open'] if b['alpha'] is None else b['alpha'] == 255].reshape(-1, 3)[::97] for b in on if b['building'] == k and (b['y0'] > 0 or not any(c['y0'] > 0 for c in on if c['building'] == k))]); l = p.mean(1); p = p[(l >= np.percentile(l, 45)) & (l <= np.percentile(l, 90))]; tone[k] = '#%02x%02x%02x' % tuple(int(v) for v in np.median(p, 0)[::-1])
    who = [[k, images[k]['creator']['username'], time.gmtime(images[k]['captured_at'] / 1000).tm_year] for k in ids]
    with open(f'{PUBLIC}/data/photos.json', 'w') as f: json.dump(dict(licence='CC BY-SA 4.0, Mapillary contributors; changed: flattened, joined, recoloured', sheets=[n + [y] for n, y in zip(names, rows)], small=[SIDE // 8, len(wide)], pieces=out, joins=JOINS, tones=tone, sources=who), f, separators=(',', ':'))
    for f in os.listdir(f'{PUBLIC}/photos'):  # sheets of an earlier run
        if re.fullmatch(r'-?\d+_-?\d+_\d+\.webp', f) and f[:-5] not in {n[0] for n in names}: os.remove(f'{PUBLIC}/photos/{f}')
    print(len(names), 'sheets', round(total / 1e6, 1), 'MB,', len(out), 'pieces, small', os.path.getsize(f'{PUBLIC}/photos/small.webp') // 1024, 'KB, from', len(ids), 'photos by', sorted({w[1] for w in who}))
PUBLIC = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../public')

def sheet(done, path, wide=2400):
    """Every wall, one below the other, with what is known of it."""
    rows, row, x, H = [], [], 0, 330
    for n, b in enumerate(done):
        g = np.full((H, 70, 3), 60, np.uint8)
        if b['im'] is None and b.get('why') == 'kept drawn': continue
        if b['im'] is not None: k = min(300 / b['im'].shape[0], (wide - 20) / b['im'].shape[1]); g = cv2.resize(b['im'], None, fx=k, fy=k, interpolation=cv2.INTER_AREA); g = cv2.copyMakeBorder(g, 0, H - g.shape[0], 0, max(0, 200 - g.shape[1]) + 8, cv2.BORDER_CONSTANT, value=(25, 25, 25))
        cv2.putText(g, f"{b.get('name', n)} {b['seen']:.0%}" + (f" of {len(b['ids'])} fit {b['fit']:.2f} deep {np.mean(b['w'].deep[0]):.1f}" if b['im'] is not None else ''), (3, H - 8), cv2.FONT_HERSHEY_SIMPLEX, .42, (0, 255, 255), 1, cv2.LINE_AA)
        if x + g.shape[1] > wide: rows.append(row); row, x = [], 0
        row.append(g); x += g.shape[1]
    rows.append(row); cv2.imwrite(path, np.vstack([cv2.copyMakeBorder(np.hstack(r), 0, 0, 0, wide - sum(g.shape[1] for g in r), cv2.BORDER_CONSTANT) for r in rows if r]), [cv2.IMWRITE_JPEG_QUALITY, 88])

AUTO = True
def ready(town, photos, deep, auto): global SHARED, AUTO; SHARED, AUTO = (town, photos, deep), auto; cv2.setNumThreads(1)
def one(a): return bake(SHARED[0], a[1], SHARED[1], SHARED[2].get(a[0]))

def part(name):
    """The walls of a part, its photos and the walls' depths."""
    town = Town(); x0, z0, x1, z1, street, least, _ = PARTS[name]; walls = [w for w in town.walls() if x0 <= (w['a'][0] + w['b'][0]) / 2 < x1 and z0 <= (w['a'][1] + w['b'][1]) / 2 <= z1 and street in w['street'] and math.dist(w['a'], w['b']) > least]
    with open(f'{DIR}/images.json') as f: images = {i['id']: i for i in json.load(f)}
    have = {k: i for k, i in images.items() if os.path.exists(f'{DIR}/img/{k}.jpg') or os.path.exists(f'{DIR}/small/{k}.jpg')}; photos, deep = fitted(town, walls, have, f'{DIR}/fit_{name}.json', lambda q: Photo(have[q['id']], q['cam'], np.array(q['R']), np.array(q['c']), q['sfm']))
    return town, walls, photos, deep
def finish(name, path=None):
    town, walls, photos, deep = part(name); t = time.time()
    with cf.ProcessPoolExecutor(4, initializer=ready, initargs=(town, photos, deep, bool(PARTS[name][6]))) as ex: done = list(ex.map(one, enumerate(walls)))
    for b in done: b['w'].views = []
    l = sum(b['w'].l for b in done); off = [o for b in done for o in b.get('off', [])]; print(f"{name}: {round(time.time() - t)} s; {sum(b['w'].l for b in done if b['im'] is not None) / l:.0%} of {l:.0f} m of wall gets photos, which differ by {np.median(off or [0]) * 100:.0f} cm (middle) before the last fitting")
    for n, b in enumerate(done): b['name'] = f"{n} ({(b['wall']['a'][0] + b['wall']['b'][0]) / 2:.0f},{(b['wall']['a'][1] + b['wall']['b'][1]) / 2:.0f}) {b['w'].l:.0f}m"
    with open(f'{DIR}/part_{name}.pkl', 'wb') as f: pickle.dump(done, f)
    if path: even(done); trim(done); [relight(b) for b in done]; sheet(done, path)
def views(name, path, most=7):
    town, walls, photos, deep = part(name); rows = []
    for n, w in enumerate(walls):
        s = Wall(town, w, photos); s.deep = deep.get(n) or s.deep; got = []
        if s.l < 5: continue
        for q, _ in s.views: im, ok, v = s.flat(q, 12); got.append((v.mean() * (1 if q.i['captured_at'] > 1.6e12 else .5), q, im, ok, v))
        row = []
        for _, q, im, ok, v in sorted(got, key=lambda g: -g[0])[:most]:
            im = np.where(ok[..., None], im, im // 3).astype(np.uint8); k = min(320 / im.shape[1], 170 / im.shape[0]); im = cv2.resize(im, None, fx=k, fy=k); im = cv2.copyMakeBorder(im, 16, 174 - im.shape[0], 0, 328 - im.shape[1], cv2.BORDER_CONSTANT); y = time.gmtime(q.i['captured_at'] / 1000)
            cv2.putText(im, f'{n}: {q.id[-6:]} {y.tm_year % 100}-{y.tm_mon} {v.mean():.2f} l{im[im.max(2) > 0].mean() if im.any() else 0:.0f}', (2, 12), 0, .42, (0, 255, 255), 1); row.append(im)
        if not got or max(g[0] for g in got) < .12: continue
        row += [np.zeros((190, 328, 3), np.uint8)] * (most - len(row)); rows.append(np.hstack(row))
    if not rows: print('no photo shows enough of any wall here'); return
    cv2.imwrite(path, np.vstack(rows), [cv2.IMWRITE_JPEG_QUALITY, 88])
def join():
    done = []
    for name in PARTS:
        if not os.path.exists(f'{DIR}/part_{name}.pkl'): print('not baked yet:', name); continue
        with open(f'{DIR}/part_{name}.pkl', 'rb') as f: done += [dict(b, auto=PARTS[name][6]) for b in pickle.load(f)]
    # A larger map numbers its buildings anew.
    key = lambda w: (*np.round(w['a'], 1), *np.round(w['b'], 1)); now = {key(w): w['building'] for w in Town().walls()}; there = [b for b in done if key(b['wall']) in now]
    if len(there) < len(done): print(len(done) - len(there), 'walls are no longer on the map')
    done = there
    for b in done: b['building'] = b['wall']['building'] = now[key(b['wall'])]
    once = {}  # a wall may be in two parts: once is enough, and one picked by eye comes first
    for b in sorted(done, key=lambda b: (b['im'] is None, b['auto'])):
        if not told(b['wall']).get('skip'): once.setdefault((*np.round(b['wall']['a'], 1), *np.round(b['wall']['b'], 1)), b)
    done = [b for b in done if any(b is o for o in once.values())]
    with open(f'{DIR}/images.json') as f: images = {i['id']: i for i in json.load(f)}
    even(done); trim(done); [relight(b) for b in done]; save(Town(), cut(done), images)

if __name__ == '__main__':
    cv2.setNumThreads(1); what = {'part': finish, 'views': views, 'join': join}.get(sys.argv[1] if len(sys.argv) > 1 else '')
    if not what: sys.exit(__doc__)
    what(*sys.argv[2:])
