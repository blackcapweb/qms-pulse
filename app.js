// QMS Pulse — live view of QMS Testnet 2 difficulty, block time and reward split.
// Data: public Blockscout API at testnet.qmsscan.io (CORS-enabled). No backend.

const API = "https://testnet.qmsscan.io/api/v2";
const TARGET_BLOCK_TIME = 10; // seconds, per QMS docs
const WEI = 1e18;
const AUTO_REFRESH_MS = 60_000;

const $ = (id) => document.getElementById(id);
const fmt = (n, d = 2) => Number(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const short = (a) => (a ? a.slice(0, 6) + "…" + a.slice(-4) : "—");
const toQms = (wei) => Number(BigInt(wei || "0")) / WEI;

let loading = false;
let lastLoad = 0; // when the last load started, in ms

// ---------- data ----------

async function getJson(url) {
  const res = await fetch(url, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  return res.json();
}

// Fetch blocks page by page until we have `count` finalized blocks with reward data.
async function fetchFinalizedBlocks(count) {
  const out = [];
  let params = "type=block";
  for (let page = 0; page < 20 && out.length < count + 1; page++) {
    const data = await getJson(`${API}/blocks?${params}`);
    for (const b of data.items) {
      if (b.finality === "finalized" && b.reward_breakdown) out.push(b);
    }
    if (!data.next_page_params) break;
    params = "type=block&" + new URLSearchParams(data.next_page_params).toString();
  }
  // oldest -> newest; keep one extra at the start so the first block has a "previous"
  return out.slice(0, count + 1).reverse();
}

function shape(raw) {
  return raw.map((b, i) => {
    const prev = raw[i - 1];
    const t = Date.parse(b.timestamp) / 1000;
    const rb = b.reward_breakdown;
    return {
      height: b.height,
      time: t,
      blockTime: prev ? t - Date.parse(prev.timestamp) / 1000 : null,
      difficulty: Number(b.difficulty),
      miner: b.miner?.hash || "",
      tx: b.transactions_count,
      minerReward: toQms(rb.miner),
      proofReward: toQms(rb.finalization_proof),
      burnt: toQms(rb.burnt),
      finalizerPaid: toQms(rb.finalization),
      feeBurn: toQms(b.burnt_fees),
    };
  }).slice(1); // drop the helper block
}

// ---------- charts (dependency-free SVG) ----------

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

function niceRange(min, max, padRatio = 0.08) {
  if (min === max) { min -= 1; max += 1; }
  const pad = (max - min) * padRatio;
  return [min - pad, max + pad];
}

function makeFrame(container, yMin, yMax, yFmt) {
  container.innerHTML = "";
  const W = container.clientWidth || 800, H = container.clientHeight || 220;
  const m = { l: 56, r: 12, t: 8, b: 22 };
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none" });
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const y = (v) => m.t + ih - ((v - yMin) / (yMax - yMin)) * ih;
  const grid = svgEl("g", { class: "grid" });
  const axis = svgEl("g", { class: "axis" });
  for (let i = 0; i <= 4; i++) {
    const v = yMin + ((yMax - yMin) * i) / 4;
    const yy = y(v);
    grid.appendChild(svgEl("line", { x1: m.l, x2: W - m.r, y1: yy, y2: yy }));
    const tx = svgEl("text", { x: m.l - 8, y: yy + 4, "text-anchor": "end" });
    tx.textContent = yFmt(v);
    axis.appendChild(tx);
  }
  svg.append(grid, axis);
  container.appendChild(svg);
  const tip = document.createElement("div");
  tip.className = "tip";
  container.appendChild(tip);
  return { svg, W, H, m, iw, ih, y, tip, axis };
}

function addXLabels(f, rows) {
  const n = rows.length;
  [0, Math.floor(n / 2), n - 1].forEach((i) => {
    const x = f.m.l + (i + 0.5) * (f.iw / n);
    const t = svgEl("text", { x, y: f.H - 4, "text-anchor": i === 0 ? "start" : i === n - 1 ? "end" : "middle" });
    t.textContent = "#" + rows[i].height.toLocaleString("en-US");
    f.axis.appendChild(t);
  });
}

function attachHover(container, f, rows, html) {
  const n = rows.length;
  const overlay = svgEl("rect", { x: f.m.l, y: f.m.t, width: f.iw, height: f.ih, fill: "transparent" });
  f.svg.appendChild(overlay);
  const guide = svgEl("line", { y1: f.m.t, y2: f.m.t + f.ih, stroke: "#55577a", "stroke-dasharray": "3 3", visibility: "hidden" });
  f.svg.appendChild(guide);
  overlay.addEventListener("mousemove", (e) => {
    const rect = container.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * f.W;
    const i = Math.max(0, Math.min(n - 1, Math.floor(((px - f.m.l) / f.iw) * n)));
    const x = f.m.l + (i + 0.5) * (f.iw / n);
    guide.setAttribute("x1", x); guide.setAttribute("x2", x); guide.setAttribute("visibility", "visible");
    f.tip.innerHTML = html(rows[i]);
    f.tip.style.display = "block";
    const left = e.clientX - rect.left + 12;
    f.tip.style.left = Math.min(left, rect.width - f.tip.offsetWidth - 4) + "px";
    f.tip.style.top = "6px";
  });
  overlay.addEventListener("mouseleave", () => { f.tip.style.display = "none"; guide.setAttribute("visibility", "hidden"); });
}

function lineChart(container, rows, key, { color, yFmt, target, tipFmt, floor }) {
  const vals = rows.map((r) => r[key]).filter((v) => v != null);
  let [lo, hi] = niceRange(Math.min(...vals), Math.max(...vals));
  if (target != null) { lo = Math.min(lo, target); hi = Math.max(hi, target); }
  if (floor != null) lo = Math.max(lo, Math.min(floor, ...vals)); // no axis room for impossible values
  const f = makeFrame(container, lo, hi, yFmt);
  const n = rows.length;
  const x = (i) => f.m.l + (i + 0.5) * (f.iw / n);
  if (target != null) {
    f.svg.appendChild(svgEl("line", { x1: f.m.l, x2: f.W - f.m.r, y1: f.y(target), y2: f.y(target), stroke: "var(--target)", "stroke-dasharray": "5 4", "stroke-width": 1 }));
  }
  const d = rows.map((r, i) => (r[key] == null ? "" : `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${f.y(r[key]).toFixed(1)}`)).join("");
  f.svg.appendChild(svgEl("path", { d, fill: "none", stroke: color, "stroke-width": 1.6, "vector-effect": "non-scaling-stroke" }));
  addXLabels(f, rows);
  attachHover(container, f, rows, tipFmt);
}

function stackedBars(container, rows) {
  const totals = rows.map((r) => r.minerReward + r.proofReward + r.burnt);
  const hi = Math.max(...totals) * 1.05;
  const f = makeFrame(container, 0, hi, (v) => fmt(v, 0));
  const n = rows.length;
  const bw = f.iw / n;
  const gap = n > 150 ? 0 : 1;
  rows.forEach((r, i) => {
    let base = 0;
    [["minerReward", "var(--miner)"], ["proofReward", "var(--proof)"], ["burnt", "var(--burnt)"]].forEach(([k, c]) => {
      const v = r[k];
      if (v <= 0) return;
      const y1 = f.y(base + v), y0 = f.y(base);
      f.svg.appendChild(svgEl("rect", { x: f.m.l + i * bw + gap / 2, y: y1, width: Math.max(bw - gap, 0.5), height: y0 - y1, fill: c }));
      base += v;
    });
  });
  addXLabels(f, rows);
  attachHover(container, f, rows, (r) =>
    `<b>#${r.height.toLocaleString("en-US")}</b><br>` +
    `Miner ${fmt(r.minerReward, 4)} QMS<br>` +
    `Proof ${fmt(r.proofReward, 4)} QMS<br>` +
    `Burnt ${fmt(r.burnt, 4)} QMS<br>` +
    `Fee burn ${fmt(r.feeBurn * 1e9, 3)} nQMS (base fee)`);
}

// ---------- panels ----------

function avg(a) { return a.reduce((s, v) => s + v, 0) / (a.length || 1); }

function renderKpis(rows, stats) {
  const last = rows[rows.length - 1];
  const first = rows[0];
  const bt = rows.map((r) => r.blockTime).filter((v) => v != null && v >= 0);
  const avgBt = avg(bt);
  const withProof = rows.filter((r) => r.proofReward > 0).length;
  const diffChange = ((last.difficulty - first.difficulty) / first.difficulty) * 100;
  const rewardChange = last.minerReward - first.minerReward;
  const k = [
    ["Finalized height", "#" + Number(stats.finalized_block_number).toLocaleString("en-US"), `${Number(stats.total_transactions).toLocaleString("en-US")} txs total`],
    ["Difficulty", last.difficulty.toLocaleString("en-US"), `<span class="${diffChange >= 0 ? "up" : "down"}">${diffChange >= 0 ? "+" : ""}${fmt(diffChange, 1)}%</span> over window`],
    ["Avg block time", fmt(avgBt, 1) + " s", `target ${TARGET_BLOCK_TIME} s · <span class="${avgBt <= TARGET_BLOCK_TIME ? "up" : "down"}">${avgBt <= TARGET_BLOCK_TIME ? "on/under" : "over"} target</span>`],
    ["Miner reward (latest)", fmt(last.minerReward, 4) + " QMS", `${fmt(rewardChange, 4)} QMS over window`],
    ["Blocks with proof", `${withProof} / ${rows.length}`, `${fmt((withProof / rows.length) * 100, 0)}% carry a finalization proof`],
    ["Burnt (finalization)", fmt(rows.reduce((s, r) => s + r.burnt, 0), 1) + " QMS", `in ${rows.length} blocks · no staking yet`],
  ];
  $("kpis").innerHTML = k.map(([l, v, n]) => `<div class="kpi"><div class="label">${l}</div><div class="value">${v}</div><div class="note">${n}</div></div>`).join("");
}

function renderMiners(rows) {
  const counts = {};
  rows.forEach((r) => { counts[r.miner] = (counts[r.miner] || 0) + 1; });
  const list = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  $("miners").innerHTML = list.map(([addr, c]) => {
    const pct = (c / rows.length) * 100;
    return `<div class="miner-row"><div class="top"><a href="https://testnet.qmsscan.io/address/${addr}" target="_blank" rel="noopener"><code>${short(addr)}</code></a><span>${c} blocks · ${fmt(pct, 1)}%</span></div><div class="bar"><span style="width:${pct}%"></span></div></div>`;
  }).join("") + `<p class="hint">${list.length} distinct miner${list.length === 1 ? "" : "s"} in the last ${rows.length} finalized blocks.</p>`;
}

function renderTable(rows) {
  const recent = rows.slice(-12).reverse();
  const full = rows; // to find previous block for delta
  const head = `<tr><th>Block</th><th>Age</th><th>Txs</th><th>Difficulty</th><th>Miner reward</th><th>Δ reward</th><th>Proof</th><th>Burnt</th></tr>`;
  const now = Date.now() / 1000;
  const body = recent.map((r) => {
    const idx = full.indexOf(r);
    const prev = full[idx - 1];
    const d = prev ? r.minerReward - prev.minerReward : null;
    const age = Math.max(0, Math.round(now - r.time));
    return `<tr>
      <td><a href="https://testnet.qmsscan.io/block/${r.height}" target="_blank" rel="noopener">#${r.height.toLocaleString("en-US")}</a></td>
      <td>${age < 120 ? age + " s" : Math.round(age / 60) + " min"}</td>
      <td>${r.tx}</td>
      <td>${r.difficulty.toLocaleString("en-US")}</td>
      <td>${fmt(r.minerReward, 4)}</td>
      <td class="${d == null ? "" : d >= 0 ? "pos" : "neg"}">${d == null ? "—" : (d >= 0 ? "+" : "") + fmt(d, 6)}</td>
      <td>${r.proofReward > 0 ? fmt(r.proofReward, 3) : "—"}</td>
      <td>${r.burnt > 0 ? fmt(r.burnt, 3) : "—"}</td>
    </tr>`;
  }).join("");
  $("blocks").innerHTML = head + body;
}

// ---------- main ----------

async function load() {
  if (loading) return;
  loading = true;
  lastLoad = Date.now();
  const n = Number($("window").value);
  // The window can be changed while a load is running; its result is then out of date.
  const outdated = () => Number($("window").value) !== n;
  const status = $("status");
  status.className = "status";
  status.textContent = "Loading…";
  try {
    const [raw, stats] = await Promise.all([fetchFinalizedBlocks(n), getJson(`${API}/stats`)]);
    if (outdated()) return;
    if (raw.length < 2) throw new Error("Not enough finalized blocks returned");
    const rows = shape(raw);
    cache = { rows, stats };
    render(rows, stats);
    status.textContent = `Updated ${new Date().toLocaleTimeString()} · ${rows.length} blocks`;
  } catch (e) {
    console.error(e);
    status.className = "status err";
    status.textContent = "Error: " + e.message;
  } finally {
    loading = false;
    if (outdated()) load();
  }
}

let cache = null;

function render(rows, stats) {
    renderKpis(rows, stats);
    lineChart($("chart-difficulty"), rows, "difficulty", {
      color: "var(--accent)", yFmt: (v) => fmt(v, 0),
      tipFmt: (r) => `<b>#${r.height.toLocaleString("en-US")}</b><br>Difficulty ${r.difficulty.toLocaleString("en-US")}`,
    });
    lineChart($("chart-blocktime"), rows, "blockTime", {
      color: "var(--proof)", yFmt: (v) => fmt(v, 0) + "s", target: TARGET_BLOCK_TIME, floor: 0,
      tipFmt: (r) => `<b>#${r.height.toLocaleString("en-US")}</b><br>${r.blockTime == null ? "—" : r.blockTime + " s"} since previous`,
    });
    stackedBars($("chart-rewards"), rows);
    renderMiners(rows);
    renderTable(rows);
    window.__qmsRows = rows; // handy for debugging in the console
}

$("refresh").addEventListener("click", load);
$("window").addEventListener("change", load);
let resizeTimer;
window.addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => cache && render(cache.rows, cache.stats), 200); });
setInterval(() => { if (!document.hidden) load(); }, AUTO_REFRESH_MS);
// A hidden tab skips its refreshes, so catch up as soon as it is shown again.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && Date.now() - lastLoad >= AUTO_REFRESH_MS) load();
});
load();
