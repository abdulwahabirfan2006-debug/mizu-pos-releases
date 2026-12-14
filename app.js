"use strict";
// The publishable key is made to be public; row level security decides what a signed-in user can read.
const SERVER = "https://vmaaemnrctlvacqhustc.supabase.co", KEY = "sb_publishable_QwoIbjLGRaIvdcf8amnuig_nqgPD9j3";
const $ = id => document.getElementById(id);
const demo = location.hostname === "localhost" && location.search === "?demo";
let session = JSON.parse(localStorage.getItem("mizu-session") || "null"), report = null, range = "7 days";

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
function cards(into, t) {
  into.replaceChildren(...[["Cash", t.cash], ["Card", t.card], ["Online", t.online], ["Unclassified", t.other], ["Discounts", t.discount]]
    .map(([name, value]) => { const c = el("div", undefined, "card"); c.append(el("small", name), el("b", money(value))); return c; }));
}

function show() {
  signedIn();
  if (session) $("who").textContent = session.email;
  if (!report) { $("updated").textContent = "No data yet. Open MIZU POS on the shop PC while online."; return; }
  const data = report.data, days = data.days || [], today = days[0] || {};
  $("shop").textContent = $("shopName").textContent = data.shop || "MIZU";
  $("updated").textContent = "Shop PC updated " + new Date(report.updated_at).toLocaleString();
  // "Today" is the newest day the shop PC sent; say so when that is not the current date in Pakistan.
  const now = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
  document.querySelector(".hero small").textContent = today.k === now ? "Today's sale" : "Sale on " + today.k;
  $("net").textContent = money(today.net);
  $("bills").textContent = (today.bills || 0) + " bills";
  cards($("todayCards"), today);
  const last = days.slice(0, 14).reverse(), top = Math.max(1, ...last.map(d => d.net));
  $("chart").replaceChildren(...last.map(d => {
    const column = el("div"), bar = el("i");
    bar.style.height = Math.max(0, d.net / top * 100) + "%";
    column.title = d.k + " " + money(d.net);
    column.append(bar, el("span", d.k.slice(8)));
    return column;
  }));
  showRange();
  const missed = data.missed || [];
  $("missed").replaceChildren(...(missed.length ? missed.map(m => {
    const item = el("li"), left = el("div");
    left.append(el("b", m.item || "Item not written"), el("br"), el("span", m.reason + " · " + new Date(m.at).toLocaleDateString()));
    item.append(left, el("b", m.price == null ? "" : money(m.price)));
    return item;
  }) : [el("li", "No missed customers saved.")]));
}

function showRange() {
  const data = report.data, monthly = range.includes("month") && range !== "This month";
  const rows = range === "7 days" ? data.days.slice(0, 7)
    : range === "30 days" ? data.days.slice(0, 30)
    : range === "This month" ? data.days.filter(d => d.k.startsWith(data.days[0].k.slice(0, 7)))
    : data.months.slice(0, range === "6 months" ? 6 : 12);
  const total = {};
  for (const key of ["net", "cash", "card", "online", "other", "discount", "bills"]) total[key] = rows.reduce((sum, r) => sum + r[key], 0);
  cards($("rangeCards"), total);
  const sum = el("div", undefined, "card");
  sum.append(el("small", "Total sale"), el("b", money(total.net)));
  $("rangeCards").prepend(sum);
  $("rows").replaceChildren(...rows.filter(r => monthly ? r.bills || r.net : true).map(r => {
    const tr = el("tr");
    tr.append(el("td", r.k), el("td", String(r.bills)), el("td", money(r.net)));
    return tr;
  }));
  for (const button of $("ranges").children) button.classList.toggle("on", button.textContent === range);
}

function go(page) {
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

for (const name of ["7 days", "30 days", "This month", "6 months", "12 months"]) {
  const button = el("button", name); button.type = "button";
  button.onclick = () => { range = name; if (report) showRange(); };
  $("ranges").append(button);
}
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
