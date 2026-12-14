"use strict";
// The publishable key is made to be public; row level security decides what a signed-in user can read.
const SERVER = "https://vmaaemnrctlvacqhustc.supabase.co", KEY = "sb_publishable_QwoIbjLGRaIvdcf8amnuig_nqgPD9j3";
const $ = id => document.getElementById(id);
const demo = location.hostname === "localhost" && location.search === "?demo";
let session = JSON.parse(localStorage.getItem("mizu-session") || "null"), report = null, range = "Today", heatBills = false, staffTab = "Attendance", span = "Day";

async function call(path, options = {}) {
  const headers = { apikey: KEY, "Content-Type": "application/json" };
  if (session) headers.Authorization = "Bearer " + session.access_token;
  const response = await fetch(SERVER + path, { ...options, headers });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw Object.assign(new Error((body && (body.error_description || body.msg || body.message)) || "Request failed"), { status: response.status });
  return body;
}

function keep(next) {
  session = next && { access_token: next.access_token, refresh_token: next.refresh_token, email: next.user.email };
  if (session) localStorage.setItem("mizu-session", JSON.stringify(session));
  else localStorage.removeItem("mizu-session");
}

async function read() {
  const rows = await call("/rest/v1/mizu_reports?select=client_id,data,updated_at&order=updated_at.desc&limit=1");
  return rows[0] || null;
}

async function load() {
  $("updated").textContent = "Loading…";
  try {
    if (demo) report = demoReport();
    else {
      try { report = await read(); }
      catch (error) {
        if (error.status !== 401) throw error;
        const old = session; session = null;
        keep(await call("/auth/v1/token?grant_type=refresh_token", { method: "POST", body: JSON.stringify({ refresh_token: old.refresh_token }) }));
        report = await read();
      }
    }
    show();
  } catch (error) {
    if (!session) return signedOut("Please sign in again.");
    $("updated").textContent = "Could not load: " + error.message;
  }
}

const money = n => "PKR " + Number(n || 0).toLocaleString("en-PK", { maximumFractionDigits: 0 });
function el(tag, text, cls) { const node = document.createElement(tag); if (text !== undefined) node.textContent = text; if (cls) node.className = cls; return node; }
const sum = (rows, key) => rows.reduce((total, r) => total + Number((r && r[key]) || 0), 0);
const RANGES = ["Today", "This month", "Last 3 months", "Last 6 months", "1 Year", "5 Years"];
const REASONS = ["Not in stock", "Price is high", "Not interested"], FACES = ["😞 Sad", "😐 Normal", "🙂 Happy", "🤩 Excellent"];
const monthName = (m, style = "short") => new Date(2000, m - 1, 1).toLocaleDateString("en", { month: style });
const two = n => String(n).padStart(2, "0");
// Pakistan has no summer time, so shifting by five hours and reading the UTC parts is exact.
const pkt = at => new Date((at === undefined ? Date.now() : Date.parse(at)) + 18e6).toISOString();
const dayTitle = k => Number(k.slice(8)) + " " + monthName(Number(k.slice(5, 7))) + " " + k.slice(0, 4);
const keyTitle = k => k.length === 10 ? dayTitle(k) : k.length === 7 ? monthName(Number(k.slice(5)), "long") + " " + k.slice(0, 4) : k;
const hourName = h => (h % 12 || 12) + (h < 12 ? "AM" : "PM");
const hourRange = h => hourName(h) + "–" + hourName((h + 1) % 24);
const daysIn = ym => new Date(Number(ym.slice(0, 4)), Number(ym.slice(5)), 0).getDate();
const future = (day, hour) => day + "T" + two(hour) > pkt().slice(0, 13);
const tipped = (node, tip) => { node.dataset.tip = tip; return node; };

function box(name, value) { const c = el("div", undefined, "card"); c.append(el("small", name), el("b", value)); return c; }
function table(heads, rows, empty) {
  if (!rows.length) return el("p", empty, "empty");
  const t = el("table"), head = el("tr"), body = el("tbody");
  head.append(...heads.map(h => el("th", h)));
  body.append(...rows.map(cells => { const tr = el("tr"); tr.append(...cells.map(c => el("td", String(c)))); return tr; }));
  const thead = el("thead"); thead.append(head); t.append(thead, body);
  return t;
}

