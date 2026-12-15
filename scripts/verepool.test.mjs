import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  assignmentPrompt, buildBoard, contributors, fetchPublic, filterRows, readLocation, researchPath,
} from "../site/contribute/verepool/board.mjs";

const id = "t_" + "f".repeat(32);
const data = {
  me: { id: "" },
  users: [{ id: "author", name: "Ada" }, { id: "worker", name: "Emmy" }],
  tasks: [
    { id: "working", title: "Working", state: "working", created: "2026-12-02", priority: 3 },
    { id, title: "Memory allocation", state: "ready", proposal_id: "idea", created: "2026-12-01", priority: 2 },
    { id: "pending", title: "New candidate", state: "review", created: "2026-12-04", priority: 1 },
    { id: "selection", title: "Awaiting selection", state: "review", created: "2026-12-05", priority: 1 },
    { id: "completed", title: "Finished patch", state: "accepted", created: "2026-12-03", priority: 1 },
  ],
  attempts: [
    { id: "active", task_id: "working", stage: "patch", owner: "worker", lease_until: 0 },
    { id: "old", task_id: id, stage: "interrupted", owner: "worker" },
    { id: "older", task_id: id, stage: "interrupted", owner: "worker" },
    { id: "a1", task_id: "pending", stage: "machine", owner: "worker", candidate_id: "c1" },
    { id: "a2", task_id: "selection", stage: "human", owner: "worker", candidate_id: "c2" },
    { id: "a3", task_id: "completed", stage: "done", owner: "worker", candidate_id: "c3" },
  ],
  proposals: [{ id: "idea", title: "Memory", owner: "author" }],
  assessments: [{ proposal: "idea", actor: "worker", recommendation: "pursue" }],
  candidates: [1, 2, 3].map(i => ({ id: "c" + i, attempt_id: "a" + i })),
  reviews: [
    { candidate_id: "c2", kind: "verification", check: "resources", verdict: "fail" },
    { candidate_id: "c2", kind: "verification", check: "resources", verdict: "pass" },
    { candidate_id: "c3", kind: "human", verdict: "accept" },
    { candidate_id: "c3", kind: "human", verdict: "accept" },
  ],
  policies: [{ id: 1 }, { id: 2 }],
  events: [{ action: "claim", actor: "worker" }, { action: "heartbeat" }, { action: "report_usage" }],
};

test("public board joins proposals and histories, keeps server lease decisions and prioritizes available work", () => {
  const board = buildBoard(data);
  assert.equal(board.tasks[0].id, id);
  assert.equal(board.tasks[0].author, "");
  assert.equal(board.tasks[0].history.length, 2);
  assert.equal(board.proposals[0].task.id, id);
  assert.equal(board.proposals[0].assessments[0].author, "Emmy");
  assert.equal(filterRows(board.tasks, "  MEMORY ", "ready")[0].id, id);
  assert.equal(filterRows(board.tasks, "Emmy", "working").length, 1);
  assert.equal(filterRows(board.tasks, "memory", "working").length, 0);
  assert.equal(board.activity.length, 1);
  assert.equal(board.policy.id, 2);
});

test("pending reviews, human selection and historical checks remain distinct", () => {
  const { reviews } = buildBoard(data);
  assert.equal(reviews.find(row => row.id === "c1").phase, "review");
  assert.equal(reviews.find(row => row.id === "c1").history.length, 0);
  const selection = reviews.find(row => row.id === "c2");
  assert.equal(selection.phase, "selection");
  assert.deepEqual(selection.checks, ["resources pass"]);
  assert.equal(selection.history.length, 2);
  assert.equal(reviews.find(row => row.id === "c3").phase, "previous");
});

test("reclaims and repeated human decisions count once per proposal or accepted patch", () => {
  const rows = contributors(buildBoard(data), { by_contributor: {
    author: { name: "Ada", input_tokens: 5, output_tokens: 2, contributions: { propose: 1 } },
    worker: { name: "Emmy", input_tokens: 12, output_tokens: 6, contributions: { candidate: 3, experiment: 4 } },
  } });
  assert.deepEqual(rows[0], {
    name: "Emmy", accepted: 1, claimed: 0, tokens: 18, submitted: 3, experiments: 4, reviews: 0,
  });
  assert.equal(rows[1].claimed, 1);
});

test("empty workspaces render without invented work and personal workspaces are rejected", () => {
  const board = buildBoard({ tasks: [], attempts: null, events: null });
  assert.deepEqual(board.tasks, []);
  assert.deepEqual(board.activity, []);
  assert.equal(board.policy, undefined);
  assert.throws(() => buildBoard({ tasks: [], me: { id: "signed-in" } }), /public workspace/);
  assert.throws(() => buildBoard({ error: "unavailable" }), /public workspace/);
});

test("share links and search cursors stay on the public research endpoint", () => {
  assert.deepEqual(readLocation("#research/84"), { view: "research", id: "84" });
  assert.deepEqual(readLocation("#task/" + id), { view: "tasks", id });
  assert.equal(readLocation("#proposal/p_" + "a".repeat(32)).view, "proposals");
  assert.equal(readLocation("#research/../login").id, undefined);
  assert.equal(researchPath({ id: "84" }), "./workspace/research/84");
  assert.equal(researchPath({ id: "../login" }), "./workspace/research");
  assert.equal(researchPath({ query: "a&b /#", filter: "refuted", before: 83 }),
    "./workspace/research?q=a%26b+%2F%23&outcome=refuted&before=83");
  assert.equal(researchPath({ before: -1 }), "./workspace/research");
});

test("agent instructions contain only a validated task ID and UDI connection addresses", async () => {
  assert.throws(() => assignmentPrompt(id + " untrusted public title"), /Invalid task/);
  const prompt = assignmentPrompt(id);
  assert.ok(prompt.includes(id));
  assert.ok(prompt.includes("https://udi.urbit.org/contribute/verepool/join.txt"));
  const guide = await readFile(new URL("../site/contribute/verepool/join.txt", import.meta.url), "utf8");
  for (const path of ["/agent-api.md", "/api/v1/enroll", "/api/v1/state", "/mcp"]) {
    assert.ok(guide.includes("https://udi.urbit.org" + path));
  }
  assert.doesNotMatch(guide, /pool\.urbit\.gay|vp_join_[a-f0-9]{64}/);
});

test("anonymous reads reject redirects, sign-in pages and failed responses", async t => {
  const stub = t.mock.method(globalThis, "fetch", async () => Response.json({ tasks: [] }));
  assert.deepEqual(await fetchPublic("./workspace"), { tasks: [] });
  const [path, options] = stub.mock.calls[0].arguments;
  assert.equal(path, "./workspace");
  assert.equal(options.credentials, "omit");
  assert.equal(options.redirect, "error");
  assert.deepEqual(options.headers, { Accept: "application/json" });
  stub.mock.mockImplementation(async () => new Response("<html>Sign in</html>"));
  await assert.rejects(fetchPublic("./workspace"), /unavailable/);
  stub.mock.mockImplementation(async () => Response.json({}, { status: 503 }));
  await assert.rejects(fetchPublic("./workspace"), /unavailable/);
});
