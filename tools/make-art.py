#!/usr/bin/env python3
"""Tank Arenası: kapak, simge ve varsayılan avatar üretir (Pillow ile, tümü kodla çizilir).

Kullanım:
  node tools/export-map.js foundry > tools/foundry.json
  python3 tools/make-art.py tools/foundry.json assets/img   (ya da: npm run art)
"""
import json, math, random, sys
from PIL import Image, ImageDraw, ImageFilter

S = 2  # süper örnekleme
TILE = 40

FLOOR = ((18, 24, 38), (21, 28, 44))
SEAM = (27, 35, 53)
STEEL = (42, 53, 80); STEEL_TOP = (58, 72, 104); STEEL_EDGE = (75, 91, 128)
BRICK = (143, 58, 44); BRICK_TOP = (176, 74, 54); MORTAR = (59, 29, 24)
RED = (239, 68, 68); RED_D = (127, 29, 29); BLUE = (96, 165, 250); BLUE_D = (30, 58, 138)


def shade(c, k):
    if k < 0:
        return tuple(max(0, int(v * (1 + k))) for v in c)
    return tuple(min(255, int(v + (255 - v) * k)) for v in c)


def glow(img, x, y, r, color, strength=1.0):
    layer = Image.new('RGBA', img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    for i in range(12, 0, -1):
        rr = r * i / 12
        a = int(255 * strength * (1 - i / 12) ** 1.6)
        d.ellipse([x - rr, y - rr, x + rr, y + rr], fill=color + (a,))
    layer = layer.filter(ImageFilter.GaussianBlur(r * 0.25))
    img.alpha_composite(layer)


def rot(pts, a, cx, cy):
    ca, sa = math.cos(a), math.sin(a)
    return [(cx + x * ca - y * sa, cy + x * sa + y * ca) for x, y in pts]


def rrect(w, h):
    return [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]


def draw_tank(img, x, y, a, tur, color, dark, scale=1.0, cls='striker', recoil=0):
    d = ImageDraw.Draw(img)
    r = {'scout': 14, 'striker': 15, 'bastion': 18, 'ricochet': 15}[cls] * scale
    L, W, trW = r * 2.15, r * 1.8, r * 0.42
    # gölge
    sh = Image.new('RGBA', img.size, (0, 0, 0, 0))
    ImageDraw.Draw(sh).polygon(rot(rrect(L, W), a, x + 4 * scale, y + 6 * scale), fill=(0, 0, 0, 120))
    img.alpha_composite(sh.filter(ImageFilter.GaussianBlur(3 * scale)))
    # paletler
    for s in (-1, 1):
        ty = s * (W / 2 - trW / 2)
        pts = [(-L / 2 - 1, ty - trW / 2), (L / 2 + 1, ty - trW / 2), (L / 2 + 1, ty + trW / 2), (-L / 2 - 1, ty + trW / 2)]
        d.polygon(rot(pts, a, x, y), fill=(11, 15, 23))
        k = -L / 2 + 2
        while k < L / 2:
            seg = [(k, ty - trW / 2 + 1), (k + 1.4 * scale, ty - trW / 2 + 1), (k + 1.4 * scale, ty + trW / 2 - 1), (k, ty + trW / 2 - 1)]
            d.polygon(rot(seg, a, x, y), fill=(43, 52, 70))
            k += 6 * scale
    # gövde
    bw, bl = W - trW * 1.2, L * 0.92
    if cls == 'ricochet':
        body = [(-bl / 2, -bw / 2 + 4 * scale), (-bl / 2 + 6 * scale, -bw / 2), (bl / 2 - 6 * scale, -bw / 2), (bl / 2, 0), (bl / 2 - 6 * scale, bw / 2), (-bl / 2 + 6 * scale, bw / 2), (-bl / 2, bw / 2 - 4 * scale)]
    elif cls == 'scout':
        body = [(-bl / 2, -bw / 2), (bl / 2 - 2, -bw / 2 + 3 * scale), (bl / 2 + 2, 0), (bl / 2 - 2, bw / 2 - 3 * scale), (-bl / 2, bw / 2)]
    else:
        body = rrect(bl, bw)
    d.polygon(rot(body, a, x, y), fill=color)
    # alt yarı koyu (ışık yukarıdan)
    half = [(p[0], max(p[1], 0)) for p in body]
    d.polygon(rot(half, a, x, y), fill=shade(color, -0.3))
    d.line(rot([(-bl / 2 + 3, -bw / 2 + 1.5), (bl / 2 - 5, -bw / 2 + 1.5)], a, x, y), fill=shade(color, 0.35), width=max(1, int(1.5 * scale)))
    if cls == 'bastion':
        for s in (-1, 1):
            plate = [(-bl / 2 + 3, s * bw / 2 - 1.5 * scale), (bl / 2 - 3, s * bw / 2 - 1.5 * scale), (bl / 2 - 3, s * bw / 2 + 1.5 * scale), (-bl / 2 + 3, s * bw / 2 + 1.5 * scale)]
            d.polygon(rot(plate, a, x, y), fill=shade(color, -0.4))
    # namlu
    rc = -recoil * scale
    if cls == 'bastion':
        barrel = [(rc + 2, -4.5 * scale), (rc + r * 1.2, -4.5 * scale), (rc + r * 1.2, 4.5 * scale), (rc + 2, 4.5 * scale)]
        d.polygon(rot(barrel, tur, x, y), fill=dark)
        tip = [(rc + r * 1.1, -5.5 * scale), (rc + r * 1.1 + 5 * scale, -5.5 * scale), (rc + r * 1.1 + 5 * scale, 5.5 * scale), (rc + r * 1.1, 5.5 * scale)]
        d.polygon(rot(tip, tur, x, y), fill=shade(dark, -0.4))
    elif cls == 'scout':
        for o in (-3, 3):
            b = [(rc + 2, (o - 1.5) * scale), (rc + r * 1.15, (o - 1.5) * scale), (rc + r * 1.15, (o + 1.5) * scale), (rc + 2, (o + 1.5) * scale)]
            d.polygon(rot(b, tur, x, y), fill=dark)
    else:
        barrel = [(rc + 2, -3 * scale), (rc + r * 1.3, -3 * scale), (rc + r * 1.3, 3 * scale), (rc + 2, 3 * scale)]
        d.polygon(rot(barrel, tur, x, y), fill=dark)
        if cls == 'ricochet':
            cx, cy = rot([(rc + r * 1.35 + 1, 0)], tur, x, y)[0]
            rr = 3.5 * scale
            d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], outline=shade(color, 0.3), width=max(1, int(2 * scale)))
        else:
            tip = [(rc + r * 1.25, -4.5 * scale), (rc + r * 1.25 + 4 * scale, -4.5 * scale), (rc + r * 1.25 + 4 * scale, 4.5 * scale), (rc + r * 1.25, 4.5 * scale)]
            d.polygon(rot(tip, tur, x, y), fill=shade(dark, -0.4))
    # kule
    tr = r * (0.62 if cls == 'bastion' else 0.55)
    if cls == 'ricochet':
        hexa = [(math.cos(i * math.pi / 3) * tr, math.sin(i * math.pi / 3) * tr) for i in range(6)]
        d.polygon(rot(hexa, tur, x, y), fill=shade(color, 0.1))
    elif cls == 'bastion':
        d.polygon(rot(rrect(tr * 2, tr * 2), tur, x, y), fill=shade(color, 0.1))
    else:
        d.ellipse([x - tr, y - tr, x + tr, y + tr], fill=shade(color, 0.1))
    hl = tr * 0.55
    d.ellipse([x - tr * 0.7, y - tr * 0.7, x - tr * 0.7 + hl, y - tr * 0.7 + hl], fill=shade(color, 0.45))
    d.ellipse([x - tr * 0.32, y - tr * 0.32, x + tr * 0.32, y + tr * 0.32], fill=shade(color, -0.45))


