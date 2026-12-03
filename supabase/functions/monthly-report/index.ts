// Supabase Edge Function: monthly-report
// Builds a PDF summary of one month (finance, customers, invoices, screening) and emails it to the owner.
// Called (a) by the monthly schedule, (b) by the "Monthly report" button in the portal.
import { PDFDocument, StandardFonts, rgb } from "npm:pdf-lib@1.17.1";
import { createClient } from "npm:@supabase/supabase-js@2";

const OWNER = "assuregoldsg1@gmail.com";
const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const GOLD = rgb(0.72, 0.53, 0.18), INK = rgb(0.11, 0.09, 0.08), SOFT = rgb(0.42, 0.38, 0.34), RED = rgb(0.7, 0.23, 0.23), GREEN = rgb(0.18, 0.49, 0.36);

const money = (n: number) => "S$" + (Number(n) || 0).toLocaleString("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (n: any) => Number(n) || 0;
const maskId = (s: any) => { s = String(s || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase(); return s.length > 4 ? s[0] + "*".repeat(s.length - 4) + s.slice(-3) : s; };
const normName = (s: any) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter((t) => t && !["so", "do", "bin", "binti", "bte", "binte", "a", "s", "d", "o", "l", "p", "b", "ap", "al"].includes(t));
const pad = (n: number) => String(n).padStart(2, "0");
function clip(s: any, n: number) { s = String(s == null ? "" : s).replace(/[\u2013\u2014]/g, "-").replace(/\u2026/g, "...").replace(/[\u2018\u2019]/g, "'").replace(/[^\x20-\x7E\xA0-\xFF]/g, "?"); return s.length > n ? s.slice(0, n - 1) + "…" : s; }

export function monthBounds(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
  return { y, m, from: `${y}-${pad(m)}-01`, to: `${ny}-${pad(nm)}-01`, fromTs: `${y}-${pad(m)}-01T00:00:00+08:00`, toTs: `${ny}-${pad(nm)}-01T00:00:00+08:00`, days: new Date(y, m, 0).getDate() };
}
export function prevMonthSGT(now = new Date()) {
  const s = new Date(now.getTime() + 8 * 3600000); let y = s.getUTCFullYear(), m = s.getUTCMonth(); // m = current month index (0-based) -> previous month is m (1-based)
  if (m === 0) { y -= 1; m = 12; }
  return `${y}-${pad(m)}`;
}

/* ---------------- data -> numbers ---------------- */
export function summarise(d: any, ym: string) {
  const B = monthBounds(ym);
  const cust: Record<string, any> = {}; d.customers.forEach((c: any) => (cust[c.id] = c));
  const nameOf = (id: string) => (cust[id] && cust[id].full_name) || "—";
  const tx = d.txns.filter((t: any) => String(t.txn_date || t.created_at).slice(0, 10) >= B.from && String(t.txn_date || t.created_at).slice(0, 10) < B.to);
  const prevTx = d.prevTxns;
  const sum = (a: any[]) => a.reduce((s, t) => s + num(t.amount_sgd), 0);
  const buys = tx.filter((t: any) => t.txn_type === "buy"), sells = tx.filter((t: any) => t.txn_type === "sell");
  const gram = (a: any[]) => a.reduce((s, t) => s + num(t.weight_g), 0);
  const wBuys = buys.filter((t: any) => num(t.weight_g) > 0);
  const daily = Array.from({ length: B.days }, () => ({ buy: 0, sell: 0 }));
  tx.forEach((t: any) => { const day = parseInt(String(t.txn_date || t.created_at).slice(8, 10), 10) - 1; if (daily[day]) daily[day][t.txn_type === "buy" ? "buy" : "sell"] += num(t.amount_sgd); });
  const per: Record<string, any> = {};
  tx.forEach((t: any) => { const k = t.customer_id || "?"; per[k] = per[k] || { name: nameOf(k), n: 0, total: 0 }; per[k].n++; per[k].total += num(t.amount_sgd); });
  const top = Object.values(per).sort((a: any, b: any) => b.total - a.total).slice(0, 5);
  const newCust = d.customers.filter((c: any) => c.created_at >= B.fromTs && c.created_at < B.toTs || (String(c.created_at).slice(0, 10) >= B.from && String(c.created_at).slice(0, 10) < B.to));
  const inv = d.invoices.filter((i: any) => String(i.invoice_date || i.created_at).slice(0, 10) >= B.from && String(i.invoice_date || i.created_at).slice(0, 10) < B.to);
  const log = d.screenLog.filter((l: any) => String(l.created_at).slice(0, 10) >= B.from && String(l.created_at).slice(0, 10) < B.to);
  // customers who dealt this month with no screening record (name or ID), looking back 31 days
  const logsForMatch = d.screenLog;
  const unscreened = Object.keys(per).filter((id) => {
    const c = cust[id]; if (!c) return false; const tk = normName(c.full_name).sort().join(" "); const mid = maskId(c.id_number);
    return !logsForMatch.some((l: any) => (l.query_name && normName(l.query_name).sort().join(" ") === tk && tk) || (l.query_id_masked && mid && l.query_id_masked === mid));
  }).map((id) => cust[id].full_name);
  const codes = d.codes.filter((c: any) => String(c.created_at).slice(0, 10) >= B.from && String(c.created_at).slice(0, 10) < B.to);
  const yb = d.ytd.filter((t: any) => t.txn_type === "buy").reduce((s: number, t: any) => s + num(t.amount_sgd), 0), ys = d.ytd.filter((t: any) => t.txn_type !== "buy").reduce((s: number, t: any) => s + num(t.amount_sgd), 0);
  const ytdRev = { bought: yb, sold: ys, revenue: yb + ys, n: d.ytd.length };
  return {
    ytdRev, B, tx, buys, sells, nBuy: buys.length, nSell: sells.length, bought: sum(buys), sold: sum(sells), net: sum(sells) - sum(buys),
    gBuy: gram(buys), gSell: gram(sells), avgBuyPerG: wBuys.length ? sum(wBuys) / gram(wBuys) : 0, daily, top, nameOf,
    prev: { n: prevTx.length, bought: sum(prevTx.filter((t: any) => t.txn_type === "buy")), sold: sum(prevTx.filter((t: any) => t.txn_type === "sell")) },
    newCust, totalCust: d.customers.length, inv, invTotal: inv.reduce((s: number, i: any) => s + num(i.total), 0), log,
    logClear: log.filter((l: any) => l.result === "clear").length, logPossible: log.filter((l: any) => l.result === "possible").length, logMatch: log.filter((l: any) => l.result === "match").length,
    unscreened, lists: d.lists, codesMade: codes.length, codesUsed: codes.filter((c: any) => c.used || c.customer_id).length,
  };
}

/* ---------------- PDF ---------------- */
export async function buildPdf(S: any, ym: string) {
  const pdf = await PDFDocument.create(); const F = await pdf.embedFont(StandardFonts.Helvetica), FB = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 595, H = 842, M = 42; let page: any, y = 0, pageNo = 0;
  const label = `${MONTHS[S.B.m - 1]} ${S.B.y}`;
  const newPage = () => { page = pdf.addPage([W, H]); pageNo++; y = H - 50;
    page.drawText("Assure Gold  ·  Monthly report  ·  " + label, { x: M, y: H - 28, size: 8, font: F, color: SOFT });
    page.drawText("Confidential · page " + pageNo, { x: W - M - 70, y: 22, size: 8, font: F, color: SOFT }); };
  const need = (h: number) => { if (y - h < 45) newPage(); };
  const text = (t: string, x: number, size = 10, font = F, color = INK) => page.drawText(clip(t, 200), { x, y, size, font, color });
  const h2 = (t: string) => { need(60); y -= 14; page.drawRectangle({ x: M, y: y - 4, width: 3, height: 16, color: GOLD }); text(t, M + 10, 14, FB); y -= 24; };
  const kv = (pairs: [string, string, any?][]) => { const w = (W - 2 * M) / pairs.length; need(52);
    pairs.forEach((p, i) => { const x = M + i * w; page.drawText(p[0].toUpperCase(), { x, y, size: 7.5, font: FB, color: SOFT }); page.drawText(clip(p[1], 22), { x, y: y - 18, size: 15, font: FB, color: p[2] || INK }); }); y -= 42; };
  const row = (cols: string[], xs: number[], opt: any = {}) => { need(16); cols.forEach((c, i) => { const right = opt.right && opt.right.includes(i); const t = clip(c, opt.max ? opt.max[i] : 40);
      const x = right ? xs[i] - (opt.bold ? FB : F).widthOfTextAtSize(t, 9) : xs[i]; page.drawText(t, { x, y, size: 9, font: opt.bold ? FB : F, color: opt.color || INK }); });
    if (opt.bold) page.drawLine({ start: { x: M, y: y - 4 }, end: { x: W - M, y: y - 4 }, thickness: 0.6, color: GOLD }); y -= 15; };
  const note = (t: string, color = SOFT) => { need(16); text(t, M, 9, F, color); y -= 14; };
  const pct = (a: number, b: number) => (b ? ((a - b) / b * 100 >= 0 ? "+" : "") + Math.round((a - b) / b * 100) + "% vs last month" : "no data last month");

  newPage();
  page.drawText("ASSURE GOLD", { x: M, y: y, size: 9, font: FB, color: GOLD }); y -= 28;
  page.drawText(label, { x: M, y, size: 28, font: FB, color: INK }); y -= 22;
  text("Monthly business summary · generated " + new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10) + " (SGT)", M, 9, F, SOFT); y -= 10;

  need(80); page.drawRectangle({ x: M, y: y - 44, width: W - 2 * M, height: 62, color: rgb(0.98, 0.95, 0.88), borderColor: GOLD, borderWidth: 0.8 });
  page.drawText(`TOTAL REVENUE YEAR TO DATE (JAN - ${MONTHS[S.B.m - 1].toUpperCase().slice(0, 3)} ${S.B.y})`, { x: M + 12, y: y + 2, size: 8, font: FB, color: SOFT });
  page.drawText(money(S.ytdRev.revenue), { x: M + 12, y: y - 22, size: 24, font: FB, color: GOLD });
  page.drawText(`Bought ${money(S.ytdRev.bought)} + Sold ${money(S.ytdRev.sold)}  |  ${S.ytdRev.n} deals`, { x: M + 12, y: y - 38, size: 8.5, font: F, color: SOFT }); y -= 66;

  h2("Financial summary");
  kv([["Transactions", String(S.tx.length)], ["Bought from customers", money(S.bought), RED], ["Sold to customers", money(S.sold), GREEN]]);
  kv([["Net cash flow", (S.net < 0 ? "-" : "") + money(Math.abs(S.net)), S.net < 0 ? RED : GREEN], ["Grams bought", S.gBuy.toFixed(2) + " g"], ["Avg paid per gram", S.avgBuyPerG ? money(S.avgBuyPerG) : "—"]]);
  note(`Bought: ${S.nBuy} deals (${pct(S.bought, S.prev.bought)})   ·   Sold: ${S.nSell} deals (${pct(S.sold, S.prev.sold)})   ·   Total deals ${pct(S.tx.length, S.prev.n)}`);
  // daily chart
  need(110); const cw = W - 2 * M, ch = 70, max = Math.max(1, ...S.daily.map((d: any) => Math.max(d.buy, d.sell))), bw = cw / S.daily.length; y -= 6;
  S.daily.forEach((d: any, i: number) => { const x = M + i * bw;
    if (d.buy) page.drawRectangle({ x: x + 1, y: y - ch, width: bw / 2 - 1, height: Math.max(1, d.buy / max * ch), color: RED });
    if (d.sell) page.drawRectangle({ x: x + bw / 2, y: y - ch, width: bw / 2 - 1, height: Math.max(1, d.sell / max * ch), color: GREEN });
    if ((i + 1) % 5 === 0 || i === 0) page.drawText(String(i + 1), { x: x + 1, y: y - ch - 10, size: 7, font: F, color: SOFT }); });
  page.drawLine({ start: { x: M, y: y - ch }, end: { x: W - M, y: y - ch }, thickness: 0.5, color: SOFT });
  y -= ch + 22; note("Daily amounts: red = bought from customers, green = sold to customers (tallest bar " + money(max) + ")");

  h2("Transactions");
  if (!S.tx.length) note("No transactions this month."); else {
    const xs = [M, M + 62, M + 190, M + 360, W - M]; row(["Date", "Customer", "Item", "Type", "Amount"], xs, { bold: true, right: [4], max: [12, 24, 32, 8, 14] });
    S.tx.slice().sort((a: any, b: any) => String(a.txn_date).localeCompare(String(b.txn_date))).forEach((t: any) => {
      const item = (t.item || "") + (t.weight_g ? ` ${num(t.weight_g)}g` : "") + (t.purity ? ` ${t.purity}` : "");
      row([String(t.txn_date || t.created_at).slice(0, 10), S.nameOf(t.customer_id), item, t.txn_type === "buy" ? "Bought" : "Sold", money(t.amount_sgd)], xs, { right: [4], max: [12, 24, 32, 8, 14], color: INK }); }); }

  h2("Customers");
  kv([["New customers verified", String(S.newCust.length)], ["All customers", String(S.totalCust)], ["Codes issued / used", S.codesMade + " / " + S.codesUsed]]);
  if (S.top.length) { note("Top customers by value this month:"); S.top.forEach((t: any) => row([t.name, t.n + (t.n === 1 ? " deal" : " deals"), money(t.total)], [M + 10, M + 260, W - M], { right: [2], max: [34, 10, 14] })); y -= 4; }
  if (S.newCust.length) { note("New customers this month:"); S.newCust.slice(0, 60).forEach((c: any) => row([c.full_name || "—", (c.id_type || "") + " " + maskId(c.id_number), String(c.created_at).slice(0, 10)], [M + 10, M + 260, W - M], { right: [2], max: [34, 24, 12] })); }

  h2("Invoices issued");
  kv([["Invoices", String(S.inv.length)], ["Total value", money(S.invTotal)]]);
  S.inv.slice(0, 60).forEach((i: any) => row([i.invoice_no, i.customer_name || "—", String(i.invoice_date || "").slice(0, 10), money(i.total)], [M + 10, M + 110, M + 330, W - M], { right: [3], max: [14, 34, 12, 14] }));

  h2("Customer screening");
  kv([["Checks run", String(S.log.length)], ["Clear", String(S.logClear), GREEN], ["Possible", String(S.logPossible), S.logPossible ? RED : INK], ["Matches", String(S.logMatch), S.logMatch ? RED : INK]]);
  S.log.filter((l: any) => l.result !== "clear").forEach((l: any) => row([String(l.created_at).slice(0, 10), l.query_name || "—", l.query_id_masked || "", l.result.toUpperCase()], [M + 10, M + 80, M + 300, W - M], { right: [3], max: [12, 32, 16, 10], color: RED }));
  if (S.unscreened.length) { y -= 2; note(`${S.unscreened.length} customer(s) dealt with this month have no matching screening record (by name or ID). Please check:`, RED);
    S.unscreened.slice(0, 40).forEach((n: string) => row([n], [M + 14], { max: [60] })); }
  else if (S.tx.length) note("Every customer dealt with this month has a matching screening record.", GREEN);
  y -= 4; note("Lists currently loaded for screening:");
  if (!S.lists.length) note("No screening lists uploaded.", RED);
  S.lists.forEach((l: any) => { const age = Math.floor((Date.now() - new Date(l.uploaded_at).getTime()) / 86400000);
    row([l.name, "uploaded " + String(l.uploaded_at).slice(0, 10), age + " days old" + (age > 31 ? " - check for update" : "")], [M + 10, M + 220, M + 340], { max: [34, 20, 32], color: age > 31 ? RED : INK }); });

  return await pdf.save();
}

/* ---------------- load + email ---------------- */
async function fetchAll(sb: any, ym: string) {
  const B = monthBounds(ym); const pm = prevMonth(ym); const PB = monthBounds(pm);
  const yStart = `${B.y}-01-01`;
  const [customers, txns, prevTxns, invoices, screenLog, lists, codes, ytd] = await Promise.all([
    sb.from("customers").select("*").limit(5000), sb.from("transactions").select("*").gte("txn_date", B.from).lt("txn_date", B.to).limit(5000),
    sb.from("transactions").select("*").gte("txn_date", PB.from).lt("txn_date", PB.to).limit(5000),
    sb.from("invoices").select("invoice_no,invoice_date,customer_name,total,created_at").gte("invoice_date", B.from).lt("invoice_date", B.to).limit(2000),
    sb.from("screening_log").select("*").gte("created_at", new Date(new Date(B.fromTs).getTime() - 31 * 86400000).toISOString()).lt("created_at", B.toTs).order("created_at", { ascending: false }).limit(5000),
    sb.from("screening_lists").select("id,name,pages,uploaded_at"), sb.from("access_codes").select("*").limit(5000),
    sb.from("transactions").select("txn_type,amount_sgd").gte("txn_date", yStart).lt("txn_date", B.to).limit(50000)]);
  return { customers: customers.data || [], txns: txns.data || [], prevTxns: prevTxns.data || [], invoices: invoices.data || [], screenLog: screenLog.data || [], lists: lists.data || [], codes: codes.data || [], ytd: ytd.data || [] };
}
function prevMonth(ym: string) { const [y, m] = ym.split("-").map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`; }
async function dumpAll(sb: any) {
  const tables = ["customers", "transactions", "invoices", "access_codes", "screening_lists", "screening_log"]; const out: Record<string, any> = { exported_at: new Date().toISOString() }; const counts: Record<string, number> = {};
  for (const t of tables) { let rows: any[] = []; for (let from = 0; ; from += 1000) { const r = await sb.from(t).select("*").range(from, from + 999); if (r.error) { out[t + "_error"] = r.error.message; break; } rows = rows.concat(r.data || []); if (!r.data || r.data.length < 1000) break; } out[t] = rows; counts[t] = rows.length; }
  const json = new TextEncoder().encode(JSON.stringify(out, null, 1));
  const gz = new Uint8Array(await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
  return { gz, counts };
}
function b64(u8: Uint8Array) { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); }

export function emailHtml(S: any, label: string) {
  const net = (S.net < 0 ? "-" : "") + money(Math.abs(S.net));
  return `<div style="font-family:Arial,sans-serif;color:#1c1814;max-width:520px"><h2 style="margin:0 0 4px">Assure Gold · ${label}</h2><p style="color:#6b6258;margin:0 0 16px">Your monthly report is attached as a PDF.</p>
  <div style="background:#faf3e0;border:1px solid #b8862e;border-radius:10px;padding:14px 16px;margin:0 0 16px"><div style="font-size:11px;letter-spacing:.08em;color:#6b6258">TOTAL REVENUE YEAR TO DATE</div><div style="font-size:28px;font-weight:bold;color:#b8862e">${money(S.ytdRev.revenue)}</div><div style="font-size:12px;color:#6b6258">Bought ${money(S.ytdRev.bought)} + Sold ${money(S.ytdRev.sold)} · ${S.ytdRev.n} deals</div></div>
  <table style="border-collapse:collapse;width:100%;font-size:14px">${[["Transactions", S.tx.length], ["Bought from customers", money(S.bought)], ["Sold to customers", money(S.sold)], ["Net cash flow", net], ["New customers", S.newCust.length], ["Invoices issued", S.inv.length], ["Screening checks (matches / possible)", `${S.log.length} (${S.logMatch} / ${S.logPossible})`], ["Customers without a screening record", S.unscreened.length]]
    .map((r) => `<tr><td style="padding:7px 0;border-bottom:1px solid #e9e3d7;color:#6b6258">${r[0]}</td><td style="padding:7px 0;border-bottom:1px solid #e9e3d7;text-align:right;font-weight:bold">${r[1]}</td></tr>`).join("")}</table>
  <p style="color:#6b6258;font-size:13px;margin-top:16px"><b>Data backup attached</b> (.json.gz): ${Object.entries(S.backupCounts || {}).map(([k, v]) => k.replace("_", " ") + " " + v).join(", ")}. Keep this email - it is a full copy of your database.</p>
  <p style="color:#938a7e;font-size:12px;margin-top:8px">Confidential. Contains customer information.</p></div>`;
}

async function handle(req: Request) {
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const secret = Deno.env.get("CRON_SECRET");
  let ok = !!secret && req.headers.get("x-cron-secret") === secret;
  if (!ok) { const jwt = (req.headers.get("authorization") || "").replace(/^Bearer /i, ""); const u = jwt ? await sb.auth.getUser(jwt) : null; ok = !!(u && u.data && u.data.user && u.data.user.email === OWNER); }
  if (!ok) return new Response(JSON.stringify({ error: "Not allowed" }), { status: 401 });
  let body: any = {}; try { body = await req.json(); } catch (_) {}
  const ym = /^\d{4}-\d{2}$/.test(body.month || "") ? body.month : prevMonthSGT();
  const S = summarise(await fetchAll(sb, ym), ym); const pdf = await buildPdf(S, ym); const bk = await dumpAll(sb); S.backupCounts = bk.counts; const label = `${MONTHS[S.B.m - 1]} ${S.B.y}`;
  const key = Deno.env.get("RESEND_API_KEY"); if (!key) return new Response(JSON.stringify({ error: "RESEND_API_KEY is not set" }), { status: 500 });
  const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({ from: Deno.env.get("REPORT_FROM") || "Assure Gold Reports <onboarding@resend.dev>", to: [OWNER], subject: `Assure Gold monthly report — ${label}`, html: emailHtml(S, label), attachments: [{ filename: `AssureGold-Report-${ym}.pdf`, content: b64(pdf) }, { filename: `AssureGold-DATA-BACKUP-${new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)}.json.gz`, content: b64(bk.gz) }] }) });
  const out = await r.text(); if (!r.ok) return new Response(JSON.stringify({ error: "Email failed: " + out }), { status: 502 });
  return new Response(JSON.stringify({ ok: true, month: ym }), { headers: { "Content-Type": "application/json" } });
}
/*SERVE-START*/
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret", "Access-Control-Allow-Methods": "POST, OPTIONS" };
// @ts-ignore
if (typeof Deno !== "undefined" && Deno.serve) Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  let res: Response;
  try { res = await handle(req); } catch (e) { res = new Response(JSON.stringify({ error: String((e as any).message || e) }), { status: 500 }); }
  const h = new Headers(res.headers); Object.entries(CORS).forEach(([k, v]) => h.set(k, v)); if (!h.get("Content-Type")) h.set("Content-Type", "application/json");
  return new Response(res.body, { status: res.status, headers: h });
});
/*SERVE-END*/
