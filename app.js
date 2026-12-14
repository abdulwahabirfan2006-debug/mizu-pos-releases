"use strict";
// The publishable key is made to be public; row level security decides what a signed-in user can read.
const SERVER = "https://vmaaemnrctlvacqhustc.supabase.co", KEY = "sb_publishable_QwoIbjLGRaIvdcf8amnuig_nqgPD9j3";
const VERSION = 5;
const $ = id => document.getElementById(id);
const demo = location.hostname === "localhost" && location.search === "?demo";
let session = JSON.parse(localStorage.getItem("mizu-session") || "null"), report = null, commands = [], planInfo = null;
let page = "today", view = "Sales", range = "Today", heatBills = false, staffTab = "Attendance", span = "Day", settingTab = "Owner Sections", dot = 6;
// What the Staff screens are looking at; it survives a redraw.
const pick = { person: "", day: "", planDay: "", from: "", to: "", score: "", task: "", drafts: {}, notes: {} };

async function call(path, options = {}, retried) {
  const headers = { apikey: KEY, "Content-Type": "application/json" };
  if (session) headers.Authorization = "Bearer " + session.access_token;
  const response = await fetch(SERVER + path, { ...options, headers });
  const body = await response.json().catch(() => null);
  if (response.status === 401 && session && !retried && !path.startsWith("/auth/")) {
    const old = session; session = null;
    keep(await call("/auth/v1/token?grant_type=refresh_token", { method: "POST", body: JSON.stringify({ refresh_token: old.refresh_token }) }));
    return call(path, options, true);
  }
  if (!response.ok) throw Object.assign(new Error((body && (body.error_description || body.msg || body.message)) || "Request failed"), { status: response.status });
  return body;
}

function keep(next) {
  session = next && { access_token: next.access_token, refresh_token: next.refresh_token, email: next.user.email };
  if (session) localStorage.setItem("mizu-session", JSON.stringify(session));
  else localStorage.removeItem("mizu-session");
}

async function fetchAll() {
  const rows = await call("/rest/v1/mizu_reports?select=client_id,data,updated_at&order=updated_at.desc&limit=1");
  let list = [];
  // The command table arrives with server step 09; reports work without it.
  try { list = await call("/rest/v1/mizu_commands?select=id,kind,data,done_at,result,created_at&order=created_at.desc&limit=100"); } catch {}
  return { next: rows[0] || null, list };
}

async function load() {
  $("updated").textContent = "Loading…";
  try {
    if (demo) report = demoReport();
    else { const { next, list } = await fetchAll(); report = next; commands = list.reverse(); }
    show();
  } catch (error) {
    if (!session) return signedOut("Please sign in again.");
    $("updated").textContent = "Could not load: " + error.message;
  }
}

const money = n => "PKR " + Number(n || 0).toLocaleString("en-PK", { maximumFractionDigits: 0 });
function el(tag, text, cls) { const node = document.createElement(tag); if (text !== undefined) node.textContent = text; if (cls) node.className = cls; return node; }
function put(tag, cls, ...children) { const node = el(tag, undefined, cls); node.append(...children); return node; }
function button(text, onclick, cls) { const node = el("button", text, cls); node.type = "button"; node.onclick = onclick; return node; }
function select(label, options, value, onchange) {
  const node = el("select"); node.setAttribute("aria-label", label);
  node.append(...options.map(([v, t]) => { const o = el("option", t); o.value = v; return o; }));
  node.value = value; node.onchange = () => onchange(node.value);
  return node;
}
function input(type, value, onchange, label) {
  const node = el("input"); node.type = type; node.value = value; node.onchange = () => onchange(node.value);
  if (label) node.setAttribute("aria-label", label);
  return node;
}
const field = (name, control) => put("label", "", name, control);
const sum = (rows, key) => rows.reduce((total, r) => total + Number((r && r[key]) || 0), 0);
const RANGES = [["Today", "Today"], ["This month", "Month"], ["Last 3 months", "3M"], ["Last 6 months", "6M"], ["1 Year", "1Y"], ["5 Years", "5Y"]];
const REASONS = ["Not in stock", "Price is high", "Not interested"], FACES = [["😞", "Sad"], ["😐", "Normal"], ["🙂", "Happy"], ["🤩", "Excellent"]];
const monthName = (m, style = "short") => new Date(2000, m - 1, 1).toLocaleDateString("en", { month: style });
const two = n => String(n).padStart(2, "0");
// Pakistan has no summer time, so shifting by five hours and reading the UTC parts is exact.
const pkt = at => new Date((at === undefined ? Date.now() : Date.parse(at)) + 18e6).toISOString();
const today = () => pkt().slice(0, 10);
const shift = (day, days) => new Date(Date.parse(day + "T00:00:00Z") + days * 864e5).toISOString().slice(0, 10);
const dayTitle = k => Number(k.slice(8)) + " " + monthName(Number(k.slice(5, 7))) + " " + k.slice(0, 4);
const keyTitle = k => k.length === 10 ? dayTitle(k) : k.length === 7 ? monthName(Number(k.slice(5)), "long") + " " + k.slice(0, 4) : k;
const hourName = h => (h % 12 || 12) + (h < 12 ? "AM" : "PM");
const hourRange = h => hourName(h) + "–" + hourName((h + 1) % 24);
const daysIn = ym => new Date(Number(ym.slice(0, 4)), Number(ym.slice(5)), 0).getDate();
const future = (day, hour) => day + "T" + two(hour) > pkt().slice(0, 13);
const tipped = (node, tip) => { node.dataset.tip = tip; return node; };

function box(name, value, note) { const c = el("div", undefined, "card"); c.append(el("small", name), el("b", value)); if (note) c.append(el("em", note)); return c; }
function table(heads, rows, empty) {
  if (!rows.length) return el("p", empty, "empty");
  const body = put("tbody", "", ...rows.map(cells => cells instanceof Node ? cells : put("tr", "", ...cells.map(c => c instanceof Node ? put("td", "", c) : el("td", String(c))))));
  return put("table", "", put("thead", "", put("tr", "", ...heads.map(h => el("th", h)))), body);
}

