"""End-to-end check in real Chrome: loads the unpacked extension, opens the overlay on fixture pages,
and verifies detection + panel rendering. Dev-only; needs `pip install playwright` and Chrome.
Usage: python3 scripts/e2e.py [--shots DIR]"""
import asyncio, json, shutil, ssl, subprocess, sys, tempfile, threading, functools, http.server, socketserver, os
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
SHOTS = Path(sys.argv[sys.argv.index('--shots') + 1]) if '--shots' in sys.argv else None
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
HOSTS = ['chatgpt.com', 'claude.ai', 'gemini.google.com', 'www.perplexity.ai']
CASES = [  # host, fixture, expected messages, expected detection method
    ('chatgpt.com', 'chatgpt-2026.html', 4, 'native'), ('chatgpt.com', 'chatgpt-legacy.html', 2, 'native'),
    ('claude.ai', 'claude-2026.html', 3, None), ('claude.ai', 'claude-legacy.html', 2, 'native'),
    ('gemini.google.com', 'gemini.html', 4, 'native'), ('www.perplexity.ai', 'claude-2026.html', 3, None)]
LAZY = ('claude.ai', 'lazy.html', 300)  # lazy-loading + virtualised thread: Load full chat must get everything
PORT = int(os.environ.get("PMC_E2E_PORT", "8453"))

EXACT_ID = '0123456789abcdef-0123'
EXACT_TOTAL = 6  # two older turns that are not on the page + the 4 the page shows

def fake_conversation():
    """Stand-in for ChatGPT's own chat data: a branch whose last message matches the fixture's last one."""
    texts = [('user', 'An older question'), ('assistant', 'An older answer'), ('user', 'Line one about pricing'),
             ('assistant', 'Use Postgres and uuid.'), ('user', 'Done with the service.'), ('assistant', 'Logged. Total *₹2,860*.')]
    mapping, parent = {'root': {'id': 'root', 'parent': None, 'message': None}}, 'root'
    for i, (role, text) in enumerate(texts):
        nid = f'n{i}'
        mapping[nid] = {'id': nid, 'parent': parent, 'message': {'id': nid, 'author': {'role': role}, 'create_time': 1765000000 + i * 60,
                        'recipient': 'all', 'content': {'content_type': 'text', 'parts': [text]}, 'metadata': {}}}
        parent = nid
    return {'title': 'Vehicle Systems', 'current_node': parent, 'mapping': mapping}

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

    def _json(self, obj):
        body = json.dumps(obj).encode()
        self.send_response(200); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(body)))
        self.end_headers(); self.wfile.write(body)

    def do_GET(self):
        if self.path == '/api/auth/session': return self._json({'accessToken': 'test-token'})
        if self.path == f'/backend-api/conversation/{EXACT_ID}':
            if self.headers.get('Authorization') != 'Bearer test-token': self.send_response(401); self.end_headers(); return
            return self._json(fake_conversation())
        if self.path == f'/c/{EXACT_ID}': self.path = '/chatgpt-2026.html'
        return super().do_GET()

def serve(directory, port):
    """HTTPS with a throwaway self-signed cert; Chrome maps the real chat hostnames here."""
    tmp = Path(tempfile.mkdtemp())
    subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', tmp / 'k.pem', '-out', tmp / 'c.pem',
                    '-days', '1', '-subj', '/CN=pmc-e2e'], check=True, capture_output=True)
    socketserver.ThreadingTCPServer.daemon_threads = True
    socketserver.ThreadingTCPServer.allow_reuse_address = True
    srv = socketserver.ThreadingTCPServer(('127.0.0.1', port), functools.partial(Quiet, directory=str(directory)))
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); ctx.load_cert_chain(tmp / 'c.pem', tmp / 'k.pem')
    srv.socket = ctx.wrap_socket(srv.socket, server_side=True)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv

