import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const config = JSON.parse(await readFile(new URL("../vercel.json", import.meta.url)));
const base = "https://pool.urbit.gay";
const pool = "/contribute/verepool";

// Inspect the ordered routes as a contract, without a network, deploy or real tokens.
function resolve(path, method = "GET") {
  let transforms = [];
  for (const rule of config.routes) {
    const regex = new RegExp(rule.src);
    if (rule.methods && !rule.methods.includes(method) || !regex.test(path)) continue;
    if (rule.transforms) transforms = rule.transforms;
    if (rule.continue) continue;
    return {
      target: rule.dest && path.replace(regex, rule.dest),
      redirect: rule.status === 308 && path.replace(regex, rule.headers.Location),
      transforms,
    };
  }
  return {};
}

function checkProxy(path, method, target, authenticated) {
  const route = resolve(path, method);
  assert.equal(route.target, base + target, method + " " + path);
  const header = (type, key) => route.transforms.find(t => t.type === type && t.target.key === key);
  assert.equal(header("request.headers", "cookie")?.op, "delete");
  assert.equal(header("request.headers", "x-vercel-protection-bypass")?.op, "delete");
  assert.equal(header("response.headers", "set-cookie")?.op, "delete");
  assert.match(header("response.headers", "content-security-policy")?.args, /sandbox/);
  assert.equal(header("response.headers", "x-content-type-options")?.args, "nosniff");
  if (authenticated) {
    assert.equal(header("request.headers", "authorization"), undefined);
    assert.equal(header("request.headers", "idempotency-key"), undefined);
    assert.match(header("response.headers", "cache-control")?.args, /no-store/);
  } else {
    assert.equal(header("request.headers", "authorization")?.op, "delete");
  }
}

test("Verepool public reads map to the published API, excluding browser sessions", () => {
  for (const path of ["/workspace", "/workspace/research", "/workspace/research/135"]) {
    checkProxy(pool + path, "GET", path, false);
    checkProxy(pool + path + "/", "HEAD", path, false);
  }
  for (const path of [
    "/api/v1/metrics", "/api/v1/metrics/series", "/agent-api.md", "/static/vere-guide.md",
    "/static/report-template.md", "/static/report-usage.py", "/static/check-baseline.sh",
  ]) checkProxy(path, "GET", path, false);
});

test("Verepool agents keep the contract's origin-relative paths and avoid redirects", () => {
  for (const path of [
    "/api/v1/state", "/api/v1/research", "/api/v1/research/123",
    "/api/v1/attempts/a_" + "a".repeat(32) + "/packet", "/api/v1/artifacts/" + "0".repeat(64),
  ]) checkProxy(path, "GET", path, true);
  for (const path of ["/api/v1/enroll", "/api/v1/commands", "/api/v1/artifacts", "/api/v1/agents"]) {
    checkProxy(path, "POST", path, true);
    checkProxy(path + "/", "POST", path, true);
  }
  for (const method of ["GET", "POST", "DELETE"]) checkProxy("/mcp", method, "/mcp", true);
  assert.equal(resolve("/join.txt").target, pool + "/join.txt");
});

test("the proxy never exposes arbitrary destinations, web pages, scripts or unsupported methods", () => {
  for (const [path, method] of [
    ["/"], ["/login", "POST"], ["/logout", "POST"], ["/overview"], ["/workspace"],
    [pool + "/login"], [pool + "/workspace/research/-5"], [pool + "/workspace/research/1/edit"],
    [pool + "/workspace", "POST"], [pool + "/workspace/https://other.example"], ["/static/app.js"],
    ["/static/../login"], ["/static/unknown.md"], ["/api/v1/unknown"], ["/api/v1/commands", "GET"],
    ["/api/v1/metrics", "POST"], ["/api/v1/enroll", "DELETE"], ["/api/v1/artifacts/abc"],
    ["/api/v1/state%2f../login"], ["/api/v1/attempts/a_invalid/packet"], ["/mcp", "PATCH"],
    ["/api/v1/agents/unlisted", "POST"], ["/api/v1/research/1.5"], ["/api/v1/state/extra"],
  ]) assert.equal(resolve(path, method).target, undefined, path);
});

test("regular UDI page and asset canonicalization survives Vercel route ordering", () => {
  assert.equal(config.trailingSlash, undefined, "global slash redirects would preempt agent POST requests");
  for (const path of ["/reports", "/donate", "/tax-planner", "/contribute", pool, "/methodology"]) {
    assert.equal(resolve(path).redirect, path + "/");
    assert.equal(resolve(path + "/").redirect, undefined);
  }
  assert.equal(resolve("/.well-known/example").redirect, false);
  assert.equal(resolve("/styles.css/").redirect, "/styles.css");
  assert.equal(resolve(pool + "/pool.mjs").target, undefined);
});