/* ---------- graphs ---------- */
const NS = "http://www.w3.org/2000/svg";
function svg(tag, attrs, text) { const node = document.createElementNS(NS, tag); for (const k in attrs) node.setAttribute(k, attrs[k]); if (text !== undefined) node.textContent = text; return node; }
// spec: { labels, tips, series: [[values]], line, theme, future: [bool], money }
function chart(into, spec) {
  const width = into.clientWidth || into.parentElement.clientWidth || 320, height = 190, left = 34, bottom = 30, top = 6;
  const n = spec.labels.length, w = (width - left) / n, plot = height - top - bottom;
  const peak = Math.max(spec.money ? 1 : 4, ...spec.series.flatMap(s => s.filter(v => v != null)));
  const y = v => top + plot - v / peak * plot, x = i => left + w * i + w / 2;
  const short = v => v >= 1e6 ? +(v / 1e6).toFixed(1) + "M" : v >= 1e3 ? +(v / 1e3).toFixed(1) + "k" : String(+v.toFixed(v < 10 && v % 1 ? 1 : 0));
  const root = svg("svg", { class: "plot " + spec.theme, viewBox: "0 0 " + width + " " + height, height });
  for (let i = 0; i <= 4; i++) {
    const at = y(peak * i / 4);
    root.append(svg("line", { class: "rule", x1: left, x2: width, y1: at, y2: at }), svg("text", { x: left - 4, y: at + 3, "text-anchor": "end" }, short(peak * i / 4)));
  }
  (spec.future || []).forEach((later, i) => { if (later) root.append(svg("rect", { class: "later", x: left + w * i + 1, y: top, width: Math.max(1, w - 2), height: plot })); });
  if (spec.line) spec.series.forEach((values, s) => {
    let d = "";
    values.forEach((v, i) => { if (v != null) d += (d && values[i - 1] != null ? "L" : "M") + x(i).toFixed(1) + " " + y(v).toFixed(1); });
    root.append(svg("path", { class: "s" + s, d }));
    values.forEach((v, i) => { if (v != null) root.append(svg("circle", { class: "s" + s, cx: x(i), cy: y(v), r: 2.4 })); });
  });
  else {
    const stack = new Array(n).fill(0);
    spec.series.forEach((values, s) => values.forEach((v, i) => {
      if (!v) return;
      const size = v / peak * plot;
      root.append(svg("rect", { class: "s" + s, x: left + w * i + w * .18, y: y(stack[i]) - size, width: w * .64, height: size, rx: Math.min(3, w * .2) }));
      stack[i] += v;
    }));
  }
  const step = Math.ceil(26 / w);
  spec.labels.forEach((label, i) => {
    const parts = /^(\d+)(AM|PM)$/.exec(label);
    if (parts && w >= 11) root.append(svg("text", { x: x(i), y: height - 16, "text-anchor": "middle" }, parts[1]), svg("text", { x: x(i), y: height - 6, "text-anchor": "middle" }, parts[2]));
    else if (i % step === 0) root.append(svg("text", { x: x(i), y: height - 14, "text-anchor": "middle" }, label));
    root.append(tipped(svg("rect", { class: "hit", x: left + w * i, y: top, width: w, height: plot }), spec.tips[i]));
  });
  into.replaceChildren(root);
}

// A month of days by 24 hours. cell(day, hour) returns { value, tip }.
function heat(into, ym, cell, rgb) {
  const cells = [];
  for (let d = 1; d <= daysIn(ym); d++) for (let h = 0; h < 24; h++) cells.push({ d, h, day: ym + "-" + two(d), ...cell(ym + "-" + two(d), h) });
  const peak = Math.max(1, ...cells.map(c => c.value));
  const nodes = [el("span"), ...Array.from({ length: 24 }, (_, h) => el("span", (h % 12 || 12) + " " + (h < 12 ? "AM" : "PM")))];
  for (const c of cells) {
    if (c.h === 0) nodes.push(el("span", two(c.d) + " " + monthName(Number(ym.slice(5))), "date"));
    const node = tipped(el("i", undefined, future(c.day, c.h) ? "future" : ""), dayTitle(c.day) + " · " + hourRange(c.h) + "\n" + c.tip);
    if (c.value > 0) node.style.background = "rgba(" + rgb + "," + (0.35 + 0.65 * Math.sqrt(c.value / peak)).toFixed(2) + ")";
    nodes.push(node);
  }
  into.replaceChildren(...nodes);
}

/* ---------- analytics ---------- */
const latestDay = () => (report.data.days[0] || {}).k || today();
const chosenMonth = () => $("year").value + "-" + $("month").value;
function hourMap() { return new Map((report.data.hours || []).map(([day, hour, net, count, discount]) => [day + " " + hour, { net, bills: count, discount }])); }
function rowFor(key) {
  const data = report.data;
  if (key.length === 10) return data.days.find(d => d.k === key);
  const months = data.months.filter(m => m.k.startsWith(key));
  return months.length === 1 ? months[0] : Object.fromEntries(["net", "cash", "card", "online", "other", "discount", "bills", "ex", "rt", "rp", "inv", "stock"].map(k => [k, months.some(m => m[k] !== undefined) ? sum(months, k) : undefined]));
}

// The same periods as the PC app, counted back from the chosen month and year. Oldest first.
function buckets() {
  const ym = chosenMonth(), year = Number($("year").value);
  if (range === "Today") return [latestDay()];
  if (range === "This month") return Array.from({ length: daysIn(ym) }, (_, i) => ym + "-" + two(i + 1));
  if (range === "5 Years") return [4, 3, 2, 1, 0].map(n => String(year - n));
  const count = range === "Last 3 months" ? 3 : range === "Last 6 months" ? 6 : 12;
  const first = range === "1 Year" ? Date.UTC(year, 0, 1) : Date.UTC(year, Number($("month").value) - count, 1);
  return Array.from({ length: count }, (_, i) => { const d = new Date(first); d.setUTCMonth(d.getUTCMonth() + i); return d.toISOString().slice(0, 7); });
}
const periodKeys = () => range === "This month" ? [chosenMonth()] : buckets();
const axisLabel = key => key.length === 10 ? String(Number(key.slice(8))) : key.length === 7 ? monthName(Number(key.slice(5))) : key;
const later = key => key > today().slice(0, key.length);

function pickers() {
  const months = report.data.months || [], month = $("month").value, year = $("year").value;
  if (!months.length) return;
  const option = (value, text) => { const o = el("option", text); o.value = value; return o; };
  $("month").replaceChildren(...Array.from({ length: 12 }, (_, i) => option(two(i + 1), monthName(i + 1))));
  const years = [...new Set(months.map(m => m.k.slice(0, 4)))];
  $("year").replaceChildren(...years.map(y => option(y, y)));
  $("month").value = month || months[0].k.slice(5);
  $("year").value = year || months[0].k.slice(0, 4);

  const chosen = $("heatMonth").value, list = [...new Set((report.data.days || []).map(d => d.k.slice(0, 7)))].slice(0, 4);
  $("heatMonth").replaceChildren(...list.map(k => option(k, keyTitle(k))));
  if (list.includes(chosen)) $("heatMonth").value = chosen;

  const invYear = $("invYear").value;
  $("invYear").replaceChildren(...years.map(y => option(y, y)));
  if (years.includes(invYear)) $("invYear").value = invYear;
}

const money3 = row => "Sales: " + money(row && row.net) + "\nActive bills: " + ((row && row.bills) || 0) + "\nDiscounts: " + money(row && row.discount);

