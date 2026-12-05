# Smoke test için kurgusal örnek sertifika görseli. Gerçek kurum logosu yok, firma kurgusal.
import sys
from PIL import Image, ImageDraw, ImageFont
out = sys.argv[1]
W, H = 1240, 1754
img = Image.new("RGB", (W, H), "white")
d = ImageDraw.Draw(img)
F = "/usr/share/fonts/truetype/dejavu/"
def f(name, size): return ImageFont.truetype(F + name, size)
serif_b, serif, sans = "DejaVuSerif-Bold.ttf", "DejaVuSerif.ttf", "DejaVuSans.ttf"
d.rectangle([40, 40, W-40, H-40], outline="#1f4e79", width=6)
d.rectangle([60, 60, W-60, H-60], outline="#1f4e79", width=2)
def center(y, text, font, fill="#111"):
    w = d.textlength(text, font=font); d.text(((W-w)/2, y), text, font=font, fill=fill)
center(150, "TEKSTİL ÜRÜN GÜVENLİĞİ SERTİFİKASI", f(serif_b, 46), "#1f4e79")
center(220, "OEKO-TEX Standard 100 benzeri — örnek tasarım", f(serif, 30), "#444")
center(330, "Bu belge ile aşağıdaki firmanın", f(serif, 30))
center(380, "BURSA LİMONLU ÖRME TEKSTİL SAN. VE TİC. LTD. ŞTİ.", f(serif_b, 31))
center(440, "Nilüfer / Bursa", f(serif, 28), "#444")
center(520, "belirtilen ürünlerinin zararlı madde testlerinden geçtiği onaylanır.", f(serif, 28))
rows = [("Sertifika No", "TR-25-08817"), ("Ürün Sınıfı", "II (cilt ile temas eden)"),
        ("Kapsam", "%100 pamuk ve pamuk/elastan örme kumaştan"),
        ("", "tişört, polo yaka ve sweatshirt;"), ("", "baskı ve boyama dahil"), ("Düzenleme Tarihi", "14.03.2026"),
        ("Geçerlilik Sonu", "31.03.2027")]
y = 640
for k, v in rows:
    d.text((170, y), k, font=f(sans, 28), fill="#555"); d.text((460, y), v, font=f(sans, 28), fill="#111"); y += 58
d.line([170, 1180, 520, 1180], fill="#111", width=2); d.text((170, 1195), "Denetim Sorumlusu", font=f(sans, 24), fill="#555")
d.line([720, 1180, 1070, 1180], fill="#111", width=2); d.text((720, 1195), "Kurgusal Test Laboratuvarı A.Ş.", font=f(sans, 24), fill="#555")
# Büyük ÖRNEK BELGE filigranı
wm = Image.new("RGBA", (W, H), (0, 0, 0, 0)); wd = ImageDraw.Draw(wm)
wf = f(serif_b, 150); t = "ÖRNEK BELGE"; tw = wd.textlength(t, font=wf)
wd.text(((W-tw)/2, H/2-90), t, font=wf, fill=(200, 30, 30, 70))
wm = wm.rotate(30, center=(W/2, H/2))
img = Image.alpha_composite(img.convert("RGBA"), wm).convert("RGB")
d = ImageDraw.Draw(img)
center(H-170, "ÖRNEK BELGE — hackathon demosu için kurgusal içeriktir, gerçek bir sertifika değildir.", f(sans, 22), "#b00")
img.save(out, optimize=True)
print(out)
