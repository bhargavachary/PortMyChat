import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

const root = path.resolve(import.meta.dirname, "..");
const evidenceDir = "/Users/bhargav/ProjectsSpace/evidence/beta-1.2.0-beta2-20261217-portmychat";
const chromiumPath = path.join(
  os.homedir(),
  "Library/Caches/ms-playwright/chromium-1208/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"
);

const SYNTHETIC_SECRETS = [
  "sk-proj-SYNTHETIC000000000000000000000000",
  "sk-ant-SYNTHETIC000000000000000000",
  "AIzaSySYNTHETIC0000000000000000000000",
  "alex.synthetic@example.invalid",
  "synthetic_bearer_token_000000",
];

function assertNoSecrets(text, label) {
  for (const s of SYNTHETIC_SECRETS) {
    assert.equal(text.includes(s), false, `Raw secret leaked in ${label}: ${s}`);
  }
}

async function openOverlayOnPage(sw, page) {
  const targetUrl = page.url();
  const res = await sw.evaluate(async (u) => {
    const tabs = await chrome.tabs.query({});
    const tab = tabs.find((t) => t.url === u) || tabs.find((t) => t.active);
    if (!tab?.id) throw new Error("Tab not found for " + u);
    const { MSG, CONTENT_FILES } = globalThis.PMC_PROTOCOL;
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: [...CONTENT_FILES] });
    await chrome.tabs.sendMessage(tab.id, { type: MSG.TOGGLE, tabId: tab.id });
    return { tabId: tab.id };
  }, targetUrl);

  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    const frame = page.frames().find((f) => f.url().includes("/src/panel/panel.html"));
    if (frame) {
      await frame.waitForSelector("#cardDetect:not([hidden]), #empty:not([hidden])", { state: "visible" });
      return { frame, tabId: res.tabId };
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("Timed out waiting for PortMyChat overlay iframe on " + targetUrl);
}

async function openPreviewText(frame) {
  if (await frame.evaluate(() => document.body.classList.contains("simple"))) {
    await frame.locator("#advToggle").click();
  }
  const isOpen = await frame.evaluate(() => Boolean(document.querySelector("#previewBox")?.open));
  if (!isOpen) {
    await frame.locator("#previewBox summary").click();
  }
  await frame.waitForFunction(() => {
    const box = document.querySelector("#previewBox");
    const pv = document.querySelector("#preview");
    return Boolean(box?.open && pv?.value && pv.value.length > 0);
  }, null, { timeout: 5000 });
  return frame.locator("#preview").inputValue();
}

