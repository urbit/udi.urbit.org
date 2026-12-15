import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { verifyDist } from "./verify-dist.mjs";

const STATIC_FILES = new Map([
  ["contribute/verepool/board.mjs", "export const phases = {};"],
  ["contribute/verepool/join.txt", "Verepool / Urbit Development Institute"],
  ["contribute/verepool/pool.css", ".pool-page { color: inherit; }"],
  ["contribute/verepool/pool.mjs", 'import { phases } from "./board.mjs";'],
  ["tax-planner/index.html", '<input id="st2026"><input id="lt2026"><a id="donationLink" href="/donate/#financial">Donate</a><section id="financial"><stripe-buy-button></stripe-buy-button></section><script src="https://js.stripe.com/v3/buy-button.js"></script><script type="module" src="./planner.mjs"></script>'],
  ["tax-planner/planner.css", ".planner-page { color: var(--ink); }"],
  ["tax-planner/model.mjs", 'export const defaults = {};'],
  ["tax-planner/planner.mjs", 'import { defaults } from "./model.mjs";'],
  ["styles.css", "body { color: #3f3f3f; }\n"],
  ["assets/udi-lockup.svg", "<svg></svg>\n"],
  ["assets/udi-mark.svg", "<svg></svg>\n"],
  ["assets/udi-wordmark.svg", "<svg></svg>\n"],
  ["assets/udi.svg", "<svg></svg>\n"],
  ["sections.js", "// Mobile section navigation\n"],
  ["favicon.svg", "<svg></svg>\n"],
  ["robots.txt", "User-agent: *\nAllow: /\n"],
  ["sitemap.xml", "<urlset></urlset>\n"],
  ["assets/fonts/SpaceMono-Regular.ttf", Buffer.from([0, 1, 2, 3])],
  ["assets/fonts/OFL.txt", "SIL Open Font License\n"],
]);

async function write(root, relative, contents) {
  const destination = path.join(root, relative);
  await mkdir(path.dirname(destination), { recursive: true });
  await writeFile(destination, contents);
}

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), "udi-dist-verifier-"));
  t.after(() => rm(root, { recursive: true, force: true }));

  const snapshot = `${JSON.stringify({
    schemaVersion: 1,
    status: "complete",
    generatedAt: "2026-08-13T17:43:22Z",
    coverage: { complete: true },
  }, null, 2)}\n`;
  await write(root, "data/latest.json", snapshot);
  await write(root, "dist/data/latest.json", snapshot);

  for (const [relative, contents] of STATIC_FILES) {
    await write(root, `site/${relative}`, contents);
    await write(root, `dist/${relative}`, contents);
  }

  await write(root, "dist/index.html", `<!doctype html>
<title>Urbit Development Institute</title>
<main>${["about", "mission", "initiatives", "reports", "support", "community-stats"].map(id => `<section id="${id}"></section>`).join("")}</main>
`);
  await write(root, "dist/methodology/index.html", `<!doctype html>
<body class="method-page"><h1>How the numbers are counted.</h1><p>Methodology v1</p></body>
`);
  await write(root, "dist/donate/index.html", `<!doctype html>
<h2>Contributing non-cash donations?</h2><a href="mailto:kenny@urbit.org">Contact us</a>
<h2 id="financial">Support Urbit financially.</h2><stripe-buy-button></stripe-buy-button><a href="/tax-planner/">Planner</a>
`);
  await write(root, "dist/reports/index.html", `<!doctype html>
<h1>Azimuth security audit</h1><a href="https://ustj.urbit.org">Journal</a>
`);
  await write(root, "dist/contribute/index.html", `<!doctype html>
<a href="/contribute/verepool/">Verepool</a>
<section id="how-to"></section><section id="ai-inference"></section><section id="ecosystem-projects"></section><a href="mailto:kenny@urbit.org">Contact</a>
`);
  await write(root, "dist/contribute/verepool/index.html", `<!doctype html>
<link rel="stylesheet" href="./pool.css"><script type="module" src="./pool.mjs"></script>
<section id="pool"></section><section id="connect"><a href="./join.txt">Join</a><a href="/agent-api.md">API</a></section>
`);
  return root;
}

test("verifyDist accepts a complete synchronized artifact", async (t) => {
  const root = await fixture(t);
  const result = await verifyDist(root);
  assert.deepEqual(result, {
    files: 26,
    generatedAt: "2026-08-13T17:43:22Z",
    status: "complete",
  });
});

test("verifyDist rejects unexpected artifact files", async (t) => {
  const root = await fixture(t);
  await write(root, "dist/private.txt", "not public\n");
  await assert.rejects(verifyDist(root), /artifact manifest mismatch/);
});

test("verifyDist rejects copied files that drift from source", async (t) => {
  const root = await fixture(t);
  await write(root, "dist/styles.css", "body { color: red; }\n");
  await assert.rejects(verifyDist(root), /dist\/styles\.css does not match site\/styles\.css/);
});

test("verifyDist rejects unresolved templates", async (t) => {
  const root = await fixture(t);
  await write(root, "dist/index.html", "Urbit Development Institute {{.Snapshot}}\n");
  await assert.rejects(verifyDist(root), /unresolved template syntax/);
});

test("verifyDist rejects incomplete snapshots", async (t) => {
  const root = await fixture(t);
  const snapshot = `${JSON.stringify({
    schemaVersion: 1,
    status: "draft",
    generatedAt: "2026-08-13T17:43:22Z",
    coverage: { complete: false },
  }, null, 2)}\n`;
  await write(root, "data/latest.json", snapshot);
  await write(root, "dist/data/latest.json", snapshot);
  await assert.rejects(verifyDist(root), /not a complete publishable snapshot/);
});

// Deployment must reject both missing calculator assets and stale calculation code.
test("verifyDist requires calculator assets", async (t) => {
  const root = await fixture(t);
  await rm(path.join(root, "dist/tax-planner/model.mjs"));
  await assert.rejects(verifyDist(root), /artifact manifest mismatch/);
});

test("verifyDist rejects stale calculator code", async (t) => {
  const root = await fixture(t);
  await write(root, "dist/tax-planner/model.mjs", "old calculation code");
  await assert.rejects(verifyDist(root), /model.mjs does not match/);
});
