"""Icon for Kawka's Flock: three jackdaws on a wire, dressed as a firefighter, a wizard and an astronaut.

Flat vector style matching the other Kawka plugin icons (Kawka's Rules, Kawka's Cleanup): the same jackdaw
(black body, grey nape crescent, pale eye, triangle beak, stick legs), flat colours, yellow rounded tile.
1024 px PNG, drawn at 4096 px and scaled down. Usage: python make_icon.py <output.png> [preview64.png]
"""
import math
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

OUT = Path(sys.argv[1])
S, F = 4096, 1024
YEL = (244, 196, 78, 255)
BLACK, GREY, EYE = (30, 30, 34, 255), (128, 132, 142, 255), (236, 240, 245, 255)
WING = (52, 54, 62, 255)


def u(v):
    return int(round(v * S / 100))


class Bird:
    """Draws in the Kawka's Rules jackdaw's own 0-100 coordinates, placed at (ox, oy) = feet, scaled by s."""

    def __init__(self, ox, oy, s):
        self.img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
        self.d = ImageDraw.Draw(self.img)
        self.ox, self.oy, self.s = ox, oy, s

    def p(self, x, y):
        return (u(self.ox + (x - 50) * self.s), u(self.oy + (y - 90) * self.s))

    def box(self, x0, y0, x1, y1):
        a, b = self.p(x0, y0), self.p(x1, y1)
        return [a[0], a[1], b[0], b[1]]

    def poly(self, pts, c):
        self.d.polygon([self.p(x, y) for x, y in pts], fill=c)

    def ell(self, x0, y0, x1, y1, c):
        self.d.ellipse(self.box(x0, y0, x1, y1), fill=c)

    def dot(self, x, y, r, c):
        self.ell(x - r, y - r, x + r, y + r, c)

    def line(self, pts, w, c):
        self.d.line([self.p(x, y) for x, y in pts], fill=c, width=max(1, u(w * self.s)))

    def rrect(self, x0, y0, x1, y1, r, c):
        self.d.rounded_rectangle(self.box(x0, y0, x1, y1), radius=u(r * self.s), fill=c)

    def star(self, cx, cy, r, c):
        pts = []
        for i in range(10):
            a = -math.pi / 2 + i * math.pi / 5
            rr = r if i % 2 == 0 else r * 0.45
            pts.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
        self.poly(pts, c)

    # --- the jackdaw itself (same shapes as the Kawka's Rules icon) ---
    def body(self, fill=BLACK, wing=True):
        self.poly([(30, 70), (14, 85), (25, 87), (40, 76)], fill)               # tail
        self.ell(24, 42, 74, 82, fill)                                          # body
        if wing:
            self.d.chord(self.box(30, 50, 68, 80), 200, 340, fill=WING)
        for x in (44, 54):                                                     # legs gripping the wire
            self.line([(x, 80), (x, 90)], 2.6, BLACK)
            self.line([(x - 3, 90), (x + 3.5, 90)], 2.6, BLACK)

    def head(self):
        self.ell(46, 20, 80, 54, GREY)
        self.ell(52, 20, 82, 50, BLACK)
        self.poly([(79, 31), (93, 37), (79, 42)], BLACK)
        self.dot(70, 33, 4.6, EYE)
        self.dot(71, 33, 2.0, BLACK)


def firefighter(b):
    RED, DARK, GOLD = (216, 64, 62, 255), (176, 44, 48, 255), (242, 194, 48, 255)
    b.body()
    b.rrect(25, 61, 73, 67, 3, GOLD)                 # reflective stripe on the coat
    b.head()
    # helmet: dome, short front brim, long back brim sloping down, gold badge
    b.d.chord(b.box(50, 7, 86, 45), 180, 360, fill=RED)
    b.poly([(39, 34), (45, 24), (88, 23), (91, 27), (88, 30), (48, 30)], DARK)
    b.poly([(74, 11), (82, 11), (82, 18), (78, 22), (74, 18)], GOLD)


def wizard(b):
    PURP, DARK, GOLD = (122, 79, 208, 255), (90, 53, 168, 255), (242, 194, 48, 255)
    b.body()
    b.head()
    # pointed hat, tip bent backwards
    b.poly([(53, 26), (83, 26), (72, 2), (62, -14), (50, -18), (58, -8)], PURP)
    b.rrect(45, 23, 89, 29, 3, DARK)
    b.star(69, 11, 6, GOLD)


def astronaut(b):
    SUIT, SUITD, RIM = (242, 243, 245, 255), (201, 204, 210, 255), (201, 204, 210, 255)
    GLASS, SHINE = (214, 236, 250, 255), (255, 255, 255, 255)
    BLUE, RED = (62, 143, 224, 255), (229, 72, 77, 255)
    b.body(fill=SUIT, wing=False)                                 # white suit
    b.poly([(30, 70), (14, 85), (25, 87), (40, 76)], SUITD)
    b.rrect(50, 61, 64, 71, 2, BLUE)                              # chest panel
    b.dot(54, 66, 1.8, RED)
    b.line([(66, 8), (66, -4)], 2.6, RIM)                         # antenna
    b.dot(66, -5, 3.4, RED)
    # glass bubble helmet: pale glass behind the head, rim, shine and collar in front
    b.ell(41, 8, 97, 64, RIM)
    b.ell(44, 11, 94, 61, GLASS)
    b.head()
    b.d.arc(b.box(48, 15, 90, 57), 195, 250, fill=SHINE, width=u(4 * b.s))
    b.rrect(44, 55, 94, 63, 4, RIM)                               # collar ring


def main():
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, S - 1, S - 1], radius=u(22), fill=YEL)

    WIRE_Y, s = 77, 0.48
    wire = [u(4), u(WIRE_Y + 0.2), u(96), u(WIRE_Y + 2.0)]

    birds = []
    for fn, x in ((astronaut, 23.5), (wizard, 48.5), (firefighter, 73.5)):
        b = Bird(x, WIRE_Y, s)
        fn(b)
        birds.append(b.img)
    # right to left, so each beak sits in front of the neighbour's tail; a tile-coloured outline keeps them apart
    for layer in reversed(birds):
        a = layer.getchannel("A").point(lambda v: 255 if v > 40 else 0)
        halo = a.filter(ImageFilter.MaxFilter(2 * (S // 260) + 1))
        ring = Image.new("RGBA", (S, S), YEL)
        ring.putalpha(halo)
        img.alpha_composite(ring)
        img.alpha_composite(layer)
    ImageDraw.Draw(img).rounded_rectangle(wire, radius=u(1), fill=BLACK)   # the wire the flock perches on

    mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=u(22), fill=255)
    img.putalpha(Image.composite(img.getchannel("A"), mask, mask))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    out = img.resize((F, F), Image.LANCZOS)
    out.save(OUT, optimize=True)
    if len(sys.argv) > 2:                       # optional preview: 64 px icon, also blown up 4x
        small = out.resize((64, 64), Image.LANCZOS)
        prev = Image.new("RGBA", (256 + 64 + 30, 276), (255, 255, 255, 255))
        prev.alpha_composite(small.resize((256, 256), Image.NEAREST), (10, 10))
        prev.alpha_composite(small, (276, 10))
        prev.save(sys.argv[2])
    print("ok", OUT)


if __name__ == "__main__":
    main()