function showAnalytics() {
  $("salesView").hidden = view !== "Sales";
  $("investView").hidden = view !== "Investments";
  if (view === "Investments") return showInvest();
  const keys = periodKeys(), rows = keys.map(rowFor), hours = hourMap();
  const has = key => rows.some(r => r && r[key] !== undefined);
  $("heads").replaceChildren(box("Net sales", money(sum(rows, "net"))), box("Active bills", String(sum(rows, "bills"))), box("Discounts given", money(sum(rows, "discount"))));
  $("pays").replaceChildren(...[["Cash", "cash"], ["Card", "card"], ["Online", "online"], ["Unclassified", "other"]].map(([name, key]) => box(name, money(sum(rows, key)))));
  $("services").replaceChildren(box("Stock purchasing", has("stock") ? money(sum(rows, "stock")) : "—", "Investment Register · Stock purchase"),
    ...[["Exchanges", "ex"], ["Returns", "rt"], ["Repairs", "rp"]].map(([name, key]) => box(name, has(key) ? String(sum(rows, key)) : "—", "Records created in range")));

  if (range === "Today") {
    const day = latestDay(), list = Array.from({ length: 24 }, (_, h) => hours.get(day + " " + h));
    $("chartTitle").textContent = "24-hour sales · " + dayTitle(day);
    chart($("periodChart"), {
      theme: "teal", money: true, labels: list.map((_, h) => hourName(h)), series: [list.map(c => c ? c.net : 0)], future: list.map((_, h) => future(day, h)),
      tips: list.map((c, h) => hourRange(h) + "\n" + (c ? money3(c) : future(day, h) ? "Not yet" : "Recorded sales: PKR 0\nNo recorded bills"))
    });
  } else {
    const list = buckets(), found = list.map(rowFor);
    $("chartTitle").textContent = "Sales trend · " + range;
    chart($("periodChart"), {
      theme: "teal", money: true, line: true, labels: list.map(axisLabel), series: [list.map((k, i) => later(k) ? null : found[i] ? found[i].net || 0 : 0)],
      tips: list.map((k, i) => keyTitle(k) + "\n" + (later(k) ? "Not yet" : found[i] ? money3(found[i]) : "No saved detail"))
    });
  }

  const ym = $("heatMonth").value || latestDay().slice(0, 7);
  $("heatTitle").textContent = "Monthly time activity · " + keyTitle(ym);
  for (const b of $("heatKind").children) b.classList.toggle("on", (b.textContent === "Active bills") === heatBills);
  if (!report.data.hours) $("salesHeat").replaceChildren(el("p", "Update MIZU POS on the shop PC to see hourly activity.", "empty"));
  else heat($("salesHeat"), ym, (day, h) => {
    const cell = hours.get(day + " " + h) || { net: 0, bills: 0 };
    return { value: heatBills ? cell.bills : cell.net, tip: "Recorded sales: " + money(cell.net) + "\nActive bills: " + cell.bills };
  }, "29,78,216");
}

/* ---------- investments ---------- */
function showInvest() {
  const list = report.data.investments, months = report.data.months;
  $("investForm").hidden = !canEdit();
  if (!$("invDate").value) $("invDate").value = today();
  if (!list) return $("invList").replaceChildren(el("p", "Update MIZU POS on the shop PC to see investments.", "empty"));
  const month = today().slice(0, 7), year = $("invYear").value || month.slice(0, 4);
  const total = prefix => money(sum(months.filter(m => m.k.startsWith(prefix)), "inv"));
  $("invHeads").replaceChildren(box("This month", total(month)), box("This year", total(month.slice(0, 4))));
  const keys = Array.from({ length: 12 }, (_, i) => year + "-" + two(i + 1)), values = keys.map(k => Number((months.find(m => m.k === k) || {}).inv || 0));
  chart($("invChart"), {
    theme: "green", money: true, labels: keys.map(axisLabel), series: [values],
    tips: keys.map((k, i) => keyTitle(k) + "\n" + money(values[i]) + " · " + list.filter(e => e.d.startsWith(k)).length + " entries")
  });
  $("invList").replaceChildren(table(["Date", "Supplier", "Amount"],
    list.slice(0, 60).map(e => [dayTitle(e.d), e.where + (e.cat ? " · " + e.cat : "") + (e.waiting ? " ⏳" : ""), money(e.amount)]), "No saved investments yet."));
}

/* ---------- customer missed ---------- */
function missedRows() { return (report.data.missed || []).map(m => { const at = pkt(m.at); return { ...m, day: at.slice(0, 10), hour: Number(at.slice(11, 13)) }; }); }
const tally = rows => REASONS.map(reason => rows.filter(r => r.reason === reason).length);
const tallyText = rows => REASONS.map((reason, i) => reason + ": " + tally(rows)[i]).join("\n") +
  rows.slice(0, 5).map(r => "\n• " + (r.item || "Item not written") + (r.price == null ? "" : " · " + money(r.price))).join("") + (rows.length > 5 ? "\n+ " + (rows.length - 5) + " more" : "");

function showMissed() {
  const all = missedRows(), keys = periodKeys(), rows = all.filter(r => keys.some(k => r.day.startsWith(k))), counts = tally(rows);
  const priced = rows.filter(r => r.price != null);
  $("missedHeads").replaceChildren(box("Total missed", String(rows.length)), ...REASONS.map((r, i) => box(r, String(counts[i]))), box("Requested total", priced.length ? money(sum(priced, "price")) : "—"));
  if (range === "Today") {
    const day = latestDay(), hourly = Array.from({ length: 24 }, (_, h) => rows.filter(r => r.hour === h));
    $("missedChartTitle").textContent = "Hourly misses";
    chart($("missedChart"), {
      theme: "maroon", labels: hourly.map((_, h) => hourName(h)), series: REASONS.map((_, i) => hourly.map(at => tally(at)[i])), future: hourly.map((_, h) => future(day, h)),
      tips: hourly.map((at, h) => hourRange(h) + "\n" + tallyText(at))
    });
  } else {
    const list = buckets(), parts = list.map(k => rows.filter(r => r.day.startsWith(k)));
    $("missedChartTitle").textContent = range === "This month" ? "Daily misses" : range === "5 Years" ? "Yearly misses" : "Monthly misses";
    chart($("missedChart"), {
      theme: "maroon", line: true, labels: list.map(axisLabel), series: REASONS.map((_, i) => list.map((k, n) => later(k) ? null : tally(parts[n])[i])),
      tips: list.map((k, n) => keyTitle(k) + "\n" + (later(k) ? "Not yet" : tallyText(parts[n])))
    });
  }
  const ym = range === "Today" ? latestDay().slice(0, 7) : chosenMonth();
  $("missedHeatTitle").textContent = "Time activity · " + keyTitle(ym);
  heat($("missedHeat"), ym, (day, h) => { const at = all.filter(r => r.day === day && r.hour === h); return { value: at.length, tip: tallyText(at) }; }, "110,22,54");
  $("missedListTitle").textContent = "Requested items · " + (keys.length === 1 ? keyTitle(keys[0]) : range);
  $("missed").replaceChildren(...(rows.length ? rows.map(m => put("li", "",
    put("div", "", el("b", m.item || "Item not written"), el("br"), el("span", m.reason + " · " + dayTitle(m.day) + " " + hourName(m.hour))),
    el("b", m.price == null ? "" : money(m.price)))) : [el("li", "No requested items in this period.")]));
}

/* ---------- changes made here, saved by the shop PC ---------- */
const canEdit = () => demo || (report && report.data.sync === true);
const uuid = () => crypto.randomUUID();

function notice(text) { $("notice").textContent = text; $("notice").hidden = !text; }

async function send(kind, data) {
  if (!canEdit()) return false;
  const command = { id: uuid(), kind, data, done_at: null, created_at: new Date().toISOString() };
  try {
    if (!demo) await call("/rest/v1/rpc/mizu_command_add_v1", { method: "POST", body: JSON.stringify({ p_client: report.client_id, p_id: command.id, p_kind: kind, p_data: data }) });
  } catch (error) { notice("Not saved: " + error.message); return false; }
  commands.push(command);
  redraw();
  return true;
}

