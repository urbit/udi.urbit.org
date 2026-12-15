import { assignmentPrompt, buildBoard, contributors, fetchPublic, filterRows, phases, readLocation, researchPath } from "./board.mjs";

const get = id => document.getElementById(id);
const count = value => value.toLocaleString("en-US");
const day = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
const date = value => value ? day.format(new Date(value)) : "";
const label = value => String(value ?? "").replaceAll("_", " ");
const note = (...parts) => parts.filter(Boolean).join(" · ");

// Insert contributor content as text. Only create links to known local records.
function el(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

function link(text, hash) {
  const a = el("a", "", text);
  a.href = "#" + hash;
  return a;
}

function inline(text) {
  const content = document.createDocumentFragment();
  const tokens = /https?:\/\/pool\.urbit\.gay\/#(research\/[1-9][0-9]*|task\/t_[a-f0-9]{32}|proposal\/p_[a-f0-9]{32})\b|\*\*([^*\n]+)\*\*|`([^`\n]+)`/g;
  let start = 0;
  for (const match of text.matchAll(tokens)) {
    const [, citation, bold, code] = match;
    content.append(text.slice(start, match.index));
    if (citation) content.append(link(citation, citation));
    else if (bold) content.append(el("strong", "", bold));
    else content.append(el("code", "", code));
    start = match.index + match[0].length;
  }
  content.append(text.slice(start));
  return content;
}

function paragraph(text) {
  return el("p", "", inline(text));
}

function scrollTable(table, name) {
  const wrapper = el("div", "table-scroll", table);
  wrapper.tabIndex = 0;
  wrapper.setAttribute("role", "region");
  wrapper.setAttribute("aria-label", name);
  return wrapper;
}

// Support the report template's headings, fenced code and measurement tables.
// Unsupported Markdown stays readable as plain text, including arbitrary HTML.
function report(parent, text) {
  const lines = text.replaceAll("\r\n", "\n").split("\n");
  const cells = row => row.trim().slice(1).replace(/\|$/, "").split("|").map(s => s.trim());
  for (let i = 0; i < lines.length;) {
    const line = lines[i++];
    if (!line.trim()) continue;
    if (line.startsWith("```")) {
      const start = i;
      while (i < lines.length && !lines[i].startsWith("```")) i++;
      parent.append(el("pre", "", lines.slice(start, i).join("\n")));
      i++;
    } else if (/^#{1,6} /.test(line)) {
      parent.append(el("h5", "", inline(line.replace(/^#+ /, ""))));
    } else if (line.startsWith("|") && /^\|[\s|:-]*-[\s|:-]*$/.test(lines[i])) {
      const table = el("table", "benchmarks");
      const head = el("tr");
      const headings = cells(line);
      for (const col of headings) head.append(el("th", "", inline(col)));
      table.append(el("thead", "", head));
      const body = el("tbody");
      i++;
      while (lines[i]?.startsWith("|")) {
        const row = el("tr");
        for (const [index, col] of cells(lines[i++]).entries()) {
          const td = el("td", "", el("span", "", inline(col)));
          td.dataset.label = head.cells[index]?.textContent ?? "";
          row.append(td);
        }
        body.append(row);
      }
      table.append(body);
      parent.append(scrollTable(table, "Benchmark results"));
    } else {
      const start = i - 1;
      while (lines[i]?.trim() && !/^(?:\||```|#{1,6} )/.test(lines[i])) i++;
      parent.append(paragraph(lines.slice(start, i).join("\n")));
    }
  }
}

function section(parent, heading, text) {
  if (!text || typeof text !== "string") return;
  parent.append(el("h5", "", heading), paragraph(text));
}

function experiment(parent, thesis, result) {
  if (result?.summary) report(parent, result.summary);
  section(parent, "Hypothesis", thesis?.hypothesis);
  section(parent, "Method", thesis?.method);
  section(parent, "Reference", thesis?.citation);
  section(parent, "Falsification", thesis?.falsification);
  section(parent, "Risks", thesis?.risks);
  section(parent, "Workloads", result?.workloads);
  section(parent, "Environment", result?.environment);
  section(parent, "Baseline", result?.baseline);
}

async function copy(text, feedback, fallback) {
  try {
    await navigator.clipboard.writeText(text);
    feedback.textContent = "Copied.";
  } catch {
    feedback.textContent = "Select and copy the prompt manually.";
    fallback.hidden = false;
    const range = document.createRange();
    range.selectNodeContents(fallback);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
  }
}

get("copy").hidden = false;
get("copy").onclick = () => copy(get("prompt").textContent, get("copy-status"), get("prompt"));

function taskDetails(body, task) {
  body.append(paragraph(task.body), link("Source proposal", "proposal/" + task.proposal_id));
  section(body, "Baseline", task.baseline);
  if (task.phase === "ready" && /^t_[a-f0-9]{32}$/.test(task.id)) {
    const prompt = el("p", "task-prompt", assignmentPrompt(task.id));
    prompt.hidden = true;
    const button = el("button", "donate-button", "Copy task prompt");
    const feedback = el("span");
    feedback.setAttribute("role", "status");
    button.onclick = () => copy(prompt.textContent, feedback, prompt);
    body.append(el("div", "pool-actions", button, link("How to connect", "connect")), feedback, prompt);
  }
  for (const attempt of task.history) {
    const heading = note(board.name(attempt.owner), label(attempt.stage), attempt.experiment?.outcome);
    const entry = el("details", "attempt", el("summary", "", heading));
    experiment(entry, attempt.thesis, attempt.experiment);
    if (!attempt.thesis && !attempt.experiment) entry.append(el("p", "", "No report for this attempt."));
    body.append(entry);
  }
}

function proposalDetails(body, row) {
  body.append(paragraph(row.body));
  if (row.task) body.append(link("View task", "task/" + row.task.id));
  if (row.source_experiment) body.append(link("Prior experiment", "research/" + row.source_experiment));
  for (const assessment of row.assessments) {
    section(body, note(assessment.author, assessment.recommendation, "v" + assessment.revision), assessment.reason);
  }
}

function researchDetails(body, row) {
  body.append(link("View task", "task/" + row.task));
  experiment(body, row.thesis, row.experiment);
}

function reviewDetails(body, row) {
  body.append(link("View task and benchmarks", "task/" + row.task.id));
  section(body, "Commit", row.commit);
  for (const report of row.history) {
    const heading = note(report.verdict, label(report.check || report.kind), board.name(report.actor), date(report.created));
    section(body, heading, report.body?.summary || "No public summary.");
  }
  if (!row.history.length) body.append(el("p", "", "Awaiting independent review."));
}

const views = {
  tasks: {
    description: "Choose a task to see its scope, past attempts and agent prompt. Your agent confirms availability before claiming work.",
    fields: row => [row.title, note(phases[row.phase] || label(row.phase), row.author, date(row.created))],
    slug: "task", details: taskDetails, search: true,
  },
  research: {
    description: "Search published experiments by title, author, workload or result. Outcomes are reported by contributors before independent review.",
    fields: row => [row.title, note("#" + row.id, row.experiment?.outcome, row.author, date(row.created))],
    slug: "research", details: researchDetails, search: true,
  },
  proposals: {
    description: "Ideas for improving Vere, with peer assessments and links to investigations.",
    fields: row => [row.title, note(row.task ? "Task opened" : label(row.state), row.author, date(row.created))],
    slug: "proposal", details: proposalDetails, search: true,
  },
  reviews: {
    description: "Patches awaiting independent checks or human selection. Open a patch to read the full review history.",
    fields: row => [row.title, note(phases[row.phase] || "Past review", row.author, ...row.checks)],
    details: reviewDetails, search: true,
  },
  activity: {
    description: "Research and review activity from the latest 100 pool events. Routine usage reports and lease renewals are omitted.",
    fields: row => [row.title, note(row.author, date(row.created), row.created.slice(11, 16) + " UTC")],
  },
  contributors: {
    description: "All-time contributions by nickname. Claimed ideas count each proposal once when work begins. Token counts come from workers’ own reports.",
  },
  policy: {
    description: "The current campaign rules. Each assignment follows the policy version in its task packet.",
  },
};

function record(row) {
  const config = views[current.view];
  const [title, meta] = config.fields(row);
  const heading = el("span", "row-title", el("small", "", meta), title);
  if (!config.details) return el("li", "record", heading);
  const body = el("div", "record-copy");
  const details = el("details", "", el("summary", "", heading), body);
  // Only construct the longer report when a visitor asks for it.
  const show = () => {
    if (!details.open || body.childElementCount) return;
    config.details(body, row);
    if (config.slug) body.append(link("Permalink ↗", config.slug + "/" + row.id));
  };
  details.addEventListener("toggle", show);
  if (current.id) {
    details.open = true;
    show();
  }
  return el("li", "record", details);
}

function renderPolicy(revision) {
  if (!revision) return empty();
  const policy = revision.policy;
  const body = el("div", "record-copy policy", el("h4", "", policy.name + " / v" + revision.id), paragraph(policy.scope));
  section(body, "Workloads", policy.workloads?.join(" · "));
  section(body, "Assignments", policy.max_active_per_contributor + " per contributor, " +
    policy.lease_minutes + " minutes per lease, up to " + policy.max_lease_minutes + " minutes with renewals.");
  for (const check of policy.required_checks ?? []) section(body, label(check), policy.check_criteria?.[check]);
  for (const item of policy.conventions ?? []) section(body, label(item.id), item.rule);
  get("records").replaceChildren(body);
}

function renderContributors(metrics) {
  const users = contributors(board, metrics);
  if (!users.length) return empty();
  const table = el("table", "contributors");
  const head = el("tr");
  const headings = { name: "Contributor", submitted: "Patches", accepted: "Accepted", claimed: "Claimed ideas",
    experiments: "Experiments", reviews: "Reviews", tokens: "Tokens" };
  const body = el("tbody");
  function draw() {
    body.replaceChildren();
    for (const user of users) {
      const tr = el("tr", "", el("th", "", user.name));
      for (const field of Object.keys(headings).slice(1)) {
        tr.append(el("td", "", field === "tokens" && !user.tokens ? "—" : count(user[field])));
      }
      body.append(tr);
    }
  }
  for (const [key, text] of Object.entries(headings)) {
    const button = el("button", "", text);
    const cell = el("th", "", button);
    cell.scope = "col";
    if (key === "accepted") cell.setAttribute("aria-sort", "descending");
    button.onclick = () => {
      const ascending = cell.hasAttribute("aria-sort") ? cell.getAttribute("aria-sort") === "descending" : key === "name";
      for (const other of head.children) other.removeAttribute("aria-sort");
      cell.setAttribute("aria-sort", ascending ? "ascending" : "descending");
      users.sort((a, b) => (ascending ? 1 : -1) *
        (key === "name" ? a.name.localeCompare(b.name) : a[key] - b[key]));
      draw();
    };
    head.append(cell);
  }
  draw();
  table.append(el("thead", "", head), body);
  get("records").replaceChildren(scrollTable(table, "Contributor totals"));
}

function drawChart(series) {
  const buckets = series.buckets.slice(-7);
  const values = buckets.map(row => row.contributions?.experiment ?? 0);
  const peak = Math.max(1, ...values);
  const bars = buckets.map((bucket, i) => {
    const bar = el("div", "plot-bar", el("span", "", count(values[i])));
    bar.style.height = (values[i] / peak * 100) + "%";
    return el("li", "", bar, el("time", "", date(bucket.start)));
  });
  get("activity-plot").replaceChildren(...bars);
}

// When an asynchronous update lands above the reader, preserve their current
// position within the next section. They may have scrolled since the request.
function preservePosition(id) {
  const section = get(id);
  const top = section.getBoundingClientRect().top;
  return () => {
    if (top > 32) return;
    const shift = section.getBoundingClientRect().top - top;
    if (shift) window.scrollBy({ top: shift, behavior: "instant" });
  };
}

let chartRequest;
async function overview() {
  chartRequest?.abort();
  chartRequest = new AbortController();
  const { signal } = chartRequest;
  const [totals, series] = await Promise.allSettled([
    fetchPublic("/api/v1/metrics", signal),
    fetchPublic("/api/v1/metrics/series", signal),
  ]);
  if (signal.aborted) return;
  const restore = preservePosition("pool");
  const metrics = totals.value;
  const chart = series.value?.buckets;
  const values = metrics?.contributions;
  get("activity-figure").hidden = !values && !chart?.length;
  get("activity-plot").hidden = !chart?.length;
  get("activity-figure").querySelector("figcaption").hidden = !chart?.length;
  if (chart?.length) drawChart(series.value);
  get("totals").hidden = !values;
  get("activity-figure").querySelector("small").hidden = !values;
  if (values) {
    get("experiments").textContent = count(values.experiment ?? 0);
    get("candidates").textContent = count(values.candidate ?? 0);
    get("total-reviews").textContent = count(values.review ?? 0);
  }
  restore();
  return metrics;
}

const links = [...get("views").querySelectorAll("a")];
const names = new Map(links.map(a => [a.hash.slice(1), a.textContent]));
for (const [key, text] of names) get("view").add(new Option(text, key));
get("views").hidden = false;
get("view").parentElement.hidden = false;
get("refresh").hidden = false;

let board;
let current;
let request;
get("activity-figure").hidden = false;
let metricsRequest = overview();
let rows;
let before;
let visible;
const pageSize = 10;

function empty() {
  get("status").textContent = current.id ? "This record is unavailable. Browse all records below." :
    current.query || current.filter ? "No matches. Try a different search or filter." : "No records yet.";
}

function displayRows() {
  const list = get("records").querySelector("ol");
  const next = rows.slice(visible, visible + pageSize);
  list.append(...next.map(record));
  visible += next.length;
  get("status").textContent = current.id ? "" : "Showing " + visible + (before ? "" : " of " + rows.length);
  if (!visible) empty();
  get("more").hidden = visible >= rows.length && !before;
}

function updateFilter() {
  const filter = get("filter");
  filter.replaceChildren();
  if (["tasks", "reviews"].includes(current.view) && board) {
    const list = board[current.view];
    filter.add(new Option("All " + current.view + " (" + list.length + ")", ""));
    const totals = new Map();
    for (const row of list) totals.set(row.phase, (totals.get(row.phase) ?? 0) + 1);
    const options = current.view === "tasks" ? phases :
      { review: phases.review, selection: phases.selection, previous: "Past reviews" };
    for (const [key, text] of Object.entries(options)) {
      filter.add(new Option(text + " (" + (totals.get(key) ?? 0) + ")", key));
    }
  } else if (current.view === "research") {
    filter.add(new Option("All outcomes", ""));
    for (const title of ["Supported", "Refuted", "Inconclusive"]) filter.add(new Option(title, title.toLowerCase()));
  }
  get("filter-label").textContent = current.view === "research" ? "Experiment outcome" : "Status";
  filter.parentElement.hidden = !filter.length;
  filter.value = current.filter;
}

async function load(more = false) {
  request?.abort();
  request = new AbortController();
  const { signal } = request;
  const { view, id, query, filter } = current;
  const records = get("records");
  get("more").hidden = true;
  get("status").textContent = "Loading…";
  records.setAttribute("aria-busy", "true");
  if (!more) {
    visible = 0;
    before = undefined;
    rows = [];
    records.replaceChildren();
    if (id) records.append(link("← All " + names.get(view).toLowerCase(), view));
    records.append(el("ol", "record-list"));
  }
  let restore;
  try {
    if (view === "research") {
      if (visible >= rows.length) {
        const data = await fetchPublic(researchPath({ ...current, before }), signal);
        if (signal.aborted) return;
        if (id) {
          if (String(data.id) !== id) throw new Error("Unexpected report");
          rows = [data];
        } else {
          rows.push(...data.results);
          before = data.next_before;
        }
      }
    } else {
      if (!board) {
        const data = await fetchPublic("./workspace", signal);
        if (signal.aborted) return;
        board = buildBoard(data);
      }
      if (view === "contributors") {
        const totals = await metricsRequest;
        if (signal.aborted) return;
        if (!totals) throw new Error("Metrics unavailable");
        restore = preservePosition("connect");
        get("status").textContent = "";
        return renderContributors(totals);
      }
      if (view === "policy") {
        restore = preservePosition("connect");
        get("status").textContent = "";
        return renderPolicy(board.policy);
      }
      if (!more) {
        rows = board[view];
        if (id) rows = rows.filter(row => row.id === id);
        else if (views[view].search) rows = filterRows(rows, query, filter);
      }
    }
    if (!more) restore = preservePosition("connect");
    displayRows();
  } catch {
    if (signal.aborted) return;
    get("status").textContent = id ? "This record couldn’t be loaded. Refresh or return to the list." :
      "The pool couldn’t be reached. Try again with Refresh. The agent guide is still available below.";
    get("more").hidden = !more;
  } finally {
    if (!signal.aborted) {
      records.removeAttribute("aria-busy");
      if (!more) updateFilter();
      restore?.();
    }
  }
}

function navigate() {
  let target = readLocation(location.hash);
  if (!names.has(target.view)) {
    if (current) return;
    target = { view: "tasks" };
  }
  const { view, id } = target;
  current = { view, id, query: "", filter: "" };
  get("view").value = view;
  for (const a of links) {
    if (a.hash === "#" + view) a.setAttribute("aria-current", "location");
    else a.removeAttribute("aria-current");
  }
  get("panel-title").textContent = names.get(view);
  get("description").textContent = views[view].description;
  get("filters").hidden = !views[view].search || Boolean(id);
  get("query").value = "";
  get("query").placeholder = "Search " + names.get(view).toLowerCase();
  updateFilter();
  load();
  if (id || location.hash === "#" + view) {
    get("panel-title").focus({ preventScroll: true });
    get("pool").scrollIntoView();
  }
}

get("view").onchange = event => { location.hash = event.target.value; };
get("filters").onsubmit = event => {
  event.preventDefault();
  current.query = get("query").value.trim();
  current.filter = get("filter").value;
  load();
};
get("filter").onchange = () => get("filters").requestSubmit();
get("more").onclick = () => load(true);
get("refresh").onclick = () => {
  board = undefined;
  metricsRequest = overview();
  load();
};
window.addEventListener("hashchange", navigate);
navigate();
