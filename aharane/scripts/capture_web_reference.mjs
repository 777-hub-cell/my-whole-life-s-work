import { spawn } from "node:child_process";
import { chromium } from "playwright";
import { setTimeout as delay } from "node:timers/promises";

const server = spawn("python3", ["-m", "http.server", "4173", "--directory", "web"], {
  stdio: "ignore",
  detached: true
});

let browser;
try {
  let ready = false;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const response = await fetch("http://127.0.0.1:4173/aharane/studio/");
      if (response.ok) { ready = true; break; }
    } catch {}
    await delay(200);
  }
  if (!ready) throw new Error("The local web reference server did not start.");

  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 412, height: 915 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true
  });
  const page = await context.newPage();

  // Use the actual production web UI with deterministic test fixtures. The browser
  // screens are still the real app; API fixtures are isolated to this screenshot run.
  let savedWorkflow = null;
  let offlineNetwork = false;
  let pairingRequested = false;
  const apiFixtureTrace = [];
  const sampleLibrary = [
    { category: "Triggers and events", nodes: [
      { type: "trigger.command", name: "Command trigger", description: "Start on an allowed WhatsApp command.", ports: { inputs: [], outputs: [{ id: "next", label: "Next", type: "exec" }, { id: "messageText", label: "Message text", type: "string" }] } },
      { type: "trigger.message", name: "Message received", description: "Start on an allowed Public message event.", ports: { inputs: [], outputs: [{ id: "next", label: "Next", type: "exec" }, { id: "messageText", label: "Message text", type: "string" }] } }
    ]},
    { category: "Messages", nodes: [
      { type: "message.sendText", name: "Send text", description: "Send text to the triggering chat.", ports: { inputs: [{ id: "in", label: "In", type: "exec" }, { id: "text", label: "Text", type: "string" }], outputs: [{ id: "next", label: "Next", type: "exec" }] } }
    ]},
    { category: "Data conversion", nodes: [
      { type: "value.toNumber", name: "Convert to number", description: "Convert validated text into a number.", ports: { inputs: [{ id: "value", label: "Value", type: "string" }], outputs: [{ id: "number", label: "Number", type: "number" }] } },
      { type: "value.toBoolean", name: "Convert to boolean", description: "Convert text into a boolean value.", ports: { inputs: [{ id: "value", label: "Value", type: "string" }], outputs: [{ id: "boolean", label: "Boolean", type: "boolean" }] } }
    ]},
    { category: "Engine", nodes: [
      { type: "engine.text_transform", name: "Text transform", description: "Run the reusable Text transform Engine.", version: 1, engineId: "text_transform", ports: { inputs: [{ id: "in", label: "In", type: "exec" }, { id: "value", label: "value", type: "string" }], outputs: [{ id: "next", label: "Next", type: "exec" }, { id: "result", label: "result", type: "string" }] } }
    ]}
  ];
  const sampleEngine = {
    manifest: { id: "text_transform", name: "Text transform", version: 1, entryPoint: "run",
      inputs: [{ id: "value", type: "string" }], outputs: [{ id: "result", type: "string" }],
      permissions: [], allowedHosts: [], timeoutMs: 10000, maxResults: 10 },
    code: "export async function run(inputs, context) { return { result: String(inputs.value ?? '') } }",
    revision: 1, sha256: "test-fixture"
  };
  // Synthetic conversations are used only by this isolated screenshot run.
  const sampleChats = [
    { jid: "2348000000001@s.whatsapp.net", name: "Mira", group: false, unreadCount: 2, lastMessage: "That works perfectly. Thanks!", timestamp: Date.now() - 2 * 60_000, fromMe: false },
    { jid: "120363000000001@g.us", name: "Design Team", group: true, unreadCount: 4, lastMessage: "I’ve shared the latest mock-up.", timestamp: Date.now() - 11 * 60_000, fromMe: false },
    { jid: "2348000000002@s.whatsapp.net", name: "Quincy", group: false, unreadCount: 0, lastMessage: "See you tomorrow.", timestamp: Date.now() - 56 * 60_000, fromMe: true },
    { jid: "120363000000002@g.us", name: "Family Group", group: true, unreadCount: 0, lastMessage: "Dinner at 7?", timestamp: Date.now() - 4 * 60 * 60_000, fromMe: false }
  ];
  const sampleMessages = [
    { id: "sample-chat-01", fromMe: false, text: "Hey! Did you get a chance to look at the latest update?", timestamp: Date.now() - 42 * 60_000, status: "read", type: "text", pushName: "Mira" },
    { id: "sample-chat-02", fromMe: true, text: "Yes, I’ve reviewed it. The conversation screen is coming together nicely.", timestamp: Date.now() - 40 * 60_000, status: "read", type: "text" },
    { id: "sample-chat-03", fromMe: false, text: "Great! I especially like how quickly the messages appear.", timestamp: Date.now() - 38 * 60_000, status: "read", type: "text", pushName: "Mira" },
    { id: "sample-chat-04", fromMe: true, text: "I’m checking the mobile layout and message controls too.", timestamp: Date.now() - 35 * 60_000, status: "read", type: "text" },
    { id: "sample-chat-05", fromMe: false, text: "That works perfectly. Thanks!", timestamp: Date.now() - 3 * 60_000, status: "read", type: "text", pushName: "Mira", reactions: [{ emoji: "👍", actor: "You" }, { emoji: "👍", actor: "Quincy" }, { emoji: "❤️", actor: "Mira" }] },
    { id: "sample-chat-06", fromMe: true, text: "Thanks! I’ll keep the next review aligned with this.", timestamp: Date.now() - 2 * 60_000, status: "read", type: "text", quotedMessageId: "sample-chat-05", quotedMessageText: "That works perfectly. Thanks!" },
    { id: "sample-chat-07", fromMe: false, text: "", timestamp: Date.now() - 90_000, status: "read", type: "sticker", mediaAvailable: true, pushName: "Mira", fileName: "reaction.webp" }
  ];
  await page.route("**/aharane/api/**", async route => {
    const path = new URL(route.request().url()).pathname.replace("/aharane/api/", "");
    if (offlineNetwork) { await route.abort('internetdisconnected'); return; }
    let body;
    if (path === "auth/status") body = { ok: true, setupRequired: false };
    else if (path === "status") body = {
      ok: true,
      accounts: {
        private: { connected: false, registered: false, state: pairingRequested ? "pairing" : "not-paired", pairingInProgress: pairingRequested },
        public: { connected: false, registered: false, state: "not-paired" }
      }
    };
    if (path === "status") apiFixtureTrace.push({ path, pairingRequested, body: JSON.parse(JSON.stringify(body)) });
    else if (path === "studio/snapshot") body = { ok: true, uptimeSeconds: 0 };
    else if (path === "owners") body = { ok: true, owners: { privateOwnerNumber: "2348000000001", publicBotNumber: "2348000000002", publicOwnerNumber: "2348000000001" } };
    else if (path === "env") body = { ok: true, env: [] };
    else if (path === "analytics/messages") {
      const today = new Date().toISOString().slice(0, 10);
      const totals = { owner: 0, bot: 0, personal: 0, commands: 0, succeeded: 0, failed: 0, unknownOutbound: 0, received: 0 };
      body = {
        ok: true, timeZone: "UTC", period: "last30", month: today.slice(0, 7), account: "all",
        start: new Date(Date.parse(today) - 29 * 86400000).toISOString(),
        end: new Date(Date.parse(today) + 86400000).toISOString(),
        availableSince: null, availableMonths: [],
        days: [{ date: today, ...totals }], totals,
        provenanceNote: "Synthetic browser fixture; no production activity is represented."
      };
    }
    else if (path === "metrics") body = { ok: true, hourlyMessages: [] };
    else if (path.startsWith("activity")) body = { ok: true, entries: [] };
    else if (path === "update/status") body = {
      ok: true,
      manualEdits: { pending: false, stale: false },
      changedCount: 0
    };
    else if (path === "files/packages") body = { ok: true, packages: [] };
    else if (path.startsWith("files/tree")) body = { ok: true, children: [] };
    else if (path === "visual-commands" && route.request().method() === "GET") body = {
      ok: true, workflows: savedWorkflow ? [savedWorkflow] : [], library: sampleLibrary, customNodes: []
    };
    else if (path === "visual-commands" && route.request().method() === "POST") {
      const payload = route.request().postDataJSON();
      savedWorkflow = { ...payload.workflow, revision: 1 };
      body = { ok: true, workflow: savedWorkflow, validation: { valid: true, errors: [], warnings: [], summary: { nodes: savedWorkflow.nodes.length, connections: savedWorkflow.edges.length, errors: 0, warnings: 0 } } };
    }
    else if (path.startsWith("visual-commands/") && path.endsWith("/test")) body = { ok: true, dryRun: true, result: { ok: true, events: ["trigger evaluated", "dry-run send suppressed"] } };
    else if (path.startsWith("visual-commands/") && route.request().method() === "PUT") {
      const payload = route.request().postDataJSON();
      savedWorkflow = { ...payload.workflow, revision: (savedWorkflow?.revision || 1) + 1 };
      body = { ok: true, workflow: savedWorkflow, validation: { valid: true, errors: [], warnings: [], summary: { nodes: savedWorkflow.nodes.length, connections: savedWorkflow.edges.length, errors: 0, warnings: 0 } } };
    }
    else if (path === "engines") body = { ok: true, engines: [{ ...sampleEngine.manifest, revision: 1 }], executionAvailable: true };
    else if (path === "engines/text_transform") body = { ok: true, engine: sampleEngine, executionAvailable: true };
    else if (path === "engines/text_transform/capabilities") body = { ok: true, revision: 1, capabilities: { contractVersion: 1, permissions: [], neverGranted: ["filesystem", "process", "shell", "whatsapp"], limits: { timeoutMs: 10000 } }, diagnostics: { findings: [] } };
    else if (path === "engines/text_transform/run") body = { ok: true, outcome: "success", outputs: { result: "sample" }, durationMs: 2, networkCalls: 0 };
    else if (path === "accounts/private/pair-code" && route.request().method() === "POST") {
      pairingRequested = true;
      body = { ok: true, pairingCode: "ABCD1234" };
    }
    else if (path === "accounts/private/qr" && route.request().method() === "POST") {
      pairingRequested = true;
      body = { ok: true };
    }
    else if (path === "accounts/private/qr" && route.request().method() === "GET") {
      body = { ok: true, qr: "aharane-pairing-test-qr", state: pairingRequested ? "pairing" : "not-paired", pairingInProgress: pairingRequested, pairingSucceeded: false, pairingError: "" };
    }
    else if (path === "accounts/private/cancel-pairing" && route.request().method() === "POST") {
      pairingRequested = false;
      body = { ok: true };
    }
    else if (path === "chats/private") body = { ok: true, chats: sampleChats, preferences: { pinned: [], muted: [], archived: [] } };
    else if (path.startsWith("chats/private/") && path.includes("/sync")) body = {
      ok: true, messages: sampleMessages, pollUpdates: [],
      deletedMessageIds: [], remoteDeletedMessages: [],
      hasOlder: false, hasNewer: false
    };
    else if (path.startsWith("chats/private/") && path.endsWith("/messages")) body = { ok: true, messages: sampleMessages, hasMore: false, nextBefore: null };
    else if (path.startsWith("chats/private/") && path.includes("/search")) body = { ok: true, results: [] };
    else body = { ok: true };
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(body)
    });
  });

  const browserErrors = [];
  page.on("pageerror", error => browserErrors.push(String(error?.stack || error)));
  page.on("console", message => { if (message.type() === "error") browserErrors.push(message.text()); });
  await page.goto("http://127.0.0.1:4173/aharane/studio/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.body.classList.contains("aharane-authenticated"), null, { timeout: 15000 });
  if (!await page.evaluate(() => typeof window.openWebCommandBuilder === "function")) {
    throw new Error("The Command Studio workspace initializer was not loaded.");
  }
  await page.evaluate(() => document.fonts.ready.then(() => true));
  const navFit = await page.locator("#nav").evaluate(el => ({
    buttons: el.querySelectorAll("button").length,
    clientWidth: el.clientWidth,
    scrollWidth: el.scrollWidth,
    labels: [...el.querySelectorAll("button")].map(button => button.innerText.trim())
  }));
  const expectedTabs = ["Home", "Files", "Chats", "ENV", "More"];
  if (JSON.stringify(navFit.labels) !== JSON.stringify(expectedTabs) ||
      navFit.buttons !== 5 || navFit.scrollWidth > navFit.clientWidth + 1) {
    throw new Error("The native five-tab navigation changed or overflows: " + JSON.stringify(navFit));
  }
  if (navFit.labels[2] !== "Chats") throw new Error("Chats must remain the third navigation item.");
  await delay(500);

  const out = "web-reference-screenshots";
  const fs = await import("node:fs/promises");
  await fs.mkdir(out, { recursive: true });
  const shot = async name => page.screenshot({
    path: out + "/" + name + ".png", fullPage: false, animations: "disabled"
  });
  const navButton = label => page.locator("#nav button").filter({ hasText: label }).first();
  const activateNav = async label => {
    await navButton(label).evaluate(button => button.click());
    await delay(280);
  };

  // Capture the redesigned workspace directly. The Home shortcut itself
  // remains covered by the product end-to-end suite.
  const openBuilderWorkspace = async () => {
    await page.evaluate(() => {
      if (typeof window.openWebCommandBuilder !== "function") {
        throw new Error("The Command Studio workspace initializer was not loaded.");
      }
      window.openWebCommandBuilder();
    });
    await page.waitForSelector("[data-wb-add='trigger.command']", { timeout: 15000 });
  };

  await shot("01-home");
  await openBuilderWorkspace();
  await shot("02-home-command-builder-entry");
  await page.locator("[data-wb-add='trigger.command']").click();
  await page.locator("[data-wb-add='message.sendText']").click();
  await page.locator(".wb-node-card").first().click();
  await shot("03-command-node-configuration");
  await page.locator("[data-wb-cancel-config]").last().click();
  await page.waitForFunction(() => document.querySelectorAll("#wb-wires path").length === 1, null, { timeout: 5000 });
  if (await page.locator("#wb-wires path").count() !== 1) throw new Error("Adding an action did not automatically connect the previous execution output.");
  const wireAlignment = await page.evaluate(() => {
    const svg = document.querySelector("#wb-wires");
    const path = svg?.querySelector("path");
    const cards = [...document.querySelectorAll(".wb-node-card")];
    const sourceCard = cards.find(card => card.innerText.includes("Command trigger"));
    const targetCard = cards.find(card => card.innerText.includes("Send text"));
    const source = sourceCard?.querySelector('[data-wb-socket][data-direction="out"][data-socket="next"]');
    const target = targetCard?.querySelector('[data-wb-socket][data-direction="in"][data-socket="in"]');
    if (!svg || !path || !source || !target) return null;
    const matrix = svg.getScreenCTM();
    if (!matrix) return null;
    const screen = point => {
      const local = svg.createSVGPoint();
      local.x = point.x; local.y = point.y;
      const transformed = local.matrixTransform(matrix);
      return { x: transformed.x, y: transformed.y };
    };
    const start = screen(path.getPointAtLength(0));
    const end = screen(path.getPointAtLength(path.getTotalLength()));
    const a = source.getBoundingClientRect(), b = target.getBoundingClientRect();
    return {
      start: Math.hypot(start.x - (a.left + a.width / 2), start.y - (a.top + a.height / 2)),
      end: Math.hypot(end.x - (b.left + b.width / 2), end.y - (b.top + b.height / 2)),
      sourcePortLabel: source.closest(".wb-port-row")?.innerText || "",
      targetPortLabel: target.closest(".wb-port-row")?.innerText || ""
    };
  });
  if (!wireAlignment || wireAlignment.start > 3 || wireAlignment.end > 3 ||
      !wireAlignment.sourcePortLabel.includes("Next") || !wireAlignment.targetPortLabel.includes("In")) {
    throw new Error("Builder execution wire must terminate at the current Next and In sockets: " + JSON.stringify(wireAlignment));
  }
  const dataSockets = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.wb-node-card')];
    const source = cards.find(card => card.innerText.includes('Command trigger'));
    const target = cards.find(card => card.innerText.includes('Send text'));
    const output = source?.querySelector('[data-wb-socket][data-direction="out"][data-socket="messageText"][data-type="string"]');
    const input = target?.querySelector('[data-wb-socket][data-direction="in"][data-socket="text"][data-type="string"]');
    const visible = element => {
      if (!element) return false;
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
    };
    return {
      outputVisible: visible(output),
      inputVisible: visible(input),
      outputLabel: output?.getAttribute('aria-label') || '',
      inputLabel: input?.getAttribute('aria-label') || ''
    };
  });
  if (!dataSockets.outputVisible || !dataSockets.inputVisible ||
      !dataSockets.outputLabel.includes("Message text") || !dataSockets.inputLabel.includes("Text")) {
    throw new Error("The Builder must expose the typed Message text output and Text input sockets: " + JSON.stringify(dataSockets));
  }
  const dataOut = page.locator('.wb-node-card').filter({ hasText: "Command trigger" }).locator('[data-wb-socket][data-direction="out"][data-socket="messageText"]').first();
  const dataIn = page.locator('.wb-node-card').filter({ hasText: "Send text" }).locator('[data-wb-socket][data-direction="in"][data-socket="text"]').first();
  await dataOut.click();
  await page.waitForFunction(() => document.querySelectorAll(".wb-node-port-list.outputs .wb-socket.pending").length === 1, null, { timeout: 5000 });
  await dataIn.click();
  await delay(250);
  const typedDiagnostics = await page.evaluate(() => ({
    wireCount: document.querySelectorAll("#wb-wires path").length,
    pending: [...document.querySelectorAll(".wb-socket.pending")].map(node => node.getAttribute("aria-label")),
    sockets: [...document.querySelectorAll(".wb-node-card [data-wb-socket]")].map(node => ({node:node.dataset.node,socket:node.dataset.socket,direction:node.dataset.direction,type:node.dataset.type})),
    message: document.querySelector(".wb-inline-message")?.innerText || ""
  }));
  if (typedDiagnostics.wireCount !== 2 || typedDiagnostics.pending.length !== 0 ||
      !typedDiagnostics.sockets.some(socket => socket.socket === "messageText" && socket.direction === "out" && socket.type === "string") ||
      !typedDiagnostics.sockets.some(socket => socket.socket === "text" && socket.direction === "in" && socket.type === "string")) {
    throw new Error("The typed Message text → Text connection was not created in the Builder: " + JSON.stringify(typedDiagnostics));
  }
  const libraryText = await page.locator(".wb-library-panel").innerText();
  if (libraryText.includes("Library snapshot") || libraryText.includes("sha256-")) throw new Error("Internal Library snapshot metadata is visible in the normal Builder UI.");
  if (await page.locator("#pill").isVisible()) throw new Error("The bot status pill should be hidden outside Home.");
  if (await page.locator(".wb-inline-message.error").count()) throw new Error("Builder displayed an error while automatically connecting nodes.");
  const splitter = page.locator("[data-wb-resize]");
  const splitterBox = await splitter.boundingBox();
  if (!splitterBox) throw new Error("The Builder canvas/library resize handle is not visible.");
  const beforeCanvasHeight = await page.locator(".wb-canvas-section").evaluate(el => el.getBoundingClientRect().height);
  await page.mouse.move(splitterBox.x + splitterBox.width / 2, splitterBox.y + splitterBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(splitterBox.x + splitterBox.width / 2, splitterBox.y + splitterBox.height / 2 + 42, { steps: 6 });
  await page.mouse.up();
  const afterCanvasHeight = await page.locator(".wb-canvas-section").evaluate(el => el.getBoundingClientRect().height);
  if (Math.abs(afterCanvasHeight - beforeCanvasHeight) < 20) {
    throw new Error("Dragging the Builder divider did not resize the canvas.");
  }
  await page.locator("[data-wb-fit]").click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot("04-command-canvas-connected-nodes");
  await page.locator("[data-wb-category='Engine']").click();
  await page.locator("[data-wb-add='engine.text_transform']").click();
  const pinnedLabel = await page.locator(".wb-node-card").last().locator(".wb-node-code").innerText();
  if (!pinnedLabel.includes("v1")) throw new Error("New Engine node did not pin the Engine version.");
  await page.locator(".wb-node-card").last().click();
  await page.locator("[data-wb-config-field='value']").fill("a sample value");
  await page.locator("[data-wb-apply-config]").click();
  await page.waitForFunction(() => document.querySelectorAll("#wb-wires path").length === 3, null, { timeout: 5000 });
  await shot("14-engine-node-added-to-builder");
  await page.locator(".wb-top-actions [data-wb-manage-engines]").click();
  await page.waitForSelector("[data-engine-open='text_transform']", { timeout: 15000 });
  await shot("05-engine-library-from-builder");
  await page.locator("[data-engine-open='text_transform']").click();
  await page.waitForSelector("[data-engine-run]");
  await shot("06-engine-details");
  await page.locator("[data-engine-run]").click();
  await delay(150);
  await shot("07-engine-safe-test");
  await page.locator("[data-engine-back]").click();
  await delay(150);
  await page.locator("[data-wb-back]").click();
  await delay(150);
  await activateNav("Files");
  await page.locator("[data-open-engine-library]").click();
  await page.waitForSelector("[data-engine-open='text_transform']");
  await shot("08-files-virtual-engines-folder");
  await page.locator("[data-engine-open='text_transform']").click();
  await page.locator("[data-engine-edit]").click();
  await shot("09-engine-editor");
  await page.locator("[data-engine-back]").click();

  await activateNav("Home");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openBuilderWorkspace();
  if (!await page.locator("[data-wb-category='All'].active").count()) throw new Error("A fresh Builder entry must reset the node filter to All.");
  await page.locator("[data-wb-add='trigger.command']").click();
  await page.locator("[data-wb-add='message.sendText']").click();
  await page.waitForSelector(".wb-node-card");
  await page.locator("[data-wb-fit]").click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot("10-desktop-command-canvas");
  await page.locator(".wb-node-card").first().click();
  await shot("11-desktop-node-configuration");
  await page.locator("[data-wb-cancel-config]").last().click();
  await page.locator(".wb-top-actions [data-wb-manage-engines]").click();
  await page.locator("[data-engine-open='text_transform']").click();
  await shot("12-desktop-engine-details");
  await page.locator("[data-engine-edit]").click();
  await shot("13-desktop-engine-editor");

  // Capture the production Chat UI with isolated, clearly synthetic API fixtures.
  await page.locator("[data-engine-back]").click();
  await page.locator("[data-wb-back]").click();
  await page.setViewportSize({ width: 412, height: 915 });
  await activateNav("Chats");
  await page.waitForSelector(".chat-row-wrap", { timeout: 15000 });
  await delay(250);
  await shot("15-chat-list-mobile");
  const overflowButton = page.locator("#inbox-tools");
  const visibilityButton = page.locator("#chat-visibility");
  if (await overflowButton.count() !== 1 || await visibilityButton.count() !== 1) {
    throw new Error("The chat list must expose one Inbox tools control and one separate chat-visibility control.");
  }
  await overflowButton.click();
  await page.waitForSelector("#sheet #inbox-starred");
  for (const selector of ["#inbox-outbox", "#inbox-starred", "#inbox-appearance"]) {
    if (await page.locator("#sheet " + selector).count() !== 1) {
      throw new Error("Inbox tools must expose exactly one " + selector + " action.");
    }
  }
  await shot("23-chat-list-overflow-mobile");
  await page.locator("#sheet button").filter({ hasText: "Close" }).click();
  await page.locator(".chat-row-wrap .row").first().click();
  await page.waitForSelector("#chat.open #msgs .b", { timeout: 15000 });
  await delay(250);
  await shot("16-chat-conversation-mobile");
  await page.waitForFunction(() => !document.querySelector("#chat-sync-state.chat-loading-state"), null, { timeout: 15000 });
  await page.locator('#msgs .b[data-i="4"]').evaluate(element => { element.dataset.instantReopenProbe = "preserved"; });
  await page.locator("#cb").click();
  await page.waitForSelector(".chat-row-wrap", { timeout: 10000 });
  await page.locator(".chat-row-wrap .row").first().click();
  await page.waitForFunction(() => document.querySelector('#msgs .b[data-i="4"]')?.dataset.instantReopenProbe === "preserved", null, { timeout: 5000 });
  await shot("24-chat-instant-reopen-mobile");
  const mobileTarget = page.locator('#msgs .b[data-i="4"]');
  const mobileTargetBox = await mobileTarget.boundingBox();
  if (!mobileTargetBox) throw new Error("The sample message for the reaction picker is not visible.");
  await page.mouse.move(mobileTargetBox.x + mobileTargetBox.width / 2, mobileTargetBox.y + mobileTargetBox.height / 2);
  await page.mouse.down();
  await delay(650);
  await page.mouse.up();
  await page.waitForSelector("#chat-message-pop .message-emoji-row [data-message-emoji]", { timeout: 5000 });
  if (await page.locator("#chat-message-pop .message-emoji-row [data-message-emoji]").count() < 6) {
    throw new Error("The message menu should expose the supported quick-reaction choices.");
  }
  await shot("20-chat-reaction-picker-mobile");
  const replyStartX = mobileTargetBox.x + Math.min(24, mobileTargetBox.width / 3);
  const replyStartY = mobileTargetBox.y + mobileTargetBox.height / 2;
  if (replyStartX + 90 > 412) throw new Error("The sample message bubble is too narrow for the swipe-to-reply gesture.");
  await page.mouse.move(replyStartX, replyStartY);
  await page.mouse.down();
  await page.mouse.move(replyStartX + 90, replyStartY, { steps: 8 });
  await page.mouse.up();
  await page.waitForSelector("#rpb.on", { timeout: 5000 });
  await delay(120);
  await shot("21-chat-reply-composer-mobile");
  const incomingSticker = page.locator('#msgs .b[data-message-id="sample-chat-07"]');
  await incomingSticker.waitFor({ state: "visible" });
  const stickerLoad = incomingSticker.locator("[data-download]");
  if (await stickerLoad.count() !== 1 || (await stickerLoad.innerText()).trim() !== "Load sticker") {
    throw new Error("Incoming stickers with available media must expose one Load sticker action.");
  }
  await shot("26-incoming-sticker-load-mobile");
  await page.locator("#chat-search-toggle").click();
  await shot("17-chat-conversation-search-mobile");
  await page.locator("#chat-search-close").click();

  await page.locator("#cb").click();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await delay(200);
  await shot("18-chat-list-desktop");
  await page.locator(".chat-row-wrap .row").first().click();
  await page.waitForSelector("#chat.open #msgs .b", { timeout: 15000 });
  await delay(200);
  await shot("19-chat-conversation-desktop");
  await page.locator("#cb").click();
  await page.setViewportSize({ width: 412, height: 915 });
  await activateNav("Chats");
  await page.waitForSelector(".chat-row-wrap", { timeout: 10000 });
  await page.locator("#inbox-tools").click();
  await page.locator("#sheet #inbox-appearance").click();
  await page.waitForSelector("#sheet.appearance-sheet .appearance-sheet-body");
  if (await page.locator("#scrim.open").count() !== 1) throw new Error("Chat Appearance must open the current appearance sheet.");
  await shot("27-chat-appearance-sheet-mobile");
  await page.locator("#sheet [data-app-action='cancel']").click();

  // Native flow: Home account row -> its dedicated pairing page -> Back to Home.
  pairingRequested = false;
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.body.classList.contains("aharane-authenticated"), null, { timeout: 15000 });
  await activateNav("Chats");
  await page.waitForSelector(".chat-row-wrap", { timeout: 15000 });
  if (await page.locator("#view [data-pair-account]").count() !== 0) {
    throw new Error("Chats must not contain a WhatsApp pairing shortcut; pairing belongs to Home.");
  }
  await activateNav("Home");
  await page.waitForSelector("#view h1", { timeout: 10000 });
  try {
    await page.waitForSelector("#view [data-pair-account='private']", { timeout: 10000 });
  } catch (error) {
    const diagnostics = {
      viewText: await page.locator("#view").innerText().catch(() => "unavailable"),
      viewHtml: await page.locator("#view").innerHTML().catch(() => "missing #view"),
      navLabels: await page.locator("#nav button").allTextContents().catch(() => []),
      navDisplay: await page.locator(".nav").evaluate(el => getComputedStyle(el).display).catch(() => "missing .nav"),
      statusFixture: apiFixtureTrace,
      browserErrors
    };
    console.error("Home did not render the expected Private link action:", JSON.stringify(diagnostics));
    throw error;
  }
  await page.locator("#view [data-pair-account='private']").click();
  await page.waitForFunction(() => (document.querySelector("#view h1")?.textContent || "").trim() === "Link Private account", null, { timeout: 10000 });
  if (await page.locator(".nav").evaluate(el => getComputedStyle(el).display) !== "none") {
    throw new Error("Home-launched pairing should open as a full-screen page without bottom navigation.");
  }
  if (await page.locator("#view h1").innerText() !== "Link Private account") {
    throw new Error("The Private pairing page did not open from its Home account row.");
  }
  await page.locator("#prod-pair-code").click();
  await page.waitForSelector("#view .pin b", { timeout: 10000 });
  if ((await page.locator("#view .pin b").innerText()).trim() !== "ABCD1234") {
    throw new Error("The pairing-code response was not displayed in the code panel.");
  }
  await shot("29-whatsapp-pairing-code-mobile");
  await page.locator('[data-pm="qr"]').click();
  await page.locator("#prod-qr-request").click();
  await page.waitForSelector("#prod-qr-panel svg", { timeout: 10000 });
  await shot("30-whatsapp-pairing-qr-mobile");
  await page.locator("#prod-pair-back").click();
  await page.waitForFunction(() => {
    const nav = document.querySelector(".nav");
    return Boolean(nav) && getComputedStyle(nav).display !== "none";
  }, null, { timeout: 10000 });
  await activateNav("Home");
  await page.locator("#view [data-pair-account='public']").click();
  await page.waitForFunction(() => (document.querySelector("#view h1")?.textContent || "").trim() === "Link Public account", null, { timeout: 10000 });
  const publicNumber = await page.locator("#view .card .d").filter({ hasText: "Public bot WhatsApp number" }).innerText();
  if (!publicNumber.includes("+2348000000002")) {
    throw new Error("The Public pairing page did not use its own saved WhatsApp number.");
  }
  await shot("31-whatsapp-public-pairing-mobile");
  await page.locator("#prod-pair-back").click();
  await page.waitForFunction(() => {
    const nav = document.querySelector(".nav");
    return Boolean(nav) && getComputedStyle(nav).display !== "none";
  }, null, { timeout: 10000 });
  await activateNav("Home");
  pairingRequested = false;
  await page.setViewportSize({ width: 1440, height: 1000 });
  await activateNav("Chats");
  await page.locator(".chat-row-wrap .row").first().click();
  await page.waitForSelector("#chat.open #msgs .b", { timeout: 15000 });
  const desktopTarget = page.locator('#msgs .b[data-i="5"]');
  const desktopTargetBox = await desktopTarget.boundingBox();
  if (!desktopTargetBox) throw new Error("The desktop sample reply is not visible.");
  await page.mouse.move(desktopTargetBox.x + desktopTargetBox.width / 2, desktopTargetBox.y + desktopTargetBox.height / 2);
  await page.mouse.down();
  await delay(650);
  await page.mouse.up();
  await page.waitForSelector("#chat-message-pop .message-emoji-row [data-message-emoji]", { timeout: 5000 });
  if (await page.locator("#chat-message-pop .message-emoji-row [data-message-emoji]").count() < 6) {
    throw new Error("The message menu should expose the supported quick-reaction choices.");
  }
  await shot("22-chat-reaction-picker-desktop");
  // Verify that the combined Node + Engine catalogue survives a browser restart
  // with the network unavailable. The service worker supplies the app shell and
  // IndexedDB supplies the last verified catalogue; no synthetic API data is used.
  await page.evaluate(async () => { if (navigator.serviceWorker) await navigator.serviceWorker.ready; });
  offlineNetwork = true;
  await context.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.body.classList.contains("aharane-authenticated"), null, { timeout: 15000 });
  await activateNav("Chats");
  await page.waitForSelector(".chat-row-wrap", { timeout: 10000 });
  await page.locator(".chat-row-wrap .row").first().click();
  await page.waitForSelector("#chat.open #msgs .b", { timeout: 10000 });
  await page.waitForFunction(() => document.querySelector("#msgs")?.innerText.includes("Did you get a chance to look at the latest update"));
  await shot("28-offline-chat-cache-after-restart");
  await page.locator("#cb").click();
  await activateNav("Files");
  if (!await page.locator("#view").isVisible() || await page.locator("#nav button").count() !== 5) {
    throw new Error("The PWA app shell and five-tab navigation should remain available after an offline restart.");
  }
  await shot("23-offline-files-shell-after-restart");
  console.log("Captured offline PWA shell and encrypted chat cache; Engine / Node Library local caching remains inactive.");
} finally {
  if (browser) await browser.close();
  try { process.kill(-server.pid, "SIGTERM"); } catch {}
}
