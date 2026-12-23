"use strict";

// A browser may keep an older copy of the page for up to 10 minutes (GitHub Pages), and older code doesn't know newer
// links such as #content-hubs. If a newer version is published, reload once to get it (agreed 9 Nov 2026).
(() => {
  const mine = Number((document.currentScript?.src.match(/app\.js\?v=(\d+)/) || [])[1] || 0);
  fetch(`index.html?check=${Date.now()}`, { cache: "no-store" }).then((r) => r.text()).then((html) => {
    const live = Number((html.match(/app\.js\?v=(\d+)/) || [])[1] || 0);
    let tried = "";
    try { tried = sessionStorage.getItem("reloaded-for") || ""; } catch (e) {}
    if (mine && live > mine && tried !== String(live)) {
      try { sessionStorage.setItem("reloaded-for", String(live)); } catch (e) {}
      location.reload();
    }
  }).catch(() => {});
})();

// ---------- small helpers ----------

const $ = (id) => document.getElementById(id);
const nf = new Intl.NumberFormat("en-US");
const num = (v) => (v == null ? "-" : nf.format(Math.round(v)));
const pct = (v, d = 2) => (v == null ? "-" : `${v.toFixed(d)}%`);
const spot = (v) => (v == null ? "-" : v.toFixed(1));
const toDate = (s) => new Date(`${s}T00:00:00Z`);
const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (s, n) => { const d = toDate(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (s) => { const d = toDate(s); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };
const dayYear = (s) => `${day(s)} ${toDate(s).getUTCFullYear()}`;
const range = (a, b) => (a === b ? dayYear(a) : a.slice(0, 7) === b.slice(0, 7) ? `${toDate(a).getUTCDate()} to ${dayYear(b)}` : `${day(a)} to ${dayYear(b)}`);
const month = (m) => toDate(`${m}-01`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const shortPage = (p) => p.replace(/^https?:\/\/(www\.)?opsera\.ai/, "") || "/";
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const loaded = {};   // each data file is fetched once, even when 2 tabs use it
function load(name) {
  if (!loaded[name]) loaded[name] = fetch(`data/${name}`, { cache: "no-cache" }).then((r) => {
    if (!r.ok) throw new Error(`Couldn't load data/${name} (${r.status})`);
    return r.json();
  });
  return loaded[name];
}

// Key numbers count up to their value when shown. Off for anyone who has asked their device for less motion.
const calm = matchMedia("(prefers-reduced-motion: reduce)");
let countRun = 0;
function countUp(root) {
  if (calm.matches || !root) return;
  root.querySelectorAll(".value").forEach((el) => {
    // a number still counting up keeps its real value, so starting again (switching tabs fast) can't lock in a halfway one
    const final = el.dataset.final ?? el.textContent;
    const m = final.match(/^([^\d]*?)(\d[\d,]*(?:\.\d+)?)(.*)$/);
    if (!m) return;
    const target = Number(m[2].replace(/,/g, ""));
    if (!target) return;
    const dec = (m[2].split(".")[1] || "").length;
    const show = (v) => m[1] + (m[2].includes(",") ? v.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec }) : v.toFixed(dec)) + m[3];
    const run = String(++countRun), t0 = performance.now();
    el.dataset.run = run; el.dataset.final = final; el.setAttribute("aria-label", final);
    const tick = (now) => {
      if (!el.isConnected || el.dataset.run !== run) return;
      const k = Math.min(1, Math.max(0, (now - t0) / 700));   // a frame can be stamped just before t0
      el.textContent = k < 1 ? show(target * (1 - (1 - k) ** 3)) : final;
      if (k < 1) requestAnimationFrame(tick); else delete el.dataset.final;
    };
    requestAnimationFrame(tick);
  });
}

// Seconds as "1m 05s" or "45s": Google Analytics' engagement time (25 Nov 2026)
const dur = (v) => (v == null || !isFinite(v) ? "-" : v >= 60 ? `${Math.floor(v / 60)}m ${String(Math.round(v % 60)).padStart(2, "0")}s` : `${Math.round(v)}s`);

function card(label, value, sub = "", extra = "") {
  return `<div class="card"><div class="label">${label}</div><div class="value">${value}</div>${extra}${sub ? `<div class="sub">${sub}</div>` : ""}</div>`;
}

// ---------- tables: sortable and searchable ----------

function table(el, { columns, rows, search, sortKey, sortDir = -1, pageSize = 25 }) {
  let q = "", key = sortKey, dir = sortDir, shown = pageSize;
  el.innerHTML = `<div class="table-tools">${search ? `<input type="search" placeholder="Search ${search}" aria-label="Search ${search}"><span class="muted"></span>` : ""}<button class="ghost csv" type="button">Download CSV</button></div>
    <div class="table-wrap"><table><thead><tr>${columns.map((c) =>
      `<th class="${c.num ? "num " : ""}${c.sort === false ? "" : "sortable"}" data-k="${c.key}" scope="col">${c.label}</th>`).join("")}</tr></thead><tbody></tbody></table></div>
    <button class="more" type="button" hidden>Show more</button>`;
  const body = el.querySelector("tbody"), more = el.querySelector(".more"), count = el.querySelector(".table-tools .muted");

  let list = rows;
  function render() {
    list = rows.filter((r) => !q || columns.some((c) => c.search && String(r[c.key]).toLowerCase().includes(q)));
    if (key) list = [...list].sort((a, b) => {
      const x = a[key], y = b[key];
      if (x == null) return 1; if (y == null) return -1;
      return (typeof x === "number" ? x - y : String(x).localeCompare(String(y))) * dir;
    });
    body.innerHTML = list.slice(0, shown).map((r) => `<tr>${columns.map((c) =>
      `<td class="${c.num ? "num" : "wrap"}">${c.fmt ? c.fmt(r[c.key], r) : esc(r[c.key])}</td>`).join("")}</tr>`).join("")
      || `<tr><td colspan="${columns.length}" class="muted">Nothing matches.</td></tr>`;
    more.hidden = list.length <= shown;
    if (count) count.textContent = `${num(Math.min(shown, list.length))} of ${num(list.length)} rows`;
    el.querySelectorAll("th").forEach((th) => {
      th.removeAttribute("aria-sort");
      if (th.dataset.k === key) th.setAttribute("aria-sort", dir > 0 ? "ascending" : "descending");
      th.textContent = columns.find((c) => c.key === th.dataset.k).label + (th.dataset.k === key ? (dir > 0 ? " (low to high)" : " (high to low)") : "");
    });
  }
  el.querySelectorAll("th.sortable").forEach((th) => th.addEventListener("click", () => {
    dir = key === th.dataset.k ? -dir : (columns.find((c) => c.key === th.dataset.k).num ? -1 : 1);
    key = th.dataset.k; render();
  }));
  const input = el.querySelector("input");
  if (input) input.addEventListener("input", () => { q = input.value.trim().toLowerCase(); shown = pageSize; render(); });
  more.addEventListener("click", () => { shown += pageSize * 4; render(); });
  // the rows as the table has them (search and sort applied), every row, not just the ones on screen
  el.querySelector(".csv").addEventListener("click", () => {
    const text = (h) => { const div = document.createElement("div"); div.innerHTML = String(h ?? "").replace(/<br\s*\/?>/gi, " | "); return div.textContent.trim(); };
    const cell = (c, r) => {
      if (c.csv) return c.csv(r);
      const v = r[c.key];
      if (c.num && typeof v === "number") return Number.isInteger(v) ? v : Math.round(v * 100) / 100;
      return text(c.fmt ? c.fmt(v, r) : v);
    };
    const quote = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const csv = [columns.map((c) => quote(text(c.label) || "Measure")), ...list.map((r) => columns.map((c) => quote(cell(c, r))))].map((l) => l.join(",")).join("\n");
    const heading = el.closest(".panel, section")?.querySelector("h3, h2")?.textContent || el.id;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
    a.download = `opsera-${heading.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "table"}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  render();
}

// ---------- charts: rebuilt when the theme changes ----------

const charts = [];
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
Chart.defaults.font.family = '"DM Sans", ui-sans-serif, system-ui, sans-serif';
Chart.defaults.font.size = 10.8;   // 10% smaller than Chart.js's 12, like the rest of the page

function chart(id, build) {
  charts.push({ id, build });
  draw(charts[charts.length - 1]);
}
function draw(c) {
  if (c.instance) c.instance.destroy();
  const t = { ink: css("--ink-2"), muted: css("--muted"), grid: css("--grid"), axis: css("--axis"), surface: css("--surface"),
    s: [css("--s1"), css("--s2"), css("--s3"), css("--s4"), css("--s5")] };
  const cfg = c.build(t);
  const base = {
    responsive: true, maintainAspectRatio: false, animation: false,
    interaction: { mode: "index", intersect: false },
    plugins: {
      legend: { display: cfg.data.datasets.length > 1, position: "top", align: "start",
        labels: { color: t.ink, boxWidth: 12, boxHeight: 12, useBorderRadius: true, borderRadius: 2, font: { size: 10.8 } } },
      tooltip: { backgroundColor: t.surface, titleColor: t.ink, bodyColor: t.ink, borderColor: t.axis, borderWidth: 1, padding: 10,
        callbacks: cfg.tooltip || {} },
    },
    scales: {
      x: { stacked: cfg.stacked, grid: { display: false }, border: { color: t.axis }, ticks: { color: t.muted, maxRotation: 0, autoSkipPadding: 12 } },
      y: { stacked: cfg.stacked, beginAtZero: cfg.reverse ? false : true, reverse: !!cfg.reverse, grid: { color: t.grid }, border: { display: false },
        ticks: { color: t.muted, precision: cfg.whole ? 0 : undefined, callback: cfg.yfmt || ((v) => nf.format(v)) },
        title: cfg.ytitle ? { display: true, text: cfg.ytitle, color: t.muted } : undefined },
    },
  };
  if (cfg.horizontal) {
    base.indexAxis = "y";
    base.interaction = { mode: "nearest", axis: "y", intersect: false };
    base.scales = { x: { ...base.scales.y, reverse: false }, y: { grid: { display: false }, border: { color: t.axis }, ticks: { color: t.ink } } };
  }
  if (cfg.y2) {   // a second scale on the right, for a line that counts something much bigger (Awareness, 14 Dec 2026)
    base.scales.y2 = { position: "right", beginAtZero: true, grid: { display: false }, border: { display: false },
      ticks: { color: t.muted, callback: (v) => nf.format(v) }, title: { display: true, text: cfg.y2, color: t.muted } };
  }
  if (cfg.events) base.plugins.events = { items: cfg.events, color: t.muted, ink: t.ink };
  if (cfg.dates) {   // [start, end] for each label, so calendar markers can find their spot
    base.plugins.gtm = { dates: cfg.dates, color: css("--accent"), line: t.muted };
    base.layout = { padding: { bottom: 16 } };
  }
  c.instance = new Chart($(c.id), { type: cfg.type, data: cfg.data, options: base, plugins: [gtmMarkers, eventLines] });
}

const line = (label, data, color) => ({ label, data, borderColor: color, backgroundColor: color, borderWidth: 2, pointRadius: 0, pointHoverRadius: 5, tension: 0.25 });
const bar = (label, data, color) => ({ label, data, backgroundColor: color, borderColor: css("--surface"), borderWidth: { top: 0, left: 0, right: 0, bottom: 0 }, borderRadius: 4, borderSkipped: "start", maxBarThickness: 44 });

// ---------- Week by week / month by month, one switch for every tab ----------

let periodMode = "week";
try { const saved = localStorage.getItem("period"); if (["day", "month", "cq", "quarter"].includes(saved)) periodMode = saved; } catch (e) {}

// The view lives in the address after "#", so a link opens the same view:
// #journey?period=month&channel=linkedin&funnelmonth=2026-08&person=…&type=blog&q=gartner
const PERIOD_IN_ADDRESS = { day: "day", week: "week", month: "month", cq: "quarter", quarter: "3months" };
const view = (() => {
  const [tab, query] = location.hash.slice(1).split("?");
  const a = new URLSearchParams(query || "");
  const period = Object.keys(PERIOD_IN_ADDRESS).find((k) => PERIOD_IN_ADDRESS[k] === a.get("period"));
  if (period) periodMode = period;   // a link's period wins over the one this browser last used
  // #content-hubs, the older link, opens the Hub and spoke campaigns tab. fq=fy27-q3 pins the Quarter view to that full quarter (agreed 9 Nov 2026)
  return { tab: tab === "content-hubs" ? "hubs" : tab || "", campaign: a.get("campaign") || "", fq: /^fy\d\d-q[1-4]$/.test(a.get("fq") || "") ? a.get("fq") : "", channel: a.get("channel") || "all", funnelmonth: a.get("funnelmonth") || "", person: a.get("person") || "",
    type: a.get("type") || "all", q: a.get("q") || "", markers: a.get("markers") !== "off", mtype: a.get("mtype") || "all" };
})();
function viewAddress() {
  const a = new URLSearchParams({ period: PERIOD_IN_ADDRESS[periodMode] });
  if (view.channel !== "all") a.set("channel", view.channel);
  if (view.funnelmonth) a.set("funnelmonth", view.funnelmonth);
  if (view.person) a.set("person", view.person);
  if (view.type !== "all") a.set("type", view.type);
  if (view.q) a.set("q", view.q);
  if (!gtm.on) a.set("markers", "off");
  if (gtm.type !== "all") a.set("mtype", gtm.type);
  if (view.fq && periodMode === "cq") a.set("fq", view.fq);
  if (view.tab === "hubs" && view.campaign) a.set("campaign", view.campaign);
  return `#${view.tab || "exec"}?${a.toString()}`;
}
function saveView() { history.replaceState(null, "", viewAddress()); }

// ---------- GTM calendar markers: a small diamond under each dated chart, on each item's ship date ----------

const gtm = { items: [], on: view.markers, type: view.mtype, source: "" };
const gtmTip = document.createElement("div");
gtmTip.className = "gtm-tip"; gtmTip.hidden = true; gtmTip.setAttribute("role", "tooltip");
document.body.appendChild(gtmTip);
const gtmShown = () => (gtm.on ? gtm.items.filter((i) => gtm.type === "all" || i.types.includes(gtm.type)) : []);
// PR and media pieces, as round markers on the Traffic charts only (Website visits, Google search, AEO), added 4 Nov 2026
const prMarks = { items: [], source: "" };
const prShown = (chart) => (gtm.on && (gtm.type === "all" || gtm.type === "PR and media") && chart.canvas.closest("#tab-visits, #tab-search, #tab-aeo") ? prMarks.items : []);
const gtmWhen = (i) => (i.end ? range(i.date, i.end) : dayYear(i.date));
// Markers for one chart: one spot per label that has items, with every item that falls in it
function gtmSpots(chart) {
  const o = chart.options.plugins.gtm;
  if (!o || !o.dates) return [];
  const x = chart.scales.x, y = chart.chartArea.bottom + (x.height || 0) + 9, spots = [];
  o.dates.forEach(([a, b], i) => {
    const items = [...gtmShown(), ...prShown(chart)].filter((it) => it.date >= a && it.date <= b);
    if (items.length) spots.push({ x: x.getPixelForValue(i), y, items });
  });
  return spots;
}
const gtmMarkers = {
  id: "gtm",
  afterDraw(chart) {
    const o = chart.options.plugins.gtm, spots = gtmSpots(chart);
    if (!spots.length) return;
    const ctx = chart.ctx, area = chart.chartArea;
    ctx.save();
    for (const s of spots) {
      if (chart.$gtmHover === s.x) {   // a faint line up through the chart for the marker under the mouse
        ctx.strokeStyle = o.color; ctx.globalAlpha = 0.5; ctx.setLineDash([3, 3]); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(s.x, area.top); ctx.lineTo(s.x, area.bottom); ctx.stroke();
        ctx.setLineDash([]); ctx.globalAlpha = 1;
      }
      const r = s.items.length > 1 ? 5.5 : 4.5;
      ctx.fillStyle = o.color;
      ctx.beginPath();
      if (s.items.every((i) => i.pr)) ctx.arc(s.x, s.y, r - 0.5, 0, 2 * Math.PI);   // a circle when every item here is a PR piece
      else { ctx.moveTo(s.x, s.y - r); ctx.lineTo(s.x + r, s.y); ctx.lineTo(s.x, s.y + r); ctx.lineTo(s.x - r, s.y); }
      ctx.closePath(); ctx.fill();
      if (s.items.length > 1) {
        ctx.fillStyle = o.line; ctx.font = '600 9px "DM Sans", sans-serif'; ctx.textBaseline = "middle";
        ctx.fillText(String(s.items.length), s.x + r + 3, s.y);
      }
    }
    ctx.restore();
  },
  afterEvent(chart, args) {
    const e = args.event;
    if (!["mousemove", "click", "mouseout"].includes(e.type)) return;
    const hit = e.type === "mouseout" ? null : gtmSpots(chart).find((s) => Math.abs(e.x - s.x) <= 8 && Math.abs(e.y - s.y) <= 10);
    const was = chart.$gtmHover;
    chart.$gtmHover = hit ? hit.x : null;
    if (was !== chart.$gtmHover) args.changed = true;
    if (!hit) { if (was != null) gtmTip.hidden = true; return; }
    gtmTip.innerHTML = hit.items.map((i) => `<div><strong>${esc(i.name)}</strong><span>${esc(i.types.join(", "))}. ${gtmWhen(i)}</span></div>`).join("") +
      `<p>Source: ${esc([hit.items.some((i) => !i.pr) ? gtm.source : "", hit.items.some((i) => i.pr) ? prMarks.source : ""].filter(Boolean).join(". "))}</p>`;
    gtmTip.hidden = false;
    const box = chart.canvas.getBoundingClientRect(), w = gtmTip.offsetWidth, h = gtmTip.offsetHeight;
    const left = Math.min(Math.max(8, box.left + hit.x - w / 2), document.documentElement.clientWidth - w - 8);
    const top = box.top + hit.y - h - 12;
    gtmTip.style.left = `${left + scrollX}px`;
    gtmTip.style.top = `${(top < 8 ? box.top + hit.y + 14 : top) + scrollY}px`;
  },
};
// Fixed dates as dashed lines on a monthly chart, placed by the day inside their month (Awareness, 14 Dec 2026).
// items: [{ date, label, index }], index being the month's spot on the chart.
const eventLines = {
  id: "events",
  afterDraw(chart) {
    const o = chart.options.plugins.events;
    if (!o || !o.items?.length) return;
    const x = chart.scales.x, area = chart.chartArea, ctx = chart.ctx;
    const band = x.ticks.length > 1 ? x.getPixelForValue(1) - x.getPixelForValue(0) : area.right - area.left;
    ctx.save();
    ctx.font = '500 10px "DM Sans", sans-serif'; ctx.textBaseline = "top";
    o.items.forEach((e, n) => {
      const d = toDate(e.date), days = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
      const px = x.getPixelForValue(e.index) + ((d.getUTCDate() - 0.5) / days - 0.5) * band;
      ctx.strokeStyle = o.color; ctx.setLineDash([4, 3]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(px, area.top); ctx.lineTo(px, area.bottom); ctx.stroke();
      ctx.setLineDash([]); ctx.fillStyle = o.ink;
      const text = `${e.label}, ${day(e.date)}`, w = ctx.measureText(text).width;
      ctx.fillText(text, px + 4 + w > area.right ? px - w - 4 : px + 4, area.top + 2 + n * 12);
    });
    ctx.restore();
  },
};
function redrawDated() { charts.forEach((c) => { if (c.instance?.options.plugins.gtm) c.instance.update("none"); }); }
function fillGtmControls() {
  const types = [...new Set([...gtm.items, ...prMarks.items].flatMap((i) => i.types))].sort();
  if (gtm.type !== "all" && !types.includes(gtm.type)) gtm.type = "all";
  $("gtm-type").innerHTML = `<option value="all">All types</option>` + types.map((t) => `<option${t === gtm.type ? " selected" : ""}>${esc(t)}</option>`).join("");
  $("gtm-type").disabled = !gtm.on;
  $("gtm-toggle").textContent = `Calendar markers: ${gtm.on ? "On" : "Off"}`;
  $("gtm-toggle").setAttribute("aria-pressed", String(gtm.on));
}
load("gtm_calendar.json").then((d) => {
  gtm.items = d.items;
  // frozen at 28 Oct 2026 (Purav, 23 Nov 2026): the Notion calendar isn't connected
  gtm.source = `${d.source}, pulled ${dayYear(d.pulled_at.slice(0, 10))}${d.frozen ? ", frozen on that day" : ""}`;
  $("gtm-controls").hidden = false;
  fillGtmControls(); redrawDated();
}).catch(() => {});   // no calendar file yet: the charts show no markers
load("pr_media.json").then((d) => {
  const seen = new Set();
  prMarks.items = d.items.filter((x) => x.date >= "2026-04-01" && !x.status).filter((x) => {   // drafts aren't out yet   // a press release once, however many sites ran it
    const k = x.type === "Press release" ? x.title.toLowerCase().replace(/[^a-z0-9]+/g, " ") : x.link || `${x.date} ${x.title}`;
    return !seen.has(k) && seen.add(k);
  }).map((x) => ({ name: `${x.outlet}: ${x.title}`, types: ["PR and media"], date: x.date, pr: true }));
  prMarks.source = `PR and media tab, checked ${dayYear(d.checked)}`;
  $("gtm-controls").hidden = false;
  fillGtmControls(); redrawDated();
}).catch(() => {});
addEventListener("scroll", () => { gtmTip.hidden = true; }, { passive: true });
$("gtm-toggle").addEventListener("click", () => { gtm.on = !gtm.on; gtmTip.hidden = true; fillGtmControls(); redrawDated(); saveView(); });
$("gtm-type").addEventListener("change", () => { gtm.type = $("gtm-type").value; fillGtmControls(); redrawDated(); saveView(); });
const addMonths = (d, n) => { const x = toDate(d); const day0 = x.getUTCDate(); x.setUTCDate(1); x.setUTCMonth(x.getUTCMonth() + n);
  x.setUTCDate(Math.min(day0, toDate(monthEnd(iso(x))).getUTCDate())); return iso(x); };
// Last 3 months: the 3 months up to the last full day, against the 3 months before
const quarterOf = (last) => ({ start: addDays(addMonths(last, -3), 1), end: last });
// Quarter: Opsera's fiscal quarters (agreed 5 Nov 2026). The fiscal year starts in February:
// FY27 Q2 is May to Jul 2026, Q3 is Aug to Oct, Q4 is Nov 2026 to Jan 2027.
const fiscalOffset = (d) => (Number(d.slice(5, 7)) + 10) % 12;   // months since 1 Feb
const quarterStart = (d) => addMonths(monthStart(d), -(fiscalOffset(d) % 3));
const quarterEnd = (d) => monthEnd(addMonths(quarterStart(d), 2));
const quarterName = (d) => `FY${String((Number(d.slice(0, 4)) + (Number(d.slice(5, 7)) >= 2 ? 1 : 0)) % 100).padStart(2, "0")} Q${Math.floor(fiscalOffset(d) / 3) + 1}`;
const comparisons = [];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const weekStart = (d) => addDays(d, -((toDate(d).getUTCDay() + 6) % 7));
const monthStart = (d) => `${d.slice(0, 7)}-01`;
const monthEnd = (d) => { const x = toDate(monthStart(d)); x.setUTCMonth(x.getUTCMonth() + 1); x.setUTCDate(0); return iso(x); };
const monthName = (d) => MONTH_NAMES[toDate(d).getUTCMonth()];
const lastFullDayPacific = (end, pulledAt) => {   // Google Analytics days follow US Pacific time
  const pt = new Date(pulledAt).toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
  return pt > end ? end : addDays(end, -1);
};

// The two periods each tab compares: the last full Monday-to-Sunday week against the week before,
// or this month so far against the same days of last month.
function periodsFor(mode, start, last) {
  if (mode === "cq" && view.fq) {   // a pinned full quarter against the whole quarter before
    const fy = Number(view.fq.slice(2, 4)), q = Number(view.fq.slice(-1));
    const qs = `${2000 + fy - 1}-${String(2 + 3 * (q - 1)).padStart(2, "0")}-01`, bs = quarterStart(addDays(qs, -1));
    if (qs >= quarterStart(start) && quarterEnd(qs) <= last)
      return { cur: { start: qs < start ? start : qs, end: quarterEnd(qs) }, prev: bs >= start ? { start: bs, end: quarterEnd(bs) } : null,
        prevName: `${quarterName(bs)}, full quarter`, none: `No full ${quarterName(bs)} before it: the data starts ${dayYear(start)}` };
  }
  if (mode === "cq") {   // this quarter so far against the same number of days of the quarter before (agreed 4 Nov 2026)
    const qs = quarterStart(last), ps = quarterStart(addDays(qs, -1));
    const daysIn = (a, b) => Math.round((toDate(b) - toDate(a)) / 864e5) + 1;
    // Under half done: the last full quarter against the whole quarter before, like the Month view (agreed 5 Nov 2026)
    if (daysIn(qs, last) * 2 < daysIn(qs, quarterEnd(qs)) && ps >= start) {
      const bs = quarterStart(addDays(ps, -1));
      return { cur: { start: ps, end: quarterEnd(ps) }, prev: bs >= start ? { start: bs, end: quarterEnd(bs) } : null,
        prevName: `${quarterName(bs)}, full quarter`, none: `No full ${quarterName(bs)} before it: the data starts ${dayYear(start)}`,
        why: `${quarterName(qs)} has only ${range(qs, last)} so far, so this shows ${quarterName(ps)}, the last full quarter.` };
    }
    const days = Math.round((toDate(last) - toDate(qs)) / 864e5);
    const pe = addDays(ps, days) < quarterEnd(ps) ? addDays(ps, days) : quarterEnd(ps);
    const prev = ps >= start ? { start: ps, end: pe } : null;
    return { cur: { start: qs < start ? start : qs, end: last }, prev,
      prevName: `${quarterName(ps)}, ${prev ? range(prev.start, prev.end) : "same days"}`, none: `Comparison starts in ${quarterName(addDays(quarterEnd(qs), 1))}` };
  }
  if (mode === "quarter") {
    // the same number of days before it (Purav, 21 Dec 2026): 3 calendar months back can be 91 days against 92
    const cur = quarterOf(last), n = Math.round((toDate(cur.end) - toDate(cur.start)) / 864e5);
    const prev = { start: addDays(cur.start, -(n + 1)), end: addDays(cur.start, -1) };
    return { cur: cur.start >= start ? cur : { start, end: last }, prev: prev.start >= start ? prev : null,
      prevName: "3 months before", none: "No earlier 3 months yet" };
  }
  if (mode === "day") {
    const prev = addDays(last, -1);
    return { cur: { start: last, end: last }, prev: prev >= start ? { start: prev, end: prev } : null,
      prevName: "Day before", none: "No earlier day yet" };
  }
  if (mode === "week") {
    const curEnd = toDate(last).getUTCDay() === 0 ? last : addDays(weekStart(last), -1);
    const cur = { start: addDays(curEnd, -6), end: curEnd };
    const prev = { start: addDays(cur.start, -7), end: addDays(cur.start, -1) };
    return { cur: cur.start >= start ? cur : null, prev: prev.start >= start ? prev : null,
      prevName: "Week before", none: "No full week before this one yet" };
  }
  // this month so far against the same days of the month before (agreed 17 Nov 2026), like the quarter view
  const cur = { start: monthStart(last), end: last };
  const pStart = monthStart(addDays(cur.start, -1));
  const days = Math.round((toDate(last) - toDate(cur.start)) / 864e5);
  const pEnd = addDays(pStart, days) < monthEnd(pStart) && last < monthEnd(cur.start) ? addDays(pStart, days) : monthEnd(pStart);
  const prev = { start: pStart, end: pEnd };
  return { cur, prev: prev.start >= start ? prev : null,
    prevName: pEnd === monthEnd(pStart) ? `${monthName(pStart)}, full month` : `${monthName(pStart)}, ${range(prev.start, prev.end)}`,
    none: `Comparison starts in ${MONTH_NAMES[(toDate(cur.start).getUTCMonth() + 1) % 12]}` };
}

// One bar per week or month from the start to the last full day, the last one marked "so far" if unfinished.
function periodBuckets(mode, start, last) {
  const out = [];
  if (mode === "quarter") {   // back from the last full day in 3-month blocks
    for (let q = quarterOf(last); q.end >= start; q = quarterOf(addDays(q.start, -1))) {
      const a = q.start < start ? start : q.start;
      out.unshift({ start: a, end: q.end, label: `${day(a)} to ${day(q.end)}${q.start < start ? " (part)" : ""}` });
    }
    return out;
  }
  if (mode === "cq") {
    for (let s = quarterStart(start); s <= last; s = addDays(quarterEnd(s), 1)) {
      const e = quarterEnd(s), a = s < start ? start : s, b = e > last ? last : e;
      out.push({ start: a, end: b, label: `${quarterName(s)}${e > last ? " (so far)" : s < start ? " (part)" : ""}` });
    }
    return out;
  }
  for (let s = mode === "week" ? weekStart(start) : mode === "day" ? start : monthStart(start); s <= last;) {
    const e = mode === "week" ? addDays(s, 6) : mode === "day" ? s : monthEnd(s);
    const a = s < start ? start : s, b = e > last ? last : e;
    const label = mode === "day" ? day(a) : mode === "week" ? `${day(a)} to ${day(b)}` : `${monthName(s).slice(0, 3)} ${s.slice(0, 4)}`;
    out.push({ start: a, end: b, label: e > last ? `${label} (so far)` : label });
    s = addDays(e, 1);
  }
  return out;
}

function cmpDelta(cur, prev, lowerIsBetter) {
  if (cur == null || prev == null || !prev) return "";
  const change = ((cur - prev) / prev) * 100;
  if (Math.abs(change) < 0.05) return `<div class="delta flat">No change</div>`;
  const better = lowerIsBetter ? change < 0 : change > 0;
  return `<div class="delta ${better ? "good" : "bad"}">${change > 0 ? "+" : ""}${change.toFixed(1)}% (${better ? "better" : "worse"})</div>`;
}

// spec: { id, source, start, last, metrics: [{ label, value(a, b), fmt, lowerIsBetter, sub }], monthlyOnly }
function compare(spec) {
  comparisons.push(spec);
  spec.metricIndex = 0;
  const seg = $(`${spec.id}-cmp-metric`);
  if (seg && !spec.together) {
    seg.innerHTML = spec.metrics.length > 1 ? spec.metrics.map((m, i) => `<button data-i="${i}" class="${i ? "" : "on"}">${esc(m.label)}</button>`).join("") : "";
    seg.addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      spec.metricIndex = Number(b.dataset.i);
      seg.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
      draw(charts.find((c) => c.id === `${spec.id}-cmp-chart`));
    });
  }
  if ($(`${spec.id}-cmp-chart`)) chart(`${spec.id}-cmp-chart`, (th) => {
    const m = spec.metrics[spec.metricIndex];
    const bk = periodBuckets(periodMode, spec.start, spec.last);
    if (spec.together) {
      return { type: "bar", whole: true, dates: bk.map((b) => [b.start, b.end]), data: { labels: bk.map((b) => b.label),
        datasets: spec.metrics.map((mm, i) => bar(mm.label, bk.map((b) => mm.value(b.start, b.end)), th.s[i])) } };
    }
    const values = bk.map((b) => m.value(b.start, b.end));
    const asLine = m.whole === false;
    return { type: asLine ? "line" : "bar", whole: m.whole !== false, yfmt: m.yfmt, dates: bk.map((b) => [b.start, b.end]), reverse: m.lowerIsBetter && m.flip,
      ytitle: m.lowerIsBetter && m.flip ? "Higher on the chart is a better spot" : undefined,
      data: { labels: bk.map((b) => b.label), datasets: [asLine ? { ...line(m.label, values, th.s[0]), pointRadius: 4 } : bar(m.label, values, th.s[0])] },
      tooltip: { label: (c) => ` ${m.label}: ${m.fmt(c.parsed.y ?? c.parsed.x)}` } };
  });
  fillCompare(spec);
}

// For data that arrives in exports (Salesforce): when the export covers less than half of this month so far,
// show the last full month against the month before, and say why (agreed 3 Nov 2026).
function fullPeriodsOnly(p, spec) {
  if (periodMode !== "month" || !p.cur) return p;
  const days = (a, b) => Math.round((toDate(b) - toDate(a)) / 864e5) + 1;
  const monthDays = days(p.cur.start, monthEnd(p.cur.start));
  if (days(p.cur.start, p.cur.end) * 2 >= monthDays) return p;
  const cur = { start: p.prev.start, end: monthEnd(p.prev.start) }, before = monthStart(addDays(cur.start, -1));
  return { cur, prev: before >= monthStart(spec.start) ? { start: before, end: monthEnd(before) } : null,
    prevName: `${monthName(before)}, full month`, none: "No earlier full month in the export",
    why: `The export only covers ${range(p.cur.start, p.cur.end)} of ${monthName(p.cur.start)}, so this shows ${monthName(cur.start)}, the last full month.` };
}

function fillCompare(spec) {
  let p = periodsFor(periodMode, spec.start, spec.last);
  if (spec.fullPeriods) p = fullPeriodsOnly(p, spec);
  const title = $(`${spec.id}-cmp-chart`)?.closest(".panel").querySelector(".period-title");
  if (title) title.textContent = { day: "Day by day", week: "Week by week", month: "Month by month", cq: "Quarter by quarter", quarter: "3 months at a time" }[periodMode];
  if (!p.cur) {
    $(`${spec.id}-cmp-cards`).innerHTML = `<div class="card"><div class="label">Not enough days yet</div><div class="sub">${p.none}</div></div>`;
    $(`${spec.id}-cmp-source`).textContent = spec.source(spec.start, spec.last);
  } else {
    $(`${spec.id}-cmp-cards`).innerHTML = spec.metrics.map((m) => {
      const cur = m.value(p.cur.start, p.cur.end), prev = p.prev ? m.value(p.prev.start, p.prev.end) : null;
      // `extra` adds a second number for each period (the pipeline value next to the deal count), so each stays with its period
      const sub = p.prev ? `${p.prevName}: ${m.fmt(prev)}${m.extra ? `, ${m.extra(p.prev.start, p.prev.end)}` : ""}` : p.none;
      const note = typeof m.sub === "function" ? m.sub(p.cur.start, p.cur.end) : m.sub;   // a note can depend on the period
      // A period with none of these yet says so in words, with the last full quarter next to it, so 0 doesn't read as broken (agreed 17 Nov 2026)
      if (m.none && !cur) {
        const yet = p.cur.end >= spec.last, lq = quarterStart(addDays(quarterStart(spec.last), -1));
        const fullQ = lq >= spec.start && lq !== p.cur.start && m.value(lq, quarterEnd(lq)) ? ` ${quarterName(lq)}, the last full quarter: ${m.fmt(m.value(lq, quarterEnd(lq)))}${m.extra ? `, ${m.extra(lq, quarterEnd(lq))}` : ""}.` : "";
        return card(m.label, yet ? "None yet" : "None", `No ${m.none} created ${range(p.cur.start, p.cur.end)}${yet ? " so far" : ""}.${fullQ}${note ? ` ${note}.` : ""}`);
      }
      // `deltaBy` (21 Dec 2026, Purav): the arrow and its words follow another number, e.g. visits without robots, not the raw total
      const dCur = m.deltaBy ? m.deltaBy(p.cur.start, p.cur.end) : cur, dPrev = m.deltaBy ? (p.prev ? m.deltaBy(p.prev.start, p.prev.end) : null) : prev;
      const dNote = m.deltaBy ? `${m.deltaLabel}: ${m.fmt(dCur)}${p.prev ? ` (${p.prevName.toLowerCase()}: ${m.fmt(dPrev)})` : ""}; the arrow follows this` : "";
      return card(m.label, m.fmt(cur), [m.first ? m.first(p.cur.start, p.cur.end) : "", m.extra ? m.extra(p.cur.start, p.cur.end) : "", sub, note, dNote].filter(Boolean).join(". "), m.noDelta ? "" : cmpDelta(dCur, dPrev, m.lowerIsBetter));
    }).join("");
    $(`${spec.id}-cmp-source`).textContent = (p.why ? `${p.why} ` : "") + spec.source(p.cur.start, p.cur.end) +
      (p.prev ? ` Compared with ${range(p.prev.start, p.prev.end)}.` : "");
  }
  if ($(`${spec.id}-cmp-chart-source`)) $(`${spec.id}-cmp-chart-source`).textContent = spec.source(spec.start, spec.last);
  if (!$(`${spec.id}-cmp-cards`).closest(".tab").hidden) countUp($(`${spec.id}-cmp-cards`));
}

function setPeriodMode(mode) {
  periodMode = mode;
  view.fq = "";   // picking a period lets go of a quarter pinned by a link
  try { localStorage.setItem("period", mode); } catch (e) {}
  $("period-mode").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.mode === mode));
  comparisons.forEach((spec) => { fillCompare(spec); const c = charts.find((x) => x.id === `${spec.id}-cmp-chart`); if (c) draw(c); });
  monthlyTabs.forEach((fn) => fn());
  saveView();   // last, after the funnel has let go of a picked month
}
const monthlyTabs = [];
$("period-mode").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setPeriodMode(b.dataset.mode); });
$("period-mode").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.mode === periodMode));

// Sums over a run of daily rows, for any period.
// Any opsera.ai page address shown on the dashboard links to the live page (Susmitha, 18 Nov 2026)
const opseraLink = (v) => (typeof v === "string" && v.startsWith("/") ? `<a href="https://opsera.ai${encodeURI(v)}" target="_blank" rel="noopener">${esc(v)}</a>` : esc(v));
const rangeSum = (rows, key) => (a, b) => rows.reduce((t, r) => (r.date >= a && r.date <= b ? t + (typeof key === "function" ? key(r) : r[key] || 0) : t), 0);

// ---------- Tab 1: Google Search ----------

function sumSearch(rows) {
  const clicks = rows.reduce((a, r) => a + r.clicks, 0);
  const shown = rows.reduce((a, r) => a + r.times_shown, 0);
  const spotW = rows.reduce((a, r) => a + r.avg_spot * r.times_shown, 0);
  return { clicks, shown, rate: shown ? (clicks / shown) * 100 : null, spot: shown ? spotW / shown : null };
}

function delta(cur, prev, lowerIsBetter = false) {
  if (prev == null || cur == null || prev === 0) return `<div class="delta flat">No earlier week to compare</div>`;
  const change = ((cur - prev) / prev) * 100;
  if (Math.abs(change) < 0.05) return `<div class="delta flat">No change from last week</div>`;
  const better = lowerIsBetter ? change < 0 : change > 0;
  return `<div class="delta ${better ? "good" : "bad"}">${change > 0 ? "+" : ""}${change.toFixed(1)}% on last week (${better ? "better" : "worse"})</div>`;
}

function gscEarlyNote(d) {
  const days = d.early_days || [];
  return days.length ? ` ${days.map((x) => day(x)).join(" and ")} is Google's early figure and may change.` : "";
}

function renderSearch(d) {
  const last = d.last_day_with_data;
  const src = "Source: Google Search Console";
  // a day shown before Google finalizes it (a one-off, see EARLY_DAYS in fetch_data.py); pages and searches leave it out
  const early = gscEarlyNote(d), lastFinal = d.last_final_day || last;
  $("search-source").textContent = `${src}, ${range(d.start_date, last)}.${early}`;
  const t = sumSearch(d.daily);
  $("search-cards").innerHTML =
    card("Clicks", num(t.clicks)) +
    card("Times Google showed us", num(t.shown)) +
    card("Click rate", pct(t.rate), "Clicks divided by times shown") +
    card("Average spot on Google", spot(t.spot), "Lower is better");

  $("search-daily-source").textContent = `${src}, ${range(d.start_date, last)}.${early}`;
  const metrics = {
    clicks: { label: "Clicks", fmt: num },
    times_shown: { label: "Times Google showed us", fmt: num },
    click_rate_pct: { label: "Click rate", fmt: (v) => pct(v), yfmt: (v) => `${v}%` },
    avg_spot: { label: "Average spot on Google", fmt: spot, reverse: true },
  };
  let m = "clicks";
  chart("search-daily", (th) => ({
    type: "line", dates: d.daily.map((r) => [r.date, r.date]), 
    data: { labels: d.daily.map((r) => day(r.date)), datasets: [line(metrics[m].label, d.daily.map((r) => r[m]), th.s[0])] },
    reverse: metrics[m].reverse, yfmt: metrics[m].yfmt, ytitle: metrics[m].reverse ? "Higher on the chart is a better spot" : undefined,
    tooltip: { label: (c) => ` ${metrics[m].label}: ${metrics[m].fmt(c.parsed.y)}` },
  }));
  $("search-metric").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    m = b.dataset.m;
    $("search-metric").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    draw(charts.find((c) => c.id === "search-daily"));
  });

  const cols = (first) => [
    first,
    { key: "clicks", label: "Clicks", num: true, fmt: num },
    { key: "times_shown", label: "Times shown", num: true, fmt: num },
    { key: "click_rate_pct", label: "Click rate", num: true, fmt: (v) => pct(v) },
    { key: "avg_spot", label: "Average spot", num: true, fmt: spot },
  ];
  // Month view: that month's own pages and searches (Purav, 8 Dec 2026). Other views: everything since the data starts.
  // In Month view a picker chooses which month, starting on the same month as the cards above
  const months = Object.keys(d.pages_by_month || {}).sort().reverse(), pick = $("search-month");
  pick.innerHTML = months.map((m) => `<option value="${m}">${monthName(`${m}-01`)} ${m.slice(0, 4)}${monthEnd(`${m}-01`) > lastFinal ? " so far" : ""}</option>`).join("");
  const fillTables = (keep) => {
    const on = periodMode === "month" && months.length;
    $("search-month-wrap").hidden = !on;
    if (on && keep !== true) pick.value = months.includes(periodsFor("month", d.start_date, lastFinal).cur.start.slice(0, 7)) ? periodsFor("month", d.start_date, lastFinal).cur.start.slice(0, 7) : months[0];
    const key = on ? pick.value : null, monthly = key && d.pages_by_month[key];
    const a = monthly ? `${key}-01` : d.start_date, b = monthly ? (monthEnd(`${key}-01`) < lastFinal ? monthEnd(`${key}-01`) : lastFinal) : lastFinal;
    const scope = monthly ? `${monthName(a)} on its own` : "every month since the data starts";
    $("search-pages-source").textContent = `${src}, ${range(a, b)}, ${scope}.`;
    table($("search-pages"), {
      rows: (monthly ? d.pages_by_month[key] : d.pages).map((r) => ({ ...r, path: shortPage(r.page) })), search: "pages", sortKey: "clicks",
      columns: cols({ key: "path", label: "Page", search: true, fmt: opseraLink }),
    });
    $("search-queries-source").textContent = `${src}, ${range(a, b)}, ${scope}.` +
      (monthly ? ` The ${num(d.month_searches_kept)} searches with the most clicks that month.` : "");
    table($("search-queries"), { rows: monthly ? d.searches_by_month[key] : d.searches, search: "searches", sortKey: "clicks",
      columns: cols({ key: "search", label: "Search", search: true }) });
  };
  fillTables(); monthlyTabs.push(fillTables);
  pick.addEventListener("change", () => fillTables(true));

  const clicks = rangeSum(d.daily, "clicks"), shown = rangeSum(d.daily, "times_shown");
  const spotWeight = rangeSum(d.daily, (r) => r.avg_spot * r.times_shown);
  compare({ id: "search", start: d.start_date, last, source: (a, b) => `${src}, ${range(a, b)}.`, metrics: [
    { label: "Clicks", value: clicks, fmt: num },
    { label: "Times Google showed us", value: shown, fmt: num },
    { label: "Click rate", value: (a, b) => (shown(a, b) ? (clicks(a, b) / shown(a, b)) * 100 : null), fmt: (v) => pct(v), whole: false, yfmt: (v) => `${v}%` },
    { label: "Average spot on Google", value: (a, b) => (shown(a, b) ? spotWeight(a, b) / shown(a, b) : null), fmt: spot, whole: false,
      lowerIsBetter: true, flip: true, sub: "Lower is better" },
  ] });
}

// ---------- Tab 2: Website visits ----------

const CHANNELS = {
  "Direct": "Direct (typed in, or unknown)",
  "Organic Search": "Search engines (mostly Google)",
  "Email": "Email",
  "Referral": "Other websites",
  "Organic Social": "Social media (LinkedIn and others)",
  "AI Assistant": "AI tools (ChatGPT, Gemini, Perplexity)",
  "Unassigned": "Unlabelled",
  "Paid Search": "Paid search ads",
  "Paid Social": "Paid social ads",
  "Organic Shopping": "Shopping search",
  "Organic Video": "Video sites",
  "Display": "Display ads",
  "Cross-network": "Google ad network",
};
const channelName = (c) => CHANNELS[c] || c;

function renderVisits(d) {
  const src = "Source: Google Analytics, visits on opsera.ai only";
  const when = `${range(d.start_date, d.end_date)} (Pacific time)`;
  renderCta(d);
  load("clarity.json").then((c) => renderClarity(c, d)).catch(() => {});
  const t = d.totals;
  const email = d.channels.find((r) => r.sessionDefaultChannelGroup === "Email");
  $("visits-source").textContent = `${src}, ${when}.`;
  $("visits-cards").innerHTML =
    card("All visits", num(t.sessions), "Includes robots") +
    card("Engaged visits", num(t.engagedSessions), "Stayed 10+ seconds, saw 2+ pages, or filled a form") +
    card("Visits from email", num(email ? email.sessions : 0), email ? `${pct((email.engagedSessions / email.sessions) * 100, 0)} engaged` : "") +
    card("Share who engaged", pct((t.engagedSessions / t.sessions) * 100, 1)) +
    (t.userEngagementDuration != null ? card("Average engagement time per visit", dur(t.userEngagementDuration / t.sessions), "Time the page was in front of people, Google Analytics") : "");
  $("visits-more-cards").innerHTML = card("People visiting", num(t.totalUsers), "Includes robots");
  $("visits-more-source").textContent = `${src}, ${when}.`;

  $("visits-daily-source").textContent = `${src}, ${when}.`;
  const emailByDay = Object.fromEntries(d.channel_daily.filter((r) => r.sessionDefaultChannelGroup === "Email").map((r) => [r.date, r.sessions]));
  chart("visits-daily", (th) => ({
    type: "line", dates: d.daily.map((r) => [r.date, r.date]), 
    data: { labels: d.daily.map((r) => day(r.date)), datasets: [
      line("All visits", d.daily.map((r) => r.sessions), th.s[0]),
      line("Engaged visits", d.daily.map((r) => r.engagedSessions), th.s[1]),
      line("Visits from email", d.daily.map((r) => emailByDay[r.date] || 0), th.s[2]),
    ] },
  }));

  $("visits-channels-source").textContent = `${src}, ${when}.`;
  $("visits-channels-table-source").textContent = `${src}, ${when}.`;
  // Groups under 20 visits share one "Small sources" line; the Every source table still lists each one.
  const SMALL = 20;
  const small = d.channels.filter((r) => r.sessions < SMALL);
  const grouped = d.channels.filter((r) => r.sessions >= SMALL).map((r) => ({ ...r, name: channelName(r.sessionDefaultChannelGroup) }));
  if (small.length) {
    const add = (k) => small.reduce((t2, r) => t2 + r[k], 0);
    grouped.push({ name: `Small sources (under ${SMALL} visits each)`, sessions: add("sessions"), engagedSessions: add("engagedSessions"), totalUsers: null,
      averageSessionDuration: add("sessions") ? small.reduce((t2, r) => t2 + r.averageSessionDuration * r.sessions, 0) / add("sessions") : 0 });
  }
  const ch = grouped.map((r) => ({ ...r, engaged: (r.engagedSessions / r.sessions) * 100 }))
    .sort((a, b) => b.engagedSessions - a.engagedSessions);
  chart("visits-channels", (th) => ({
    type: "bar", horizontal: true,
    data: { labels: ch.map((r) => r.name), datasets: [
      bar("Engaged visits", ch.map((r) => r.engagedSessions), th.s[0]),
      bar("All visits", ch.map((r) => r.sessions), th.s[1]),
    ] },
  }));
  table($("visits-channels-table"), { rows: ch, sortKey: "engagedSessions", pageSize: 20, columns: [
    { key: "name", label: "Came from" },
    { key: "engagedSessions", label: "Engaged visits", num: true, fmt: num },
    { key: "sessions", label: "All visits", num: true, fmt: num },
    { key: "engaged", label: "Share who engaged", num: true, fmt: (v) => pct(v, 0) },
    { key: "totalUsers", label: "People", num: true, fmt: num },
    { key: "averageSessionDuration", label: "Average time", num: true, fmt: (v) => `${Math.round(v)}s` },
  ] });

  $("visits-sources-source").textContent = `${src}, ${when}.`;
  table($("visits-sources"), {
    rows: d.sources.map((r) => ({ ...r, name: channelName(r.sessionDefaultChannelGroup), engaged: (r.engagedSessions / r.sessions) * 100 })),
    search: "sources", sortKey: "engagedSessions", columns: [
      { key: "sessionSource", label: "Source", search: true },
      { key: "sessionMedium", label: "Type", search: true },
      { key: "name", label: "Group", search: true },
      { key: "engagedSessions", label: "Engaged visits", num: true, fmt: num },
      { key: "sessions", label: "All visits", num: true, fmt: num },
      { key: "engaged", label: "Share who engaged", num: true, fmt: (v) => pct(v, 0) },
    ] });

  $("visits-pages-source").textContent = `${src}, ${when}.`;
  table($("visits-pages"), { rows: d.pages.map((r) => ({ ...r, avgTime: r.engagement_seconds != null && r.views ? r.engagement_seconds / r.views : null })), search: "pages", sortKey: "views", columns: [
    { key: "page", label: "Page", search: true, fmt: opseraLink },
    { key: "views", label: "Times viewed", num: true, fmt: num },
    { key: "avgTime", label: "Average engagement time per view", num: true, fmt: dur },
  ] });

  const all = rangeSum(d.daily, "sessions"), engaged = rangeSum(d.daily, "engagedSessions");
  const robots = rangeSum(d.email_robots_daily || [], "robots");   // non-engaged visits with an email-robot sign (see fetch_data.py)
  const emailEngagedByDay = Object.fromEntries(d.channel_daily.filter((r) => r.sessionDefaultChannelGroup === "Email").map((r) => [r.date, r.engagedSessions]));
  const emailRows = d.daily.map((r) => ({ date: r.date, visits: emailByDay[r.date] || 0, engaged: emailEngagedByDay[r.date] || 0 }));
  const clean = (a, b) => all(a, b) - robots(a, b);   // visits without email robots: what the arrows follow (21 Dec 2026)
  const engagedClean = (a, b) => engaged(a, b) - rangeSum(d.email_robots_daily || [], "engaged_robots")(a, b);   // engaged link checkers out
  compare({ id: "visits", start: d.start_date, last: lastFullDayPacific(d.end_date, d.pulled_at),
    source: (a, b) => `${src}, ${range(a, b)} (Pacific time).`, metrics: [
      { label: "All visits", value: all, fmt: num, sub: "Includes robots", deltaBy: clean, deltaLabel: "Without email robots" },
      { label: "Engaged visits", value: engaged, fmt: num, sub: "Stayed 10+ seconds, saw 2+ pages, or filled a form. Includes email link checkers that look engaged",
        deltaBy: engagedClean, deltaLabel: "Without email robots" },
      { label: "Visits from email", value: rangeSum(emailRows, "visits"), fmt: num, sub: "Includes email link checkers",
        deltaBy: (a, b) => rangeSum(emailRows, "engaged")(a, b) - rangeSum(d.email_robots_daily || [], "engaged_robots")(a, b), deltaLabel: "Email visits without link checkers" },
      { label: "Share who engaged", value: (a, b) => (all(a, b) ? (engaged(a, b) / all(a, b)) * 100 : null), fmt: (v) => pct(v, 1), whole: false, yfmt: (v) => `${v}%`,
        sub: "Out of all visits", deltaBy: (a, b) => (clean(a, b) ? (engagedClean(a, b) / clean(a, b)) * 100 : null), deltaLabel: "Without email robots" },
      ...(d.daily.some((r) => r.userEngagementDuration != null) ? [{ label: "Average engagement time per visit",
        value: (a, b) => (all(a, b) ? rangeSum(d.daily, "userEngagementDuration")(a, b) / all(a, b) : null), fmt: dur, whole: false, yfmt: (v) => dur(v),
        // No arrow (Purav, 21 Dec 2026): Google Analytics can't split engagement time by engaged and not engaged visits, so the
        // robots' time can't be taken out exactly, and dividing all the time by visits without robots overstated it (33s for 14 to 20 Dec)
        noDelta: true,
        sub: "Time the page was in front of people, over all visits, robots included, as Google Analytics counts it. No arrow: Google Analytics can't split engagement time between engaged and not engaged visits, so the robots' time can't be taken out" }] : []),
    ] });
}

// ---------- Tab 3: Leads ----------

const LEAD_ORDER = ["demo", "contact", "events", "gartner_offer", "other"];
const LEAD_NOTES = {
  demo: "People who sent the form on /demo, each once a day. Not the demo request count, which comes from HubSpot",
  contact: "Form on /contact",
  events: "Event pages on the website",
  gartner_offer: "Form on /gartner-symposium/free-modernization",
  other: "Reports, webinars and other forms",
};

// Demo requests, one source everywhere (Purav, 16 Dec 2026): people added to the DG-Demo Requests campaign in HubSpot
// (data/demo_campaign.json), the same as the weekly post and the #demand-gen-team post. Google Analytics demo form sends
// show only under More detail, named "Demo form sends". No campaign file: the cards say there's no data, never a Google number.
const demoRequests = (dc) => (a, b) => (!dc || b < dc.start_date || a > dc.end_date ? null : rangeSum(dc.daily, "requests")(a, b));
const demoSource = (dc) => (dc ? `HubSpot, people added to the DG-Demo Requests campaign (synced from Salesforce), pulled ${dayYear(dc.pulled_at.slice(0, 10))}`
  : "HubSpot's DG-Demo Requests campaign, not pulled yet");
const DEMO_SENDS = "Demo form sends (Google Analytics)";

// "How did you hear about us?" (Purav, 22 Dec 2026): answers to the second form after the demo form, from HubSpot
// (demo_campaign.json heard_about, scripts/fetch_demo_campaign.py). AI Assistant always shows, even at 0. Answers count by
// the day they were given; answered and not answered count demo requests by the day they were made. Counts only.
function renderHeardAbout(dc) {
  const h = dc && dc.heard_about;
  if (!h) { $("leads-heard-panel").hidden = true; return; }
  const short = (o) => o.replace(/ \(e\.g\.?,? [^)]*\)/, "");
  const last = lastFullDayPacific(dc.end_date, dc.pulled_at);
  const ans = (o) => (a, b) => h.answers.filter((x) => x.answer === o && x.date >= a && x.date <= b).length;
  const asked = rangeSum(h.requests, "requests"), yes = rangeSum(h.requests, "answered");
  const outside = h.answers.filter((x) => !x.demo_request).length;
  compare({ id: "leads-heard", start: h.from, last,
    source: (a, b) => `Source: HubSpot, the "How did you learn about us?" field set by the second form, ${range(a, b)} (Pacific time). ` +
      `Answered and not answered count demo requests (people added to the DG-Demo Requests campaign) by the day they asked.`,
    metrics: [
      ...h.options.map((o) => ({ label: short(o), value: ans(o), fmt: num, noDelta: true, sub: o === h.options[0] ? "Shown even at 0" : "" })),
      { label: "Demo requests that answered", value: yes, fmt: num, noDelta: true },
      { label: "Demo requests that didn't answer", value: (a, b) => asked(a, b) - yes(a, b), fmt: num, noDelta: true },
    ] });
  $("leads-heard-note").textContent = `${outside ? `${num(outside)} answer${outside === 1 ? " came" : "s came"} from someone not in the DG-Demo Requests campaign: counted in the answers, not in answered or not answered. ` : ""}` +
    `The 5 demo requests added on 24 Nov include people who asked before the form went live, so they count as not answered unless they filled it in later.`;
}

function renderLeads(d, dc) {
  // In More detail, the demo line counts people who sent the demo form, each once a day (14 Dec 2026); the other lines are form fills
  const src = "Sources: Google Analytics and HubSpot form fills; demo form sends count people, each once a day";
  const when = `${range(d.start_date, d.end_date)} (Pacific time)`;
  const lineLabel = (k) => (k === "demo" ? DEMO_SENDS : d.lines[k].label);
  $("leads-source").textContent = `${src}, ${when}.`;
  const leadCard = (k) => card(lineLabel(k), num(d.lines[k].count), LEAD_NOTES[k]);
  $("leads-cards").innerHTML = ["demo", "events", "gartner_offer", "contact"].map(leadCard).join("");
  const jobs = (d.left_out || []).reduce((t, r) => t + r.count, 0);
  $("leads-more-cards").innerHTML = leadCard("other") + card("Job application form fills", num(jobs), "Not counted as leads");
  $("leads-more-source").textContent = `${src}, ${when}.`;

  $("leads-core-source").textContent = `${src}, ${when}.`;
  const removed = "We removed this form at the 30 Sep launch. Visitors now go to Book a demo.";
  const names = { "/": "Homepage", "/about": "About", "/platform": "Platform" };
  const core = [
    ...d.removed_form_pages.map((p) => ({ name: names[p] || p, page: p, status: removed })),
    { name: "Contact", page: "/contact", status: `${num(d.lines.contact.count)} form fill${d.lines.contact.count === 1 ? "" : "s"}, now sent to Book a demo` },
    { name: "Book a demo", page: "/demo", status: `${num(d.lines.demo.count)} demo form sends` },
  ];
  table($("leads-core"), { rows: core, columns: [
    { key: "name", label: "Page", sort: false },
    { key: "page", label: "Address", sort: false, fmt: opseraLink },
    { key: "status", label: "Form fills", sort: false },
  ] });

  // Monday-to-Sunday weeks, clipped to the date range.
  const weeks = {};
  for (const r of d.daily) {
    const dt = toDate(r.date), start = addDays(r.date, -((dt.getUTCDay() + 6) % 7));
    const w = weeks[start] || (weeks[start] = Object.fromEntries(LEAD_ORDER.map((k) => [k, 0])));
    LEAD_ORDER.forEach((k) => { w[k] += r[k] || 0; });
  }
  for (let s = addDays(d.start_date, -((toDate(d.start_date).getUTCDay() + 6) % 7)); s <= d.end_date; s = addDays(s, 7)) {
    weeks[s] = weeks[s] || Object.fromEntries(LEAD_ORDER.map((k) => [k, 0]));
  }
  const starts = Object.keys(weeks).sort();
  const label = (s) => { const a = s < d.start_date ? d.start_date : s, b = addDays(s, 6) > d.end_date ? d.end_date : addDays(s, 6); return `${day(a)} to ${day(b)}`; };
  $("leads-weekly-source").textContent = `${src}, ${when}.`;
  chart("leads-weekly", (th) => ({
    type: "bar", dates: starts.map((s) => [s, addDays(s, 6)]),
    data: { labels: starts.map(label), datasets: LEAD_ORDER.map((k, i) => bar(lineLabel(k), starts.map((s) => weeks[s][k]), th.s[i])) },
  }));

  $("leads-pages-source").textContent = `${src}, ${when}.`;
  const rows = LEAD_ORDER.flatMap((k) => d.lines[k].pages.map((p) => ({ line: lineLabel(k), page: p.page, count: p.count })));
  table($("leads-pages"), { rows, search: "pages", sortKey: "count", columns: [
    { key: "line", label: "Kind of form", search: true },
    { key: "page", label: "Page", search: true, fmt: opseraLink },
    { key: "count", label: "Form fills", num: true, fmt: num },
  ] });

  compare({ id: "leads", start: d.start_date, last: lastFullDayPacific(d.end_date, d.pulled_at),
    source: (a, b) => `Sources: demo requests from ${demoSource(dc)}; the other forms from Google Analytics and HubSpot form fills, ${range(a, b)} (Pacific time).`,
    metrics: [{ label: "Demo requests", value: demoRequests(dc), fmt: num, sub: "People added to the DG-Demo Requests campaign" },
      ...["events", "gartner_offer", "contact"].map((k) => ({ label: d.lines[k].label, value: rangeSum(d.daily, k), fmt: num }))] });

  // Demo requests by product, from the page before /demo (agreed 10 Nov 2026). The 5 groups add up to the demo requests.
  if (d.demo_by_product) compare({ id: "leads-demo-product", start: d.start_date, last: lastFullDayPacific(d.end_date, d.pulled_at),
    source: (a, b) => `Source: Google Analytics, people who sent the form on /demo, by the page before it, ${range(a, b)} (Pacific time). The 5 groups add up to the demo form sends, not to the demo requests.`,
    metrics: DEMO_PRODUCTS.map(([k, label, sub]) => ({ label, value: rangeSum(d.demo_by_product, k), fmt: num, sub })) });
}
const DEMO_PRODUCTS = [["forge", "Modernization (Forge)", "From a Forge page"], ["insights", "Insights", "From an Insights page"],
  ["home", "Homepage", "From the homepage"], ["other", "Other pages", "From any other page"], ["none", "No page recorded", "Came straight to /demo, or Google gave no page"]];

// What happened to demo requests: David's Salesforce export, by Lead Status (agreed 5 Nov 2026).
// The Google Analytics form count sits beside it, never added to it.
function renderDemoOutcomes(sf, leads) {
  const last = [sf.end_date, lastFullDayPacific(leads.end_date, leads.pulled_at)].sort()[0];
  const groups = [["qualified", "Qualified"], ["open", "Not reviewed yet"], ["contact", "Already a contact"], ["not_now", "Not now (nurture)"], ["disqualified", "Disqualified"]];
  const all = rangeSum(sf.daily, (r) => groups.reduce((t, [k]) => t + r[k], 0));
  const dq = rangeSum(sf.daily, "disqualified");
  compare({ id: "leads-demo", start: sf.start_date, last, fullPeriods: true,
    source: (a, b) => `Source: Salesforce campaign DG-Demo Requests, exported ${dayYear(sf.exported)}, ${range(a, b)}.`,
    metrics: [
      { label: "Demo requests in Salesforce", value: all, fmt: num },
      { label: "Not disqualified", value: (a, b) => all(a, b) - dq(a, b), fmt: num, noDelta: true, sub: "Every group below except Disqualified" },
      // no better or worse here: newer requests are often still open
      ...groups.map(([k, label]) => ({ label, value: rangeSum(sf.daily, k), fmt: num, noDelta: true })),
      { label: "Share disqualified", value: (a, b) => (all(a, b) ? (dq(a, b) / all(a, b)) * 100 : null), fmt: (v) => pct(v, 1), noDelta: true },
    ] });
  // X-Factor on its own (from the 5 Nov 2026 export). Every demo request gets X1 automatically, so X1 isn't a quality signal.
  $("leads-demo-x").hidden = !sf.has_x_factor;
  if (sf.has_x_factor) compare({ id: "leads-demo-x", start: sf.start_date, last, fullPeriods: true,
    source: (a, b) => `Source: Salesforce campaign DG-Demo Requests, X-Factor, exported ${dayYear(sf.exported)}, ${range(a, b)}.`,
    metrics: [["x1", "X1 Sales Ready", "Given to every demo request automatically, so not a sign of quality"], ["x2", "X2 Hot Lead"], ["x3", "X3 Mid-Quality"], ["x4", "X4 Basic Lead", "Counted as disqualified above"]]
      .map(([k, label, sub]) => ({ label, value: rangeSum(sf.daily, k), fmt: num, noDelta: true, sub })) });
  // Demo request to meeting to deal, against David's targets (agreed 19 Nov 2026). All from Salesforce exports, by request date.
  const fx = sf.funnel_exports;
  if (fx) {
    const met = rangeSum(sf.daily, "meeting"), onDeal = rangeSum(sf.daily, "deal"), both = rangeSum(sf.daily, "deal_after_meeting");
    const share = (n, d) => (a, b) => (d(a, b) ? (n(a, b) / d(a, b)) * 100 : null);
    compare({ id: "leads-funnel", start: sf.start_date, last, fullPeriods: true,
      source: (a, b) => `Sources: Salesforce campaign DG-Demo Requests (${dayYear(sf.exported)}), meetings exports (${fx.meetings.map(dayYear).join(", ")}), ` +
        `campaign touches (${dayYear(fx.campaign_touches)}) and opportunities (${dayYear(fx.opportunities)}), requests made ${range(a, b)}. Each person counts once. ` +
        // one source everywhere (16 Dec 2026): the exec card and the weekly post count the same campaign, pulled from HubSpot each Monday
        `The exec page's Demo requests card counts the same campaign, pulled from HubSpot each Monday, so the newest week can differ until this panel's next pull.`,
      metrics: [
        { label: "Demo requests", value: all, fmt: num, noDelta: true },
        { label: "Meeting set", value: met, fmt: num, noDelta: true, sub: "A meeting set on or after the request" },
        { label: "Share with a meeting", value: share(met, all), fmt: (v) => pct(v, 0), noDelta: true, sub: "Target: 40 to 50%" },
        { label: "Meeting set and on a deal", value: both, fmt: num, noDelta: true },
        { label: "Share of meetings to a deal", value: share(both, met), fmt: (v) => pct(v, 0), noDelta: true, sub: "Target: 50%" },
        { label: "On a deal", value: onDeal, fmt: num, noDelta: true, sub: "A contact on a deal created on or after the request, with or without a meeting" },
      ] });
  }
  $("leads-demo-note").textContent = "Qualified means a meeting is set or sales is engaging. Not reviewed yet means open, assigned or working. Already a contact means the person was in Salesforce before. " +
    (sf.has_x_factor ? "Disqualified means Lead Status Disqualified or X-Factor X4 Basic Lead, whatever the Lead Status. Each request counts once."
      : "X-Factor isn't in the export yet, so some disqualified ones may still count elsewhere.");
}

// ---------- LinkedIn: company page and Kumar, never mixed ----------

// Monday-to-Sunday weeks, clipped to the date range, for one LinkedIn source.
function weekly(rows, key, start, end) {
  const out = {};
  for (const r of rows) {
    const s = addDays(r.date, -((toDate(r.date).getUTCDay() + 6) % 7));
    out[s] = (out[s] || 0) + r[key];
  }
  return Object.keys(out).sort().map((s) => ({
    label: `${day(s < start ? start : s)} to ${day(addDays(s, 6) > end ? end : addDays(s, 6))}`, value: out[s], start: s, end: addDays(s, 6),
  }));
}

function metricChart(id, segId, rows, metrics, colors) {
  let m = Object.keys(metrics)[0];
  chart(id, (th) => ({
    type: "line", dates: rows.map((r) => [r.date, r.date]), 
    data: { labels: rows.map((r) => day(r.date)), datasets: metrics[m].map(([label, key], i) => line(label, rows.map((r) => r[key]), th.s[colors[i]])) },
  }));
  $(segId).addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    m = b.dataset.m;
    $(segId).querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    draw(charts.find((c) => c.id === id));
  });
}

const postLink = (v, r) => `<a href="${esc(r.link)}" target="_blank" rel="noopener">${esc(v)}</a>`;

function renderLinkedIn(d) {
  const when = range(d.start_date, d.end_date);
  const co = d.company, k = d.kumar;
  const coSrc = `Source: ${co.source}, ${range(co.start_date, co.end_date)}.`;
  const kSrc = `Source: ${k.source}, ${when}.`;
  const sum = (rows, key) => rows.reduce((a, r) => a + r[key], 0);

  $("li-k-key-cards").innerHTML =
    card("Times seen", num(k.seen)) +
    card("People reached", num(k.reached), "Members who saw a post") +
    card("Engagements", num(sum(k.daily, "engagements")), "Reactions, comments, shares and clicks") +
    card("Followers gained", num(sum(k.followers_daily, "gained")));
  $("li-k-key-source").textContent = kSrc;

  // Company page
  $("li-co-source").textContent = coSrc;
  const split = (key) => `Unpaid ${num(sum(co.daily, `${key}_unpaid`))}, paid ${num(sum(co.daily, `${key}_paid`))}`;
  $("li-co-cards").innerHTML =
    card("Times seen", num(sum(co.daily, "seen_total")), split("seen")) +
    card("Clicks", num(sum(co.daily, "clicks_total")), split("clicks")) +
    card("Reactions", num(sum(co.daily, "reactions_total")), split("reactions")) +
    card("Comments", num(sum(co.daily, "comments_total")), split("comments")) +
    card("Followers gained", num(sum(co.followers_daily, "gained"))) +
    card("Company page views", num(sum(co.visitors_daily, "views_total")), `Overview ${num(sum(co.visitors_daily, "views_overview"))}, Jobs ${num(sum(co.visitors_daily, "views_jobs"))}`);

  // Month on month, unpaid (agreed 6 Nov 2026). LinkedIn doesn't split page views into paid and unpaid.
  const mom = [["Times seen", co.daily, "seen_unpaid"], ["Clicks", co.daily, "clicks_unpaid"], ["Reactions", co.daily, "reactions_unpaid"], ["Company page views", co.visitors_daily, "views_total"]];
  const liMonths = [...new Set(co.daily.map((r) => r.date.slice(0, 7)))].sort();
  const whole = (m) => `${m}-01` >= co.start_date && monthEnd(`${m}-01`) <= co.end_date;
  const mSum = (rows, key, m) => rows.reduce((t, r) => (r.date.startsWith(m) ? t + (r[key] || 0) : t), 0);
  const change = (cur, prev) => (prev ? `${cur >= prev ? "+" : ""}${(((cur - prev) / prev) * 100).toFixed(1)}%` : "-");
  $("li-co-mom").innerHTML = `<div class="table-wrap"><table><thead><tr><th scope="col">Month</th>${mom.map(([label]) =>
    `<th class="num" scope="col">${label}</th><th class="num" scope="col">Change</th>`).join("")}</tr></thead><tbody>${liMonths.slice().reverse().map((m, i, list) => {
    const before = list[i + 1], both = before && whole(m) && whole(before);
    return `<tr><td>${esc(month(m))}${whole(m) ? "" : `, ${range(`${m}-01` < co.start_date ? co.start_date : `${m}-01`, monthEnd(`${m}-01`) > co.end_date ? co.end_date : monthEnd(`${m}-01`))} only`}</td>${mom.map(([, rows, key]) => {
      const cur = mSum(rows, key, m);
      return `<td class="num">${num(cur)}</td><td class="num">${both ? change(cur, mSum(rows, key, before)) : "-"}</td>`; }).join("")}</tr>`;
  }).join("")}</tbody></table></div>`;
  $("li-co-mom-source").textContent = `${coSrc} Times seen, clicks and reactions are unpaid. Company page views aren't split into paid and unpaid by LinkedIn. Change is against the month before, for full months only.`;

  metricChart("li-co-daily", "li-co-metric", co.daily, {
    seen: [["Times seen, unpaid", "seen_unpaid"], ["Times seen, paid", "seen_paid"]],
    clicks: [["Clicks, unpaid", "clicks_unpaid"], ["Clicks, paid", "clicks_paid"]],
    reactions: [["Reactions, unpaid", "reactions_unpaid"], ["Reactions, paid", "reactions_paid"]],
    comments: [["Comments, unpaid", "comments_unpaid"], ["Comments, paid", "comments_paid"]],
  }, [0, 1]);
  $("li-co-daily-source").textContent = coSrc;

  const coWeeks = weekly(co.followers_daily, "gained", co.start_date, co.end_date);
  chart("li-co-followers", (th) => ({
    type: "bar", dates: coWeeks.map((w) => [w.start, w.end]), data: { labels: coWeeks.map((w) => w.label), datasets: [bar("Followers gained", coWeeks.map((w) => w.value), th.s[0])] },
  }));
  $("li-co-followers-source").textContent = coSrc;

  chart("li-co-visits", (th) => ({
    type: "line",
    dates: co.visitors_daily.map((r) => [r.date, r.date]), data: { labels: co.visitors_daily.map((r) => day(r.date)), datasets: [
      line("All company page views", co.visitors_daily.map((r) => r.views_total), th.s[0]),
      line("Overview page views", co.visitors_daily.map((r) => r.views_overview), th.s[1]),
      line("Jobs page views", co.visitors_daily.map((r) => r.views_jobs), th.s[2]),
    ] },
  }));
  $("li-co-visits-source").textContent = coSrc;

  table($("li-co-posts"), { rows: co.posts, search: "posts", sortKey: "seen", columns: [
    { key: "title", label: "Post", search: true, fmt: postLink },
    { key: "created", label: "Posted on", fmt: (v) => dayYear(v) },
    { key: "seen", label: "Times seen", num: true, fmt: num },
    { key: "clicks", label: "Clicks", num: true, fmt: num },
    { key: "likes", label: "Likes", num: true, fmt: num },
    { key: "comments", label: "Comments", num: true, fmt: num },
  ] });
  $("li-co-posts-source").textContent = coSrc;

  const b = co.breakdowns;
  const order = ["job_function", "seniority", "company_size", "location", "industry"];
  $("li-co-breakdowns").innerHTML = order.map((key) => `<div><h4>${b[key].label}</h4><div id="li-bd-${key}"></div></div>`).join("");
  order.forEach((key) => table($(`li-bd-${key}`), { rows: b[key].top, pageSize: 10, columns: [
    { key: "name", label: b[key].label, sort: false },
    { key: "followers", label: "Followers", num: true, fmt: num, sort: false },
  ] }));
  $("li-co-breakdowns-source").textContent = `Source: ${co.source}, as exported on ${dayYear(co.breakdowns_as_of)}.`;

  // Kumar Chivukula
  $("li-k-source").textContent = kSrc;
  $("li-k-cards").innerHTML =
    card("Times seen", num(k.seen)) +
    card("People reached", num(k.reached), "Members who saw a post") +
    card("Engagements", num(sum(k.daily, "engagements")), "Reactions, comments, shares and clicks") +
    card("Followers gained", num(sum(k.followers_daily, "gained"))) +
    card("Total followers", num(k.total_followers), `On ${dayYear(k.total_followers_date)}`);

  metricChart("li-k-daily", "li-k-metric", k.daily, {
    seen: [["Times seen", "seen"]], engagements: [["Engagements", "engagements"]],
  }, [0]);
  $("li-k-daily-source").textContent = kSrc;

  const kWeeks = weekly(k.followers_daily, "gained", d.start_date, d.end_date);
  chart("li-k-followers", (th) => ({
    type: "bar", dates: kWeeks.map((w) => [w.start, w.end]), data: { labels: kWeeks.map((w) => w.label), datasets: [bar("Followers gained", kWeeks.map((w) => w.value), th.s[0])] },
  }));
  $("li-k-followers-source").textContent = kSrc;

  const topCols = (key, label) => [
    { key: "name", label: "Post", search: true, fmt: postLink },
    { key: "published", label: "Published", fmt: (v) => dayYear(v) },
    { key, label, num: true, fmt: num },
  ];
  table($("li-k-top-seen"), { rows: k.top_by_seen, search: "posts", sortKey: "seen", pageSize: 10, columns: topCols("seen", "Times seen") });
  table($("li-k-top-eng"), { rows: k.top_by_engagements, search: "posts", sortKey: "engagements", pageSize: 10, columns: topCols("engagements", "Engagements") });
  $("li-k-top-seen-source").textContent = kSrc;
  $("li-k-top-eng-source").textContent = kSrc;

  // Kumar's exports (October, then 18 Nov 2026): each export is its own period, shown one at a time, never added together
  const oct = d.kumar_october;
  const periods = Object.fromEntries(oct.periods.map((p) => [p.key, p]));
  // the buttons name each export by its dates
  $("li-ko-period").querySelectorAll("button").forEach((btn) => { if (periods[btn.dataset.p]) btn.textContent = periods[btn.dataset.p].label; });
  let period = periods.dec7d ? "dec7d" : periods.nov2_7d ? "nov2_7d" : periods.nov7d ? "nov7d" : "7d";   // the newest export first
  const drawPeriod = () => {
    const p = periods[period];
    const counting = (p.still_counting || oct.still_counting).map(dayYear).join(" and ");
    $("li-ko-counting").textContent = counting ? `LinkedIn was still counting ${counting} when we exported this, so its numbers may change.` : "";
    const pSrc = `Source: LinkedIn export, Kumar Chivukula's profile, ${range(p.start_date, p.end_date)}.`;
    $("li-ko-cards").innerHTML =
      card("Times seen", num(p.seen)) +
      card("People reached", num(p.reached), "Members who saw a post") +
      card("Engagements", num(sum(p.daily, "engagements")), "Reactions, comments, shares and clicks") +
      card("Followers gained", num(sum(p.followers_daily, "gained")));
    $("li-ko-more-cards").innerHTML = card("Total followers", num(p.total_followers), `On ${dayYear(p.total_followers_date)}`);
    ["li-ko-source", "li-ko-chart-source", "li-ko-more-source", "li-ko-top-seen-source", "li-ko-top-eng-source"].forEach((id) => { $(id).textContent = pSrc; });
    $("li-ko-top-title").textContent = `Top posts, ${p.label[0].toLowerCase()}${p.label.slice(1)}`;
    table($("li-ko-top-seen"), { rows: p.top_by_seen, search: "posts", sortKey: "seen", pageSize: 10, columns: topCols("seen", "Times seen") });
    table($("li-ko-top-eng"), { rows: p.top_by_engagements, search: "posts", sortKey: "engagements", pageSize: 10, columns: topCols("engagements", "Engagements") });
  };
  drawPeriod();
  chart("li-ko-chart", (th) => ({
    type: "bar", whole: true,
    dates: periods[period].daily.map((r) => [r.date, r.date]), data: { labels: periods[period].daily.map((r) => day(r.date)), datasets: [bar("Times seen", periods[period].daily.map((r) => r.seen), th.s[0])] },
  }));
  $("li-ko-period").addEventListener("click", (e) => {
    const btn = e.target.closest("button"); if (!btn) return;
    period = btn.dataset.p;
    $("li-ko-period").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === btn));
    drawPeriod(); draw(charts.find((c) => c.id === "li-ko-chart"));
  });

  compare({ id: "li-co", start: co.start_date, last: co.end_date, source: (a, b) => `Source: ${co.source}, ${range(a, b)}.`, metrics: [
    { label: "Times seen", value: rangeSum(co.daily, "seen_total"), fmt: num },
    { label: "Clicks", value: rangeSum(co.daily, "clicks_total"), fmt: num },
    { label: "Followers gained", value: rangeSum(co.followers_daily, "gained"), fmt: num },
    { label: "Posts published", value: rangeSum(co.posts.map((x) => ({ date: x.created })), () => 1), fmt: num },
  ] });

  const ka = d.kumar_all;
  const kLast = ka.still_counting.includes(ka.end_date) ? addDays(ka.end_date, -1) : ka.end_date;
  compare({ id: "li-k2", start: ka.start_date, last: kLast, source: (a, b) => `Source: ${k.source}, ${range(a, b)}.`, metrics: [
    { label: "Times seen", value: rangeSum(ka.daily, "seen"), fmt: num },
    { label: "Engagements", value: rangeSum(ka.daily, "engagements"), fmt: num },
    { label: "Followers gained", value: rangeSum(ka.followers_daily, "gained"), fmt: num },
  ] });
}

// Kumar's own posts and reposts: counted by month from his profile, two separate lines, never added together
// Visits from Kumar's tagged links (utm_content=kumar on his posts, utm_campaign=kumar on his profile button), split into the two (added 9 Nov 2026).
// Visits with the source "Kumar LinkedIn" (HubSpot-tracked links on his posts) count as his posts (7 Dec 2026).
function renderKumarLinks(ga) {
  const rows = ga.kumar_links || [], last = lastFullDayPacific(ga.end_date, ga.pulled_at);
  const q = periodsFor("cq", ga.start_date, last).cur;
  const sum = (where, a, b) => rows.reduce((t, r) => (r.date >= a && r.date <= b && (!where || r.where === where) ? t + r.visits : t), 0);
  $("li-kl-cards").innerHTML = [["From his posts", "posts"], ["From his profile button", "profile"], ["All", null]]
    .map(([label, w]) => card(`${label}, ${quarterName(q.start)}`, num(sum(w, q.start, q.end)))).join("");
  const first = rows.length ? weekStart(rows[0].date) : null, weeks = [];
  for (let w = first; w && w <= last; w = addDays(w, 7)) weeks.push(w);
  $("li-kl-weeks").innerHTML = weeks.length ? `<div class="table-wrap"><table><thead><tr><th scope="col">Week</th><th class="num" scope="col">His posts</th><th class="num" scope="col">Profile button</th></tr></thead><tbody>${
    weeks.slice().reverse().map((w) => { const e = addDays(w, 6) > last ? last : addDays(w, 6);
      return `<tr><td>${range(w, e)}</td><td class="num">${num(sum("posts", w, e))}</td><td class="num">${num(sum("profile", w, e))}</td></tr>`; }).join("")}</tbody></table></div>`
    : `<p class="muted">No visits from these links yet.</p>`;
  $("li-kl-source").textContent = `Source: Google Analytics, visits on opsera.ai only, ${range(ga.start_date, last)} (Pacific time). ${quarterName(q.start)} is ${range(q.start, q.end)}. ` +
    (rows.length ? `The first tagged visit was on ${dayYear(rows[0].date)}.` : "");
}

// Microsoft Clarity (added 10 Nov 2026): 1 pull a day, each covering the 24 hours before it. Clarity's sessions are shown next to
// Google Analytics visits for the same days, never added to them, so it's clear how much of the site Clarity sees.
// Shown first (Susmitha, 10 Nov 2026): the homepage and the 3 product pages with the most visits, 10 Aug to 9 Nov 2026.
// 17 Nov 2026: /platform now redirects to the homepage, so Agentic DevOps took its place (Purav). It was the most visited
// product or use case page after Forge and Unified Insights, 19 Oct to 15 Nov 2026 (199 visits in Google Analytics).
const CLARITY_FOCUS = [["/", "Homepage"], ["/forge", "Forge"], ["/agentic-devops", "Agentic DevOps"], ["/unified-insights", "Unified Insights"]];
const CLARITY_PROJECT = "zb2b12566l";
// Clarity's own heat map links filter on URL=2;6;<regex> (copied from Clarity on 10 Nov 2026). This regex takes the page with or
// without www, a trailing slash or a query, so each link opens that one page's heat map.
const clarityPageRegex = (page) => {
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return `^https://(www\\.)?opsera\\.ai${page === "/" ? "/" : `${esc(page)}/?`}(\\?.*)?$`;
};
// Opens the heat map on the same dates as the row: from 24 hours before the period's first pull to its last pull.
// Clarity shows 1 device type at a time, so the link opens on PC (heatmapDeviceType=2).
const clarityHeatmap = (page, days) => `https://clarity.microsoft.com/projects/view/${CLARITY_PROJECT}/heatmaps?date=Custom&start=${Date.parse(days[0].pulled_at) - 864e5}&end=${Date.parse(days[days.length - 1].pulled_at)}&heatmapType=0&heatmapDeviceType=2&URL=${encodeURIComponent(`2;6;${clarityPageRegex(page)}`)}`;
function renderClarity(c, ga) {
  if (!c?.days?.length) return;
  $("visits-clarity-panel").hidden = false;
  const last = lastFullDayPacific(ga.end_date, ga.pulled_at);
  const pageCell = (v) => `<a href="https://opsera.ai${encodeURI(v)}" target="_blank" rel="noopener">${esc(v)}</a>`;
  const fill = () => {
    const p = periodsFor(periodMode, ga.start_date, last).cur;   // the same period as the rest of the tab
    if (!p) return;
    const days = c.days.filter((x) => x.date >= p.start && x.date <= p.end);
    const pages = {};
    for (const x of days) for (const r of x.pages) {
      const g = pages[r.page] || (pages[r.page] = { page: r.page, sessions: 0, scrollSum: 0, scrollN: 0, rage: 0, dead: 0 });
      g.sessions += r.sessions; g.rage += r.rage_clicks; g.dead += r.dead_clicks;
      if (r.scroll_depth != null) { g.scrollSum += r.scroll_depth * Math.max(r.sessions, 1); g.scrollN += Math.max(r.sessions, 1); }
    }
    const list = Object.values(pages).map((g) => ({ ...g, scroll: g.scrollN ? g.scrollSum / g.scrollN : null }));
    const tot = (k) => list.reduce((t, g) => t + g[k], 0);
    const sN = list.reduce((t, g) => t + g.scrollN, 0), scroll = sN ? list.reduce((t, g) => t + g.scrollSum, 0) / sN : null;
    const covered = days.map((x) => addDays(x.date, -1)).filter((x) => x >= ga.start_date && x <= last);
    const gaVisits = ga.daily.filter((r) => covered.includes(r.date)).reduce((t, r) => t + r.sessions, 0);
    $("visits-clarity-title").textContent = `Heat map numbers, ${range(p.start, p.end)}`;
    $("visits-clarity-coverage").textContent = !days.length ? "No Clarity pull in this period yet. The daily pull started on 10 Nov 2026."
      : `Clarity recorded ${num(tot("sessions"))} sessions on the days pulled. Google Analytics counted ${num(gaVisits)} visits on the same days, so Clarity sees only part of the site.`;
    const byPage = Object.fromEntries(list.map((g) => [g.page, g]));
    table($("visits-clarity-focus"), { rows: CLARITY_FOCUS.map(([page, name]) => ({ name, page, ...(byPage[page] || { sessions: 0, scroll: null, rage: 0, dead: 0 }) })), columns: [
      { key: "name", label: "Page", sort: false, fmt: (v, r) => `${esc(v)}<br><a class="muted" href="https://opsera.ai${encodeURI(r.page)}" target="_blank" rel="noopener">${esc(r.page)}</a>`, csv: (r) => r.page },
      { key: "sessions", label: "Sessions", num: true, fmt: num, sort: false },
      { key: "scroll", label: "Scroll depth", num: true, fmt: (v) => (v == null ? "-" : `${v.toFixed(0)}%`), sort: false },
      { key: "rage", label: "Rage clicks", num: true, fmt: num, sort: false },
      { key: "dead", label: "Dead clicks", num: true, fmt: num, sort: false },
      { key: "page", label: "Heat map", sort: false, fmt: (v, r) => (r.sessions ? `<a href="${clarityHeatmap(v, days)}" target="_blank" rel="noopener">Open in Clarity</a>` : ""), csv: (r) => (r.sessions ? clarityHeatmap(r.page, days) : "") },
    ] });
    $("visits-clarity-cards").innerHTML = card("Clarity sessions", num(tot("sessions"))) +
      card("Average scroll depth", scroll == null ? "-" : `${scroll.toFixed(0)}%`, "How far down the page people got") +
      card("Rage clicks", num(tot("rage"))) + card("Dead clicks", num(tot("dead")));
    table($("visits-clarity-pages"), { rows: list, search: "pages", sortKey: "sessions", pageSize: 15, columns: [
      { key: "page", label: "Page", search: true, fmt: pageCell },
      { key: "sessions", label: "Sessions", num: true, fmt: num },
      { key: "scroll", label: "Scroll depth", num: true, fmt: (v) => (v == null ? "-" : `${v.toFixed(0)}%`) },
      { key: "rage", label: "Rage clicks", num: true, fmt: num },
      { key: "dead", label: "Dead clicks", num: true, fmt: num },
    ] });
    const allDays = c.days || [];
    // Hours between one pull's window and the next that Clarity never gave us: recorded from 8 Dec 2026, worked out from the pull times before
    const missed = days.reduce((t, x) => {
      if (x.hours_not_captured_before != null) return t + x.hours_not_captured_before;
      const i = allDays.indexOf(x);
      return i > 0 ? t + Math.max(0, (Date.parse(x.pulled_at) - Date.parse(allDays[i - 1].pulled_at)) / 36e5 - (x.window_hours || 24)) : t;
    }, 0);
    $("visits-clarity-source").textContent = days.length
      ? `Source: ${c.source}, ${range(days[0].date, days[days.length - 1].date)}. ${num(days.length)} pull${days.length === 1 ? "" : "s"} in this period, each covering the 24 to 72 hours before it. ` +
        (missed >= 1 ? `About ${num(missed)} hours between pulls weren't captured, so sessions are undercounted. ` : "") + "Page addresses without their query, so no email in a link is kept."
      : `Source: ${c.source}. No Clarity pulls in this period: Clarity numbers run from ${allDays.length ? dayYear(allDays[0].date) : "-"} to ${allDays.length ? dayYear(allDays[allDays.length - 1].date) : "-"}.`;
  };
  fill(); monthlyTabs.push(fill);
}

// CTA clicks (added 10 Nov 2026): cta_click from 30 Oct 2026, demo_click from 12 Oct 2026, file_download. Kinds are never added up.
const CTA_KINDS = { demo: "Demo button clicks", cta: "Other button clicks", download: "Downloads" };
const CTA_FROM = { demo: "2026-10-12", cta: "2026-10-30" };
function renderCta(d) {
  const cta = d.cta_clicks || [];
  if (!cta.length) return;
  $("visits-cta-panel").hidden = false;
  const last = lastFullDayPacific(d.end_date, d.pulled_at);
  const pageCell = (v) => `<a href="https://opsera.ai${encodeURI(v)}" target="_blank" rel="noopener">${esc(v)}</a>`;
  const fill = () => {
    const p = periodsFor(periodMode, d.start_date, last).cur;
    if (!p) return;
    const rows = cta.filter((r) => r.date >= p.start && r.date <= p.end);
    const buttons = {}, pages = {};
    for (const r of rows) {
      const b = buttons[`${r.kind}|${r.button}`] || (buttons[`${r.kind}|${r.button}`] = { button: r.button, kind: CTA_KINDS[r.kind], pages: new Set(), clicks: 0 });
      b.pages.add(r.page); b.clicks += r.clicks;
      const pg = pages[r.page] || (pages[r.page] = { page: r.page, demo: 0, cta: 0, download: 0 });
      pg[r.kind] += r.clicks;
    }
    $("visits-cta-title").textContent = `Button clicks: Book a demo and other buttons, ${range(p.start, p.end)}`;
    table($("visits-cta-buttons"), { rows: Object.values(buttons).map((b) => ({ ...b, pages: b.pages.size })), search: "buttons", sortKey: "clicks", pageSize: 15, columns: [
      { key: "button", label: "Button", search: true },
      { key: "kind", label: "Kind", search: true },
      { key: "pages", label: "Pages", num: true, fmt: num },
      { key: "clicks", label: "Clicks", num: true, fmt: num },
    ] });
    table($("visits-cta-pages"), { rows: Object.values(pages), search: "pages", sortKey: "demo", pageSize: 15, columns: [
      { key: "page", label: "Page", search: true, fmt: pageCell },
      ...Object.entries(CTA_KINDS).map(([k, label]) => ({ key: k, label, num: true, fmt: num })),
    ] });
    const late = Object.entries(CTA_FROM).filter(([, from]) => p.start < from).map(([k, from]) => `${CTA_KINDS[k].toLowerCase()} from ${dayYear(from)}`);
    $("visits-cta-source").textContent = `Source: Google Analytics click events on opsera.ai, ${range(p.start, p.end)} (Pacific time).` +
      (late.length ? ` The website started sending ${late.join(" and ")}, so earlier days have none.` : "");
  };
  fill(); monthlyTabs.push(fill);
}

function renderKumarPosts(kp) {
  const src = kp.as_of ? `Source: ${kp.source}, checked ${dayYear(kp.as_of)}. Months follow UTC.` : `Source: ${kp.source}`;
  const months = kp.months, cur = months[months.length - 1], prev = months[months.length - 2];
  const curName = `${monthName(cur.month + "-01")}${cur.so_far ? " so far" : ""}`;
  const fill = () => {
    $("li-k2-posts").innerHTML = [["Own posts", "own_posts"], ["Reposts", "reposts"]].map(([label, key]) =>
      card(`${label}, ${curName}`, num(cur[key]), `${monthName(prev.month + "-01")}: ${num(prev[key])}`)).join("");
    $("li-k2-posts-note").textContent = periodMode !== "month" ? "Apify counts posts by month, so the period switch doesn't change them." : "";
  };
  fill(); monthlyTabs.push(fill);
  $("li-k2-posts-source").textContent = src;
  table($("li-k2-posts-table"), { rows: months.map((m) => ({ ...m, name: `${monthName(m.month + "-01")} ${m.month.slice(0, 4)}${m.so_far ? " (so far)" : ""}` })), columns: [
    { key: "name", label: "Month", sort: false },
    { key: "own_posts", label: "Own posts", num: true, fmt: num, sort: false },
    { key: "reposts", label: "Reposts", num: true, fmt: num, sort: false },
  ] });
  $("li-k2-posts-table-source").textContent = src;
}

// Who a LinkedIn visit came from, the same 5 groups on every panel (agreed 24 Nov 2026; the rule is linkedin_group in fetch_data.py)
const LI_GROUPS = [["company", "Company page"], ["kumar", "Kumar"], ["people", "Other Opsera people"], ["ads", "LinkedIn ads"], ["untagged", "LinkedIn, account unknown"]];
// Visits to opsera.ai from all of LinkedIn by who sent them, lines never added together
function renderLinkedInVisits(ga) {
  const li = ga.linkedin;
  const GROUPS = LI_GROUPS;
  const src = "Source: Google Analytics, visits on opsera.ai only";
  const when = (a, b) => `${range(a, b)} (Pacific time)`;
  compare({ id: "li-web", together: true, start: ga.start_date, last: lastFullDayPacific(ga.end_date, ga.pulled_at),
    source: (a, b) => `${src}, ${when(a, b)}.`,
    metrics: GROUPS.map(([g, label]) => ({ label: `${label}: visits`, value: rangeSum(li.daily.filter((r) => r.group === g), "visits"), fmt: num })) });

  const all = (rows, g, key) => rows.filter((r) => r.group === g).reduce((t2, r) => t2 + r[key], 0);
  const forms = (g, line) => li.forms.filter((r) => r.group === g && r.line === line).reduce((t2, r) => t2 + r.count, 0);
  table($("li-web-groups"), { rows: GROUPS.map(([g, label]) => ({ name: label, visits: all(li.daily, g, "visits"), engaged: all(li.daily, g, "engaged"),
    demo: forms(g, "demo"), events: forms(g, "events"), gartner: forms(g, "gartner_offer"), contact: forms(g, "contact"), other: forms(g, "other") })),
    columns: [
      { key: "name", label: "From", sort: false },
      { key: "visits", label: "Visits", num: true, fmt: num, sort: false },
      { key: "engaged", label: "Engaged visits", num: true, fmt: num, sort: false },
      { key: "demo", label: "Demo requests", num: true, fmt: num, sort: false },
      { key: "events", label: "Event sign-ups", num: true, fmt: num, sort: false },
      { key: "gartner", label: "Gartner offer", num: true, fmt: num, sort: false },
      { key: "contact", label: "Contact forms", num: true, fmt: num, sort: false },
      { key: "other", label: "Other forms", num: true, fmt: num, sort: false },
    ] });
  $("li-web-groups-source").textContent = `Sources: Google Analytics and HubSpot form fills, ${when(ga.start_date, ga.end_date)}.`;
  const otherTags = li.tags.filter((r) => r.group === "untagged" && !["(referral)", "(not set)", ""].includes(r.sessionCampaignName));
  $("li-web-other-tags").textContent = otherTags.length
    ? `Account unknown also holds ${num(otherTags.reduce((t2, r) => t2 + r.visits, 0))} visits with other tags. The LinkedIn sources and tags table below lists them all.` : "";

  const groupName = Object.fromEntries(GROUPS);
  table($("li-web-landing"), { rows: li.landing.map((r) => ({ ...r, from: groupName[r.group] })), search: "pages", sortKey: "visits", columns: [
    { key: "page", label: "Landing page", search: true, fmt: opseraLink },
    { key: "from", label: "From", search: true },
    { key: "visits", label: "Visits", num: true, fmt: num },
    { key: "engaged", label: "Engaged visits", num: true, fmt: num },
  ] });
  $("li-web-landing-source").textContent = `${src}, ${when(ga.start_date, ga.end_date)}.`;
  table($("li-web-tags"), { rows: li.tags.map((r) => ({ ...r, from: groupName[r.group], campaign: r.sessionCampaignName || "(blank)", content: r.content || "(blank)" })), sortKey: "visits", columns: [
    { key: "sessionSource", label: "Source" },
    { key: "sessionMedium", label: "Type" },
    { key: "campaign", label: "utm_campaign" },
    { key: "content", label: "utm_content" },
    { key: "from", label: "Counted as" },
    { key: "visits", label: "Visits", num: true, fmt: num },
  ] });
  $("li-web-tags-source").textContent = `${src}, ${when(ga.start_date, ga.end_date)}. It counts ${li.sources_counted.slice(0, -1).join(", ")} and ${li.sources_counted.slice(-1)} as LinkedIn.`;
}

// ---------- Customer journey: visit -> demo page -> demo form (Google Analytics) -> contact -> meeting -> deal (HubSpot) ----------

const JOURNEY_CHANNELS = { all: "All", search: "Google search", linkedin: "LinkedIn", email: "Email", events: "Events",
  paid: "Paid ads", ai: "AI tools", youtube: "YouTube", direct: "Direct" };
// the same channels, written mid-sentence in funnel titles
const FUNNEL_NAMES = { all: "all channels", search: "Google search", linkedin: "LinkedIn", email: "email", events: "events",
  paid: "paid ads", ai: "AI tools", youtube: "YouTube", direct: "direct visits" };
const money = (v) => (v == null ? "-" : `$${nf.format(Math.round(v))}`);

function funnelHtml(steps) {
  const top = Math.max(1, ...steps.map((st) => st.value || 0));
  return steps.map((st, i) => {
    // widths on a log scale so the small steps at the end stay visible
    const w = st.value == null ? 12 : 12 + 88 * (Math.log10(st.value + 1) / Math.log10(top + 1));
    const prev = steps[i - 1];
    let dropText = "&nbsp;";
    if (i && prev.value && st.value != null && st.value > prev.value) dropText = st.higherNote || "Higher than the step above, because the tools count differently";
    else if (i && prev.value && st.value != null) dropText = `${Math.round((st.value / prev.value) * 100)}% of the step above`;
    const drop = i ? `<div class="funnel-step"><div></div><div class="funnel-drop">${dropText}</div></div>` : "";
    return `${drop}<div class="funnel-step"><div class="funnel-label">${st.label}<small>${st.src}</small></div>
      <div><div class="funnel-bar" style="width:${w}%">${st.value == null ? "-" : num(st.value)}</div>${st.extra && st.value ? `<div class="funnel-extra">${st.extra}</div>` : ""}</div></div>` +
      (st.note ? `<div class="funnel-step"><div></div><div class="funnel-note">${esc(st.note)}</div></div>` : "");
  }).join("");
}

// Deals are stored only as totals per week, month and 3 months (the page is public). Open, won and lost all count (agreed 9 Nov 2026).
// mode "all" adds up every month. Returns null when the period isn't one that's stored, such as a single day.
function dealsIn(hub, mode, a, keep = () => true, b = null) {
  const rows = { week: hub.deals_weekly, month: hub.deals_monthly, cq: hub.deals_monthly, quarter: hub.deals_quarters, all: hub.deals_monthly }[mode];
  if (!rows) return null;
  if (mode === "cq") {   // a fiscal quarter is its 3 stored months added up
    if (a !== quarterStart(a)) return null;
    if (b && b < quarterEnd(a) && b < hub.end_date && b !== monthEnd(b)) return null;   // part of a past month: deals are stored by month
    const end = quarterEnd(a) < hub.end_date ? quarterEnd(a) : hub.end_date;
    const out = { open_count: 0, open_amount: 0, won_count: 0, won_amount: 0, lost_count: 0, lost_amount: 0, start: a, end };
    rows.filter((r) => r.start >= a && r.start <= end && keep(r)).forEach((r) => ["open_count", "open_amount", "won_count", "won_amount", "lost_count", "lost_amount"].forEach((k) => { out[k] += r[k] || 0; }));
    return out;
  }
  if (mode === "week" && a !== weekStart(a)) return null;
  if (mode === "month" && a !== monthStart(a)) return null;
  let start = a;
  let end = mode === "week" ? addDays(a, 6) : mode === "month" ? (monthEnd(a) < hub.end_date ? monthEnd(a) : hub.end_date) : hub.end_date;
  if (mode === "quarter") {
    // the stored 3 months end on the HubSpot pull day; a funnel that ends a day or two earlier uses the nearest one
    const q = quarterOf(hub.end_date), n = Math.round((toDate(q.end) - toDate(q.start)) / 864e5);
    const p = { start: addDays(q.start, -(n + 1)), end: addDays(q.start, -1) };   // the same number of days (21 Dec 2026)
    const near = [q, p].find((x) => Math.abs(toDate(x.start) - toDate(a)) <= 7 * 864e5);
    if (!near) return null;
    ({ start, end } = near);
  }
  if (mode === "all") start = hub.start_date;
  const out = { open_count: 0, open_amount: 0, won_count: 0, won_amount: 0, lost_count: 0, lost_amount: 0, start, end };
  rows.filter((r) => (mode === "all" || r.start === start) && keep(r)).forEach((r) => ["open_count", "open_amount", "won_count", "won_amount", "lost_count", "lost_amount"].forEach((k) => { out[k] += r[k] || 0; }));
  return out;
}

// every deal created counts, open, won or lost (agreed 9 Nov 2026)
const dealSum = (d, k) => d[`open_${k}`] + d[`won_${k}`] + (d[`lost_${k}`] || 0);
const dealExtra = (d) => `${money(d.open_amount)} open, ${money(d.won_amount)} won, ${money(d.lost_amount || 0)} lost`;

// the deal step's note when the stored totals cover other dates than the rest of the funnel
const dealNote = (d, a, b) => (!d ? (periodMode === "cq" ? "We store deals as monthly totals, so there's no figure for part of a month."
  : "We store deals as weekly and monthly totals, so there's no figure for a single day.")
  : d.start !== a || d.end !== b ? `We store deals as weekly and monthly totals, so this step covers ${range(d.start, d.end)}.` : "");

// The Google Ads panel lives on the Campaigns tab and is drawn for that tab's dates
let adsDraw = null, adsPending = null;
function drawAdsFor(cur) { if (adsDraw) adsDraw(cur); else adsPending = cur; }

function renderJourney(ga, leads, hub, gsc) {
  const gaLast = lastFullDayPacific(ga.end_date, ga.pulled_at);
  const start = ga.start_date;
  const hubWhen = `updated ${dayYear(hub.pulled_at.slice(0, 10))}`;
  const booked = hub.meetings_daily.filter((r) => r.kind === "booked");

  // Top: marketing-driven demo requests, meetings and new pipeline, against the period before
  compare({ id: "journey", start, last: gaLast,
    source: (a, b) => `Sources: Google Analytics for demo requests and HubSpot for meetings and deals, ${range(a, b)} (Pacific time).`,
    metrics: [
      { label: "Demo form sends", value: rangeSum(leads.daily, "demo"), fmt: num, sub: "Website demo form, Google Analytics" },
      { label: "Meetings held", value: rangeSum(booked, "count"), fmt: num, sub: "With marketing contacts" },
      { label: "Pipeline created", value: (a, b) => { const d = dealsIn(hub, periodMode, a, undefined, b); return d ? dealSum(d, "amount") : null; }, fmt: money, sub: "Open, won and lost. HubSpot only sees deals with a marketing contact linked, so see Pipeline tab for the full number." },
      { label: "Won", value: (a, b) => dealsIn(hub, periodMode, a, undefined, b)?.won_amount ?? null, fmt: money },
    ] });

  // One funnel, for the chosen channel and the period the switch at the top is set to
  const step = (ch, a, b, mode) => {
    const inCh = (r) => ch === "all" || r.channel === ch;
    const inRange = (r) => r.date >= a && r.date <= b;
    const gaSum = (k) => ga.journey.filter((r) => r.channel === ch && inRange(r)).reduce((t2, r) => t2 + r[k], 0);
    const hubSum = (rows, k) => rows.filter((r) => inCh(r) && r.demo && inRange(r)).reduce((t2, r) => t2 + r[k], 0);
    // AI tools in HubSpot use the same source match as the AEO tab
    const aiSum = (rows, k, demoOnly) => rows.filter((r) => inRange(r) && (!demoOnly || r.demo)).reduce((t2, r) => t2 + r[k], 0);
    const contacts = ch === "ai" ? aiSum(hub.ai_contacts_daily, "count", true) : hubSum(hub.contacts_daily.filter((r) => r.line === "form"), "count");
    const d = dealsIn(hub, mode, a, (r) => r.demo && (ch === "all" || (ch === "ai" ? !!r.tool : r.channel === ch)), b);
    // the All funnel starts from the same visits total as the Website visits tab
    const visits = ch === "all" ? ga.daily.filter(inRange).reduce((t2, r) => t2 + r.sessions, 0) : gaSum("visits");
    const steps = [
      { label: "Visits", value: visits, src: "Google Analytics", higherNote: "Higher than clicks, because Google Analytics also counts return visits" },
      { label: "Saw the demo page", value: gaSum("demo_page"), src: "Google Analytics", note: "Visits, without email robots" },
      { label: "Filled the demo form", value: gaSum("demo_form"), src: "Google Analytics" },
      { label: "New contact", value: contacts, src: "HubSpot" },
      { label: "Meeting", value: hubSum(booked, "count"), src: "HubSpot",
        note: "Only meetings with demo form contacts. The top numbers count any marketing contact." },
      { label: "Deal", value: d ? dealSum(d, "count") : null, src: "HubSpot",
        extra: d ? dealExtra(d) : "",
        note: mode === "all" ? "" : dealNote(d, a, b) },
    ];
    if (ch === "search") {
      const g = gsc.daily.filter(inRange);
      steps.unshift({ label: "Showed up on Google", value: g.reduce((t2, r) => t2 + r.times_shown, 0), src: "Search Console" },
                    { label: "Clicked", value: g.reduce((t2, r) => t2 + r.clicks, 0), src: "Search Console" });
    }
    return steps;
  };
  let channel = JOURNEY_CHANNELS[view.channel] ? view.channel : "all";   // from the address, if it names one
  let month = "";   // a picked month ("2026-06-01"), or "" to follow the period switch
  // Google search ends every step on the last day Search Console covers, so all steps use the same dates
  const lastFor = (ch) => (ch === "search" && gsc.last_day_with_data < gaLast ? gsc.last_day_with_data : gaLast);
  const monthPick = $("journey-month");
  for (let m = monthStart(start); m <= gaLast; m = addDays(monthEnd(m), 1)) {
    monthPick.insertAdjacentHTML("beforeend", `<option value="${m}">${monthName(m)} ${m.slice(0, 4)}${monthEnd(m) > gaLast ? " (so far)" : ""}</option>`);
  }
  const drawFunnel = () => {
    const last = lastFor(channel);
    let cur, mode = periodMode;
    if (month) {
      cur = { start: month < start ? start : month, end: monthEnd(month) < last ? monthEnd(month) : last };
      mode = "month";
    } else {
      cur = periodsFor(periodMode, start, last).cur || { start, end: last };
    }
    const steps = step(channel, cur.start, cur.end, mode);
    $("journey-funnel-title").textContent = `Funnel for ${FUNNEL_NAMES[channel]}, ${range(cur.start, cur.end)}`;
    $("journey-funnel").innerHTML = funnelHtml(steps);
    const gscNote = channel === "search" ? "Search Console, " : "";
    $("journey-funnel-source").textContent = `Sources: ${gscNote}Google Analytics and HubSpot, ${range(cur.start, cur.end)} (Pacific time). Bars use a log scale.`;
    $("journey-linkedin").hidden = channel !== "linkedin";
    $("journey-linkedin-hint").textContent = {
      linkedin: "More detail splits these visits into company page, Kumar and untagged, post by post.",
      paid: "Google and HubSpot mark \"paid\" differently, so the steps don't line up." }[channel] || "";
    if (channel === "linkedin") charts.forEach((c) => c.instance && c.instance.resize());
  };
  // Google Ads by campaign (on the Campaigns tab, for that tab's dates). Spend and ad clicks come from Google Ads
  // through Google Analytics' link; visits and demo requests from Google Analytics. Rows stay per campaign.
  const ads = ga.google_ads_daily || [];
  const adsLast = ads.filter((r) => r.spend > 0).map((r) => r.date).sort().pop();
  const adTotals = (a, b) => {
    const by = {};
    for (const r of ads) {
      if (r.date < a || r.date > b) continue;
      const x = by[r.campaign] || (by[r.campaign] = { campaign: r.campaign, spend: 0, ad_clicks: 0, visits: 0, demo_requests: 0 });
      x.spend += r.spend; x.ad_clicks += r.ad_clicks; x.visits += r.visits; x.demo_requests += r.demo_requests;
    }
    return Object.values(by).map((x) => ({ ...x, per_demo: x.demo_requests ? x.spend / x.demo_requests : null }));
  };
  const adCards = (rows) => {
    const t = (k) => rows.reduce((s2, r) => s2 + r[k], 0);
    const demos = t("demo_requests");
    return card("Spend", money(t("spend"))) + card("Ad clicks", num(t("ad_clicks")), "Counted by Google Ads") +
      card("Visits from Google Ads", num(t("visits")), "Counted by Google Analytics") + card("Demo form sends", num(demos)) +
      card("Cost per demo request", demos ? money(t("spend") / demos) : "-", demos ? "" : "No demo requests from ads");
  };
  function drawAds(cur) {
    const rows = adTotals(cur.start, cur.end);
    $("journey-ads-title").textContent = `Google Ads by campaign, ${range(cur.start, cur.end)}`;
    const since = adTotals(start, gaLast), sinceSpend = since.reduce((s2, r) => s2 + r.spend, 0), sinceDemos = since.reduce((s2, r) => s2 + r.demo_requests, 0);
    const sinceLine = `Since ${dayYear(start)}: ${money(sinceSpend)} spent, ${num(sinceDemos)} demo request${sinceDemos === 1 ? "" : "s"} from ads.`;
    if (!rows.length) {
      $("journey-ads-cards").innerHTML = `<div class="card"><div class="label">No Google Ads in this period</div><div class="sub">${adsLast ? `The last ad spend was on ${dayYear(adsLast)}. ` : ""}${sinceLine}</div></div>`;
      $("journey-ads").innerHTML = "";
    } else {
      $("journey-ads-cards").innerHTML = adCards(rows);
      table($("journey-ads"), { rows, sortKey: "spend", columns: [
        { key: "campaign", label: "Campaign" },
        { key: "spend", label: "Spend", num: true, fmt: money },
        { key: "ad_clicks", label: "Ad clicks", num: true, fmt: num },
        { key: "visits", label: "Visits", num: true, fmt: num },
        { key: "demo_requests", label: "Demo form sends", num: true, fmt: num },
        { key: "per_demo", label: "Cost per demo request", num: true, fmt: (v) => (v == null ? "No demo requests" : money(v)) },
      ] });
      countUp($("journey-ads-cards"));
    }
    // brand search's ad clicks stopped arriving as visits on 16 Jun 2026 (found 28 Oct 2026)
    $("journey-ads-brand").hidden = !(cur.end >= "2026-06-16" && rows.some((r) => r.campaign === "Brand - Search - M+D"));
    $("journey-ads-source").textContent = `Source: Google Analytics, opsera.ai 2026, with spend and ad clicks from the linked Google Ads account, ${range(cur.start, cur.end)} (Pacific time). ${rows.length ? sinceLine : ""}`.trim();
  }
  adsDraw = drawAds;
  drawAds(adsPending || periodsFor(periodMode, start, gaLast).cur || { start, end: gaLast });
  if ([...monthPick.options].some((o) => o.value && o.value === view.funnelmonth)) { month = view.funnelmonth; monthPick.value = month; }
  $("journey-channel").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x.dataset.ch === channel));
  drawFunnel();
  // the period switch above takes over again from a picked month
  monthlyTabs.push(() => { month = ""; monthPick.value = ""; view.funnelmonth = ""; drawFunnel(); });
  monthPick.addEventListener("change", () => { month = monthPick.value; view.funnelmonth = month; saveView(); drawFunnel(); });
  $("journey-channel").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    channel = b.dataset.ch;
    view.channel = channel; saveView();
    $("journey-channel").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    drawFunnel();
  });

  // More detail
  table($("journey-channels"), { rows: Object.entries(JOURNEY_CHANNELS).map(([ch, name]) => {
    const st = step(ch, start, lastFor(ch), "all");
    return { name, visits: st[0].value, page: st[1].value, form: st[2].value, contact: st[3].value, meeting: st[4].value, deal: st[5].value };
  }), columns: [
    { key: "name", label: "Channel", sort: false },
    { key: "visits", label: "Visits", num: true, fmt: num, sort: false },
    { key: "page", label: "Demo page", num: true, fmt: num, sort: false },
    { key: "form", label: "Demo form", num: true, fmt: num, sort: false },
    { key: "contact", label: "Contact", num: true, fmt: num, sort: false },
    { key: "meeting", label: "Meeting", num: true, fmt: num, sort: false },
    { key: "deal", label: "Deal", num: true, fmt: num, sort: false },
  ] });
  $("journey-channels-source").textContent = `Sources: Google Analytics and HubSpot, ${range(start, gaLast)} (Pacific time). Google search stops at ${dayYear(lastFor("search"))}, the last day in Search Console.`;

  const gv = Object.fromEntries(ga.google_search_visits.map((r) => [r.kind, r.visits]));
  $("journey-google-visits").innerHTML = card("First visits", num(gv.new || 0)) + card("Return visits", num(gv.returning || 0)) +
    card("Not labelled", num((gv["(not set)"] || 0) + (gv[""] || 0)), "Almost none engaged");
  $("journey-google-visits-source").textContent = `Source: Google Analytics, Google organic visits from ${range(start, ga.end_date)} (Pacific time). Search Console counted ${num(gsc.daily.reduce((t2, r) => t2 + r.clicks, 0))} clicks from ${range(gsc.daily[0].date, gsc.last_day_with_data)}.${gscEarlyNote(gsc)}`;
  const mk = (k) => hub.meetings_daily.filter((r) => r.kind === k).reduce((t2, r) => t2 + r.count, 0);
  $("journey-meetings").innerHTML = card("Meetings held", num(mk("booked")), "After sign-up, through yesterday") +
    card("Upcoming", num(mk("upcoming")), "Booked for later") + card("With existing customers", num(mk("existing_customer")), "Left out") +
    card("Before sign-up", num(mk("before_signup")), "Not counted");
  $("journey-meetings-source").textContent = `Source: HubSpot calendar meetings since ${dayYear(start)}, ${hubWhen}. ${num(hub.meetings_all_calendar)} meetings in total.`;
  const dt2 = hub.deals_total;
  $("journey-deals").innerHTML = card("Open deals", num(dt2.open_count), `${money(dt2.open_amount)} pipeline. ${hub.deals_by_stage.map(([st, n]) => `${st}: ${n}`).join(", ")}`) +
    card("Won deals", num(dt2.won_count), money(dt2.won_amount)) +
    card("Lost deals", num(dt2.lost_count ?? hub.deals_lost.count), dt2.lost_amount == null ? "" : money(dt2.lost_amount)) +
    card("Older deals for these contacts", num(hub.existing_deals.count), `${money(hub.existing_deals.amount)}, from before sign-up. Not counted`);
  $("journey-deals-source").textContent = `Source: HubSpot deals created since ${dayYear(start)}, ${hubWhen}.`;
  // One line per marketing deal: where the person first came from, their first page and form, and the product
  const lines = hub.deal_lines || [];
  const pageCell = (v) => (v.startsWith("/") ? `<a href="https://opsera.ai${encodeURI(v)}" target="_blank" rel="noopener">${esc(v)}</a>` : esc(v));
  if (lines.length) {
    table($("journey-deal-lines"), { rows: lines.map((d) => ({ ...d, monthName: `${MONTH_NAMES[Number(d.month.slice(5, 7)) - 1]} ${d.month.slice(0, 4)}` })), pageSize: 25, columns: [
      { key: "monthName", label: "Month", sort: false },
      { key: "came_from", label: "First came from", sort: false },
      { key: "first_page", label: "First page", sort: false, fmt: pageCell },
      { key: "first_form", label: "First form", sort: false },
      { key: "product", label: "Product", sort: false },
      { key: "status", label: "Open, won or lost", sort: false },
      { key: "amount", label: "Amount", num: true, fmt: money, sort: false },
    ] });
  } else {
    $("journey-deal-lines").innerHTML = `<p class="muted">No marketing deals yet.</p>`;
  }
  const openSum = lines.filter((d) => d.status === "Open").reduce((t2, d) => t2 + d.amount, 0);
  const wonSum = lines.filter((d) => d.status === "Won").reduce((t2, d) => t2 + d.amount, 0);
  const lostSum = lines.filter((d) => d.status === "Lost").reduce((t2, d) => t2 + d.amount, 0);
  $("journey-deal-lines-source").textContent = `Source: HubSpot deals created since ${dayYear(start)}, ${hubWhen}. ${num(lines.length)} deals: ${money(openSum)} open, ${money(wonSum)} won and ${money(lostSum)} lost.`;
  const contacts = (line) => hub.contacts_daily.filter((r) => r.line === line).reduce((t2, r) => t2 + r.count, 0);
  $("journey-contacts").innerHTML = card("Form contacts", num(contacts("form")), `Demo form: ${num(hub.contacts_daily.filter((r) => r.line === "form" && r.demo).reduce((t2, r) => t2 + r.count, 0))}`) +
    card("Luma event sign-ups", num(contacts("luma")), "Imported from Luma") +
    card("Job applicants (people)", num(hub.job_applicants_left_out), "Not counted");
  $("journey-contacts-source").textContent = `Source: HubSpot contacts created by a form since ${dayYear(start)}, plus the Flutter Luma import. Updated ${dayYear(hub.pulled_at.slice(0, 10))}.`;
  table($("journey-contacts-table"), { rows: hub.first_forms.map(([form, n]) => ({ form, n })).filter((r) => !/job application/i.test(r.form)), sortKey: "n", columns: [
    { key: "form", label: "First form" }, { key: "n", label: "Contacts", num: true, fmt: num },
  ] });
  $("journey-contacts-table-source").textContent = `Source: HubSpot, ${hubWhen}.`;
  if (Array.isArray(hub.campaigns)) {
    table($("journey-campaigns"), { rows: hub.campaigns.filter((c) => /FY27|2026/i.test(c.name)), sortKey: "influencedContacts", columns: [
      { key: "name", label: "Campaign" },
      { key: "contactFirstTouch", label: "First touch", num: true, fmt: num },
      { key: "influencedContacts", label: "Influenced", num: true, fmt: num },
      { key: "influencedContacts_also_flutter_guests", label: "Also Flutter guests", num: true, fmt: num },
    ] });
    $("journey-campaigns-source").textContent = `Source: HubSpot, ${num(hub.campaigns_checked)} campaigns checked. Updated ${dayYear(hub.pulled_at.slice(0, 10))}.`;
  }
  table($("journey-li-fields"), { rows: hub.linkedin_fields.map(([field, n]) => ({ field, n })), sortKey: "n", columns: [
    { key: "field", label: "Matched on" }, { key: "n", label: "Contacts", num: true, fmt: num },
  ] });
  $("journey-li-fields-source").textContent = `Source: HubSpot, ${hubWhen}. ${num(hub.linkedin_contacts)} LinkedIn contacts. A contact matching several fields counts once.`;
}

// ---------- AEO: visits from AI tools, and what they led to ----------

const AI_TOOL_NAMES = { all: "All AI tools", chatgpt: "ChatGPT", gemini: "Gemini", perplexity: "Perplexity", claude: "Claude", copilot: "Copilot", other: "Other AI tools" };

// ---------- AI visibility: week by week, at the top of the AEO tab (added 16 Nov 2026) ----------
// Weeks run Monday to Sunday and carry their Sunday's date. Every number sits next to the average of the 4 weeks before it.
// Anything with under 4 weeks of data says "Not enough data yet" instead of a number.

const AIV_WEEKS = 12;        // weeks on the chart
const AIV_MIN_DAYS = 28;     // 4 weeks
const weekEnding = (s) => addDays(s, (7 - toDate(s).getUTCDay()) % 7);
const one = (v) => (Number.isInteger(v) ? num(v) : v.toFixed(1));
// change against the 4-week average: a percent once the average reaches 5, the plain difference below it
function aivDelta(cur, avg) {
  const diff = cur - avg;
  if (Math.abs(diff) < 0.05) return `<span class="delta flat">Level with the 4-week average of ${one(avg)}</span>`;
  const size = avg >= 5 ? `${Math.abs((diff / avg) * 100).toFixed(0)}%` : one(Math.abs(diff));
  return `<span class="delta ${diff > 0 ? "good" : "bad"}">${diff > 0 ? "Up" : "Down"} ${size} on the 4-week average of ${one(avg)}</span>`;
}
const aivWait = (text) => `<p><strong>Not enough data yet.</strong> ${text}</p>`;

// ChatGPT Business Hub (added 30 Nov 2026; clean Tuesday to Monday weeks from 2 Dec 2026): weekly mentions and clicks, entered by hand from the Hub. No topic percentages. The AEO tab's weekly rule:
// each week sits next to the average of the 4 weeks before it, and under 4 weeks of data says "Not enough data yet".
function renderChatgptHub(h) {
  const weeks = (h.weeks || []).slice().sort((a, b) => a.week_to.localeCompare(b.week_to));
  if (!weeks.length) { $("hub-panel").hidden = true; return; }
  const shown = (v) => (v == null ? "Not shown" : num(v));   // the Hub doesn't show every week's clicks; never estimated
  // A week still running (partial, with data_through; Purav, 7 Dec 2026) shows in the table only, never in the cards or averages
  const label = (w) => (w.week_from ? range(w.week_from, w.week_to) : `week to ${dayYear(w.week_to)}`)
    + (w.partial ? `, partial week, data through ${day(w.data_through)}` : "")
    + ((w.gap_days || []).length ? `, no mentions shown for ${w.gap_days.map(day).join(" and ")}` : "");   // a gap in the Hub, not a zero (21 Dec 2026)
  const all = weeks;
  const full = weeks.filter((w) => !w.partial);
  if (!full.length) { $("hub-panel").hidden = true; return; }
  const last = full[full.length - 1], before = full.slice(-5, -1);
  const avg = (k) => (before.length >= 4 && before.every((w) => w[k] != null) ? before.reduce((t, w) => t + w[k], 0) / before.length : null);
  const sub = (k) => (avg(k) == null ? `Not enough data yet: ${num(full.length)} full week${full.length === 1 ? "" : "s"} so far` : `4-week average before it: ${num(avg(k))}`);
  $("hub-cards").innerHTML = card(`Mentions, ${label(last)}`, num(last.mentions), sub("mentions")) +
    card(`Clicks, ${label(last)}`, shown(last.clicks), sub("clicks")) +
    card("Clicks per 100 mentions", last.mentions && last.clicks != null ? (last.clicks / last.mentions * 100).toFixed(1) : "-", "Same week");
  $("hub-weeks").innerHTML = `<div class="table-wrap"><table><thead><tr><th scope="col">Week</th><th class="num" scope="col">Mentions</th><th class="num" scope="col">Clicks</th></tr></thead><tbody>${
    weeks.slice().reverse().map((w) => `<tr><td>${label(w)}</td><td class="num">${num(w.mentions)}</td><td class="num">${shown(w.clicks)}</td></tr>`).join("")}</tbody></table></div>`;
  const latest = weeks.reduce((m, w) => (w.entered > m ? w.entered : m), "");
  $("hub-source").textContent = `Source: ${h.source}, ${range(weeks[0].week_from || weeks[0].week_to, all[all.length - 1].data_through || all[all.length - 1].week_to)}, entered by hand (latest ${dayYear(latest)}). ${(h.days || []).length ? "Days run on UTC; weeks run Tuesday to Monday, as the Hub gives them. " : ""}${h.note ? h.note + " " : ""}${(h.revisions || []).map((r) => r.text + " ").join("")}Never added to Google Analytics visits.`;
}

// AI fact pages (Purav, 22 Dec 2026): /ai-info, /llms.txt, /llms-full.txt and /site-knowledge.jsonld, from the day each
// went live. Bots from the AI bots property, people's page views from the main property; never added together.
function renderAiFactPages(ga) {
  const f = ga.ai && ga.ai.fact_pages;
  if (!f || !f.pages) { $("aif-panel").hidden = true; return; }
  const last = lastFullDayPacific(ga.end_date, ga.pulled_at);
  const lastWeek = weekEnding(last) === last ? last : addDays(weekEnding(last), -7);
  const wk = (end) => ({ start: addDays(end, -6), end });
  const cur = wk(lastWeek), prev = wk(addDays(lastWeek, -7));
  const users = new Set(f.user_bots);
  const sum = (rows, k, keep) => rows.filter(keep).reduce((s, r) => s + r[k], 0);
  const inW = (w) => (r) => r.date >= w.start && r.date <= w.end;
  const rows = f.pages.map((p) => {
    const b = f.bots.filter((r) => r.page === p.page && r.date <= last), v = f.views.filter((r) => r.page === p.page && r.date <= last);
    const byBot = {};
    b.forEach((r) => { byBot[r.bot] = (byBot[r.bot] || 0) + r.visits; });
    const isFile = p.page.includes(".");
    return { page: p.page, live: p.live, isFile, all: sum(b, "visits", () => true), user: sum(b, "visits", (r) => users.has(r.bot)),
      crawl: sum(b, "visits", (r) => !users.has(r.bot)), views: sum(v, "views", () => true), byBot,
      wkCur: sum(b, "visits", inW(cur)), wkPrev: sum(b, "visits", inW(prev)), prevPartial: p.live > prev.start, prevNone: p.live > prev.end,
      vCur: sum(v, "views", inW(cur)), vPrev: sum(v, "views", inW(prev)) };
  });
  const tracked = rows.filter((r) => !r.isFile);
  const t = (k) => tracked.reduce((s, r) => s + r[k], 0);
  // like with like: no arrow while the week before is only part of a week (a page went live during it)
  const isPartial = tracked.some((r) => r.prevPartial);
  const partial = isPartial ? ` (only from each page's live day, so no arrow)` : "";
  const arrow = (a, b) => (isPartial ? "" : cmpDelta(a, b));
  $("aif-cards").innerHTML = card(`AI tool visits, ${range(cur.start, cur.end)}`, num(t("wkCur")), `Week before: ${num(t("wkPrev"))}${partial}`, arrow(t("wkCur"), t("wkPrev"))) +
    card(`Opened for a user, ${range(cur.start, cur.end)}`, num(tracked.reduce((s, r) => s + sum(f.bots.filter((x) => x.page === r.page && users.has(x.bot)), "visits", inW(cur)), 0)),
      `Week before: ${num(tracked.reduce((s, r) => s + sum(f.bots.filter((x) => x.page === r.page && users.has(x.bot)), "visits", inW(prev)), 0))}`) +
    card(`Page views from people, ${range(cur.start, cur.end)}`, num(t("vCur")), `Week before: ${num(t("vPrev"))}${partial}`, arrow(t("vCur"), t("vPrev")));
  const dash = (r, v) => (r.isFile ? `<span class="muted">Not tracked</span>` : num(v));
  const trend = (r) => (r.isFile ? `<span class="muted">Not tracked</span>` : r.prevNone ? `${num(r.wkCur)} <span class="muted">(not live the week before)</span>`
    : `${num(r.wkCur)} against ${num(r.wkPrev)}${r.prevPartial ? ` <span class="muted">(from ${day(r.live)}, part of a week, so no arrow)</span>` : ` ${cmpDelta(r.wkCur, r.wkPrev).replace(/<\/?div[^>]*>/g, "")}`}`);
  table($("aif-table"), { rows, sortKey: "live", sortDir: 1, columns: [
    { key: "page", label: "Page", fmt: (v) => `<a href="https://opsera.ai${esc(v)}" target="_blank" rel="noopener">${esc(v)}</a>` },
    { key: "live", label: "Live since", fmt: (v) => dayYear(v) },
    { key: "all", label: "AI tool visits", num: true, fmt: (v, r) => dash(r, v) },
    { key: "user", label: "Opened for a user", num: true, fmt: (v, r) => dash(r, v) },
    { key: "crawl", label: "Crawlers", num: true, fmt: (v, r) => dash(r, v) },
    { key: "views", label: "Page views from people", num: true, fmt: (v, r) => dash(r, v) },
    { key: "wkCur", label: `AI tool visits, ${range(cur.start, cur.end)} against the week before`, num: true, fmt: (v, r) => trend(r) },
  ] });
  $("aif-bots").innerHTML = tracked.map((r) => `<p class="sub"><strong>${esc(r.page)}</strong>, by bot since ${day(r.live)}: ${Object.entries(r.byBot).sort((a, b) => b[1] - a[1])
    .map(([bot, n]) => `${esc(bot)} ${num(n)}${users.has(bot) ? " (opened for a user)" : ""}`).join(", ") || "none yet"}.</p>`).join("");
  $("aif-note").textContent = "The website's AI bot log only counts pages, so it skips any address with a dot in it, such as /llms.txt, /llms-full.txt and /site-knowledge.jsonld: their bot visits aren't recorded yet. People's page views can't be counted on them either, as the Google tag can't run inside a text or JSON file. Live dates are the days each page reached the website's main branch. Bots and people come from different Google Analytics properties and are never added together.";
  $("aif-source").textContent = `Sources: AI tool visits from Google Analytics property "Opsera – AI bots"; page views from people from Google Analytics, opsera.ai; each page from its live day to ${dayYear(last)} (Pacific time). Weeks run Monday to Sunday.`;
  countUp($("aif-cards"));
}

async function renderAiVisibility(ga) {
  const ai = ga.ai, last = lastFullDayPacific(ga.end_date, ga.pulled_at);
  const lastWeek = weekEnding(last) === last ? last : addDays(weekEnding(last), -7);   // the last full week
  const firstWeek = weekEnding(ga.start_date) === addDays(ga.start_date, 6) ? weekEnding(ga.start_date) : addDays(weekEnding(ga.start_date), 7);
  const weeks = [];
  for (let w = lastWeek; w >= firstWeek && weeks.length < AIV_WEEKS; w = addDays(w, -7)) weeks.unshift(w);
  const before = weeks.slice(-5, -1);   // the 4 weeks before the latest one
  const enough = weeks.length >= 5;
  const groups = [["chatgpt", "ChatGPT"], ["gemini", "Gemini"], ["perplexity", "Perplexity"], ["claude", "Claude"], ["others", "Others"]];
  const group = (tool) => (groups.some(([k]) => k === tool) ? tool : "others");

  // 1. visits by assistant
  const byWeek = {};
  ai.daily.forEach((r) => { const k = `${weekEnding(r.date)}|${group(r.tool)}`; byWeek[k] = (byWeek[k] || 0) + r.visits; });
  const visits = (w, g) => (g ? byWeek[`${w}|${g}`] || 0 : groups.reduce((t, [k]) => t + (byWeek[`${w}|${k}`] || 0), 0));
  const avg = (g) => before.reduce((t, w) => t + visits(w, g), 0) / 4;
  const src = "Source: Google Analytics, visits on opsera.ai only";
  if (!enough) {
    $("aiv-cards").innerHTML = aivWait("Week by week numbers need 5 full weeks of visits.");
  } else {
    $("aiv-week").textContent = `Week of ${range(addDays(lastWeek, -6), lastWeek)}, next to the average of the 4 weeks before it (${range(addDays(before[0], -6), before[3])}).`;
    $("aiv-cards").innerHTML = card("All AI assistants", num(visits(lastWeek)), "", aivDelta(visits(lastWeek), avg()))
      + groups.map(([k, name]) => card(name, num(visits(lastWeek, k)), k === "others" ? "Copilot and other AI tools" : "", aivDelta(visits(lastWeek, k), avg(k)))).join("");
    chart("aiv-chart", (t) => ({ type: "line", whole: true, ytitle: "Visits in the week",
      dates: weeks.map((w) => [addDays(w, -6), w]),
      data: { labels: weeks.map(day), datasets: groups.map(([k, name], i) => line(name, weeks.map((w) => visits(w, k)), t.s[i])) },
      tooltip: { title: (items) => `Week of ${range(addDays(weeks[items[0].dataIndex], -6), weeks[items[0].dataIndex])}` } }));
  }
  $("aiv-visits-source").textContent = `${src}, weeks from Monday to Sunday, ${range(addDays(weeks[0], -6), lastWeek)} (Pacific time). The chart shows each week under its Sunday.`;

  // 2. landing pages
  const lw = (ai.landing_weekly || []).filter((r) => r.week <= lastWeek);
  const pages = {};
  lw.forEach((r) => {
    if (r.week !== lastWeek && !before.includes(r.week)) return;
    const x = pages[r.page] = pages[r.page] || { page: r.page, now: 0, past: 0, tools: {} };
    if (r.week === lastWeek) { x.now += r.visits; x.tools[group(r.tool)] = (x.tools[group(r.tool)] || 0) + r.visits; } else x.past += r.visits;
  });
  const pageRows = Object.values(pages).map((x) => ({ ...x, avg: x.past / 4, diff: x.now - x.past / 4,
    from: groups.filter(([k]) => x.tools[k]).map(([k, name]) => `${name} ${num(x.tools[k])}`).join(", ") }));
  if (!enough || !lw.length) {
    $("aiv-pages").innerHTML = aivWait("Pages by week need 5 full weeks of visits.");
  } else {
    table($("aiv-pages"), { rows: pageRows, search: "pages", sortKey: "now", pageSize: 10, columns: [
      { key: "page", label: "Landing page", search: true, fmt: (v) => (v === "(not set)" ? "Page not recorded by Google Analytics" : opseraLink(v)) },
      { key: "now", label: `Week to ${day(lastWeek)}`, num: true, fmt: num },
      { key: "from", label: "From", sort: false, fmt: (v) => esc(v || "-") },
      { key: "avg", label: "4-week average", num: true, fmt: one },
      { key: "diff", label: "Change", num: true, fmt: (v, r) => aivDelta(r.now, r.avg).replace(/ on the 4-week average of [\d.,]+| with the 4-week average of [\d.,]+/, "") },
    ] });
  }
  $("aiv-pages-source").textContent = `${src}, the first page of each AI visit, week of ${range(addDays(lastWeek, -6), lastWeek)} against ${range(addDays(before[0] || lastWeek, -6), before[3] || lastWeek)} (Pacific time). Most pages get 1 or 2 AI visits a week, so the change is a count, not a percent.`;

  // 3. AI answers (Ahrefs Brand Radar; data/ai_answers.json comes from scripts/fetch_ai_answers.py once the
  // AHREFS_API_KEY secret exists, and is filled by hand through Claude Code until then).
  // Questions without "Opsera" in them come first: they show whether AI brings us up on its own.
  try {
    const ans = await load("ai_answers.json");
    const days = Math.round((toDate(ans.last_check) - toDate(ans.first_check)) / 864e5) + 1;
    const names = ans.assistants.map((a) => a.name).join(" and ");
    // A question with a "group" (e.g. GrowthSpree's set, from 16 Dec 2026) shows in its own table, after ours
    const ours = ans.prompts.filter((p) => !p.group);
    const groups = [...new Set(ans.prompts.filter((p) => p.group).map((p) => p.group))];
    const halves = [
      { id: "aiv-answers-without", rows: ours.filter((p) => !p.names_opsera), title: 'Questions without "Opsera" in them',
        note: "These show whether AI brings up Opsera on its own." },
      { id: "aiv-answers-with", rows: ours.filter((p) => p.names_opsera), title: 'Questions with "Opsera" in them',
        note: "These show whether AI knows Opsera once someone asks about us by name." },
      ...groups.map((g, n) => ({ id: `aiv-answers-group-${n}`, rows: ans.prompts.filter((p) => p.group === g), title: g,
        note: (ans.group_notes || {})[g] || "" })),
    ];
    const wait = days < AIV_MIN_DAYS;
    $("aiv-answers").innerHTML = `<p class="note-inline"><strong>Covers ${names} only.</strong> We don't check Gemini, Perplexity, Claude or Copilot answers.</p>`
      + (wait ? aivWait(`We have ${num(days)} days of checks, from ${day(ans.first_check)} to ${dayYear(ans.last_check)}. Counts for each question start on ${dayYear(addDays(ans.first_check, AIV_MIN_DAYS))}, once 4 weeks of checks are in.`) : "")
      + halves.map((g) => `<h4>${g.title} (${num(g.rows.length)})</h4><p class="note-inline">${g.note}</p>`
        + (wait ? `<ul>${g.rows.map((p) => `<li>${esc(p.question)}</li>`).join("")}</ul>` : `<div id="${g.id}"></div>`)).join("");
    if (!wait) {
      // 1 character per day: 1 = named Opsera, 0 = didn't, - = no check ran
      const last = (str) => [...str.slice(-AIV_MIN_DAYS)].filter((c) => c !== "-");
      halves.forEach((g) => table($(g.id), { rows: g.rows.map((p) => ({ question: p.question, first_check: p.first_check,
        ...Object.fromEntries(ans.assistants.map((a) => [a.key, last(p.checks[a.key]).filter((c) => c === "1").length])),
        ...Object.fromEntries(ans.assistants.map((a) => [a.key + "_of", last(p.checks[a.key]).length])) })), sortKey: ans.assistants[0].key, pageSize: 20, columns: [
        { key: "question", label: "Question", fmt: (v, r) => esc(v) + (r.first_check ? `<div class="muted small">Checked from ${esc(dayYear(r.first_check))}</div>` : "") },
        ...ans.assistants.map((a) => ({ key: a.key, label: `${a.name}: answers naming Opsera`, num: true, fmt: (v, r) => `${num(v)} of the last ${num(r[a.key + "_of"])} checks` })),
      ] }));
    }
    $("aiv-answers-source").textContent = `Source: ${ans.source}, 1 check a day for each question on ${names} only, ${range(ans.first_check, ans.last_check)}. ${ans.by_hand === false ? "Updated" : "Updated by hand"} on ${dayYear(ans.pulled)}. A check counts when the answer names Opsera.${ans.revised_note ? ` ${ans.revised_note}` : ""}`;
  } catch (e) {
    $("aiv-answers").innerHTML = aivWait("The AI answer checks didn't load.");
  }

  // 4. AI bots (the website's server sends each bot visit to Google Analytics; bots are never added to people's visits)
  const bots = ai.bots || { daily: [], pages: [] };
  const botDays = bots.daily.length ? Math.round((toDate(bots.to) - toDate(bots.daily[0].date)) / 864e5) + 1 : 0;
  if (!bots.daily.length) {
    $("aiv-bots").innerHTML = aivWait(`Google Analytics returned no AI bot visits${bots.from ? ` from ${day(bots.from)} to ${dayYear(bots.to)}` : ""}.`);
  } else if (botDays < AIV_MIN_DAYS) {
    // under 4 weeks: a plain table by bot, no trend yet (Purav, 17 Nov 2026)
    const total = {};
    bots.daily.forEach((r) => { total[r.bot] = (total[r.bot] || 0) + r.visits; });
    const all = Object.values(total).reduce((a, b) => a + b, 0);
    $("aiv-bots").innerHTML = `<p><strong>${num(all)} bot visits</strong> from ${range(bots.daily[0].date, bots.to)} (${num(botDays)} days). The weekly trend starts after ${dayYear(addDays(bots.daily[0].date, AIV_MIN_DAYS - 1))}, once 4 weeks are in.</p><div id="aiv-bots-table"></div>`;
    table($("aiv-bots-table"), { rows: Object.entries(total).map(([bot, visits]) => ({ bot, visits, share: visits / all })), sortKey: "visits", pageSize: 20, columns: [
      { key: "bot", label: "Bot" }, { key: "visits", label: "Bot visits", num: true, fmt: num }, { key: "share", label: "Share of bot visits", num: true, fmt: (v) => `${(v * 100).toFixed(1)}%` },
    ] });
  } else {
    const total = {}, wk = {};
    bots.daily.forEach((r) => { total[r.bot] = (total[r.bot] || 0) + r.visits; });
    const top = Object.keys(total).sort((a, b) => total[b] - total[a]).slice(0, 4);
    const bg = (b) => (top.includes(b) ? b : "Other bots");
    bots.daily.forEach((r) => { const k = `${weekEnding(r.date)}|${bg(r.bot)}`; wk[k] = (wk[k] || 0) + r.visits; });
    const bw = weeks.filter((w) => addDays(w, -6) >= bots.daily[0].date);
    const names = Object.keys(total).length > 4 ? [...top, "Other bots"] : top;
    $("aiv-bots").innerHTML = `<div class="chart-box short"><canvas id="aiv-bots-chart" aria-label="AI bot visits week by week"></canvas></div><div id="aiv-bots-pages"></div>`;
    chart("aiv-bots-chart", (t) => ({ type: "line", whole: true, ytitle: "Bot visits in the week",
      data: { labels: bw.map(day), datasets: names.map((b, i) => line(b, bw.map((w) => wk[`${w}|${b}`] || 0), t.s[i])) } }));
    table($("aiv-bots-pages"), { rows: bots.pages, search: "pages", sortKey: "visits", pageSize: 10, columns: [
      { key: "page", label: "Page", search: true, fmt: opseraLink }, { key: "bot", label: "Bot", search: true }, { key: "visits", label: "Bot visits", num: true, fmt: num },
    ] });
  }
  const gaps = bots.plain_total_gaps || [];
  const gapDays = gaps.length > 1 ? `${gaps.slice(0, -1).map(day).join(", ")} and ${day(gaps[gaps.length - 1])}` : gaps.map(day).join("");
  $("aiv-bots-source").textContent = `Source: ${bots.source || "Google Analytics"}${bots.daily.length ? `, ${range(bots.daily[0].date, bots.to)}` : ""}. The website's server sends each bot visit. `
    + (gaps.length ? `Google Analytics' plain total leaves out ${gapDays}. These numbers use the count by bot, which includes it. ` : "")
    + "Bots are programs, not people, so they are never added to visits.";
}

function renderAeo(ga, hub) {
  renderAiVisibility(ga).catch((e) => console.error("AI visibility", e));
  renderAiFactPages(ga);
  load("chatgpt_hub.json").then(renderChatgptHub).catch(() => { $("hub-panel").hidden = true; });
  const ai = ga.ai;
  const start = ga.start_date, last = lastFullDayPacific(ga.end_date, ga.pulled_at);
  const src = "Source: Google Analytics, visits on opsera.ai only";
  let tool = "all";
  const pick = (rows) => rows.filter((r) => tool === "all" || r.tool === tool);
  const spec = { id: "aeo", start, last, source: (a, b) => `${src}, ${tool === "all" ? "all AI tools" : AI_TOOL_NAMES[tool]}, ${range(a, b)} (Pacific time).`,
    metrics: [
      { label: "Visits from AI tools", value: (a, b) => rangeSum(pick(ai.daily), "visits")(a, b), fmt: num },
      { label: "Engaged visits", value: (a, b) => rangeSum(pick(ai.daily), "engaged")(a, b), fmt: num },
      { label: "Demo form sends", value: (a, b) => rangeSum(pick(ai.daily), "demo_form")(a, b), fmt: num, sub: "Website demo form, Google Analytics" },
    ] };
  compare(spec);
  const drawFunnel = () => {
    const p = periodsFor(periodMode, start, last);
    const cur = p.cur || { start, end: last };
    const inRange = (r) => r.date >= cur.start && r.date <= cur.end;
    const sum = (rows, k) => pick(rows).filter(inRange).reduce((t2, r) => t2 + r[k], 0);
    $("aeo-funnel-title").textContent = `Funnel for ${tool === "all" ? "all AI tools" : AI_TOOL_NAMES[tool]}, ${range(cur.start, cur.end)}`;
    $("aeo-funnel").innerHTML = funnelHtml([
      { label: "AI visit", value: sum(ai.daily, "visits"), src: "Google Analytics" },
      { label: "Saw the demo page", value: sum(ai.daily, "demo_page"), src: "Google Analytics" },
      { label: "Filled the demo form", value: sum(ai.daily, "demo_form"), src: "Google Analytics" },
      { label: "New contact", value: sum(hub.ai_contacts_daily.filter((r) => r.demo), "count"), src: "HubSpot" },
      (() => {
        const d = dealsIn(hub, periodMode, cur.start, (r) => r.demo && (tool === "all" ? !!r.tool : r.tool === tool));
        return { label: "Deal", value: d ? dealSum(d, "count") : null, src: "HubSpot", extra: d ? dealExtra(d) : "",
          note: dealNote(d, cur.start, cur.end) };
      })(),
    ]);
    $("aeo-funnel-source").textContent = `Sources: Google Analytics and HubSpot, ${range(cur.start, cur.end)} (Pacific time). Bars use a log scale.`;
  };
  drawFunnel(); monthlyTabs.push(drawFunnel);
  $("aeo-tool").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    tool = b.dataset.tool;
    $("aeo-tool").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    fillCompare(spec); drawFunnel();
  });

  // More detail
  const tools = Object.keys(AI_TOOL_NAMES).filter((t) => t !== "all" && (t !== "other" || ai.daily.some((r) => r.tool === "other")));
  table($("aeo-tools"), { rows: tools.map((t) => {
    const rows = ai.daily.filter((r) => r.tool === t);
    const s2 = (k) => rows.reduce((t2, r) => t2 + r[k], 0);
    return { name: AI_TOOL_NAMES[t], visits: s2("visits"), engaged: s2("engaged"), page: s2("demo_page"), form: s2("demo_form"),
      contact: hub.ai_contacts_daily.filter((r) => r.tool === t && r.demo).reduce((t2, r) => t2 + r.count, 0) };
  }), sortKey: "visits", columns: [
    { key: "name", label: "AI tool" },
    { key: "visits", label: "Visits", num: true, fmt: num },
    { key: "engaged", label: "Engaged", num: true, fmt: num },
    { key: "page", label: "Demo page", num: true, fmt: num },
    { key: "form", label: "Demo form", num: true, fmt: num },
    { key: "contact", label: "Contact", num: true, fmt: num },
  ] });
  $("aeo-tools-source").textContent = `Sources: Google Analytics and HubSpot for contacts, ${range(start, last)} (Pacific time).`;
  table($("aeo-landing"), { rows: ai.landing.map((r) => ({ ...r, name: AI_TOOL_NAMES[r.tool] })), search: "pages", sortKey: "visits", columns: [
    { key: "page", label: "Landing page", search: true, fmt: opseraLink },
    { key: "name", label: "AI tool", search: true },
    { key: "visits", label: "Visits", num: true, fmt: num },
    { key: "engaged", label: "Engaged", num: true, fmt: num },
  ] });
  $("aeo-landing-source").textContent = `${src}, ${range(start, ga.end_date)} (Pacific time).`;
  table($("aeo-sources"), { rows: ai.sources.map((r) => ({ ...r, name: AI_TOOL_NAMES[r.tool] })), sortKey: "name", sortDir: 1, columns: [
    { key: "source", label: "Source in Google Analytics" }, { key: "name", label: "Counted as" },
  ] });
  $("aeo-sources-source").textContent = `${src}, ${range(start, ga.end_date)}.`;
}

function renderLeadsHubspot(hub) {
  $("leads-hubspot-events").innerHTML = hub.events.map((e) => card(e.label, num(e.members),
    [e.note, e.joined_daily.length ? `Added ${e.joined_daily.length > 1 ? `${dayYear(e.joined_daily[0].date)} to ${dayYear(e.joined_daily[e.joined_daily.length - 1].date)}` : dayYear(e.joined_daily[0].date)}` : ""].filter(Boolean).join(". "))).join("");
  $("leads-hubspot-events-source").textContent = `Source: HubSpot lists, updated ${dayYear(hub.pulled_at.slice(0, 10))}.`;
  renderDemoUseCase(hub);
}

// Demo requests by product, from the demo form's own "Primary use case" field in HubSpot (agreed 18 Nov 2026). Each HubSpot
// value sits in 1 group, so the groups add up to the HubSpot demo requests. HubSpot counts people, Google Analytics counts form
// fills, so the 2 totals differ and are never added together. The field started at the end of June 2026.
const DEMO_USE_CASES = [["Forge", ["Forge", "Brickforge"]], ["Unified Insights", ["Unified Insights"]], ["Agents", ["Agents", "AgentForge"]],
  ["Pipelines", ["Pipelines"]], ["Salesforce", ["Salesforce"]], ["Copilot", ["Copilot"]],
  ["Other", ["Migration", "Appfire Flow Migration", "Gartner Xpo Meet", "Other"]], ["Not filled in", ["Not filled in"]]];
const demoUseCase = (rows, values) => rangeSum(rows, (r) => (values.includes(r.use_case) ? r.count : 0));
function renderDemoUseCase(hub) {
  const rows = hub.demo_use_case_daily;
  if (!rows) { $("leads-demo-usecase-panel").hidden = true; return; }
  compare({ id: "leads-demo-usecase", start: "2026-07-01", last: hub.end_date,
    source: (a, b) => `Source: HubSpot, people whose latest form was the demo form, by its "Primary use case" field, ${range(a, b)}. ` +
      `Total ${num(rangeSum(rows, "count")(a, b))}. The field started at the end of June 2026. Google Analytics counts form fills, so its demo count differs.`,
    metrics: DEMO_USE_CASES.map(([label, values]) => ({ label, value: demoUseCase(rows, values), fmt: num, noDelta: true })) });
}

// From LinkedIn to the demo form: homepage -> /demo -> demo form, for each LinkedIn line, never added together
function renderLinkedInPath(ga) {
  const rows = ga.linkedin.demo_path;
  const GROUPS = LI_GROUPS;
  const src = "Sources: Google Analytics and the HubSpot demo form on /demo";
  const start = ga.start_date, last = lastFullDayPacific(ga.end_date, ga.pulled_at);
  const share = (part, whole) => (whole ? `${num(part)} (${Math.round((part / whole) * 100)}%)` : num(part));
  const build = (el, a, b) => {
    const sum = (g, k) => rows.reduce((t2, r) => (r.group === g && r.date >= a && r.date <= b ? t2 + r[k] : t2), 0);
    table($(el), { rows: GROUPS.map(([g, label]) => ({ name: label, home: sum(g, "landed_home"), demo: sum(g, "home_then_demo"),
      form: sum(g, "home_demo_form"), anyDemo: sum(g, "any_demo"), anyForm: sum(g, "any_demo_form") })), columns: [
      { key: "name", label: "From", sort: false },
      { key: "home", label: "Landed on homepage", num: true, fmt: num, sort: false },
      { key: "demo", label: "Then /demo", num: true, fmt: (v, r) => share(v, r.home), sort: false },
      { key: "form", label: "Then demo form", num: true, fmt: (v, r) => share(v, r.demo), sort: false },
      { key: "anyDemo", label: "/demo, any page", num: true, fmt: num, sort: false },
      { key: "anyForm", label: "Demo forms, any page", num: true, fmt: num, sort: false },
    ] });
  };
  const fill = () => {
    const p = periodsFor(periodMode, start, last);
    const cur = p.cur || { start, end: last };
    $("li-path-title").textContent = { day: "Last full day", week: "Last full week", month: "This month so far", cq: p.why ? quarterName(cur.start) : "This quarter so far", quarter: "Last 3 months" }[periodMode];
    build("li-path", cur.start, cur.end);
    $("li-path-source").textContent = `${src}, ${range(cur.start, cur.end)} (Pacific time).`;
  };
  fill(); monthlyTabs.push(fill);
  build("li-path-all", start, last);
  $("li-path-all-source").textContent = `${src}, ${range(start, last)} (Pacific time).`;
}

// Estimated: Untagged LinkedIn visits matched to posts. Best guesses, never added to the tagged lines.
function renderLinkedInEstimate(est, ga) {
  const GROUPS = [["estimated_company", "Estimated: company page"], ["estimated_kumar", "Estimated: Kumar"], ["cant_tell", "Can't tell"]];
  const src = "Source: Google Analytics visits matched to LinkedIn posts";
  const when = (a, b) => `${range(a, b)} (Pacific time)`;
  const estLast = lastFullDayPacific(est.end_date || ga.end_date, est.pulled_at || ga.pulled_at);
  $("li-est-stale").textContent = est.end_date && est.end_date < ga.end_date
    ? `The estimate wasn't updated this week, so it stops at ${dayYear(estLast)}.` : "";
  compare({ id: "li-est", together: true, start: est.start_date || ga.start_date, last: estLast,
    source: (a, b) => `${src}, ${when(a, b)}.`,
    metrics: GROUPS.map(([g, label]) => ({ label, value: rangeSum(est.daily.filter((r) => r.group === g), "visits"), fmt: num })) });

  const name = Object.fromEntries(GROUPS);
  const who = { company: "Company page", kumar: "Kumar" };
  table($("li-est-matches"), { rows: est.matches.map((m) => ({ ...m, counted: name[m.group], linked: m.accounts.map((a) => who[a]).join(" and "),
    days: m.dates.length > 1 ? range(m.dates[0], m.dates[m.dates.length - 1]) : dayYear(m.dates[0]) })), sortKey: "visits", columns: [
    { key: "page", label: "Landing page", fmt: opseraLink },
    { key: "days", label: "Visit days" },
    { key: "linked", label: "Linked by" },
    { key: "counted", label: "Counted as" },
    { key: "visits", label: "Visits", num: true, fmt: num },
  ] });
  $("li-est-matches-source").textContent = `${src}, ${when(ga.start_date, ga.end_date)}.`;
  $("li-est-rule").textContent = `A visit goes to an account only when it alone linked to the page on the day or in the ${est.window_days} days before.`;
  table($("li-est-posts"), { rows: est.linked_posts.map((p) => ({ ...p, from: who[p.account], name: dayYear(p.date) })), sortKey: "date", sortDir: 1, columns: [
    { key: "name", label: "Posted", sort: false, fmt: (v, r) => `<a href="${esc(r.post)}" target="_blank" rel="noopener">${esc(v)}</a>` },
    { key: "from", label: "From", sort: false },
    { key: "page", label: "Links to", sort: false },
  ] });
  $("li-est-posts-source").textContent = `Source: LinkedIn posts found with Apify since ${dayYear("2026-09-01")}. Last checked ${dayYear(est.posts_pulled_at.slice(0, 10))}.`;
}

// ---------- YouTube: Shorts and long videos never added together ----------

const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

// Every Monday-to-Sunday week from start to end, even weeks with no views.
function weeksFilled(rows, keys, start, end) {
  const weekOf = (date) => addDays(date, -((toDate(date).getUTCDay() + 6) % 7));
  const out = {};
  for (let s = weekOf(start); s <= end; s = addDays(s, 7)) out[s] = Object.fromEntries(keys.map((k) => [k, 0]));
  for (const r of rows) if (out[weekOf(r.date)]) keys.forEach((k) => { out[weekOf(r.date)][k] += r[k]; });
  return Object.keys(out).sort().map((s) => ({
    label: `${day(s < start ? start : s)} to ${day(addDays(s, 6) > end ? end : addDays(s, 6))}`, ...out[s], start: s, end: addDays(s, 6),
  }));
}

function renderYouTube(d, ga) {
  const last = d.last_day_with_data || d.end_date;
  const src = `Source: YouTube Analytics, Opsera channel, ${range(d.start_date, last)}.`;
  const c = d.channel;

  $("yt-ch-cards").innerHTML =
    card("Subscribers gained", num(c.subs_gained)) +
    card("Subscribers lost", num(c.subs_lost)) +
    card("Card clicks", num(c.card_clicks), `Card teaser clicks ${num(c.card_teaser_clicks)}`) +
    card("Shorts published", num(c.published.filter((v) => v.type === "shorts").length), "Public videos") +
    (c.published.some((v) => v.type === "unknown") ? card("Videos not yet watched", num(c.published.filter((v) => v.type === "unknown").length), "Public, but YouTube can't tell Shorts from long videos until someone watches them") : "");
  $("yt-ch-source").textContent = src;

  const subWeeks = weeksFilled(c.subs_daily, ["gained", "lost"], d.start_date, last);
  chart("yt-subs", (th) => ({
    type: "bar", whole: true, dates: subWeeks.map((w) => [w.start, w.end]), data: { labels: subWeeks.map((w) => w.label), datasets: [
      bar("Subscribers gained", subWeeks.map((w) => w.gained), th.s[0]),
      bar("Subscribers lost", subWeeks.map((w) => w.lost), th.s[1]),
    ] },
  }));
  $("yt-subs-source").textContent = src;

  table($("yt-searches"), { rows: c.search_terms, search: "searches", sortKey: "views", columns: [
    { key: "term", label: "Search", search: true },
    { key: "views", label: "Views", num: true, fmt: num },
  ] });
  $("yt-searches-source").textContent = src;
  const named = c.search_terms.reduce((a, r) => a + r.views, 0);
  $("yt-searches-note").textContent = `YouTube names the search term for ${num(named)} of the ${num(c.search_views)} views from its search box.`;

  const fromYt = ga.sources.filter((r) => /youtube\.com|youtu\.be/i.test(r.sessionSource));
  const gaSum = (k) => fromYt.reduce((a, r) => a + r[k], 0);
  $("yt-ga-cards").innerHTML =
    card("Visits from YouTube", num(gaSum("sessions"))) +
    card("Engaged visits from YouTube", num(gaSum("engagedSessions")));
  $("yt-ga-source").textContent = `Source: Google Analytics, ${range(ga.start_date, ga.end_date)} (Pacific time).`;

  const sections = [["long", "Long videos"], ["shorts", "Shorts"]];
  $("yt-types").innerHTML = sections.map(([t, title]) => `
    <h3 class="section-title">${title}</h3>
    <div class="cards" id="yt-${t}-cards"></div>
    <p class="source">${src}</p>
    <div class="panel">
      <div class="panel-head">
        <h3>Week by week</h3>
        <div class="seg" id="yt-${t}-metric" role="group" aria-label="Choose what the chart shows">
          <button data-m="views" class="on">Views</button>
          <button data-m="minutes">Watch time</button>
        </div>
      </div>
      <div class="chart-box short"><canvas id="yt-${t}-weekly" aria-label="${title} views and watch time by week"></canvas></div>
      <p class="source">${src}</p>
      <p class="note" id="yt-${t}-round"></p>
    </div>
    <div class="panel">
      <h3>Where views came from</h3>
      <div class="chart-box short"><canvas id="yt-${t}-sources" aria-label="${title} views by where they came from"></canvas></div>
      <p class="source">${src}${d.types[t].source_gap ? ` YouTube's split by source counts ${num(Math.abs(d.types[t].source_gap))} ${Math.abs(d.types[t].source_gap) === 1 ? "view" : "views"} ${d.types[t].source_gap > 0 ? "more" : "fewer"} than its total of ${num(d.types[t].views)}.` : ""}</p>
    </div>
    <div class="panel">
      <h3>Top videos by views</h3>
      <div id="yt-${t}-top-views"></div>
      <p class="source">${src}</p>
      <h3 style="margin-top:20px">Top videos by watch time</h3>
      <div id="yt-${t}-top-time"></div>
      <p class="source">${src}</p>
      <p class="note" id="yt-${t}-listed"></p>
    </div>`).join("");

  for (const [t] of sections) {
    const v = d.types[t];
    $(`yt-${t}-cards`).innerHTML =
      card("Views", num(v.views)) +
      card("Watch time", `${num(v.minutes)} min`) +
      card("Average time watched", mmss(v.avg_seconds), "Per view");

    const weeks = weeksFilled(v.daily, ["views", "minutes"], d.start_date, last);
    const labels = { views: "Views", minutes: "Watch time (minutes)" };
    let m = "views";
    chart(`yt-${t}-weekly`, (th) => ({
      type: "bar", whole: true, dates: weeks.map((w) => [w.start, w.end]), data: { labels: weeks.map((w) => w.label), datasets: [bar(labels[m], weeks.map((w) => w[m]), th.s[0])] },
    }));
    $(`yt-${t}-round`).textContent = weeks.reduce((a, w) => a + w.minutes, 0) === v.minutes ? "" :
      "YouTube rounds each day's watch time, so the weeks add up to a little less than the total.";
    $(`yt-${t}-metric`).addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      m = b.dataset.m;
      $(`yt-${t}-metric`).querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
      draw(charts.find((ch) => ch.id === `yt-${t}-weekly`));
    });

    chart(`yt-${t}-sources`, (th) => ({
      type: "bar", horizontal: true, whole: true,
      data: { labels: v.sources.map((r) => r.source), datasets: [bar("Views", v.sources.map((r) => r.views), th.s[0])] },
    }));

    const videoLink = (val, r) => `<a href="https://www.youtube.com/watch?v=${encodeURIComponent(r.id)}" target="_blank" rel="noopener">${esc(val)}</a>`;
    const cols = [
      { key: "title", label: "Video", search: true, fmt: videoLink },
      { key: "views", label: "Views", num: true, fmt: num },
      { key: "minutes", label: "Watch time (min)", num: true, fmt: num },
      { key: "avg_seconds", label: "Average time watched", num: true, fmt: mmss },
    ];
    table($(`yt-${t}-top-views`), { rows: v.videos, search: "videos", sortKey: "views", pageSize: 10, columns: cols });
    table($(`yt-${t}-top-time`), { rows: v.videos, search: "videos", sortKey: "minutes", pageSize: 10, columns: cols });
    const l = v.videos_listed;
    $(`yt-${t}-listed`).textContent = l.views === v.views && l.minutes === v.minutes ? "" :
      `YouTube lists ${num(l.views)} of ${num(v.views)} views and ${num(l.minutes)} of ${num(v.minutes)} minutes by video.`;
  }

  const published = (t) => rangeSum(c.published.filter((v) => v.type === t), () => 1);
  compare({ id: "yt", start: d.start_date, last, source: (a, b) => `Source: YouTube Analytics, Opsera channel, ${range(a, b)}.`, metrics: [
    { label: "Long videos: views", value: rangeSum(d.types.long.daily, "views"), fmt: num },
    { label: "Long videos: watch time", value: rangeSum(d.types.long.daily, "minutes"), fmt: (v) => `${num(v)} min` },
    { label: "Shorts: views", value: rangeSum(d.types.shorts.daily, "views"), fmt: num },
    { label: "Long videos published", value: published("long"), fmt: num, sub: "Public videos" },
  ] });
}

// ---------- Tab 4: Kahoots ----------

function renderKahoots(monthly, quarter) {
  const m = (key, month) => monthly.find((r) => r.month === month)[key];
  const q = (metric) => quarter.find((r) => r.metric === metric);
  const fillKahoots = () => {
    if (periodMode === "quarter" || periodMode === "cq") {
      const qCard = (label, metric) => card(label, num(q(metric).q3), `Q2: ${num(q(metric).q2)}`, cmpDelta(q(metric).q3, q(metric).q2));
      $("kahoots-cards").innerHTML = qCard("Website visits", "Website visits") + qCard("Visits from people", "Visits from people, no robots") +
        qCard("Form fills", "All form fills");
      $("kahoots-monthly-note").textContent = "Kahoots reported by quarter too, so this compares Q3 (Jul to Sep) with Q2 (Apr to Jun).";
      $("kahoots-cards-source").textContent = "Source: Kahoots Q3 2026 report, Q3 2026 compared with Q2 2026.";
      return;
    }
    const monthCard = (label, key) => card(label, num(m(key, "2026-09")), `August: ${num(m(key, "2026-08"))}`, cmpDelta(m(key, "2026-09"), m(key, "2026-08")));
    $("kahoots-cards").innerHTML = monthCard("Website visits", "visits") + monthCard("Visits from people", "people_visits") + monthCard("Form fills", "form_fills");
    $("kahoots-monthly-note").textContent = periodMode !== "month" ? "Kahoots reported by month, so this tab compares September with August." : "";
    $("kahoots-cards-source").textContent = "Source: Kahoots Q3 2026 report, Sep 2026 compared with Aug 2026.";
  };
  fillKahoots(); monthlyTabs.push(fillKahoots);
  chart("kahoots-visits", (th) => ({
    type: "bar", stacked: true,
    dates: monthly.map((r) => [`${r.month}-01`, monthEnd(`${r.month}-01`)]), data: { labels: monthly.map((r) => month(r.month)), datasets: [
      bar("Visits from people", monthly.map((r) => r.people_visits), th.s[0]),
      { ...bar("Robots (visits minus people)", monthly.map((r) => r.visits - r.people_visits), th.s[1]), borderWidth: { top: 0, bottom: 2, left: 0, right: 0 } },
    ] },
    tooltip: { footer: (items) => `All visits: ${num(monthly[items[0].dataIndex].visits)}` },
  }));
  chart("kahoots-forms", (th) => ({
    type: "bar",
    dates: monthly.map((r) => [`${r.month}-01`, monthEnd(`${r.month}-01`)]), data: { labels: monthly.map((r) => month(r.month)), datasets: [bar("Form fills", monthly.map((r) => r.form_fills), th.s[0])] },
  }));
  table($("kahoots-quarter"), { rows: quarter, columns: [
    { key: "metric", label: "", sort: false },
    { key: "q2", label: "Q2 2026", num: true, fmt: num, sort: false },
    { key: "q3", label: "Q3 2026", num: true, fmt: num, sort: false },
  ] });
}

// ---------- Tab 5: Infrasity ----------

function renderInfrasity(monthly) {
  const sep = monthly.find((r) => r.month === "2026-09"), aug = monthly.find((r) => r.month === "2026-08");
  // where the report rounds or states its own change, show it exactly as reported
  const shown = (r, key, fmt) => (r.reported && r.reported[key]) || fmt(r[key]);
  const reportedChange = (key) => { const c = sep.reported && sep.reported[`${key}_change`]; return c ? `<div class="delta ${c.startsWith("+") ? "good" : "bad"}">${c} (${c.startsWith("+") ? "better" : "worse"})</div>` : null; };
  const monthCard = (label, key, fmt, lower) => card(label, shown(sep, key, fmt), `August: ${shown(aug, key, fmt)}${lower ? ". Lower is better" : ""}`, reportedChange(key) || cmpDelta(sep[key], aug[key], lower));
  $("infrasity-cards").innerHTML =
    monthCard("Clicks", "google_clicks", num) +
    monthCard("Times Google showed us", "times_shown", num) +
    monthCard("Click rate", "click_rate_pct", (v) => pct(v)) +
    monthCard("Average spot on Google", "avg_spot", spot, true);
  const note = () => { $("infrasity-monthly-note").textContent = periodMode !== "month" ? "Infrasity reported by month, so this tab compares September with August." : ""; };
  note(); monthlyTabs.push(note);
  table($("infrasity-table"), { rows: monthly.map((r) => ({ ...r, name: month(r.month) })), columns: [
    { key: "name", label: "Month", sort: false },
    { key: "google_clicks", label: "Clicks", num: true, fmt: num, sort: false },
    { key: "times_shown", label: "Times Google showed us", num: true, fmt: (v, r) => (r.reported && r.reported.times_shown) || num(v), sort: false },
    { key: "click_rate_pct", label: "Click rate", num: true, fmt: (v) => pct(v), sort: false },
    { key: "avg_spot", label: "Average spot on Google", num: true, fmt: spot, sort: false },
  ] });
  chart("infrasity-forge", (th) => ({
    type: "bar",
    dates: monthly.map((r) => [`${r.month}-01`, monthEnd(`${r.month}-01`)]), data: { labels: monthly.map((r) => month(r.month)), datasets: [bar("Google clicks on Forge pages", monthly.map((r) => r.forge_page_clicks), th.s[0])] },
  }));
}

// ---------- Look up: one page or campaign, its numbers for the period above ----------

let lookupLoad = null;   // data/lookup.json is loaded the first time the tab is opened
// Words as short scrambled codes, the same as the pull scripts make (FNV-1a, 32 bits), so emails, lists and
// posts can be matched without the public files holding their names or text
function wordCode(w) {
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(w)) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0");
}

// Emails, lists and LinkedIn posts for a search, each its own section, never added into the website numbers
function lookupExtras(el, q, hub, li, kp) {
  el.innerHTML = "";
  const words = [...new Set(q.toLowerCase().replace(/^https?:\/\//, "").split(/[^a-z0-9]+/).filter((w) => w.length >= 3))];
  if (!words.length) return;
  const codes = words.map(wordCode);
  const hit = (list) => codes.every((c) => list.includes(c));
  const pct = (v) => (v == null ? "-" : `${v.toFixed(1)}%`);
  // HubSpot's personal placeholders, shown as plain words: "{{ contact.firstname }}" becomes [first name]
  const readable = (subject) => subject.replace(/\{\{\s*contact\.firstname\s*\}\}/g, "[first name]")
    .replace(/\{\{\s*personalization_token\('[^']*',\s*'([^']*)'\)\s*\}\}/g, "[$1]").replace(/\{\{[^}]*\}\}/g, "[personal detail]");
  const said = `"${esc(q.trim())}"`;
  const sections = [];
  const section = (id, title, rows, empty, source, spec) => {
    sections.push(`<div class="panel"><h3>${title}</h3><div id="${id}">${rows.length ? "" : `<p class="muted">${empty}</p>`}</div><p class="source">${source}</p></div>`);
    return () => { if (rows.length) table($(id), { rows, pageSize: 15, ...spec }); };
  };
  const emails = (hub.emails && hub.emails.rows || []).filter((e) => hit(e.words)).map((e) => ({ ...e, subject: readable(e.subject) }));
  const lists = (hub.lists && hub.lists.rows || []).filter((l) => hit(l.words)).map((l, i) => ({ ...l, label: `List ${i + 1}` }));
  // Kumar's times seen comes from the LinkedIn exports' top posts, matched by the post's address
  const slug = (url) => (url || "").replace(/[?#].*$/, "").replace(/-(share|activity|ugcPost)-.*$/, "");
  const seenBy = {};
  [["Jul to Sep", li.kumar.top_by_seen], ...li.kumar_october.periods.map((p) => [p.label, p.top_by_seen])].forEach(([label, rows]) =>
    (rows || []).forEach((r) => { const k = slug(r.link); if (!seenBy[k] || r.seen > seenBy[k].seen) seenBy[k] = { seen: r.seen, label }; }));
  const posts = [
    ...(li.company.posts || []).filter((p) => hit(p.words || [])).map((p) => ({ date: p.created, from: "Company page", title: p.title, link: p.link,
      seen: p.seen, seenText: num(p.seen), clicks: p.clicks, reactions: p.likes, comments: p.comments })),
    ...(kp.posts || []).filter((p) => hit(p.words || [])).map((p) => { const s2 = seenBy[slug(p.link)];
      return { date: p.date, from: "Kumar", title: p.title, link: p.link, seen: s2 ? s2.seen : null, seenText: s2 ? `${num(s2.seen)} (${s2.label})` : "-",
        clicks: null, reactions: p.reactions, comments: p.comments }; }),
  ];
  const n0 = (v) => (v == null ? "-" : num(v));
  const draws = [
    section("lookup-emails", `HubSpot marketing emails matching ${said}`, emails, "No marketing emails match.",
      `Source: HubSpot, emails sent since ${dayYear(hub.start_date)}. ${emailNumbersNote(hub)} Rates are opens and clicks out of emails delivered. The subject line shows, never who it went to. Emails aimed at named target accounts are left out.`,
      { search: "subjects", sortKey: "sent_on", columns: [
        { key: "sent_on", label: "Sent", fmt: (v) => dayYear(v), csv: (r) => r.sent_on },
        { key: "subject", label: "Subject", search: true },
        { key: "delivered", label: "Delivered", num: true, fmt: num }, { key: "opens", label: "Opens", num: true, fmt: num }, { key: "clicks", label: "Clicks", num: true, fmt: num },
        { key: "open_rate_pct", label: "Open rate", num: true, fmt: pct }, { key: "click_rate_pct", label: "Click rate", num: true, fmt: pct } ] }),
    section("lookup-lists", `HubSpot lists matching ${said}`, lists, "No lists match.",
      `Source: HubSpot lists updated since ${dayYear(hub.start_date)}, counted ${dayYear(hub.pulled_at.slice(0, 10))}. List names often hold people's and companies' names, so they don't show. Target-account and automatic lists are left out.`,
      { sortKey: "people", columns: [
        { key: "label", label: "List", sort: false }, { key: "kind", label: "Kind" }, { key: "people", label: "People", num: true, fmt: n0 },
        { key: "updated_on", label: "Last updated", fmt: (v) => dayYear(v), csv: (r) => r.updated_on } ] }),
    section("lookup-posts", `LinkedIn posts mentioning ${said}`, posts, "No company page or Kumar posts mention it.",
      `Sources: company page posts from LinkedIn exports, ${range(li.company.start_date, li.company.end_date)}. Kumar's posts from his public profile, read with Apify on ${dayYear(kp.as_of)}. His times seen comes from LinkedIn exports, only for posts in their top posts, for the period named.`,
      { search: "posts", sortKey: "date", columns: [
        { key: "date", label: "Posted", fmt: (v) => dayYear(v), csv: (r) => r.date },
        { key: "from", label: "From", search: true },
        { key: "title", label: "Post", search: true, fmt: (v, r) => `<a href="${esc(r.link)}" target="_blank" rel="noopener">${esc(v)}</a>`, csv: (r) => `${r.title} (${r.link})` },
        { key: "seen", label: "Times seen", num: true, fmt: (v, r) => esc(r.seenText), csv: (r) => r.seenText },
        { key: "clicks", label: "Clicks", num: true, fmt: n0 }, { key: "reactions", label: "Reactions", num: true, fmt: n0 },
        { key: "comments", label: "Comments", num: true, fmt: n0 } ] }),
  ];
  el.innerHTML = sections.join("");
  draws.forEach((f) => f());
}

function openLookup() {
  if (!lookupLoad) lookupLoad = Promise.all(["lookup.json", "hubspot.json", "linkedin.json", "kumar_post_list.json", "email_sends.json"].map(load))
    .then(([d, hub, li, kp, es]) => renderLookup(d, { hub: withEmailNumbers(hub, es), li, kp }))
    .catch((err) => { $("lookup-status").textContent = `Couldn't load the look up numbers: ${err.message}`; });
  return lookupLoad;
}

function renderLookup(d, extra) {
  const gaLast = lastFullDayPacific(d.end_date, d.pulled_at);
  const idx = (date) => Math.round((toDate(date) - toDate(d.start_date)) / 864e5);
  const isAsset = (path) => d.asset_pages.some((a) => `${path}/`.startsWith(a));
  const plain = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ");
  const SHOW = 15;        // never more than this many matches on screen
  const WAIT_MS = 350;    // search once typing pauses this long

  // Prepared once, when the tab opens: the text each page and campaign is found by, and each one's
  // own rows, so a search only adds up the rows of what it found.
  // Pages match on their address and their title; the homepage also goes by these names.
  const HOME = ["home", "homepage", "home page", "opsera.ai", "/"];
  const pageText = d.pages.map((p, i) => plain(`${p} ${d.titles[i]}${p === "/" ? " home homepage" : ""}`));
  const pageLower = d.pages.map((p) => p.toLowerCase());
  const campText = d.campaigns.map(plain);
  const campLower = d.campaigns.map((c) => c.toLowerCase());
  const asset = d.pages.map(isAsset);
  const group = (rows, col, size) => {
    const out = Array.from({ length: size }, () => []);
    rows.forEach((r) => { if (r[col] >= 0) out[r[col]].push(r); });
    return out;
  };
  const P = d.pages.length, C = d.campaigns.length;
  const rows = {
    pageVisits: group(d.visits, 1, P), campVisits: group(d.campaign_visits, 1, C),
    pageForms: group(d.forms, 1, P), campForms: group(d.forms, 2, C),
    pageClicks: group(d.gsc, 1, P), both: group(d.page_campaign_visits, 1, P),
  };
  const sum = (list, col, per, keep) => {
    if (!per) return null;
    const a = idx(per.start), b = idx(per.end);
    let t = 0;
    for (const r of list) if (r[0] >= a && r[0] <= b && (!keep || keep(r))) t += r[col];
    return t;
  };

  // The chosen period for Google Analytics and for Search Console, and what each page and campaign did in it,
  // worked out once per period
  let now = null;
  const period = () => {
    if (now && now.mode === periodMode) return now;
    const p = periodsFor(periodMode, d.start_date, gaLast), g = periodsFor(periodMode, d.start_date, d.gsc_last_day);
    const cur = p.cur || { start: d.start_date, end: gaLast }, gcur = g.cur || { start: d.start_date, end: d.gsc_last_day };
    const t = { mode: periodMode, p, g, cur, gcur,
      page: { visits: new Array(P).fill(0), engaged: new Array(P).fill(0), forms: new Array(P).fill(0), clicks: new Array(P).fill(0) },
      camp: { visits: new Array(C).fill(0), engaged: new Array(C).fill(0), forms: new Array(C).fill(0) } };
    const [a, b, ga, gb] = [idx(cur.start), idx(cur.end), idx(gcur.start), idx(gcur.end)];
    d.visits.forEach((r) => { if (r[0] >= a && r[0] <= b) { t.page.visits[r[1]] += r[3]; t.page.engaged[r[1]] += r[4]; } });
    d.campaign_visits.forEach((r) => { if (r[0] >= a && r[0] <= b) { t.camp.visits[r[1]] += r[3]; t.camp.engaged[r[1]] += r[4]; } });
    d.forms.forEach((r) => { if (r[0] >= a && r[0] <= b) { t.page.forms[r[1]] += r[3]; if (r[2] >= 0) t.camp.forms[r[2]] += r[3]; } });
    d.gsc.forEach((r) => { if (r[0] >= ga && r[0] <= gb) t.page.clicks[r[1]] += r[2]; });
    return (now = t);
  };
  const of = (m, t) => (m.kind === "page"
    ? { visits: t.page.visits[m.i], engaged: t.page.engaged[m.i], forms: t.page.forms[m.i], clicks: t.page.clicks[m.i] }
    : { visits: t.camp.visits[m.i], engaged: t.camp.engaged[m.i], forms: t.camp.forms[m.i], clicks: 0 });

  const find = (q) => {
    const bare = q.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "");
    const rest = bare.startsWith("opsera.ai") ? bare.slice("opsera.ai".length) || "/" : bare;
    const home = HOME.includes(bare.replace(/(.)\/$/, "$1"));
    const path = home ? "/" : rest.split("?")[0].replace(/(.)\/$/, "$1");
    const words = plain(rest).split(" ").filter(Boolean);
    if (!words.length && !home) return [];
    const all = (text) => words.length > 0 && words.every((w) => text.includes(w));
    const out = [];
    for (let i = 0; i < P; i++) {
      const exact = pageLower[i] === path;
      if (exact || all(pageText[i])) out.push({ kind: "page", i, exact });
    }
    for (let i = 0; i < C; i++) {
      const exact = campLower[i] === q.trim().toLowerCase();
      if (exact || all(campText[i])) out.push({ kind: "campaign", i, exact });
    }
    return out;
  };
  const name = (m) => (m.kind === "page" ? d.pages[m.i] : d.campaigns[m.i]);
  const label = (m) => `${m.kind === "page" ? "Page" : "Campaign"}: ${name(m)}`;
  // a page name opens the live page on opsera.ai in a new tab; campaigns and "(not set)" aren't pages
  const pageLink = (path) => (path.startsWith("/")
    ? `<a href="https://opsera.ai${encodeURI(path)}" target="_blank" rel="noopener">${esc(path)}</a>` : esc(path));
  const tile = (title, value, sub, per, curPer) => {
    const a = value(per.cur || curPer), b = per.prev ? value(per.prev) : null;
    return card(title, num(a), [per.prev ? `${per.prevName}: ${num(b)}` : "", sub].filter(Boolean).join(". "), cmpDelta(a, b));
  };
  const sources = (t, showGsc) => {
    $("lookup-source").textContent = `Source: Google Analytics, ${range(t.cur.start, t.cur.end)} (Pacific time).` +
      (t.p.prev ? ` Compared with ${range(t.p.prev.start, t.p.prev.end)}.` : "");
    $("lookup-gsc-source").textContent = showGsc ? `Google clicks: Search Console, ${range(t.gcur.start, t.gcur.end)}.` +
      (t.g.prev ? ` Compared with ${range(t.g.prev.start, t.g.prev.end)}.` : "") : "Search Console counts Google clicks by page, so campaigns don't have them.";
  };

  let options = [], chosen = null, live = [];

  // One page or campaign
  const showOne = (m) => {
    $("lookup-from-panel").hidden = false; $("lookup-each-panel").hidden = true;
    const t = period(), page = m.kind === "page";
    const visits = page ? rows.pageVisits[m.i] : rows.campVisits[m.i];
    const forms = page ? rows.pageForms[m.i] : rows.campForms[m.i];
    const clicks = page ? rows.pageClicks[m.i] : [];
    $("lookup-title").innerHTML = page ? pageLink(name(m)) : esc(name(m));
    $("lookup-subtitle").textContent = page ? (d.titles[m.i] || "Page on opsera.ai") : "Campaign (utm_campaign in Google Analytics)";
    $("lookup-cards").innerHTML =
      tile("Visits", (per) => sum(visits, 3, per), page ? "Landed on this page" : "From this campaign", t.p, t.cur) +
      tile("Engaged visits", (per) => sum(visits, 4, per), "", t.p, t.cur) +
      (page && asset[m.i] ? tile("Downloads", (per) => sum(forms, 3, per), "Form fills on this asset page", t.p, t.cur)
        : tile("Form fills", (per) => sum(forms, 3, per), "", t.p, t.cur) +
          (page ? "" : tile("Downloads", (per) => sum(forms, 3, per, (r) => asset[r[1]]), "On report, white paper, ebook and guide pages", t.p, t.cur))) +
      (page ? tile("Google clicks", (per) => sum(clicks, 2, per), `Times shown: ${num(sum(clicks, 3, t.gcur))}`, t.g, t.gcur) : "");
    sources(t, page);
    const from = {};
    const a = idx(t.cur.start), b = idx(t.cur.end);
    visits.forEach((r) => {
      if (r[0] < a || r[0] > b) return;
      const key = page ? channelName(d.channels[r[2]]) : d.sources[r[2]];
      const row = from[key] || (from[key] = { name: key, visits: 0, engaged: 0 });
      row.visits += r[3]; row.engaged += r[4];
    });
    const list = Object.values(from);
    if (list.length) {
      table($("lookup-from"), { rows: list, sortKey: "visits", pageSize: SHOW, columns: [
        { key: "name", label: page ? "Came from" : "Source / type" },
        { key: "visits", label: "Visits", num: true, fmt: num },
        { key: "engaged", label: "Engaged visits", num: true, fmt: num },
      ] });
    } else {
      $("lookup-from").innerHTML = `<p class="muted">No visits in this period.</p>`;
    }
    $("lookup-from-source").textContent = `Source: Google Analytics, ${range(t.cur.start, t.cur.end)} (Pacific time).`;
  };

  // All matches: every matching page and campaign added up, each visit and form fill counted once
  const showAll = (list) => {
    $("lookup-from-panel").hidden = true; $("lookup-each-panel").hidden = false;
    const t = period();
    const pageIds = list.filter((m) => m.kind === "page").map((m) => m.i), campIds = list.filter((m) => m.kind === "campaign").map((m) => m.i);
    const pageSet = new Set(pageIds), campSet = new Set(campIds);
    const visitsIn = (col) => (per) => {
      let v = 0;
      for (const i of pageIds) v += sum(rows.pageVisits[i], col, per) - sum(rows.both[i], col, per, (r) => campSet.has(r[2]));
      for (const i of campIds) v += sum(rows.campVisits[i], col, per);
      return per ? v : null;
    };
    const formsIn = (assetsOnly) => (per) => {
      const keep = (r) => !assetsOnly || asset[r[1]];
      let f = 0;
      for (const i of pageIds) f += sum(rows.pageForms[i], 3, per, keep);
      for (const i of campIds) f += sum(rows.campForms[i], 3, per, (r) => !pageSet.has(r[1]) && keep(r));   // not already counted with its page
      return per ? f : null;
    };
    const clicksIn = (per) => { let c = 0; for (const i of pageIds) c += sum(rows.pageClicks[i], 2, per); return per ? c : null; };
    $("lookup-title").textContent = `All matches for "${$("lookup-q").value.trim()}"`;
    $("lookup-subtitle").textContent = `${num(pageIds.length)} page${pageIds.length === 1 ? "" : "s"} and ${num(campIds.length)} campaign${campIds.length === 1 ? "" : "s"}, added up`;
    $("lookup-cards").innerHTML = tile("Visits", visitsIn(3), "Each visit counted once", t.p, t.cur) + tile("Engaged visits", visitsIn(4), "", t.p, t.cur) +
      tile("Form fills", formsIn(false), "", t.p, t.cur) + tile("Downloads", formsIn(true), "On report, white paper, ebook and guide pages", t.p, t.cur) +
      (pageIds.length ? tile("Google clicks", clicksIn, "Matching pages only", t.g, t.gcur) : "");
    sources(t, pageIds.length > 0);
    if (!pageIds.length) $("lookup-gsc-source").textContent = "";
    const top = list.slice(0, SHOW).map((m) => ({ name: label(m), path: m.kind === "page" ? d.pages[m.i] : null,
      title: m.kind === "page" ? d.titles[m.i] : "", ...of(m, t), clicks: m.kind === "page" ? t.page.clicks[m.i] : null }));
    table($("lookup-each"), { rows: top, sortKey: "visits", pageSize: SHOW, columns: [
      { key: "name", label: "Match", fmt: (v, r) => (r.path ? `Page: ${pageLink(r.path)}` : esc(v)) },
      { key: "title", label: "Page title" },
      { key: "visits", label: "Visits", num: true, fmt: num },
      { key: "engaged", label: "Engaged visits", num: true, fmt: num },
      { key: "forms", label: "Form fills", num: true, fmt: num },
      { key: "clicks", label: "Google clicks", num: true, fmt: num },
    ] });
    $("lookup-each-source").textContent = (list.length > SHOW ? `The ${SHOW} busiest of ${num(list.length)} matches. The totals above add up all ${num(list.length)}. ` : "") +
      `Source: Google Analytics, ${range(t.cur.start, t.cur.end)} (Pacific time). Google clicks: Search Console, ${range(t.gcur.start, t.gcur.end)}.`;
  };

  const show = () => {
    $("lookup-result").hidden = !chosen;
    if (chosen) (chosen.kind === "all" ? showAll(chosen.list) : showOne(chosen));
  };

  const search = (keep) => {
    const q = $("lookup-q").value;
    if (view.q !== q.trim()) { view.q = q.trim(); saveView(); }
    const t = period();
    const found = find(q);
    const busy = (m) => { const s = of(m, t); return s.visits + s.forms + s.clicks > 0; };
    live = found.filter(busy).sort((a, b) => b.exact - a.exact || of(b, t).visits - of(a, t).visits);
    const left = found.length - live.length;
    // "All matches" comes first, and is picked unless the search names one page or campaign exactly
    options = live.length > 1 ? [{ kind: "all", list: live }, ...live.slice(0, 8)] : live;
    let pick = live.length > 1 && !live[0].exact ? 0 : options.indexOf(live[0]);
    if (keep && chosen) {   // a new period keeps what was picked, when it's still there
      const same = options.findIndex((m) => m.kind === chosen.kind && m.i === chosen.i);
      if (same >= 0) pick = same;
    }
    chosen = options[pick] || null;
    // a page option is "Page", which picks it, then its address, which opens it (a link can't sit inside a button)
    $("lookup-matches").innerHTML = options.length > 1 ? options.map((m, i) => (m.kind === "page"
      ? `<span class="match-opt${i === pick ? " on" : ""}" data-opt="${i}"><button data-i="${i}" aria-label="Show ${esc(name(m))}">Page:</button>${pageLink(name(m))}</span>`
      : `<button data-i="${i}" data-opt="${i}" class="${i === pick ? "on" : ""}">${m.kind === "all" ? `All matches (${num(m.list.length)})` : esc(label(m))}</button>`)).join("") : "";
    $("lookup-status").textContent = !q.trim() ? "Type above to look something up."
      : !found.length ? `No data for "${q.trim()}".`
      : !live.length ? `No data for "${q.trim()}" in this period.`
      : left ? `Not showing ${num(left)} match${left === 1 ? "" : "es"} with no visits, form fills or Google clicks in this period.` : "";
    if (extra) lookupExtras($("lookup-extras"), q, extra.hub, extra.li, extra.kp); else $("lookup-extras").innerHTML = "";
    show();
  };

  let timer;
  $("lookup-q").addEventListener("input", () => {
    clearTimeout(timer);
    $("lookup-status").textContent = $("lookup-q").value.trim() ? "Searching when you pause typing..." : "";
    timer = setTimeout(search, WAIT_MS);
  });
  $("lookup-q").addEventListener("keydown", (e) => { if (e.key === "Enter") { clearTimeout(timer); search(); } });
  $("lookup-matches").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;   // the page address is a link and opens the page instead
    chosen = options[Number(b.dataset.i)];
    $("lookup-matches").querySelectorAll("[data-opt]").forEach((x) => x.classList.toggle("on", x.dataset.opt === b.dataset.i));
    show();
  });
  monthlyTabs.push(() => search(true));
  if (view.q) $("lookup-q").value = view.q;   // a search from the address
  search();
}

// ---------- Team metrics: each person's metrics against their baseline and goal ----------

let teamLoad = null;   // data/team_metrics.json is loaded the first time the tab is opened
function openTeam() {
  if (!teamLoad) teamLoad = load("team_metrics.json").then(renderTeam)
    .catch((err) => { $("team-status").textContent = `Couldn't load the team metrics: ${err.message}`; });
  return teamLoad;
}

function renderTeam(t) {
  const monthName = (m) => MONTH_NAMES[toDate(`${m}-01`).getUTCMonth()];
  const baseLabel = `${monthName(t.baseline.months[0]).slice(0, 3)} to ${monthName(t.baseline.months[t.baseline.months.length - 1]).slice(0, 3)} average`;
  const zone = { "Google Analytics": "Pacific time", "LinkedIn exports": "UTC", HubSpot: "Pacific time", "Search Console": "Pacific time", "Ahrefs Brand Radar": "" };
  // the last full month, until the current month has 2 weeks of data (Purav, 2 Dec 2026)
  const shownLabel = t.full_month ? `${monthName(t.month)} ${t.month.slice(0, 4)}` : `${monthName(t.month)} so far`;
  const tile = (m) => {
    const along = m.goal && m.so_far != null
      ? `<div class="goal-bar" aria-hidden="true"><span style="width:${Math.min(100, m.goal_share_pct)}%"></span></div>
         <div class="sub">${m.goal_share_pct.toFixed(0)}% of goal, with ${m.days_counted} of ${t.month_days} days counted</div>`
      : "";
    return `<div class="card"><div class="label">${esc(m.label)}</div>
      <div class="value">${m.so_far == null ? "-" : num(m.so_far)}${m.out_of != null ? ` <span class="of">of ${num(m.out_of)} checks</span>` : ""}</div>
      <div class="sub">${shownLabel}${m.days_counted && m.days_counted < t.month_days ? ` (${m.days_counted} of ${t.month_days} days in the data)` : ""}. ${m.baseline == null
        ? `No baseline: data starts ${dayYear(m.data_from)}` : `Baseline: ${num(m.baseline)} a month (${baseLabel})`}</div>${m.note ? `<div class="sub">${esc(m.note)}</div>` : ""}
      <div class="sub">Goal: ${m.goal ? `${num(m.goal)} a month${m.all_visits ? ", counting visits without email robots" : ""}` : "To set"}</div>${along}${m.all_visits
        ? `<div class="sub">All visits, robots included: ${num(m.all_visits.so_far)}${t.full_month ? "" : " so far"}. Baseline: ${num(m.all_visits.baseline)} a month</div>` : ""}</div>`;
  };
  const sources = (metrics) => {
    const seen = new Map();
    metrics.forEach((m) => seen.set(m.source, m));
    return [...seen.values()].map((m) => (m.so_far_end
      ? `${m.source}, ${range(m.so_far_start, m.so_far_end)}${zone[m.source] === "" ? "" : ` (${zone[m.source] || "Pacific time"})`}`
      : `${m.source}, no data for ${monthName(t.month)} yet`)).join(". ");
  };
  const person = (p) => `<h3 class="section-title person-name">${esc(p.name)}</h3>` + (p.sections.length ? "" : `<p class="muted">Metrics coming</p>`) + p.sections.map((sec) => `
    <h4>${esc(sec.title)}</h4>
    <div class="cards">${sec.metrics.map(tile).join("")}</div>
    <p class="source">${sec.metrics.length > 1 && new Set(sec.metrics.map((m) => m.source)).size > 1 ? "Sources" : "Source"}: ${esc(sources(sec.metrics))}. ${sec.metrics.some((m) => m.baseline != null) ? `Baseline: ${monthName(t.baseline.months[0])} to ${monthName(t.baseline.months[t.baseline.months.length - 1])} ${t.baseline.months[0].slice(0, 4)}.` : ""}</p>`).join("");
  // the person in the address, or the first person in team.json
  let who = [...t.people.map((p) => p.name), "Everyone"].includes(view.person) ? view.person : (t.people[0] ? t.people[0].name : "");
  const draw = () => {
    $("team-body").innerHTML = t.people.filter((p) => who === "Everyone" || p.name === who).map(person).join("");
  };
  $("team-people").innerHTML = [...t.people.map((p) => p.name), "Everyone"].map((n) =>
    `<button data-who="${esc(n)}" class="${n === who ? "on" : ""}">${esc(n)}</button>`).join("");
  $("team-people").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    who = b.dataset.who;
    view.person = who; saveView();
    $("team-people").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    draw();
  });
  $("team-status").textContent = "";
  draw();
}

// ---------- Content: one row per blog post, report, white paper, eBook, guide and comparison page ----------

const CONTENT_TYPES = [
  ["blog", "Blog", /^\/blog\/[a-z0-9-]+$/],
  ["report", "Report", /^\/resources\/report\/[a-z0-9-]+$/],
  ["white_paper", "White paper", /^\/resources\/white-papers\/[a-z0-9-]+$/],
  ["ebook", "eBook", /^\/resources\/ebooks\/[a-z0-9-]+$/],
  ["guide", "Guide (knowledge base)", /^\/knowledge-base\/(?!category\/)[a-z0-9-]+\/[a-z0-9-]+$/],
  ["comparison", "Comparison", /^\/(resources\/comparison-guides|comparison-guides|comparison)\/[a-z0-9-]+$/],
];

let contentLoad = null;   // loads the page and deal data the first time the tab is opened
let publishedLoad = null, prLoad = null;

// Rows grouped by fiscal quarter, newest quarter first and newest first inside each (agreed 4 Nov 2026)
function byQuarter(items, columns, today, detail, from) {   // detail(row): extra facts shown under a row when it's clicked; from: the day the list starts
  const groups = new Map();
  items.forEach((r) => { const q = quarterStart(r.date); (groups.get(q) || groups.set(q, []).get(q)).push(r); });
  return [...groups.keys()].sort().reverse().map((q) => {
    const rows = groups.get(q).sort((a, b) => b.date.localeCompare(a.date));
    const soFar = quarterEnd(q) > today ? ", so far" : "";
    const part = from && q < from && quarterEnd(q) >= from ? `, the list starts ${day(from)}` : "";
    return `<h3 class="sub-title">${quarterName(q)} (${range(q, quarterEnd(q))}${soFar}${part}): ${num(rows.length)}</h3>
      <div class="table-wrap"><table${detail ? ' class="has-detail"' : ""}><thead><tr>${columns.map((c) => `<th scope="col"${c.cls ? ` class="${c.cls}"` : ""}>${c.label}</th>`).join("")}</tr></thead>
      <tbody>${rows.map((r) => `<tr${detail ? ' class="row-open" tabindex="0" aria-expanded="false"' : ""}>${columns.map((c) => `<td class="wrap${c.cls ? ` ${c.cls}` : ""}">${c.fmt ? c.fmt(r[c.key], r) : esc(r[c.key])}</td>`).join("")}</tr>${
        detail ? `<tr class="row-detail" hidden><td colspan="${columns.length}">${detail(r)}</td></tr>` : ""}`).join("")}</tbody></table></div>`;
  }).join("") || `<p class="muted">Nothing yet.</p>`;
}
function toggleDetail(e) {
  const tr = e.target.closest("tr.row-open");
  if (!tr || e.target.closest("a") || (e.type === "keydown" && e.key !== "Enter" && e.key !== " ")) return;
  e.preventDefault();
  const open = tr.getAttribute("aria-expanded") !== "true";
  tr.setAttribute("aria-expanded", String(open));
  tr.nextElementSibling.hidden = !open;
}
const linked = (v, r) => (r.link ? `<a href="${esc(r.link)}" target="_blank" rel="noopener">${esc(v)}</a>` : esc(v));

// Content tab: everything we published from 1 Jul 2026, by quarter
function renderPublished(p) {
  $("content-published").innerHTML = byQuarter(p.items, [
    { key: "date", label: "Published", fmt: (v) => esc(dayYear(v)) },
    { key: "type", label: "Type" },
    { key: "title", label: "Title", fmt: linked },
  ], p.checked, null, p.start_date);
  $("content-published-source").textContent = `Source: Contentful for blogs (published and live on opsera.ai), the opsera.ai sitemap with each page's own publish date for other pages, checked ${dayYear(p.checked)}, and YouTube Analytics for public videos. ` +
    `${num(p.pages_without_date)} of ${num(p.pages_checked)} pages show no publish date, so they aren't listed.`;
}

// Blogs by type: each blog tagged by hand with one type (agreed 6 Nov 2026), counted for the period at the top
// Content by type: blog counts by type for the period. Click a type to list its pieces with visits, engaged visits and
// Google clicks; Industry hot topics opens first. Each card compares the type's visits per piece and engaged share with all blogs (agreed 9 Nov 2026).
let btypePick = "Industry hot topics";
function renderBlogTypes(p, bt, d) {
  const rows = p.items.filter((i) => i.type === "Blog").map((i) => ({ date: i.date, title: i.title, link: i.link,
    path: new URL(i.link).pathname.replace(/\/$/, ""), t: bt.by_slug[i.link.split("/blog/")[1]] || "Not tagged yet" }));
  const types = [...bt.types, ...(rows.some((r) => r.t === "Not tagged yet") ? ["Not tagged yet"] : [])];
  const gaLast = lastFullDayPacific(d.end_date, d.pulled_at), pageNo = Object.fromEntries(d.pages.map((x, i) => [x, i]));
  const dayNo = (x) => Math.round((toDate(x) - toDate(d.start_date)) / 864e5);
  // Each blog published in the period, with its visits and Google clicks from the period's start (it can't have any
  // before it was published) to the period's end, or the last day each source has
  const memo = {};
  const piecesIn = (a, b) => memo[`${a}${b}`] || (memo[`${a}${b}`] = (() => {
    const list = rows.filter((r) => r.date >= a && r.date <= b).map((r) => ({ ...r, visits: 0, engaged: 0, clicks: 0, i: pageNo[r.path] }));
    const by = Object.fromEntries(list.filter((r) => r.i != null).map((r) => [r.i, r]));
    const [va, vb] = [dayNo(a), dayNo(b < gaLast ? b : gaLast)], [ca, cb] = [dayNo(a), dayNo(b < d.gsc_last_day ? b : d.gsc_last_day)];
    d.visits.forEach((v) => { const r = by[v[1]]; if (r && v[0] >= va && v[0] <= vb) { r.visits += v[3]; r.engaged += v[4]; } });
    d.gsc.forEach((g) => { const r = by[g[1]]; if (r && g[0] >= ca && g[0] <= cb) r.clicks += g[2]; });
    return list;
  })());
  const avg = (list) => (list.length ? Math.round(list.reduce((t, r) => t + r.visits, 0) / list.length) : 0);
  const engagedPct = (list) => { const v = list.reduce((t, r) => t + r.visits, 0); return v ? Math.round((list.reduce((t, r) => t + r.engaged, 0) / v) * 100) : 0; };
  const line = (t, a, b, named) => {
    // A blog published after Google Analytics' last full day has no visits yet, so it stays out of the averages
    const all = piecesIn(a, b).filter((r) => r.date <= gaLast), mine = all.filter((r) => r.t === t);
    if (!mine.length || mine.length === all.length) return "";
    return `${named ? `${t} averaged` : "Averaged"} ${num(avg(mine))} visits per piece (${engagedPct(mine)}% engaged), against ${num(avg(all))} for all blogs (${engagedPct(all)}% engaged)`;
  };
  const cur = () => (periodsFor(periodMode, p.start_date, p.checked).cur || { start: p.start_date, end: p.checked });
  // The last full quarter and month before the latest day, for the cards in Month view and the total line (agreed 17 Nov 2026)
  const lastQ = quarterStart(addDays(quarterStart(p.checked), -1)), lastM = addMonths(monthStart(p.checked), -1);
  const qMonths = (q) => ["Feb to Apr", "May to Jul", "Aug to Oct", "Nov to Jan"][Math.floor(fiscalOffset(q) / 3)];
  const blogsIn = (x, y) => rows.filter((r) => r.date >= x && r.date <= y).length;
  const drawPieces = () => {
    const { start: a, end: b } = cur();
    $("content-btype-total").textContent = `${num(blogsIn(a, b))} blogs published ${range(a, b)}. ${monthName(lastM)}, the last full month: ${num(blogsIn(lastM, monthEnd(lastM)))}.`;
    const cards = [...$("content-btype-cmp-cards").querySelectorAll(".card")];
    cards.forEach((c, i) => { const on = types[i] === btypePick;
      c.classList.add("pickable"); c.classList.toggle("picked", on); c.setAttribute("role", "button"); c.tabIndex = 0; c.setAttribute("aria-pressed", on); });
    const mine = piecesIn(a, b).filter((r) => r.t === btypePick), said = line(btypePick, a, b, true);
    $("content-btype-head").textContent = `${btypePick}, ${range(a, b)}`;
    $("content-btype-line").textContent = said ? `${said}.` : "";
    if (!mine.length) { $("content-btype-pieces").innerHTML = `<p class="muted">No ${esc(btypePick.toLowerCase())} published in this period.</p>`; return; }
    table($("content-btype-pieces"), { rows: mine, sortKey: "visits", pageSize: 25, columns: [
      { key: "title", label: "Piece", fmt: (v, r) => `<a href="${esc(r.link)}" target="_blank" rel="noopener">${esc(r.title)}</a>` },
      { key: "date", label: "Published", fmt: (v) => esc(dayYear(v)) },
      { key: "visits", label: "Visits", num: true, fmt: num },
      { key: "engaged", label: "Engaged visits", num: true, fmt: num },
      { key: "clicks", label: "Google clicks", num: true, fmt: num },
    ] });
    $("content-btype-pieces-source").textContent = `Visits and engaged visits: Google Analytics, opsera.ai only, to ${dayYear(b < gaLast ? b : gaLast)} (Pacific time). Google clicks: Search Console, to ${dayYear(b < d.gsc_last_day ? b : d.gsc_last_day)}. Each piece counts from its publish date. All blogs means every blog published in the period.`;
  };
  compare({ id: "content-btype", start: p.start_date, last: p.checked,
    source: (a, b) => `Source: Contentful, published blogs live on opsera.ai, by each blog's date, checked ${dayYear(p.checked)}, ${range(a, b)}. Types tagged by hand from each title, ${dayYear(bt.tagged)}.`,
    metrics: types.map((t) => ({ label: t, value: (a, b) => rows.filter((r) => r.t === t && r.date >= a && r.date <= b).length, fmt: num, noDelta: true,
      sub: (a, b) => line(t, a, b, false),
      // Month view also shows the fiscal quarter up to the month's end, so a month with few blogs doesn't read as empty (agreed 17 Nov 2026)
      first: (a, b) => { if (periodMode !== "month") return "";
        const n = (x, y) => num(rows.filter((r) => r.t === t && r.date >= x && r.date <= y).length);
        return `${b >= p.checked ? "This quarter so far" : `${quarterName(b)} to ${dayYear(b)}`}: ${n(quarterStart(b), b)}. ` +
          `${quarterName(lastQ)} (${qMonths(lastQ)}): ${n(lastQ, quarterEnd(lastQ))}`; } })) });
  const pickAt = (el) => { const c = el.closest(".card"); if (!c) return;
    btypePick = types[[...$("content-btype-cmp-cards").querySelectorAll(".card")].indexOf(c)] || btypePick; drawPieces(); };
  $("content-btype-cmp-cards").addEventListener("click", (e) => pickAt(e.target));
  $("content-btype-cmp-cards").addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pickAt(e.target); } });
  monthlyTabs.push(drawPieces);   // after a new period redraws the cards
  drawPieces();
}
// Hub and spoke campaigns, a tab of its own: one button and one card per campaign in data/campaign_hubs.json, newest first,
// one card shown at a time. Each card has the core piece in the middle and its formats and channels around it, each with its
// number. A new campaign is one more block in that file, and its button appears on its own (agreed 9 Nov 2026).
// Visits come from Google Analytics (opsera.ai only) from the hub's date (or visits_from), to visits_to if given; the rest is given in the file.
function renderHubs(d, lk) {
  const idx = Object.fromEntries(lk.pages.map((p, i) => [p, i]));
  const dayNo = (x) => Math.round((toDate(x) - toDate(lk.start_date)) / 864e5);
  // visits_path can be one address or a list, for a page that moved (the Flutter page, agreed 25 Nov 2026): the visits add up
  const visits = (path, from, to) => { const ids = new Set([].concat(path).map((p) => idx[p]).filter((i) => i != null)); if (!ids.size) return null;
    const a = dayNo(from), b = to ? dayNo(to) : Infinity;
    return lk.visits.reduce((t, r) => (ids.has(r[1]) && r[0] >= a && r[0] <= b ? t + r[3] : t), 0); };
  const wrap = (text, n) => { const out = [], words = text.split(" "); let line = "";
    words.forEach((w) => { if ((line + " " + w).trim().length > n) { out.push(line.trim()); line = w; } else line += ` ${w}`; }); out.push(line.trim()); return out; };
  const card = (h) => {
    const kind = h.hub.kind || "Blog", from = h.hub.visits_from || h.hub.date, to = h.hub.visits_to;
    const hubVisits = h.hub.visits_path ? visits(h.hub.visits_path, from, to) : null;
    const hubNumber = hubVisits != null ? `${num(hubVisits)} visits` : h.hub.number || "";
    const spokes = (h.spokes || []).map((s) => { const v = s.visits_path ? visits(s.visits_path, from, to) : null;
      return { ...s, group: s.group === "Format" ? "Format" : "Channel", number: v != null ? `${num(v)} visits` : s.number || "" }; });
    const W = 760, H = 520, cx = W / 2, cy = H / 2, rx = 290, ry = 195;
    const nodes = spokes.map((s, i) => { const t = -Math.PI / 2 + (i * 2 * Math.PI) / spokes.length;
      return { ...s, x: cx + rx * Math.cos(t), y: cy + ry * Math.sin(t) }; });
    const svg = `<svg class="hub-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(h.name)} hub and spoke: the hub ${esc(kind.toLowerCase())}, ${hubNumber ? `${esc(hubNumber)}, ` : ""}with ${spokes.length} formats and channels">
      ${nodes.map((n) => `<line x1="${cx}" y1="${cy}" x2="${n.x.toFixed(1)}" y2="${n.y.toFixed(1)}" class="hub-line ${n.group === "Format" ? "f" : "c"}"/>`).join("")}
      <circle cx="${cx}" cy="${cy}" r="86" class="hub-core"/>
      <text x="${cx}" y="${cy - 30}" class="hub-k">Hub ${esc(kind.toLowerCase())}${h.hub.date ? `, ${esc(day(h.hub.date))}` : ""}</text>
      ${wrap(h.hub.short_title || h.hub.title, 22).slice(0, 3).map((l, i) => `<text x="${cx}" y="${cy - 8 + i * 17}" class="hub-t">${esc(l)}</text>`).join("")}
      ${hubNumber ? `<text x="${cx}" y="${cy + 52}" class="hub-n">${esc(hubNumber)}</text>` : ""}
      ${nodes.map((n) => { const lines = wrap(n.name, 20), nums = n.number ? wrap(n.number, 22) : [], bw = 150, bh = 26 + lines.length * 15 + nums.length * 15;
        const open = n.link ? `<a href="${esc(n.link)}" target="_blank" rel="noopener" aria-label="${esc(n.name)}, opens in a new tab">` : "";
        return `${open}<g class="hub-node ${n.group === "Format" ? "f" : "c"}${n.link ? " linked" : ""}"><rect x="${(n.x - bw / 2).toFixed(1)}" y="${(n.y - bh / 2).toFixed(1)}" width="${bw}" height="${bh}" rx="10"/>
          <text x="${n.x.toFixed(1)}" y="${(n.y - bh / 2 + 15).toFixed(1)}" class="hub-g">${n.group}</text>
          ${lines.map((l, i) => `<text x="${n.x.toFixed(1)}" y="${(n.y - bh / 2 + 31 + i * 15).toFixed(1)}" class="hub-name">${esc(l)}</text>`).join("")}
          ${nums.map((l, i) => `<text x="${n.x.toFixed(1)}" y="${(n.y - bh / 2 + 33 + (lines.length + i) * 15).toFixed(1)}" class="hub-num">${esc(l)}</text>`).join("")}</g>${n.link ? "</a>" : ""}`; }).join("")}
    </svg>`;
    // A spoke made of several pieces (press pickups, a run of posts) lists each piece under the diagram
    const pieces = spokes.filter((s) => (s.links || []).length).map((s) => `<p class="hub-pieces"><strong>${esc(s.name)}:</strong> ${s.links.map((l) =>
      `<a href="${esc(l.link)}" target="_blank" rel="noopener">${esc(l.label)}</a>`).join(", ")}</p>`).join("");
    // Phones: the same hub and spokes as a list, so every label stays readable
    const list = `<div class="hub-list"><div class="hub-list-core"><span class="hub-list-k">Hub ${esc(kind.toLowerCase())}${h.hub.date ? `, ${esc(dayYear(h.hub.date))}` : ""}</span>
      ${h.hub.link ? `<a href="${esc(h.hub.link)}" target="_blank" rel="noopener">${esc(h.hub.title)}</a>` : `<span>${esc(h.hub.title)}</span>`}${hubNumber ? `<strong>${esc(hubNumber)}</strong>` : ""}</div>
      ${["Format", "Channel"].map((g) => `<p class="hub-list-g">${g === "Format" ? "Formats" : "Channels"}</p><ul>${spokes.filter((s) => s.group === g).map((s) =>
        `<li class="${g === "Format" ? "f" : "c"}"><span>${s.link ? `<a href="${esc(s.link)}" target="_blank" rel="noopener">${esc(s.name)}</a>` : esc(s.name)}</span>${s.number ? `<strong>${esc(s.number)}</strong>` : ""}</li>`).join("")}</ul>`).join("")}</div>`;
    return `<article class="hub hub-card"><h4>${esc(h.name)}</h4>${h.note ? `<p class="hub-note">${esc(h.note)}</p>` : ""}${svg}${list}${pieces}<p class="source">${esc(h.source || "")}${h.source ? ". " : ""}${esc(h.numbers_note || d.numbers_note || "")}</p></article>`;
  };
  // A block with a mistake in it shows a short note instead of stopping the other cards
  const blocks = d.campaigns || d.hubs || [];
  const slug = (h, i) => String(h?.name || `campaign-${i + 1}`).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const slugs = blocks.map(slug);
  $("hubs-cards").innerHTML = blocks.length ? blocks.map((h, i) => { let html;
    try { html = card(h); }
    catch (e) { html = `<article class="hub hub-card"><h4>${esc(h?.name || "A campaign")}</h4><p class="muted">This campaign's block in campaign_hubs.json needs a hub with a title and date.</p></article>`; }
    return html.replace("<article ", `<article data-campaign="${esc(slugs[i])}" `); }).join("")
    : `<p class="muted">No campaigns yet.</p>`;
  $("hubs-pick").innerHTML = blocks.map((h, i) => `<button type="button" data-campaign="${esc(slugs[i])}">${esc(h?.name || `Campaign ${i + 1}`)}</button>`).join("");
  const pick = (c) => {
    if (!slugs.includes(c)) c = slugs[0];   // the newest campaign, first in the file, unless the link names another
    view.campaign = c === slugs[0] ? "" : c;
    $("hubs-pick").querySelectorAll("button").forEach((b) => { b.classList.toggle("on", b.dataset.campaign === c); b.setAttribute("aria-pressed", b.dataset.campaign === c); });
    $("hubs-cards").querySelectorAll("article").forEach((a) => { a.hidden = a.dataset.campaign !== c; });
  };
  $("hubs-pick").onclick = (e) => { const b = e.target.closest("button"); if (b) { pick(b.dataset.campaign); saveView(); } };
  pick(view.campaign);
}
// ---------- LinkedIn to website (asked for 24 Nov 2026): post -> visit -> product page -> /demo -> demo form, by account ----------
// data/linkedin_to_site.json, from scripts/build_linkedin_to_site.py. Visits are matched to posts by the UTM tags on the post's link.
// LinkedIn's numbers (times seen, clicks) and Google Analytics' numbers (visits and steps) sit side by side, never added together,
// and the brand page and Kumar are never added together either.
function renderLinkedinSite(d) {
  const end = d.end_date;
  const periods = { d90: { label: "Last 90 days", start: addDays(end, -89) }, quarter: { label: `This quarter (${quarterName(end)})`, start: quarterStart(end) } };
  const pick = (k) => {
    const p = periods[k] || periods.d90, a = p.start;
    view.lis = k in periods ? k : "d90";
    $("lis-period").innerHTML = Object.entries(periods).map(([key, x]) => `<button type="button" data-k="${key}" aria-pressed="${key === view.lis}">${x.label}</button>`).join("");
    const inP = (date) => date >= a && date <= end;
    const isProfile = (tag) => / \/ profile-button$/.test(tag);
    // visits and steps by group and tag, in the period
    const sums = {};
    const row = (g, t) => sums[`${g}|${t}`] || (sums[`${g}|${t}`] = { group: g, tag: t, visits: 0, engaged: 0, product: 0, demo: 0, form: 0 });
    d.landed.forEach(([date, g, t, , v, e]) => { if (inP(date)) { const r = row(g, t); r.visits += v; r.engaged += e; } });
    d.steps.forEach(([date, g, t, pr, de, fo]) => { if (inP(date)) { const r = row(g, t); r.product += pr; r.demo += de; r.form += fo; } });
    const all = Object.values(sums);
    const add = (rows) => rows.reduce((t, r) => ({ visits: t.visits + r.visits, engaged: t.engaged + r.engaged, product: t.product + r.product, demo: t.demo + r.demo, form: t.form + r.form }),
      { visits: 0, engaged: 0, product: 0, demo: 0, form: 0 });
    const postTags = (g) => all.filter((r) => r.group === g && !isProfile(r.tag));
    const from = (g) => (d.tags_from[g] > a ? d.tags_from[g] : a);
    const posts = d.posts.filter((p) => inP(p.date));
    const tagged = (g) => posts.filter((p) => p.account === g && p.date >= d.tags_from[g]);
    const sumOf = (list, k) => (list.some((p) => p[k] != null) ? list.reduce((t, p) => t + (p[k] || 0), 0) : null);

    $("lis-tags-note").textContent = `Tagged links started on ${dayYear(d.tags_from.brand)} for the brand page and ${dayYear(d.tags_from.kumar)} for Kumar. ` +
      "HubSpot-tracked links with the source \"Kumar LinkedIn\" count as Kumar too. " +
      "Before that, and for any other link without tags, visits count as \"LinkedIn, account unknown\".";
    const funnel = (title, g) => {
      const tp = tagged(g), s = add(postTags(g));
      const kumar = g === "kumar";
      return `<div class="panel"><h3>${title}</h3><p class="muted">Posts from ${dayYear(from(g))}, when tagged links started, to ${dayYear(end)}: ${num(tp.length)} post${tp.length === 1 ? "" : "s"}</p>
        <div class="funnel">${funnelHtml([
          { label: "Seen", src: kumar ? "LinkedIn, times seen" : "LinkedIn, times seen", value: sumOf(tp, "seen") },
          { label: "Clicked", src: kumar ? "LinkedIn, visits to links" : "LinkedIn, every click on the post", value: sumOf(tp, "clicks"),
            note: kumar ? "LinkedIn gives link clicks only for his 3 latest posts." : "LinkedIn counts every click, such as opening the post or a photo, not only the link." },
          { label: "Landed on opsera.ai", src: "Google Analytics, visits", value: s.visits, higherNote: "Higher than clicks: LinkedIn's clicks miss some visits" },
          { label: "Opened a product page", src: "Google Analytics", value: s.product },
          { label: "Opened /demo", src: "Google Analytics", value: s.demo },
          { label: "Sent the demo form", src: "Google Analytics", value: s.form },
        ])}</div></div>`;
    };
    const tot = add(all);
    $("lis-funnels").innerHTML = funnel("Brand page posts", "brand") + funnel("Kumar's posts", "kumar") +
      `<div class="panel"><h3>All LinkedIn traffic</h3><p class="muted">Every visit from LinkedIn, tagged or not, ${range(a, end)}</p>
        <div class="funnel">${funnelHtml([
          { label: "Landed on opsera.ai", src: "Google Analytics, visits", value: tot.visits },
          { label: "Opened a product page", src: "Google Analytics", value: tot.product },
          { label: "Opened /demo", src: "Google Analytics", value: tot.demo },
          { label: "Sent the demo form", src: "Google Analytics", value: tot.form },
        ])}</div><p class="muted">Times seen and clicks aren't shown here: the brand page and Kumar are never added together.</p></div>`;
    $("lis-funnels-source").textContent = `Seen and clicked: LinkedIn exports, the brand page to ${dayYear(d.linkedin_ends.brand)} and Kumar to ${dayYear(d.linkedin_ends.kumar)}, as counted on each post since it went out. ` +
      `Visits and steps: Google Analytics, ${range(a, end)} (Pacific time), by the day of the visit. Product pages are the ones in the site menu: Software Factory, Forge, Unified Insights, Agents, Agentic DevOps, Salesforce DevOps and BrickForge.`;

    const GROUPS = [["brand", false, "Brand page posts"], ["brand", true, "Brand page profile button"], ["kumar", false, "Kumar's posts"], ["kumar", true, "Kumar's profile button"],
      ["vishnu", null, "Other Opsera people"], ["ads", null, "LinkedIn ads"], ["unknown", null, "LinkedIn, account unknown"]];
    const groupRows = GROUPS.map(([g, prof, label]) => ({ label, ...add(all.filter((r) => r.group === g && (prof == null || isProfile(r.tag) === prof))) }));
    groupRows.push({ label: "All LinkedIn", ...tot });
    const pct = (x, y) => (y ? `${Math.round((x / y) * 100)}%` : "-");
    table($("lis-groups"), { rows: groupRows, pageSize: 10, columns: [
      { key: "label", label: "From", sort: false },
      { key: "visits", label: "Visits", num: true, fmt: num }, { key: "engaged", label: "Engaged visits", num: true, fmt: num },
      { key: "product", label: "Opened a product page", num: true, fmt: (v, r) => `${num(v)} <span class="muted">${pct(v, r.visits)}</span>` },
      { key: "demo", label: "Opened /demo", num: true, fmt: num }, { key: "form", label: "Sent the demo form", num: true, fmt: num }] });
    $("lis-groups-source").textContent = `Source: Google Analytics, ${range(a, end)}. "Other Opsera people" are links tagged for Vishnu. "Account unknown" is LinkedIn traffic without our tags, including posts from before tagged links started. The rows add up to All LinkedIn.`;

    // posts: each post with its link; visits come from its tag, shared when posts use the same tag
    const shareCount = {};
    posts.forEach((p) => p.links.forEach((l) => { if (l.tag) shareCount[l.tag] = (shareCount[l.tag] || 0) + 1; }));
    const tagSum = (tag) => { const r = all.filter((x) => x.tag === tag); return r.length ? add(r) : { visits: 0, product: 0, demo: 0, form: 0 }; };
    const postRows = posts.map((p) => {
      const tags = [...new Set(p.links.map((l) => l.tag).filter(Boolean))];
      const s = add(tags.map(tagSum).map((x) => ({ engaged: 0, ...x })));
      const shared = tags.filter((t) => shareCount[t] > 1);
      const linkText = !p.links.length ? (p.scraped ? "No link" : "Not read") : p.links.map((l) => `${esc(l.page)} <span class="muted">${l.tag ? esc(l.tag) : "no tag"}</span>`).join("<br>");
      return { date: p.date, account: d.accounts[p.account], title: p.title, post: p.post, seen: p.seen, clicks: p.clicks, link: linkText,
        visits: tags.length ? s.visits : null, product: tags.length ? s.product : null, demo: tags.length ? s.demo : null, form: tags.length ? s.form : null,
        note: [shared.length ? `Tag shared by ${shareCount[shared[0]]} posts; visits are for all of them` : "",
          ...tags.filter((t2) => /^brand-page \/ /.test(t2) && !isProfile(t2)).map((t2) => `Tag ${t2} doesn't follow the usual pattern (campaign brand-page is for the profile button); no visits matched it`)]
          .filter(Boolean).join(". ") };
    });
    table($("lis-posts"), { rows: postRows, search: "posts", sortKey: "date", pageSize: 15, columns: [
      { key: "date", label: "Posted", fmt: (v) => dayYear(v) }, { key: "account", label: "Account", search: true },
      { key: "title", label: "Post", search: true, fmt: (v, r) => (r.post ? `<a href="${esc(r.post)}" target="_blank" rel="noopener">${esc(v)}</a>` : esc(v)) },
      { key: "seen", label: "Seen", num: true, fmt: num }, { key: "clicks", label: "Clicks", num: true, fmt: num },
      { key: "link", label: "Link in the post", sort: false, fmt: (v) => v },
      { key: "visits", label: "Visits", num: true, fmt: num }, { key: "product", label: "Product page", num: true, fmt: num },
      { key: "demo", label: "/demo", num: true, fmt: num }, { key: "form", label: "Demo form", num: true, fmt: num },
      { key: "note", label: "Note", sort: false }] });
    $("lis-posts-source").textContent = `Posts from ${dayYear(a)}. Seen and clicks: LinkedIn exports (brand page clicks are every click on the post; Kumar's are visits to links, only for his 3 latest posts). ` +
      `Links: read from each post with Apify. Visits and steps: Google Analytics, matched by the link's tags, ${range(a, end)}. "-" means no tagged link or no number from LinkedIn.`;

    // where they went: the pages each tag's visits landed on, and the other pages they opened
    const byTag = {};
    d.landed.forEach(([date, g, t, page, v]) => { if (inP(date) && t) { const x = byTag[t] || (byTag[t] = { group: g, land: {}, open: {} }); x.land[page] = (x.land[page] || 0) + v; } });
    d.opened.forEach(([date, g, t, page, v]) => { if (inP(date) && byTag[t]) byTag[t].open[page] = (byTag[t].open[page] || 0) + v; });
    const top = (o, skip = {}) => Object.entries(o).filter(([k]) => !(k in skip)).sort((x, y) => y[1] - x[1]).slice(0, 5).map(([k, v]) => `${esc(k)} <span class="muted">${num(v)}</span>`).join("<br>") || "-";
    const whereRows = Object.entries(byTag).map(([t, x]) => ({ account: d.accounts[x.group] + (isProfile(t) ? ", profile button" : ""), tag: t,
      visits: Object.values(x.land).reduce((s, v) => s + v, 0), landed: top(x.land), next: top(x.open, x.land) }));
    table($("lis-where"), { rows: whereRows, sortKey: "visits", pageSize: 15, columns: [
      { key: "account", label: "From" }, { key: "tag", label: "Tag (campaign / content)" }, { key: "visits", label: "Visits", num: true, fmt: num },
      { key: "landed", label: "Landed on", sort: false, fmt: (v) => v }, { key: "next", label: "Then opened", sort: false, fmt: (v) => v }] });
    $("lis-where-source").textContent = `Source: Google Analytics, ${range(a, end)}. Up to 5 pages each. "Then opened" counts visits that opened each page, leaving out the landing pages, so a visit can show under more than 1 page.`;

    // new posts missing a tag: only posts from when the account started tagging links
    const missing = d.posts.filter((p) => p.date >= d.tags_from[p.account] && p.links.some((l) => !l.tagged));
    // from 25 Nov 2026 every post gets its own tag (agreed 24 Nov 2026), so a new post sharing a tag is flagged too
    const ONE_TAG_FROM = "2026-11-25", tagCount = {};
    d.posts.forEach((p) => new Set(p.links.map((l) => l.tag).filter(Boolean)).forEach((t2) => { tagCount[t2] = (tagCount[t2] || 0) + 1; }));
    const sharing = d.posts.filter((p) => p.date >= ONE_TAG_FROM && p.links.some((l) => l.tag && tagCount[l.tag] > 1));
    const sharedHtml = sharing.map((p) => `<p class="lis-flag">${dayYear(p.date)}, ${esc(d.accounts[p.account])}: <a href="${esc(p.post)}" target="_blank" rel="noopener">${esc(p.title)}</a>. ` +
      `Its tag is also on another post, so their visits can't be told apart. From 25 Nov 2026 each post gets its own tag.</p>`).join("");
    $("lis-missing").innerHTML = sharedHtml + (missing.length ? missing.map((p) => `<p class="lis-flag">${dayYear(p.date)}, ${esc(d.accounts[p.account])}: <a href="${esc(p.post)}" target="_blank" rel="noopener">${esc(p.title)}</a>. ` +
      `${p.links.filter((l) => !l.tagged).length} of its ${p.links.length} links to opsera.ai has no tags, so its visits count as account unknown.</p>`).join("")
      : sharing.length ? "" : `<p class="muted">Every post since tagged links started has tags on its opsera.ai links.</p>`);
    saveView();
  };
  $("lis-period").onclick = (e) => { const b = e.target.closest("button"); if (b) pick(b.dataset.k); };
  pick(view.lis || "d90");
}
let lisLoad = null;
function openLinkedinSite() {
  if (!lisLoad) lisLoad = load("linkedin_to_site.json").then(renderLinkedinSite)
    .catch((err) => { $("lis-funnels").innerHTML = `<p class="muted">LinkedIn to website isn't available right now: ${esc(err.message)}</p>`; });
  return lisLoad;
}

let hubsLoad = null;
function openHubs() {
  if (!hubsLoad) hubsLoad = Promise.all([load("campaign_hubs.json"), load("lookup.json")]).then(([h, lk]) => renderHubs(h, lk))
    .catch(() => { $("hubs-cards").innerHTML = `<p class="muted">Hub and spoke campaigns aren't available right now.</p>`; });
  return hubsLoad;
}

// ---------- PR and media: every article, interview, byline, podcast and press mention, by quarter ----------

const PR_TYPES = ["Press release", "Byline", "Interview", "Podcast", "Mention", "Briefing", "Partnership", "Passing mention", "Developer article"];
const PR_PLACED = PR_TYPES.slice(0, 5);   // briefings, partnership pages, passing mentions, developer articles and drafts show in the list but aren't placements (agreed 6 Nov 2026)
const prPlacement = (r) => PR_PLACED.includes(r.type) && !r.status;
const PR_TOPICS = ["Forge", "AI-SDLC", "Modernization", "Security", "Unified Insights", "Salesforce", "Other"];
const PR_TIERS = ["Top tier", "Trade press", "Other"];
const prSite = (u) => (u ? new URL(u).hostname.replace(/^www\./, "") : "");
// Each outlet placements ran on, most pieces first. Wire services are left out: they carry a release, they don't cover it.
function prOutlets(rows) {
  const m = new Map();
  rows.forEach((r) => r.sites.forEach((x) => {
    if (/newswire/i.test(x.outlet)) return;
    if (!m.has(x.outlet)) m.set(x.outlet, { outlet: x.outlet, site: prSite(x.link), n: 0 });
    m.get(x.outlet).n += 1;
  }));
  return [...m.values()].sort((a, b) => b.n - a.n || a.outlet.localeCompare(b.outlet));
}
// The logo wall: each outlet's site icon (from Google's favicon service, which is sent the site's address only) and its name
function logoWall(el, outlets, picked) {
  el.innerHTML = outlets.length ? outlets.map((o) => `<button type="button" class="logo${picked === o.outlet ? " on" : ""}" data-outlet="${esc(o.outlet)}" aria-pressed="${picked === o.outlet}">${
    o.site ? `<img src="https://www.google.com/s2/favicons?domain=${encodeURIComponent(o.site)}&amp;sz=64" alt="" width="28" height="28" loading="lazy">`
      : `<span class="logo-blank" aria-hidden="true">${esc(o.outlet[0])}</span>`}<span>${esc(o.outlet)}</span></button>`).join("")
    : `<p class="muted">No placements in this period.</p>`;
}
let prPickOutlet = null;   // set once the PR list is drawn: shows only one outlet's pieces
const prWords = (t) => (t.toLowerCase().match(/[a-z0-9]+/g) || []).join(" ");
function openPrMedia() {
  if (!prLoad) prLoad = Promise.all(["pr_media.json", "pr_media_ga.json", "pr_media_ahrefs.json", "share_of_voice.json", "pr_opportunities.json", "pr_catapult.json"]
    .map((f) => load(f).catch(() => null))).then(([d, ga, ah, sov, ops, cat]) => {
      if (!d) throw new Error("the list is missing");
      renderPrMedia(d, ga || { by_link: {} }, ah || { by_domain: {}, by_link: {} }, sov);
      renderPrOps(ops);
      renderCatapult(cat);
    })
    .catch((err) => { $("pr-status").textContent = `Couldn't load the PR and media list: ${err.message}`; });
}

// One row per piece, and one row per press release with every site it ran on (agreed 4 Nov 2026)
function prRows(d, ga, ah) {
  const rows = [], releases = new Map();
  d.items.forEach((x) => {
    const site = prSite(x.link), dom = ah.by_domain[site] || {}, a = ah.by_link[x.link], g = ga.by_link[x.link];
    const one = { ...x, sites: [{ outlet: x.outlet, link: x.link }], dr: dom.domain_rating ?? null, dr_checked: dom.checked || null, tier: dom.tier || "",
      ga: g || null, ah: a || null, people: x.quoted ? x.quoted.split(", ") : [], readership: x.readership ?? null, status: x.status || "" };
    if (x.type !== "Press release" || x.status) { rows.push(one); return; }   // a copy still to review stays on its own, so it can't hide the release
    const key = prWords(x.title), have = releases.get(key);
    if (!have) { releases.set(key, one); rows.push(one); return; }
    have.sites.push({ outlet: x.outlet, link: x.link });
    if (x.date < have.date) have.date = x.date;
    if (/newswire/i.test(x.outlet)) { have.outlet = x.outlet; have.link = x.link; }   // the wire is the release's own page
    if ((one.dr ?? -1) > (have.dr ?? -1)) { have.dr = one.dr; have.tier = one.tier; }
    if (g) have.ga = have.ga ? { visits: have.ga.visits + g.visits, engaged: have.ga.engaged + g.engaged, demos: have.ga.demos + g.demos } : { ...g };
    if (a) have.ah = have.ah ? { org_traffic: (have.ah.org_traffic || 0) + (a.org_traffic || 0), top_keywords: [...have.ah.top_keywords, ...a.top_keywords],
      links_to_opsera: have.ah.links_to_opsera || a.links_to_opsera } : { ...a };
    have.placed_by = [...new Set([have.placed_by, x.placed_by].filter(Boolean))].join(", ");
    if (one.readership != null) have.readership = (have.readership || 0) + one.readership;   // each site's own readers
  });
  rows.forEach((r) => { r.quarter = quarterName(r.date); r.year = r.date.slice(0, 4); });
  return rows;
}

function renderPrMedia(d, ga, ah, sov) {
  $("pr-status").textContent = "";
  const all = prRows(d, ga, ah);
  // Top numbers follow the period picker like every other tab (agreed 25 Nov 2026): week, month or quarter, against the one before
  const count = (w, type) => all.filter((r) => r.date >= w.start && r.date <= w.end && prPlacement(r) && (!type || r.type === type)).length;
  const fillCards = () => {
    const pp = periodsFor(periodMode === "day" ? "week" : periodMode, d.start_date, d.checked), when = range(pp.cur.start, pp.cur.end);
    $("pr-cards").innerHTML = [["Placements", null], ...PR_PLACED.map((t) => [t === "Mention" ? "Other mentions" : `${t}s`, t])].map(([label, type]) => {
      const cur = count(pp.cur, type), prev = pp.prev ? count(pp.prev, type) : null;
      return card(`${label}, ${when}`, num(cur), pp.prev ? `${pp.prevName}: ${num(prev)}` : pp.none, cmpDelta(cur, prev));
    }).join("");
    $("pr-cards-source").textContent = `${pp.why ? `${pp.why} ` : ""}${periodMode === "day" ? "PR has no Day view, so this shows Week. " : ""}Source: ${d.source}, checked ${dayYear(d.checked)}. ${when}` +
    `${pp.prev ? `, compared with ${range(pp.prev.start, pp.prev.end)}` : ""}. A press release counts once, however many sites ran it. Briefings, partnership pages, passing mentions, developer articles, drafts and pieces still to review don't count as placements.`;
  };
  fillCards(); monthlyTabs.push(fillCards);

  // Filters: outlet, type, year, quarter, person, topic and outlet tier
  const f = { outlet: "", type: "", year: "", quarter: "", person: "", topic: "", tier: "" };
  const opts = {
    outlet: [...new Set(all.flatMap((r) => r.sites.map((s) => s.outlet)))].sort((a, b) => a.localeCompare(b)),
    type: PR_TYPES, year: [...new Set(all.map((r) => r.year))].sort().reverse(), quarter: ["Q1", "Q2", "Q3", "Q4"],
    person: [...new Set(all.flatMap((r) => r.people))].sort(), topic: PR_TOPICS, tier: PR_TIERS,
  };
  const names = { outlet: "Outlet", type: "Type", year: "Year", quarter: "Quarter", person: "Opsera person", topic: "Topic", tier: "Outlet tier" };
  $("pr-filters").innerHTML = Object.keys(f).map((k) => `<label class="pick">${names[k]} <select data-f="${k}"><option value="">All</option>${
    opts[k].map((o) => `<option>${esc(o)}</option>`).join("")}</select></label>`).join("");
  const keep = (r) => (!f.outlet || r.sites.some((s) => s.outlet === f.outlet)) && (!f.type || r.type === f.type) && (!f.year || r.year === f.year)
    && (!f.quarter || r.quarter.startsWith(f.quarter)) && (!f.person || r.people.includes(f.person)) && (!f.topic || r.topic === f.topic) && (!f.tier || r.tier === f.tier);

  const n0 = (v) => (v == null ? "-" : num(v));
  const outletCell = (v, r) => r.sites.length > 1
    ? `${esc(v)}<div class="muted small">Ran on ${r.sites.length} sites: ${r.sites.map((s) => `<a href="${esc(s.link)}" target="_blank" rel="noopener">${esc(s.outlet)}</a>`).join(", ")}</div>`
    : esc(v);
  // The table shows 5 columns; clicking a row opens the rest underneath it (agreed 4 Nov 2026)
  const cols = [
    { key: "date", label: "Published", fmt: (v, r) => (r.status === "In draft" ? esc(r.status) : `${esc(dayYear(v))}${r.status ? `<div class="muted small">${esc(r.status)}</div>` : ""}`), cls: "pr-date" },
    { key: "outlet", label: "Outlet", fmt: outletCell, cls: "pr-outlet" },
    { key: "title", label: "Title", fmt: linked, cls: "pr-title" },
    { key: "type", label: "Type", cls: "pr-type" },
    { key: "quoted", label: "Opsera people", cls: "pr-people" },
    { key: "readership", label: "Readership", fmt: (v) => (v == null ? "" : num(v)), cls: "pr-reach num" },
  ];
  const facts = (r) => [
    ["Topic", esc(r.topic || "-")], ["Outlet tier", esc(r.tier || "-")], ["Placed by", esc(r.placed_by || "-")],
    ["Visits to opsera.ai", n0(r.ga?.visits)], ["Engaged visits", n0(r.ga?.engaged)], ["Demo form sends", n0(r.ga?.demos)],
    ["Google visits a month (Ahrefs estimate)", n0(r.ah?.org_traffic)],
    ["Top searches (Ahrefs estimate)", r.ah?.top_keywords?.length ? esc(r.ah.top_keywords.slice(0, 3).join(", ")) : "-"],
    [`Domain Rating (Ahrefs estimate${r.dr_checked ? `, last read ${dayYear(r.dr_checked)}` : ""})`, n0(r.dr)],
    ["Links to opsera.ai (Ahrefs estimate)", r.ah ? (r.ah.links_to_opsera ? "Yes" : "No") : "-"],
  ];
  const detail = (r) => `<dl class="row-facts">${facts(r).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>`;
  const draw = () => {
    const rows = all.filter(keep);
    // Best performing: the most demo requests, then the most visits, from pieces that sent any visits
    const best = rows.filter((r) => r.ga && r.ga.visits > 0).sort((a, b) => b.ga.demos - a.ga.demos || b.ga.visits - a.ga.visits).slice(0, 5);
    $("pr-best").innerHTML = best.length ? `<ol class="pr-best">${best.map((r) => `<li><a href="${esc(r.link)}" target="_blank" rel="noopener">${esc(r.title)}</a>
      <span class="muted">${esc(r.outlet)}, ${esc(dayYear(r.date))}: ${num(r.ga.visits)} visit${r.ga.visits === 1 ? "" : "s"}, ${num(r.ga.engaged)} engaged, ${num(r.ga.demos)} demo request${r.ga.demos === 1 ? "" : "s"}</span></li>`).join("")}</ol>
      ${best.length < 5 ? `<p class="muted">Only ${num(best.length)} of these pieces sent any visits to opsera.ai.</p>` : ""}`
      : `<p class="muted">None of these pieces sent visits to opsera.ai.</p>`;
    $("pr-count").textContent = `${num(rows.length)} of ${num(all.length)} pieces`;
    $("pr-list").innerHTML = byQuarter(rows, cols, d.checked, detail, d.start_date);
    logoWall($("pr-logos"), wall, f.outlet);
  };
  // The logo wall: outlets with a placement this quarter (the quarter view's period). Clicking one filters the list to it.
  const qp = periodsFor("cq", d.start_date, d.checked);
  const wall = prOutlets(all.filter((r) => r.date >= qp.cur.start && r.date <= qp.cur.end && prPlacement(r)));
  $("pr-logos-title").textContent = `Where we were covered, ${quarterName(qp.cur.start)}: ${num(wall.length)} outlet${wall.length === 1 ? "" : "s"}`;
  prPickOutlet = (outlet) => {
    f.outlet = outlet;
    $("pr-filters").querySelector('[data-f="outlet"]').value = outlet;
    draw();
  };
  $("pr-logos").addEventListener("click", (e) => {
    const b = e.target.closest("[data-outlet]"); if (!b) return;
    prPickOutlet(f.outlet === b.dataset.outlet ? "" : b.dataset.outlet);
  });
  $("pr-list").addEventListener("click", toggleDetail);
  $("pr-list").addEventListener("keydown", toggleDetail);
  $("pr-filters").addEventListener("change", (e) => { const k = e.target.dataset.f; if (k) { f[k] = e.target.value; draw(); } });
  draw();
  $("pr-best-source").textContent = `Source: Google Analytics, visits by referring site, ${range(ga.ga_start || "2026-04-01", ga.ga_end || d.checked)}. Most sites only pass on their own name, so a visit counts for the newest piece on that site.`;
  if ($("pr-ah-read")) $("pr-ah-read").textContent = ah.checked ? `Last read ${dayYear(ah.checked)}.` : "";
  $("pr-list-source").textContent = `Sources: ${d.source}, checked ${dayYear(d.checked)}. Google Analytics for visits. Ahrefs estimates checked ${ah.checked ? dayYear(ah.checked) : "-"}. Outlet tier from Domain Rating: top tier 85 and up, trade press 70 to 84, other below 70.`;

  // Share of voice: headlines naming each company, this quarter so far against the same days of the quarter before
  if (sov) {
    const cos = ["Opsera", "Harness", "CloudBees", "Copado", "Gearset", "LinearB"];
    const p = periodsFor("cq", sov.start_date, sov.checked);
    const sum = (w) => { const c = Object.fromEntries(cos.map((k) => [k, 0]));
      (sov.days || []).filter((d) => d.date >= w.start && d.date <= w.end).forEach((d) => cos.forEach((k) => { c[k] += d.counts[k] || 0; }));
      return c; };
    const rows = [[`${quarterName(p.cur.start)}${p.why ? "" : " so far"}, ${range(p.cur.start, p.cur.end)}`, sum(p.cur)]];
    if (p.prev) rows.push([p.why ? `${quarterName(p.prev.start)}, ${range(p.prev.start, p.prev.end)}` : `${p.prevName.replace(",", ", same days:")}`, sum(p.prev)]);
    $("pr-sov").innerHTML = `<div class="table-wrap"><table><thead><tr><th scope="col">Days</th>${cos.map((c) => `<th class="num" scope="col">${c}</th>`).join("")}<th class="num" scope="col">Opsera's share</th></tr></thead><tbody>${
      rows.map(([name, c]) => { const tot = cos.reduce((t, k) => t + c[k], 0);
        return `<tr><td>${esc(name)}</td>${cos.map((k) => `<td class="num">${num(c[k])}</td>`).join("")}<td class="num">${tot ? pct((c.Opsera / tot) * 100) : "-"}</td></tr>`; }).join("")}</tbody></table></div>`;
    $("pr-sov-source").textContent = `Source: ${sov.source}, checked ${dayYear(sov.checked)}. ${p.why ? `${p.why} ${p.prev ? "" : `${p.none}. `}` : "Compares this quarter so far with the same number of days of the quarter before. "}Counts Google News articles whose headline names the company, leaving out each company's own site. Never added to the rows above.`;
  }
}
// Catapult's own quarterly report: their numbers, shown apart and never added to the placement count (agreed 9 Nov 2026)
function renderCatapult(c) {
  if (!c) return;
  $("pr-catapult-panel").hidden = false;
  $("pr-catapult-title").textContent = `Catapult's report, ${c.quarter} (${c.range})`;
  $("pr-catapult").innerHTML = c.items.map((x) => card(esc(x.label), esc(x.value), esc(x.detail))).join("");
  $("pr-catapult-source").textContent = `Source: ${c.source}.`;
  if (c.analysts?.length) {   // analyst work, its own box (agreed 10 Nov 2026)
    $("pr-analysts-panel").hidden = false;
    $("pr-analysts-title").textContent = `Analysts, ${c.quarter}`;
    $("pr-analysts").innerHTML = c.analysts.map((x) => `<li>${esc(x)}</li>`).join("");
    $("pr-analysts-source").textContent = `Source: ${c.source}.`;
  }
}

// Open and missed opportunities, from SamsonPR's tracker (agreed 6 Nov 2026)
function renderPrOps(ops) {
  if (!ops || !ops.items.length) { $("pr-ops-panel").hidden = true; return; }
  const sentence = (t) => t.charAt(0).toUpperCase() + t.slice(1).toLowerCase().replace(/\bopsera\b/g, "Opsera");
  const when = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? dayYear(v) : v);
  $("pr-ops").innerHTML = `<div class="table-wrap"><table><thead><tr><th scope="col">Outlet</th><th scope="col">Ask</th><th scope="col">Status</th><th scope="col">Deadline</th></tr></thead><tbody>${
    ops.items.map((o) => `<tr><td>${esc(o.outlet)}</td><td class="wrap">${esc(o.ask)}</td><td>${esc(sentence(o.status))}${o.status === "Missed" && o.follow_up ? `<div class="muted small">${esc(sentence(o.follow_up))}</div>` : ""}</td><td>${esc(when(o.deadline))}</td></tr>`).join("")}</tbody></table></div>`;
  $("pr-ops-source").textContent = `Source: ${ops.source}, read ${dayYear(ops.read)}.`;
  $("pr-ops-read").textContent = `Last read ${dayYear(ops.read)}.`;
}

// ---------- Events: one row per event. HubSpot lists and meetings, and Google Analytics form fills, side by side ----------

function renderEvents(hub, leads, sf) {
  const rows = hub.event_rows || [];
  if (!rows.length) { $("events-table").innerHTML = `<p class="muted">No data</p>`; return; }
  const fills = {};
  Object.values(leads.lines).forEach((l) => l.pages.forEach((p) => { fills[p.page] = (fills[p.page] || 0) + p.count; }));
  const list = rows.map((e) => ({ ...e,
    when: e.first_day ? (e.first_day === e.last_day ? dayYear(e.first_day) : range(e.first_day, e.last_day)) : "Date not known",
    form_fills: e.pages.length ? e.pages.reduce((t, p) => t + (fills[p] || 0), 0) : null,
    sf_meetings: e.sf_people_with_meeting ?? null }));   // from HubSpot contacts' Salesforce Campaign IDs and calendar meetings
  const dash = (v) => (v == null ? "-" : num(v));
  table($("events-table"), { rows: list, search: "events", sortKey: "first_day", columns: [
    { key: "name", label: "Event", search: true, fmt: (v, r) => `${esc(v)}<br><span class="muted">${esc(r.kind)}. ${r.when}</span>`, csv: (r) => `${r.name} | ${r.kind} | ${r.first_day || "Date not known"}${r.last_day && r.last_day !== r.first_day ? ` to ${r.last_day}` : ""}` },
    { key: "signed_up", label: "Signed up", num: true, fmt: dash },
    { key: "attended", label: "Attended", num: true, fmt: dash },
    { key: "form_fills", label: "Event page form fills", num: true, fmt: dash },
    { key: "meetings_after", label: "Meetings afterwards", num: true, fmt: dash },
    { key: "people_with_meeting", label: "People with a meeting", num: true, fmt: dash },
    { key: "meetings_upcoming", label: "Meetings booked for later", num: true, fmt: dash },
    { key: "sf_members", label: "In the Salesforce campaign", num: true, fmt: dash },
    { key: "sf_meetings", label: "Meetings from this event", num: true, fmt: dash },
  ] });
  // Each event's note sits under the table, so the rows stay short
  $("events-notes").innerHTML = list.filter((e) => e.note).map((e) => `<li><strong>${esc(e.name)}:</strong> ${esc(e.note)}</li>`).join("");
  // Salesforce member exports, with each person's status (added 10 Nov 2026). Counts only.
  const exp = sf?.event_members || [];
  if (exp.length) {
    const names = Object.fromEntries(rows.map((e) => [e.key, e.name]));
    $("events-sf-panel").hidden = false;
    table($("events-sf-table"), { rows: exp.map((e) => ({ name: names[e.key] || e.campaign, members: e.members, export: e.export,
      statuses: Object.entries(e.statuses).sort((x, y) => y[1] - x[1]).map(([k, n]) => `${k} ${num(n)}`).join(", "), met: e.people_with_meeting })),
      sortKey: "members", columns: [
        { key: "name", label: "Event" },
        { key: "members", label: "Members", num: true, fmt: num },
        { key: "statuses", label: "By status", sort: false },
        { key: "met", label: "Meeting set after the event", num: true, fmt: num },
        { key: "export", label: "Pulled", fmt: (v) => dayYear(v) },
      ] });
    // members from HubSpot's synced Salesforce campaign members since 23 Nov 2026; meetings still from David's last meetings exports
    $("events-sf-source").textContent = exp.some((e) => e.from === "HubSpot")
      ? `Source: Salesforce campaign members as synced to HubSpot, matched by email to David's last Salesforce meetings export (${dayYear(sf.exports.meetings)}). Counts only.`
      : `Source: Salesforce campaign member exports, matched by email to the meetings export (${dayYear(sf.exports.meetings)}). Counts only.`;
  }
  $("events-source").textContent = `Sources: HubSpot lists and calendar meetings, updated ${dayYear((hub.event_rows_pulled_at || hub.pulled_at).slice(0, 10))}. Event page form fills: Google Analytics, ${range(leads.start_date, leads.end_date)} (Pacific time).`;
}

// Flutter 2026 on Luma: registered, confirmed and attended, and registrations by UTM source (added 9 Nov 2026)
function renderLuma(l) {
  $("events-luma-panel").hidden = false;
  // Luma's file is the number shown; Valentina reported a different total (Purav, 23 Nov 2026)
  $("events-luma-cards").innerHTML = card("Registered", num(l.registered), `${num(l.waitlist)} on the waitlist, ${num(l.declined)} declined` +
    (l.reported_registered && l.reported_registered !== l.registered ? `. The events team reported ${num(l.reported_registered)}` : "")) +
    card("Confirmed", num(l.confirmed)) + card("Attended", num(l.attended), `${num(l.attended - l.attended_staff)} without Opsera staff`);
  $("events-luma-sources").innerHTML = `<div class="table-wrap"><table><thead><tr><th scope="col">Where they registered from (UTM source)</th><th class="num" scope="col">Registered</th><th class="num" scope="col">Confirmed</th><th class="num" scope="col">Attended</th></tr></thead><tbody>${
    l.sources.map((s) => `<tr><td>${esc(s.source)}</td><td class="num">${num(s.registered)}</td><td class="num">${num(s.confirmed)}</td><td class="num">${num(s.attended)}</td></tr>`).join("")}</tbody></table></div>`;
  $("events-luma-source").textContent = `Source: ${l.source}, exported ${dayYear(l.exported)}. Attended means checked in on Luma. Counts only.`;
}

// ---------- Campaigns: 1 row per campaign. Google Analytics link tags and HubSpot, side by side ----------

let campaignsLoad = null;
function openCampaigns() {
  if (!campaignsLoad) campaignsLoad = Promise.all(["lookup.json", "hubspot.json", "email_sends.json"].map(load)).then(([d, hub, es]) => renderCampaigns(d, withEmailNumbers(hub, es)))
    .catch((err) => { $("campaigns-status").textContent = `Couldn't load the campaign numbers: ${err.message}`; });
  return campaignsLoad;
}
// HubSpot puts its campaign number in front of the name in link tags ("50406442-DG-FY27-..."); one name per campaign
const campaignKey = (n) => { const x = n.replace(/^\d+-/, "").trim(); return /\s/.test(x) ? x : x.replace(/\+/g, " "); };   // "Magic+Quadrant+2026" is a link tag with + for spaces
const leftOutCampaign = (n) => /\b(abm|abx|microsite)\b/i.test(n) || /^ET-/.test(n) || /^[a-z0-9-]+\.[a-z]{2,}$/i.test(n);
// Email sources whose unengaged visits are link checkers (NEWSLETTER_SOURCES in scripts/fetch_data.py, 21 Dec 2026)
const EMAIL_ROBOT_SOURCES = new Set(["dg_newsletter", "hs_email", "hubspot", "newsletter"]);

function renderCampaigns(d, hub) {
  const gaLast = lastFullDayPacific(d.end_date, d.pulled_at);
  const dayOf = (i) => addDays(d.start_date, i);
  let mode = "period";
  const draw = () => {
    const cur = mode === "all" ? { start: d.start_date, end: gaLast } : (periodsFor(periodMode, d.start_date, gaLast).cur || { start: d.start_date, end: gaLast });
    const rows = {};
    const row = (name) => rows[campaignKey(name)] || (rows[campaignKey(name)] = { name: campaignKey(name), visits: 0, engaged: 0, forms: 0,
      emails: 0, sends: 0, opens: 0, clicks: 0, deals: 0, amount: 0 });
    const inRange = (date) => date >= cur.start && date <= cur.end;
    // Email link checkers (21 Dec 2026, Purav): visits from email links with no engagement are robots, the same rule as
    // Website visits (EMAIL_ROBOT_SOURCES, NEWSLETTER_SOURCES in fetch_data.py), so only engaged email visits count here
    let robotsOut = 0;
    for (const [day, c, s, v, e] of d.campaign_visits) {
      if (!inRange(dayOf(day)) || leftOutCampaign(campaignKey(d.campaigns[c]))) continue;
      const robot = EMAIL_ROBOT_SOURCES.has(String(d.sources[s] || "").split(" / ")[0]);
      const r = row(d.campaigns[c]); r.visits += robot ? e : v; r.engaged += e;
      if (robot) robotsOut += v - e;
    }
    // engaged email-link visits from link-checker towns (data centres, 4 New Jersey towns, no city) are robots too (21 Dec 2026)
    for (const [day, c, , n] of (d.campaign_engaged_robots || [])) {
      if (!inRange(dayOf(day)) || leftOutCampaign(campaignKey(d.campaigns[c]))) continue;
      const r = row(d.campaigns[c]); r.visits -= n; r.engaged -= n; robotsOut += n;
    }
    for (const [day, , c, n] of d.forms) {
      if (c < 0 || !inRange(dayOf(day)) || leftOutCampaign(campaignKey(d.campaigns[c]))) continue;
      row(d.campaigns[c]).forms += n;
    }
    for (const e of (hub.emails?.rows || [])) {
      if (!e.campaign || !inRange(e.sent_on) || leftOutCampaign(e.campaign)) continue;
      const r = row(e.campaign); r.emails += 1; r.sends += e.delivered; r.opens += e.opens; r.clicks += e.clicks;
    }
    for (const x of (hub.campaign_deals || [])) {
      if (!x.campaign || !inRange(x.date) || leftOutCampaign(x.campaign)) continue;
      const r = row(x.campaign); r.deals += 1; r.amount += x.amount;
    }
    const list = Object.values(rows).filter((r) => r.visits || r.forms || r.sends || r.deals);
    $("campaigns-status").textContent = list.length ? "" : "No campaigns in this period.";
    $("campaigns-title").textContent = `Every campaign, ${range(cur.start, cur.end)}`;
    table($("campaigns-table"), { rows: list, search: "campaigns", sortKey: "visits", columns: [
      { key: "name", label: "Campaign", search: true },
      { key: "visits", label: "Visits", num: true, fmt: num },
      { key: "engaged", label: "Engaged visits", num: true, fmt: num },
      { key: "forms", label: "Form fills", num: true, fmt: num },
      { key: "emails", label: "Emails sent", num: true, fmt: num },
      { key: "sends", label: "Emails delivered", num: true, fmt: num },
      { key: "opens", label: "Email opens", num: true, fmt: num },
      { key: "clicks", label: "Email clicks", num: true, fmt: num },
      { key: "deals", label: "Deals", num: true, fmt: num },
      { key: "amount", label: "Deal amount", num: true, fmt: money },
    ] });
    $("campaigns-source").textContent = `Visits, engaged visits and form fills: Google Analytics, ${range(cur.start, cur.end)} (Pacific time). Form fills leave out job applications. ` +
      `Visits leave out email link checkers: visits from email links (tagged hs_email, dg_newsletter, hubspot or newsletter) with no engagement, and engaged ones from data-centre towns, 4 New Jersey mail-security towns or no known city${robotsOut ? `, ${num(robotsOut)} in this period` : ""}, the same as Website visits.`;
    drawAdsFor(cur);
    $("campaigns-hub-source").textContent = `Emails and deals: HubSpot. ${emailNumbersNote(hub)} Deals updated ${dayYear(hub.pulled_at.slice(0, 10))}. Emails by the day they were sent; deals by the day they were created, open, won or lost.`;
  };
  $("campaigns-range").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    mode = b.dataset.r;
    $("campaigns-range").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    draw();
  });
  monthlyTabs.push(draw);   // follows the period switch
  draw();
}

// ---------- Pipeline tab: marketing sourced and influenced pipeline, and campaign-influenced meetings ----------
// From Salesforce exports, counts and totals only. Sales-only deals and every name stay out of the file.

function renderPipeline(sf) {
  // Counts and totals only, built from Salesforce exports kept outside the repo (scripts/build_salesforce_pipeline.py)
  const months = sf.months, sum = (list, k) => list.reduce((t, r) => t + r[k], 0);
  const days = [...new Set([sf.exports.opportunities, sf.exports.campaign_touches])].sort();   // the deal exports (meetings have their own line)
  const exports = days.length === 2 && days[0].slice(0, 7) === days[1].slice(0, 7) ? `${Number(days[0].slice(8))} and ${dayYear(days[1])}` : days.map(dayYear).join(" and ");
  const when = range(sf.opportunities_from, sf.opportunities_to);
  // Since 23 Nov 2026 deals come from HubSpot (synced from Salesforce); campaign touches, join dates and partner flags
  // stay on David's last exports, and no newer export will come
  const hsDeals = sf.deals_source === "HubSpot";
  const dealSrc = hsDeals ? `Salesforce deals as synced to HubSpot, pulled ${dayYear(sf.exports.opportunities)}` : null;
  const touchGap = `Campaign touches come from David's last Salesforce export (${dayYear(sf.exports.campaign_touches)}), so newer deals show only the campaigns on the deal itself.`;
  // The cards follow the period switch, by the day each deal was created, against the period before
  const dealsLast = addDays(sf.exports.opportunities, -1), deals = (n) => `${num(n)} deal${n === 1 ? "" : "s"}`;
  const bucketMetric = (label, k) => {
    const value = rangeSum(sf.days, `${k}_value`);
    return { label, value: rangeSum(sf.days, `${k}_deals`), fmt: deals, extra: (a, b) => `${money(value(a, b))} pipeline`, none: `${label.toLowerCase()} deals` };
  };
  compare({ id: "pipe", start: sf.opportunities_cover_from, last: dealsLast, fullPeriods: true,
    source: (a, b) => { $("pipe-export-gap").textContent = b > sf.exports.campaign_touches   // deals after the last campaign export can't show their campaigns yet
        ? (hsDeals ? touchGap : `The campaign export stops at ${dayYear(sf.exports.campaign_touches)}, so this may change when the next export arrives.`) : "";
      return hsDeals
        ? `Source: ${dealSrc}, created ${range(a, b)}, open, won and lost. Data starts on ${dayYear(sf.opportunities_cover_from)}.`
        : `Source: Salesforce opportunities created ${range(a, b)}, open, won and lost, exported ${exports}. The export starts on ${dayYear(sf.opportunities_cover_from)}. Updated when new exports arrive, not on Mondays.`; },
    metrics: [bucketMetric("Marketing sourced", "sourced"), bucketMetric("Marketing influenced", "influenced"), bucketMetric("Booking agency", "agency"),
      { label: "No contact linked", value: rangeSum(sf.days, "nocontact_deals"), fmt: deals, lowerIsBetter: true, sub: "Count only" }] });   // more deals without a contact is a data gap
  $("pipe-est-note").textContent = pipeEstimateNote(sf);
  $("pipe-undercount").textContent = `A campaign counts only if the person joined it within ${sf.window_days} days before the deal was created; ${num(sf.deals_left_out_by_window)} deal${sf.deals_left_out_by_window === 1 ? " was" : "s were"} left out by this rule.`;

  let group = "month";
  const drawTime = () => {
    const by = {};
    for (const m of months) {
      const key = group === "month" ? m.month : m.quarter;
      const x = by[key] || (by[key] = { key, label: group === "month" ? month(m.month) : m.quarter.replace(/ Q(\d)/, (q, n) => ` Q${n} (${["Feb to Apr", "May to Jul", "Aug to Oct", "Nov to Jan"][n - 1]})`),
        sourced_deals: 0, sourced_value: 0, influenced_deals: 0, influenced_value: 0, agency_deals: 0, agency_value: 0, nocontact_deals: 0 });
      ["sourced_deals", "sourced_value", "influenced_deals", "influenced_value", "agency_deals", "agency_value", "nocontact_deals"].forEach((k) => { x[k] += m[k] || 0; });
    }
    table($("pipe-time"), { rows: Object.values(by), sortKey: "key", columns: [
      { key: "key", label: group === "month" ? "Month" : "Quarter", fmt: (v, r) => esc(r.label), csv: (r) => r.label },
      { key: "sourced_deals", label: "Sourced deals", num: true, fmt: num },
      { key: "sourced_value", label: "Sourced value", num: true, fmt: money },
      { key: "influenced_deals", label: "Influenced deals", num: true, fmt: num },
      { key: "influenced_value", label: "Influenced value", num: true, fmt: money },
      { key: "agency_deals", label: "Booking agency deals", num: true, fmt: num },
      { key: "agency_value", label: "Booking agency value", num: true, fmt: money },
      { key: "nocontact_deals", label: "No contact linked deals", num: true, fmt: num },
    ] });
  };
  $("pipe-period").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    group = b.dataset.g;
    $("pipe-period").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    drawTime();
  });
  drawTime();
  $("pipe-time-source").textContent = (hsDeals ? `Source: ${dealSrc}, created ${when}.` : `Source: Salesforce opportunities created ${when}, exported ${exports}.`) + " Sourced and influenced are never added together." +
    (sf.opportunities_to > sf.exports.campaign_touches ? (hsDeals ? ` ${touchGap}` : ` The campaign export stops at ${dayYear(sf.exports.campaign_touches)}, so ${monthName(sf.opportunities_to)} may change when the next export arrives.`) : "");

  table($("pipe-campaigns"), { rows: sf.campaigns.map((c) => ({ ...c, bucket: { sourced: "Marketing sourced", influenced: "Marketing influenced", agency: "Booking agency" }[c.bucket] })),
    search: "campaigns", sortKey: "value", columns: [
      { key: "bucket", label: "Counts as", search: true },
      { key: "campaign", label: "Campaign", search: true, fmt: (v, r) => esc(v) + (r.flag ? `<br><span class="muted">Counted as marketing for now, ${esc(r.flag)}</span>` : "") },
      { key: "deals", label: "Deals", num: true, fmt: num },
      { key: "value", label: "Value", num: true, fmt: money },
    ] });
  $("pipe-campaigns-source").textContent = `Source: Salesforce Primary Campaign Source, Attrib First and Last Campaign, and campaign touches on each opportunity, created ${when}. Target-account campaign names are hidden.`;

  // Deals a person still needs to check: a campaign joined just outside the 90 days, or more than 1 source
  table($("pipe-review"), { rows: sf.to_review || [], sortKey: "date", columns: [
    { key: "date", label: "Created", fmt: (v) => dayYear(v), csv: (r) => r.date },
    { key: "amount", label: "Amount", num: true, fmt: money },
    { key: "stage", label: "Stage", search: true },
    { key: "counted_as", label: "Counted as now", search: true },
    { key: "campaigns", label: "Campaigns", fmt: (v) => v.map(esc).join("<br>"), csv: (r) => r.campaigns.join(" | ") },
    { key: "reasons", label: "Why it needs a check", fmt: (v) => v.map(esc).join("<br>"), csv: (r) => r.reasons.join(" | ") },
  ] });
  $("pipe-review-source").textContent = `Source: ${hsDeals ? dealSrc + "," : "Salesforce opportunities"} created ${when}, open, won and lost. ${num((sf.to_review || []).length)} deals. ` +
    "Existing customer and doubtful deals stay in the totals above. No company or person names.";

  // Open deals by stage, a snapshot on the export date (agreed 19 Nov 2026). Sales, partner and marketing deals, counts only.
  const st = sf.open_by_stage;
  $("pipe-stages").closest(".panel").hidden = !st;
  if (st) {
    table($("pipe-stages"), { rows: st.stages, columns: [
      { key: "stage", label: "Stage", sort: false },
      { key: "deals", label: "Open deals", num: true, sort: false, fmt: num },
      { key: "median_age", label: "Typical age (days)", num: true, sort: false, fmt: (v) => (v == null ? "-" : num(Math.round(v))) },
      { key: "over_90_days", label: "Open more than 90 days", num: true, sort: false, fmt: num },
      // days in stage from HubSpot are in the data but hidden (Purav, 23 Nov 2026): HubSpot's stage dates are unreliable
    ] });
    const total = st.stages.reduce((t, r) => t + r.deals, 0);
    $("pipe-stages-source").textContent = `Source: ${hsDeals ? dealSrc : `Salesforce opportunities export of ${dayYear(st.as_of)}`}, open deals created ${dayYear(st.since)} to ${dayYear(addDays(st.as_of, -1))}. ${num(total)} deals. Typical age is the middle value.`;
  }

  const older = sf.exports.meetings_older || [];
  const meetOlder = !older.length ? "" : older.length === 1 ? `. The ${dayYear(older[0])} export fills in people the newest one leaves out`
    : `. Earlier exports (${older.map(dayYear).join(", ")}) fill in people the newest one leaves out`;
  const mt = sf.meetings, OUT = ["Meeting Held", "Meeting Cancelled", "Meeting No Show - New Date TBD", "Meeting Changed", "Not recorded"];
  const outcome = (k) => rangeSum(mt.days, (r) => r.outcomes[k] || 0);
  compare({ id: "pipe-meet", start: mt.since, last: addDays(sf.exports.meetings, -1), fullPeriods: true,
    source: (a, b) => `Source: Salesforce campaign members with a meeting on ${range(a, b)}, exported ${dayYear(sf.exports.meetings)}${meetOlder}.`,
    metrics: [{ label: "People with a meeting", value: rangeSum(mt.days, "people"), fmt: num, sub: "After joining a marketing campaign" },
      { label: "Held", value: outcome("Meeting Held"), fmt: num }, { label: "Cancelled", value: outcome("Meeting Cancelled"), fmt: num, lowerIsBetter: true },
      { label: "No outcome recorded", value: outcome("Not recorded"), fmt: num, lowerIsBetter: true }] });
  table($("pipe-meet-months"), { rows: mt.months.map((m) => ({ key: m.month, label: month(m.month), people: m.people, ...Object.fromEntries(OUT.map((k) => [k, m.outcomes[k] || 0])) })),
    sortKey: "key", columns: [
      { key: "key", label: "Month of the meeting", fmt: (v, r) => esc(r.label), csv: (r) => r.label },
      { key: "people", label: "People", num: true, fmt: num },
      { key: "Meeting Held", label: "Held", num: true, fmt: num },
      { key: "Meeting Cancelled", label: "Cancelled", num: true, fmt: num },
      { key: "Meeting No Show - New Date TBD", label: "No show", num: true, fmt: num },
      { key: "Meeting Changed", label: "Moved", num: true, fmt: num },
      { key: "Not recorded", label: "No outcome recorded", num: true, fmt: num },
    ] });
  $("pipe-meet-source").textContent = `Source: Salesforce campaign members with a meeting, since ${dayYear("2026-04-01")}, exported ${dayYear(sf.exports.meetings)}${meetOlder}.`;
  table($("pipe-meet-campaigns"), { rows: mt.campaigns, search: "campaigns", sortKey: "people", columns: [
    { key: "campaign", label: "Campaign", search: true, fmt: (v, r) => esc(v) + (r.flag ? `<br><span class="muted">Counted as marketing for now, ${esc(r.flag)}</span>` : "") },
    { key: "people", label: "People with a meeting", num: true, fmt: num },
  ] });
}

function openContent() {
  if (!publishedLoad) publishedLoad = load("published.json").then((pub) => {
    renderPublished(pub);
    Promise.all([load("blog_types.json"), load("lookup.json")]).then(([bt, d]) => renderBlogTypes(pub, bt, d)).catch(() => { $("content-btype-cmp-cards").innerHTML = `<p class="muted">Blog types aren't available right now.</p>`; });
  })
    .catch(() => { $("content-published").innerHTML = `<p class="muted">The list of what we published isn't available right now.</p>`; });
  if (!contentLoad) contentLoad = Promise.all(["lookup.json", "hubspot.json"].map(load).concat(load("published.json").catch(() => null))).then(([d, hub, pub]) => renderContent(d, hub, pub))
    .catch((err) => { $("content-status").textContent = `Couldn't load the content numbers: ${err.message}`; });
  return contentLoad;
}

function renderContent(d, hub, pub) {
  const gaLast = lastFullDayPacific(d.end_date, d.pulled_at);
  const idx = (date) => Math.round((toDate(date) - toDate(d.start_date)) / 864e5);
  const typeOf = (path) => CONTENT_TYPES.find(([, , re]) => re.test(path));
  const pieces = d.pages.map((path, i) => ({ i, path, type: typeOf(path) })).filter((x) => x.type);
  const asset = (path) => d.asset_pages.some((a) => `${path}/`.startsWith(a));
  const bare = (title) => (title || "").replace(/\s*[-—|]\s*Opsera\s*$/i, "").trim().toLowerCase();
  let type = CONTENT_TYPES.some(([k]) => k === view.type) ? view.type : "all";   // from the address, if it names one

  // Month view: pick any month (Anand, 30 Nov 2026), and optionally show only what was published in it
  const pubPath = (u) => { try { return new URL(u).pathname.replace(/\/$/, "").toLowerCase() || "/"; } catch (e) { return ""; } };
  const pubDates = {};
  ((pub && pub.items) || []).forEach((it) => { const pth = pubPath(it.link); if (pth) pubDates[pth] = it.date; });
  const monthsList = [];
  for (let m = monthStart(d.start_date); m <= gaLast; m = addMonths(m, 1)) monthsList.push(m);
  let pickMonth = "", pubOnly = false;
  const fillMonthPick = () => {
    const show = periodMode === "month";
    $("content-month-row").hidden = !show;
    if (!show) return;
    if (!pickMonth || !monthsList.includes(pickMonth)) pickMonth = "";
    $("content-month").innerHTML = `<option value="">The period above</option>` + monthsList.slice().reverse().map((m) =>
      `<option value="${m}"${m === pickMonth ? " selected" : ""}>${monthName(m)} ${m.slice(0, 4)}${monthEnd(m) > gaLast ? " (so far)" : ""}</option>`).join("");
    $("content-pubonly").checked = pubOnly;
    $("content-pubonly-note").textContent = pub ? `Publish dates from ${dayYear(pub.start_date)}, checked ${dayYear(pub.checked)}.` : "The publish list isn't available right now.";
  };
  const draw = () => {
    fillMonthPick();
    const pm = periodMode === "month" && pickMonth ? pickMonth : "";
    const p = pm ? { cur: { start: pm, end: monthEnd(pm) > gaLast ? gaLast : monthEnd(pm) } } : periodsFor(periodMode, d.start_date, gaLast);
    const g = pm ? { cur: { start: pm, end: monthEnd(pm) > d.gsc_last_day ? d.gsc_last_day : monthEnd(pm) } } : periodsFor(periodMode, d.start_date, d.gsc_last_day);
    const cur = p.cur || { start: d.start_date, end: gaLast }, gcur = g.cur || { start: d.start_date, end: d.gsc_last_day };
    const publishedIn = (path) => { const dt = pubDates[path.toLowerCase()]; return dt && dt >= cur.start && dt <= cur.end; };
    const [a, b, ga, gb] = [idx(cur.start), idx(cur.end), idx(gcur.start), idx(gcur.end)];
    const stats = {};
    const row = (i) => stats[i] || (stats[i] = { visits: 0, engaged: 0, forms: 0, clicks: 0, from: {} });
    d.visits.forEach((r) => { if (r[0] >= a && r[0] <= b) { const s2 = row(r[1]); s2.visits += r[3]; s2.engaged += r[4];
      const ch = channelName(d.channels[r[2]]); s2.from[ch] = (s2.from[ch] || 0) + r[3]; } });
    // newsletter link checkers (24 Nov 2026): non-engaged visits from dg_newsletter don't count as content visits
    (d.newsletter_robots || []).forEach((r) => { if (r[0] >= a && r[0] <= b) { const s2 = row(r[1]); s2.visits -= r[3];
      const ch = channelName(d.channels[r[2]]); s2.from[ch] = (s2.from[ch] || 0) - r[3]; } });
    d.forms.forEach((r) => { if (r[0] >= a && r[0] <= b) row(r[1]).forms += r[3]; });
    // engagement time on the page itself: seconds in front of people, over times viewed (25 Nov 2026)
    (d.page_time || []).forEach((r) => { if (r[0] >= a && r[0] <= b) { const s2 = row(r[1]); s2.secs = (s2.secs || 0) + r[2]; s2.views = (s2.views || 0) + r[3]; } });
    // newsletter link checkers open each page once and spend no time on it, so their views come off too (like their visits)
    (d.newsletter_robots || []).forEach((r) => { if (r[0] >= a && r[0] <= b && stats[r[1]] && stats[r[1]].views) stats[r[1]].views = Math.max(1, stats[r[1]].views - r[3]); });
    d.gsc.forEach((r) => { if (r[0] >= ga && r[0] <= gb) row(r[1]).clicks += r[2]; });
    // deals by the month they were created: every month the period touches
    const months = new Set();
    for (let m = cur.start.slice(0, 7); m <= cur.end.slice(0, 7); m = addDays(monthEnd(`${m}-01`), 1).slice(0, 7)) months.add(m);
    const deals = (hub.deal_lines || []).filter((x) => months.has(x.month));
    const dealsFor = (piece, all) => (all ? hub.deal_lines || [] : deals)
      .filter((x) => x.first_page === piece.path || (x.first_form && bare(x.first_form) === bare(d.titles[piece.i])));
    const dealWords = (list) => (list.length ? `${list.length} (${money(list.reduce((t2, z) => t2 + z.amount, 0))})` : "0");
    const rows = pieces.filter((x) => type === "all" || x.type[0] === type).map((x) => {
      const s2 = stats[x.i] || { visits: 0, engaged: 0, forms: 0, clicks: 0, from: {} };
      const dl = dealsFor(x), dlAll = dealsFor(x, true);
      const top = Object.entries(s2.from).sort((u, v) => v[1] - u[1]).slice(0, 3)
        .map(([name, n]) => `${name.replace(/ \(.*\)$/, "")} ${Math.round((n / s2.visits) * 100)}%`).join(", ");
      const title = d.titles[x.i] && !/^page not found/i.test(d.titles[x.i]) ? d.titles[x.i].replace(/\s*[-—|]\s*Opsera\s*$/i, "") : x.path;
      return { kind: x.type[1], title, path: x.path, find: `${title} ${x.path}`, visits: s2.visits, engaged: s2.engaged, clicks: s2.clicks, from: top || "-",
        avgTime: s2.views ? s2.secs / s2.views : null,
        forms: s2.forms, formsLabel: asset(x.path) ? "downloads" : "form fills", deals: dl.length, dealsAll: dlAll.length,
        dealSort: dlAll.reduce((t2, z) => t2 + z.amount, 0) * 1000 + dl.length,   // sorts by deals since 1 Apr, then this period
        dealText: `This period: ${dealWords(dl)}. Since ${day(hub.start_date)}: ${dealWords(dlAll)}` };
    });
    const shown = rows.filter((r) => (r.visits || r.forms || r.clicks || r.deals || r.dealsAll || (pubOnly && publishedIn(r.path))) && (!pubOnly || publishedIn(r.path)));
    const typeName = type === "all" ? "Every piece" : CONTENT_TYPES.find(([k]) => k === type)[1];
    $("content-title").textContent = `${typeName}${pubOnly ? " published" : ""}, ${range(cur.start, cur.end)}`;
    table($("content-table"), { rows: shown, search: "titles and addresses", sortKey: "visits", pageSize: 25, columns: [
      { key: "find", label: "Piece", search: true, fmt: (v, r) => `<a href="https://opsera.ai${encodeURI(r.path)}" target="_blank" rel="noopener">${esc(r.title)}</a><br><small class="muted">${esc(r.kind)}: ${esc(r.path)}</small>` },
      { key: "visits", label: "Visits", num: true, fmt: num },
      { key: "engaged", label: "Engaged visits", num: true, fmt: num },
      { key: "avgTime", label: "Average engagement time per view", num: true, fmt: dur },
      { key: "clicks", label: "Google clicks", num: true, fmt: num },
      { key: "from", label: "Where visits came from", sort: false },
      { key: "forms", label: "Downloads or form fills", num: true, fmt: num },
      { key: "dealSort", label: "Deals it led to", num: true, fmt: (v, r) => esc(r.dealText), csv: (r) => r.dealText },
    ] });
    const left = rows.length - shown.length;
    $("content-status").textContent = left ? `Not showing ${num(left)} piece${left === 1 ? "" : "s"} with no visits, form fills, Google clicks or deals in this period.` : "";
    $("content-source").textContent = `Source: Google Analytics for visits, where they came from and form fills, ${range(cur.start, cur.end)} (Pacific time). Visits leave out email link checkers (visits with no engagement tagged dg_newsletter, hs_email, hubspot or newsletter).`;
    $("content-gsc-source").textContent = `Google clicks: Search Console, ${range(gcur.start, gcur.end)}.`;
    $("content-deals-source").textContent = `Deals: HubSpot marketing deals created in ${[...months].map((m) => month(m)).join(", ")}, updated ${dayYear(hub.pulled_at.slice(0, 10))}. ${num(deals.length)} deal${deals.length === 1 ? "" : "s"} in those months, ${num(shown.reduce((t2, r) => t2 + r.deals, 0))} of them traced to a piece here. Since ${dayYear(hub.start_date)}: ${num((hub.deal_lines || []).length)} deals, ${num(shown.reduce((t2, r) => t2 + r.dealsAll, 0))} traced to a piece.`;
  };

  $("content-type").innerHTML = [["all", "All"], ...CONTENT_TYPES.map(([k, label]) => [k, label])].map(([k, label]) =>
    `<button data-type="${k}" class="${k === type ? "on" : ""}">${esc(label)}</button>`).join("");
  $("content-type").addEventListener("click", (e) => {
    const bt = e.target.closest("button"); if (!bt) return;
    type = bt.dataset.type;
    view.type = type; saveView();
    $("content-type").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === bt));
    draw();
  });
  $("content-month").addEventListener("change", (e) => { pickMonth = e.target.value; draw(); });
  $("content-pubonly").addEventListener("change", (e) => { pubOnly = e.target.checked; draw(); });
  monthlyTabs.push(draw);
  draw();
}

// ---------- To do: the list in TODO.md, shown as it is (the file is the only copy) ----------

let todoLoad = null;
function openTodo() {
  if (!todoLoad) todoLoad = fetch("TODO.md", { cache: "no-cache" }).then(async (r) => {
    if (!r.ok) throw new Error(`TODO.md (${r.status})`);
    const text = await r.text();
    let html = "", open = false;
    const close = () => { if (open) { html += "</ul>"; open = false; } };
    for (const line of text.split("\n")) {
      const head = line.match(/^##\s+(.+)/), item = line.match(/^- \[( |x|X)\]\s+(.+)/);
      if (head) { close(); html += `<h3>${esc(head[1])}</h3>`; }
      else if (item) {
        if (!open) { html += `<ul class="todo">`; open = true; }
        const done = item[1].toLowerCase() === "x";
        html += `<li class="${done ? "done" : ""}">${done ? "Done: " : ""}${esc(item[2])}</li>`;
      }
    }
    close();
    $("todo").innerHTML = html || `<p class="muted">Nothing on the list.</p>`;
    const items = (text.match(/^- \[[ xX]\]/gm) || []).length, done = (text.match(/^- \[[xX]\]/gm) || []).length;
    $("todo-source").textContent = `Source: TODO.md in the dashboard's repo. ${num(items - done)} to do, ${num(done)} done.`;
  }).catch((err) => { $("todo").innerHTML = `<p class="error">Couldn't load the list: ${esc(err.message)}</p>`; });
  return todoLoad;
}

// ---------- tabs and theme ----------

// ---------- Google rankings for key pages (Google search tab), loaded when the tab opens ----------

let rankingsOpened = false;
function openRankings() {
  if (rankingsOpened) return;
  rankingsOpened = true;
  load("rankings.json").then(renderRankings).catch((e) => { $("rank-chart-source").textContent = e.message; });
}
function renderRankings(d) {
  const last = d.last_day_with_data;
  const weeks = [];
  for (let w = weekStart(d.start_date); w <= last; w = addDays(w, 7)) weeks.push(w);
  const latest = weeks[weeks.length - 1], before = weeks[weeks.length - 5];
  const latestFull = addDays(latest, 6) <= last;
  const wkLabel = (w) => `${day(w < d.start_date ? d.start_date : w)} to ${day(addDays(w, 6) > last ? last : addDays(w, 6))}`;
  const name = (p) => p.title.replace(/\s*[|—–-]\s*Opsera\s*$/i, "").replace(/^Opsera\s*[—–-]\s*/i, "") || p.page;
  const spotOf = (p, w) => p.weeks.find((x) => x.week === w)?.avg_spot ?? null;
  const pageLink = (p) => `<a href="https://opsera.ai${encodeURI(p.page)}" target="_blank" rel="noopener">${esc(name(p))}</a><br><span class="muted">${esc(p.page)}</span>`;
  const src = `Source: Google Search Console, ${range(d.start_date, last)}. Weeks run Monday to Sunday.`;

  const pick = $("rank-page");
  pick.innerHTML = ["Homepage", "Product", "Blog", "Resource"].map((g) => {
    const list = d.pages.filter((p) => p.group === g);
    return list.length ? `<optgroup label="${g === "Homepage" ? "Homepage" : `${g}s`}">${list.map((p) => `<option value="${esc(p.page)}">${esc(name(p))}</option>`).join("")}</optgroup>` : "";
  }).join("");
  let cur = d.pages[0];
  chart("rank-chart", (th) => ({
    type: "line", reverse: true, ytitle: "Higher on the chart is a better spot", yfmt: (v) => v,
    dates: weeks.map((w) => [w, addDays(w, 6)]),
    data: { labels: weeks.map(wkLabel), datasets: [{ ...line("Average spot on Google", weeks.map((w) => spotOf(cur, w)), th.s[0]), pointRadius: 3, spanGaps: false }] },
    tooltip: { label: (c) => ` Average spot: ${spot(c.parsed.y)}`,
      afterLabel: (c) => { const x = cur.weeks.find((w) => w.week === weeks[c.dataIndex]); return x ? ` Shown ${num(x.times_shown)} times, ${num(x.clicks)} clicks` : ""; } },
  }));
  const fillPage = () => {
    $("rank-title").textContent = `Google rankings: ${name(cur)}`;
    $("rank-chart-source").textContent = `${src} A gap means Google didn't show the page that week.`;
    $("rank-searches-title").textContent = `Top searches for ${name(cur)}, last 3 months`;
    table($("rank-searches"), { rows: cur.searches, sortKey: "clicks", columns: [
      { key: "search", label: "Search" },
      { key: "clicks", label: "Clicks", num: true, fmt: num },
      { key: "times_shown", label: "Times Google showed it", num: true, fmt: num },
      { key: "avg_spot", label: "Average spot", num: true, fmt: spot },
    ] });
    $("rank-searches-source").textContent = `Source: Google Search Console, ${range(d.searches_from, last)}. The 10 searches with the most clicks, then the most times shown. Google hides rare searches.`;
    draw(charts.find((c) => c.id === "rank-chart"));
  };
  pick.addEventListener("change", () => { cur = d.pages.find((p) => p.page === pick.value); fillPage(); });
  fillPage();

  const rows = d.pages.map((p) => {
    const now = spotOf(p, latest), then = spotOf(p, before);
    return { p, page: name(p), group: p.group, now, then, change: now != null && then != null ? Math.round((then - now) * 10) / 10 : null,
      clicks: p.weeks.find((x) => x.week === latest)?.clicks ?? 0, visits: p.visits_since_new_site };
  });
  table($("rank-table"), { rows, search: "pages", sortKey: null, columns: [
    { key: "page", label: "Page", search: true, fmt: (v, r) => pageLink(r.p), csv: (r) => `${r.page} | ${r.p.page}` },
    { key: "group", label: "Kind", search: true },
    { key: "now", label: `Spot, ${wkLabel(latest)}`, num: true, fmt: spot },
    { key: "then", label: `Spot, ${wkLabel(before)}`, num: true, fmt: spot },
    { key: "change", label: "Change", num: true, fmt: (v) => (v == null ? "-" : v > 0 ? `Up ${v.toFixed(1)}` : v < 0 ? `Down ${(-v).toFixed(1)}` : "No change"), csv: (r) => r.change ?? "" },
    { key: "clicks", label: `Clicks, ${wkLabel(latest)}`, num: true, fmt: num },
    { key: "visits", label: "Visits since 30 Sep", num: true, fmt: num },
  ] });
  $("rank-table-source").textContent = `Source: Google Search Console for spots and clicks, ${range(d.start_date, last)}${latestFull ? "" : " (the last week isn't finished)"}. Visits since 30 Sep are from Google Analytics, for blogs and resources only. Up means a better spot.`;
}

const tabRow = $("tab-row");
function tabArrows() {
  const scrollable = tabRow.scrollWidth > tabRow.clientWidth + 1;
  document.querySelector(".tabs-arrow.left").hidden = !scrollable || tabRow.scrollLeft <= 2;
  document.querySelector(".tabs-arrow.right").hidden = !scrollable || tabRow.scrollLeft + tabRow.clientWidth >= tabRow.scrollWidth - 2;
}
function showTab(name) {
  if (name === "content-hubs") name = "hubs";   // the older link to the hub and spoke campaigns
  if (!$(`tab-${name}`)) name = "exec";   // the dashboard opens on the exec view (agreed 6 Nov 2026)
  view.tab = name; saveView();
  const execish = name === "exec" || name === "seo";   // the exec views have no team controls
  document.body.classList.toggle("exec-mode", execish);
  $("to-exec").classList.toggle("on", name === "exec"); $("to-seo").classList.toggle("on", name === "seo"); $("to-team").classList.toggle("on", !execish);
  document.querySelectorAll(".tab").forEach((s) => { s.hidden = s.id !== `tab-${name}`; });
  let listed = false;
  tabRow.querySelectorAll("button").forEach((b) => {
    const on = b.dataset.tab === name;
    b.setAttribute("aria-selected", String(on));
    if (on) { listed = true; b.scrollIntoView({ block: "nearest", inline: "nearest" }); }
  });
  tabArrows();
  charts.forEach((c) => c.instance && c.instance.resize());
  document.querySelectorAll(`#tab-${name} [id$="-cmp-cards"]`).forEach(countUp);
  if (name === "exec") openExec();
  if (name === "seo") openSeo();
  if (name === "lookup") openLookup();
  if (name === "summary") openSummary();
  if (name === "team") openTeam();
  if (name === "todo") openTodo();
  if (name === "content") openContent();
  if (name === "hubs") openHubs();
  if (name === "linkedin-site") openLinkedinSite();
  if (name === "pr") openPrMedia();
  if (name === "reviews") openReviews();
  if (name === "search") openRankings();
  if (name === "campaigns") openCampaigns();
  if (name === "email") openEmail();
  if (name === "newsletters") openNewsletters();
  if (name === "visitors") openVisitors();
  if (name === "awareness") openAwareness();
  // the exec view and the footer views aren't in the list, so start them at the top of the page
  if (!listed) window.scrollTo(0, 0);
}
// The full dashboard: one row of sections, grouped as Results, Traffic, What we ran, Social and Tool, with arrows when they don't fit (17 Nov 2026)
tabRow.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { showTab(b.dataset.tab); window.scrollTo(0, 0); } });
document.querySelectorAll(".tabs-arrow").forEach((b) => b.addEventListener("click", () => {
  tabRow.scrollBy({ left: (b.classList.contains("left") ? -1 : 1) * tabRow.clientWidth * 0.7, behavior: calm.matches ? "auto" : "smooth" });
}));
tabRow.addEventListener("scroll", tabArrows, { passive: true });
addEventListener("resize", tabArrows);
// Exec view and Team view (the full dashboard), both always at the top (agreed 6 Nov 2026)
$("to-exec").addEventListener("click", () => showTab("exec"));
$("to-seo").addEventListener("click", () => showTab("seo"));
$("to-team").addEventListener("click", () => { if (view.tab === "exec" || view.tab === "seo") { showTab("summary"); window.scrollTo(0, 0); } });
document.querySelectorAll("details.more").forEach((el) => el.addEventListener("toggle", () => charts.forEach((c) => c.instance && c.instance.resize())));
// A link with only a tab (the footer links, or an older link) keeps the rest of the view.
// A full link pasted into this page reloads it, so every setting is applied from the start.
addEventListener("hashchange", () => {
  const [tab, query] = location.hash.slice(1).split("?");
  if (query !== undefined && location.hash !== viewAddress()) location.reload();
  else showTab(tab);
});
$("copy-link").addEventListener("click", () => {
  saveView();
  const done = (t) => { $("copy-link").textContent = t; setTimeout(() => { $("copy-link").textContent = "Copy link to this view"; }, 2000); };
  navigator.clipboard.writeText(location.href).then(() => done("Link copied"), () => { window.prompt("Copy this link:", location.href); });
});

const THEMES = ["auto", "light", "dark"];
function applyTheme(t) {
  if (t === "auto") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  $("theme-toggle").textContent = `Theme: ${t[0].toUpperCase()}${t.slice(1)}`;
  try { localStorage.setItem("theme", t); } catch (e) {}
  charts.forEach(draw);
}
$("theme-toggle").addEventListener("click", () => {
  const cur = document.documentElement.dataset.theme || "auto";
  applyTheme(THEMES[(THEMES.indexOf(cur) + 1) % 3]);
});
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => charts.forEach(draw));
$("theme-toggle").textContent = `Theme: ${(document.documentElement.dataset.theme || "auto").replace(/^./, (c) => c.toUpperCase())}`;

// ---------- Exec view: the front page. 6 cards for one fiscal quarter, every number from the weekly data (agreed 6 Nov 2026) ----------

let execLoad = null;
function openExec() {
  if (!execLoad) execLoad = Promise.all([...["analytics.json", "leads.json", "hubspot.json", "salesforce_pipeline.json", "published.json", "pr_media.json"].map(load),
    load("demo_campaign.json").catch(() => null)])
    .then((files) => { renderExec(...files); load("reviews.json").then(renderExecReviews).catch(() => { $("exec-reviews").closest(".exec-reviews-wrap").hidden = true; }); })
    .catch((err) => { $("exec-period").textContent = `Couldn't load the numbers: ${err.message}`; });
}
const moneyShort = (v) => (v == null ? "-" : v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `$${Math.round(v / 1e3)}K` : `$${num(v)}`);
// What's still estimated in sourced and influenced: one wording, under the pipeline cards on the exec view and the Pipeline tab (25 Nov 2026)
const pipeEstimateNote = () => "Sourced and influenced come from Salesforce campaign data. Some deals are missing a contact or campaign date, so marketing's share is likely undercounted.";   // the full detail is in the for-claude files

function renderExec(ga, leads, hub, sf, pub, pr, dc) {
  const gaLast = lastFullDayPacific(ga.end_date, ga.pulled_at);
  const booked = hub.meetings_daily.filter((r) => r.kind === "booked");
  const robots = rangeSum(ga.email_robots_daily || [], "robots"), sessions = rangeSum(ga.daily, "sessions");
  const sourced = rangeSum(sf.days, "sourced_value"), influenced = rangeSum(sf.days, "influenced_value");
  // Every deal created in the quarter counts, open, won or lost, so a past quarter doesn't drop when deals are lost later (agreed 9 Nov 2026)
  const byStatus = ["won", "lost", "open"].map((k) => [k, rangeSum(sf.marketing_status_days || [], `${k}_value`)]);
  const placed = prRows(pr, { by_link: {} }, { by_domain: {}, by_link: {} }).filter(prPlacement);
  const metrics = [
    { label: "Marketing pipeline", start: sf.opportunities_cover_from, last: addDays(sf.exports.opportunities, -1), fmt: moneyShort,
      value: (a, b) => sourced(a, b) + influenced(a, b),
      line: (a, b) => `${moneyShort(sourced(a, b))} sourced, ${moneyShort(influenced(a, b))} influenced`,
      note: (a, b) => byStatus.map(([k, f]) => `${k[0].toUpperCase() + k.slice(1)} ${moneyShort(f(a, b))}`).join(" / "),
      none: "No deals yet", noneLine: (a, b) => `No marketing sourced or influenced deals created ${range(a, b)} so far.` +
        (b > sf.exports.campaign_touches ? (sf.deals_source === "HubSpot" ? ` Campaign touches come from David's last Salesforce export (${dayYear(sf.exports.campaign_touches)}), so newer deals show only the campaigns on the deal itself.` : ` The campaign export stops at ${dayYear(sf.exports.campaign_touches)}, so this may change when the next export arrives.`) : ""),
      src: sf.deals_source === "HubSpot" ? `Salesforce deals as synced to HubSpot (open, won and lost), pulled ${dayYear(sf.exports.opportunities)}` : `Salesforce opportunities (open, won and lost), exported ${dayYear(sf.exports.opportunities)}` },
    // one source everywhere (Purav, 16 Dec 2026): people added to the DG-Demo Requests campaign in HubSpot, as in the weekly post
    { label: "Demo requests", start: dc ? dc.start_date : leads.start_date, last: dc ? dc.end_date : lastFullDayPacific(leads.end_date, leads.pulled_at), fmt: num, value: demoRequests(dc),
      line: () => "People added to the DG-Demo Requests campaign",
      // No product split here (16 Dec 2026): HubSpot's product field counts demo form answers, a different measure, so a
      // split could be bigger than the campaign count. The Leads tab shows the form answers on their own.
      src: demoSource(dc) },
    { label: "Meetings with marketing contacts", start: hub.start_date, last: hub.end_date, fmt: num, value: rangeSum(booked, "count"),
      line: () => "Held with people from marketing", src: `HubSpot, updated ${dayYear(hub.pulled_at.slice(0, 10))}` },
    { label: "Website visitors", start: ga.start_date, last: gaLast, fmt: num, value: (a, b) => sessions(a, b) - robots(a, b),
      line: () => "Visits, without email robots", note: "opsera.ai only", src: "Google Analytics, opsera.ai only" },
  ];
  // Full quarters with data first, newest first, then the one under way (agreed 6 Nov 2026)
  const quarters = [];
  for (let q = quarterStart(gaLast); q >= quarterStart(ga.start_date); q = quarterStart(addDays(q, -1))) if (quarterEnd(q) >= "2026-05-01") quarters.push(q);
  const full = quarters.filter((q) => quarterEnd(q) <= gaLast), open = quarters.filter((q) => quarterEnd(q) > gaLast);
  const pick = $("exec-quarter");
  pick.innerHTML = [...full.map((q) => `<option value="${q}">${quarterName(q)} (${["Feb to Apr", "May to Jul", "Aug to Oct", "Nov to Jan"][Math.floor(fiscalOffset(q) / 3)]})</option>`),
    ...open.map((q) => `<option value="${q}">${quarterName(q)} so far</option>`)].join("");
  // Opens on the last full quarter until the one under way is more than half done, like the Quarter view (agreed 5 Nov 2026).
  // Set on every load, and again when a browser brings the page back from its cache with an older pick.
  const firstPick = quarterStart(periodsFor("cq", ga.start_date, gaLast).cur.start);
  pick.value = firstPick;
  addEventListener("pageshow", (e) => { if (e.persisted && pick.value !== firstPick) { pick.value = firstPick; draw(); } });
  const daysIn = (a, b) => Math.round((toDate(b) - toDate(a)) / 864e5);
  // This quarter up to each source's last day, against the quarter before: all of it, or the same days when this one isn't over
  const periods = (q, m) => {
    const cur = { start: q, end: quarterEnd(q) < m.last ? quarterEnd(q) : m.last }, ps = quarterStart(addDays(q, -1));
    const pe = cur.end < quarterEnd(q) ? (addDays(ps, daysIn(q, cur.end)) < quarterEnd(ps) ? addDays(ps, daysIn(q, cur.end)) : quarterEnd(ps)) : quarterEnd(ps);
    return { cur, prev: ps >= m.start ? { start: ps, end: pe } : null, ps };
  };
  const barsFor = (rows) => { const top = Math.max(...rows.map((r) => r.v || 0), 1);
    return `<div class="exec-bars">${rows.map((r) => `<div class="exec-bar${r.now ? " now" : ""}"><span class="exec-bar-label">${esc(r.label)}</span>
      <span class="exec-bar-track"><span style="width:${Math.max(2, ((r.v || 0) / top) * 100).toFixed(1)}%"></span></span><span class="exec-bar-num">${esc(r.fmt(r.v))}</span></div>`).join("")}</div>`; };
  const draw = () => {
    const q = pick.value, over = quarterEnd(q) <= gaLast;
    const cards = metrics.map((m) => {
      const p = periods(q, m), cur = m.value(p.cur.start, p.cur.end), prev = p.prev ? m.value(p.prev.start, p.prev.end) : null;
      const ch = prev ? ((cur - prev) / prev) * 100 : null;
      const prevLabel = `${quarterName(p.ps)}${p.prev && p.prev.end < quarterEnd(p.ps) ? `, ${range(p.prev.start, p.prev.end)}` : ""}`;
      // A quarter under way with nothing yet says so in words, next to the whole quarter before, not "$0" and "-100%" (agreed 17 Nov 2026)
      if (m.none && !cur && p.cur.end < quarterEnd(q)) {
        return `<article class="exec-card"><h3>${esc(m.label)}</h3><div class="exec-big exec-none value">${esc(m.none)}</div>
          <p class="exec-line">${esc(m.noneLine(p.cur.start, p.cur.end))}</p>
          ${barsFor([...(p.prev ? [{ label: `${quarterName(p.ps)}, full quarter`, v: m.value(p.ps, quarterEnd(p.ps)), fmt: m.fmt }] : []),
            { label: `${quarterName(q)} to ${day(p.cur.end)}`, v: 0, fmt: () => "None yet", now: true }])}</article>`;
      }
      return `<article class="exec-card"><h3>${esc(m.label)}</h3><div class="exec-big value">${esc(m.fmt(cur))}</div>
        ${ch == null ? "" : `<div class="exec-change ${ch >= 0 ? "up" : "down"}">${ch >= 0 ? "+" : ""}${ch.toFixed(1)}% vs ${esc(quarterName(p.ps))}</div>`}
        <p class="exec-line">${esc(m.line(p.cur.start, p.cur.end))}${m.note ? `<span class="exec-note">${esc(typeof m.note === "function" ? m.note(p.cur.start, p.cur.end) : m.note)}</span>` : ""}</p>
        ${barsFor([...(p.prev ? [{ label: prevLabel, v: prev, fmt: m.fmt }] : []), { label: `${quarterName(q)}${p.cur.end < quarterEnd(q) ? ` to ${day(p.cur.end)}` : ""}`, v: cur, fmt: m.fmt, now: true }])}</article>`;
    });
    // Content published: the number, and a bar for each month of the quarter
    const qEnd = quarterEnd(q), months = [0, 1, 2].map((i) => addMonths(q, i)).filter((m) => m <= pub.checked);
    const inQ = pub.items.filter((i) => i.date >= q && i.date <= qEnd);
    cards.push(`<article class="exec-card"><h3>Content published</h3><div class="exec-big value">${num(inQ.length)}</div>
      <p class="exec-line">Blogs, papers, webinars and videos</p>
      ${barsFor(months.map((m) => ({ label: `${monthName(m)}${monthEnd(m) > pub.checked ? " so far" : ""}`, v: inQ.filter((i) => i.date.slice(0, 7) === m.slice(0, 7)).length, fmt: num })))}</article>`);
    // PR placements: the number and how many outlets ran them
    const pq = placed.filter((r) => r.date >= q && r.date <= qEnd), outlets = prOutlets(pq);
    cards.push(`<article class="exec-card"><h3>PR placements</h3><div class="exec-big value">${num(pq.length)}</div>
      <p class="exec-line">${num(pq.length)} stor${pq.length === 1 ? "y" : "ies"}, run by ${num(outlets.length)} outlet${outlets.length === 1 ? "" : "s"}</p></article>`);
    $("exec-cards").innerHTML = cards.join("");
    if ($("exec-pipe-note")) $("exec-pipe-note").textContent = pipeEstimateNote(sf);
    countUp($("exec-cards"));
    $("exec-period").textContent = `${quarterName(q)}, ${range(q, over ? qEnd : gaLast)}${over ? "" : ", so far"}`;
    $("exec-logos-title").textContent = `Where we were covered in ${quarterName(q)}`;
    logoWall($("exec-logos"), outlets, null);
    $("exec-source").textContent = `Sources: ${metrics.map((m) => `${m.label.toLowerCase()} from ${m.src}`).join("; ")}; content from the opsera.ai sitemap and YouTube, checked ${dayYear(pub.checked)}; PR from the PR and media list, checked ${dayYear(pr.checked)}. ` +
      "Pipeline adds sourced and influenced deals, both from Salesforce. Each card compares with the quarter before; a quarter not yet over is compared with the same days of it.";
  };
  pick.addEventListener("change", draw);
  $("exec-logos").addEventListener("click", (e) => {   // an outlet opens the PR and media list, showing only its pieces
    const b = e.target.closest("[data-outlet]"); if (!b) return;
    showTab("pr"); window.scrollTo(0, 0);
    prLoad.then(() => prPickOutlet && prPickOutlet(b.dataset.outlet));
  });
  draw();
}

// ---------- SEO and AEO: Google and AI tools, Jan to Oct 2026, for Opsera overall, Forge and Insights (agreed 6 Nov 2026) ----------

let seoLoad = null;
function openSeo() {
  // page titles come from lookup.json, so phones can show a title instead of a long address (25 Nov 2026)
  if (!seoLoad) seoLoad = Promise.all(["seo_aeo.json", "seo_aeo_lines.json"].map(load).concat(load("lookup.json").catch(() => null)))
    .then(([d, t, lk]) => renderSeo(d, t, lk))
    .catch((err) => { $("seo-lines").innerHTML = `<p class="muted">Couldn't load the numbers: ${esc(err.message)}</p>`; });
}
function renderSeo(d, t, lk) {
  const NAMES = { overall: "Opsera overall", forge: "Forge", insights: "Insights" };
  const titles = {};
  if (lk) lk.pages.forEach((p, i) => { const ti = (lk.titles[i] || "").replace(/\s*[-—|]\s*Opsera\s*$/i, "").trim(); if (ti && !/^page not found/i.test(ti)) titles[p] = ti; });
  // on phones the address is swapped for the page's title (styles.css .seo-title), so long addresses don't run to many lines
  const label = (p) => `<span class="seo-path">${esc(p)}</span><span class="seo-title">${esc(p === "/" ? "Homepage" : titles[p] || p)}</span>`;
  const pathLink = (p) => (p.startsWith("/") && !p.includes("(") ? `<a href="https://opsera.ai${encodeURI(p)}" target="_blank" rel="noopener">${label(p)}</a>` : esc(p));
  const by = (x) => `<span class="seo-tag ${x === "Infrasity" ? "inf" : x === "Insights knowledge base" ? "kb" : ""}">${x === "Opsera" ? "Us" : x}</span>`;
  const list = (rows) => (rows.length ? `<table class="seo-table"><tbody>${rows.join("")}</tbody></table>` : `<p class="muted">None</p>`);
  // One line per product: what's working and what isn't
  $("seo-lines").innerHTML = Object.keys(NAMES).map((k) => `<div class="seo-line"><h3>${NAMES[k]}</h3>
    <p><span class="seo-good">Working:</span> ${esc(t.lines[k].working)}</p><p><span class="seo-bad">Not working:</span> ${esc(t.lines[k].not_working)}</p></div>`).join("");
  const monthBars = (rows, key) => { const top = Math.max(...rows.map((r) => r[key]), 1);
    return `<div class="seo-months" role="img" aria-label="${esc(rows.map((r) => `${monthName(`${r.month}-01`).slice(0, 3)} ${num(r[key])}`).join(", "))}">${rows.map((r) =>
      `<span title="${monthName(`${r.month}-01`).slice(0, 3)}: ${num(r[key])}"><i style="height:${Math.max(3, (r[key] / top) * 100).toFixed(0)}%"></i><b>${monthName(`${r.month}-01`).slice(0, 1)}</b></span>`).join("")}</div>`; };
  const draw = (k) => {
    const p = d.products[k], first = p.months[0], last = p.months[p.months.length - 1];
    const tools = Object.entries(p.ai_tools).map(([tool, n]) => `${{ chatgpt: "ChatGPT", gemini: "Gemini", perplexity: "Perplexity", claude: "Claude", copilot: "Copilot", other: "Others" }[tool] || tool} ${num(n)}`).join(", ");
    $("seo-cards").innerHTML = [
      `<article class="exec-card"><h3>Google clicks</h3><div class="exec-big value">${num(p.clicks)}</div><p class="exec-line">${num(first.clicks)} in Jan, ${num(last.clicks)} in Oct</p>${monthBars(p.months, "clicks")}</article>`,
      `<article class="exec-card"><h3>Times shown on Google</h3><div class="exec-big value">${num(p.times_shown)}</div><p class="exec-line">${pct((p.clicks / p.times_shown) * 100)} clicked</p>${monthBars(p.months, "times_shown")}</article>`,
      `<article class="exec-card"><h3>Visits from AI tools</h3><div class="exec-big value">${num(p.ai_visits)}</div><p class="exec-line">${esc(tools || "None")}</p>${monthBars(p.ai_months, "visits")}</article>`,
    ].join("");
    countUp($("seo-cards"));
    $("seo-keywords").innerHTML = list(p.keywords.map((x) => `<tr><td>${esc(x.keyword)}</td><td class="num">${num(x.clicks)} clicks</td><td class="num muted">spot ${x.avg_spot}</td></tr>`));
    $("seo-pages").innerHTML = list(p.top_pages.map((x) => `<tr><td class="wrap">${pathLink(x.page)}</td><td>${by(x.by)}</td><td class="num">${num(x.clicks)}</td></tr>`)) +
      `<p class="muted small">Infrasity's pages brought ${num(p.infrasity_clicks)} of ${num(p.clicks)} clicks (${pct((p.infrasity_clicks / p.clicks) * 100, 1)}), from ${num(p.infrasity_pages_with_clicks)} pages. ` +
      `The Insights knowledge base, launched Mar 2026, brought ${num(p.kb_clicks)} (${pct((p.kb_clicks / p.clicks) * 100, 1)}), from ${num(p.kb_pages_with_clicks)} articles.</p>`;
    const ranks = (k === "overall" ? p.tracked.filter((x) => x.group === "Homepage" || x.group === "Product") : p.tracked).slice(0, 10);
    $("seo-ranks").innerHTML = list(ranks.map((x) => { const better = x.spot < x.first_spot;
      return `<tr><td class="wrap">${pathLink(x.page)}</td><td>${by(x.by)}</td><td class="num">${x.first_spot} to <strong class="${better ? "seo-good" : x.spot > x.first_spot ? "seo-bad" : ""}">${x.spot}</strong></td></tr>`; }));
    $("seo-ai-pages").innerHTML = list(p.ai_top_pages.map((x) => `<tr><td class="wrap">${pathLink(x.page)}</td><td>${by(x.by)}</td><td class="num">${num(x.visits)}</td></tr>`)) +
      (p.ai_page_not_recorded ? `<p class="muted small">${num(p.ai_page_not_recorded)} more visits have no page recorded.</p>` : "");
    $("seo-product").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.p === k));
  };
  $("seo-product").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) draw(b.dataset.p); });
  draw("overall");
  // Infrasity: what they published, what it brought by our numbers, and their AI citation claims (added 6 Nov 2026)
  const inf = d.infrasity, mon = (m) => monthName(`${m}-01`);
  $("seo-inf-published").innerHTML = list(inf.published.map((x) => `<tr><td>${mon(x.month)}</td><td class="wrap">${esc(x.what)}<div class="muted small">${num(x.pages)} on ${esc(x.site)}, ${num(x.elsewhere)} on other sites</div></td></tr>`));
  $("seo-inf-results").innerHTML = `<table class="seo-table"><thead><tr><th></th><th class="num">Google clicks</th><th class="num">AI tool visits</th></tr></thead><tbody>${
    inf.months.map((x) => `<tr><td>${mon(x.month)}</td><td class="num">${num(x.clicks)}</td><td class="num">${num(x.ai_visits)}</td></tr>`).join("")}</tbody></table>
    <p class="muted small">On opsera.ai. July and August pages were on softwareforge.ai until they moved here, which our Google data doesn't cover.</p>
    <p class="seo-unchecked">Infrasity's numbers, not checked by us</p>
    <table class="seo-table"><thead><tr><th>softwareforge.ai</th><th class="num">Google clicks</th><th class="num">Visits</th></tr></thead><tbody>${
      t.infrasity_claims.softwareforge.map((x) => `<tr><td>${mon(x.month)}${x.note ? `<div class="muted small">${esc(x.note)}</div>` : ""}</td><td class="num">${num(x.clicks)}</td><td class="num">${num(x.visits)}</td></tr>`).join("")}</tbody></table>`;
  $("seo-inf-claims").innerHTML = t.infrasity_claims.items.map((c) => `<li>${esc(c)}</li>`).join("");
  const pr = t.infrasity_claims.prompts;   // their 35 tracked prompts: how many cite opsera.ai
  if (pr) $("seo-inf-claims").insertAdjacentHTML("afterend", `<table class="seo-table"><thead><tr><th>Cites opsera.ai</th><th class="num">Prompts</th></tr></thead><tbody>${
    pr.assistants.map(([n, v]) => `<tr><td>${esc(n)}</td><td class="num">${num(v)} of ${num(pr.total)}</td></tr>`).join("")}</tbody></table>
    <table class="seo-table"><thead><tr><th>Claude, 30 days, by topic</th><th class="num">Prompts</th></tr></thead><tbody>${
    pr.clusters.map(([n, v, of]) => `<tr><td>${esc(n)}</td><td class="num">${num(v)} of ${num(of)}</td></tr>`).join("")}</tbody></table>
    <p class="muted small">${esc(pr.source)}.</p>`);
  $("seo-infrasity").textContent = `Sources: our Search Console and Google Analytics for opsera.ai; ${t.infrasity_claims.source} and their July and August SoftwareForge reports for what they published, softwareforge.ai and the AI citations. ` +
    `Our numbers count ${num(inf.pages_on_site)} Infrasity pages on opsera.ai, from their content list and reports. Their ${num(inf.posts_elsewhere)} posts on Medium, dev.to and daily.dev aren't in these numbers.`;
  $("seo-source").textContent = `Sources: ${d.source}, ${range(d.start_date, d.end_date)}, pulled ${dayYear(d.pulled)}. Google spots from the Rankings panel, week of ${day(d.rankings_week)}. ` +
    "Forge pages are about Forge, the software factory or code modernization. Insights pages are about Unified Insights, DORA and engineering metrics, or AI code assistant analytics. " +
    `Keywords count when they brought clicks to that product's pages; Google hides rare searches, so they add up to less than page clicks. ${t.source}.`;
}

// ---------- Summary tab: 3 takeaways per area, written every Monday by scripts/build_summary.py ----------

let summaryLoad = null;
function openSummary() {
  if (!summaryLoad) summaryLoad = load("summary.json").then((d) => { const fill = () => renderSummary(d); fill(); monthlyTabs.push(fill); })
    .catch(() => { $("summary-status").textContent = "The Summary isn't available right now."; });
}
function renderSummary(d) {
  const day = periodMode === "day";   // the Summary has no Day view: one day is too small to say anything about (agreed 3 Nov 2026)
  const v = d.views[day ? "week" : periodMode];
  if (!v) return;
  $("summary-period").textContent = [day ? "The Summary has no Day view, so this shows Week." : "",
    `${v.period}` + (v.period_before ? `, against ${v.period_before}.` : "."),
    v.by_claude ? "" : "Full lines are added after the Monday update."].filter(Boolean).join(" ");
  const boxes = [["well", "Going well"], ["attention", "Needs attention"], ["do", "Do this week"]].filter(([k]) => (v.boxes[k] || []).length);
  $("summary-boxes").innerHTML = boxes.map(([k, name]) =>
    `<div class="sum-box ${k}"><h3>${name}</h3><ol>${v.boxes[k].map((t) => `<li>${esc(t)}</li>`).join("")}</ol></div>`).join("");
  const arrow = (up) => `<svg viewBox="0 0 10 10" aria-hidden="true"><path d="${up ? "M5 1 9 8H1z" : "M5 9 1 2h8z"}"/></svg>`;
  const spark = (pts) => {
    const vals = pts.map((p) => p.value).filter((x) => x != null);
    if (vals.length < 2) return "";
    const lo = Math.min(...vals), hi = Math.max(...vals), w = 88, h = 30, pad = 3;
    const xy = pts.map((p, i) => p.value == null ? null : [pad + i * (w - 2 * pad) / (pts.length - 1), h - pad - (hi === lo ? 0.5 : (p.value - lo) / (hi - lo)) * (h - 2 * pad)]);
    const line = xy.filter(Boolean).map((q) => q.map((x) => x.toFixed(1)).join(",")).join(" "), last = xy.filter(Boolean).pop();
    const label = pts.filter((p) => p.value != null).map((p) => `${p.week}: ${num(p.value)}`).join(". ");
    return `<svg class="sum-spark" viewBox="0 0 ${w} ${h}" role="img" aria-label="Last 6 weeks. ${esc(label)}"><title>Last 6 weeks. ${esc(label)}</title>
      <polyline points="${line}"/><circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="2.5"/></svg>`;
  };
  const shown = v.areas.filter((s) => s.notable && s.main);
  $("summary-body").innerHTML = shown.map((s) => {
    const m = s.main;
    const change = m.good == null ? (m.prev != null && m.cur === m.prev ? `<span>No change from ${esc(m.before)}</span>` : "") : `<span class="${m.good ? "up" : "down"}">${arrow(m.cur > m.prev)}${m.change_pct > 0 ? "+" : ""}${m.change_pct}%</span><span>from ${esc(m.before)}</span>`;
    const tip = `${s.source}. ${s.period}` + (s.period_before ? `, against ${s.period_before}.` : ".") + (s.note ? ` ${s.note}` : "");
    return `<article class="sum-card"><div class="sum-card-head"><h3>${esc(s.title)}</h3>
        <span class="sum-info"><button type="button" aria-label="Source and dates">i</button><span class="tip" role="tooltip">${esc(tip)}</span></span></div>
      <div class="sum-figure"><div><div class="sum-big">${esc(m.value)}</div><div class="sum-change">${change}</div></div>${spark(s.trend)}</div>
      <div class="sum-label">${esc(m.label)}</div>
      ${s.why ? `<p class="sum-why">${esc(s.why)}</p>` : ""}${s.do ? `<p class="sum-do">${esc(s.do)}</p>` : ""}
      <a class="see-more" href="#${s.tab}" data-goto="${s.tab}">See more &rsaquo;</a></article>`;
  }).join("") || `<p class="muted">Nothing notable this period.</p>`;
  const quiet = v.areas.filter((s) => !(s.notable && s.main)).map((s) => s.title);
  $("summary-quiet").textContent = quiet.length ? `No big changes: ${quiet.join(", ")}` : "";
  // a visible source line, so every number has its source and dates without tapping the i (25 Nov 2026)
  $("summary-source").textContent = `Sources: ${shown.map((s) => `${s.title}, ${s.source}, ${s.period}`).join("; ")}. ` +
    (v.by_claude ? `Lines written by Claude Code on ${dayYear(d.written_on)} from these numbers.` : `Lines written from the numbers on ${dayYear(d.written_on)}.`);
}
$("summary-body").addEventListener("click", (e) => {
  const info = e.target.closest(".sum-info");   // tap the i to show or hide the source and dates
  document.querySelectorAll(".sum-info.open").forEach((x) => { if (x !== info) x.classList.remove("open"); });
  if (info) { info.classList.toggle("open"); return; }
  const a = e.target.closest("[data-goto]");
  if (!a) return;
  e.preventDefault(); showTab(a.dataset.goto); window.scrollTo(0, 0);
});

// ---------- Reviews: Gartner Peer Insights and G2 (agreed 8 Dec 2026) ----------
// G2 comes from the G2 connector each Monday; Gartner blocks automated reads, so its checks are pasted by hand. No reviewer names.

// New reviews in the month of the latest check: against the last check before that month, or from the reviews list when there's none
function reviewsNew(d, site) {
  const last = site.snapshots[site.snapshots.length - 1], m0 = `${last.date.slice(0, 7)}-01`;
  const before = site.snapshots.filter((x) => x.date < m0).pop();
  const label = `New in ${monthName(m0)}`;
  if (before) return { label, value: last.reviews - before.reviews, how: `against the ${dayYear(before.date)} check` };
  const logged = d.reviews.filter((r) => r.site === site.key);
  if (logged.length) return { label, value: logged.filter((r) => r.date >= m0).length, how: "from the reviews list" };
  return { label, value: null, how: `tracking from ${dayYear(site.snapshots[0].date)}` };
}
const reviewsSource = (d) => `Source: ${d.sites.map((s) => `${s.name}, ${s.key === "g2" ? "from the G2 connector" : "checked by hand"} on ${dayYear(s.snapshots[s.snapshots.length - 1].date)}`).join("; ")}.`;

let reviewsLoad = null;
function openReviews() {
  if (!reviewsLoad) reviewsLoad = load("reviews.json").then(renderReviews)
    .catch((err) => { $("rev-status").textContent = `Couldn't load the reviews: ${err.message}`; });
}
function renderReviews(d) {
  $("rev-status").textContent = "";
  $("rev-cards").innerHTML = d.sites.map((s) => {
    const last = s.snapshots[s.snapshots.length - 1], n = reviewsNew(d, s);
    return card(esc(s.name), `${last.rating.toFixed(1)}`, `Out of 5, from ${num(last.reviews)} reviews. ${n.label}: ${n.value == null ? "not known yet" : num(n.value)}.`);
  }).join("");
  $("rev-cards-source").textContent = `${reviewsSource(d)} New this month: ${d.sites.map((s) => `${s.name} ${reviewsNew(d, s).how}`).join("; ")}.` +
    " Gartner Peer Insights blocks automated reads, so its numbers are pasted by hand.";
  const dates = [...new Set(d.sites.flatMap((s) => s.snapshots.map((x) => x.date)))].sort();
  // The over-time charts stay hidden until there are 4 weekly checks, then show on their own (Purav, 8 Dec 2026)
  $("rev-trends").hidden = dates.length < 4;
  if (dates.length < 4) $("rev-cards-source").textContent += ` Charts over time appear once there are 4 weekly checks (${num(dates.length)} so far).`;
  const series = (key, th) => d.sites.map((s, i) => ({ ...line(s.name, dates.map((dt) => (s.snapshots.find((x) => x.date === dt) || {})[key] ?? null), th.s[i]), pointRadius: 4, spanGaps: true }));
  if (dates.length >= 4) chart("rev-rating", (th) => ({ type: "line", data: { labels: dates.map(dayYear), datasets: series("rating", th) }, yfmt: (v) => v.toFixed(1) }));
  if (dates.length >= 4) chart("rev-count", (th) => ({ type: "line", whole: true, data: { labels: dates.map(dayYear), datasets: series("reviews", th) } }));
  $("rev-charts-source").textContent = `${reviewsSource(d)} ${num(dates.length)} check${dates.length === 1 ? "" : "s"} so far, from ${dayYear(dates[0])}.`;
  const markets = d.sites.flatMap((s) => (s.snapshots[s.snapshots.length - 1].markets || []).map((m) => ({ site: s.name, ...m })));
  table($("rev-markets"), { rows: markets, sortKey: "reviews", columns: [
    { key: "market", label: "Market" },
    { key: "rating", label: "Rating", num: true, fmt: (v) => v.toFixed(1) }, { key: "reviews", label: "Reviews", num: true, fmt: num },
  ] });
  $("rev-markets-source").textContent = `${reviewsSource(d)} Market ratings come from Gartner Peer Insights; the G2 connector gives the overall rating only.`;
  const names = Object.fromEntries(d.sites.map((s) => [s.key, s.name]));
  const rows = d.reviews.map((r) => ({ ...r, site_name: names[r.site] || r.site }));
  table($("rev-list"), { rows, search: "reviews", sortKey: "date", columns: [
    { key: "date", label: "Date", fmt: (v, r) => esc(r.date_text || dayYear(v)) },
    { key: "stars", label: "Stars", num: true, fmt: (v) => `${v} of 5` },
    { key: "role", label: "Role", search: true }, { key: "industry", label: "Industry", search: true },
    { key: "company_size", label: "Company size", search: true },
    { key: "title", label: "Title", search: true, fmt: (v, r) => (v ? esc(v) + (r.title_en ? `<br><span class="muted">"${esc(r.title_en)}"</span>` : "") : `<span class="muted">Not recorded</span>`) },
  ] });
  $("rev-count-note").textContent = `${num(rows.length)} logged`;
  $("rev-list-source").textContent = `Source: reviews pasted by hand from Gartner Peer Insights, latest dated ${dayYear(d.reviews.reduce((a, r) => (r.date > a ? r.date : a), d.reviews[0]?.date || dates[0]))}. ` +
    `The list holds ${num(rows.length)} of the reviews; the totals above come from each site. Individual G2 reviews aren't on our G2 plan, so the list has Gartner reviews only.`;
}
// Exec view, at the bottom: one card per review site, the latest check whatever quarter is picked
function renderExecReviews(d) {
  $("exec-reviews").innerHTML = d.sites.map((s) => {
    const last = s.snapshots[s.snapshots.length - 1], n = reviewsNew(d, s);
    return `<article class="exec-card"><h3>${esc(s.name)}</h3><div class="exec-big value">${last.rating.toFixed(1)}</div>
      <p class="exec-line">Out of 5, from ${num(last.reviews)} reviews<span class="exec-note">${esc(n.label)}: ${n.value == null ? "not known yet" : num(n.value)}</span></p></article>`;
  }).join("");
  $("exec-reviews-source").textContent = `${reviewsSource(d)} These cards show the latest check, whatever quarter is picked above.`;
}

// ---------- start ----------

(async () => {
  try {
    const [gsc, ga, leads, li, yt, kp, est, hub, km, kq, inf] = await Promise.all(
      ["search_console.json", "analytics.json", "leads.json", "linkedin.json", "youtube.json", "kumar_posts.json", "linkedin_estimate.json", "hubspot.json", "kahoots_monthly.json", "kahoots_quarter.json", "infrasity_monthly.json"].map(load));
    showTab(view.tab);
    $("pulled").textContent = `Google numbers updated ${dayYear(gsc.pulled_at.slice(0, 10))} at ${gsc.pulled_at.slice(11, 16)} IST.`;
    renderSearch(gsc);
    renderVisits(ga);
    load("demo_campaign.json").catch(() => null).then((dc) => { renderLeads(leads, dc); renderHeardAbout(dc); renderTwoSources(dc); });
    load("demo_requests.json").then((sf) => renderDemoOutcomes(sf, leads)).catch(() => { $("leads-demo-panel").hidden = true; });
    renderLinkedIn(li);
    renderKumarPosts(kp);
    renderLinkedInVisits(ga);
    renderKumarLinks(ga);
    renderLinkedInEstimate(est, ga);
    renderLinkedInPath(ga);
    renderJourney(ga, leads, hub, gsc);
    renderAeo(ga, hub);
    renderLeadsHubspot(hub);
    load("salesforce_pipeline.json").catch(() => null).then((sf) => renderEvents(hub, leads, sf));
    load("luma_flutter.json").then(renderLuma).catch(() => {});
    load("salesforce_pipeline.json").then(renderPipeline)
      .catch(() => { $("pipe-cmp-cards").innerHTML = `<div class="card"><div class="label">Marketing pipeline</div><div class="sub">No data</div></div>`; });
    renderYouTube(yt, ga);
    renderKahoots(km, kq);
    renderInfrasity(inf);
  } catch (err) {
    $("error").hidden = false;
    $("error").textContent = `Something went wrong loading the numbers: ${err.message}`;
    console.error(err);
  }
})();

// Newsletters tab (Purav, 22 Dec 2026): Kumar's LinkedIn newsletter by issue and the email newsletter by send, from
// data/newsletters.json (scripts/build_newsletters.py). At the top, the latest issue against the average of the ones before it.
let newslettersLoad = null;
function openNewsletters() {
  if (!newslettersLoad) newslettersLoad = Promise.all([load("newsletters.json"), load("newsletter_readers.json").catch(() => null)]).then(renderNewsletters)
    .catch((err) => { $("nl-status").textContent = `Couldn't load the newsletters: ${err.message}`; });
}
function renderNewsletters([d, rd]) {
  $("nl-status").textContent = "";
  const blank = (why) => `<span class="muted">${why}</span>`;
  const n = (v, why = "Not given") => (v == null ? blank(why) : num(v));
  // latest against the average of the issues before it; the arrow follows that comparison
  const vsAverage = (rows, label, key, fmt, { lowerIsBetter = false, latestNote = "" } = {}) => {
    const last = rows[rows.length - 1], before = rows.slice(0, -1).filter((r) => r[key] != null);
    if (!last || last[key] == null) return card(label, "-", "Not given for the latest issue");
    if (!before.length) return card(label, fmt(last[key]), `${day(last.date)}${latestNote}. No earlier issue to compare with`);
    const avg = before.reduce((s, r) => s + r[key], 0) / before.length;
    return card(label, fmt(last[key]), `${day(last.date)}${latestNote}. Average of the ${before.length} issue${before.length === 1 ? "" : "s"} before it: ${fmt(avg)}`, cmpDelta(last[key], avg, lowerIsBetter));
  };
  const goal = (g) => `Goal: ${g == null ? "To be set" : esc(String(g))}`;

  const li = d.linkedin, issues = li.issues;
  const lastLi = issues[issues.length - 1];
  const counting = lastLi?.still_counting ? ", still counting" : "";
  $("nl-li-goal").textContent = goal(li.goal);
  $("nl-li-cards").innerHTML = vsAverage(issues, "Times seen", "seen", num, { latestNote: counting }) +
    vsAverage(issues, "Reactions", "reactions", num, { latestNote: counting }) +
    vsAverage(issues, "Reposts", "reposts", num, { latestNote: counting }) +
    vsAverage(issues, "Emailed to", "email_sends", num, { latestNote: counting });
  const state = (r) => (r.still_counting ? `Still counting (read ${day(r.read_on)}, ${r.days_counted} days in)`
    : r.read_early ? `Read ${day(r.read_on)}, ${r.days_counted} days in: no later export lists it` : `Read ${day(r.read_on)}, ${r.days_counted} days in`);
  table($("nl-li-table"), { rows: issues.map((r) => ({ ...r, state: state(r) })), sortKey: "date", columns: [
    { key: "date", label: "Date", fmt: (v) => dayYear(v) },
    { key: "title", label: "Issue", fmt: (v, r) => `<a href="${esc(r.link)}" target="_blank" rel="noopener">${esc(v)}</a>` },
    { key: "seen", label: "Times seen", num: true, fmt: (v) => n(v) },
    { key: "reactions", label: "Reactions", num: true, fmt: (v) => n(v) },
    { key: "comments", label: "Comments", num: true, fmt: (v) => n(v) },
    { key: "reposts", label: "Reposts", num: true, fmt: (v) => n(v) },
    { key: "link_clicks", label: "Link clicks", num: true, fmt: (v) => n(v, "Not given") },
    { key: "email_sends", label: "Emailed to", num: true, fmt: (v) => n(v, "Not emailed") },
    { key: "visits", label: "Visits to opsera.ai", num: true, fmt: (v) => n(v, "No tag") },
    { key: "demo_requests", label: "Demo requests", num: true, fmt: (v) => n(v, "No tag") },
    { key: "state", label: "Counted" },
  ] });
  const um = li.tagged_not_matched || {};
  $("nl-li-notes").textContent = `${li.subscribers_note} ${li.visits_note} Tagged visits count for the issue whose date is in their utm_content` +
    `${um.visits ? `; ${num(um.visits)} tagged visit${um.visits === 1 ? "" : "s"}${um.demo_requests ? ` and ${num(um.demo_requests)} demo request${um.demo_requests === 1 ? "" : "s"}` : ""} had no matching issue date and aren't counted for any issue` : ""}. ` +
    `An issue under ${li.still_counting_days} days old is still counting.`;
  $("nl-li-source").textContent = `Source: ${li.source}, ${issues.length} issues from ${dayYear(issues[0].date)} to ${dayYear(lastLi.date)}, newest export to ${dayYear(issues.reduce((m, r) => (r.read_on > m ? r.read_on : m), ""))}.`;

  // Email newsletter: real readers per send from HubSpot's click events, each against its Q1 2027 target (Purav, 23 Dec 2026)
  const em = d.email, sends = em.sends;
  if (!rd) { $("nl-em-goal").textContent = "Couldn't load the reader counts."; return; }
  const G = rd.goals, last = rd.sends[rd.sends.length - 1], before = rd.sends.slice(0, -1);
  const f0 = num, f2 = (v) => `${v.toFixed(2)}%`, f1 = (v) => `${v.toFixed(1)}%`, f3 = (v) => `${v.toFixed(3)}%`;
  const met = (k, v) => (G[k].min != null ? v >= G[k].min : v < G[k].max);
  const aim = (k, f) => (G[k].min != null ? `${f(G[k].min)}${k === "open_rate_pct" ? " or more" : ""}` : `under ${f(G[k].max)}`);
  const verdict = (k, v) => `<div class="delta ${met(k, v) ? "good" : "bad"}">${met(k, v) ? "On target" : "Off target"}</div>`;
  const goalCard = (label, k, f, extra = "") => {
    const avg = before.length ? before.reduce((s, r) => s + r[k], 0) / before.length : null;
    return card(label, f(last[k]), `Target ${aim(k, f)}. ${extra}${avg == null ? "" : `Average of the ${before.length} sends before it: ${f === f0 ? avg.toFixed(avg % 1 ? 1 : 0) : f(avg)}`}`, verdict(k, last[k]));
  };
  const qn = `Q${Math.floor((Number(last.date.slice(5, 7)) - 1) / 3) + 1} ${last.date.slice(0, 4)}`, rq = rd.repeat_by_quarter[qn];
  $("nl-em-goal").textContent = `Latest send, ${dayYear(last.date)}, against the ${G.period} targets. The first card, engaged companies, is the main goal.`;
  $("nl-em-cards").innerHTML = goalCard("Engaged companies", "engaged_companies", f0) + goalCard("Real readers", "real_readers", f0) +
    goalCard("Real-reader click rate", "real_reader_click_rate_pct", f3) + goalCard("Director+ readers", "director_plus", f0) +
    goalCard("CTA clicks", "cta_any", f0, `Demo link ${num(last.cta_demo)}, gated offer ${num(last.cta_gated)}. `) +
    card(`Repeat companies, ${qn}`, num(rq.repeat_companies), `Target ${aim("repeat_companies", f0)} a quarter. Companies with a real reader in 2 or more of the quarter's ${num(rq.sends)} sends`, verdict("repeat_companies", rq.repeat_companies));
  $("nl-em-guard").innerHTML = goalCard("Open rate", "open_rate_pct", f1) + goalCard("Unsubscribe rate", "unsubscribe_rate_pct", f3) + goalCard("Hard bounce rate", "hard_bounce_rate_pct", f2);
  const cell = (k, f) => (v) => `<span class="delta ${met(k, v) ? "good" : "bad"}">${f(v)}</span>`;
  const goalCol = (key, label, f) => ({ key, label, num: true, fmt: cell(key, f), csv: (r) => r[key] });
  table($("nl-em-table"), { rows: rd.sends, sortKey: "date", columns: [
    { key: "date", label: "Sent", fmt: (v) => dayYear(v) }, { key: "subject", label: "Subject", fmt: (v) => esc(v) }, { key: "delivered", label: "Delivered", num: true, fmt: num },
    goalCol("engaged_companies", "Engaged companies", f0), goalCol("real_readers", "Real readers", f0), goalCol("real_reader_click_rate_pct", "Real-reader click rate", f3),
    goalCol("director_plus", "Director+", f0), { key: "cta_demo", label: "Demo link clicks", num: true, fmt: num }, { key: "cta_gated", label: "Gated offer clicks", num: true, fmt: num },
    goalCol("open_rate_pct", "Open rate", f1), goalCol("unsubscribe_rate_pct", "Unsubscribe rate", f3), goalCol("hard_bounce_rate_pct", "Hard bounce rate", f2) ] });
  const linkName = (k) => (k === "/" ? "opsera.ai homepage" : k.startsWith("/") ? opseraLink(k) : esc(k.replace("youtube.com/watch", "YouTube video")));
  table($("nl-em-content"), { rows: rd.sends.flatMap((r) => r.top_content.map(([k, n]) => ({ date: r.date, link: k, readers: n }))).sort((a, b) => b.date.localeCompare(a.date) || b.readers - a.readers), pageSize: 10, columns: [
    { key: "date", label: "Send", fmt: (v) => dayYear(v) }, { key: "link", label: "Link", fmt: linkName }, { key: "readers", label: "Real readers", num: true, fmt: num } ] });
  const hc = rd.sends.filter((r) => r.hand_count);
  $("nl-em-hand").innerHTML = `<div class="table-wrap"><table><thead><tr><th scope="col">Send</th><th class="num" scope="col">Real readers</th><th class="num" scope="col">Hand count</th><th class="num" scope="col">Engaged companies</th><th class="num" scope="col">Hand count</th><th class="num" scope="col">Director+</th><th class="num" scope="col">Hand count</th></tr></thead><tbody>${
    hc.map((r) => `<tr><td>${dayYear(r.date)}</td><td class="num">${num(r.real_readers)}</td><td class="num">${num(r.hand_count[0])}</td><td class="num">${num(r.engaged_companies)}</td><td class="num">${num(r.hand_count[1])}</td><td class="num">${num(r.director_plus)}</td><td class="num">${num(r.hand_count[2])}</td></tr>`).join("")}</tbody></table></div>`;
  $("nl-em-source2").textContent = `Source: ${rd.source}, ${num(rd.sends.length)} sends from ${dayYear(rd.sends[0].date)}. Pulled ${dayYear(rd.pulled_at.slice(0, 10))}. Clicks keep coming in after a send, so recent counts can grow.`;
  // Google Analytics, a separate count: people who reached the site from the email
  table($("nl-em-site"), { rows: sends, sortKey: "date", columns: [
    { key: "date", label: "Sent", fmt: (v, r) => `${dayYear(v)}${r.resend_of ? ` <span class="muted">(resend of ${day(r.resend_of)})</span>` : ""}` },
    { key: "people", label: "Reached opsera.ai", num: true, fmt: (v) => n(v, "Not tagged") },
    { key: "demo_people", label: "Of those, reached /demo", num: true, fmt: (v) => n(v, "Not tagged") } ] });
  $("nl-em-source").textContent = `Source: Google Analytics, from each send day to ${dayYear(em.ga_to)}, the same numbers as the Email tab.`;
  countUp($("nl-em-guard"));
  countUp($("nl-li-cards")); countUp($("nl-em-cards"));
}

// Email tab: one row per marketing email send since 1 Oct (Purav, 11 Dec 2026). HubSpot and Google Analytics side by side,
// never added together. Refreshed by hand each Monday with scripts/build_email_sends.py.
let emailLoad = null;
function openEmail() {
  if (!emailLoad) emailLoad = load("email_sends.json").then(renderEmail)
    .catch((err) => { $("email-status").textContent = `Couldn't load the email sends: ${err.message}`; });
}
function renderEmail(d) {
  $("email-status").textContent = "";
  const ga = (v) => (v == null ? `<span class="muted">Not tagged</span>` : num(v));
  // One row per campaign and sender type (Purav, 11 Dec 2026). Clicking a row opens its emails underneath; all closed at first.
  const emails = (g) => d.rows.filter((r) => r.topic === g.topic && r.sender_type === g.sender_type).sort((x, y) => y.sent_on.localeCompare(x.sent_on));
  const detail = (g) => `<div class="table-wrap"><table class="email-sends"><thead><tr><th scope="col">Sent</th><th scope="col">Subject line</th>
      <th scope="col" class="num">Delivered</th><th scope="col" class="num">Open rate</th><th scope="col" class="num">Click rate</th>
      <th scope="col" class="num">Unsubscribes</th><th scope="col" class="num">Real people (strict count, may be a little low)</th><th scope="col" class="num">Of those, reached /demo</th></tr></thead>
    <tbody>${emails(g).map((r) => `<tr><td>${dayYear(r.sent_on)}</td><td class="wrap">${esc(r.subject)}</td><td class="num">${num(r.delivered)}</td>
      <td class="num">${pct(r.open_rate_pct, 1)}</td><td class="num">${pct(r.click_rate_pct, 1)}</td><td class="num">${num(r.unsubscribes)}</td>
      <td class="num">${ga(r.ga_people)}</td><td class="num">${ga(r.ga_demo_people)}</td></tr>`).join("")}</tbody></table></div>`;
  $("email-table").innerHTML = `<div class="table-wrap"><table class="email-campaigns"><thead><tr><th scope="col">Campaign</th><th scope="col">Sender type</th>
      <th scope="col" class="num">Emails sent</th><th scope="col" class="num">Delivered</th><th scope="col" class="num">Open rate</th>
      <th scope="col" class="num">Click rate</th><th scope="col" class="num">Unsubscribes</th></tr></thead>
    <tbody>${d.groups.map((g) => `<tr class="row-open" tabindex="0" aria-expanded="false"><td class="email-camp">${esc(g.topic)}</td><td>${esc(g.sender_type)}</td>
      <td class="num">${num(g.sends)}</td><td class="num">${num(g.delivered)}</td><td class="num">${pct(g.open_rate_pct, 1)}</td>
      <td class="num">${pct(g.click_rate_pct, 1)}</td><td class="num">${num(g.unsubscribes)}</td></tr>
      <tr class="row-detail" hidden><td colspan="7">${detail(g)}</td></tr>`).join("")}</tbody></table></div>`;
  $("email-table").onclick = toggleDetail;
  $("email-table").onkeydown = toggleDetail;
  const lo = d.left_out;
  $("email-source").textContent = `Source: HubSpot marketing emails, pulled ${dayYear(d.hubspot_pulled)}. ${num(d.rows.length)} one-time sends in ${num(d.groups.length)} rows: ` +
    `the campaign comes from the email's internal name, the sender type (Opsera brand or AE alias) from its sender address. Click a row to see its emails. ` +
    `Opens and clicks are unique people without bots, as HubSpot's email page shows them; rates are out of delivered. ` +
    `Left out: ${num(lo.product)} product emails (release notes and tips) from the product team's address; ${num(lo.workflow)} workflow emails, which go out a few at a time; ` +
    `${num(lo.small)} sends delivered to fewer than ${num(d.min_delivered)} people${lo.target_accounts ? `; ${num(lo.target_accounts)} target-account emails` : ""}. [first name] stands for each person's first name.`;
  $("email-ga-source").textContent = `Real people and /demo, in each campaign's emails: Google Analytics, from each send day to ${dayYear(d.ga_to)}. People, not visits. ` +
    `A visit counts for a send when it carries the send's tag: utm_source hs_email with the send's number, or dg_newsletter for the 19 Nov newsletter. ` +
    `Email link checkers open every link, /demo too, so a person counts only in an engaged visit with time on the page, and not from Linux, an unknown or data-centre town, ` +
    `or a group of ${num(5)} or more on one day from one town on the same browser. ` +
    `${num(d.unmatched_engaged)} engaged visits from ${num(d.unmatched_tags)} smaller tags couldn't be matched to a send.`;
}

// Look up and Campaigns show each send's numbers from the Email tab's pull (Purav, 11 Dec 2026): delivered, not sent, and
// HubSpot's unique opens and clicks without bots. A stored email is matched by subject, then the nearest day and size;
// each send is used once. One with no match keeps HubSpot's weekly numbers and is counted in the source line.
function withEmailNumbers(hub, es) {
  if (!hub.emails?.rows || !es?.all_sends) return hub;
  const tidy = (x) => (x || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
  const days = (a, b) => Math.abs((toDate(a) - toDate(b)) / 864e5);
  const used = new Set();
  let matched = 0;
  const rows = hub.emails.rows.map((e) => {
    const c = es.all_sends.map((x, i) => ({ x, i })).filter(({ x, i }) => !used.has(i) && x.subject === tidy(e.subject));
    c.sort((a, b) => (days(a.x.day, e.sent_on) > 3) - (days(b.x.day, e.sent_on) > 3)
      || Math.abs(a.x.scheduled - e.sends) - Math.abs(b.x.scheduled - e.sends) || days(a.x.day, e.sent_on) - days(b.x.day, e.sent_on));
    const best = c[0];
    if (!best || days(best.x.day, e.sent_on) > 3 || (e.kind === "BATCH_EMAIL" && Math.abs(best.x.scheduled - e.sends) > Math.max(5, e.sends * 0.1)))
      return { ...e, delivered: e.sends, from_email_tab: false };
    used.add(best.i); matched += 1;
    const x = best.x, rate = (v) => (x.delivered ? Math.round((v / x.delivered) * 1000) / 10 : null);
    return { ...e, delivered: x.delivered, opens: x.opens, clicks: x.clicks, open_rate_pct: rate(x.opens), click_rate_pct: rate(x.clicks), from_email_tab: true };
  });
  return { ...hub, emails: { ...hub.emails, rows, matched, unmatched: rows.length - matched, email_pull: es.hubspot_pulled } };
}
const emailNumbersNote = (hub) => {
  const e = hub.emails || {};
  if (!e.email_pull) return `Updated ${dayYear(hub.pulled_at.slice(0, 10))}.`;
  return `Email numbers pulled ${dayYear(e.email_pull)}, the same as the Email tab: delivered, and unique opens and clicks without bots.` +
    (e.unmatched ? ` ${num(e.unmatched)} email${e.unmatched === 1 ? "" : "s"} newer than that pull show sent instead of delivered, from the weekly update of ${dayYear(hub.pulled_at.slice(0, 10))}.` : "");
};

// ---------- Awareness: the Awareness Pod's four goals and the end result (Purav, 15 Dec 2026) ----------
// Every number comes from the weekly refresh: awareness.json (fetch_awareness.py) plus the files other tabs already use.
// Owners and goals are Purav's; targets read "To be set" until he and Nassir set them.

let awarenessLoad = null;
function openAwareness() {
  if (!awarenessLoad) awarenessLoad = Promise.all(["awareness.json", "analytics.json", "linkedin_to_site.json", "linkedin.json", "chatgpt_hub.json",
    "ai_answers.json", "pr_media.json", "demo_requests.json"].map(load)).then((x) => { renderShareOfSearch(); return renderAwareness(x); })
    .catch((err) => { $("awareness-status").textContent = `Couldn't load the awareness numbers: ${err.message}`; });
}
// Monday-to-Sunday weeks, the last n full ones ending on or before last: [{ from, to }]
function awWeeks(last, n = 12) {
  const d = toDate(last), back = (d.getUTCDay() + 7) % 7;   // days since the last Sunday
  const sun = addDays(last, -back);
  return Array.from({ length: n }, (_, i) => ({ from: addDays(sun, -7 * (n - 1 - i) - 6), to: addDays(sun, -7 * (n - 1 - i)) }));
}
// Short dates for the tab: "7–13 Dec", "30 Nov–6 Dec" (the year is in the line at the top)
const awDates = (a, b) => (a === b ? day(a) : a.slice(0, 7) === b.slice(0, 7) ? `${toDate(a).getUTCDate()}–${day(b)}` : `${day(a)}–${day(b)}`);
// The normal range: lowest to highest of the 12 weeks before the latest one (vals ends with the latest week)
function awNormal(vals) {
  const before = vals.slice(-13, -1);
  if (before.length < 12) return null;
  return { min: Math.min(...before), max: Math.max(...before) };
}
function awRangeText(vals, fmt = num) {
  const r = awNormal(vals);
  return r ? `${fmt(r.min)} to ${fmt(r.max)}` : `<span class="muted">Fewer than 12 weeks before, so no normal range yet</span>`;
}
function renderAwareness([d, ga, lts, li, hub, ans, pr, demo]) {
  $("awareness-status").textContent = "";
  const pct = (v) => `${Math.round(v * 100)}%`, sum = (rows, k) => rows.reduce((t, r) => t + (typeof k === "function" ? k(r) : r[k] || 0), 0);
  const full = (rows) => rows.filter((r) => r.to === monthEnd(`${r.month}-01`));
  const lastTwo = (rows) => { const f = full(rows); return [f[f.length - 1], f[f.length - 2]]; };
  const mName = (r) => month(r.month);
  const tag = (t) => `<span class="aw-tag">${esc(t)}</span>`;
  const notYet = (t) => `<span class="muted">${t}</span>`;
  // A tile shows 4 lines only (Purav, 15 Dec 2026): name, number, change on the period before, and normal / above normal /
  // below normal / too few to compare. Green or red only outside the normal range (the 12 weeks before); grey when the cause
  // is unproven. What it counts, dates, the range and any notes go into the goal's Details.
  let gNotes = [];
  const stat = {};
  const tile = ({ label, what, value, dates, prev, prevDates, vals, range = null, rangeUnit = "a week", fmt = num, sub = "", prevText = null,
    unproven = false, tooFew = false, noRange = "", note = "", per = "last week", sameDays = "" }) => {
    const r = range || (vals ? awNormal(vals) : null), dir = value > prev ? "▲" : value < prev ? "▼" : "▬";
    let status = "normal", cls = "flat";
    // "too few" when the counts are small (PR under 5); "too new" when there aren't 12 weeks yet for a range (Purav, 15 Dec 2026).
    // An unproven cause no longer greys the arrow: it's said in Details only.
    if (tooFew) status = "too few to compare";
    else if (!r) status = "too new to compare";
    else if (value > r.max) { status = "above normal"; cls = "good"; }
    else if (value < r.min) { status = "below normal"; cls = "bad"; }
    stat[label] = { status, value, prev };
    const change = sameDays ? `${dir === "▬" ? "" : "from "}${prevText ?? fmt(prev)}, ${sameDays}` : dir === "▬" ? `same as ${per}` : `from ${prevText ?? fmt(prev)} ${per}`;
    gNotes.push(`<li><strong>${esc(label)}</strong>, ${dates}${prevDates ? ` (compared with ${prevDates})` : ""}: ${what}${r ? ` Normal range: ${fmt(r.min)} to ${fmt(r.max)} ${rangeUnit}.` : noRange ? ` ${noRange}` : ""}${unproven ? " Cause unproven: we don't know why it moved." : ""}${note ? ` ${note}` : ""}</li>`);
    return `<div class="aw-tile"><div class="aw-tile-label">${esc(label)} · ${dates}</div>
      <div class="aw-tile-num value">${fmt(value)}${sub ? `<span class="aw-tile-sub">${sub}</span>` : ""}</div>
      <div class="aw-tile-vs"><span class="aw-arrow ${cls}" aria-hidden="true">${dir}</span> ${change}</div>
      <div class="aw-tile-status ${cls}">${status}</div></div>`;
  };
  const row = (measure, what, latest, dates, vs, rng = "") => ({ measure, what, latest, dates, vs, rng });
  const table = (rows) => `<div class="table-wrap"><table class="aw-table aw-goals"><thead><tr><th scope="col">Measure</th><th scope="col" class="num">Latest</th><th scope="col">Dates</th><th scope="col">Compared with</th><th scope="col">Normal range (12 weeks before)</th></tr></thead>
    <tbody>${rows.map((r) => `<tr><td><strong>${r.measure}</strong><div class="muted small">${r.what}</div></td><td class="num">${r.latest}</td><td>${r.dates}</td><td>${r.vs}</td><td>${r.rng}</td></tr>`).join("")}</tbody></table></div>`;
  const goalHtml = ({ n, title, owner, short, tiles, meaning, rows, sources, extra = "" }) => {
    const notes = gNotes; gNotes = [];
    return `<section class="panel aw-goal">
    <header class="aw-goal-head"><h3>${n ? `Goal ${n}: ` : ""}${esc(title)}</h3><span class="aw-owner">Owner: ${esc(owner)}</span></header>
    <div class="aw-tiles">${tiles.join("")}</div>
    <p class="aw-meaning"><strong>What it means:</strong> ${meaning}</p>
    <p class="aw-short">${short}</p>
    <details class="more aw-details"><summary>Details</summary><h4>The tiles</h4><ul class="aw-notes">${notes.join("")}</ul><h4>Every measure</h4>${table(rows)}${extra}<p class="source">${sources}</p></details></section>`;
  };
  // One sentence, 20 words at most; "We don't know why yet." whenever something moved outside its normal range
  const isOff = (...labels) => labels.some((l) => /above|below/.test(stat[l]?.status || ""));
  const was = (l) => stat[l].status;
  const mDays = (r) => toDate(monthEnd(`${r.month}-01`)).getUTCDate();
  const monthVs = (r, v) => `${mName(r)} (${mDays(r)} days): ${v}`;
  // "What it means" lines are written from the numbers on every load, so they always describe the latest week or month
  // (Purav, 15 Dec 2026). They say only what changed; a cause is never guessed.
  const moved = (cur, prev) => (cur > prev ? "rose" : cur < prev ? "fell" : "stayed the same");
  const fromTo = (prev, cur, fmt = num) => (cur === prev ? `at ${fmt(cur)}` : `from ${fmt(prev)} to ${fmt(cur)}`);
  const place = (v, vals) => { const r = awNormal(vals); return !r ? "" : v > r.max ? "above their normal range" : v < r.min ? "below their normal range" : "within their normal range"; };
  const DONT_KNOW = "We don't know why yet.";
  const vsWord = (cur, prev) => (cur > prev ? "up from" : cur < prev ? "down from" : "the same as");
  const out = [];

  // ---- Goal 1: More people find Opsera on Google. Search Console runs a few days behind, so its latest full week is a week
  // before the visits' latest week; both run Monday to Sunday.
  const [aN, aP] = lastTwo(d.opsera_alone), [bN, bP] = lastTwo(d.brand), [uN, uP] = lastTwo(d.us_clicks), [gN, gP] = lastTwo(d.google_months);
  const bw = d.brand_weeks, gw = d.google_weeks, bL = bw[bw.length - 1], bB = bw[bw.length - 2], gL = gw[gw.length - 1], gB = gw[gw.length - 2];
  const bClicks = bw.map((w) => w.clicks), bShown = bw.map((w) => w.times_shown), gAll = gw.map((w) => w.all), gUs = gw.map((w) => w.us);
  const pos = (x) => (Math.round(x * 10) / 10).toFixed(1), bR = awNormal(bClicks);
  const BRAND = 'Searches for "opsera", including misspellings such as "ospera". Other companies\' names and searches made by tools are left out.';
  const behind = `Google's search numbers arrive a few days late, so this is the latest full week they cover: a week earlier than the visits.`;
  out.push(goalHtml({ n: 1, title: "More people find Opsera on Google", owner: "Purav",
    short: `<strong>Short-term goal:</strong> weekly brand clicks, normally ${num(bR.min)} to ${num(bR.max)} a week; target to be set.`,
    tiles: [
      tile({ label: "Brand clicks", what: "Clicks from Google searches for Opsera, including misspellings.", value: bL.clicks, dates: awDates(bL.from, bL.to),
        prev: bB.clicks, prevDates: awDates(bB.from, bB.to), vals: bClicks, note: behind }),
      tile({ label: "Google search visits", what: "Visits to opsera.ai from Google search results, not ads, from every country.", value: gL.all, dates: awDates(gL.from, gL.to),
        prev: gB.all, prevDates: awDates(gB.from, gB.to), vals: gAll }),
      tile({ label: "Brand searches shown", what: "Times opsera.ai appeared in Google results for searches for Opsera, including misspellings.", value: bL.times_shown, dates: awDates(bL.from, bL.to),
        prev: bB.times_shown, prevDates: awDates(bB.from, bB.to), vals: bShown, unproven: true, note: behind }),
    ],
    meaning: (() => {
      const verb = (l) => ({ "above normal": "rose above normal", "below normal": "fell below normal" }[was(l)] || was(l));
      return `Brand searches ${verb("Brand searches shown")}; brand clicks ${was("Brand clicks")}; Google visits ${was("Google search visits")}.` +
        `${isOff("Brand searches shown", "Brand clicks", "Google search visits") ? " We don't know why yet." : ""}`;
    })(),
    rows: [
      row('"opsera": times shown', 'Times opsera.ai appeared in Google results for the search "opsera" on its own.', num(aN.times_shown), `${mName(aN)} (${mDays(aN)} days)`, monthVs(aP, num(aP.times_shown))),
      row('"opsera": clicks', 'Clicks from Google results for the search "opsera" on its own.', num(aN.clicks), `${mName(aN)} (${mDays(aN)} days)`, monthVs(aP, num(aP.clicks))),
      row('"opsera": click rate', 'Clicks as a share of times shown, for the search "opsera" on its own.', pct(aN.clicks / aN.times_shown), `${mName(aN)} (${mDays(aN)} days)`, monthVs(aP, pct(aP.clicks / aP.times_shown))),
      row('"opsera": average position', 'Where opsera.ai sat in Google results for "opsera", on average: 1 is the top result.', pos(aN.position), `${mName(aN)} (${mDays(aN)} days)`, monthVs(aP, pos(aP.position))),
      row(`"opsera" outside the US and India ${tag("Cause unproven")}`, 'Times shown and clicks for the search "opsera" from every country except the US and India. Most were in Europe, on desktop computers. We don\'t know why yet.',
        `${num(aN.outside.times_shown)} shown<span class="mom">${num(aN.outside.clicks)} clicks</span>`, `${mName(aN)} (${mDays(aN)} days)`, monthVs(aP, `${num(aP.outside.times_shown)} shown, ${num(aP.outside.clicks)} clicks`)),
      row('"opsera" in the US', 'Times shown and clicks for the search "opsera" from the US.', `${num(aN.us.times_shown)} shown<span class="mom">${num(aN.us.clicks)} clicks</span>`, mName(aN),
        monthVs(aP, `${num(aP.us.times_shown)} shown, ${num(aP.us.clicks)} clicks`)),
      row("US brand clicks", `Clicks from the US on searches for Opsera, including misspellings. All US clicks to opsera.ai in ${mName(uN)}: ${num(uN.all)}, of which brand ${num(uN.brand)}, other searches Google names ${num(uN.other)}, and searches Google keeps private ${num(uN.private)}.`,
        num(uN.brand), `${mName(uN)} (${mDays(uN)} days)`, monthVs(uP, num(uP.brand))),
      row("Brand clicks, by month", BRAND, num(bN.clicks), `${mName(bN)} (${mDays(bN)} days)`, monthVs(bP, num(bP.clicks))),
      row(`Brand clicks, by week ${tag("Short-term goal")}`, `${BRAND} Monday to Sunday.`, num(bL.clicks), awDates(bL.from, bL.to), `${awDates(bB.from, bB.to)}: ${num(bB.clicks)}`, awRangeText(bClicks)),
      row(`Brand searches shown, by week ${tag("Cause unproven")}`, `Times opsera.ai appeared in Google results for the same searches. Monday to Sunday.`, num(bL.times_shown), awDates(bL.from, bL.to), `${awDates(bB.from, bB.to)}: ${num(bB.times_shown)}`, awRangeText(bShown)),
      row("Visits from Google search, by month", `Visits to opsera.ai from Google search results, not ads, added up day by day; the second line is the US. Best month for reference: ${num(d.google_peak.visits)} in ${month(d.google_peak.month)}, on the old opsera.io site.`,
        `${num(gN.all)}<span class="mom">US ${num(gN.us)}</span>`, `${mName(gN)} (${mDays(gN)} days)`, monthVs(gP, `${num(gP.all)}, US ${num(gP.us)}`)),
      row("Visits from Google search, by week", "The same visits, Monday to Sunday; the second line is the US.", `${num(gL.all)}<span class="mom">US ${num(gL.us)}</span>`, awDates(gL.from, gL.to),
        `${awDates(gB.from, gB.to)}: ${num(gB.all)}, US ${num(gB.us)}`, `${awRangeText(gAll)}<div class="small">US: ${awRangeText(gUs)}</div>`),
    ],
    extra: `<p class="note-inline">Visits from Google search by month since January, with the best month as a dashed line for reference.</p><div class="chart-box"><canvas id="awareness-google" aria-label="Visits from Google search by month, with the best month as a reference line"></canvas></div>`,
    sources: `Sources: searches from Google Search Console for opsera.ai, final numbers to ${dayYear(d.search_last_day)}; visits from Google Analytics, to ${dayYear(d.visits_last_day)}. Google keeps rare searches private, so search counts read a little low.
      Searches made by tools are left out: searches of 5 or more words, and searches using operators such as site:. ${Object.entries(d.left_out || {}).filter(([q]) => q.startsWith("give me")).map(([q, t]) => `One of them, "${esc(q)}", was shown ${num(t.times_shown)} times this year and never clicked.`).join("")}` }));

  // ---- Goal 2: Social and exec posts bring people to the site (Monday-to-Sunday weeks, except Kumar's, which follow his export)
  const gaLast = ga.end_date, sw = d.social_weeks.slice(-13), sL = sw[sw.length - 1], sB = sw[sw.length - 2];
  // Every social number comes from one pull (awareness.json social_weeks), so the parts add up to the total
  const swk = (w) => d.social_weeks.find((x) => x.to === w.to) || {};
  const social = (w) => swk(w).total ?? 0;
  const SRC = [["Kumar", "kumar", "Visits from links in Kumar's LinkedIn posts and profile, known by their link tag."],
    ["Company page", "company", "Visits from links in the Opsera LinkedIn page's posts and profile, known by their link tag."],
    ["Staff", "people", "Visits from tagged links in other Opsera people's LinkedIn posts."],
    ["LinkedIn, untagged", "untagged", "Visits from LinkedIn links without a tag, so we can't tell whose post they came from."],
    ["Other sites", "other", "Visits from every social site other than LinkedIn."],
    ["LinkedIn ads", "ads", "Visits from paid LinkedIn posts."]];
  const kd = li.kumar_all, kEnd = kd.end_date;
  const kw = Array.from({ length: 13 }, (_, i) => ({ from: addDays(kEnd, -7 * (12 - i) - 6), to: addDays(kEnd, -7 * (12 - i)) }));
  const seen = (rows, k, w) => sum(rows.filter((r) => r.date >= w.from && r.date <= w.to), k);
  const kv = kw.map((w) => seen(kd.daily, "seen", w)), kL = kw[kw.length - 1], kB = kw[kw.length - 2];
  const cw = awWeeks(li.company.end_date, 13), cv = cw.map((w) => seen(li.company.daily, "seen_total", w)), cL = cw[cw.length - 1], cB = cw[cw.length - 2];
  const sv = sw.map(social), still = (kd.still_counting || []).length ? ` LinkedIn was still counting ${kd.still_counting.map(day).join(", ")}, so it may go up.` : "";
  out.push(goalHtml({ n: 2, title: "Social and exec posts bring people to the site", owner: "Purav and Nassir",
    short: "<strong>Short-term goal:</strong> to be agreed.",
    tiles: [
      tile({ label: "Social visits", what: "Visits to opsera.ai from LinkedIn and other social sites.", value: sv[sv.length - 1], dates: awDates(sL.from, sL.to),
        prev: sv[sv.length - 2], prevDates: awDates(sB.from, sB.to), vals: sv }),
      tile({ label: "Kumar's post views", what: "Times Kumar's LinkedIn posts were seen, as LinkedIn counts them.", value: kv[kv.length - 1], dates: awDates(kL.from, kL.to),
        prev: kv[kv.length - 2], prevDates: awDates(kB.from, kB.to), vals: kv,
        note: `Tuesday to Monday, not Monday to Sunday: Kumar's LinkedIn file runs to ${day(kEnd)}, so his weeks end there.${still}` }),
      tile({ label: "Company page views", what: "Times the Opsera LinkedIn page's posts were seen, as LinkedIn counts them.", value: cv[cv.length - 1], dates: awDates(cL.from, cL.to),
        prev: cv[cv.length - 2], prevDates: awDates(cB.from, cB.to), vals: cv,
        note: `A week earlier than the visits: the company page's LinkedIn file runs to ${day(li.company.end_date)}, so this is its latest full week.` }),
    ],
    meaning: (() => {
      const cur = social(sL), prev = social(sB), ratio = prev ? cur / prev : 0;
      const how = cur === prev ? "stayed the same" : ratio >= 1.8 && ratio < 2 ? "nearly doubled" : ratio >= 2 && ratio < 2.2 ? "doubled" : cur > prev ? "rose" : "fell";
      const li = ["kumar", "company", "people", "untagged", "ads"].reduce((t, k) => t + (sL[k] || 0) - (sB[k] || 0), 0);
      const mostly = cur !== prev && Math.sign(li) === Math.sign(cur - prev) && Math.abs(li) > Math.abs(cur - prev) / 2 ? ", mostly from LinkedIn" : "";
      return `Social visits ${how} last week${mostly}.${isOff("Social visits") ? " We don't know why yet." : ""}`;
    })(),
    rows: [
      row("Visits from social media", "Visits to opsera.ai from LinkedIn and other social sites, Monday to Sunday.", num(sv[sv.length - 1]), awDates(sL.from, sL.to), `${awDates(sB.from, sB.to)}: ${num(sv[sv.length - 2])}`, awRangeText(sv)),
      ...SRC.map(([label, k, what]) => { const v = sw.map((w) => w[k] || 0);
        return row(`Social visits: ${label}`, what, num(v[v.length - 1]), awDates(sL.from, sL.to), `${awDates(sB.from, sB.to)}: ${num(v[v.length - 2])}`, awRangeText(v)); }),
      row("Kumar's posts seen", `Times Kumar's LinkedIn posts were seen. Tuesday to Monday, because his LinkedIn file runs to ${day(kEnd)}.${still}`, num(kv[kv.length - 1]), awDates(kL.from, kL.to), `${awDates(kB.from, kB.to)}: ${num(kv[kv.length - 2])}`, awRangeText(kv)),
      row("Company page posts seen", `Times the Opsera LinkedIn page's posts were seen, Monday to Sunday. Its LinkedIn file runs to ${day(li.company.end_date)}.`, num(cv[cv.length - 1]), awDates(cL.from, cL.to), `${awDates(cB.from, cB.to)}: ${num(cv[cv.length - 2])}`, awRangeText(cv)),
      row("Influencers", "Visits from influencers' posts. Not tracked yet: needs a tagged link per influencer.", notYet("Not tracked yet"), "", ""),
      row("YouTube", "Views of our YouTube videos and visits from YouTube to opsera.ai. Not checked yet: needs those numbers checked for the same weeks before they go here.", notYet("Not checked yet"), "", ""),
    ],
    sources: `Sources: visits from Google Analytics, to ${dayYear(d.visits_last_day)}, all from the same pull, so the rows add up to the total; whose post sent a LinkedIn visit comes from the tag on its link. Only visits Google Analytics files as social are counted, so a few tagged LinkedIn visits it files elsewhere are left out here (the LinkedIn to website tab counts them). Times seen come from LinkedIn's files (Kumar's to ${dayYear(kEnd)}, the company page's to ${dayYear(li.company.end_date)}).` }));

  // ---- Goal 3: AI tools name Opsera (Monday-to-Sunday weeks; the Hub gives Tuesday-to-Monday weeks)
  const ours = ans.prompts.filter((p) => !p.group), groups = [...new Set(ans.prompts.filter((p) => p.group).map((p) => p.group))];
  const without = ours.filter((p) => !p.names_opsera), withO = ours.filter((p) => p.names_opsera);
  const allAlong = without.filter((p) => !p.first_check), newer = without.filter((p) => p.first_check);
  const tally = (ps, key, from = ans.first_check, to = ans.last_check) => ps.reduce((t, p) => {
    const c = [...p.checks[key]].filter((x, i) => { const dd = addDays(ans.first_check, i); return x !== "-" && dd >= from && dd <= to; });
    return [t[0] + c.filter((x) => x === "1").length, t[1] + c.length]; }, [0, 0]);
  const both = (ps, from, to) => { const a1 = tally(ps, "chatgpt", from, to), a2 = tally(ps, "google_ai_mode", from, to); return [a1[0] + a2[0], a1[1] + a2[1], a1, a2]; };
  const qw = awWeeks(ans.last_check, 2), [qN, qNn] = both(allAlong, qw[1].from, qw[1].to), [qB, qBn] = both(allAlong, qw[0].from, qw[0].to);
  const weeksChecked = Math.floor((Math.round((toDate(ans.last_check) - toDate(ans.first_check)) / 864e5) + 1) / 7);
  const ansRow = (label, what, ps) => { const [, , c, g] = both(ps, ans.first_check, ans.last_check);
    return row(label, what, `ChatGPT ${num(c[0])} of ${num(c[1])}<span class="mom">Google AI Mode ${num(g[0])} of ${num(g[1])}</span>`, `${awDates(ans.first_check, ans.last_check)}`, notYet("Not compared: this counts every check since the first"), notYet(`None yet: only ${weeksChecked} weeks of checks`)); };
  const hw = hub.weeks.filter((w) => !w.partial), hL = hw[hw.length - 1], hB = hw[hw.length - 2];
  const aw = awWeeks(gaLast, 13), aiV = (w) => sum(ga.ai.daily.filter((r) => r.date >= w.from && r.date <= w.to), "visits"), av = aw.map(aiV), aL = aw[aw.length - 1], aB = aw[aw.length - 2];
  out.push(goalHtml({ n: 3, title: "AI tools name Opsera", owner: "Purav",
    short: "<strong>Short-term goal:</strong> to be agreed.",
    tiles: [
      tile({ label: "AI answer mentions", value: qN, dates: awDates(qw[1].from, qw[1].to), prev: qB, prevDates: awDates(qw[0].from, qw[0].to), sub: ` of ${num(qNn)}`, prevText: `${num(qB)} of ${num(qBn)}`,
        what: `How often ChatGPT and Google AI Mode named Opsera when asked ${allAlong.length} questions that don't mention us. ${num(qNn)} checks = ${allAlong.length} questions × 2 tools × 7 days.`,
        noRange: `No normal range yet: only ${weeksChecked} weeks of checks, and a range needs 12.`,
        note: `${newer.length} newer questions, checked from ${day(newer[0]?.first_check || ans.last_check)}, are left out here so both weeks count the same questions. They're in Details.` }),
      tile({ label: "AI tool visits", what: "Visits to opsera.ai from links in ChatGPT, Gemini, Perplexity, Claude and Copilot.", value: av[av.length - 1], dates: awDates(aL.from, aL.to),
        prev: av[av.length - 2], prevDates: awDates(aB.from, aB.to), vals: av }),
      tile({ label: "ChatGPT Hub mentions", what: "Times ChatGPT mentioned Opsera in its answers, as OpenAI's Business Hub reports it.", value: hL.mentions, dates: awDates(hL.week_from, hL.week_to),
        prev: hB.mentions, prevDates: awDates(hB.week_from, hB.week_to), noRange: `No normal range yet: only ${hw.length} full weeks of data, and a range needs 12.`,
        note: "Tuesday to Monday, as the Hub gives its weeks, so it can't match the other tiles." }),
    ],
    meaning: (() => {
      const [oc] = tally(without, "chatgpt"), [og] = tally(without, "google_ai_mode"), n = oc + og;
      const name = n === 0 ? "never name us" : n <= 3 ? "rarely name us" : "sometimes name us";
      return `AI tools ${name} unless asked about Opsera by name; AI tool visits were ${was("AI tool visits")} last week.${isOff("AI tool visits") ? " We don't know why yet." : ""}`;
    })(),
    rows: [
      ansRow("AI answers naming Opsera: questions that don't mention us", `${without.length} questions (${newer.length} of them checked only from ${day(newer[0]?.first_check || ans.last_check)}). Each question is asked once a day on each tool; the count is checks where the answer named Opsera, out of all checks.`, without),
      ansRow("AI answers naming Opsera: questions that mention us", `${withO.length} questions that have "Opsera" in them, asked once a day on each tool.`, withO),
      row("ChatGPT Business Hub mentions", "Times ChatGPT mentioned Opsera, Tuesday to Monday as the Hub gives them. OpenAI revises past weeks; each week is kept as first read.", num(hL.mentions), awDates(hL.week_from, hL.week_to), `${awDates(hB.week_from, hB.week_to)}: ${num(hB.mentions)}`, notYet(`None yet: only ${hw.length} full weeks of data`)),
      row("Visits from AI tools", "Visits to opsera.ai from links in ChatGPT, Gemini, Perplexity, Claude and Copilot, Monday to Sunday.", num(av[av.length - 1]), awDates(aL.from, aL.to), `${awDates(aB.from, aB.to)}: ${num(av[av.length - 2])}`, awRangeText(av)),
      ...(groups.length ? groups.map((g) => ansRow(`AI answers naming Opsera: ${esc(g)} ${tag("Baseline only")}`, "Asked once a day on each tool. A starting point only.", ans.prompts.filter((p) => p.group === g))) :
        [row(`GrowthSpree's questions ${tag("Baseline only")}`, "About 40 questions from GrowthSpree. Not added yet: needs their list (due 16 Dec) added to our Ahrefs checks, then 4 weeks of checks before any count shows.", notYet("Not added yet"), "", "")]),
    ],
    sources: `Sources: AI answers from Ahrefs Brand Radar, which asks each question once a day on ChatGPT and Google AI Mode (${awDates(ans.first_check, ans.last_check)} 2026). ${esc(ans.revised_note || "")} Mentions from the ChatGPT Business Hub; visits from Google Analytics, to ${dayYear(gaLast)}.` }));

  // ---- Goal 4: Media coverage builds awareness. A month still running is compared with the same days of the month before.
  const placed = prRows(pr, { by_link: {} }, { by_domain: {}, by_link: {} }).filter(prPlacement);
  const prIn = (a, b) => placed.filter((r) => r.date >= a && r.date <= b).length;
  const prMonths = []; for (let m = "2026-07-01"; m <= pr.checked; m = addMonths(m, 1)) prMonths.push(m);
  const prNow = prMonths[prMonths.length - 1], partialNow = monthEnd(prNow) > pr.checked, nDays = Math.round((toDate(pr.checked) - toDate(prNow)) / 864e5);
  const span = (m) => [m, partialNow ? addDays(m, nDays) : monthEnd(m)];
  const prCur = prIn(...span(prNow)), prevM = addMonths(prNow, -1), prPrev = prIn(...span(prevM));
  const before = prMonths.slice(0, -1), sameSpan = before.map((m) => prIn(...span(m))), sMin = Math.min(...sameSpan), sMax = Math.max(...sameSpan);
  const tooFew = prCur < 5 || prPrev < 5;   // under 5 pieces a change means little (Purav, 15 Dec 2026)
  const prCls = tooFew ? "flat" : prCur > sMax ? "good" : prCur < sMin ? "bad" : "flat";
  const toReview = pr.items.filter((x) => x.status === "To review" && x.date >= prNow && x.date <= pr.checked && PR_PLACED.includes(x.type));
  const toReviewN = new Set(toReview.map((x) => (x.type === "Press release" ? prWords(x.title) : x.link))).size;   // a release once
  const fullMonths = prMonths.filter((m) => monthEnd(m) <= pr.checked), prFullCounts = fullMonths.map((m) => prIn(m, monthEnd(m)));
  const spanLabel = (m) => awDates(...span(m));
  out.push(goalHtml({ n: 4, title: "Media coverage builds awareness", owner: "To be agreed",
    short: "<strong>Short-term goal:</strong> to be agreed.",
    tiles: [tile({ label: "PR coverage", what: "Articles, bylines and press releases about Opsera in the media; a press release counts once, however many sites ran it.",
      value: prCur, dates: spanLabel(prNow), prev: prPrev, prevDates: spanLabel(prevM), range: { min: sMin, max: sMax }, rangeUnit: `in the same days of each month since ${monthName(prMonths[0])}`,
      tooFew, sameDays: `same days in ${monthName(prevM).slice(0, 3)}`, noRange: "Too few to compare: a change means little when either count is under 5.",
      note: partialNow ? `${monthName(prNow)} isn't over, so both months count the same days.${tooFew ? " Too few to compare: a change means little when either count is under 5." : ""}` : "" })],
    meaning: `${num(prCur)} ${prCur === 1 ? "piece" : "pieces"} so far this month, from ${num(prPrev)} in the same days in ${monthName(prevM).slice(0, 3)}${tooFew ? "; too few to compare" : ""}.`,
    rows: [
      row("PR coverage pieces, by month", "Articles, bylines and press releases about Opsera; a press release counts once. Briefings, passing mentions and pieces waiting for review are left out.",
        num(prIn(fullMonths[fullMonths.length - 1], monthEnd(fullMonths[fullMonths.length - 1]))), month(fullMonths[fullMonths.length - 1].slice(0, 7)),
        fullMonths.slice(-4, -1).map((m) => `${monthName(m)}: ${num(prIn(m, monthEnd(m)))}`).join("<br>"), notYet("Counted by month")),
      ...(partialNow ? [row(`PR coverage pieces, ${monthName(prNow)} so far`, "The same pieces, for the days of this month so far.", num(prCur), spanLabel(prNow), `${spanLabel(prevM)}: ${num(prPrev)}`, `${num(sMin)} to ${num(sMax)} (the same days of each month since ${monthName(prMonths[0])})`)] : []),
    ],
    sources: `Source: the PR tab's list, checked ${dayYear(pr.checked)}. Coverage before July is only bylines, interviews and podcasts by Opsera people, so months start in July.` }));

  // ---- End result: demo requests (Monday to Sunday)
  const dw = awWeeks(demo.exported, 13), dn = (w, k) => sum(demo.daily.filter((r) => r.date >= w.from && r.date <= w.to), k);
  const dTot = (w) => dn(w, (r) => r.qualified + r.open + r.contact + r.not_now + r.disqualified), dL = dw[dw.length - 1], dB = dw[dw.length - 2], dv = dw.map(dTot), dR = awNormal(dv);
  out.push(goalHtml({ n: 0, title: "End result: demo requests", owner: "Purav and Nassir",
    short: "<strong>Short-term goal:</strong> none, because demo requests swing too much from week to week.",
    tiles: [tile({ label: "Demo requests", what: "People who asked for a demo, as Salesforce records them.", value: dTot(dL), dates: awDates(dL.from, dL.to),
      prev: dTot(dB), prevDates: awDates(dB.from, dB.to), vals: dv, sub: "", note: `Of these, sales rated ${num(dn(dL, "x1"))} sales-ready and ${num(dn(dL, "disqualified"))} disqualified.` })],
    meaning: `${num(dTot(dL))} demo ${dTot(dL) === 1 ? "request" : "requests"} last week, against ${num(dTot(dB))} the week before; that's ${was("Demo requests")} for us.`,
    rows: [row("Demo requests, by week", "People who asked for a demo, Monday to Sunday, with how sales marked them.", `${num(dTot(dL))}<span class="mom">${num(dn(dL, "x1"))} sales-ready, ${num(dn(dL, "disqualified"))} disqualified</span>`,
      awDates(dL.from, dL.to), `${awDates(dB.from, dB.to)}: ${num(dTot(dB))}`, awRangeText(dv))],
    sources: `Source: Salesforce campaign DG-Demo Requests, file of ${dayYear(demo.exported)}.` }));

  // ---- Being checked: direct visits, closed
  const v = full(d.visits), vN = v[v.length - 1], vP = v[v.length - 2], dk = d.direct_weeks, dkL = dk[dk.length - 1], dkB = dk[dk.length - 2];
  const sep = d.visits.find((r) => r.month === "2026-09"), oct = d.visits.find((r) => r.month === "2026-10");
  const dirAll = (r) => r.direct.us + r.direct.india + r.direct.rest;
  out.push(`<details class="panel aw-checking"><summary><h3>Being checked: direct visits</h3></summary>
    <p class="aw-meaning">Direct visits are visits where Google Analytics can't tell where the person came from, such as a typed address or a bookmark. US direct visits nearly tripled in October (${num(sep.direct.us)} in September, ${num(oct.direct.us)} in October). We don't know why yet, and they haven't been checked for robots, so direct visits stay out of the goals until they are.</p>
    ${table([
      row("Direct visits, by month", `Visits with no known source, robots taken out.`, num(dirAll(vN)), `${mName(vN)} (${mDays(vN)} days)`, monthVs(vP, num(dirAll(vP)))),
      row("Direct visits, by week", "The same visits, Monday to Sunday.", num(dkL.direct), awDates(dkL.from, dkL.to), `${awDates(dkB.from, dkB.to)}: ${num(dkB.direct)}`, awRangeText(dk.map((w) => w.direct))),
      row("US direct visits", "Visits from the US with no known source.", num(vN.direct.us), `${mName(vN)} (${mDays(vN)} days)`, monthVs(vP, num(vP.direct.us))),
    ])}
    <p class="source">Source: Google Analytics, added up day by day. Robots taken out so far: from ${dayYear(d.robots.from)}, visits from ${esc(d.robots.country)} with no known source where the person didn't stay or click (${full(d.visits).filter((r) => r.robots).map((r) => `${mName(r)} ${num(r.robots)}`).join(", ")}).</p></details>`);

  $("awareness-goals").innerHTML = out.join("");
  const gm = d.google_months;
  chart("awareness-google", (th) => ({
    type: "bar", ytitle: "Visits from Google search",
    data: { labels: gm.map((r) => `${MONTHS[+r.month.slice(5) - 1]}${r.to < monthEnd(`${r.month}-01`) ? " so far" : ""}`), datasets: [
      bar("All countries", gm.map((r) => r.all), th.s[0]),
      bar("US", gm.map((r) => r.us), th.s[1]),
      { ...line(`Best month, ${month(d.google_peak.month)}`, gm.map(() => d.google_peak.visits), th.muted), type: "line", borderDash: [5, 4], borderWidth: 1.5 },
    ] },
  }));
}

// What visitors do (Purav, 22 Dec 2026). data/visitors.json (Google Analytics and Search Console, scripts/fetch_visitors.py),
// data/visitor_paths.json (HubSpot, scripts/fetch_visitor_paths.py), data/wistia.json (Wistia, by hand), data/clarity.json.
// Counts only: company and person names never reach this page.
let visitorsLoad = null;
function openVisitors() {
  if (!visitorsLoad) visitorsLoad = Promise.all(["visitors.json", "visitor_paths.json", "wistia.json", "clarity.json", "analytics.json", "ai_answers.json"]
    .map((f) => load(f).catch(() => null))).then(renderVisitors)
    .catch((err) => { $("vd-status").textContent = `Couldn't load What visitors do: ${err.message}`; });
}
function renderVisitors([v, hp, wi, cl, ga, ai]) {
  if (!v) { $("vd-status").textContent = "No data yet."; return; }
  $("vd-status").hidden = true;
  const last = lastFullDayPacific(ga.end_date, ga.pulled_at);
  const inP = (d, w) => w && d >= w.start && d <= w.end;
  const sumRows = (rows, i, w, keep = () => true) => rows.reduce((t, r) => (inP(r[0], w) && keep(r) ? t + r[i] : t), 0);
  const prevCell = (cur, prev) => `${num(prev)}${cmpDelta(cur, prev).replace(/<\/?div[^>]*>/g, " ")}`;
  const median = (xs) => { const s = xs.filter((x) => x != null).sort((a, b) => a - b); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const fill = () => {
    const p = periodsFor(periodMode, v.start_date, last);
    if (!p.cur) return;
    const c = p.cur, pr = p.prev, cn = range(c.start, c.end), pn = pr ? p.prevName : "";
    const src = (s) => `Source: ${s}. ${cn}${pr ? `, against ${range(pr.start, pr.end)}` : ""}. Pulled ${dayYear(v.pulled_at.slice(0, 10))}.`;

    // Steps to a demo: Google's funnel report for these exact dates (it can't be added up from days)
    const f = v.funnels[`${c.start}|${c.end}`], fp = pr ? v.funnels[`${pr.start}|${pr.end}`] : null;
    $("vd-funnel-sub").textContent = `People who saw the homepage, then a product page, then /demo, then sent the demo form, ${cn}`;
    if (!f) $("vd-funnel").innerHTML = `<p class="muted">Not counted for these dates yet. The next update adds them.</p>`;
    else $("vd-funnel").innerHTML = `<div class="table-wrap"><table><thead><tr><th scope="col">Step</th><th class="num" scope="col">People</th><th class="num" scope="col">Went on to the next step</th><th class="num" scope="col">${pr ? esc(pn) : "Before"}</th></tr></thead><tbody>${
      v.funnel_steps.map((s, i) => `<tr><td>${esc(s)}</td><td class="num">${num(f[i])}</td><td class="num">${i < f.length - 1 && f[i] ? pct((f[i + 1] / f[i]) * 100, 1) : ""}</td><td class="num">${fp ? prevCell(f[i], fp[i]) : "-"}</td></tr>`).join("")}</tbody></table></div>`;
    const drops = f ? f.slice(0, -1).map((x, i) => ({ i, lost: x ? 1 - f[i + 1] / x : 0 })) : [];
    const big = drops.sort((a, b) => b.lost - a.lost)[0];
    $("vd-funnel-note").textContent = (big ? `Biggest drop-off: ${v.funnel_steps[big.i]} to ${v.funnel_steps[big.i + 1]}, ${pct(big.lost * 100, 0)} don't go on. ` : "") +
      "Google Analytics' data feed has no exit pages, so top exit pages aren't shown. People who skip a step (straight to /demo from an ad) aren't in these counts. Visits from email links are left out, because most are link checkers, not people.";
    $("vd-funnel-source").textContent = src("Google Analytics funnel report, opsera.ai");

    // Demo form
    const dsum = (k, w) => (w ? v.demo_form.filter((r) => inP(r.date, w)).reduce((t, r) => t + r[k], 0) : null);
    const dvis = (w) => (w ? ga.journey.filter((r) => r.channel === "all" && inP(r.date, w)).reduce((t, r) => t + r.demo_page, 0) : null);   // the Customer journey tab's "Saw the demo page"
    const dv = dsum("views", c), ds = dsum("sends", c), dk = dsum("clicks", c);
    $("vd-demo-cards").innerHTML = card("/demo page views", num(dv), `In ${num(dvis(c))} visits, as on Customer journey. ${pr ? `${pn}: ${num(dsum("views", pr))}, in ${num(dvis(pr))} visits` : p.none}`, cmpDelta(dv, dsum("views", pr))) +
      card("Demo form sends", num(ds), pr ? `${pn}: ${num(dsum("sends", pr))}` : p.none, cmpDelta(ds, dsum("sends", pr))) +
      card("Sends per 100 views", dv ? (ds / dv * 100).toFixed(1) : "-", pr && dsum("views", pr) ? `${pn}: ${(dsum("sends", pr) / dsum("views", pr) * 100).toFixed(1)}` : "") +
      card("\"Book a demo\" clicks without a send", num(Math.max(dk - ds, 0)), `${num(dk)} clicks, ${num(ds)} sends`);
    $("vd-demo-note").textContent = "Demo form sends are the Tag Manager demo conversion. They include internal tests, so they can be above HubSpot's demo requests. Page views on this tab leave out email robots, the same rule as the Website visits tab.";
    $("vd-demo-source").textContent = src("Google Analytics, opsera.ai");

    // HubSpot: path to a demo request, channels, earlier forms
    const reqs = (w) => (hp && w ? hp.requests.filter((r) => inP(r.date, w)) : []);
    const rc = reqs(c), rp = reqs(pr);
    if (hp) {
      const mv = median(rc.map((r) => r.visits)), md = median(rc.map((r) => r.days));
      $("vd-path-cards").innerHTML = card("Demo requests", num(rc.length), pr ? `${pn}: ${num(rp.length)}` : p.none, cmpDelta(rc.length, rp.length)) +
        card("Median visits before asking", mv == null ? "-" : num(mv), pr ? `${pn}: ${median(rp.map((r) => r.visits)) ?? "-"}` : "") +
        card("Median days from first visit", md == null ? "-" : num(md), pr ? `${pn}: ${median(rp.map((r) => r.days)) ?? "-"}` : "");
      $("vd-path-note").textContent = "Visits are each person's total in HubSpot so far, so they can grow after the request. HubSpot keeps only the first and last page per person, so the pages seen in between aren't shown.";
      $("vd-path-source").textContent = `Source: HubSpot, people added to the DG-Demo Requests campaign, internal tests left out. ${cn}. Pulled ${dayYear(hp.pulled_at.slice(0, 10))}.`;
      const by = {};
      [[rc, "cur"], [rp, "prev"]].forEach(([rows, k]) => rows.forEach((r) => { const b = by[r.source] || (by[r.source] = { source: r.source, cur: 0, prev: 0, met: 0 }); b[k] += 1; if (k === "cur" && r.meeting) b.met += 1; }));
      table($("vd-channels"), { rows: Object.values(by), sortKey: "cur", columns: [
        { key: "source", label: "Original source" }, { key: "cur", label: "Demo requests", num: true, fmt: num },
        { key: "met", label: "Meetings held after", num: true, fmt: num }, { key: "prev", label: pr ? pn : "Before", num: true, fmt: num } ] });
      if (!pr) Object.values(by).forEach((b) => { b.prev = null; });
      $("vd-channels-note").innerHTML = `Deals by channel come from Salesforce on the <a href="#pipeline">Pipeline tab</a>; they're a different source, so they're not added to this table. Some sales meetings aren't in HubSpot, so meetings can be low.`;
      $("vd-channels-source").textContent = `Source: HubSpot, each requester's original source and meetings. ${cn}. Pulled ${dayYear(hp.pulled_at.slice(0, 10))}.`;
    } else ["vd-path-cards", "vd-channels"].forEach((id) => { $(id).innerHTML = `<p class="muted">HubSpot numbers arrive with the next update.</p>`; });

    // Asset downloads: every gated-asset form send in HubSpot's form history, internal and test contacts out (Purav, 22 Dec 2026)
    const fs = hp?.form_sends || [];
    const ac = {};
    fs.filter((r) => r[3]).forEach((r) => { const a = ac[r[3]] || (ac[r[3]] = { asset: r[3], cur: 0, prev: pr ? 0 : null, all: 0 });
      a.all += r[2]; if (inP(r[0], c)) a.cur += r[2]; if (pr && inP(r[0], pr)) a.prev += r[2]; });
    table($("vd-assets"), { rows: Object.values(ac), sortKey: "cur", columns: [
      { key: "asset", label: "Asset" }, { key: "cur", label: "Downloads", num: true, fmt: num }, { key: "prev", label: pr ? pn : "Before", num: true, fmt: num },
      { key: "all", label: hp ? `Since ${dayYear(hp.start_date)}` : "Since 1 Oct", num: true, fmt: num } ] });
    const ledAll = hp ? hp.requests.filter((r) => r.downloads?.length) : [];
    $("vd-assets-note").textContent = `A download is a gated-asset form send. Every send counts, not only each person's latest form. Offers and event forms (the Gartner Symposium modernization offer, roundtables) aren't assets. Led to a demo: ${hp ? `${num(ledAll.length)} of ${num(hp.requests.length)} demo requests since ${dayYear(hp.start_date)} came from someone who had downloaded an asset first, the same day included${ledAll.length ? ` (${ledAll.map((r) => `${day(r.date)}: ${r.downloads.join(", ")}`).join("; ")})` : ""}` : "comes with the next update"}.`;
    $("vd-assets-source").textContent = hp ? `Source: ${hp.form_sends_rule} ${cn}. Pulled ${dayYear(hp.pulled_at.slice(0, 10))}.` : "";

    // Downloads and offer claims matched to results by person and company (Purav, 22 Dec 2026). Counts only.
    if (hp?.matches) {
      const mt = {};
      hp.matches.filter((r) => inP(r.date, c)).forEach((r) => {
        const k = `${r.kind}|${r.title}`, x = mt[k] || (mt[k] = { kind: r.kind, title: r.title, n: 0, contacted: 0, meeting: 0, deal: 0, open: 0, demo: 0 });
        x.n += 1; x.contacted += r.contacted; x.meeting += r.meeting; x.deal += r.deal; x.open += r.open_deal; x.demo += r.demo; });
      const list = Object.values(mt).sort((a, b) => (a.kind === b.kind ? b.n - a.n : a.kind === "asset" ? -1 : 1));
      const tot = (k, kind) => list.filter((x) => x.kind === kind).reduce((s, x) => s + x[k], 0);
      ["asset", "offer"].forEach((kind) => { if (list.some((x) => x.kind === kind)) list.splice(kind === "asset" ? list.filter((x) => x.kind === "asset").length : list.length, 0,
        { kind, title: kind === "asset" ? "All asset downloads" : "All offer claims", total: true, n: tot("n", kind), contacted: tot("contacted", kind), meeting: tot("meeting", kind), deal: tot("deal", kind), open: tot("open", kind), demo: tot("demo", kind) }); });
      $("vd-match-sub").textContent = `Downloads and offer claims sent ${cn}, and what followed for the person or their company`;
      $("vd-match").innerHTML = list.length ? `<div class="table-wrap"><table><thead><tr><th scope="col">Asset or offer</th><th class="num" scope="col">Sent</th><th class="num" scope="col">Contacted by sales</th><th class="num" scope="col">Meeting held</th><th class="num" scope="col">Company has a deal</th><th class="num" scope="col">Demo request</th></tr></thead><tbody>${
        list.map((x) => `<tr${x.total ? ' class="total"' : ""}><td>${x.total ? `<strong>${esc(x.title)}</strong>` : `${esc(x.title)}${x.kind === "offer" ? ' <span class="muted">(offer claim, not a download)</span>' : ""}`}</td><td class="num">${num(x.n)}</td><td class="num">${num(x.contacted)}</td><td class="num">${num(x.meeting)}</td><td class="num">${num(x.deal)}${x.open ? ` <span class="muted">(${num(x.open)} open)</span>` : ""}</td><td class="num">${num(x.demo)}</td></tr>`).join("")}</tbody></table></div>`
        : `<p class="muted">No downloads or offer claims in these dates.</p>`;
      $("vd-match-note").textContent = "Each send counts once, matched by the person or anyone at their company. Contacted counts only when it came after the send, and a meeting only when it was both booked and held after the send (HubSpot's meeting records, not cancelled), so calls already on the calendar don't count; a deal and a demo request count at any time. The steps don't have to happen in order, so a later column can be higher. Sales activity logged only in Salesforce isn't in HubSpot, so contacted can be low. The executive roundtable is an event sign-up, so it's left out.";
      $("vd-match-source").textContent = `Source: HubSpot form history, contacts, companies, deals and DG-Demo Requests, internal tests left out. ${cn}. Pulled ${dayYear(hp.pulled_at.slice(0, 10))}.`;
    }

    // Top call-to-action buttons (cta_click), not menu or nav links
    const ct = {};
    (v.ctas || []).forEach((r) => { const k = `${r[2]}|${r[1]}`; const x = ct[k] || (ct[k] = { text: r[2], page: r[1], to: r[3], cur: 0, prev: pr ? 0 : null });
      if (inP(r[0], c)) x.cur += r[4]; if (pr && inP(r[0], pr)) x.prev += r[4]; });
    // Top 10 clicks
    const views = {};
    v.views.forEach((r) => { if (inP(r[0], c)) views[r[1]] = (views[r[1]] || 0) + r[2]; });
    const cc = {};
    v.clicks.forEach((r) => { const k = `${r[2]}|${r[3]}`; const x = cc[k] || (cc[k] = { text: r[2], to: r[3], cur: 0, prev: 0, pages: {} });
      if (inP(r[0], c)) { x.cur += r[4]; x.pages[r[1]] = (x.pages[r[1]] || 0) + r[4]; } if (pr && inP(r[0], pr)) x.prev += r[4]; else if (!pr) x.prev = null; });
    const top = Object.values(cc).filter((x) => x.cur).sort((a, b) => b.cur - a.cur).slice(0, 10).map((x) => {
      const pg = Object.entries(x.pages).sort((a, b) => b[1] - a[1])[0][0];
      return { ...x, page: pg, per100: views[pg] ? (x.pages[pg] / views[pg]) * 100 : null };
    });
    table($("vd-clicks"), { rows: top, sortKey: "cur", pageSize: 10, columns: [
      { key: "text", label: "Button or link", fmt: (t, r) => `${esc(t)}<br><span class="muted">${esc(r.to.replace(/^https:\/\/(www\.)?opsera\.ai/, ""))}</span>` },
      { key: "page", label: "Most clicked on", fmt: opseraLink }, { key: "cur", label: "Clicks", num: true, fmt: num },
      { key: "per100", label: "Per 100 views", num: true, fmt: (x) => (x == null ? "-" : x.toFixed(1)) }, { key: "prev", label: pr ? pn : "Before", num: true, fmt: num } ] });
    $("vd-clicks-source").textContent = src("Google Analytics link and button clicks (click_all_links), opsera.ai");
    table($("vd-ctas"), { rows: Object.values(ct).filter((x) => x.cur).sort((a, b) => b.cur - a.cur).slice(0, 10), sortKey: "cur", pageSize: 10, columns: [
      { key: "text", label: "Button", fmt: (x, r) => `${esc(x)}<br><span class="muted">${esc((r.to || "").replace(/^https:\/\/(www\.)?opsera\.ai/, ""))}</span>` },
      { key: "page", label: "On page", fmt: opseraLink }, { key: "cur", label: "Clicks", num: true, fmt: num },
      { key: "per100", label: "Per 100 views", num: true, fmt: (x, r) => (views[r.page] ? ((r.cur / views[r.page]) * 100).toFixed(1) : "-") },
      { key: "prev", label: pr ? pn : "Before", num: true, fmt: num } ] });
    $("vd-ctas-source").textContent = src("Google Analytics call-to-action clicks (cta_click, from 30 Oct 2026), opsera.ai");

    // High-intent pages
    const groups = [["demo", "/demo", /^\/demo\/?$/], ["pricing", "/pricing", /^\/pricing\/?$/], ["comparison", "Comparison and alternatives pages, blogs included", /(-vs-|\/vs-|alternative|compar)/], ["salesforce", "Salesforce pages", /salesforce/]];
    const vsum = (rx, w) => v.views.reduce((t, r) => (inP(r[0], w) && rx.test(r[1]) ? t + r[2] : t), 0);
    const ifc = v.intent_forms[`${c.start}|${c.end}`] || {};
    table($("vd-intent"), { rows: groups.map(([k, label, rx]) => ({ label, cur: vsum(rx, c), prev: pr ? vsum(rx, pr) : null, people: ifc[k]?.[0] ?? null, forms: ifc[k] ? ifc[k][1] ?? 0 : null })), sortKey: "cur", columns: [
      { key: "label", label: "Pages" }, { key: "cur", label: "Views", num: true, fmt: num }, { key: "prev", label: pr ? pn : "Before", num: true, fmt: num },
      { key: "people", label: "People", num: true, fmt: num }, { key: "forms", label: "Then sent a form", num: true, fmt: num } ] });
    $("vd-intent-note").textContent = "Views leave out email robots. People and Then sent a form leave out every visit from an email link. Then sent a form: people who saw these pages and sent any HubSpot form after, in the same dates (Google's funnel report).";
    $("vd-intent-source").textContent = src("Google Analytics, opsera.ai");

    // Customer sign-ins (Google Analytics). The Warmly company counts were removed (Purav, 22 Dec 2026).
    const so = (w) => (w ? v.customers.filter((r) => inP(r.date, w)).reduce((t, r) => t + r.visits, 0) : null);
    $("vd-cust-cards").innerHTML = card("Visits with a Sign in click", num(so(c)), pr ? `${pn}: ${num(so(pr))}` : p.none, cmpDelta(so(c), so(pr)));
    $("vd-cust-note").textContent = "Customer logins happen on forge.opsera.ai, which this Google Analytics doesn't see, so Sign in clicks on opsera.ai stand in for customer visits.";
    $("vd-cust-source").textContent = src("Google Analytics, opsera.ai");

    // Rage and dead clicks on key pages
    if (cl?.days?.length) {
      const days = cl.days.filter((x) => inP(x.date, c));
      const keys = [...CLARITY_FOCUS, ["/demo", "Demo"], ["/pricing", "Pricing"]];
      const by = {};
      days.forEach((x) => x.pages.forEach((r) => { const g = by[r.page] || (by[r.page] = { s: 0, rage: 0, dead: 0 }); g.s += r.sessions; g.rage += r.rage_clicks; g.dead += r.dead_clicks; }));
      table($("vd-rage"), { rows: keys.map(([page, name]) => ({ page, name, ...(by[page] || { s: 0, rage: 0, dead: 0 }) })), sortKey: "dead", columns: [
        { key: "name", label: "Page" }, { key: "s", label: "Clarity sessions", num: true, fmt: num }, { key: "rage", label: "Rage clicks", num: true, fmt: num },
        { key: "dead", label: "Dead clicks", num: true, fmt: num },
        { key: "page", label: "Heat map", sort: false, fmt: (pg, r) => (r.s && days.length ? `<a href="${clarityHeatmap(pg, days)}" target="_blank" rel="noopener">Open in Clarity</a>` : "") } ] });
      $("vd-rage-source").textContent = `Source: Microsoft Clarity, daily pulls dated ${cn}.`;
    }

    // Buying-stage searches
    const kinds = ["pricing or cost", "alternatives", "comparisons", "competitor names"];
    const bs = (k, w, i) => v.buying_searches.reduce((t, r) => (inP(r[0], w) && r[1] === k ? t + r[i] : t), 0);
    table($("vd-searches"), { rows: kinds.map((k) => ({ k, clicks: bs(k, c, 2), shown: bs(k, c, 3), pclicks: pr ? bs(k, pr, 2) : null })), sortKey: "shown", columns: [
      { key: "k", label: "Searches with" }, { key: "clicks", label: "Clicks", num: true, fmt: num }, { key: "shown", label: "Times shown", num: true, fmt: num },
      { key: "pclicks", label: pr ? `Clicks, ${pn}` : "Before", num: true, fmt: num } ] });
    const mon = c.end.slice(0, 7), topq = (v.buying_searches_top[mon] || []).slice(0, 10);
    $("vd-searches-top").innerHTML = topq.length ? `<p class="sub">Top buying-stage searches, ${monthName(c.end + "")} ${c.end.slice(0, 4)}: ${topq.map((q) => `${esc(q[0])} (${num(q[1])} click${q[1] === 1 ? "" : "s"})`).join(", ")}</p>` : "";
    const lo = (v.buying_searches_left_out || []).reduce((t, r) => (inP(r[0], c) ? t + r[1] : t), 0);
    $("vd-searches-note").textContent = `${v.buying_search_rule}. Machine-made searches are left out, like "evaluate flosum on devops tools": 5 or more words, or with operators such as quotes, and never clicked. They were shown ${num(lo)} times in these dates. Search Console's final numbers lag about 2 days.`;
    $("vd-searches-source").textContent = src("Google Search Console, opsera.ai");

    // Video watch rate (totals)
    if (wi) {
      table($("vd-video"), { rows: wi.videos, sortKey: "added", columns: [
        { key: "name", label: "Video" }, { key: "added", label: "Added", fmt: dayYear }, { key: "visitors", label: "Visitors", num: true, fmt: num },
        { key: "plays", label: "Plays", num: true, fmt: num }, { key: "play_rate_pct", label: "Play rate", num: true, fmt: (x) => (x == null ? "-" : pct(x, 0)) },
        { key: "avg_watched_pct", label: "Average watched", num: true, fmt: (x) => (x == null ? "-" : pct(x, 0)) } ] });
      $("vd-video-source").textContent = `Source: ${wi.source}.`;
    }

    // Links: events, AI landing pages, AI share of voice, share of search
    const evb = hp ? hp.requests.filter((r) => inP(r.date, c) && r.assets.some((a) => /event|happy hour|dinner|webinar|summit|symposium|reinvent|dreamforce/i.test(a))).length : null;
    $("vd-links").innerHTML = [
      `<li>Webinars and events: sign-ups, attendance and meetings per event are on the <a href="#events">Events tab</a>. Demo requests ${cn} whose person had signed up for an event first: ${evb == null ? "-" : num(evb)}.</li>`,
      `<li>AI landing pages: visits from AI assistants and the AI fact pages are on the <a href="#aeo">AEO tab</a>.</li>`,
      `<li>AI share of voice: the AI answer checks on the <a href="#aeo">AEO tab</a>${ai ? `, last checked ${dayYear(ai.last_check)}; it updates when Ahrefs runs its checks again` : ""}.</li>`,
      `<li>Share of search against blitzy, faros, augment code and 8090 is on the <a href="#awareness">Awareness tab</a>.</li>`].join("");
    $("vd-links-source").textContent = "Each tab carries its own source and date.";
  };
  fill(); monthlyTabs.push(fill);
}

// Two sources side by side on the Leads tab (Purav, 22 Dec 2026): Google Analytics demo form sends and HubSpot DG-Demo Requests, by week.
function renderTwoSources(dc) {
  load("visitors.json").then((v) => {
    if (!dc || !v) { $("leads-two-panel").hidden = true; return; }
    const ga = {}, hs = {};
    v.demo_form.forEach((r) => { ga[r.date] = r.sends; });
    dc.daily.forEach((r) => { hs[r.date] = r.requests; });
    const end = dc.end_date < v.end_date ? dc.end_date : v.end_date;
    const lastSun = toDate(end).getUTCDay() === 0 ? end : addDays(end, -toDate(end).getUTCDay());
    const rows = [];
    for (let s = lastSun, i = 0; i < 4; i++, s = addDays(s, -7)) {
      const days = [...Array(7)].map((_, k) => addDays(s, -k));
      const g = days.reduce((t, d) => t + (ga[d] || 0), 0), h = days.reduce((t, d) => t + (hs[d] || 0), 0);
      rows.push({ week: `${day(addDays(s, -6))} to ${day(s)}`, ga: g, hs: h, gap: g - h });
    }
    $("leads-two").innerHTML = `<div class="table-wrap"><table><thead><tr><th scope="col">Week</th><th class="num" scope="col">Google Analytics form sends</th><th class="num" scope="col">HubSpot demo requests</th><th class="num" scope="col">Gap</th></tr></thead><tbody>${
      rows.slice(0, 4).map((r) => `<tr><td>${r.week}</td><td class="num">${num(r.ga)}</td><td class="num">${num(r.hs)}</td><td class="num">${r.gap > 0 ? "+" : ""}${r.gap}${Math.abs(r.gap) >= 3 ? " <span class=\"muted\">(3 or more)</span>" : ""}</td></tr>`).join("")}</tbody></table></div>`;
    $("leads-two-source").textContent = `Source: Google Analytics demo form sends (hs_demo_request) and HubSpot DG-Demo Requests, Monday to Sunday weeks to ${dayYear(lastSun)}. A gap of 3 or more is marked, the same rule as the daily DM.`;
  }).catch(() => { $("leads-two-panel").hidden = true; });
}

// Share of search on the Awareness tab (Purav, 22 Dec 2026): Ahrefs' monthly US search volume estimates, from Jul 2026.
function renderShareOfSearch() {
  load("share_of_search.json").then((s) => {
    const names = s.order || Object.keys(s.volumes);   // JavaScript puts number-like keys ("8090") first, so the file sets the order
    const rows = s.months.map((m, i) => { const r = { month: m }; let t = 0; names.forEach((n) => { r[n] = s.volumes[n][i]; t += r[n]; }); r.share = t ? (r.opsera / t) * 100 : null; return r; });
    $("aw-sos").innerHTML = `<div class="table-wrap"><table><thead><tr><th scope="col">Month</th>${names.map((n) => `<th class="num" scope="col">${esc(n)}</th>`).join("")}<th class="num" scope="col">Opsera's share</th></tr></thead><tbody>${
      rows.map((r) => `<tr><td>${monthName(r.month + "-01")} ${r.month.slice(0, 4)}</td>${names.map((n) => `<td class="num">${num(r[n])}</td>`).join("")}<td class="num">${pct(r.share, 0)}</td></tr>`).join("")}</tbody></table></div>`;
    $("aw-sos-note").textContent = `Opsera's share is searches for "opsera" out of searches for all 5 names in the month. ${s.note}`;
    $("aw-sos-source").textContent = `Source: ${s.source}.`;
  }).catch(() => { $("aw-sos-panel").hidden = true; });
}