// Each item: { label, tip, parts: [heights...], future }. Bar heights are relative to the tallest item.
function bars(into, items) {
  const top = Math.max(1, ...items.map(i => i.parts.reduce((a, b) => a + b, 0)));
  into.replaceChildren(...items.map(item => {
    const column = tipped(el("div", undefined, item.future ? "future" : ""), item.tip);
    column.append(...item.parts.map((value, n) => { const bar = el("i", undefined, "p" + n); bar.style.height = Math.max(0, value / top * 100) + "%"; return bar; }).reverse(), el("span", item.label));
    return column;
  }));
}

// A month of days by 24 hours. cell(day, hour) returns { value, tip }.
function heat(into, ym, cell) {
  const cells = [];
  for (let d = 1; d <= daysIn(ym); d++) for (let h = 0; h < 24; h++) cells.push({ d, h, day: ym + "-" + two(d), ...cell(ym + "-" + two(d), h) });
  const top = Math.max(1, ...cells.map(c => c.value));
  const nodes = [el("span"), ...Array.from({ length: 24 }, (_, h) => el("span", hourName(h)))];
  for (const c of cells) {
    if (c.h === 0) nodes.push(el("span", two(c.d)));
    const node = tipped(el("i", undefined, future(c.day, c.h) ? "future" : ""), dayTitle(c.day) + " · " + hourRange(c.h) + "\n" + c.tip);
    if (c.value > 0) node.style.background = "rgba(0,0,0," + (0.25 + 0.75 * Math.sqrt(c.value / top)).toFixed(2) + ")";
    nodes.push(node);
  }
  into.replaceChildren(...nodes);
}