def draw_map(img, m, ox, oy, sc):
    d = ImageDraw.Draw(img)
    w, h, tiles = m['w'], m['h'], m['tiles']
    T = sc * TILE
    for y in range(h):
        for x in range(w):
            px, py = ox + x * T, oy + y * T
            d.rectangle([px, py, px + T, py + T], fill=FLOOR[(x + y) % 2], outline=SEAM)
    for y in range(h):
        for x in range(w):
            t = tiles[y * w + x]
            px, py = ox + x * T, oy + y * T
            if t == 1:
                d.rectangle([px, py + 4 * sc, px + T, py + T], fill=shade(STEEL, -0.35))
                d.rectangle([px + sc, py, px + T - sc, py + T - 7 * sc], fill=STEEL)
                d.rectangle([px + 3 * sc, py + 2 * sc, px + T - 3 * sc, py + T - 9 * sc], fill=STEEL_TOP)
                d.line([px + 3 * sc, py + T - 9 * sc, px + 3 * sc, py + 2 * sc, px + T - 3 * sc, py + 2 * sc], fill=STEEL_EDGE, width=max(1, int(sc)))
                for rx, ry in ((7, 6), (T / sc - 9, 6), (7, T / sc - 15), (T / sc - 9, T / sc - 15)):
                    d.rectangle([px + rx * sc, py + ry * sc, px + (rx + 2) * sc, py + (ry + 2) * sc], fill=shade(STEEL_EDGE, 0.2))
            elif t == 2:
                d.rectangle([px, py + 3 * sc, px + T, py + T], fill=MORTAR)
                bh = (T - 8 * sc) / 4
                for r in range(4):
                    off = 0 if r % 2 else -10 * sc
                    c = off
                    while c < T:
                        bx0 = max(px + sc, px + c + sc); bx1 = min(px + c + 19 * sc, px + T - sc)
                        if bx1 - bx0 > 2:
                            col = BRICK if random.random() < 0.5 else BRICK_TOP
                            d.rectangle([bx0, py + sc + r * bh, bx1, py + sc + r * bh + bh - 1.5 * sc], fill=col)
                        c += 20 * sc
                d.rectangle([px, py + T - 7 * sc, px + T, py + T], fill=(30, 14, 12))
            elif t == 3:
                d.rectangle([px + 4 * sc, py + 4 * sc, px + T - 4 * sc, py + T - 6 * sc], fill=(107, 68, 35))
                d.rectangle([px + 6 * sc, py + 6 * sc, px + T - 6 * sc, py + T - 8 * sc], fill=(138, 90, 47))
                d.line([px + 7 * sc, py + 7 * sc, px + T - 7 * sc, py + T - 9 * sc], fill=(74, 46, 22), width=int(3 * sc))
                d.line([px + T - 7 * sc, py + 7 * sc, px + 7 * sc, py + T - 9 * sc], fill=(74, 46, 22), width=int(3 * sc))
            elif t == 5:
                for k in range(7):
                    cx = px + T / 2 + (random.random() - 0.5) * 26 * sc; cy = py + T / 2 + (random.random() - 0.5) * 26 * sc
                    rr = (8 + random.random() * 7) * sc
                    d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=[(20, 83, 45), (22, 101, 52), (21, 128, 61)][k % 3])


