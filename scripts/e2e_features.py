"""Real-Chrome checks for v1.1 features: Simple/Advanced, ZIP export, PDF view, jump, settings sync. Dev-only.
Usage: python3 scripts/e2e_features.py [--shots DIR]"""
import asyncio, json, shutil, sys, tempfile, zipfile, os
sys.dont_write_bytecode = True  # Chrome refuses to load an extension folder containing __pycache__
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from e2e import serve, ROOT, CHROME, HOSTS
from playwright.async_api import async_playwright

SHOTS = Path(sys.argv[sys.argv.index('--shots') + 1]) if '--shots' in sys.argv else None
PORT = 8463
results = []
def check(name, ok, detail=''):
    results.append(ok); print(('PASS' if ok else 'FAIL'), name, detail)

async def open_overlay(ctx, sw, url):
    page = await ctx.new_page()
    await page.goto(url)
    await sw.evaluate("""async () => { const { MSG, CONTENT_FILES } = globalThis.PMC_PROTOCOL;
        const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: [...CONTENT_FILES] });
        await chrome.tabs.sendMessage(tab.id, { type: MSG.TOGGLE, tabId: tab.id }); }""")
    for _ in range(50):
        frame = next((f for f in page.frames if 'panel.html' in f.url), None)
        if frame: break
        await page.wait_for_timeout(100)
    await frame.wait_for_selector('#cardWhat:not([hidden])', timeout=10000)
    return page, frame

async def visible(frame, sel):
    return await frame.eval_on_selector(sel, 'e => !!(e.offsetWidth || e.offsetHeight)')

