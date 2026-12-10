"""Icon for Kawka's Flock: three pixel-art jackdaws in costumes (firefighter, wizard, astronaut) on a wire,
on the yellow jackdaw tile. 1024 px PNG. Usage: python make_icon.py <output.png>

The jackdaw grid and the costume layers are copied from the approved mockups (kawkas-flock-design/mockups.html).
"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

OUT = Path(sys.argv[1])
S, F = 4096, 1024
YEL = (244, 196, 78, 255)
INK = "#1E1E22"

BASE_PAL = {"k": INK, "g": "#80848E", "w": "#ECF0F5", "y": "#F08A2B"}
BASE = [
    "................", "................", "................", "................",
    ".....kkk........",
    "....kkkkk.......",
    "...gggkkkk......",
    "...ggkkwkyyy....",
    "...gkkkkkyy.....",
    "..kkkkkkk.......",
    "..kkkkkkkk......",
    "...kkkkkkk......",
    "....kkkkk.......",
    ".....k.k........",
    ".....k.k........",
    "....kk.kk.......",
]

# Costume layers: (x, y, palette, rows). Only the still frame (no "b2" animation frames).
COSTUMES = {
    "strazak": [
        (3, 2, {"r": "#D8402F", "R": "#F07A62", "Y": "#F2C230"}, ["...rrr....", "..rRrrr...", ".rrrYrrr..", "rrrrrrrrrr"]),
        (3, 10, {"Y": "#F2D23A"}, ["YYYYYYY"]),
        (10, 10, {"b": "#C99A2E", "B": "#F2CF6B"}, ["bBb"]),
    ],
    "czar": [
        (3, 0, {"p": "#7A4FD0", "P": "#5A35A8", "Y": "#F2C230"},
         ["..p......", "..pp.....", "...ppp...", "...pYpp..", "..ppppp..", "PPPPPPPPP"]),
        (4, 11, {"y": "#F2C230"}, [".y...y"]),
        (10, 8, {"h": "#8A5A2B"}, ["..h", ".h.", "h.."]),
        (12, 6, {"Y": "#F2C230"}, [".Y.", "YYY", ".Y."]),
    ],
    "astro": [
        (2, 3, {"o": "#C9CCD2"}, ["...ooooo...", ".oo.....oo.", "o.........o", "o.........o", "o.........o",
                                  "o.........o", "o.........o", ".ooooooooo."]),
        (3, 4, {"f": (200, 232, 252, 150), "W": "#FFFFFF"},
         ["..fffff..", "fWfffffff", "fWfffffff", "fffffffff", "fffffffff", "fffffffff"]),
        (7, 1, {"a": "#9AA0A8"}, ["a", "a"]),
        (7, 0, {"A": "#E5484D"}, ["A"]),
        (3, 11, {"W": "#F2F3F5", "b": "#3E8FE0"}, ["WWWWWWW", ".WWbWW."]),
    ],
}


def rgba(c):
    if isinstance(c, tuple):
        return c
    c = c.lstrip("#")
    return (int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16), 255)


def bird(key):
    """16x16 RGBA pixel grid of one jackdaw in its costume."""
    g = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    layers = [(0, 0, BASE_PAL, BASE)] + COSTUMES[key]
    for x0, y0, pal, rows in layers:
        lay = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
        for r, row in enumerate(rows):
            for c, ch in enumerate(row):
                if ch in pal and 0 <= x0 + c < 16 and 0 <= y0 + r < 16:
                    if ch == "f" and g.getpixel((x0 + c, y0 + r))[3]:
                        continue           # helmet glass: keep the bird behind it crisp and black
                    lay.putpixel((x0 + c, y0 + r), rgba(pal[ch]))
        g = Image.alpha_composite(g, lay)
    return g


def main():
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.22), fill=YEL)

    birds = [bird(k).crop(bird(k).getbbox()) for k in ("strazak", "czar", "astro")]
    gap = -1                       # sprite pixels between birds (negative: they huddle and overlap)
    cols = sum(b.width for b in birds) + gap * (len(birds) - 1)
    rows = max(b.height for b in birds)
    cell = int(S * 0.88) // cols   # canvas pixels per sprite pixel
    x = (S - cols * cell) // 2
    floor = (S + rows * cell) // 2         # feet stand here

    # the wire the flock perches on
    d.rectangle([int(S * 0.05), floor, int(S * 0.95), floor + cell // 2], fill=rgba(INK))

    spots = []
    for b in birds:
        spots.append(x)
        x += (b.width + gap) * cell
    for i in (0, 2, 1):            # the middle bird stands in front
        b = birds[i]
        big = b.resize((b.width * cell, b.height * cell), Image.NEAREST)
        pos = (spots[i], floor - big.height)
        # a thin outline in the tile colour keeps the overlapping birds apart
        halo = big.getchannel("A").point(lambda a: 255 if a else 0).filter(ImageFilter.MaxFilter(2 * (cell // 2) + 1))
        ring = Image.new("RGBA", big.size, YEL)
        ring.putalpha(halo)
        img.alpha_composite(ring, pos)
        img.alpha_composite(big, pos)

    mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.22), fill=255)
    img.putalpha(Image.composite(img.getchannel("A"), mask, mask))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    img.resize((F, F), Image.LANCZOS).save(OUT, optimize=True)
    print("ok", OUT)


if __name__ == "__main__":
    main()
