#!/usr/bin/env python3
"""Add "Find similar" fingerprints to public/kits/kits.json.

Run after tools/chopkits.py. It serves public/ locally, opens it in headless Chrome (Playwright) and runs
the site's own js/simfeat.js on every starter chop, so the fingerprints match exactly what the page computes.
If you skip this step, the Find similar page computes them on the fly (slower: it downloads every kit).

    pip install playwright && python3 tools/kitprints.py [path/to/chrome]
"""
import functools, http.server, json, os, sys, threading
from playwright.sync_api import sync_playwright

PUB = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public')
MAN = os.path.join(PUB, 'kits', 'kits.json')

def main():
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(http.server.SimpleHTTPRequestHandler, directory=PUB))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f'http://127.0.0.1:{srv.server_address[1]}'
    man = json.load(open(MAN))
    with sync_playwright() as p:
        b = p.chromium.launch(**({'executable_path': sys.argv[1]} if len(sys.argv) > 1 else {}))
        pg = b.new_page(); pg.goto(base + '/offline.html')
        prints = pg.evaluate("""async kits => {
          const m = await import('./js/simfeat.js'); const ctx = new OfflineAudioContext(1, 1, 44100), out = {};
          for (const k of kits) for (const c of k.chops) {
            const buf = await ctx.decodeAudioData(await (await fetch(`kits/${k.id}/${c.file}`)).arrayBuffer());
            out[`${k.id}/${c.file}`] = m.fingerprint(m.monoOf(buf));
          }
          return out; }""", man['kits'])
        b.close()
    for k in man['kits']:
        for c in k['chops']: c['f'] = prints[f"{k['id']}/{c['file']}"]
    json.dump(man, open(MAN, 'w'), indent=1)
    print(f'fingerprinted {len(prints)} chops')
    srv.shutdown()

if __name__ == '__main__':
    main()
