import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadHtml } from "./helpers.mjs";
import { LOAD_SPEEDS } from "../src/lib/store.js";
import { build } from "../src/lib/format.js";
import { selectIndexes, defaultFilter } from "../src/lib/select.js";
import { redactChat } from "../src/lib/redact.js";

function make50Turns() {
  const allTurns = [];
  const prefix = "SharedLongPrefix_".repeat(30);
  for (let i = 1; i <= 50; i++) {
    const role = (i === 24 || i === 25) ? "assistant" : (i % 2 === 1 ? "user" : "assistant");
    let body = `MSG-${String(i).padStart(2, "0")} `;
    if (i === 10 || i === 12) body = `IDENTICAL_TURN_TEXT`;
    else if (i === 20 || i === 22) body += prefix + "branch_" + i;
    else body += `Turn content ${i}`;
    const mediaHtml = i === 50 ? `<img src="https://files.oaiusercontent.com/file-50.png?sig=secret" alt="chart50">` : "";
    const roleAttr = role === "user" ? `data-user-message-bubble="true"` : `data-chatgpt-assistant-response="true" data-final-response="true"`;
    allTurns.push({
      i,
      role,
      body,
      html: `<div data-testid="conversation-turn-${i}" data-transcript-key="${role}-${i}"><div ${roleAttr}><h4 data-conversation-role="${role}">${role === "user" ? "You said:" : "ChatGPT said:"}</h4><p>${body}</p>${mediaHtml}</div></div>`
    });
  }
  return allTurns;
}

test("Beta.3: 50-message fully mounted ChatGPT control preserves exact order, cache across scan(), and redaction in MD/JSON", async () => {
  const allTurns = make50Turns();
  const page = loadHtml(`<!doctype html><html><head><title>50-Turn Control</title></head><body><main><div id="scroller">${allTurns.map(t => t.html).join("")}</div></main></body></html>`, "https://chatgpt.com/c/ctrl50");
  const sc = page.window.document.getElementById("scroller");
  Object.defineProperty(sc, "clientHeight", { value: 600, configurable: true });
  Object.defineProperty(sc, "scrollHeight", { value: 5000, configurable: true });
  sc.scrollTop = 4400;

  const rLoad = await page.P.loader.fullLoad({ opts: { thinking: false }, limits: { ...LOAD_SPEEDS.fast, quietMs: 5, roundMaxMs: 25, stepQuietMs: 5, stepMaxMs: 25, topRounds: 1 } });
  assert.equal(rLoad.ok, true);
  assert.equal(rLoad.count, 50);
  assert.equal(rLoad.coverage, "confirmed_complete");
  assert.equal(rLoad.stopReason, "completed");

  const sPost = await page.send({ type: page.MSG.SCAN, strategy: "auto", opts: { thinking: false } });
  assert.equal(sPost.fromCache, true, "P.cache must survive post-load scan() even with media on turn 50");
  assert.equal(sPost.coverage, "confirmed_complete");
  assert.equal(sPost.messages.length, 50);
  assert.ok(sPost.messages[0].text.includes("MSG-01"));
  assert.ok(sPost.messages[9].text === "IDENTICAL_TURN_TEXT" && sPost.messages[11].text === "IDENTICAL_TURN_TEXT");
  assert.ok(sPost.messages[23].role === "assistant" && sPost.messages[24].role === "assistant");
  assert.ok(sPost.messages[49].text.includes("MSG-50"));

  const { chat: redChat, redaction } = redactChat(sPost, { enabled: true });
  const allIdx = selectIndexes(redChat.messages, defaultFilter());
  assert.equal(allIdx.length, 50);
  const md = build(redChat, allIdx, { format: "md", content: "textmedia", redaction, version: "1.2.0-beta.3" });
  const js = JSON.parse(build(redChat, allIdx, { format: "json", content: "textmedia", redaction, version: "1.2.0-beta.3" }));
  assert.equal(js.messages.length, 50);
  assert.equal(js.capture.coverage, "confirmed_complete");
  assert.equal(md.includes("sig=secret"), false);
});

