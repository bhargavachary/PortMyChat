"""Renders store/screenshot-*.png (1280x800) from store/demo.html with the real extension. Dev-only."""
import asyncio, json, shutil, tempfile, functools, http.server, socketserver, threading
from pathlib import Path
from playwright.async_api import async_playwright
ROOT = Path(__file__).resolve().parent.parent

async def main():
    ext = Path(tempfile.mkdtemp()) / 'ext'
    shutil.copytree(ROOT, ext, ignore=shutil.ignore_patterns('node_modules', 'tests', 'dist', 'store', '.git'))
    m = json.loads((ext / 'manifest.json').read_text()); m['host_permissions'] = ['<all_urls>']
    (ext / 'manifest.json').write_text(json.dumps(m))
    class Q(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    socketserver.ThreadingTCPServer.allow_reuse_address = True
    srv = socketserver.ThreadingTCPServer(('127.0.0.1', 8471), functools.partial(Q, directory=str(ROOT / 'store')))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    async with async_playwright() as p:
        for scheme, name in (('light', 'screenshot-1.png'), ('dark', 'screenshot-2.png')):
            ctx = await p.chromium.launch_persistent_context(tempfile.mkdtemp(), executable_path='/usr/bin/google-chrome', headless=False,
                args=['--headless=new', f'--disable-extensions-except={ext}', f'--load-extension={ext}', '--no-sandbox', '--no-proxy-server',
                      '--disable-features=DisableLoadExtensionCommandLineSwitch', '--host-resolver-rules=MAP chat.example.com 127.0.0.1:8471'], viewport={'width': 1280, 'height': 800}, color_scheme=scheme, device_scale_factor=1)
            sw = ctx.service_workers[0] if ctx.service_workers else await ctx.wait_for_event('serviceworker')
            page = await ctx.new_page()
            await page.goto('http://chat.example.com/demo.html')
            if scheme == 'dark':
                await page.add_style_tag(content='body,header{background:#1f1f1f!important;color:#e3e3e3} .you .bubble{background:#2f3a4a!important}')
            await sw.evaluate("""async () => { const { MSG, CONTENT_FILES } = globalThis.PMC_PROTOCOL;
                const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
                await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: [...CONTENT_FILES] });
                await chrome.tabs.sendMessage(tab.id, { type: MSG.TOGGLE, tabId: tab.id }); }""")
            await page.wait_for_timeout(1500)
            frame = next(f for f in page.frames if 'panel.html' in f.url)
            if scheme == 'light':
                await frame.click('#scope [data-v="last"]'); await frame.click('#lastPreset [data-v="20"]')
            else:
                await frame.click('#scope [data-v="keywords"]'); await frame.fill('#kw', 'schema, streak')
            await page.wait_for_timeout(600)
            await page.screenshot(path=str(ROOT / 'store' / name))
            await ctx.close()
    srv.shutdown()
asyncio.run(main())