const latestDay = () => (report.data.days[0] || {}).k || pkt().slice(0, 10);
const chosenMonth = () => $("year").value + "-" + $("month").value;
function hourMap() { return new Map((report.data.hours || []).map(([day, hour, net, count, discount]) => [day + " " + hour, { net, bills: count, discount }])); }
function rowFor(key) {
  const data = report.data;
  if (key.length === 10) return data.days.find(d => d.k === key);
  const months = data.months.filter(m => m.k.startsWith(key));
  return months.length === 1 ? months[0] : Object.fromEntries(["net", "cash", "card", "online", "other", "discount", "bills", "ex", "rt", "rp"].map(k => [k, sum(months, k)]));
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

function pickers() {
  const months = report.data.months || [], month = $("month").value, year = $("year").value;
  if (!months.length) return;
  const option = (value, text) => { const o = el("option", text); o.value = value; return o; };
  $("month").replaceChildren(...Array.from({ length: 12 }, (_, i) => option(two(i + 1), monthName(i + 1, "long"))));
  $("year").replaceChildren(...[...new Set(months.map(m => m.k.slice(0, 4)))].map(y => option(y, y)));
  $("month").value = month || months[0].k.slice(5);
  $("year").value = year || months[0].k.slice(0, 4);

  const chosen = $("heatMonth").value, list = [...new Set((report.data.days || []).map(d => d.k.slice(0, 7)))].slice(0, 4);
  $("heatMonth").replaceChildren(...list.map(k => option(k, keyTitle(k))));
  if (list.includes(chosen)) $("heatMonth").value = chosen;

  const person = $("person").value, people = (report.data.staff || {}).people || [];
  $("person").replaceChildren(...(people.length ? people.map((p, i) => option(String(i), p.name + (p.active ? "" : " (inactive)"))) : [option("", "No employees yet")]));
  if (people[person]) $("person").value = person;
}

function money3(row) { return "Sales: " + money(row && row.net) + "\nActive bills: " + ((row && row.bills) || 0) + "\nDiscounts: " + money(row && row.discount); }

function showAnalytics() {
  const keys = periodKeys(), rows = keys.map(rowFor), hours = hourMap();
  $("heads").replaceChildren(box("Net sales", money(sum(rows, "net"))), box("Active bills", String(sum(rows, "bills"))), box("Discounts given", money(sum(rows, "discount"))));
  $("pays").replaceChildren(...[["Cash", "cash"], ["Card", "card"], ["Online", "online"], ["Unclassified", "other"]].map(([name, key]) => box(name, money(sum(rows, key)))));
  $("services").replaceChildren(...[["Exchanges", "ex"], ["Returns", "rt"], ["Repairs", "rp"]].map(([name, key]) => box(name, rows.some(r => r && r[key] !== undefined) ? String(sum(rows, key)) : "—")));

  if (range === "Today") {
    const day = latestDay();
    $("chartTitle").textContent = "24-hour sales · " + dayTitle(day);
    bars($("periodChart"), Array.from({ length: 24 }, (_, h) => {
      const cell = hours.get(day + " " + h);
      return { label: h % 3 ? "" : hourName(h), parts: [cell ? cell.net : 0], future: future(day, h), tip: hourRange(h) + "\n" + (cell ? money3(cell) : future(day, h) ? "Not yet" : "No recorded bills") };
    }));
  } else {
    $("chartTitle").textContent = "Sales trend · " + range;
    bars($("periodChart"), buckets().map((key, i, all) => {
      const row = rowFor(key);
      return { label: key.length === 10 ? (i % 3 ? "" : String(i + 1)) : key.length === 7 ? monthName(Number(key.slice(5))) : key, parts: [row ? row.net : 0], tip: keyTitle(key) + "\n" + (row ? money3(row) : "No saved detail") };
    }));
  }

  const ym = $("heatMonth").value || latestDay().slice(0, 7);
  $("heatTitle").textContent = "Monthly time activity · " + keyTitle(ym);
  for (const button of $("heatKind").children) button.classList.toggle("on", (button.textContent === "Active bills") === heatBills);
  if (!report.data.hours) $("salesHeat").replaceChildren(el("p", "Update MIZU POS on the shop PC to see hourly activity.", "empty"));
  else heat($("salesHeat"), ym, (day, h) => {
    const cell = hours.get(day + " " + h) || { net: 0, bills: 0 };
    return { value: heatBills ? cell.bills : cell.net, tip: "Recorded sales: " + money(cell.net) + "\nActive bills: " + cell.bills };
  });
}

function missedRows() { return (report.data.missed || []).map(m => { const at = pkt(m.at); return { ...m, day: at.slice(0, 10), hour: Number(at.slice(11, 13)) }; }); }
const tally = rows => REASONS.map(reason => rows.filter(r => r.reason === reason).length);
const tallyText = rows => REASONS.map((reason, i) => reason + ": " + tally(rows)[i]).join("\n") +
  rows.slice(0, 5).map(r => "\n• " + (r.item || "Item not written") + (r.price == null ? "" : " · " + money(r.price))).join("") + (rows.length > 5 ? "\n+ " + (rows.length - 5) + " more" : "");

function showMissed() {
  const all = missedRows(), keys = periodKeys(), rows = all.filter(r => keys.some(k => r.day.startsWith(k))), counts = tally(rows);
  const priced = rows.filter(r => r.price != null);
  $("missedHeads").replaceChildren(box("Total missed", String(rows.length)), ...REASONS.map((r, i) => box(r, String(counts[i]))), box("Requested total", priced.length ? money(sum(priced, "price")) : "—"));
  bars($("missedHours"), Array.from({ length: 24 }, (_, h) => {
    const at = rows.filter(r => r.hour === h);
    return { label: h % 3 ? "" : hourName(h), parts: tally(at), future: range === "Today" && future(latestDay(), h), tip: hourRange(h) + "\n" + tallyText(at) };
  }));
  const ym = range === "Today" ? latestDay().slice(0, 7) : chosenMonth();
  $("missedHeatTitle").textContent = "Time activity · " + keyTitle(ym);
  heat($("missedHeat"), ym, (day, h) => { const at = all.filter(r => r.day === day && r.hour === h); return { value: at.length, tip: tallyText(at) }; });
  $("missed").replaceChildren(...(rows.length ? rows.map(m => {
    const item = el("li"), left = el("div");
    left.append(el("b", m.item || "Item not written"), el("br"), el("span", m.reason + " · " + dayTitle(m.day) + " " + hourName(m.hour)));
    item.append(left, el("b", m.price == null ? "" : money(m.price)));
    return item;
  }) : [el("li", "No missed customers in this period.")]));
}

function showStaff() {
  const staff = report && report.data.staff, body = $("staffBody");
  for (const button of $("staffTabs").children) button.classList.toggle("on", button.textContent === staffTab);
  for (const button of $("spans").children) button.classList.toggle("on", button.textContent === span);
  $("person").hidden = staffTab === "Ranking";
  $("spans").hidden = staffTab !== "Attendance";
  $("staffTo").hidden = staffTab !== "Ranking";
  if (!staff) return body.replaceChildren(el("p", "Update MIZU POS on the shop PC to see staff reports.", "empty"));
  const id = Number($("person").value || -1), day = $("staffDay").value || latestDay(), card = el("div", undefined, "card");
  const note = el("small", "Staff records of the last 62 days.");

  if (staffTab === "Attendance") {
    const prefix = day.slice(0, span === "Day" ? 10 : span === "Month" ? 7 : 4);
    const events = staff.events.filter(e => e.s === id).map(e => ({ ...e, local: pkt(e.at) })).sort((a, b) => a.local.localeCompare(b.local));
    let away = null;
    const rows = [];
    for (const e of events) {
      let detail = e.ok === true ? "On time" : e.ok === false ? "Late" : "";
      if (e.kind === "Away") away = e;
      if (e.kind === "Return" && away) { detail = Math.round((Date.parse(e.at) - Date.parse(away.at)) / 60000) + " min away"; away = null; }
      if (e.local.startsWith(prefix)) rows.push([e.what, (span === "Day" ? "" : dayTitle(e.local.slice(0, 10)) + " ") + e.local.slice(11, 16), detail]);
    }
    card.append(el("h2", "Timing report · " + (span === "Year" ? prefix : keyTitle(prefix))), table(["Activity", "Timing", "Details"], rows, "No saved records"), note);
    return body.replaceChildren(card);
  }

  if (staffTab === "Tasks & Reviews") {
    const reviews = staff.reviews.filter(r => r.s === id), today = reviews.find(r => r.day === day), tasks = today ? today.tasks : [];
    const list = el("ul", undefined, "files");
    list.append(...tasks.map(t => el("li", (t.d ? "✓ " : "○ ") + t.t)));
    card.append(el("h2", "Task completion · " + dayTitle(day)), el("div", tasks.length ? tasks.filter(t => t.d).length + " of " + tasks.length : "—", "big"), list,
      el("p", "Satisfaction: " + (today && today.rating != null ? FACES[today.rating] : "not rated")));
    const history = el("div", undefined, "card");
    history.append(el("h2", "Saved review history"), table(["Date", "Tasks", "Satisfaction"],
      reviews.map(r => [dayTitle(r.day), r.tasks.filter(t => t.d).length + " of " + r.tasks.length, r.rating == null ? "—" : FACES[r.rating]]), "No saved reviews yet."), note);
    return body.replaceChildren(card, history);
  }

  const to = $("staffTo").value || latestDay(), from = $("staffDay").value || to.slice(0, 8) + "01";
  const percent = v => v == null ? "—" : Math.round(v) + "%";
  const scores = staff.people.map((p, i) => {
    const tasks = staff.reviews.filter(r => r.s === i && r.day >= from && r.day <= to).flatMap(r => r.tasks);
    const arrivals = staff.events.filter(e => e.s === i && e.ok != null && pkt(e.at).slice(0, 10) >= from && pkt(e.at).slice(0, 10) <= to);
    const t = tasks.length ? 100 * tasks.filter(x => x.d).length / tasks.length : null, on = arrivals.length ? 100 * arrivals.filter(x => x.ok).length / arrivals.length : null;
    return { name: p.name, t, on, score: t != null && on != null ? t * 0.7 + on * 0.3 : null };
  }).sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.name.localeCompare(b.name));
  card.append(el("h2", "Staff ranking · " + dayTitle(from) + " to " + dayTitle(to)), el("p", "Formula: Tasks (70%) + On-time arrivals (30%)", "empty"),
    table(["Rank", "Employee", "Tasks", "On-time", "Score"], scores.map((s, i) => [s.score == null ? "—" : i + 1, s.name, percent(s.t), percent(s.on), s.score == null ? "Not enough data" : percent(s.score)]), "No employees saved yet."), note);
  body.replaceChildren(card);
}