async def main():
    ext = Path(tempfile.mkdtemp()) / 'ext'
    shutil.copytree(ROOT, ext, ignore=shutil.ignore_patterns('node_modules', 'tests', 'dist', 'store', '.git'))
    m = json.loads((ext / 'manifest.json').read_text())
    m['host_permissions'] = ['<all_urls>']          # test-only: stands in for the user's toolbar click
    (ext / 'manifest.json').write_text(json.dumps(m))
    srv = serve(ROOT / 'tests' / 'fixtures', PORT)
    rules = ','.join(f'MAP {h} 127.0.0.1:{PORT}' for h in HOSTS)
    failures = 0
    async with async_playwright() as p:
        ctx = await p.chromium.launch_persistent_context(tempfile.mkdtemp(), executable_path=CHROME, headless=False,
            args=['--headless=new', f'--disable-extensions-except={ext}', f'--load-extension={ext}',
                  '--disable-features=DisableLoadExtensionCommandLineSwitch', '--no-sandbox',
                  f'--host-resolver-rules={rules}', '--ignore-certificate-errors', '--no-proxy-server'],
            viewport={'width': 1280, 'height': 800}, color_scheme='light')
        sw = ctx.service_workers[0] if ctx.service_workers else await ctx.wait_for_event('serviceworker', timeout=15000)
        for host, fixture, expected, method in CASES:
            page = await ctx.new_page()
            page.on('requestfailed', lambda r: print('MISSING', r.url) if 'favicon' not in r.url else None)
            page.on('response', lambda r: print('MISSING', r.url, r.status) if r.status >= 400 and 'favicon' not in r.url else None)
            await page.goto(f'https://{host}/{fixture}')
            await sw.evaluate("""async () => {
                const { MSG, CONTENT_FILES } = globalThis.PMC_PROTOCOL;
                const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
                await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: [...CONTENT_FILES] });
                await chrome.tabs.sendMessage(tab.id, { type: MSG.TOGGLE, tabId: tab.id });
            }""")
            frame = None
            for _ in range(50):
                frame = next((f for f in page.frames if f.url.startswith('chrome-extension://') and 'panel.html' in f.url), None)
                if frame: break
                await page.wait_for_timeout(100)
            ok = frame is not None
            got = None
            if ok:
                await frame.wait_for_selector('#count', state='attached')
                for _ in range(40):
                    got = await frame.eval_on_selector('#count', 'e => e.textContent')
                    if got != '0': break
                    await page.wait_for_timeout(100)
                ok = got == str(expected)
                stats = await frame.eval_on_selector('#stats', 'e => e.textContent')
                used = await frame.eval_on_selector('#methods .filter-chip.on', 'e => e.textContent')
                ok = ok and f'{expected} messages' in stats
                if method == 'native': ok = ok and 'Site markup' in used
                # exercise a filter and the format switch inside the real panel
                if await frame.eval_on_selector('body', 'b => b.classList.contains("simple")'):
                    await frame.click('#advToggle')
                await frame.click('#sender [data-v="user"]')
                users = await frame.eval_on_selector('#selInfo', 'e => e.textContent')
                await frame.click('#sender [data-v="all"]')
                await frame.click('#format [data-v="json"]')
                await frame.click('#previewBox summary')
                for _ in range(30):
                    if (await frame.eval_on_selector('#preview', 'e => e.value')).startswith('{'): break
                    await page.wait_for_timeout(100)
                preview = await frame.eval_on_selector('#preview', 'e => e.value')
                ok = ok and json.loads(preview)['messages'].__len__() == expected
                await frame.click('#format [data-v="pack"]')
                await frame.click('#previewBox summary')
                if fixture == 'claude-2026.html':  # live update: a new reply appears with no refresh click
                    await page.evaluate("""() => { const a = document.createElement('article');
                        a.innerHTML = '<h2 class="sr-only">Claude responded: later</h2><p>A reply that arrived later</p>';
                        document.querySelector('main').append(a); }""")
                    live = None
                    for _ in range(40):
                        live = await frame.eval_on_selector('#count', 'e => e.textContent')
                        if live == str(expected + 1): break
                        await page.wait_for_timeout(100)
                    ok = ok and live == str(expected + 1)
                    print('   live update without refresh:', expected, '→', live)
            print(('PASS' if ok else 'FAIL'), host, fixture, '| messages:', got, '| method:', used if frame else '-', '| only me:', users if frame else '-')
            failures += not ok
            if SHOTS and frame:
                SHOTS.mkdir(parents=True, exist_ok=True)
                await page.wait_for_timeout(400)
                await page.screenshot(path=str(SHOTS / fixture.replace('.html', '.png')))
            await page.close()
        # Load full chat on a lazy, virtualised thread
        host, fixture, total = LAZY
        page = await ctx.new_page()
        await page.goto(f'https://{host}/{fixture}')
        await sw.evaluate("""async () => { const { MSG, CONTENT_FILES } = globalThis.PMC_PROTOCOL;
            const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
            await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: [...CONTENT_FILES] });
            await chrome.tabs.sendMessage(tab.id, { type: MSG.TOGGLE, tabId: tab.id }); }""")
        await page.wait_for_timeout(1500)
        frame = next(f for f in page.frames if 'panel.html' in f.url)
        before = await frame.eval_on_selector('#count', 'e => e.textContent')
        cov_before = await frame.eval_on_selector('#coverage', 'e => e.className')
        await frame.click('#loadAll')
        for _ in range(900):
            label = await frame.eval_on_selector('#loadAll span', 'e => e.textContent')
            if label == 'Load full chat': break
            await page.wait_for_timeout(200)
        await page.wait_for_timeout(800)
        after = await frame.eval_on_selector('#count', 'e => e.textContent')
        cov = await frame.eval_on_selector('#coverage', 'e => e.className')
        ok = after == str(total) and 'complete' in cov and 'visible' in cov_before
        print(('PASS' if ok else 'FAIL'), host, fixture, f'| before: {before} ({cov_before}) | after Load full chat: {after} ({cov})')
        failures += not ok
        # Exact loading on ChatGPT: reads the whole chat from the site's data, no scrolling
        page = await ctx.new_page()
        await page.goto(f'https://chatgpt.com/c/{EXACT_ID}')
        await sw.evaluate("""async () => { const { MSG, CONTENT_FILES } = globalThis.PMC_PROTOCOL;
            const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
            await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: [...CONTENT_FILES] });
            await chrome.tabs.sendMessage(tab.id, { type: MSG.TOGGLE, tabId: tab.id }); }""")
        await page.wait_for_timeout(1500)
        frame = next(f for f in page.frames if 'panel.html' in f.url)
        before = await frame.eval_on_selector('#count', 'e => e.textContent')
        await frame.click('#loadAll')
        for _ in range(100):
            if await frame.eval_on_selector('#loadAll span', 'e => e.textContent') == 'Load full chat': break
            await page.wait_for_timeout(100)
        await page.wait_for_timeout(800)
        after = await frame.eval_on_selector('#count', 'e => e.textContent')
        cov = await frame.eval_on_selector('#coverage', 'e => e.className')
        ok = before == '4' and after == str(EXACT_TOTAL) and 'complete' in cov
        print(('PASS' if ok else 'FAIL'), 'chatgpt.com exact loading', f'| before: {before} | after: {after} ({cov})')
        failures += not ok
        await ctx.close()
    srv.shutdown()
    sys.exit(1 if failures else 0)

if __name__ == "__main__":
    asyncio.run(main())
