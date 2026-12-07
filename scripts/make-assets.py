# Gera ícones PNG e a imagem de pré-visualização (og.png) a partir de HTML.
import pathlib, sys
from playwright.sync_api import sync_playwright
root = pathlib.Path(__file__).resolve().parent.parent
pub = root / 'public'
font = (root / 'node_modules/@fontsource-variable/onest/files/onest-latin-wght-normal.woff2').as_uri()
svg = (pub / 'favicon.svg').read_text()
tag = '<path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r="1.1" fill="#18213A"/>'

def icon_html(size, maskable=False):
    pad = 0.18 if maskable else 0
    bg = '#EEF1F6' if maskable else 'transparent'
    inner = size * (1 - 2 * pad)
    return f'''<html><body style="margin:0;background:{bg};width:{size}px;height:{size}px;display:grid;place-items:center">
    <div style="width:{inner}px;height:{inner}px">{svg.replace('<svg ', f'<svg width="{inner}" height="{inner}" ')}</div></body></html>'''

og = f'''<html><head><style>
@font-face {{ font-family: Onest; src: url('{font}'); font-weight: 100 900; }}
body {{ margin:0; width:1200px; height:630px; background:#EEF1F6; font-family:Onest; color:#18213A; position:relative; overflow:hidden }}
.l {{ position:absolute; left:84px; top:92px; width:470px }}
.mark {{ width:76px; height:76px; border-radius:22px; background:#FFE45E; display:grid; place-items:center; transform:rotate(-6deg) }}
h1 {{ font-size:84px; letter-spacing:-0.035em; margin:40px 0 18px; line-height:1 }}
p {{ font-size:31px; line-height:1.35; color:#47506A; margin:0 }}
.card {{ position:absolute; right:84px; top:96px; width:420px; background:#fff; border:2px solid #DCE1EA; border-radius:26px; padding:34px 34px 30px; transform:rotate(-3deg); box-shadow:0 30px 60px -30px rgba(24,33,58,.45) }}
.row {{ display:flex; justify-content:space-between; align-items:center; padding:16px 0; border-bottom:2px solid #EBEEF4; font-size:25px }}
.row:last-child {{ border-bottom:0 }}
.n {{ font-weight:600 }} .s {{ color:#737B92; font-size:20px; display:block; font-weight:500 }}
.p {{ font-weight:650; font-variant-numeric:tabular-nums; position:relative; z-index:0 }}
.hl::before {{ content:''; position:absolute; z-index:-1; left:-8px; right:-9px; top:4px; bottom:0; background:#FFE45E; border-radius:6px 14px 7px 15px; transform:rotate(-1.5deg) skewX(-7deg) }}
</style></head><body>
<div class="l"><div class="mark"><svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="#18213A" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">{tag}</svg></div>
<h1>Orçamentos</h1><p>Cotações de materiais em tempo real e a conta de onde vale a pena comprar.</p></div>
<div class="card">
<div class="row"><span class="n">Cimento CP-II<span class="s">10 sacos</span></span><span class="p hl">R$ 32,90</span></div>
<div class="row"><span class="n">Areia média<span class="s">3 m³</span></span><span class="p hl">R$ 118,00</span></div>
<div class="row"><span class="n">Fita isolante<span class="s">5 un</span></span><span class="p hl">R$ 6,49</span></div>
<div class="row"><span class="n">Tinta acrílica<span class="s">3 latas</span></span><span class="p hl">R$ 289,90</span></div>
</div></body></html>'''

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    for size, name, mask in [(180, 'icon-180.png', False), (192, 'icon-192.png', False), (512, 'icon-512.png', False), (512, 'icon-maskable-512.png', True)]:
        pg = b.new_page(viewport={'width': size, 'height': size})
        pg.set_content(icon_html(size, mask))
        pg.screenshot(path=str(pub / name), omit_background=not mask)
        pg.close()
    pg = b.new_page(viewport={'width': 1200, 'height': 630})
    tmp = pathlib.Path('/tmp/orc-og.html')
    tmp.write_text(og)
    pg.goto(tmp.as_uri())
    pg.evaluate('document.fonts.ready')
    pg.wait_for_timeout(300)
    pg.screenshot(path=str(pub / 'og.png'))
    b.close()
print('ok')
