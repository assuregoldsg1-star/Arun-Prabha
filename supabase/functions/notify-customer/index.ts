// Supabase Edge Function: notify-customer
// Runs the moment a customer submits the KYC form:
//  1. checks their name + ID against every uploaded screening list and saves the result to screening_log
//  2. sends the owner a push notification that includes the result
// Deployed in Supabase under the name "smooth-responder".
// @ts-nocheck
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

/* ---- matching code: same as portal.html, change both together ---- */
const STOP=new Set(['so','do','bin','binti','bte','binte','ap','al','a','s','d','o','l','p','b']);
const e_=s=>(s==null?'':String(s)).replace(/[&<>"]/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[m]));
const strip=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'');
function daysAgo(ts){ return Math.floor((Date.now()-new Date(ts).getTime())/86400000); }
function maskId(s){ s=(s||'').replace(/[^A-Za-z0-9]/g,'').toUpperCase(); return s.length>4? s[0]+'*'.repeat(Math.max(s.length-4,0))+s.slice(-3):s; }
function wordsOf(raw){ const out=[]; for(const m of raw.matchAll(/[\p{L}\p{N}]+/gu)) out.push({w:strip(m[0]).toLowerCase(),i:m.index,e:m.index+m[0].length}); return out; }
function ed1(a,b){ if(a===b) return true; if(Math.abs(a.length-b.length)>1||a.length<5||b.length<5) return false;
  let i=0,j=0,d=0; while(i<a.length&&j<b.length){ if(a[i]===b[j]){i++;j++;continue;} if(++d>1) return false;
    if(a.length>b.length) i++; else if(a.length<b.length) j++; else {i++;j++;} } return d+(a.length-i)+(b.length-j)<=1; }
function qTokens(name){ return strip(name||'').toLowerCase().split(/[^a-z0-9\u0080-\uffff]+/).filter(t=>t&&!STOP.has(t)); }
function snippet(raw,ws,lo,hi,hl){ const a=Math.max(0,ws[lo].i-50), b=Math.min(raw.length,ws[hi].e+90);
  let t=e_((a>0?'…':'')+raw.slice(a,b).replace(/\s+/g,' ')+(b<raw.length?'…':''));
  hl.forEach(h=>{ if(h) t=t.replace(new RegExp('('+h.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+')','ig'),'<mark>$1</mark>'); }); return t; }
function searchName(tokens,page,raw){
  const ws=wordsOf(raw), n=tokens.length, W=n+3, hits=[]; if(!ws.length) return hits;
  const used=new Set();
  for(let p=0;p<ws.length;p++){
    if(!tokens.some(t=>ed1(ws[p].w,t))) continue;
    const lo=Math.max(0,p-W), hi=Math.min(ws.length-1,p+W); const found=new Map(); let fuzzy=0;
    for(let k=lo;k<=hi;k++){ for(const t of tokens){ if(found.has(t)) continue;
      if(ws[k].w===t) found.set(t,k); else if(ed1(ws[k].w,t)){ found.set(t,k); fuzzy++; } } }
    let level=null;
    const exact=[...found.keys()].filter(t=>ws.slice(lo,hi+1).some(x=>x.w===t)).length;
    if(found.size===n) level=(exact===n)?'match':'possible';
    else if(n>=3&&found.size===n-1&&exact>=n-1) level='possible';
    if(!level) continue;
    const idx=[...found.values()]; const l2=Math.min(...idx), h2=Math.max(...idx);
    if(h2-l2>W+1) continue;
    const key=page+':'+Math.floor(l2/3); if(used.has(key)) continue; used.add(key);
    hits.push({level,page,snippet:snippet(raw,ws,l2,h2,[...found.keys()].map(t=>ws[found.get(t)].w))});
    if(hits.length>=20) break;
  }
  return hits;
}
function searchId(id,page,raw){
  const ws=wordsOf(raw), hits=[]; const target=id.toUpperCase();
  for(let p=0;p<ws.length;p++){ let cat='';
    for(let k=p;k<Math.min(p+3,ws.length);k++){ cat+=ws[k].w.toUpperCase();
      if(cat===target){ hits.push({level:'match',page,snippet:snippet(raw,ws,p,k,[ws[p].w,ws[k].w])}); p=k; break; }
      if(cat.length>=target.length) break; } }
  return hits;
}
function runScreen(lists,name,idno){
  const tokens=qTokens(name), id=(idno||'').replace(/[^A-Za-z0-9]/g,'').toUpperCase(); const res=[];
  lists.forEach(L=>{ const hits=[]; (L.text_pages||[]).forEach((raw,pi)=>{ if(!raw) return;
    if(id.length>=5) hits.push(...searchId(id,pi+1,raw).map(h=>({...h,by:'ID'})));
    if(tokens.length>=2) hits.push(...searchName(tokens,pi+1,raw).map(h=>({...h,by:'Name'}))); });
    res.push({list:L,hits}); });
  return res;
}

function listStatus(L){ const bad=L.pages>0&&L.blank_pages/L.pages>0.5; return {unreadable:bad||L.pages===0,age:daysAgo(L.uploaded_at)}; }
function screenCustomer(c,L){
  const name=(c.full_name||'').trim(), id=(c.id_number||'').replace(/[^A-Za-z0-9]/g,'');
  const nameOk=qTokens(name).length>=2, idOk=id.length>=5;
  const all=(nameOk||idOk)?runScreen(L,nameOk?name:'',idOk?id:'').flatMap(r=>r.hits.map(h=>({list:r.list.name,page:h.page,by:h.by,level:h.level,snippet:h.snippet}))):[];
  all.sort((x,y)=>(x.level==='match'?0:1)-(y.level==='match'?0:1));
  return {query_name:nameOk?name:null,query_id_masked:idOk?maskId(id):null,
    result:all.some(h=>h.level==='match')?'match':all.length?'possible':'clear', hits:all.slice(0,12),
    lists:L.map(x=>{ const un=listStatus(x).unreadable; return {name:x.name+(un?' (NOT CHECKED: unreadable)':''),uploaded_at:x.uploaded_at,unread:un,blank:un?0:(x.blank_pages||0)}; })};
}
/* ---- end of matching code ---- */

async function screen(sb, c) {
  const { data: L, error } = await sb.from("screening_lists").select("*").order("uploaded_at", { ascending: false });
  if (error) throw error;
  if (!L.length) return "⚠ NOT screened: no lists uploaded.";
  const x = screenCustomer(c, L);
  if (x.query_name || x.query_id_masked) {
    const r = await sb.from("screening_log").insert({ ...x, screened_by: "Automatic, on form submission" });
    if (r.error) throw r.error;
  }
  if (x.result === "match") return "⛔ MATCH FOUND on a screening list. Do not deal. Open their profile.";
  if (x.result === "possible") return "⚠ Similar name on a screening list. Open their profile before dealing.";
  if (!x.query_name || !x.query_id_masked || x.lists.some((l) => l.unread)) return "⚠ Screening incomplete. Open their profile.";
  return "✓ Verified: no match on " + L.length + " list" + (L.length > 1 ? "s" : "") + ".";
}

Deno.serve(async (req) => {
  try {
    const { customer_id } = await req.json();
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: c } = await sb.from("customers").select("id,full_name,id_number,created_at").eq("id", customer_id).single();
    // only for genuine, brand-new customers (stops anyone replaying the call)
    if (!c || Date.now() - new Date(c.created_at).getTime() > 5 * 60 * 1000) return new Response("ignored");
    let verdict = "⚠ Not screened yet. Open their profile to run the check.";
    try { verdict = await screen(sb, c); } catch (e) { console.error("screening failed", e); } // never block the notification
    webpush.setVapidDetails("mailto:assuregoldsg1@gmail.com", Deno.env.get("VAPID_PUBLIC_KEY")!, Deno.env.get("VAPID_PRIVATE_KEY")!);
    const { data: subs } = await sb.from("push_subscriptions").select("*");
    const name = (c.full_name || "A customer").trim();
    const payload = JSON.stringify({
      title: "New customer details",
      body: name + " submitted their details. " + verdict,
      url: "/portal.html?log=" + c.id,
      tag: "cust-" + c.id,
    });
    await Promise.all((subs || []).map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3600, urgency: "high" });
      } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) await sb.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
      }
    }));
    return new Response("ok");
  } catch (e) {
    return new Response("error: " + e.message, { status: 500 });
  }
});