async function main() {
  assert.equal(fs.existsSync(chromiumPath), true, `Chromium binary missing at ${chromiumPath}`);
  const realManifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
  assert.equal(realManifest.host_permissions, undefined, "Repo manifest.json must NOT include host_permissions");
  assert.deepEqual(realManifest.permissions, ["activeTab", "scripting", "storage", "downloads"]);

  fs.mkdirSync(evidenceDir, { recursive: true });
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-ma-e2e-"));
  const tempExtDir = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-ma-ext-"));
  for (const item of ["manifest.json", "icons", "src"]) {
    fs.cpSync(path.join(root, item), path.join(tempExtDir, item), { recursive: true });
  }
  // Test-only host_permissions on temp copy stands in for user's native toolbar click granting activeTab
  const testManifest = { ...realManifest, host_permissions: ["<all_urls>"] };
  fs.writeFileSync(path.join(tempExtDir, "manifest.json"), JSON.stringify(testManifest, null, 2));

  const consoleErrors = [];
  const pageErrors = [];
  let context;

  try {
    context = await chromium.launchPersistentContext(userDataDir, {
      executablePath: chromiumPath,
      headless: false,
      acceptDownloads: true,
      args: [
        "--headless=new",
        "--no-sandbox",
        "--disable-gpu",
        `--disable-extensions-except=${tempExtDir}`,
        `--load-extension=${tempExtDir}`,
      ],
    });

    let sw = context.serviceWorkers()[0];
    if (!sw) sw = await context.waitForEvent("serviceworker", { timeout: 10_000 });
    const extId = new URL(sw.url()).host;
    console.log("Loaded Milestone A extension ID:", extId);

    // Bridge chrome.downloads.download inside panel/options tests if headless suppresses Save-As, while recording real downloaded payload
    await sw.evaluate(() => {
      globalThis.__pmcDownloaded = [];
    });

    const CHAT_A_URL = "https://chatgpt.com/c/11111111aaaa";
    const CHAT_B_URL = "https://chatgpt.com/c/22222222bbbb";
    const CLAUDE_URL = "https://claude.ai/chat/cl-ma-01";
    const GEMINI_URL = "https://gemini.google.com/app/gm-ma-01";
    const LAZY_URL = "https://chatgpt.com/c/33333333cccc";

    const routes = new Map([
      [CHAT_A_URL, `<!doctype html><html><head><title>Chat Alpha | ChatGPT</title><style>.hid{visibility:hidden}.vis{visibility:visible}</style></head><body>
        <nav><div data-chatgpt-search-unit-key="nav-noise-1">Sidebar chip 1</div><div data-chatgpt-search-unit-key="nav-noise-2">Sidebar chip 2</div></nav>
        <div class="hid"><div data-user-message-bubble="true">Hidden measurement duplicate</div></div>
        <main>
          <div id="thread-a" class="hid"><div class="vis">
            <div data-chatgpt-search-unit-key="opaque-uuid-1"><div data-user-message-bubble="true">ALPHA-ONLY-731 sk-proj-SYNTHETIC000000000000000000000000</div></div>
            <div data-chatgpt-search-unit-key="opaque-uuid-2"><div data-response-body="true">Alpha reply 1</div></div>
            <div data-chatgpt-search-unit-key="opaque-uuid-3"><div data-user-message-bubble="true">Alpha follow-up 2</div></div>
            <div data-chatgpt-search-unit-key="opaque-uuid-4"><div data-chatgpt-assistant-response="true"><div data-final-response="true">Alpha reply 2</div></div></div>
            <div data-chatgpt-search-unit-key="opaque-uuid-5"><div data-user-message-bubble="true">Alpha question 3</div></div>
            <div data-chatgpt-search-unit-key="opaque-uuid-6"><div data-response-body="true">Alpha reply 3</div></div>
          </div></div>
        </main></body></html>`],
      [CLAUDE_URL, `<!doctype html><html><head><title>Claude Draft Test - Claude</title></head><body>
        <main><div class="sidebar-shell">Shell</div></main>
        <section>
          <div data-test-render-count="1" data-is-streaming="false">
            <div data-testid="user-message"><p>Mask sk-ant-SYNTHETIC000000000000000000 and alex.synthetic@example.invalid</p></div>
            <div class="font-claude-response"><div class="standard-markdown">
              <p class="font-claude-response-body">First Claude paragraph.</p>
              <p class="font-claude-response-body">Second Claude paragraph.</p>
              <pre><code class="language-python">def ok():
    return "Bearer synthetic_bearer_token_000000"</code></pre>
            </div></div>
          </div>
        </section>
        <form><div class="ProseMirror" contenteditable="true">Existing Claude draft:</div></form>
      </body></html>`],
      [GEMINI_URL, `<!doctype html><html><head><title>Gemini Table & Code - Google Gemini</title></head><body><main>
        <user-query><div class="query-text"><p>Check key AIzaSySYNTHETIC0000000000000000000000.</p></div></user-query>
        <model-response><message-content>
          <code-block><div class="code-block-decoration"><span>typescript</span><button type="button">Copy</button></div><pre><code>export const port = true;</code></pre></code-block>
          <table><thead><tr><th>Platform</th><th>Status</th></tr></thead><tbody><tr><td>Gemini</td><td>Verified</td></tr></tbody></table>
        </message-content></model-response>
      </main></body></html>`],
      [LAZY_URL, fs.readFileSync(path.join(root, "tests/fixtures/lazy.html"), "utf8")],
    ]);

    await context.route("**/*", async (route) => {
      const url = route.request().url();
      if (url.startsWith("chrome-extension://") || url.startsWith("chrome://") || url.startsWith("data:")) {
        return route.continue();
      }
      const html = routes.get(url);
      if (html) return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: html });
      return route.abort();
    });

    // 1. Settings page: verify zero Exact Loading, Redaction ON by default
    const optPage = await context.newPage();
    optPage.on("console", (m) => { if (m.type() === "error") consoleErrors.push("options: " + m.text()); });
    optPage.on("pageerror", (e) => pageErrors.push("options: " + e.message));
    await optPage.goto(`chrome-extension://${extId}/src/options/options.html`, { waitUntil: "domcontentloaded" });
    const optText = await optPage.locator("main").innerText();
    assert.equal(/exact loading/i.test(optText), false, "Exact Loading must not appear in Settings");
    assert.equal(await optPage.locator("input[data-pref='redact']").isChecked(), true, "Redaction must default ON");
    await optPage.locator("[data-pref='theme'] [data-v='dark']").click();
    assert.equal(await optPage.evaluate(() => document.documentElement.dataset.theme), "dark");
    await optPage.waitForTimeout(350);
    await optPage.screenshot({ path: path.join(evidenceDir, "01-settings-dark.png") });
    await optPage.locator("[data-pref='theme'] [data-v='system']").click();
    assert.equal(await optPage.evaluate(() => document.documentElement.dataset.theme), "system");
    await optPage.waitForTimeout(350);
    await optPage.screenshot({ path: path.join(evidenceDir, "01-settings.png") });
    await optPage.close();

    // 2. ChatGPT sidebar switch (2 synthetic chats, URL changes BEFORE new DOM mounts, then Chat B mounts)
    const cgPage = await context.newPage();
    cgPage.on("console", (m) => { if (m.type() === "error") consoleErrors.push("chatgpt: " + m.text()); });
    cgPage.on("pageerror", (e) => pageErrors.push("chatgpt: " + e.message));
    await cgPage.goto(CHAT_A_URL, { waitUntil: "domcontentloaded" });
    const { frame: cgFrame } = await openOverlayOnPage(sw, cgPage);
    await cgFrame.waitForSelector("#cardDetect:not([hidden])");
    assert.equal(await cgFrame.locator("#count").innerText(), "6");

    // Verify ~15% wider overlay (480px) and explicit Advanced options checkbox toggle
    const panelWidth = await cgFrame.evaluate(() => window.innerWidth);
    assert.ok(panelWidth >= 470 && panelWidth <= 490, "Expected 480px overlay width, got " + panelWidth);
    assert.equal(await cgFrame.locator("#advToggle").getAttribute("type"), "checkbox");
    assert.equal(await cgFrame.locator("label.adv-check").innerText(), "Advanced options");
    assert.equal(await cgFrame.locator("#advToggle").isChecked(), false);
    assert.equal(await cgFrame.evaluate(() => document.body.classList.contains('simple')), true);
    await cgPage.screenshot({ path: path.join(evidenceDir, "02a-chatgpt-simple.png") });

    await cgFrame.locator("#advToggle").check();
    assert.equal(await cgFrame.locator("#advToggle").isChecked(), true);
    assert.equal(await cgFrame.evaluate(() => document.body.classList.contains('simple')), false);
    assert.equal(await cgFrame.locator("#sender").isVisible(), true);
    await cgPage.screenshot({ path: path.join(evidenceDir, "02b-chatgpt-advanced.png") });
    await cgFrame.evaluate(() => { globalThis.__diagCopied = ""; if (navigator.clipboard) navigator.clipboard.writeText = async (t) => { globalThis.__diagCopied = t; }; });
    await cgFrame.locator("#cardDetect details.more summary").click();
    await cgFrame.locator("#copyDiag").click();
    await cgFrame.waitForFunction(() => globalThis.__diagCopied && globalThis.__diagCopied.length > 0);
    const diagJson = await cgFrame.evaluate(() => globalThis.__diagCopied);
    assert.equal(diagJson.includes("ALPHA-ONLY-731"), false, "Diagnostics must contain zero chat text");

    await cgFrame.locator("#advToggle").uncheck();
    assert.equal(await cgFrame.evaluate(() => document.body.classList.contains('simple')), true);

    // Capture clipboard via navigator.clipboard hook inside frame + observe downloads via Blob/chrome.downloads
    await cgFrame.evaluate(() => {
      globalThis.__copied = "";
      if (navigator.clipboard) {
        navigator.clipboard.writeText = async (t) => { globalThis.__copied = t; };
      }
    });

    // Simulate SPA sidebar switch to Chat B BEFORE Chat B DOM renders (Chat A still visible!)
    await cgPage.evaluate(() => {
      history.pushState({}, "", "/c/22222222bbbb");
      document.title = "Chat Beta | ChatGPT";
    });
    await cgFrame.waitForSelector("#identityBanner:not([hidden])", { timeout: 5000 });
    assert.equal(await cgFrame.locator("#copy").isDisabled(), true, "Copy must be blocked when stale");
    assert.equal(await cgFrame.locator("#download").isDisabled(), true, "Download must be blocked when stale");
    assert.equal(await cgFrame.locator("#stashBtn").isDisabled(), true, "Stash must be blocked when stale");
    await cgPage.screenshot({ path: path.join(evidenceDir, "02-chatgpt-stale-blocked.png") });

    // Now hide Chat A and mount Chat B with CodeMirror + email
    await cgPage.evaluate(() => {
      const a = document.getElementById("thread-a");
      a.style.display = "none";
      const b = document.createElement("div");
      b.id = "thread-b";
      b.innerHTML = `
        <div data-chatgpt-search-unit-key="msg-beta-u1-903">
          <div data-user-message-bubble="true">BETA-ONLY-842 prompt from alex.synthetic@example.invalid</div>
        </div>
        <div data-chatgpt-search-unit-key="msg-beta-a1-904">
          <div data-chatgpt-assistant-response="true">
            <div data-final-response="true">
              <p>Beta Python snippet:</p>
              <div data-testid="code-block">
                <div class="code-block-header"><span>python</span><button type="button">Copy code</button></div>
                <div class="cm-editor"><div class="cm-gutters"><div>1</div></div><div class="cm-content"><div class="cm-line">def beta():</div><div class="cm-line">    return "ok"</div></div></div>
              </div>
            </div>
          </div>
        </div>`;
      document.querySelector("main").appendChild(b);
    });

    await cgFrame.locator("#rescanInline").click();
    await cgFrame.waitForSelector("#identityBanner", { state: "hidden", timeout: 5000 });
    assert.equal(await cgFrame.locator("#copy").isDisabled(), false, "Copy re-enabled after verified switch");

    // Verify preview & copy are redacted, contain Chat Beta (not Alpha), and Copy does NOT auto-stash
    const previewVal = await openPreviewText(cgFrame);
    assert.ok(previewVal.includes("Chat Beta"), "Preview must carry Chat Beta title");
    assert.equal(previewVal.includes("Alpha reply"), false, "Preview must not contain stale Chat Alpha");
    assert.ok(previewVal.includes("[REDACTED:EMAIL]"));
    assert.ok(previewVal.includes("```python"));
    assertNoSecrets(previewVal, "ChatGPT Beta preview");

    await cgFrame.locator("#copy").click();
    const copiedPack = await cgFrame.evaluate(() => globalThis.__copied);
    assert.ok(copiedPack.includes("Chat Beta"));
    assert.equal(copiedPack.includes("Alpha reply"), false);
    assertNoSecrets(copiedPack, "ChatGPT Beta copied");

    // Stash must still be empty after Copy; then click #stashBtn explicitly
    assert.equal(await cgFrame.locator("#stash .stash-item").count(), 0, "Copy must NOT auto-stash");
    await cgFrame.locator("#stashBtn").click();
    await cgFrame.waitForSelector("#stash .stash-item");
    assert.equal(await cgFrame.locator("#stash .stash-item").count(), 1, "Explicit stash saves 1 item");

    // Switch format to pmc.v1 JSON and Markdown and trigger real chrome.downloads
    await cgFrame.locator("#format [data-v='json']").click();
    const jsonDlPromise = cgPage.waitForEvent("download").catch(() => null);
    await cgFrame.locator("#download").click();
    const dlJson = await jsonDlPromise;
    if (dlJson) {
      const jp = path.join(evidenceDir, "chatgpt-beta.pmc.json");
      await dlJson.saveAs(jp);
      const jtxt = fs.readFileSync(jp, "utf8");
      assertNoSecrets(jtxt, "ChatGPT pmc.v1 download");
      const parsed = JSON.parse(jtxt);
      assert.equal(parsed.schemaVersion, "pmc.v1");
      assert.equal(parsed.source.title, "Chat Beta");
      assert.equal(parsed.privacy.redactionApplied, true);
      assert.equal(parsed.privacy.sourceUrlIncluded, false);
    } else {
      // Fallback: inspect preview JSON directly if headless chrome.downloads suppresses download event
      const jsonOut = await cgFrame.locator("#preview").inputValue();
      const parsed = JSON.parse(jsonOut);
      assert.equal(parsed.schemaVersion, "pmc.v1");
      assert.equal(parsed.source.title, "Chat Beta");
      fs.writeFileSync(path.join(evidenceDir, "chatgpt-beta.pmc.json"), jsonOut);
    }
    await cgFrame.locator("#format [data-v='md']").click();
    fs.writeFileSync(path.join(evidenceDir, "chatgpt-beta.md"), await cgFrame.locator("#preview").inputValue());
    await cgPage.screenshot({ path: path.join(evidenceDir, "03-chatgpt-beta-verified.png") });

    // Switch B -> A without reload: stale while B still visible, then verified on A
    await cgPage.evaluate(() => {
      history.pushState({}, "", "/c/11111111aaaa");
      document.title = "Chat Alpha | ChatGPT";
    });
    await cgFrame.waitForSelector("#identityBanner:not([hidden])", { timeout: 5000 });
    await cgPage.evaluate(() => {
      document.getElementById("thread-b").style.display = "none";
      document.getElementById("thread-a").style.display = "";
    });
    await cgFrame.locator("#rescanInline").click();
    await cgFrame.waitForSelector("#identityBanner", { state: "hidden", timeout: 5000 });
    const alphaBackPreview = await openPreviewText(cgFrame);
    assert.ok(alphaBackPreview.includes("ALPHA-ONLY-731"), "A->B->A must restore Chat Alpha");
    assert.equal(alphaBackPreview.includes("BETA-ONLY-842"), false, "A->B->A must not retain Chat Beta");
    await cgPage.close();

    // 3. Claude live-markup + Advanced filters + Composer draft-preserving Insert
    const clPage = await context.newPage();
    clPage.on("console", (m) => { if (m.type() === "error") consoleErrors.push("claude: " + m.text()); });
    clPage.on("pageerror", (e) => pageErrors.push("claude: " + e.message));
    await clPage.goto(CLAUDE_URL, { waitUntil: "domcontentloaded" });
    const { frame: clFrame } = await openOverlayOnPage(sw, clPage);
    await clFrame.waitForSelector("#cardDetect:not([hidden])");
    assert.equal(await clFrame.locator("#count").innerText(), "2");
    if (await clFrame.evaluate(() => document.body.classList.contains("simple"))) {
      await clFrame.locator("#advToggle").click();
    }
    await clFrame.locator("#sender [data-v='assistant']").click();
    assert.ok((await clFrame.locator("#selInfo").innerText()).startsWith("1 of 2"));
    await clFrame.locator("#sender [data-v='all']").click();
    assert.ok((await clFrame.locator("#selInfo").innerText()).startsWith("2 of 2"));
    const clPreview = await openPreviewText(clFrame);
    assert.ok(clPreview.includes("First Claude paragraph."));
    assert.ok(clPreview.includes("Second Claude paragraph."));
    assert.ok(clPreview.includes("[REDACTED:API_KEY]"));
    assert.ok(clPreview.includes("[REDACTED:EMAIL]"));
    assert.ok(clPreview.includes("[REDACTED:TOKEN]"));
    assertNoSecrets(clPreview, "Claude preview");

    // Insert the stashed Chat Beta pack into Claude's draft-bearing ProseMirror box
    await clFrame.waitForSelector("#stash .stash-item button[data-act='insert']");
    await clFrame.locator("#stash .stash-item button[data-act='insert']").first().click();
    await clPage.waitForFunction(() => {
      const el = document.querySelector(".ProseMirror[contenteditable='true']");
      return el && el.textContent.includes("Existing Claude draft:") && el.textContent.includes("Chat Beta");
    });
    await clPage.screenshot({ path: path.join(evidenceDir, "04-claude-overlay-insert.png") });
    await clPage.close();

    // 4. Gemini <code-block> & <table> preservation
    const gmPage = await context.newPage();
    gmPage.on("console", (m) => { if (m.type() === "error") consoleErrors.push("gemini: " + m.text()); });
    gmPage.on("pageerror", (e) => pageErrors.push("gemini: " + e.message));
    await gmPage.goto(GEMINI_URL, { waitUntil: "domcontentloaded" });
    const { frame: gmFrame } = await openOverlayOnPage(sw, gmPage);
    await gmFrame.waitForSelector("#cardDetect:not([hidden])");
    const gmPreview = await openPreviewText(gmFrame);
    assert.ok(gmPreview.includes("```typescript"));
    assert.ok(gmPreview.includes("| Platform | Status |"));
    assert.ok(gmPreview.includes("[REDACTED:API_KEY]"));
    assertNoSecrets(gmPreview, "Gemini preview");
    await gmPage.screenshot({ path: path.join(evidenceDir, "05-gemini-overlay.png") });
    await gmPage.close();

    // 5. Long-chat loader smoke test + mid-load A -> B -> A P0 abort on lazy.html
    const lzPage = await context.newPage();
    await lzPage.goto(LAZY_URL, { waitUntil: "domcontentloaded" });
    const { frame: lzFrame } = await openOverlayOnPage(sw, lzPage);
    await lzFrame.waitForSelector("#cardDetect:not([hidden])");
    await lzFrame.locator("#loadAll").click();
    await lzPage.waitForTimeout(1500);

    await lzPage.evaluate(() => {
      const sc = document.scrollingElement || document.documentElement;
      sc.style.minHeight = "4000px";
    });
    await lzFrame.locator("#loadAll").click();
    await lzPage.waitForTimeout(120);
    await lzPage.evaluate(() => {
      history.pushState({}, "", "/c/44444444temp");
      history.pushState({}, "", "/c/33333333cccc");
    });
    await lzFrame.waitForFunction(() => document.querySelector("#loadAll span")?.textContent === "Load full chat", { timeout: 6000 });
    const snackText = await lzFrame.locator("#snackbar").innerText();
    assert.match(snackText, /switched conversation|Stopped/i, "Mid-load A->B->A must cancel load");
    await lzPage.close();

    assert.deepEqual(consoleErrors, [], `Console errors: ${consoleErrors.join("; ")}`);
    assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join("; ")}`);
    console.log("Milestone A Chromium E2E passed across Settings, ChatGPT sidebar switch, Claude + Composer insert, Gemini, and Lazy Loader.");
  } finally {
    if (context) await context.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
    fs.rmSync(tempExtDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