// The report plus every change the PC has not yet reflected in it.
function overlaid() {
  const data = structuredClone(report.raw), staff = data.staff;
  const index = id => staff && staff.people.findIndex(p => p.id === id);
  for (const c of commands) {
    if (c.done_at && (c.result !== "ok" || c.done_at <= report.updated_at)) continue;
    const d = c.data, waiting = !c.done_at;
    if (c.kind === "setting" && data.settings) {
      if (d.group === "look") data.settings[d.key] = d.value;
      else for (const item of data.settings[d.group === "section" ? "sections" : "menu"]) if (item.key === d.key) Object.assign(item, { on: d.value === "on", waiting });
    } else if (c.kind === "investment" && data.investments) {
      data.investments.unshift({ d: d.day, where: d.where, cat: d.category, amount: d.amount, waiting });
      for (const m of data.months) if (m.k === d.day.slice(0, 7)) m.inv = Number(m.inv || 0) + d.amount;
      for (const r of [...data.months, ...data.days]) if (d.day.startsWith(r.k) && d.category === "Stock purchase") r.stock = Number(r.stock || 0) + d.amount;
    } else if (staff && index(d.staff) >= 0) {
      const s = index(d.staff), at = list => list.findIndex(x => x.s === s && x.day === d.day);
      if (c.kind === "note") { const i = at(staff.notes); if (i >= 0) staff.notes.splice(i, 1); staff.notes.push({ s, day: d.day, text: d.text, waiting }); }
      else if (c.kind === "review") { const i = at(staff.reviews); if (i >= 0) staff.reviews.splice(i, 1); staff.reviews.push({ s, day: d.day, rating: d.rating, note: d.note, tasks: d.tasks, waiting }); }
      else {
        let plan = staff.plans[at(staff.plans)];
        if (!plan) staff.plans.push(plan = { s, day: d.day, tasks: [] });
        plan.tasks = plan.tasks.filter(t => t.id !== d.id);
        if (c.kind === "task_add") plan.tasks.push({ id: d.id, t: d.text, d: false, waiting });
      }
    }
  }
  if (staff) staff.reviews.sort((a, b) => b.day.localeCompare(a.day));
  return data;
}

function status() {
  if (!report) return notice("");
  const waiting = commands.filter(c => !c.done_at).length;
  const failed = commands.filter(c => c.done_at && c.result !== "ok" && Date.now() - Date.parse(c.done_at) < 36e5).pop();
  notice(waiting ? "⏳ " + waiting + " change(s) waiting for the shop PC. Keep MIZU POS open and online there."
    : failed ? "Not saved on the shop PC: " + failed.result
    : !canEdit() && (page === "staff" || page === "settings" || view === "Investments" && page === "analytics") ? "View only. Update MIZU POS on the shop PC to make changes from here." : "");
}

/* ---------- staff ---------- */
const staffData = () => { const s = report && report.data.staff; return s && s.rows && s.people.every(p => p.id) ? s : null; };
function personIndex(staff) {
  let i = staff.people.findIndex(p => p.id === pick.person);
  if (i < 0 && staff.people.length) { i = Math.max(0, staff.people.findIndex(p => p.active)); pick.person = staff.people[i].id; }
  return i;
}
const personSelect = staff => field("Employee", select("Employee", staff.people.length ? staff.people.map(p => [p.id, p.name + (p.active ? "" : " (inactive)")]) : [["", "No employees yet"]], pick.person, v => { pick.person = v; showStaff(); }));

function attendance(staff, body) {
  const s = personIndex(staff), day = pick.day || today(), prefix = day.slice(0, span === "Day" ? 10 : span === "Month" ? 7 : 4);
  const spans = put("div", "tabs", ...["Day", "Month", "Year"].map(name => button(name, () => { span = name; showStaff(); }, name === span ? "on" : "")));
  const who = put("div", "who", personSelect(staff), spans, field("Date", input("date", day, v => { pick.day = v; showStaff(); })));
  const line = r => put("tr", "", el("td", r.label), el("td", r.diff, "tone" + r.tone), el("td", r.detail));
  // Oldest day first; within a day the PC app's own order is kept.
  let rows = staff.rows.filter(r => r.s === s && r.day.startsWith(prefix)).sort((a, b) => a.day.localeCompare(b.day));
  if (span === "Day") {
    if (!rows.length && s >= 0) rows = ["Arrival", "Departure", ...staff.people[s].away].map(label => ({ label, diff: "No scan saved", detail: "—", tone: 0 }));
    rows = rows.map(line);
  } else {
    const notes = staff.notes.filter(n => n.s === s && n.day.startsWith(prefix));
    rows = [...new Set([...rows, ...notes].map(r => r.day))].sort().flatMap(d => [
      put("tr", "head", Object.assign(el("td", dayTitle(d)), { colSpan: 3 })),
      ...rows.filter(r => r.day === d).map(line),
      ...notes.filter(n => n.day === d).map(n => line({ label: "Attendance note", diff: "", detail: n.text, tone: 0 }))]);
  }
  const card = put("div", "card", el("h2", span === "Day" ? (day === today() ? "Today's Timing Report" : "Timing Report · " + dayTitle(day)) : "Timing Report · " + keyTitle(prefix)), table(["Activity", "Timing", "Details"], rows, "No saved records"));

  const key = pick.person + " " + day, saved = staff.notes.find(n => n.s === s && n.day === day);
  const note = el("input"); note.maxLength = 4000; note.placeholder = "Attendance note (optional)"; note.value = pick.notes[key] ?? (saved ? saved.text : "");
  note.oninput = () => { pick.notes[key] = note.value; };
  note.disabled = !canEdit() || s < 0 || day > today();
  const save = button("Save note", async () => { if (await send("note", { staff: pick.person, day, text: note.value })) delete pick.notes[key]; }); save.disabled = note.disabled;
  card.append(put("div", "add", note, save));
  body.replaceChildren(who, card);
}

function ring(done, total) {
  const root = svg("svg", { viewBox: "0 0 100 100" }), share = total ? done / total : 0;
  root.append(svg("circle", { class: "rail", cx: 50, cy: 50, r: 42 }));
  if (share) root.append(svg("circle", { class: "arc", cx: 50, cy: 50, r: 42, "stroke-dasharray": share * 263.9 + " 264", transform: "rotate(-90 50 50)" }));
  root.append(svg("text", { x: 50, y: 57 }, total ? Math.round(share * 100) + "%" : "—"));
  return root;
}

function addRow(placeholder, disabled, onAdd) {
  const text = el("input"); text.maxLength = 200; text.placeholder = placeholder; text.disabled = disabled;
  const go = () => { if (text.value.trim()) onAdd(text.value.trim()); };
  text.onkeydown = e => { if (e.key === "Enter") go(); };
  const add = button("Add task", go); add.disabled = disabled;
  return put("div", "add", text, add);
}