test("Beta.3: 50-message virtualized + delayed batch preserves full capture across scan() and watch, and All vs Recent selection", async () => {
  const allTurns = make50Turns();
  for (const speedName of ["normal", "thorough", "fast"]) {
    const page = loadHtml(`<!doctype html><html><head><title>50-Turn Virt ${speedName}</title></head><body><main><div id="scroller" style="overflow-y:auto;height:600px"></div></main></body></html>`, `https://chatgpt.com/c/virt50-${speedName}`);
    const sc = page.window.document.getElementById("scroller");
    Object.defineProperty(sc, "clientHeight", { value: 600, configurable: true });
    Object.defineProperty(sc, "scrollHeight", { value: 5000, configurable: true });
    let _scrollTop = 4400;
    let delayed = false;
    const renderWin = () => {
      const s = Math.max(0, Math.floor(_scrollTop / 100) - 2);
      const e = Math.min(50, Math.ceil((_scrollTop + 600) / 100) + 2);
      const slice = _scrollTop >= 4350 ? allTurns.slice(47, 50) : allTurns.slice(s, e);
      sc.innerHTML = slice.map(t => t.html).join("");
    };
    Object.defineProperty(sc, "scrollTop", {
      get: () => _scrollTop,
      set: v => {
        _scrollTop = Math.max(0, Math.min(4400, v));
        if (_scrollTop <= 200 && !delayed) setTimeout(() => { delayed = true; renderWin(); }, 15);
        else renderWin();
      },
      configurable: true
    });
    renderWin();

    const rLoad = await page.P.loader.fullLoad({ opts: { thinking: false }, limits: { ...LOAD_SPEEDS[speedName], quietMs: 25, roundMaxMs: 100, stepQuietMs: 15, stepMaxMs: 100, topRounds: 1 } });
    assert.equal(rLoad.count, 50, `${speedName} must capture all 50 turns`);
    assert.equal(rLoad.coverage, "confirmed_complete");

    const sPost = await page.send({ type: page.MSG.SCAN, strategy: "auto", opts: { thinking: false } });
    assert.equal(sPost.fromCache, true, `${speedName} scan() must keep cached 50 turns instead of dropping to 3`);
    assert.equal(sPost.messages.length, 50);

    const recent3 = selectIndexes(sPost.messages, { ...defaultFilter(), scope: "last", lastN: 3, lastUnit: "messages" });
    assert.equal(recent3.length, 3);
    assert.equal(sPost.messages.length, 50);
  }
});

test("Beta.3: 160-message virtualized scaling fixture + Stop button responsiveness + content-free diagnostics", async () => {
  const allTurns = [];
  for (let i = 1; i <= 160; i++) {
    const role = i % 2 === 1 ? "user" : "assistant";
    const roleAttr = role === "user" ? `data-user-message-bubble="true"` : `data-chatgpt-assistant-response="true"`;
    allTurns.push({
      html: `<div data-testid="conversation-turn-${i}" data-transcript-key="${role}-${i}"><div ${roleAttr}><p>SCALE-${i} body text</p></div></div>`
    });
  }
  const page = loadHtml(`<!doctype html><html><head><title>160-Turn Scale</title></head><body><main><div id="scroller" style="overflow-y:auto;height:600px"></div></main></body></html>`, "https://chatgpt.com/c/scale160");
  const sc = page.window.document.getElementById("scroller");
  Object.defineProperty(sc, "clientHeight", { value: 600, configurable: true });
  Object.defineProperty(sc, "scrollHeight", { value: 16000, configurable: true });
  let _scrollTop = 15400;
  const renderWin = () => {
    const s = Math.max(0, Math.floor(_scrollTop / 100) - 2);
    const e = Math.min(160, Math.ceil((_scrollTop + 600) / 100) + 2);
    sc.innerHTML = allTurns.slice(s, e).map(t => t.html).join("");
  };
  Object.defineProperty(sc, "scrollTop", {
    get: () => _scrollTop,
    set: v => { _scrollTop = Math.max(0, Math.min(15400, v)); renderWin(); },
    configurable: true
  });
  renderWin();

  const r160 = await page.P.loader.fullLoad({ opts: { thinking: false }, limits: { ...LOAD_SPEEDS.fast, quietMs: 5, roundMaxMs: 20, stepQuietMs: 5, stepMaxMs: 20, topRounds: 1 } });
  assert.equal(r160.count, 160);
  assert.equal(r160.coverage, "confirmed_complete");
  assert.equal(r160.stopReason, "completed");

  const diag = await page.send({ type: page.MSG.DIAGNOSE });
  assert.equal(JSON.stringify(diag).includes("SCALE-1"), false, "Diagnostics must carry zero chat text");

  // Stop responsiveness test
  const pStop = page.P.loader.fullLoad({ opts: { thinking: false }, limits: { ...LOAD_SPEEDS.normal, quietMs: 30, roundMaxMs: 120, stepQuietMs: 30, stepMaxMs: 120, topRounds: 2 } });
  setTimeout(() => { page.P.abort = true; }, 20);
  const rStop = await pStop;
  assert.equal(rStop.aborted, true);
  assert.equal(rStop.stopReason, "stopped_by_user");
  assert.equal(rStop.coverage, "partial");
});

test("Beta.3: renderStats distinguishes captured vs selected counts and shows coverage", async () => {
  const viewSrc = fs.readFileSync(path.resolve("src/panel/view.js"), "utf8");
  assert.match(viewSrc, /captured · \$\{count\} selected/);
  assert.match(viewSrc, /COVERAGE_BADGE/);
});
