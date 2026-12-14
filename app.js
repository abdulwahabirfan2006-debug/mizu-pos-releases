"use strict";
// The publishable key is made to be public; row level security decides what a signed-in user can read.
const SERVER = "https://vmaaemnrctlvacqhustc.supabase.co", KEY = "sb_publishable_QwoIbjLGRaIvdcf8amnuig_nqgPD9j3";
const $ = id => document.getElementById(id);
const demo = location.hostname === "localhost" && location.search === "?demo";
let session = JSON.parse(localStorage.getItem("mizu-session") || "null"), report = null, range = "Today";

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
function show() {
  signedIn();
  if (session) {
    $("who").textContent = $("meName").textContent = session.email;
    $("initial").textContent = session.email[0].toUpperCase();
  }
  if (!report) { $("updated").textContent = "No data yet. Open MIZU POS on the shop PC while online."; return; }
  const data = report.data, days = data.days || [], today = days[0] || {};
  $("shop").textContent = $("shopName").textContent = data.shop || "MIZU";
  $("updated").textContent = "Shop PC updated " + new Date(report.updated_at).toLocaleString();
  // "Today" is the newest day the shop PC sent; say so when that is not the current date in Pakistan.
  const now = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
  $("netLabel").textContent = today.k === now ? "Today's sale" : "Sale on " + today.k;
  $("day").textContent = today.k || "";
  $("net").textContent = money(today.net);
  $("bills").textContent = (today.bills || 0) + " bills";
  overview(days);
  const last = days.slice(0, 14).reverse(), top = Math.max(1, ...last.map(d => d.net));
  $("chart").replaceChildren(...last.map(d => {
    const column = el("div"), bar = el("i");
    bar.style.height = Math.max(0, d.net / top * 100) + "%";
    column.title = d.k + " " + money(d.net);
    column.append(bar, el("span", d.k.slice(8)));
    return column;
  }));
  pickers();
  showRange();
  const missed = data.missed || [];
  $("missed").replaceChildren(...(missed.length ? missed.map(m => {
    const item = el("li"), left = el("div");
    left.append(el("b", m.item || "Item not written"), el("br"), el("span", m.reason + " · " + new Date(m.at).toLocaleDateString()));
    item.append(left, el("b", m.price == null ? "" : money(m.price)));
    return item;
  }) : [el("li", "No missed customers saved.")]));
  $("latest").replaceChildren(...(missed.length ? missed.slice(0, 4).map(m => el("li", m.item || m.reason)) : [el("li", "Nothing yet")]));
}

const sum = (rows, key) => rows.reduce((total, r) => total + Number(r[key] || 0), 0);