function showReports() {
  const keys = range === "This month" ? buckets().filter(k => rowFor(k)) : range === "Today" ? [latestDay()] : buckets();
  $("rows").replaceChildren(...keys.slice().reverse().map(key => {
    const row = rowFor(key) || {}, tr = el("tr");
    tr.append(el("td", keyTitle(key)), el("td", String(row.bills || 0)), el("td", money(row.net)));
    return tr;
  }));
}

function showRange() {
  if (!report) return;
  for (const button of $("ranges").children) button.classList.toggle("on", button.textContent === range);
  showAnalytics(); showMissed(); showReports();
}

function show() {
  signedIn();
  if (session) {
    $("who").textContent = $("meName").textContent = session.email;
    $("initial").textContent = session.email[0].toUpperCase();
  }
  if (!report) { $("updated").textContent = "No data yet. Open MIZU POS on the shop PC while online."; return; }
  const data = report.data, days = data.days || [], today = days[0] || {};
  data.days = days; data.months = data.months || [];
  $("shop").textContent = $("shopName").textContent = data.shop || "MIZU";
  $("updated").textContent = "Shop PC updated " + new Date(report.updated_at).toLocaleString();
  $("netLabel").textContent = today.k === pkt().slice(0, 10) ? "Today's sale" : "Sale on " + today.k;
  $("day").textContent = today.k || "";
  $("net").textContent = money(today.net);
  $("bills").textContent = (today.bills || 0) + " bills";
  overview(days);
  bars($("chart"), days.slice(0, 14).reverse().map(d => ({ label: d.k.slice(8), parts: [d.net], tip: dayTitle(d.k) + "\n" + money3(d) })));
  pickers();
  showRange();
  showStaff();
  const missed = missedRows().slice(0, 4);
  $("latest").replaceChildren(...(missed.length ? missed.map(m => tipped(el("li", m.item || m.reason), m.reason + "\n" + dayTitle(m.day) + " " + hourName(m.hour) + (m.price == null ? "" : "\n" + money(m.price)))) : [el("li", "Nothing yet")]));
}

