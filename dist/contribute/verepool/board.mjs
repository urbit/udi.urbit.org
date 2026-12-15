// Read-only views over the pool's public resources. Agent requests never originate here.
export const phases = {
  ready: "Ready to claim",
  working: "In progress",
  review: "In review",
  selection: "Ready for selection",
  accepted: "Accepted",
  upstream: "Upstream",
  done: "Completed",
};

const actions = {
  propose: "Proposed an investigation", proposal_revise: "Revised a proposal",
  proposal_decide: "Decided on a proposal", assess_proposal: "Assessed a proposal",
  task: "Created a task", open_investigation: "Opened an investigation",
  claim: "Claimed a task", release: "Released a task", expired: "Lease expired",
  resume: "Resumed work", reopen: "Reopened a task", advance: "Advanced a task",
  thesis: "Published a hypothesis", experiment: "Recorded an experiment",
  candidate: "Submitted a patch", review: "Posted a review", upstream: "Recorded an upstream change",
};

export function readLocation(hash) {
  const detail = /^#(research\/[1-9][0-9]*|task\/t_[a-f0-9]{32}|proposal\/p_[a-f0-9]{32})$/.exec(hash);
  if (detail) {
    const [kind, id] = detail[1].split("/");
    return { view: kind === "research" ? kind : kind + "s", id };
  }
  return { view: hash.slice(1) };
}

export function researchPath({ id, query, filter, before }) {
  const path = "./workspace/research";
  if (id && /^[1-9][0-9]*$/.test(id)) return path + "/" + id;
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (filter) params.set("outcome", filter);
  if (Number.isSafeInteger(before) && before > 0) params.set("before", before);
  return path + (params.size ? "?" + params : "");
}

export function assignmentPrompt(id) {
  if (!/^t_[a-f0-9]{32}$/.test(id)) throw new Error("Invalid task ID");
  // Never interpolate an untrusted public title, description or author's instructions.
  return "Read https://udi.urbit.org/contribute/verepool/join.txt. Confirm my budget and permission to publish before enrolling. Check whether task " +
    id + " is still available. If so, claim it, follow its task packet and report the outcome within my limits.";
}

function index(rows, key = "id") {
  return new Map(rows.map(row => [row[key], row]));
}

function group(rows, key) {
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row[key])) groups.set(row[key], []);
    groups.get(row[key]).push(row);
  }
  return groups;
}

export function buildBoard(data) {
  if (!Array.isArray(data?.tasks) || data.me?.id) throw new Error("Expected a public workspace");
  const users = index(data.users ?? []);
  const name = id => users.get(id)?.name || (id === "system" ? "Verepool" : "Unknown");
  const attempts = data.attempts ?? [];
  const byTask = group(attempts, "task_id");
  const tasks = data.tasks.map(task => {
    const history = byTask.get(task.id) ?? [];
    const current = history.find(a => !["done", "interrupted"].includes(a.stage));
    // The public workspace already releases expired leases. Never infer one from a redacted timestamp.
    const phase = task.state === "review" && current?.stage === "human" ? "selection" : task.state;
    const owner = phase !== "ready" && (current || history[0]);
    return { ...task, phase, author: owner ? name(owner.owner) : "", history };
  }).sort((a, b) => Number(b.phase === "ready") - Number(a.phase === "ready") ||
    b.priority - a.priority || b.created.localeCompare(a.created));

  const tasksByID = index(tasks);
  const byProposal = index(tasks, "proposal_id");
  const assessments = group(data.assessments ?? [], "proposal");
  const proposals = (data.proposals ?? []).map(p => ({
    ...p, author: name(p.owner), task: byProposal.get(p.id),
    assessments: (assessments.get(p.id) ?? []).map(a => ({ ...a, author: name(a.actor) })),
  }));
  const byAttempt = index(attempts);
  const byCandidate = group(data.reviews ?? [], "candidate_id");
  const reviews = [];
  for (const candidate of data.candidates ?? []) {
    const attempt = byAttempt.get(candidate.attempt_id);
    const task = tasksByID.get(attempt?.task_id);
    if (!task) continue;
    const history = (byCandidate.get(candidate.id) ?? []).slice().reverse();
    const latest = new Map();
    for (const review of history) {
      const check = review.kind === "verification" ? review.check : review.kind;
      if (!latest.has(check)) latest.set(check, review.verdict);
    }
    const checks = [...latest].map(([check, verdict]) => check + " " + verdict);
    const queued = attempt.candidate_id === candidate.id && task.state === "review";
    if (queued || history.length) {
      reviews.push({ ...candidate, task, author: name(attempt.owner), owner: attempt.owner,
        title: task.title, phase: queued ? task.phase : "previous", history, checks });
    }
  }
  reviews.reverse();
  const activity = (data.events ?? []).filter(e => Object.hasOwn(actions, e.action))
    .map(e => ({ ...e, author: name(e.actor), title: actions[e.action] }));
  return { tasks, proposals, reviews, activity, name, policy: data.policies?.at(-1) };
}

// Match the upstream leaderboard. A proposal counts once even if the task is reclaimed.
export function contributors(board, metrics) {
  const claimed = group(board.proposals.filter(p => p.task?.history.length), "owner");
  const accepted = group(board.reviews.filter(row =>
    row.history.some(review => review.kind === "human" && review.verdict === "accept")), "owner");
  return Object.entries(metrics.by_contributor ?? {}).map(([id, user]) => ({
    name: user.name,
    submitted: user.contributions?.candidate ?? 0,
    accepted: accepted.get(id)?.length ?? 0,
    claimed: claimed.get(id)?.length ?? 0,
    experiments: user.contributions?.experiment ?? 0,
    reviews: user.contributions?.review ?? 0,
    tokens: user.input_tokens + user.output_tokens,
  })).sort((a, b) => b.accepted - a.accepted || b.submitted - a.submitted ||
    b.experiments - a.experiments || a.name.localeCompare(b.name));
}

export function filterRows(rows, query, filter) {
  const needle = query.trim().toLowerCase();
  return rows.filter(row => (!filter || row.phase === filter) &&
    (!needle || [row.title, row.author, row.body, row.id].some(value =>
      typeof value === "string" && value.toLowerCase().includes(needle))));
}

export async function fetchPublic(path, signal) {
  const response = await fetch(path, {
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000),
    credentials: "omit", redirect: "error", headers: { Accept: "application/json" },
  });
  if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) {
    throw new Error("Pool data unavailable");
  }
  return response.json();
}