function tasks(staff, body) {
  const s = personIndex(staff), day = pick.day || today(), key = pick.person + " " + day;
  const saved = staff.reviews.find(r => r.s === s && r.day === day);
  // Edits stay here until "Save daily review", as on the PC.
  const draft = pick.drafts[key] || { rating: saved ? saved.rating : null, note: saved ? saved.note || "" : "", tasks: saved ? saved.tasks.map(t => ({ t: t.t, d: t.d })) : [] };
  const change = () => { pick.drafts[key] = draft; showStaff(); };
  const locked = !canEdit() || s < 0 || day > today();
  const who = put("div", "who", personSelect(staff), field("Date", input("date", day, v => { pick.day = v; showStaff(); })));

  const done = draft.tasks.filter(t => t.d).length;
  const list = draft.tasks.map((t, i) => {
    const check = button(t.d ? "✓" : "", () => { t.d = !t.d; change(); }, "check" + (t.d ? " done" : "")), remove = button("×", () => { draft.tasks.splice(i, 1); change(); });
    check.setAttribute("aria-label", "Toggle task"); remove.setAttribute("aria-label", "Remove task"); check.disabled = remove.disabled = locked;
    return put("div", "task", check, el("span", t.t), remove);
  });
  const completion = put("div", "card", put("div", "ring", ring(done, draft.tasks.length), put("div", "", el("h2", "Task completion"), el("p", done + " of " + draft.tasks.length + " tasks complete"))),
    ...list, addRow("New task", locked || draft.tasks.length >= 100, text => { draft.tasks.push({ t: text, d: false }); change(); }));

  const faces = put("div", "faces", ...FACES.map(([face, name], i) => { const b = button("", () => { draft.rating = i; change(); }, draft.rating === i ? "on" : ""); b.append(el("b", face), name); b.disabled = locked; return b; }));
  const comment = el("input"); comment.maxLength = 4000; comment.value = draft.note; comment.disabled = locked;
  comment.oninput = () => { draft.note = comment.value; pick.drafts[key] = draft; };
  const clear = button("Clear", () => { draft.rating = null; change(); }, "ghost"); clear.disabled = locked;
  const save = button(saved && !pick.drafts[key] ? "Saved" : "Save daily review", async () => {
    if (await send("review", { staff: pick.person, day, rating: draft.rating, note: draft.note, tasks: draft.tasks })) { delete pick.drafts[key]; showStaff(); }
  }, "wide"); save.disabled = locked;
  const review = put("div", "card", el("h2", "How satisfied are you today?"), faces, put("div", "row2", el("small", "Manager comment (optional)"), clear), comment, save);

  const history = staff.reviews.filter(r => r.s === s).map(r => {
    const tr = put("tr", "pick", el("td", dayTitle(r.day)), el("td", r.tasks.filter(t => t.d).length + " / " + r.tasks.length), el("td", r.rating == null ? "—" : FACES[r.rating][0]), el("td", r.note || ""));
    tr.onclick = () => { pick.day = r.day; showStaff(); scrollTo(0, 0); };
    return tr;
  });

  const planDay = pick.planDay && pick.planDay >= today() ? pick.planDay : shift(today(), 1);
  const plan = staff.plans.find(p => p.s === s && p.day === planDay), planned = plan ? plan.tasks : [];
  const planLocked = !canEdit() || s < 0 || !staff.people[s].active;
  const move = days => { const next = shift(planDay, days); if (next >= today() && next <= shift(today(), 365)) { pick.planDay = next; showStaff(); } };
  const planCard = put("div", "card", el("h2", "Plan tasks"),
    put("div", "row2", button("‹", () => move(-1), "ghost"), input("date", planDay, v => { if (v >= today()) pick.planDay = v; showStaff(); }, "Plan date"), button("›", () => move(1), "ghost")),
    ...(planned.length ? planned.map(t => {
      const remove = button("×", () => send("task_remove", { staff: pick.person, day: planDay, id: t.id })); remove.setAttribute("aria-label", "Remove planned task"); remove.disabled = planLocked;
      return put("div", "task", el("span", (t.d ? "✓ " : "") + t.t + (t.waiting ? " ⏳" : "")), remove);
    }) : [el("p", "No tasks planned for this date.", "empty")]),
    addRow("New task for " + (planDay === today() ? "today" : dayTitle(planDay)), planLocked, text => send("task_add", { staff: pick.person, day: planDay, id: uuid().replace(/-/g, ""), text })));

  body.replaceChildren(who, completion, review, planCard,
    put("div", "card", el("h2", "Saved review history"), table(["Date", "Tasks", "Mood", "Note"], history, "No saved reviews yet.")));
}

function ranking(staff, body) {
  const to = pick.to || today(), from = pick.from || to.slice(0, 8) + "01";
  const percent = v => v == null ? "—" : Math.round(v * 10) / 10 + "%";
  const scores = staff.people.map((p, i) => {
    const list = staff.reviews.filter(r => r.s === i && r.day >= from && r.day <= to).flatMap(r => r.tasks);
    const arrivals = staff.events.filter(e => e.s === i && e.ok != null && pkt(e.at).slice(0, 10) >= from && pkt(e.at).slice(0, 10) <= to);
    const t = list.length ? 100 * list.filter(x => x.d).length / list.length : null, on = arrivals.length ? 100 * arrivals.filter(x => x.ok).length / arrivals.length : null;
    return { id: p.id, name: p.name, t, on, score: t != null && on != null ? t * 0.7 + on * 0.3 : null };
  }).sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.name.localeCompare(b.name));
  const chosen = scores.find(x => x.id === pick.score) || scores[0];
  const rows = scores.map(x => {
    const place = x.score == null ? null : 1 + scores.filter(o => o.score > x.score).length;
    const tr = put("tr", "pick" + (chosen && x.id === chosen.id ? " on" : ""), put("td", "", el("span", place ?? "—", "medal g" + place)), el("td", x.name), el("td", percent(x.t)), el("td", percent(x.on)),
      el("td", x.score == null ? "Insufficient data" : Math.round(x.score * 10) / 10 + "/100"));
    tr.onclick = () => { pick.score = x.id; showStaff(); };
    return tr;
  });
  const who = put("div", "who", field("From", input("date", from, v => { pick.from = v; showStaff(); })), field("To", input("date", to, v => { pick.to = v; showStaff(); })), button("Recalculate", showStaff));
  const card = put("div", "card", el("h2", "Staff Ranking"), el("p", "Formula: Tasks (70%) + On-time arrivals (30%)", "empty"), table(["Rank", "Employee", "Tasks", "On-time", "Score"], rows, "No employees saved yet."));
  const part = (name, value, max) => box(name, value == null ? "—" : Math.round(value * max) / 100 + "/" + max);
  const breakdown = chosen ? put("div", "", el("h2", "Score breakdown · " + chosen.name), put("div", "grid three", part("Tasks", chosen.t, 70), part("On-time", chosen.on, 30), box("Total", chosen.score == null ? "Insufficient data" : Math.round(chosen.score * 10) / 10 + "/100"))) : el("p", "");
  body.replaceChildren(who, card, breakdown);
}

function showStaff() {
  for (const b of $("staffTabs").children) b.classList.toggle("on", b.textContent === staffTab);
  const staff = staffData(), body = $("staffBody");
  if (!staff) return body.replaceChildren(el("p", "Update MIZU POS on the shop PC to see staff reports.", "empty"));
  ({ "Attendance": attendance, "Tasks & Reviews": tasks, "Ranking": ranking })[staffTab](staff, body);
}

/* ---------- settings ---------- */
const SETTING_TABS = ["Owner Sections", "POS Menu", "Themes", "Security", "Section Access", "Account", "Plan"];
function toggle(on, label, disabled, onchange) {
  const b = button("", () => onchange(!on), "toggle" + (on ? " on" : ""));
  b.setAttribute("role", "switch"); b.setAttribute("aria-checked", on); b.setAttribute("aria-label", label); b.disabled = disabled;
  return b;
}
const row = (name, note, end) => put("li", "", put("div", "", el("b", name), el("br"), el("span", note)), end);
const planName = code => ({ offline: "Offline", online_offline: "Online + Offline", mega: "Mega" }[code] || code);
const validUntil = () => planInfo && planInfo.valid_until ? dayTitle(pkt(planInfo.valid_until).slice(0, 10)) : "Unlimited";
// The account and plan pages read straight from the server; the shop PC is not needed for them.
let tickets = null, plans = null, yearly = false, sectionSearch = "", accessFilter = "All";
const help = { subject: "", body: "", state: "" };

