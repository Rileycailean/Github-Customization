"""Builds the add-on logos and icons from the supplied artwork.

Run from github-canvas:
    python tools/build_logos.py "../.cloud-attachments/<wide>.webp" "../.cloud-attachments/<mark>.webp"
"""
import sys
import os
from PIL import Image, ImageDraw

MARK = (232, 232, 236)
ICON_BG = (22, 22, 25, 255)
ICON_EDGE = (74, 74, 82, 255)

def load_trimmed(path, colour=MARK):
    image = Image.open(path).convert("RGBA")
    bbox = image.getchannel("A").getbbox()
    if bbox:
        image = image.crop(bbox)
    pixels = image.load()
    width, height = image.size
    for y in range(height):
        for x in range(width):
            r, g, b, a = pixels[x, y]
            if a:
                pixels[x, y] = (colour[0], colour[1], colour[2], a)
    return image

def icon(size, mark):
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)
    radius = max(6, int(size * 0.22))
    draw.rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=ICON_BG)
    draw.rounded_rectangle(
        [0, 0, size - 1, size - 1],
        radius=radius,
        outline=ICON_EDGE,
        width=max(1, size // 72),
    )

    box = int(size * 0.66)
    small = mark.copy()
    small.thumbnail((box, box), Image.LANCZOS)
    canvas.alpha_composite(small, ((size - small.width) // 2, (size - small.height) // 2))
    return canvas

def main():
    wide_path, mark_path = sys.argv[1], sys.argv[2]
    root = os.path.join(os.path.dirname(__file__), "..")
    images_dir = os.path.join(root, "images")
    icons_dir = os.path.join(root, "icons")
    os.makedirs(images_dir, exist_ok=True)
    os.makedirs(icons_dir, exist_ok=True)

    wide = load_trimmed(wide_path)
    mark = load_trimmed(mark_path)

    wide.save(os.path.join(images_dir, "logo-wide.png"))
    mark.save(os.path.join(images_dir, "logo-mark.png"))

    for size in (48, 96):
        icon(size, mark).save(os.path.join(icons_dir, "icon-%d.png" % size))

    # preview on the dark menu colour
    preview = Image.new("RGBA", (600, 260), (11, 11, 13, 255))
    preview_mark = mark.copy()
    preview_mark.thumbnail((110, 110), Image.LANCZOS)
    preview.alpha_composite(preview_mark, (36, 40))

    preview_wide = wide.copy()
    preview_wide.thumbnail((470, 90), Image.LANCZOS)
    preview.alpha_composite(preview_wide, (40, 170))

    preview.save(os.path.join(os.path.dirname(__file__), "preview.png"))

    print("mark", mark.size, "wide", wide.size)
    print("wrote images/logo-mark.png, images/logo-wide.png, icons, tools/preview.png")

main()