def trail(img, pts, color, width):
    layer = Image.new('RGBA', img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    for i in range(len(pts) - 1):
        a = int(60 + 160 * (i + 1) / len(pts))
        d.line([pts[i], pts[i + 1]], fill=color + (a,), width=int(width))
    img.alpha_composite(layer.filter(ImageFilter.GaussianBlur(width * 0.35)))
    img.alpha_composite(layer)


def explosion(img, x, y, r):
    random.seed(11)
    smoke = Image.new('RGBA', img.size, (0, 0, 0, 0))
    sd = ImageDraw.Draw(smoke)
    for i in range(14):
        a = random.random() * math.tau; dd = r * random.random() * 1.6; rr = r * (0.35 + random.random() * 0.5)
        cx, cy = x + math.cos(a) * dd, y + math.sin(a) * dd
        sd.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=(70, 72, 84, 120))
    img.alpha_composite(smoke.filter(ImageFilter.GaussianBlur(r * 0.2)))
    glow(img, x, y, r * 2.6, (249, 115, 22), 0.75)
    fire = Image.new('RGBA', img.size, (0, 0, 0, 0))
    fd = ImageDraw.Draw(fire)
    for i in range(18):
        a = random.random() * math.tau; dd = r * random.random() * 0.9; rr = r * (0.25 + random.random() * 0.45)
        cx, cy = x + math.cos(a) * dd, y + math.sin(a) * dd
        col = random.choice([(251, 146, 60), (253, 186, 116), (252, 211, 77), (254, 240, 138)])
        fd.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=col + (220,))
    img.alpha_composite(fire.filter(ImageFilter.GaussianBlur(r * 0.12)))
    glow(img, x, y, r * 0.9, (255, 251, 235), 1.0)
    d = ImageDraw.Draw(img)
    for i in range(22):
        a = random.random() * math.tau; dd = r * (1.3 + random.random() * 1.4); s = r * (0.06 + random.random() * 0.08)
        cx, cy = x + math.cos(a) * dd, y + math.sin(a) * dd
        d.polygon(rot([(-s, -s * 0.7), (s, -s * 0.7), (s, s * 0.7), (-s, s * 0.7)], random.random() * 3, cx, cy), fill=random.choice([(176, 74, 54), (239, 68, 68), (60, 60, 70)]))
    d.ellipse([x - r * 1.9, y - r * 1.9, x + r * 1.9, y + r * 1.9], outline=(251, 146, 60, 160), width=max(2, int(r * 0.05)))