async function sendTicket(subject, body) {
  if (!demo) await call("/rest/v1/rpc/mizu_send_ticket_v1", { method: "POST", body: JSON.stringify({ p_client: report.client_id, p_ticket: null, p_subject: subject, p_body: body }) });
  tickets = null;
}

async function loadOnline() {
  if (tickets === null) {
    tickets = [];
    try { if (!demo) tickets = await call("/rest/v1/mizu_tickets?select=subject,status,mizu_ticket_messages(body,from_founder,created_at)&order=updated_at.desc&limit=20&client_id=eq." + report.client_id); } catch {}
    if (page === "settings" && settingTab === "Account") showSettings();
  }
  if (plans === null) {
    plans = [];
    try { if (!demo) plans = await call("/rest/v1/rpc/mizu_list_plans_v1", { method: "POST", body: "{}" }); } catch {}
    if (page === "settings" && settingTab === "Plan") showSettings();
  }
}

function account(body) {
  const shop = report ? report.data.shop || "MIZU" : "MIZU", email = session ? session.email : "Demo";
  const card = put("div", "card profile", el("i", shop[0].toUpperCase()), put("div", "", el("h2", shop), el("p", email),
    el("p", "Plan: " + (planInfo ? planName(planInfo.plan_code) + " · " + validUntil() : "Not available"))));
  const subject = el("input"); subject.placeholder = "Subject"; subject.maxLength = 120; subject.value = help.subject; subject.oninput = () => { help.subject = subject.value; };
  const text = el("textarea"); text.placeholder = "Write your complaint or question"; text.rows = 4; text.maxLength = 4000; text.value = help.body; text.oninput = () => { help.body = text.value; };
  const submit = button("Send to MIZU", async () => {
    if (!help.subject.trim() || !help.body.trim()) { help.state = "Write a subject and a message first."; return showSettings(); }
    submit.disabled = true;
    try { await sendTicket(help.subject.trim(), help.body.trim()); help.subject = help.body = ""; help.state = "Sent to MIZU."; loadOnline(); }
    catch (error) { help.state = "Not sent: " + error.message; }
    showSettings();
  });
  const messages = (tickets || []).map(t => put("div", "card", el("h2", t.subject + " · " + t.status),
    ...(t.mizu_ticket_messages || []).slice().sort((a, b) => a.created_at.localeCompare(b.created_at)).map(m => el("p", (m.from_founder ? "MIZU: " : "You: ") + m.body))));
  body.replaceChildren(card, put("div", "card stack", el("h2", "Help and complaints"), subject, text, submit, el("small", help.state)),
    ...(messages.length ? messages : [el("p", "No messages yet.", "empty")]), button("Sign out", signOut, "wide ghost"));
}

function pricing(body) {
  const current = put("div", "card", el("small", "Your plan"), el("h2", planInfo ? planName(planInfo.plan_code) : "Not available"), el("p", planInfo ? planInfo.status + " · " + validUntil() : ""));
  const cards = (plans || []).filter(p => !p.status || p.status === "active").map(p => {
    const annual = yearly && Number(p.yearly_price_pkr) > 0;
    const price = annual ? p.yearly_price_pkr : p.price_pkr, per = annual ? "/y" : p.billing_period === "yearly" ? "/y" : p.billing_period === "one_time" ? " once" : "/m";
    const start = button("Get Started", async () => {
      start.disabled = true;
      try { await sendTicket("Plan request: " + p.name, "Please switch my shop to the " + p.name + " plan (" + money(price) + " " + per + ")."); start.textContent = "Request sent"; loadOnline(); }
      catch (error) { start.disabled = false; notice("Not sent: " + error.message); }
    }, "wide");
    const amount = el("p", money(price), "price"); amount.append(el("small", " " + per));
    return put("div", "card plan", el("h2", "👑 " + p.name), amount, put("ul", "ticks", ...(p.sections || []).map(s => el("li", "✓ " + s))), start);
  });
  const billed = put("div", "billed", toggle(yearly, "Billed yearly", false, on => { yearly = on; showSettings(); }), el("span", yearly ? "Billed yearly" : "Billed monthly"));
  body.replaceChildren(current, el("h1", "Pricing", "pricing"), ...(cards.length ? [put("div", "plans", ...cards), billed] : [el("p", "No plans to show right now.", "empty")]));
}

function ownerSections(body, settings, locked) {
  const search = el("input"); search.placeholder = "Search sections"; search.value = sectionSearch;
  const grid = el("div", undefined, "tiles");
  const fill = () => grid.replaceChildren(...settings.sections.filter(i => i.title.toLowerCase().includes(sectionSearch.toLowerCase())).map(i => {
    const act = button(i.on ? "Remove" : "Add", () => send("setting", { group: "section", key: i.key, value: i.on ? "off" : "on" }), i.on ? "remove" : "");
    act.disabled = locked;
    return put("div", "card tile", el("b", i.title + (i.waiting ? " ⏳" : "")), act);
  }));
  search.oninput = () => { sectionSearch = search.value; fill(); };
  fill();
  body.replaceChildren(search, grid);
}

function sectionAccess(body, settings, note) {
  const chips = put("div", "tabs", ...["All", "Locked", "Not locked"].map(name => button(name, () => { accessFilter = name; showSettings(); }, name === accessFilter ? "on" : "")));
  const rows = settings.menu.filter(i => accessFilter === "All" || (accessFilter === "Locked") === i.locked)
    .map(i => [i.title, el("span", i.locked ? "Locked 🔒" : "Not locked 🔓", "pill")]);
  body.replaceChildren(chips, put("div", "card", table(["Menu section", "Lock status"], rows, "Nothing here.")), note);
}

function showSettings() {
  for (const b of $("settingTabs").children) b.classList.toggle("on", b.textContent === settingTab);
  const body = $("settingBody"), settings = report && report.data.settings, locked = !canEdit();
  if (settingTab === "Account" || settingTab === "Plan") {
    if (report) loadOnline();
    return settingTab === "Account" ? account(body) : pricing(body);
  }
  if (!settings) return body.replaceChildren(el("p", "Update MIZU POS on the shop PC to see settings here.", "empty"));
  if (settingTab === "Owner Sections") return ownerSections(body, settings, locked);
  if (settingTab === "POS Menu") return body.replaceChildren(put("div", "tiles", ...settings.menu.map(i => put("div", "card tile",
    put("div", "", el("b", i.title), el("br"), el("small", (i.on ? "Visible" : "Hidden") + (i.waiting ? " ⏳" : ""))),
    toggle(i.on, i.title, locked, on => send("setting", { group: "menu", key: i.key, value: on ? "on" : "off" }))))));
  if (settingTab === "Themes") {
    const choose = (title, key, options) => put("div", "card", el("h2", title), put("div", "tabs", ...options.map(([value, name]) => {
      const b = button(name, () => send("setting", { group: "look", key, value }), settings[key] === value ? "on" : ""); b.disabled = locked; return b;
    })));
    return body.replaceChildren(choose("Appearance", "profile", [["standard", "Standard"], ["ultra", "Ultra (glass)"]]), choose("Colour", "color", [["light", "Light"], ["dark", "Dark"]]),
      choose("Menu style", "menuStyle", [["classic", "Classic"], ["rounded", "Rounded"], ["floating", "Floating"]]));
  }
  const note = el("p", "For your shop's safety, passwords and locks can only be changed on the shop PC.", "empty");
  if (settingTab === "Security") return body.replaceChildren(put("div", "card shield", el("i", "🛡️"), el("h2", "Owner protection"),
    put("ul", "", row("Password protection", "Change the owner password on the shop PC", el("b", settings.password ? "On" : "Off")))), note);
  sectionAccess(body, settings, note);
}