function overview(days) {
  const today = days[0] || {}, parts = [["Cash", "cash"], ["Card", "card"], ["Online", "online"], ["Unclassified", "other"], ["Discounts", "discount"]];
  const top = Math.max(1, ...parts.map(([, key]) => Number(today[key] || 0)));
  $("flow").replaceChildren(...parts.map(([name, key]) => {
    const row = el("div", undefined, "row"), track = el("div", undefined, "track"), bar = el("div", money(today[key]), "bar");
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
  $("legend").replaceChildren(...parts.slice(0, 3).map(([name, key]) => { const item = el("li"); item.append(el("span", name), el("b", money(sum(week, key)))); return item; }));
  const month = days.slice(0, 30), bills = sum(month, "bills");
  $("stats").replaceChildren(...[["30 day sale", money(sum(month, "net"))], ["30 day bills", String(bills)], ["Average bill", money(bills ? sum(month, "net") / bills : 0)]]
    .map(([name, value]) => { const box = el("div"); box.append(el("small", name), el("b", value)); return box; }));
}

const RANGES = ["Today", "This month", "Last 3 months", "Last 6 months", "1 Year"];
const monthName = (m, style) => new Date(2000, m - 1, 1).toLocaleDateString("en", { month: style });

// The same periods as the PC app's Analytics, counted back from the chosen month and year. Rows are newest first.
function period() {
  const days = report.data.days || [], months = report.data.months || [];
  const key = $("year").value + "-" + $("month").value, at = months.findIndex(m => m.k === key);
  if (range === "Today") return days.slice(0, 1);
  if (range === "1 Year") return months.filter(m => m.k.startsWith($("year").value));
  if (at < 0) return [];
  if (range === "This month") return at < 2 ? days.filter(d => d.k.startsWith(key)) : [months[at]];
  return months.slice(at, at + (range === "Last 3 months" ? 3 : 6));
}

function pickers() {
  const months = report.data.months || [], month = $("month").value, year = $("year").value;
  if (!months.length) return;
  const option = (value, text) => { const o = el("option", text); o.value = value; return o; };
  $("month").replaceChildren(...Array.from({ length: 12 }, (_, i) => option(String(i + 1).padStart(2, "0"), monthName(i + 1, "long"))));
  $("year").replaceChildren(...[...new Set(months.map(m => m.k.slice(0, 4)))].map(y => option(y, y)));
  $("month").value = month || months[0].k.slice(5);
  $("year").value = year || months[0].k.slice(0, 4);
}

function box(name, value) { const c = el("div", undefined, "card"); c.append(el("small", name), el("b", value)); return c; }

function bars(into, rows) {
  const list = rows.slice().reverse(), top = Math.max(1, ...list.map(r => r.net));
  into.replaceChildren(...list.map(r => {
    const column = el("div"), bar = el("i");
    bar.style.height = Math.max(0, r.net / top * 100) + "%";
    column.title = r.k + " " + money(r.net);
    column.append(bar, el("span", r.k.length > 7 ? r.k.slice(8) : monthName(Number(r.k.slice(5)), "short")));
    return column;
  }));
}

function showRange() {
  if (!report) return;
  const rows = period();
  $("heads").replaceChildren(box("Net sales", money(sum(rows, "net"))), box("Active bills", String(sum(rows, "bills"))), box("Discounts given", money(sum(rows, "discount"))));
  $("pays").replaceChildren(...[["Cash", "cash"], ["Card", "card"], ["Online", "online"], ["Unclassified", "other"]].map(([name, key]) => box(name, money(sum(rows, key)))));
  // The shop PC sends no hourly figures yet, so "Today" draws the last 7 days.
  $("chartTitle").textContent = range === "Today" ? "Last 7 days" : range + " sales";
  bars($("periodChart"), range === "Today" ? (report.data.days || []).slice(0, 7) : rows);
  $("rows").replaceChildren(...rows.map(r => {
    const tr = el("tr");
    tr.append(el("td", r.k), el("td", String(r.bills)), el("td", money(r.net)));
    return tr;
  }));
  for (const button of $("ranges").children) button.classList.toggle("on", button.textContent === range);
}
function go(page) {
  $("title").textContent = { today: "Home", analytics: "Analytics", reports: "Reports", missed: "Customer Missed", settings: "Settings" }[page];
  $("filters").hidden = page !== "analytics" && page !== "reports";
  for (const section of document.querySelectorAll("section")) section.hidden = section.dataset.page !== page;
  for (const button of document.querySelectorAll("nav button")) button.classList.toggle("on", button.dataset.go === page);
}
function signedIn() { $("login").hidden = true; $("app").hidden = false; }
function signedOut(message = "") { keep(null); report = null; $("app").hidden = true; $("login").hidden = false; $("error").textContent = message; }

function demoReport() {
  const row = (k, net) => ({ k, net, cash: net * .4, card: net * .3, online: net * .3, other: 0, discount: net * .02, bills: Math.round(net / 1100) });
  const days = Array.from({ length: 62 }, (_, i) => row(new Date(Date.now() - i * 864e5).toLocaleDateString("en-CA"), 4000 + (i * 2711) % 9000));
  const months = Array.from({ length: 24 }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); return row(d.toLocaleDateString("en-CA").slice(0, 7), 150000 + (i * 37000) % 90000); });
  return { updated_at: new Date().toISOString(), data: { shop: "Demo Shop", days, months, missed: [{ at: new Date().toISOString(), item: "Black hoodie", price: 3500, reason: "Price is high" }] } };
}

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