def cover(m, out):
    random.seed(7)
    W, H = 1200 * S, 630 * S
    img = Image.new('RGBA', (W, H), (6, 8, 13, 255))
    sc = S * 1.7
    ox, oy = -250 * sc, -205 * sc
    draw_map(img, m, ox, oy, sc)
    wx = lambda v: ox + v * sc
    wy = lambda v: oy + v * sc
    tanks = [
        (330, 300, 0.05, -0.12, RED, RED_D, 'striker', 3),
        (300, 480, -0.25, 0.2, RED, RED_D, 'bastion', 0),
        (470, 245, 0.9, 0.5, RED, RED_D, 'scout', 0),
        (885, 425, math.pi + 0.35, math.pi + 0.585, BLUE, BLUE_D, 'ricochet', 2),
        (900, 262, math.pi - 0.3, math.pi - 0.1, BLUE, BLUE_D, 'striker', 0),
    ]
    for (x, y, a, tur, c, dk, cl, rc) in tanks:
        draw_tank(img, wx(x), wy(y), a, tur, c, dk, sc, cl, rc)
    # sekme yapan mermi
    pts = [(wx(858), wy(407)), (wx(722), wy(316)), (wx(612), wy(390))]
    trail(img, pts, (96, 165, 250), 6 * S)
    d0 = ImageDraw.Draw(img)
    d0.ellipse([pts[1][0] - 9 * S, pts[1][1] - 9 * S, pts[1][0] + 9 * S, pts[1][1] + 9 * S], outline=(191, 219, 254, 230), width=3 * S)
    glow(img, pts[-1][0], pts[-1][1], 16 * S, (147, 197, 253), 1)
    for (x0, y0, x1, y1) in ((370, 296, 560, 286), (340, 470, 520, 468)):
        trail(img, [(wx(x0), wy(y0)), (wx((x0 + x1) / 2), wy((y0 + y1) / 2)), (wx(x1), wy(y1))], (239, 68, 68), 6 * S)
        glow(img, wx(x1), wy(y1), 14 * S, (254, 202, 202), 1)
    explosion(img, wx(700), wy(378), 26 * S)
    # vinyet ve kırmızı ışıma
    vig = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    vd = ImageDraw.Draw(vig)
    for i in range(40):
        k = i / 40
        vd.rectangle([k * W * 0.12, k * H * 0.12, W - k * W * 0.12, H - k * H * 0.12], outline=(6, 8, 13, int(200 * (1 - k) ** 2)), width=int(W * 0.004) + 1)
    img.alpha_composite(vig.filter(ImageFilter.GaussianBlur(20 * S)))
    glow(img, W * 0.18, H * 0.05, 360 * S, (220, 38, 38), 0.22)
    glow(img, W * 0.85, H * 0.95, 360 * S, (37, 99, 235), 0.18)
    img = img.resize((1200, 630), Image.LANCZOS).convert('RGB')
    img.save(out, optimize=True)


