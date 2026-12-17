import json, sys
from PIL import Image, ImageDraw, ImageFont
a = json.loads(sys.argv[1])
size = a["size"]
while size > 20:
    f = ImageFont.truetype(a["font"], size)
    ws = [f.getlength(l) for l in a["lines"]]
    if max(ws) <= a["maxW"]: break
    size -= 4
lh = int(size * a["lh"])
asc, desc = f.getmetrics()
H = lh * len(a["lines"]) + size // 2
im = Image.new("RGBA", (a["canvasW"], H), (0, 0, 0, 0))
d = ImageDraw.Draw(im)
col = tuple(a["color"]) + (255,)
for i, l in enumerate(a["lines"]):
    d.text((a["canvasW"] / 2, i * lh), l, font=f, fill=col, anchor="mt")
bbox = im.getbbox()
im.save(a["out"])
print(json.dumps({"size": size, "h": H, "top": bbox[1], "bottom": bbox[3]}))