/* ---------- home ---------- */
function overview(days) {
  const now = days[0] || {}, parts = [["Cash", "cash"], ["Card", "card"], ["Online", "online"], ["Unclassified", "other"], ["Discounts", "discount"]];
  const peak = Math.max(1, ...parts.map(([, key]) => Number(now[key] || 0)));
  $("flow").replaceChildren(...parts.map(([name, key]) => {
    const line = tipped(el("div", undefined, "row"), name + " on " + (now.k ? dayTitle(now.k) : "—") + "\n" + money(now[key])), bar = el("div", money(now[key]), "bar");
    bar.style.width = Math.max(0, Number(now[key] || 0) / peak * 100) + "%";
    line.append(el("span", name), put("div", "track", bar));
    return line;
  }));
  const week = days.slice(0, 7).reverse(), before = days.slice(7, 14).reverse(), old = sum(before, "net");
  $("trend").textContent = old > 0 ? ((sum(week, "net") - old) / old * 100).toFixed(1) + "%" : "—";
  wave(week, before);
  $("legend").replaceChildren(...parts.slice(0, 3).map(([name, key]) => put("li", "", el("span", name), el("b", money(sum(week, key))))));
  const month = days.slice(0, 30), count = sum(month, "bills");
  $("stats").replaceChildren(...[["30 day sale", money(sum(month, "net"))], ["30 day bills", String(count)], ["Average bill", money(count ? sum(month, "net") / count : 0)]]
    .map(([name, value]) => put("div", "", el("small", name), el("b", value))));
}

// This week against the week before. A dot per day; the chosen one shows its date and sale.
function wave(week, before) {
  const peak = Math.max(1, ...week.map(d => d.net), ...before.map(d => d.net)), n = week.length;
  if (!n) return;
  const chosen = Math.min(dot, n - 1), at = i => n === 1 ? 50 : i * 100 / (n - 1), high = v => 95 - v / peak * 90;
  const root = svg("svg", { viewBox: "0 0 100 100", preserveAspectRatio: "none" });
  const path = rows => rows.map((d, i) => (i ? "L" : "M") + at(i) + " " + high(d.net)).join(" ");
  for (const [rows, cls] of [[before, "old"], [week, ""]]) root.append(svg("path", { class: cls, d: path(rows), "vector-effect": "non-scaling-stroke" }));
  const dots = week.map((d, i) => {
    const b = button("", () => { dot = i; wave(week, before); }, "dot" + (i === chosen ? " on" : ""));
    b.setAttribute("aria-label", dayTitle(d.k) + " " + money(d.net));
    b.style.left = 5 + at(i) * .9 + "%"; b.style.top = 30 + high(d.net) * .9 + "px";
    return b;
  });
  const d = week[chosen], label = el("span", Number(d.k.slice(8)) + " " + monthName(Number(d.k.slice(5, 7))) + " · " + money(d.net), "dot-label");
  label.style.left = Math.min(72, Math.max(28, 5 + at(chosen) * .9)) + "%";
  $("wave").replaceChildren(root, ...dots, label);
}

/* ---------- page ---------- */
function showPage() {
  if (!report) return;
  for (const b of $("ranges").children) b.classList.toggle("on", b.dataset.range === range);
  for (const b of $("views").children) b.classList.toggle("on", b.textContent === view);
  $("filters").hidden = !(page === "missed" || page === "analytics" && view === "Sales");
  if (page === "today") overview(report.data.days), chart($("chart"), {
    theme: "white", money: true, labels: report.data.days.slice(0, 14).reverse().map(d => String(Number(d.k.slice(8)))), series: [report.data.days.slice(0, 14).reverse().map(d => d.net)],
    tips: report.data.days.slice(0, 14).reverse().map(d => dayTitle(d.k) + "\n" + money3(d))
  });
  else if (page === "analytics") showAnalytics();
  else if (page === "missed") showMissed();
  else if (page === "staff") showStaff();
  else showSettings();
  status();
}

function redraw() {
  if (!report) return;
  report.data = overlaid();
  showPage();
}