def icon(size, out, bg=True):
    random.seed(3)
    W = 512 * S
    img = Image.new('RGBA', (W, W), (0, 0, 0, 0))
    if bg:
        mask = Image.new('L', (W, W), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, W - 1, W - 1], radius=110 * S, fill=255)
        base = Image.new('RGBA', (W, W), (17, 24, 39, 255))
        bd = ImageDraw.Draw(base)
        for y in range(0, W, 64 * S):
            for x in range(0, W, 64 * S):
                if ((x + y) // (64 * S)) % 2:
                    bd.rectangle([x, y, x + 64 * S, y + 64 * S], fill=(21, 28, 44, 255))
        glow(base, W * 0.5, W * 0.5, W * 0.55, (220, 38, 38), 0.35)
        img.paste(base, (0, 0), mask)
    # sekme çizgisi
    pts = [(W * 0.08, W * 0.30), (W * 0.62, W * 0.12), (W * 0.92, W * 0.42)]
    trail(img, pts, (252, 165, 165), 12 * S)
    glow(img, pts[-1][0], pts[-1][1], 26 * S, (254, 226, 226), 1)
    d = ImageDraw.Draw(img)
    d.ellipse([pts[1][0] - 14 * S, pts[1][1] - 14 * S, pts[1][0] + 14 * S, pts[1][1] + 14 * S], outline=(254, 202, 202, 220), width=5 * S)
    draw_tank(img, W * 0.47, W * 0.6, -0.55, -0.9, RED, RED_D, 7.2 * S, 'striker', 0)
    if bg:
        m2 = Image.new('L', (W, W), 0)
        ImageDraw.Draw(m2).rounded_rectangle([0, 0, W - 1, W - 1], radius=110 * S, fill=255)
        img.putalpha(Image.composite(img.getchannel('A'), Image.new('L', (W, W), 0), m2))
    img.resize((size, size), Image.LANCZOS).save(out, optimize=True)


def avatar(out):
    W = 256 * S
    img = Image.new('RGBA', (W, W), (0, 0, 0, 0))
    mask = Image.new('L', (W, W), 0)
    ImageDraw.Draw(mask).ellipse([0, 0, W - 1, W - 1], fill=255)
    base = Image.new('RGBA', (W, W), (23, 32, 51, 255))
    glow(base, W / 2, W / 2, W * 0.6, (220, 38, 38), 0.3)
    img.paste(base, (0, 0), mask)
    draw_tank(img, W * 0.5, W * 0.53, -math.pi / 2, -math.pi / 2, (232, 236, 243), (51, 64, 90), 4.4 * S, 'striker', 0)
    img.putalpha(Image.composite(img.getchannel('A'), Image.new('L', (W, W), 0), mask))
    img.resize((256, 256), Image.LANCZOS).save(out, optimize=True)


if __name__ == '__main__':
    m = json.load(open(sys.argv[1]))
    out = sys.argv[2]
    cover(m, out + '/cover.png')
    for s in (512, 128, 64):
        icon(s, out + '/icon-%d.png' % s)
    avatar(out + '/avatar.png')
    print('ok')