async def main():
    ext = Path(tempfile.mkdtemp()) / 'ext'
    shutil.copytree(ROOT, ext, ignore=shutil.ignore_patterns('node_modules', 'tests', 'dist', 'store', '.git'))
    m = json.loads((ext / 'manifest.json').read_text()); m['host_permissions'] = ['<all_urls>']
    (ext / 'manifest.json').write_text(json.dumps(m))
    profile = Path(tempfile.mkdtemp()); dl = Path(tempfile.mkdtemp())
    (profile / 'Default').mkdir(parents=True)
    (profile / 'Default' / 'Preferences').write_text(json.dumps({'download': {'default_directory': str(dl), 'prompt_for_download': False}}))
    srv = serve(ROOT / 'tests' / 'fixtures', PORT)
    rules = ','.join(f'MAP {h} 127.0.0.1:{PORT}' for h in HOSTS)
    async with async_playwright() as p:
        ctx = await p.chromium.launch_persistent_context(str(profile), executable_path=CHROME, headless=False,
            args=['--headless=new', f'--disable-extensions-except={ext}', f'--load-extension={ext}', '--no-sandbox', '--no-proxy-server',
                  '--disable-features=DisableLoadExtensionCommandLineSwitch', f'--host-resolver-rules={rules}', '--ignore-certificate-errors'],
            viewport={'width': 1280, 'height': 800})
        sw = ctx.service_workers[0] if ctx.service_workers else await ctx.wait_for_event('serviceworker')
        eid = sw.url.split('/')[2]

        page, frame = await open_overlay(ctx, sw, 'https://chatgpt.com/chatgpt-2026.html')
        # 1. Simple by default; Advanced reveals the rest
        simple_ok = not await visible(frame, '#methods') and not await visible(frame, '#sender') and await visible(frame, '#loadAll') and await visible(frame, '[data-jump="first"]')
        if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True); await page.screenshot(path=str(SHOTS / 'simple.png'))
        await frame.click('#advToggle'); await page.wait_for_timeout(200)
        adv_ok = await visible(frame, '#methods') and await visible(frame, '#sender') and await visible(frame, '#list')
        if SHOTS: await page.screenshot(path=str(SHOTS / 'advanced.png'))
        check('Simple view by default, Advanced reveals everything', simple_ok and adv_ok)

        # 2. ZIP: Chat + media → one zip with chat.md, media/, info.json
        await frame.click('#content [data-v="textmedia"]'); await frame.click('#format [data-v="md"]')
        await frame.click('#download')
        zips = []
        for _ in range(100):
            items = await sw.evaluate("() => chrome.downloads.search({}).then(l => l.map(d => ({ file: d.filename, state: d.state, error: d.error || '' })))")
            done = [d for d in items if d['state'] == 'complete']
            if done: zips = [Path(d['file']) for d in done]; break
            if any(d['state'] == 'interrupted' for d in items): print('   downloads:', items); break
            await page.wait_for_timeout(150)
        z_ok, detail = False, 'no zip'
        if zips:
            z = zipfile.ZipFile(zips[0]); names = z.namelist(); info = json.loads(z.read([n for n in names if n.endswith('info.json')][0]))
            chat = z.read([n for n in names if n.endswith('/chat.md')][0]).decode()
            img = [n for n in names if '/media/' in n]
            z_ok = z.testzip() is None and len(img) >= 1 and 'media/' in chat and info['coverage'] in ('visible', 'complete') and len(info['missing']) >= 1
            detail = f"{zips[0].name}: {names} | missing listed: {len(info['missing'])}"
        check('Chat + media downloads as one organised ZIP', z_ok, detail)

        # 3. PDF: opens the print view with the messages and the image embedded
        await frame.click('#format [data-v="pdf"]')
        label = await frame.eval_on_selector('#download span', 'e => e.textContent')
        async with ctx.expect_page() as newp:
            await frame.click('#download')
        pr = await newp.value
        await pr.wait_for_selector('section.msg', timeout=15000)
        n_msgs = await pr.eval_on_selector_all('section.msg', 'e => e.length')
        has_img = await pr.eval_on_selector_all('section.msg img', 'imgs => imgs.some(i => i.src.startsWith("data:image") && i.naturalWidth > 0)')
        check('PDF opens a print view with messages and images', label == 'Save PDF' and n_msgs == 4 and has_img, f'button="{label}", messages={n_msgs}, image={has_img}')
        if SHOTS: await pr.screenshot(path=str(SHOTS / 'pdf-view.png'))
        await pr.close()
        await frame.click('#format [data-v="pack"]')

        # 4. Jump to first / last
        r = await sw.evaluate("""async () => { const { MSG } = globalThis.PMC_PROTOCOL; const [tab] = await chrome.tabs.query({ url: 'https://chatgpt.com/*' });
            return [await chrome.tabs.sendMessage(tab.id, { type: MSG.JUMP, which: 'first' }), await chrome.tabs.sendMessage(tab.id, { type: MSG.JUMP, index: 2 })]; }""")
        check('Jump to first / any message', all(x.get('ok') and x.get('exact') for x in r), str(r))

        # 5. Settings page changes reach the open panel live
        opts = await ctx.new_page()
        await opts.goto(f'chrome-extension://{eid}/src/options/options.html')
        await opts.click('.speed-cards [data-v="thorough"]')
        await opts.wait_for_timeout(800)
        if SHOTS: await opts.set_viewport_size({'width': 1000, 'height': 1400}); await opts.screenshot(path=str(SHOTS / 'settings.png'), full_page=True)
        note = await frame.eval_on_selector('#speedNote', 'e => e.textContent')
        check('Settings sync live to the open panel', note == 'Thorough loading', f'panel says "{note}"')

        # 6. Lazy chat with Thorough speed still captures everything
        lazy, lf = await open_overlay(ctx, sw, 'https://claude.ai/lazy.html')
        await lf.click('#loadAll')
        kept = 0
        for _ in range(2000):
            if await lf.eval_on_selector('#loadAll span', 'e => e.textContent') == 'Load full chat': break
            if await lf.eval_on_selector('#checkpoint', 'e => !e.hidden'):
                await lf.click('[data-decide="continue"]'); kept += 1
            await lazy.wait_for_timeout(200)
        await lazy.wait_for_timeout(800)
        cnt = await lf.eval_on_selector('#count', 'e => e.textContent'); cov = await lf.eval_on_selector('#coverage', 'e => e.className')
        check('Thorough load on a lazy, virtualised chat (answering "Keep going")', cnt == '300' and 'complete' in cov, f'{cnt} messages, {cov}, checkpoints answered: {kept}')
        await ctx.close()
    srv.shutdown()
    print(f'{sum(results)}/{len(results)} passed')
    sys.exit(0 if all(results) else 1)

asyncio.run(main())
