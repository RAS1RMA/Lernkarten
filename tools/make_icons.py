"""Erzeugt die App-Symbole (PNG) ohne Fremdbibliotheken: python3 tools/make_icons.py"""
import math
import os
import struct
import zlib

BG = (47, 111, 94)
CARD_BACK = (214, 232, 224)
CARD = (255, 255, 255)
ACCENT = (47, 111, 94)


def rounded_rect(x, y, cx, cy, w, h, r, angle=0.0):
    # Punkt in das Kartensystem drehen
    a = math.radians(angle)
    dx, dy = x - cx, y - cy
    px = dx * math.cos(a) + dy * math.sin(a)
    py = -dx * math.sin(a) + dy * math.cos(a)
    qx, qy = abs(px) - (w / 2 - r), abs(py) - (h / 2 - r)
    outside = math.hypot(max(qx, 0), max(qy, 0)) + min(max(qx, qy), 0) - r
    return outside <= 0


def color_at(u, v):
    # u, v in 0..1 (volle Fläche, iOS rundet die Ecken selbst)
    if rounded_rect(u, v, 0.56, 0.47, 0.50, 0.36, 0.05, -10):
        c = CARD_BACK
    else:
        c = BG
    if rounded_rect(u, v, 0.47, 0.56, 0.52, 0.37, 0.05, 6):
        c = CARD
        # zwei Textzeilen auf der vorderen Karte
        if rounded_rect(u, v, 0.45, 0.52, 0.30, 0.045, 0.02, 6) or rounded_rect(u, v, 0.41, 0.61, 0.22, 0.045, 0.02, 6):
            c = ACCENT
    return c


def make(size, path, ss=3):
    rows = []
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            acc = [0, 0, 0]
            for sy in range(ss):
                for sx in range(ss):
                    c = color_at((x + (sx + 0.5) / ss) / size, (y + (sy + 0.5) / ss) / size)
                    acc[0] += c[0]; acc[1] += c[1]; acc[2] += c[2]
            n = ss * ss
            row += bytes((acc[0] // n, acc[1] // n, acc[2] // n))
        rows.append(bytes(row))
    raw = zlib.compress(b''.join(rows), 9)

    def chunk(tag, data):
        return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data) & 0xFFFFFFFF)

    png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0)) + chunk(b'IDAT', raw) + chunk(b'IEND', b'')
    with open(path, 'wb') as f:
        f.write(png)


LABEL = 'RMA'
FONT = '/System/Library/Fonts/HelveticaNeue.ttc'


def add_label(path):
    """Kleines „RMA“ rechts unten (braucht Pillow; iOS rundet die Ecken, daher etwas eingerückt)."""
    try:
        from PIL import Image, ImageDraw, ImageFont
    except ImportError:
        print('Pillow fehlt – Symbol ohne Beschriftung')
        return
    img = Image.open(path).convert('RGB')
    w, h = img.size
    scale = 4  # für glatte Kanten groß zeichnen, dann verkleinern
    big = img.resize((w * scale, h * scale), Image.LANCZOS)
    d = ImageDraw.Draw(big)
    font = ImageFont.truetype(FONT, int(h * 0.095 * scale), index=1)  # Helvetica Neue Bold
    box = d.textbbox((0, 0), LABEL, font=font)
    tw, th = box[2] - box[0], box[3] - box[1]
    x = int(w * 0.87 * scale) - tw - box[0]
    y = int(h * 0.885 * scale) - th - box[1]
    d.text((x, y), LABEL, font=font, fill=(255, 255, 255))
    big.resize((w, h), Image.LANCZOS).save(path, optimize=True)


if __name__ == '__main__':
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'icons')
    os.makedirs(out, exist_ok=True)
    for s in (180, 192, 512):
        make(s, os.path.join(out, f'icon-{s}.png'))
        add_label(os.path.join(out, f'icon-{s}.png'))
        print('icon', s)