function overview(days) {
  const today = days[0] || {}, parts = [["Cash", "cash"], ["Card", "card"], ["Online", "online"], ["Unclassified", "other"], ["Discounts", "discount"]];
  const top = Math.max(1, ...parts.map(([, key]) => Number(today[key] || 0)));
  $("flow").replaceChildren(...parts.map(([name, key]) => {
    const row = tipped(el("div", undefined, "row"), name + " on " + (today.k ? dayTitle(today.k) : "—") + "\n" + money(today[key])), track = el("div", undefined, "track"), bar = el("div", money(today[key]), "bar");
    bar.style.width = Math.max(0, Number(today[key] || 0) / top * 100) + "%";
    track.append(bar); row.append(el("span", name), track);
    return row;
  }));
  const week = days.slice(0, 7), before = days.slice(7, 14), old = sum(before, "net");
  $("trend").textContent = old > 0 ? ((sum(week, "net") - old) / old * 100).toFixed(1) + "%" : "—";
  const peak = Math.max(1, ...days.slice(0, 14).map(d => d.net));
  const line = rows => rows.slice().reverse().map((d, i) => (i ? "L" : "M") + (i * 280 / 6).toFixed(1) + " " + (94 - d.net / peak * 88).toFixed(1)).join(" ");
  const paths = $("wave").querySelectorAll("path");
  paths[0].setAttribute("d", line(week)); paths[1].setAttribute("d", line(before));
  $("waveTips").replaceChildren(...week.slice().reverse().map((d, i) => {
    const earlier = before.slice().reverse()[i];
    return tipped(el("i"), dayTitle(d.k) + "\n" + money(d.net) + (earlier ? "\nWeek before: " + money(earlier.net) : ""));
  }));
  $("legend").replaceChildren(...parts.slice(0, 3).map(([name, key]) => { const item = el("li"); item.append(el("span", name), el("b", money(sum(week, key)))); return item; }));
  const month = days.slice(0, 30), count = sum(month, "bills");
  $("stats").replaceChildren(...[["30 day sale", money(sum(month, "net"))], ["30 day bills", String(count)], ["Average bill", money(count ? sum(month, "net") / count : 0)]]
    .map(([name, value]) => { const b = el("div"); b.append(el("small", name), el("b", value)); return b; }));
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

function go(page) {
  $("title").textContent = { today: "Home", analytics: "Analytics", missed: "Customer Missed", staff: "Staff", reports: "Reports", settings: "Settings" }[page];
  $("filters").hidden = !["analytics", "missed", "reports"].includes(page);
  $("tip").hidden = true;
  for (const section of document.querySelectorAll("section")) section.hidden = section.dataset.page !== page;
  for (const button of document.querySelectorAll("nav button")) button.classList.toggle("on", button.dataset.go === page);
}
function signedIn() { $("login").hidden = true; $("app").hidden = false; }
function signedOut(message = "") { keep(null); report = null; $("app").hidden = true; $("login").hidden = false; $("error").textContent = message; }

function demoReport() {
  const row = (k, net) => ({ k, net, cash: net * .4, card: net * .3, online: net * .3, other: 0, discount: net * .02, bills: Math.round(net / 1100), ex: 1, rt: 0, rp: 0 });
  const ago = i => pkt(new Date(Date.now() - i * 864e5).toISOString()).slice(0, 10);
  const days = Array.from({ length: 186 }, (_, i) => row(ago(i), 4000 + (i * 2711) % 9000));
  const months = Array.from({ length: 60 }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); return row(d.toLocaleDateString("en-CA").slice(0, 7), 150000 + (i * 37000) % 90000); });
  const hours = days.slice(0, 40).flatMap((d, i) => [13, 15, 17, 20].map((h, n) => [d.k, h, 900 + ((i + n) * 613) % 3000, 1 + n % 3, 20]));
  const missed = Array.from({ length: 30 }, (_, i) => ({ at: new Date(Date.now() - i * 31e6).toISOString(), item: ["Black hoodie", "Blue jeans", "White shirt"][i % 3], price: 1500 + i * 100, reason: REASONS[i % 3] }));
  const at = (i, time) => ago(i) + "T" + time + ":00+05:00";
  const staff = {
    people: [{ name: "Demo Ali", active: true }, { name: "Demo Sara", active: true }],
    events: [0, 1, 2].flatMap(i => [{ s: 0, at: at(i, "10:05"), what: "Coming Time", kind: "In", ok: i > 0 }, { s: 0, at: at(i, "13:00"), what: "Break", kind: "Away", ok: null }, { s: 0, at: at(i, "13:25"), what: "Return", kind: "Return", ok: null }, { s: 1, at: at(i, "10:00"), what: "Coming Time", kind: "In", ok: true }]),
    reviews: [0, 1, 2].map(i => ({ s: 0, day: ago(i), rating: 2, tasks: [{ t: "Clean the counter", d: true }, { t: "Check stock", d: i > 0 }] }))
  };
  return { updated_at: new Date().toISOString(), data: { shop: "Demo Shop", days, months, hours, missed, staff } };
}
function choice(into, names, pick) {
  for (const name of names) { const button = el("button", name); button.type = "button"; button.onclick = () => pick(name); $(into).append(button); }
}
choice("heatKind", ["Sales PKR", "Active bills"], name => { heatBills = name === "Active bills"; if (report) showAnalytics(); });
choice("staffTabs", ["Attendance", "Tasks & Reviews", "Ranking"], name => { staffTab = name; $("staffDay").value = $("staffTo").value = ""; if (report) showStaff(); });
choice("spans", ["Day", "Month", "Year"], name => { span = name; if (report) showStaff(); });
$("person").onchange = $("staffDay").onchange = $("staffTo").onchange = () => { if (report) showStaff(); };
$("heatMonth").onchange = () => { if (report) showAnalytics(); };
for (const name of RANGES) {
  const button = el("button", name); button.type = "button";
  button.onclick = () => { range = name; showRange(); };
  $("ranges").append(button);
}
$("month").onchange = $("year").onchange = showRange;
for (const button of document.querySelectorAll("nav button")) button.onclick = () => go(button.dataset.go);
$("refresh").onclick = load;
$("logout").onclick = async () => { try { await call("/auth/v1/logout?scope=local", { method: "POST" }); } catch {} signedOut(); };
$("login").onsubmit = async event => {
  event.preventDefault();
  $("error").textContent = "";
  try {
    session = null;
    keep(await call("/auth/v1/token?grant_type=password", { method: "POST", body: JSON.stringify({ email: $("email").value.trim(), password: $("password").value }) }));
    $("password").value = "";
    signedIn(); load();
  } catch (error) { $("error").textContent = error.message; }
};
// The plan line is optional: the reports work without it.
async function plan() {
  try {
    const subs = await call("/rest/v1/mizu_subscriptions?select=status,plan_code,valid_until&limit=1");
    if (subs[0]) $("plan").textContent = subs[0].plan_code + " · " + subs[0].status;
  } catch { $("plan").textContent = "Not available"; }
}

go("today");
if (demo || session) { signedIn(); load(); if (!demo) plan(); } else signedOut();
if ("serviceWorker" in navigator && !demo) navigator.serviceWorker.register("sw.js");