function show() {
  signedIn();
  if (session) { $("meName").textContent = session.email; $("initial").textContent = session.email[0].toUpperCase(); }
  if (!report) { $("updated").textContent = "No data yet. Open MIZU POS on the shop PC while online."; return; }
  report.raw = report.data;
  report.raw.days = report.raw.days || []; report.raw.months = report.raw.months || [];
  report.data = overlaid();
  const data = report.data, now = data.days[0] || {};
  $("shop").textContent = data.shop || "MIZU";
  $("updated").textContent = "Shop PC updated " + new Date(report.updated_at).toLocaleString("en-PK", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  $("netLabel").textContent = now.k === today() ? "Today's sale" : "Sale on " + now.k;
  $("day").textContent = now.k || "";
  $("net").textContent = money(now.net);
  $("bills").textContent = (now.bills || 0) + " bills";
  const missed = missedRows().slice(0, 4);
  $("latest").replaceChildren(...(missed.length ? missed.map(m => tipped(el("li", m.item || m.reason), m.reason + "\n" + dayTitle(m.day) + " " + hourName(m.hour) + (m.price == null ? "" : "\n" + money(m.price)))) : [el("li", "Nothing yet")]));
  pickers();
  showPage();
}

// One floating box for every graph: hover with a mouse, tap on a phone.
function tip(event) {
  const target = event.target.closest && event.target.closest("[data-tip]"), node = $("tip");
  node.hidden = !target;
  if (!target) return;
  node.textContent = target.dataset.tip;
  const x = Math.min(event.clientX + 14, innerWidth - node.offsetWidth - 8);
  const y = event.clientY - node.offsetHeight - 14;
  node.style.left = Math.max(8, x) + "px";
  node.style.top = (y < 8 ? event.clientY + 18 : y) + "px";
}
document.addEventListener("pointermove", tip);
document.addEventListener("pointerdown", tip);
addEventListener("scroll", () => { $("tip").hidden = true; }, true);

const TITLES = { today: "Home", analytics: "Analytics", missed: "Customer Missed", staff: "Staff", settings: "Settings" };
function go(next) {
  page = next;
  $("title").textContent = TITLES[page];
  $("badge").hidden = !["analytics", "missed", "staff"].includes(page);
  $("badge").className = "badge " + page;
  $("badge").replaceChildren(document.querySelector('nav [data-go="' + page + '"] svg').cloneNode(true));
  $("views").hidden = page !== "analytics";
  $("filters").hidden = true;
  $("tip").hidden = true;
  notice("");
  for (const section of document.querySelectorAll("section")) section.hidden = section.dataset.page !== page;
  for (const b of document.querySelectorAll("nav button")) b.classList.toggle("on", b.dataset.go === page);
  showPage();
  scrollTo(0, 0);
}
function signedIn() { $("login").hidden = true; $("app").hidden = false; }
function signedOut(message = "") { keep(null); report = null; commands = []; tickets = plans = null; $("app").hidden = true; $("login").hidden = false; $("error").textContent = message; }
async function signOut() { try { await call("/auth/v1/logout?scope=local", { method: "POST" }); } catch {} signedOut(); }

// An installed home screen app stays in memory, so it asks the site for its version and reloads itself.
async function upgrade() {
  if (demo) return false;
  try {
    const html = await (await fetch("index.html", { cache: "no-store" })).text();
    const found = /app\.js\?v=(\d+)/.exec(html);
    if (found && Number(found[1]) > VERSION) { location.reload(); return true; }
  } catch {}
  return false;
}

// While changes wait for the shop PC, look again every ten seconds. Typing is never interrupted.
setInterval(async () => {
  if (demo || !session || !report || document.hidden || !commands.some(c => !c.done_at)) return;
  if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
  try { const { next, list } = await fetchAll(); if (next) { report = next; commands = list.reverse(); show(); } } catch {}
}, 10000);
document.addEventListener("visibilitychange", async () => { if (!document.hidden && session && !demo && !await upgrade()) load(); });
let resizing; addEventListener("resize", () => { clearTimeout(resizing); resizing = setTimeout(() => { if (!/INPUT|TEXTAREA/.test(document.activeElement.tagName)) showPage(); }, 200); });

function demoReport() {
  const make = (k, net) => ({ k, net, cash: net * .4, card: net * .3, online: net * .3, other: 0, discount: net * .02, bills: Math.round(net / 1100), ex: 1, rt: 0, rp: 0, inv: k.length === 7 ? 20000 : 0, stock: k.length === 7 ? 15000 : 0 });
  const ago = i => shift(today(), -i);
  const days = Array.from({ length: 186 }, (_, i) => make(ago(i), 4000 + (i * 2711) % 9000));
  const months = Array.from({ length: 60 }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); return make(d.toLocaleDateString("en-CA").slice(0, 7), 150000 + (i * 37000) % 90000); });
  const hours = days.slice(0, 40).flatMap((d, i) => [13, 15, 17, 20].map((h, n) => [d.k, h, 900 + ((i + n) * 613) % 3000, 1 + n % 3, 20]));
  const missed = Array.from({ length: 30 }, (_, i) => ({ at: new Date(Date.now() - i * 31e6).toISOString(), item: ["Black hoodie", "Blue jeans", "White shirt"][i % 3], price: 1500 + i * 100, reason: REASONS[i % 3] }));
  const at = (i, time) => ago(i) + "T" + time + ":00+05:00";
  const staff = {
    people: [{ id: "a1", name: "Demo Ali", active: true, away: ["Prayer", "Lunch"] }, { id: "s2", name: "Demo Sara", active: true, away: ["Prayer"] }],
    events: [0, 1, 2].flatMap(i => [{ s: 0, at: at(i, "10:05"), ok: i > 0 }, { s: 1, at: at(i, "10:00"), ok: true }]),
    rows: [0, 1, 2].flatMap(i => [{ s: 0, day: ago(i), label: "Arrival", diff: "5 minutes late", detail: "Expected 10:00   Actual 10:05", tone: 1 }, { s: 0, day: ago(i), label: "Prayer", diff: "2 minutes under limit", detail: "Allowed 15 minutes · Actual 13 minutes", tone: 2 }]),
    reviews: [0, 1, 2].map(i => ({ s: 0, day: ago(i), rating: 2, note: "Good work", tasks: [{ t: "Clean the counter", d: true }, { t: "Check stock", d: i > 0 }] })),
    notes: [{ s: 0, day: ago(1), text: "Left early with permission" }],
    plans: [{ s: 0, day: ago(-1), tasks: [{ id: "t1", t: "Arrange new stock", d: false }] }]
  };
  const names = [["print", "Billing"], ["products", "Products"], ["history", "Bill History"], ["staff", "Staff Management"], ["analytics", "Analytics"], ["customer-missed", "Customer Missed"]];
  const settings = { sections: names.map(([key, title], i) => ({ key, title, on: i < 4 })), menu: names.map(([key, title], i) => ({ key, title, on: true, locked: i > 1 })), profile: "standard", color: "light", menuStyle: "classic", password: true };
  const investments = Array.from({ length: 8 }, (_, i) => ({ d: ago(i * 11), where: "Demo Supplier " + (i + 1), cat: "Stock purchase", amount: 5000 + i * 900 }));
  return { updated_at: new Date().toISOString(), data: { shop: "Demo Shop", days, months, hours, missed, staff, settings, investments, sync: true } };
}

const choice = (into, names, chosen) => $(into).append(...names.map(name => button(name, () => chosen(name))));
choice("heatKind", ["Sales PKR", "Active bills"], name => { heatBills = name === "Active bills"; showPage(); });
choice("staffTabs", ["Attendance", "Tasks & Reviews", "Ranking"], name => { staffTab = name; showStaff(); });
choice("views", ["Sales", "Investments"], name => { view = name; showPage(); });
choice("settingTabs", SETTING_TABS, name => { settingTab = name; showSettings(); });
for (const [name, short] of RANGES) {
  const b = button("", () => { range = name; showPage(); });
  b.dataset.range = name; b.append(el("span", name, "long"), el("span", short, "short")); $("ranges").append(b);
}
$("month").onchange = $("year").onchange = $("heatMonth").onchange = $("invYear").onchange = () => showPage();
for (const b of document.querySelectorAll("nav button")) b.onclick = () => go(b.dataset.go);
$("refresh").onclick = async () => {
  $("refresh").classList.remove("spin"); void $("refresh").offsetWidth; $("refresh").classList.add("spin");
  if (!await upgrade()) load();
};
$("refresh").onanimationend = () => $("refresh").classList.remove("spin");
$("investForm").onsubmit = async event => {
  event.preventDefault();
  const amount = Math.round(Number($("invAmount").value) * 100) / 100;
  if (!(amount > 0) || !$("invWhere").value.trim() || $("invDate").value > today()) return notice("Use a date up to today, a supplier and a positive amount.");
  if (await send("investment", { day: $("invDate").value, where: $("invWhere").value.trim(), category: $("invCategory").value.trim(), amount, notes: $("invNotes").value.trim() }))
    $("invWhere").value = $("invAmount").value = $("invNotes").value = "";
};
$("login").onsubmit = async event => {
  event.preventDefault();
  $("error").textContent = "";
  try {
    session = null;
    keep(await call("/auth/v1/token?grant_type=password", { method: "POST", body: JSON.stringify({ email: $("email").value.trim(), password: $("password").value }) }));
    $("password").value = "";
    signedIn(); load(); plan();
  } catch (error) { $("error").textContent = error.message; }
};
// The plan line is optional: the reports work without it.
async function plan() {
  try { planInfo = (await call("/rest/v1/mizu_subscriptions?select=status,plan_code,valid_until&limit=1"))[0] || null; } catch { planInfo = null; }
}

go("today");
if (demo || session) { signedIn(); load(); if (!demo) { plan(); upgrade(); } } else signedOut();
if ("serviceWorker" in navigator && !demo) navigator.serviceWorker.register("sw.js");
