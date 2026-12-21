"""Package the normal consumer build with the simulation transport and shared validation."""
import re
import shutil
import subprocess
import sys
from pathlib import Path

release = Path(sys.argv[1]).resolve()
web = release / 'web'
gateway = release / 'gateway'
gateway.mkdir(exist_ok=True)
here = Path(__file__).resolve().parent
repo = here.parents[1]
index = web / 'index.html'
html = index.read_text()
# The card app may start only after visit validation and transport installation.
if '/sim/shared-browser.js' not in html:
    main = re.search(r'<script type="module" crossorigin src="(/sim/assets/main-[\w-]+\.js)"></script>', html)
    if not main:
        raise ValueError('Build the consumer with VITE_HOMMIO_SIMULATION=1 and --base=/sim/')
    index.write_text(html.replace(main[0], '<script defer src="/sim/shared-browser.js" data-main="' + main[1] + '"></script>'))
for name in ('entry.html','entry.js','shared-browser.js'):
    shutil.copy2(here / name, gateway / name)
# Preload immutable code while the operator fills in the form. Never preload a
# card, an identity or a household before the server grants this visit.
html = index.read_text()
main = re.search(r'data-main="(/sim/assets/main-[\w-]+\.js)"', html)[1]
links = re.findall(r'<link rel="(?:modulepreload|stylesheet)" crossorigin href="/sim/assets/[\w.-]+">', html)
warm = ['<link rel="modulepreload" crossorigin href="' + main + '">']
warm += [link.replace('rel="stylesheet"', 'rel="stylesheet" media="print" data-card-css') for link in links]
entry = gateway / 'entry.html'
template = entry.read_text().replace('<main>', '\n'.join(warm) + '\n<main>')
entry.write_text(template.replace('<script src="/sim/entry.js"', '<script data-main="'+main+'" src="/sim/entry.js"'))
subprocess.run([str(repo / 'node_modules/.bin/esbuild'),str(here / 'shared-gateway.mjs'),
    '--platform=node','--bundle','--format=esm','--outfile='+str(gateway / 'shared-gateway.mjs')],check=True)
shutil.copy2(here / 'start-shared.py',release / 'start-shared.py')
