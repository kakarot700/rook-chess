#!/usr/bin/env python3
"""Generate PWA icons for Rook (same rook design as public/favicon.svg)."""
import os
import struct
import zlib

BG = (0x40, 0x59, 0x4B)
FG = (0xF6, 0xF0, 0xDF)

ROOK = [
    (17, 15), (24, 15), (24, 22), (29, 22), (29, 15), (35, 15),
    (35, 22), (40, 22), (40, 15), (47, 15), (47, 29), (41, 34),
    (41, 48), (47, 48), (47, 53), (17, 53), (17, 48), (23, 48),
    (23, 34), (17, 29),
]


def in_poly(x, y, poly):
    inside = False
    j = len(poly) - 1
    for i in range(len(poly)):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if (yi > y) != (yj > y):
            xcross = (xj - xi) * (y - yi) / (yj - yi) + xi
            if x < xcross:
                inside = not inside
        j = i
    return inside


def in_rounded_rect(x, y, w, h, r):
    if x < 0 or y < 0 or x >= w or y >= h:
        return False
    if x < r and y < r:
        return (x - r) ** 2 + (y - r) ** 2 <= r * r
    if x >= w - r and y < r:
        return (x - (w - r)) ** 2 + (y - r) ** 2 <= r * r
    if x < r and y >= h - r:
        return (x - r) ** 2 + (y - (h - r)) ** 2 <= r * r
    if x >= w - r and y >= h - r:
        return (x - (w - r)) ** 2 + (y - (h - r)) ** 2 <= r * r
    return True


def render(size, maskable):
    out = bytearray()
    SS = 3
    rook_scale = 0.78 if maskable else 1.0
    for py in range(size):
        out.append(0)
        for px in range(size):
            r = g = b = 0
            for sy in range(SS):
                for sx in range(SS):
                    x = px + (sx + 0.5) / SS
                    y = py + (sy + 0.5) / SS
                    if maskable:
                        inside_bg = True
                    else:
                        inside_bg = in_rounded_rect(x, y, size, size, size * 0.25)
                    if inside_bg:
                        dx = (x / size * 64 - 32) / rook_scale + 32
                        dy = (y / size * 64 - 32) / rook_scale + 32
                        color = FG if in_poly(dx, dy, ROOK) else BG
                    else:
                        color = (0, 0, 0)
                    r += color[0]
                    g += color[1]
                    b += color[2]
            n = SS * SS
            out.extend((r // n, g // n, b // n))
    return out


def write_png(path, size, maskable):
    raw = render(size, maskable)
    def chunk(tag, data):
        c = struct.pack('>I', len(data)) + tag + data
        return c + struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff)
    ihdr = struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0)
    png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', ihdr) + chunk(b'IDAT', zlib.compress(bytes(raw), 9)) + chunk(b'IEND', b'')
    with open(path, 'wb') as f:
        f.write(png)


def main():
    root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
    outdir = os.path.join(root, 'public', 'icons')
    os.makedirs(outdir, exist_ok=True)
    for size in (192, 512, 180):
        write_png(os.path.join(outdir, f'icon-{size}.png'), size, False)
    for size in (192, 512):
        write_png(os.path.join(outdir, f'maskable-{size}.png'), size, True)
    print('icons written')


if __name__ == '__main__':
    main()
