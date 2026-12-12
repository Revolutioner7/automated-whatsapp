# Genera los iconos de la app (PWA y Android) en static/icons.
# Uso: python3 scripts/make-icons.py   (necesita Pillow)
from PIL import Image, ImageDraw
import os

GREEN = (31, 138, 91)
OUT = os.path.join(os.path.dirname(__file__), '..', 'static', 'icons')

def draw(size, safe):
    """safe = fracción del lienzo que ocupa el dibujo (maskable necesita margen)."""
    s = size * 4  # dibujamos grande y reducimos para suavizar bordes
    img = Image.new('RGBA', (s, s), GREEN + (255,))
    d = ImageDraw.Draw(img)
    w = s * safe
    x0 = (s - w) / 2
    y0 = (s - w) / 2 + w * 0.04
    # Hoja de calendario blanca
    top = y0 + w * 0.12
    d.rounded_rectangle([x0 + w*0.12, top, x0 + w*0.88, y0 + w*0.86], radius=w*0.1, fill='white')
    # Cabecera (franja verde clara) y anillas
    d.rounded_rectangle([x0 + w*0.12, top, x0 + w*0.88, top + w*0.2], radius=w*0.1, fill=(191, 232, 211))
    d.rectangle([x0 + w*0.12, top + w*0.1, x0 + w*0.88, top + w*0.2], fill=(191, 232, 211))
    for cx in (0.32, 0.68):
        d.rounded_rectangle([x0 + w*(cx-0.035), y0 + w*0.04, x0 + w*(cx+0.035), top + w*0.1], radius=w*0.035, fill='white')
    # Marca de confirmado
    lw = int(w * 0.075)
    pts = [(x0 + w*0.33, y0 + w*0.56), (x0 + w*0.46, y0 + w*0.69), (x0 + w*0.69, y0 + w*0.43)]
    d.line(pts, fill=GREEN, width=lw, joint='curve')
    for p in (pts[0], pts[2]):
        d.ellipse([p[0]-lw/2, p[1]-lw/2, p[0]+lw/2, p[1]+lw/2], fill=GREEN)
    return img.resize((size, size), Image.LANCZOS)

os.makedirs(OUT, exist_ok=True)
for size in (192, 512):
    draw(size, 0.78).save(os.path.join(OUT, f'icon-{size}.png'), optimize=True)
    draw(size, 0.6).save(os.path.join(OUT, f'maskable-{size}.png'), optimize=True)
draw(180, 0.72).convert('RGB').save(os.path.join(OUT, 'apple-touch-icon.png'), optimize=True)
print('ok')
