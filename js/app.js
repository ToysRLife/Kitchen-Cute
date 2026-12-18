/* Kitchen-Cute app: grocery list, price comparison, picks and cart status.
 * Data comes from a store (js/cloud.js): Firestore when signed in, or in-page sample data.
 * Claude reads and writes through window.KitchenCute (see README → For Claude).
 */
(function () {
  "use strict";

  const DEF_SITES = window.KC_DEFAULT_SITES || [];
  const VIEWS = ["list", "compare", "carts", "sites"];
  const DOCS = ["settings", "list", "prices", "orders", "carts"];
  const PAGE = location.origin + location.pathname;
  const README = "https://github.com/ToysRLife/Kitchen-Cute#for-claude";
  const C = window.KCCloud;

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const inr = (n) => fmt.format(n);
  const when = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }); };
  const safeUrl = (u) => (typeof u === "string" && /^https:\/\//i.test(u) ? u : "");
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return ""; } };
  const uid = () => "i" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));
  const str = (v, n) => (typeof v === "string" ? v : v == null ? "" : String(v)).slice(0, n);
  const num = (v) => { const n = Number(v); return isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0; };

  const S = { settings: null, list: { items: [] }, prices: null, orders: null, carts: null };
  const ready = { settings: false, list: false };
  const dirty = {};
  let store = null, mode = "gate", user = null, unsubs = [];
  let saveList = () => {}, saveSettings = () => {};

  const sites = () => (Array.isArray(S.settings?.sites) ? S.settings.sites : DEF_SITES);
  const siteById = (id) => sites().find((s) => s.id === id) || { id, name: id, url: "", cartUrl: "" };
  const items = () => (Array.isArray(S.list?.items) ? S.list.items : []);
  const pin = () => S.settings?.pincode || "";

  function note(e) {
    const code = String((e && e.code) || "");
    const m = typeof e === "string" ? e
      : /permission-denied/.test(code) ? "Firebase refused to save. Make sure firestore.rules is published (see the README)."
      : /unavailable|network/.test(code) ? "Couldn't reach Firebase, so this change wasn't saved. Check your connection."
      : (e && e.message) ? e.message : "Couldn't save just now. Try again in a moment.";
    $("msg").textContent = m; $("msg").hidden = false;
    clearTimeout(note.t); note.t = setTimeout(() => { $("msg").hidden = true; }, 7000);
  }

  function makeSaver(st, name, get) {
    let t = null, busy = false, again = false;
    async function run() {
      t = null;
      if (busy) { again = true; return; }
      busy = true;
      try { await st.doc(name).set(get()); } catch (e) { note(e); }
      busy = false;
      if (again) { again = false; run(); return; }
      if (!t) dirty[name] = false;
    }
    return () => { dirty[name] = true; clearTimeout(t); t = setTimeout(run, 400); };
  }

  function editList(fn) {
    if (!store) { note("Sign in or try sample data first."); return false; }
    if (!ready.list) { note("Still loading your saved list…"); return false; }
    if (!Array.isArray(S.list.items)) S.list.items = [];
    fn(S.list); render(); saveList(); return true;
  }
  function editSettings(fn) {
    if (!store) { note("Sign in or try sample data first."); return false; }
    if (!ready.settings) { note("Still loading your settings…"); return false; }
    if (!S.settings) S.settings = { pincode: "", sites: clone(DEF_SITES) };
    if (!Array.isArray(S.settings.sites)) S.settings.sites = clone(DEF_SITES);
    fn(S.settings); render(); saveSettings(); return true;
  }

  /* ---------- price logic ---------- */
  function optionsFor(it) {
    const res = (S.prices?.results && S.prices.results[it.id]) || {};
    const ids = new Set([...sites().filter((s) => s.on).map((s) => s.id), ...Object.keys(res)]);
    const ok = [], bad = [];
    for (const sid of ids) {
      const r = res[sid], s = siteById(sid);
      if (r && r.stock !== false && Number(r.price) > 0) ok.push({ ...r, sid, site: s.name, price: Number(r.price) });
      else if (S.prices) bad.push({ sid, site: s.name, note: r ? (r.note || "out of stock") : "not checked" });
    }
    const same = ok.length > 1 && ok.every((o) => Number(o.unitPrice) > 0 && o.unitLabel && o.unitLabel === ok[0].unitLabel);
    const key = (o) => (same ? Number(o.unitPrice) : o.price);
    ok.sort((a, b) => key(a) - key(b));
    return { ok, bad, best: ok[0]?.sid || null };
  }
  function pickOf(it, o) {
    if (it.pick === "skip") return "skip";
    if (it.pick && o.ok.some((x) => x.sid === it.pick)) return it.pick;
    return o.best || "skip";
  }
  function currentPicks() {
    return items().map((it) => { const o = optionsFor(it), p = pickOf(it, o), x = o.ok.find((y) => y.sid === p); return x ? { it, x } : null; }).filter(Boolean);
  }
  const cartsFor = (O) => (O && S.carts && S.carts.forSubmittedAt === O.submittedAt ? S.carts : null);
  const orderNow = () => (S.orders && Array.isArray(S.orders.picks) && S.orders.picks.length ? S.orders : null);

  /* ---------- prompts for Claude ---------- */
  function priceAsk() {
    const on = sites().filter((s) => s.on);
    return [
      "Check grocery prices for my Kitchen-Cute list (don't buy anything).",
      "Pincode: " + (pin() || "(not set)"),
      "Sites (id: name, address):",
      ...on.map((s) => `  ${s.id}: ${s.name}, ${s.url}`),
      "Items (id | item | packs):",
      ...items().map((it) => `  ${it.id} | ${it.name} | ${it.qty}`),
      "",
      "Search each site for each item at my pincode in the Claude desktop app's built-in browser and pick the closest match (brand and pack size in the item name win).",
      `Then open ${PAGE} in that browser (I'm signed in there) and run window.KitchenCute.savePrices(results). If you can't, reply with the results as JSON and I'll paste them into the app.`,
      `results = {"forRequest":"${S.list.requestedAt || ""}","results":{"<item id>":{"<site id>":{"product":"","size":"","price":0,"mrp":0,"unitPrice":0,"unitLabel":"kg","url":"https://...","stock":true,"note":""}}},"siteNotes":{"<site id>":"delivery fee or minimum order"}}`,
      "price is rupees for one pack. When a site doesn't have an item, use {\"stock\":false,\"note\":\"not found\"}. Details: " + README
    ].join("\n");
  }
  function cartAsk() {
    const O = orderNow();
    if (!O) return "";
    const groups = {};
    for (const p of O.picks) (groups[p.siteId] = groups[p.siteId] || []).push(p);
    const lines = ["Add my Kitchen-Cute picks to each site's cart. Don't check out or pay.", "Pincode: " + (O.pincode || pin() || "(not set)")];
    for (const [sid, ps] of Object.entries(groups)) {
      const s = siteById(sid);
      lines.push(`${ps[0].site || s.name} (site id ${sid}, cart ${safeUrl(s.cartUrl) || safeUrl(s.url)}):`);
      for (const p of ps) lines.push(`  ${p.itemId} | ${p.product || p.item}${p.size ? " " + p.size : ""} | qty ${p.qty} | ₹${p.price}${p.url ? " | " + p.url : ""}`);
    }
    lines.push("",
      "Use the Claude desktop app's built-in browser, where I'm signed in to these sites.",
      `Then open ${PAGE} there and run window.KitchenCute.saveCarts(results), or reply with the results as JSON and I'll paste them into the app.`,
      `results = {"forSubmittedAt":"${O.submittedAt}","lines":{"<item id>":{"status":"added","note":""}},"siteNotes":{"<site id>":""}}   status is added, failed or skipped. Details: ${README}`);
    return lines.join("\n");
  }

  /* ---------- results from Claude ---------- */
  function normPrices(o) {
    if (!o || typeof o !== "object" || !o.results || typeof o.results !== "object") throw new Error("Those prices need a \"results\" field. Ask Claude for the JSON again.");
    const out = { checkedAt: str(o.checkedAt, 40) || new Date().toISOString(), pincode: str(o.pincode || pin(), 10), forRequest: str(o.forRequest, 40) || S.list.requestedAt || null, results: {}, siteNotes: {} };
    for (const [iid, bySite] of Object.entries(o.results).slice(0, 300)) {
      if (!bySite || typeof bySite !== "object") continue;
      const row = (out.results[str(iid, 60)] = {});
      for (const [sid, r] of Object.entries(bySite).slice(0, 40)) {
        if (!r || typeof r !== "object") continue;
        const price = num(r.price);
        row[str(sid, 40)] = { product: str(r.product, 200), size: str(r.size, 40), price, mrp: num(r.mrp), unitPrice: num(r.unitPrice), unitLabel: str(r.unitLabel, 12), url: safeUrl(r.url), stock: r.stock !== false && price > 0, note: str(r.note, 160) };
      }
    }
    if (o.siteNotes && typeof o.siteNotes === "object") for (const [k, v] of Object.entries(o.siteNotes).slice(0, 40)) out.siteNotes[str(k, 40)] = str(v, 200);
    return out;
  }
  function normCarts(o) {
    if (!o || typeof o !== "object" || !o.lines || typeof o.lines !== "object") throw new Error("Those cart results need a \"lines\" field. Ask Claude for the JSON again.");
    const O = orderNow();
    const out = { updatedAt: str(o.updatedAt, 40) || new Date().toISOString(), forSubmittedAt: str(o.forSubmittedAt, 40) || O?.submittedAt || null, lines: {}, siteNotes: {} };
    for (const [iid, l] of Object.entries(o.lines).slice(0, 300)) {
      if (!l || typeof l !== "object") continue;
      out.lines[str(iid, 60)] = { status: ["added", "failed", "skipped"].includes(l.status) ? l.status : "failed", note: str(l.note, 160) };
    }
    if (o.siteNotes && typeof o.siteNotes === "object") for (const [k, v] of Object.entries(o.siteNotes).slice(0, 40)) out.siteNotes[str(k, 40)] = str(v, 200);
    return out;
  }
  async function saveResult(kind, obj) {
    if (!store) throw new Error("Open Kitchen-Cute and sign in (or try sample data) first.");
    const data = kind === "prices" ? normPrices(obj) : normCarts(obj);
    await store.doc(kind).set(data);
    return { ok: true, saved: kind, mode };
  }
  function parsePasted(text) {
    const a = text.indexOf("{"), b = text.lastIndexOf("}");
    if (a < 0 || b <= a) throw new Error("Couldn't find the results in that text. Paste Claude's whole reply.");
    try { return JSON.parse(text.slice(a, b + 1)); } catch (e) { throw new Error("That text isn't valid JSON. Ask Claude to send the results again as JSON."); }
  }

  /* ---------- rendering ---------- */
  function render() {
    const a = document.activeElement, id = a && a.id;
    renderAcct(); renderSteps(); renderList(); renderCompare(); renderCarts(); renderSites();
    if (id && document.activeElement !== a) { const b = $(id); if (b) b.focus({ preventScroll: true }); }
  }

  function renderAcct() {
    const el = $("acct");
    if (mode === "cloud") el.innerHTML = `<span>${esc(user?.email || "Signed in")}</span><button type="button" id="signOut">Sign out</button>`;
    else if (mode === "demo") el.innerHTML = `<span>Sample data</span>${C.configured() ? '<button type="button" id="acctSignin">Sign in</button>' : ""}`;
    else el.innerHTML = "";
    $("demoBar").hidden = mode !== "demo";
    $("demoSignin").hidden = !C.configured();
  }

  function renderSteps() {
    const its = items(), P = S.prices, L = S.list, O = orderNow(), Cc = cartsFor(O);
    const waitP = !!L.requestedAt && (!P || P.forRequest !== L.requestedAt);
    const added = Cc ? Object.values(Cc.lines || {}).filter((x) => x && x.status === "added").length : 0;
    const st = [
      [its.length ? `${its.length} item${its.length > 1 ? "s" : ""}` : "Empty", its.length > 0],
      [waitP ? "Waiting for Claude" : P?.checkedAt ? `Checked ${when(P.checkedAt)}` : "Not checked", !!P && !waitP],
      [O ? `Submitted ${when(O.submittedAt)}` : "Not submitted", !!O],
      [Cc ? `${added} of ${O.picks.length} in carts` : O ? "Waiting for Claude" : "Not started", !!Cc]
    ];
    const now = st.findIndex((x) => !x[1]);
    st.forEach(([t, d], i) => { const el = $("s" + (i + 1)); el.querySelector("span").textContent = t; el.classList.toggle("done", d); el.classList.toggle("now", i === now); });
  }

  function qtyCtl(it, pre) {
    const id = esc(it.id);
    return `<span class="qty"><button type="button" id="${pre}dec-${id}" data-a="dec" data-id="${id}" aria-label="One fewer ${esc(it.name)}">−</button><output>${esc(it.qty)}</output><button type="button" id="${pre}inc-${id}" data-a="inc" data-id="${id}" aria-label="One more ${esc(it.name)}">+</button></span>`;
  }

  function renderList() {
    const its = items();
    $("items").innerHTML = its.length
      ? its.map((it) => `<li><span class="nm">${esc(it.name)}</span>${qtyCtl(it, "l")}<button type="button" class="x" id="del-${esc(it.id)}" data-a="del" data-id="${esc(it.id)}" aria-label="Remove ${esc(it.name)}">×</button></li>`).join("")
      : `<li class="empty">${ready.list ? "Your list is empty. Add items above, or paste a whole list." : "Loading your list…"}</li>`;
    const P = S.prices, L = S.list;
    const waitP = !!L.requestedAt && (!P || P.forRequest !== L.requestedAt);
    $("askPrices").textContent = P ? "Check prices again" : "Check prices";
    $("listNote").textContent = waitP ? `Price check asked ${when(L.requestedAt)}` : P?.checkedAt ? `Last checked ${when(P.checkedAt)}` : "";
    $("h1").hidden = !waitP;
    $("ask1").textContent = waitP ? priceAsk() : "";
  }

  function renderCompare() {
    const its = items(), P = S.prices;
    if (!P) { $("cmp").innerHTML = `<p class="flash">No prices yet. Add your list, press <b>Check prices</b>, and send what it shows to Claude.</p>`; return; }
    if (!its.length) { $("cmp").innerHTML = `<p class="flash">Your list is empty.</p>`; return; }
    const waitP = !!S.list.requestedAt && P.forRequest !== S.list.requestedAt;
    const opts = new Map(its.map((it) => [it.id, optionsFor(it)]));

    const tot = {};
    for (const it of its) for (const x of opts.get(it.id).ok) { const t = (tot[x.sid] = tot[x.sid] || { n: 0, sum: 0 }); t.n++; t.sum += x.price * it.qty; }
    const rows = Object.entries(tot).sort((a, b) => b[1].n - a[1].n || a[1].sum - b[1].sum);
    const max = Math.max(1, ...rows.map((r) => r[1].sum));
    const totals = rows.length ? `<div class="totals"><h3>If you bought everything from one site</h3>${rows.map(([sid, t], i) =>
      `<button type="button" class="trow${i === 0 ? " top" : ""}" id="all-${esc(sid)}" data-a="allsite" data-id="${esc(sid)}"><b>${esc(siteById(sid).name)}</b><span class="track"><span class="fill" style="width:${(t.sum / max * 100).toFixed(1)}%"></span></span><small>${inr(t.sum)} for ${t.n} of ${its.length} items${P.siteNotes?.[sid] ? " · " + esc(P.siteNotes[sid]) : ""}</small></button>`).join("")}</div>` : "";

    const cards = its.map((it) => {
      const o = opts.get(it.id), p = pickOf(it, o), id = esc(it.id);
      const list = o.ok.map((x) => {
        const u = safeUrl(x.url);
        const unit = Number(x.unitPrice) > 0 && x.unitLabel ? `<small>${inr(Number(x.unitPrice))} / ${esc(x.unitLabel)}</small>` : "";
        const mrp = Number(x.mrp) > x.price ? `<s>${inr(Number(x.mrp))}</s>` : "";
        return `<label class="opt"><input type="radio" name="p-${id}" id="r-${id}-${esc(x.sid)}" value="${esc(x.sid)}" data-item="${id}"${p === x.sid ? " checked" : ""}>`
          + `<span class="st">${esc(x.site)}${x.sid === o.best && o.ok.length > 1 ? "<em>Best price</em>" : ""}</span>`
          + `<span class="pd">${esc(x.product || "")}${x.size ? " · " + esc(x.size) : ""}${u ? `<a href="${esc(u)}" target="_blank" rel="noopener">view</a>` : ""}</span>`
          + `<span class="pr">${inr(x.price)}${mrp}${unit}</span></label>`;
      }).join("");
      const skip = `<label class="opt skip"><input type="radio" name="p-${id}" id="r-${id}-skip" value="skip" data-item="${id}"${p === "skip" ? " checked" : ""}><span>${o.ok.length ? "Don't buy this" : "Not found on any site"}</span></label>`;
      const miss = o.bad.length ? `<p class="miss">Not available: ${o.bad.map((b) => esc(b.site) + " (" + esc(b.note) + ")").join(", ")}</p>` : "";
      return `<article class="it"><div class="ih"><h3>${esc(it.name)}</h3><span class="mut">Packs ${qtyCtl(it, "c")}</span></div><div role="radiogroup" aria-label="Where to buy ${esc(it.name)}">${list}${skip}</div>${miss}</article>`;
    }).join("");

    const picks = currentPicks(), by = {};
    for (const { it, x } of picks) { const g = (by[x.sid] = by[x.sid] || { n: 0, sum: 0 }); g.n++; g.sum += x.price * it.qty; }
    const total = picks.reduce((s, { it, x }) => s + x.price * it.qty, 0), nSites = Object.keys(by).length;
    const split = Object.entries(by).map(([sid, g]) => `${esc(siteById(sid).name)} ${inr(g.sum)}`).join(" · ");
    const sum = `<div class="sum"><div><b>${inr(total)}</b> <span class="mut">for ${picks.length} of ${its.length} items from ${nSites} site${nSites === 1 ? "" : "s"}</span><div class="mut">${split}</div></div>`
      + `<div class="bar"><button type="button" class="btn" id="cheapBtn" data-a="cheap">Best price for all</button><button type="button" class="btn pri" id="submitBtn" data-a="submit">Submit final list</button></div></div>`;

    $("cmp").innerHTML = (waitP
      ? `<p class="flash">You asked for a new price check ${esc(when(S.list.requestedAt))}. These prices are from ${esc(when(P.checkedAt))}.</p>`
      : `<p class="mut" style="margin:0 0 14px">Prices checked ${esc(when(P.checkedAt))}${P.pincode ? " for pincode " + esc(P.pincode) : ""}.</p>`)
      + totals + cards + sum;
  }

  function renderCarts() {
    const O = orderNow();
    if (!O) {
      $("carts").innerHTML = `<p class="flash">Nothing submitted yet. Pick where to buy each item on <a href="#compare">Compare &amp; pick</a>, then submit.</p>`;
      $("h2").hidden = true; return;
    }
    const Cc = cartsFor(O), groups = {};
    for (const p of O.picks) (groups[p.siteId] = groups[p.siteId] || []).push(p);
    const label = { added: "In cart", failed: "Couldn't add", skipped: "Skipped" };
    $("carts").innerHTML = `<p class="mut" style="margin:0 0 14px">Submitted ${esc(when(O.submittedAt))}${Cc?.updatedAt ? " · Claude updated " + esc(when(Cc.updatedAt)) : ""}</p>`
      + Object.entries(groups).map(([sid, ps]) => {
        const s = siteById(sid), cart = safeUrl(s.cartUrl) || safeUrl(s.url);
        const sub = ps.reduce((t, p) => t + Number(p.price || 0) * Number(p.qty || 0), 0);
        const sn = Cc?.siteNotes?.[sid];
        return `<div class="grp"><div class="gh"><h3>${esc(ps[0].site || s.name)} · ${inr(sub)}</h3>${cart ? `<a href="${esc(cart)}" target="_blank" rel="noopener">Open cart on ${esc(host(cart))}</a>` : ""}</div>${sn ? `<p class="gn">${esc(sn)}</p>` : ""}<ul>`
          + ps.map((p) => {
            const l = Cc?.lines?.[p.itemId], stt = l?.status || "waiting";
            return `<li><span>${esc(p.item)}</span><span class="mut">${esc(p.qty)} × ${inr(Number(p.price || 0))}</span><span class="chip ${esc(stt)}">${esc(label[stt] || "Waiting")}</span>${p.product ? `<small>${esc(p.product)}${p.size ? " · " + esc(p.size) : ""}${l?.note ? " — " + esc(l.note) : ""}</small>` : ""}</li>`;
          }).join("")
          + `</ul></div>`;
      }).join("");
    $("h2").hidden = !!Cc;
    $("ask2").textContent = Cc ? "" : cartAsk();
  }

  function renderSites() {
    $("sitelist").innerHTML = sites().map((s) => {
      const id = esc(s.id), u = safeUrl(s.url);
      return `<li><label><input type="checkbox" id="on-${id}" data-site="${id}"${s.on ? " checked" : ""}>${esc(s.name)}</label>${u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(host(u))}</a>` : ""}${s.custom ? `<button type="button" class="x" id="rm-${id}" data-a="rmsite" data-id="${id}">Remove</button>` : ""}${s.note ? `<small>${esc(s.note)}</small>` : ""}</li>`;
    }).join("");
    if (document.activeElement !== $("pincode")) $("pincode").value = pin();
  }

  /* ---------- routing ---------- */
  function route() {
    const h = location.hash.slice(1), v = VIEWS.includes(h) ? h : "list";
    for (const x of VIEWS) {
      $("v-" + x).hidden = mode === "gate" || x !== v;
      const a = document.querySelector(`nav a[href="#${x}"]`);
      if (x === v) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    }
  }
  addEventListener("hashchange", route);

  /* ---------- list input ---------- */
  const UNIT = /^(?:kg|kgs|g|gm|gms|grams?|l|ltr|litres?|liters?|ml|pcs?|pieces?|dozen|packs?|packets?)\b/i;
  function parseLine(line) {
    let s = line.trim().replace(/^[-*•]\s*/, "").replace(/^\d{1,2}[.)]\s+/, "");
    if (!s) return null;
    let q = 1, m;
    if ((m = s.match(/\s*(?:x|×|\*)\s*(\d{1,2})\s*$/i))) { q = +m[1]; s = s.slice(0, m.index); }
    else if ((m = s.match(/^(\d{1,2})\s*(?:x|×)?\s+/i)) && !UNIT.test(s.slice(m[0].length))) { q = +m[1]; s = s.slice(m[0].length); }
    s = s.trim();
    return s ? { name: s.slice(0, 120), qty: Math.min(99, Math.max(1, q)) } : null;
  }

  $("addf").addEventListener("submit", (e) => {
    e.preventDefault();
    const n = $("nName").value.trim(), q = Math.min(99, Math.max(1, parseInt($("nQty").value, 10) || 1));
    if (!n) { $("nName").focus(); return; }
    if (editList((l) => l.items.push({ id: uid(), name: n.slice(0, 120), qty: q, pick: null }))) { $("nName").value = ""; $("nQty").value = 1; $("nName").focus(); }
  });
  $("pasteBtn").addEventListener("click", () => {
    const raw = $("paste").value;
    let lines = raw.split(/\r?\n/);
    if (lines.filter((x) => x.trim()).length === 1) lines = raw.split(/[,;]/);
    const add = lines.map(parseLine).filter(Boolean);
    if (!add.length) return;
    if (editList((l) => add.forEach((a) => l.items.push({ id: uid(), name: a.name, qty: a.qty, pick: null })))) $("paste").value = "";
  });
  $("askPrices").addEventListener("click", () => {
    if (!items().length) { note("Add a few items first."); return; }
    if (!/^\d{6}$/.test(pin())) { note("Add your 6-digit delivery pincode first, since prices and stock depend on it."); location.hash = "#sites"; setTimeout(() => $("pincode").focus(), 50); return; }
    editList((l) => { l.requestedAt = new Date().toISOString(); });
  });
  $("clearBtn").addEventListener("click", (e) => {
    const b = e.currentTarget;
    if (b.dataset.armed) { delete b.dataset.armed; b.textContent = "Clear list"; editList((l) => { l.items = []; l.requestedAt = null; }); return; }
    b.dataset.armed = "1"; b.textContent = "Tap again to clear";
    setTimeout(() => { delete b.dataset.armed; b.textContent = "Clear list"; }, 3000);
  });
  $("addsite").addEventListener("submit", (e) => {
    e.preventDefault();
    const n = $("sName").value.trim(), raw = $("sUrl").value.trim();
    const url = (/^https?:\/\//i.test(raw) ? raw : "https://" + raw).replace(/^http:/i, "https:");
    if (!n || !raw || !host(url)) { note("Give the site a name and a web address."); return; }
    const id = n.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || uid();
    if (sites().some((s) => s.id === id)) { note("That site is already in the list."); return; }
    if (editSettings((s) => s.sites.push({ id, name: n.slice(0, 40), url, cartUrl: "", on: true, custom: true }))) { $("sName").value = ""; $("sUrl").value = ""; }
  });

  /* ---------- clicks and changes ---------- */
  async function copy(id, btn) {
    const t = $(id).textContent;
    try { await navigator.clipboard.writeText(t); btn.textContent = "Copied"; }
    catch (e) { const r = document.createRange(); r.selectNodeContents($(id)); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); btn.textContent = "Selected, press Ctrl+C"; }
    setTimeout(() => { btn.textContent = "Copy for Claude"; }, 2500);
  }
  async function submit() {
    const picks = currentPicks();
    if (!picks.length) { note("Pick at least one item first."); return; }
    if (!store) return;
    const data = { submittedAt: new Date().toISOString(), pincode: pin(), picks: picks.map(({ it, x }) => ({
      itemId: it.id, item: it.name, qty: it.qty, siteId: x.sid, site: x.site, product: x.product || "", size: x.size || "", price: x.price, url: safeUrl(x.url)
    })) };
    const b = $("submitBtn"); if (b) b.disabled = true;
    try { await store.doc("orders").set(data); location.hash = "#carts"; }
    catch (e) { note(e); if (b) b.disabled = false; }
  }
  async function applyPasted(id) {
    const box = $(id);
    try {
      const obj = parsePasted(box.value);
      const kind = obj.lines ? "carts" : "prices";
      if (kind === "prices" && !obj.forRequest) obj.forRequest = S.list.requestedAt;
      await saveResult(kind, obj);
      box.value = "";
      location.hash = kind === "prices" ? "#compare" : "#carts";
      note(kind === "prices" ? "Prices added." : "Cart results added.");
    } catch (e) { note(e); }
  }
  document.addEventListener("click", (e) => {
    const t = e.target;
    if (t.id === "signOut") { C.signOut().catch(note); return; }
    if (t.id === "acctSignin" || t.id === "demoSignin") { doSignIn(); return; }
    const b = t.closest("[data-a]"); if (!b) return;
    const a = b.dataset.a, id = b.dataset.id;
    if (a === "inc" || a === "dec") editList((l) => { const it = l.items.find((i) => i.id === id); if (it) it.qty = Math.min(99, Math.max(1, (Number(it.qty) || 1) + (a === "inc" ? 1 : -1))); });
    else if (a === "del") editList((l) => { l.items = l.items.filter((i) => i.id !== id); });
    else if (a === "cheap") editList((l) => l.items.forEach((it) => { it.pick = optionsFor(it).best || "skip"; }));
    else if (a === "allsite") editList((l) => l.items.forEach((it) => { const o = optionsFor(it); it.pick = o.ok.some((x) => x.sid === id) ? id : (o.best || "skip"); }));
    else if (a === "rmsite") editSettings((s) => { s.sites = s.sites.filter((x) => x.id !== id); });
    else if (a === "submit") submit();
    else if (a === "copy") copy(id, b);
    else if (a === "apply") applyPasted(id);
  });
  document.addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset.item) editList((l) => { const it = l.items.find((i) => i.id === t.dataset.item); if (it) it.pick = t.value; });
    else if (t.dataset.site) editSettings((s) => { const x = s.sites.find((i) => i.id === t.dataset.site); if (x) x.on = t.checked; });
    else if (t.id === "pincode") {
      const v = t.value.replace(/\D/g, "").slice(0, 6);
      t.value = v;
      if (v && v.length !== 6) { note("A pincode has 6 digits."); return; }
      editSettings((s) => { s.pincode = v; });
    }
  });

  /* ---------- data ---------- */
  function sub(name) {
    let first = true;
    const timer = setTimeout(() => {
      if (name === "list" && !ready.list) $("load").textContent = "Your saved list can't be reached yet. What you see may be out of date.";
    }, 10000);
    const off = store.doc(name).onSnapshot((snap) => {
      if (!snap.metadata.fromCache) {
        clearTimeout(timer);
        if (name in ready) ready[name] = true;
        if (name === "list") $("load").hidden = true;
      }
      if (dirty[name] && !first) return;
      first = false;
      S[name] = snap.exists ? clone(snap.data()) : (name === "list" ? { items: [] } : null);
      if (name === "list" && !S.list) S.list = { items: [] };
      render();
    }, (err) => {
      clearTimeout(timer);
      if (name === "list") { $("load").hidden = false; $("load").textContent = C.friendly(err); }
    });
    unsubs.push(off);
  }

  function start(st, m) {
    unsubs.forEach((f) => { try { f(); } catch (e) {} });
    unsubs = [];
    store = st; mode = m;
    S.settings = null; S.list = { items: [] }; S.prices = null; S.orders = null; S.carts = null;
    ready.settings = ready.list = false;
    for (const k of Object.keys(dirty)) delete dirty[k];
    saveList = makeSaver(st, "list", () => ({
      items: items().map(({ id, name, qty, pick }) => ({ id, name, qty, pick: pick ?? null })),
      requestedAt: S.list.requestedAt ?? null,
      updatedAt: new Date().toISOString()
    }));
    saveSettings = makeSaver(st, "settings", () => ({ pincode: pin(), sites: clone(sites()) }));
    document.body.classList.remove("gated");
    $("gate").hidden = true;
    $("load").hidden = false; $("load").textContent = "Loading your saved list…";
    DOCS.forEach(sub);
    route(); render();
  }

  /* ---------- sign-in ---------- */
  function showGate(status, isErr) {
    mode = "gate"; store = null;
    document.body.classList.add("gated");
    $("gate").hidden = false;
    $("gSignin").disabled = !C.configured();
    $("gNote").textContent = C.configured()
      ? "You stay signed in on this device until you sign out. Sample data is never saved."
      : "Sign-in isn't set up on this copy yet (see the README), so only sample data is available.";
    $("gStatus").textContent = status || "";
    $("gStatus").classList.toggle("err", !!isErr);
    route(); renderAcct();
  }
  async function doSignIn() {
    $("gStatus").textContent = "Signing in…"; $("gStatus").classList.remove("err");
    $("gSignin").disabled = true;
    try { await C.signIn(); }
    catch (e) { if (mode === "demo") note(C.friendly(e)); else showGate(C.friendly(e), true); }
  }
  $("gSignin").addEventListener("click", doSignIn);
  $("gDemo").addEventListener("click", () => start(C.memoryStore(window.KC_SAMPLE), "demo"));

  showGate();
  if (C.configured()) {
    $("gStatus").textContent = "Checking sign-in…";
    C.onUser(async (u) => {
      if (u) {
        user = u;
        try { start(await C.cloudStore(u.uid), "cloud"); } catch (e) { showGate(C.friendly(e), true); }
      } else if (mode === "cloud") { location.reload(); }
      else if (mode === "gate") showGate();
    }).catch((e) => showGate(C.friendly(e), true));
  }

  /* ---------- for Claude (and other helpers) ---------- */
  window.KitchenCute = Object.freeze({
    version: 1,
    status: () => ({ mode, email: user?.email || null, ready: ready.list && ready.settings, page: PAGE }),
    read: () => clone({ settings: S.settings || { pincode: "", sites: DEF_SITES }, list: S.list, prices: S.prices, orders: S.orders, carts: S.carts }),
    savePrices: (results) => saveResult("prices", results),
    saveCarts: (results) => saveResult("carts", results)
  });
})();
