// Banchetto: cassa e gestione dei mercatini. Interfaccia in JS semplice, ridisegnata a ogni cambio di dati.
import { initStore } from "./store.js";

// ---------- stato ----------
const S = {
  pronto: false, user: null, negato: false,
  articoli: [], mercatini: [], vendite: [], config: {},
  pendenti: {},
  tab: "cassa", dettaglio: null, mercatinoSel: null,
  carrello: [], sconto: null, categoria: "", carrelloAperto: false,
  online: navigator.onLine,
};
const SCONTI_DEFAULT = [
  { tipo: "perc", valore: 10 }, { tipo: "perc", valore: 20 },
  { tipo: "eur", valore: 100 }, { tipo: "eur", valore: 200 }, { tipo: "arrotonda" },
];
// "carta" non si incassa più, ma resta l'etichetta per le vendite vecchie registrate così
const METODI = { contanti: "Contanti", paypal: "PayPal", carta: "Carta / altro" };
const PAGAMENTI = ["contanti", "paypal"];
const metodiDa = (r) => Object.entries(METODI).filter(([k]) => PAGAMENTI.includes(k) || r.metodi[k]);
let store;
let unsub = [];

// ---------- utilità ----------
const $ = (s, r = document) => r.querySelector(s);
const eur = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });
const money = (c) => eur.format((c || 0) / 100);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const euroInput = (c) => (c == null ? "" : (c / 100).toFixed(2).replace(".", ","));
function parseEuro(s) {
  s = String(s ?? "").trim().replace(/[€\s]/g, "").replace(",", ".");
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN;
}
const oggi = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const fmtData = (d) => d ? new Date(d + "T00:00").toLocaleDateString("it-IT",
  { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "";
const fmtOra = (ts) => new Date(ts).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
const hue = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
const iniziali = (s) => String(s || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
const pulisci = (o) => JSON.parse(JSON.stringify(o));
const ico = (p) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const I = {
  cassa: '<rect x="3" y="11" width="18" height="9" rx="2"/><path d="M6 11V5h8v6M14 7h4v4M7 15h2M11 15h2M15 15h2"/>',
  tenda: '<path d="M3 9l2-5h14l2 5M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0M5 12v8h14v-8"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  regola: '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2" fill="var(--card)"/><circle cx="15" cy="12" r="2" fill="var(--card)"/><circle cx="8" cy="18" r="2" fill="var(--card)"/>',
  indietro: '<path d="M15 5l-7 7 7 7"/>',
};

function toast(msg, o = {}) {
  const t = document.createElement("div");
  t.className = "toast" + (o.errore ? " errore" : "");
  t.innerHTML = `<span>${esc(msg)}</span>${o.azione ? `<button>${esc(o.azione)}</button>` : ""}`;
  const box = $("#toasts");
  box.append(t);
  // come popover l'avviso sta sopra anche alle finestre aperte (che altrimenti lo coprirebbero)
  if (box.showPopover) {
    try { if (box.matches(":popover-open")) box.hidePopover(); box.showPopover(); } catch { /* vecchi browser */ }
  }
  const via = () => {
    t.remove();
    if (!box.children.length && box.hidePopover) try { box.hidePopover(); } catch { /* già chiuso */ }
  };
  if (o.azione) t.querySelector("button").onclick = () => { o.fn(); via(); };
  setTimeout(via, o.durata || (o.azione ? 7000 : 3000));
}

function scrivi(op, c, id, d) {
  const p = op === "set" ? store.set(c, id, pulisci(d))
    : op === "update" ? store.update(c, id, pulisci(d))
      : store.remove(c, id);
  p.catch((e) => toast("Salvataggio non riuscito: " + (e.code || e.message), { errore: true }));
}

// Finestra modale. on: { azione(bottone, dialog) }, on.submit(formData, dialog, form)
function modal(html, on = {}, cls = "") {
  const d = document.createElement("dialog");
  d.className = "modale " + cls;
  d.innerHTML = `<div class="m-body" tabindex="-1" autofocus>${html}</div>`;
  document.body.append(d);
  d.addEventListener("click", (e) => {
    if (e.target === d) return d.close();
    const b = e.target.closest("[data-a]");
    if (!b) return;
    if (on[b.dataset.a]) { e.preventDefault(); on[b.dataset.a](b, d); } else if (b.dataset.a === "chiudi") d.close();
  });
  d.addEventListener("submit", (e) => { e.preventDefault(); on.submit?.(new FormData(e.target), d, e.target); });
  d.addEventListener("close", () => d.remove());
  d.showModal();
  return d;
}
const conferma = (msg, ok = "Conferma", pericolo = false) => new Promise((res) => {
  let esito = false;
  const d = modal(`<p class="conferma">${esc(msg)}</p>
    <div class="azioni"><button class="btn" data-a="chiudi">Annulla</button>
    <button class="btn ${pericolo ? "pericolo" : "primario"}" data-a="ok">${esc(ok)}</button></div>`,
  { ok: (b, dd) => { esito = true; dd.close(); } }, "piccola");
  d.addEventListener("close", () => res(esito));
});

// ---------- magazzino ----------
// articolo.giacenza = pezzi a casa (null: non conteggiati). I pezzi escono con "Cosa porto" e
// i non venduti rientrano alla chiusura della cassa (chiusura.rientri), che la riapertura storna.
const tracciato = (a) => !!a && a.giacenza != null;
function muovi(artId, n) {
  const a = S.articoli.find((x) => x.id === artId);
  if (!tracciato(a) || !n) return;
  store.incrementa("articoli", artId, "giacenza", n)
    .catch((e) => toast("Magazzino non aggiornato: " + (e.code || e.message), { errore: true }));
}
function rientriChiusura(m) {
  const venduti = vendutiPer(m.id);
  const r = {};
  for (const a of S.articoli) {
    if (!tracciato(a)) continue;
    const p = m.scorte?.[a.id];
    const v = venduti[a.id] || 0;
    if (p == null && !v) continue;
    r[a.id] = (p || 0) - v;
  }
  return r;
}
// vendita annullata o ripristinata dopo la chiusura: i pezzi tornano (o riescono) dal magazzino
function correggiDopoChiusura(v, segno) {
  const m = S.mercatini.find((x) => x.id === v.mercatinoId);
  if (!m || m.stato !== "chiuso" || !m.chiusura) return;
  const rientri = { ...(m.chiusura.rientri || {}) };
  for (const x of v.righe) {
    if (!x.articoloId || !tracciato(S.articoli.find((a) => a.id === x.articoloId))) continue;
    muovi(x.articoloId, segno * x.qta);
    rientri[x.articoloId] = (rientri[x.articoloId] || 0) + segno * x.qta;
  }
  scrivi("update", "mercatini", m.id, { chiusura: { ...m.chiusura, rientri } });
}

// ---------- dati derivati ----------
const sconti = () => S.config.sconti ?? SCONTI_DEFAULT;
const mercatiniAperti = () => S.mercatini.filter((m) => m.stato === "aperto");
function mercatinoCorrente() {
  const a = mercatiniAperti();
  return a.find((m) => m.id === S.mercatinoSel) || a[0] || null;
}
const venditeDi = (id) => S.vendite.filter((v) => v.mercatinoId === id && !v.annullata);
function vendutiPer(id) {
  const r = {};
  for (const v of venditeDi(id)) for (const x of v.righe) if (x.articoloId) r[x.articoloId] = (r[x.articoloId] || 0) + x.qta;
  return r;
}
function etichettaSconto(s) {
  if (!s) return "";
  if (s.tipo === "perc") return `−${s.valore}%`;
  if (s.tipo === "eur") return `−${money(s.valore)}`;
  if (s.tipo === "totale") return `Totale ${money(s.valore)}`;
  return "Arrotonda";
}
const scontoUguale = (a, b) => !!a && !!b && a.tipo === b.tipo && (a.valore ?? 0) === (b.valore ?? 0);
function importoSconto(s, sub) {
  if (!s || !sub) return 0;
  if (s.tipo === "perc") return Math.round((sub * s.valore) / 100);
  if (s.tipo === "eur") return Math.min(s.valore, sub);
  if (s.tipo === "totale") return Math.max(0, sub - s.valore);
  return sub % 100;
}
function totali() {
  const subtotale = S.carrello.reduce((t, r) => t + r.prezzo * r.qta, 0);
  const sconto = importoSconto(S.sconto, subtotale);
  return { subtotale, sconto, totale: subtotale - sconto };
}
const qtaCarrello = () => S.carrello.reduce((t, r) => t + r.qta, 0);

function riepilogo(m) {
  const r = { n: 0, totale: 0, lordo: 0, sconti: 0, pezzi: 0, costo: 0, metodi: { contanti: 0, paypal: 0 }, art: {} };
  for (const v of venditeDi(m.id)) {
    r.n++;
    r.totale += v.totale;
    r.lordo += v.subtotale;
    r.sconti += v.subtotale - v.totale;
    r.metodi[v.metodo] = (r.metodi[v.metodo] || 0) + v.totale;
    for (const x of v.righe) {
      r.pezzi += x.qta;
      r.costo += (x.costo || 0) * x.qta;
      const k = x.articoloId || "libero:" + x.nome;
      const a = (r.art[k] ??= { id: x.articoloId, nome: x.nome, qta: 0, incasso: 0 });
      a.qta += x.qta;
      a.incasso += x.prezzo * x.qta;
    }
  }
  r.banco = m.costoBanco || 0;
  r.margine = r.totale - r.costo - r.banco;
  return r;
}

// ---------- disegno ----------
let raf = 0;
function render() {
  if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); });
}
function draw() {
  const app = $("#app");
  const scroll = {};
  app.querySelectorAll("[data-scroll]").forEach((el) => { scroll[el.dataset.scroll] = el.scrollTop; });
  const finestra = document.scrollingElement.scrollTop;
  app.innerHTML = !S.pronto ? `<div class="caricamento">Caricamento…</div>`
    : !S.user ? viewLogin() : S.negato ? viewNegato() : viewApp();
  app.querySelectorAll("[data-scroll]").forEach((el) => {
    if (scroll[el.dataset.scroll] != null) el.scrollTop = scroll[el.dataset.scroll];
  });
  document.scrollingElement.scrollTop = finestra;
}

function viewLogin() {
  const prova = store.modo === "locale";
  return `<div class="login">
    <img src="icons/icona.svg" alt="" class="logo">
    <h1>Banchetto</h1>
    <p>Cassa e conti dei mercatini.</p>
    ${prova
    ? `<button class="btn primario grande" data-a="login">Entra in prova</button>
       <p class="nota">Firebase non è ancora configurato: in prova i dati restano solo su questo dispositivo.</p>`
    : `<button class="btn grande google" data-a="login">${googleLogo()} Accedi con Google</button>`}
  </div>`;
}
const googleLogo = () => `<svg viewBox="0 0 48 48" width="22" height="22" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>`;

function viewNegato() {
  return `<div class="login">
    <h1>Accesso non autorizzato</h1>
    <p>L'account <b>${esc(S.user.email)}</b> non è tra quelli abilitati a Banchetto.</p>
    <button class="btn grande" data-a="logout">Cambia account</button>
  </div>`;
}

function statoSync() {
  if (store.modo === "locale") return `<span class="sync prova">Prova locale</span>`;
  const pend = Object.values(S.pendenti).some(Boolean);
  if (!S.online) return `<span class="sync off">Offline${pend ? " · da inviare" : ""}</span>`;
  if (pend) return `<span class="sync pend">Sincronizzo…</span>`;
  return `<span class="sync ok">Sincronizzato</span>`;
}
const top = (titolo, extra = "") =>
  `<header class="top"><h1>${titolo}</h1><div class="top-dx">${extra}${statoSync()}</div></header>`;

function viewApp() {
  const tabs = [["cassa", "Cassa", I.cassa], ["mercatini", "Mercatini", I.tenda],
    ["catalogo", "Catalogo", I.tag], ["impostazioni", "Impostazioni", I.regola]];
  const viste = { cassa: viewCassa, mercatini: viewMercatini, catalogo: viewCatalogo, impostazioni: viewImpostazioni };
  return `<div class="layout tab-${S.tab}">
    <nav class="nav">
      <img src="icons/icona.svg" alt="" class="nav-logo">
      ${tabs.map(([k, t, i]) => `<button class="tab ${S.tab === k ? "on" : ""}" data-a="tab" data-tab="${k}">${ico(i)}<span>${t}</span></button>`).join("")}
    </nav>
    <main class="main ${S.tab === "cassa" && S.carrello.length ? "con-barra" : ""}">${viste[S.tab]()}</main>
  </div>`;
}

// ---------- cassa ----------
function viewCassa() {
  const m = mercatinoCorrente();
  if (!m) {
    return top("Cassa") + `<div class="vuoto">${ico(I.tenda)}
      <h2>Nessun mercatino aperto</h2>
      <p>Apri un mercatino per vendere: gli incassi finiscono lì e a fine giornata fai la chiusura di cassa.</p>
      <button class="btn primario grande" data-a="nuovo-mercatino">Apri un mercatino</button></div>`;
  }
  const aperti = mercatiniAperti();
  const venduti = vendutiPer(m.id);
  const att = S.articoli.filter((a) => a.attivo !== false);
  const cats = [...new Set(att.map((a) => a.categoria || "").filter(Boolean))].sort((a, b) => a.localeCompare(b));
  if (S.categoria && !cats.includes(S.categoria)) S.categoria = "";
  // i finiti vanno in fondo (conta il venduto, non il carrello, così i riquadri non saltano mentre aggiungi)
  const finito = (a) => { const r = residuo(a, m, venduti); return r != null && r <= 0; };
  const lista = (S.categoria ? att.filter((a) => a.categoria === S.categoria) : att)
    .map((a, i) => ({ a, i, f: finito(a) }))
    .sort((x, y) => x.f - y.f || x.i - y.i)
    .map((x) => x.a);
  const incasso = venditeDi(m.id).reduce((t, v) => t + v.totale, 0);
  const n = qtaCarrello();
  return `<div class="cassa ${S.carrelloAperto ? "aperto" : ""}">
    <section class="prodotti">
      ${top(esc(m.nome), `<button class="incasso" data-a="apri-dettaglio" data-id="${m.id}" title="Incasso del mercatino">${money(incasso)}</button>`)}
      ${aperti.length > 1 ? `<div class="chips scorri">${aperti.map((x) => `<button class="chip ${x.id === m.id ? "on" : ""}" data-a="sel-mercatino" data-id="${x.id}">${esc(x.nome)}</button>`).join("")}</div>` : ""}
      ${cats.length ? `<div class="chips scorri"><button class="chip ${!S.categoria ? "on" : ""}" data-a="categoria" data-c="">Tutti</button>${cats.map((c) => `<button class="chip ${S.categoria === c ? "on" : ""}" data-a="categoria" data-c="${esc(c)}">${esc(c)}</button>`).join("")}</div>` : ""}
      <div class="griglia">
        ${lista.map((a) => tile(a, m, venduti)).join("")}
        <button class="tile libero" data-a="importo-libero"><span class="tile-img"><span class="piu">+</span></span><span class="tile-nome">Importo libero</span></button>
      </div>
      ${!att.length ? `<p class="nota">Il catalogo è vuoto: aggiungi gli articoli in <button class="link" data-a="tab" data-tab="catalogo">Catalogo</button>, oppure usa l'importo libero.</p>` : ""}
    </section>
    ${viewCarrello()}
    ${n ? `<button class="barra-carrello" data-a="apri-carrello"><span>${n} ${n === 1 ? "pezzo" : "pezzi"}</span><b>${money(totali().totale)}</b><span>Paga ›</span></button>` : ""}
  </div>`;
}

// pezzi ancora vendibili al banco, carrello escluso (null = non conteggiati).
// Al banco contano i pezzi portati; se non li hai indicati, quelli del magazzino.
function residuo(a, m, venduti = vendutiPer(m.id)) {
  const portati = m.scorte?.[a.id] ?? (tracciato(a) ? a.giacenza : null);
  return portati == null ? null : portati - (venduti[a.id] || 0);
}
const nelCarrello = (id) => S.carrello.filter((r) => r.articoloId === id).reduce((t, r) => t + r.qta, 0);

function tile(a, m, venduti) {
  const inCarrello = nelCarrello(a.id);
  const r = residuo(a, m, venduti);
  const resto = r == null ? null : r - inCarrello;
  const esaurito = resto != null && resto <= 0;
  let badge = "";
  if (resto != null) {
    const testo = !esaurito ? "ne restano " + resto : inCarrello ? "tutti nel carrello" : "finito";
    badge = `<span class="badge ${esaurito ? "finito" : resto <= 2 ? "poco" : ""}">${testo}</span>`;
  }
  const img = a.foto ? `<img src="${a.foto}" alt="">`
    : `<span class="iniziali" style="--h:${hue(a.nome)}">${esc(iniziali(a.nome))}</span>`;
  return `<button class="tile ${esaurito ? "esaurito" : ""}" data-a="aggiungi" data-id="${a.id}" ${esaurito ? "disabled" : ""}>
    <span class="tile-img">${img}${inCarrello ? `<span class="nel-carrello">×${inCarrello}</span>` : ""}</span>
    <span class="tile-nome">${esc(a.nome)}</span>
    <span class="tile-prezzo">${money(a.prezzo)}</span>${badge}
  </button>`;
}

function viewCarrello() {
  const t = totali();
  const vuoto = !S.carrello.length;
  const altro = S.sconto && !sconti().some((s) => scontoUguale(S.sconto, s));
  return `<aside class="carrello" data-scroll="carrello">
    <div class="carrello-testa"><h2>Carrello</h2>
      ${vuoto ? "" : `<button class="link" data-a="svuota">Svuota</button>`}
      <button class="icona chiudi-sheet" data-a="chiudi-carrello" aria-label="Chiudi">×</button></div>
    ${vuoto ? `<p class="nota centro">Tocca gli articoli per aggiungerli.</p>`
    : `<ul class="righe">${S.carrello.map((r, i) => `<li>
        <div class="r-nome">${esc(r.nome)}<small>${money(r.prezzo)}</small></div>
        <div class="qta"><button data-a="meno" data-i="${i}" aria-label="Togli uno">−</button><b>${r.qta}</b><button data-a="piu" data-i="${i}" aria-label="Aggiungi uno" ${puoiAggiungere(r.articoloId) ? "" : "disabled"}>+</button></div>
        <div class="r-tot">${money(r.prezzo * r.qta)}</div></li>`).join("")}</ul>`}
    <div class="sconti"><span class="etichetta">Sconto</span>
      <div class="chips">${sconti().map((s, i) => `<button class="chip ${scontoUguale(S.sconto, s) ? "on" : ""}" data-a="sconto" data-i="${i}">${etichettaSconto(s)}</button>`).join("")}
      <button class="chip ${altro ? "on" : ""}" data-a="sconto-altro">${altro ? etichettaSconto(S.sconto) : "Altro…"}</button></div></div>
    <dl class="totali">
      <div><dt>Subtotale</dt><dd>${money(t.subtotale)}</dd></div>
      ${t.sconto ? `<div class="sc"><dt>Sconto ${etichettaSconto(S.sconto)}</dt><dd>−${money(t.sconto)}</dd></div>` : ""}
      <div class="tot"><dt>Totale</dt><dd>${money(t.totale)}</dd></div>
    </dl>
    <div class="pagamenti">
      ${PAGAMENTI.map((k) => `<button class="pag ${k}" data-a="paga" data-m="${k}" ${vuoto ? "disabled" : ""}>${METODI[k]}</button>`).join("")}
    </div>
  </aside>`;
}

function puoiAggiungere(artId) {
  const a = artId && S.articoli.find((x) => x.id === artId);
  const m = mercatinoCorrente();
  if (!a || !m) return true;
  const r = residuo(a, m);
  return r == null || nelCarrello(artId) < r;
}

function aggiungiRiga(riga) {
  if (!puoiAggiungere(riga.articoloId)) return toast(`Non ci sono altri pezzi di ${riga.nome}`, { errore: true });
  const r = riga.articoloId && S.carrello.find((x) => x.articoloId === riga.articoloId);
  if (r) r.qta++;
  else S.carrello.push({ ...riga, qta: 1 });
  render();
}

function importoLibero() {
  modal(`<form><h3>Importo libero</h3>
    <label>Importo<input name="importo" inputmode="decimal" autocomplete="off" required placeholder="0,00"></label>
    <label>Descrizione <small>(facoltativa)</small><input name="nome" autocomplete="off" placeholder="Importo libero"></label>
    <div class="azioni"><button type="button" class="btn" data-a="chiudi">Annulla</button><button class="btn primario">Aggiungi</button></div></form>`, {
    submit(f, d) {
      const p = parseEuro(f.get("importo"));
      if (!p) return toast("Importo non valido", { errore: true });
      aggiungiRiga({ articoloId: null, nome: f.get("nome").trim() || "Importo libero", prezzo: p, costo: 0 });
      d.close();
    },
  });
}

function scontoAltro() {
  const s = S.sconto && ["perc", "eur", "totale"].includes(S.sconto.tipo) ? S.sconto : { tipo: "perc" };
  const v = s.valore == null ? "" : s.tipo === "perc" ? s.valore : euroInput(s.valore);
  modal(`<form><h3>Sconto</h3>
    <div class="segmenti">${[["perc", "Percentuale"], ["eur", "Euro in meno"], ["totale", "Totale fisso"]].map(([k, l]) =>
    `<label><input type="radio" name="tipo" value="${k}" ${s.tipo === k ? "checked" : ""}><span>${l}</span></label>`).join("")}</div>
    <label>Valore<input name="valore" inputmode="decimal" autocomplete="off" required value="${v}"></label>
    <p class="nota">"Totale fisso" fa pagare la cifra indicata, qualunque sia il subtotale.</p>
    <div class="azioni"><button type="button" class="btn" data-a="chiudi">Annulla</button><button class="btn primario">Applica</button></div></form>`, {
    submit(f, d) {
      const tipo = f.get("tipo");
      const raw = f.get("valore");
      const valore = tipo === "perc" ? Number(String(raw).replace(",", ".")) : parseEuro(raw);
      if (!Number.isFinite(valore) || valore <= 0 || (tipo === "perc" && valore > 100)) return toast("Valore non valido", { errore: true });
      S.sconto = { tipo, valore };
      d.close();
      render();
    },
  });
}

function paga(metodo) {
  const t = totali();
  if (!S.carrello.length) return;
  if (metodo === "contanti") return pagaContanti(t.totale);
  if (metodo === "paypal") return pagaPaypal(t.totale);
}

function pagaContanti(tot) {
  const tagli = [500, 1000, 2000, 5000, 10000].filter((x) => x > tot).slice(0, 3);
  const d = modal(`<h3>Contanti</h3><div class="cifra">${money(tot)}</div>
    <div class="rapidi"><button class="btn" data-a="ric" data-v="${tot}">Esatto</button>
      ${tagli.map((x) => `<button class="btn" data-a="ric" data-v="${x}">${money(x)}</button>`).join("")}</div>
    <label>Ricevuto<input name="ric" inputmode="decimal" autocomplete="off" placeholder="${euroInput(tot)}"></label>
    <div class="resto">Resto <b>—</b></div>
    <div class="azioni"><button class="btn" data-a="chiudi">Annulla</button><button class="btn primario" data-a="ok">Incassato</button></div>`, {
    ric(b) { d.querySelector("[name=ric]").value = euroInput(Number(b.dataset.v)); aggiorna(); },
    ok() {
      const r = parseEuro(d.querySelector("[name=ric]").value) ?? tot;
      if (Number.isNaN(r)) return toast("Importo ricevuto non valido", { errore: true });
      if (r < tot) return toast(`Mancano ${money(tot - r)}`, { errore: true });
      d.close();
      registraVendita("contanti", { ricevuto: r, resto: r - tot });
    },
  });
  const aggiorna = () => {
    const r = parseEuro(d.querySelector("[name=ric]").value);
    const el = d.querySelector(".resto b");
    el.textContent = r == null || Number.isNaN(r) ? "—" : r < tot ? `mancano ${money(tot - r)}` : money(r - tot);
    el.classList.toggle("manca", r != null && r < tot);
  };
  d.querySelector("[name=ric]").addEventListener("input", aggiorna);
}

function pagaPaypal(tot) {
  const utente = S.config.paypal;
  if (!utente) {
    return modal(`<h3>PayPal</h3><p>Per mostrare il QR con la cifra serve il tuo nome PayPal.Me: impostalo in Impostazioni.</p>
      <div class="azioni"><button class="btn" data-a="chiudi">Chiudi</button><button class="btn primario" data-a="vai">Vai a Impostazioni</button></div>`,
    { vai: (b, d) => { d.close(); S.carrelloAperto = false; S.tab = "impostazioni"; render(); } });
  }
  const url = `https://paypal.me/${encodeURIComponent(utente)}/${(tot / 100).toFixed(2)}EUR`;
  let qr = "";
  if (window.qrcode) {
    const q = window.qrcode(0, "M");
    q.addData(url);
    q.make();
    qr = q.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
  }
  modal(`<h3>PayPal</h3><div class="cifra">${money(tot)}</div>
    <div class="qr">${qr || `<p class="nota">QR non disponibile offline la prima volta: usa il link.</p>`}</div>
    <p class="centro nota">Fai inquadrare il codice. Nel pagamento chiedi di scegliere <b>Amici e familiari</b>.</p>
    <p class="centro"><a href="${esc(url)}" target="_blank" rel="noopener">${esc(url.replace("https://", ""))}</a></p>
    <div class="azioni"><button class="btn" data-a="chiudi">Annulla</button><button class="btn primario" data-a="ok">Pagamento ricevuto</button></div>`,
  { ok: (b, d) => { d.close(); registraVendita("paypal"); } }, "paypal");
}

function registraVendita(metodo, extra = {}) {
  const m = mercatinoCorrente();
  if (!m) return toast("Nessun mercatino aperto", { errore: true });
  const t = totali();
  const v = {
    mercatinoId: m.id, ts: Date.now(), metodo, ...extra,
    righe: S.carrello.map((r) => ({ articoloId: r.articoloId, nome: r.nome, prezzo: r.prezzo, costo: r.costo || 0, qta: r.qta })),
    subtotale: t.subtotale, totale: t.totale,
    sconto: S.sconto ? { ...S.sconto, importo: t.sconto } : null,
    annullata: false, da: S.user.email,
  };
  const id = store.newId("vendite");
  scrivi("set", "vendite", id, v);
  S.carrello = [];
  S.sconto = null;
  S.carrelloAperto = false;
  render();
  toast(`Venduto: ${money(t.totale)} (${METODI[metodo]})`, {
    azione: "Annulla", fn: () => scrivi("update", "vendite", id, { annullata: true }),
  });
}

// ---------- mercatini ----------
function viewMercatini() {
  if (S.dettaglio) {
    const m = S.mercatini.find((x) => x.id === S.dettaglio);
    if (m) return viewDettaglio(m);
    S.dettaglio = null;
  }
  const lista = [...S.mercatini].sort((a, b) =>
    (a.stato === "aperto") - (b.stato === "aperto") || String(a.data).localeCompare(String(b.data))).reverse();
  const anno = String(new Date().getFullYear());
  const tot = { n: 0, incasso: 0, margine: 0 };
  for (const m of S.mercatini) {
    if (!String(m.data).startsWith(anno)) continue;
    const r = riepilogo(m);
    tot.n++; tot.incasso += r.totale; tot.margine += r.margine;
  }
  return top("Mercatini", `<button class="btn primario" data-a="nuovo-mercatino">+ Nuovo</button>`) + `
    <div class="kpi">
      <div><span>Mercatini ${anno}</span><b>${tot.n}</b></div>
      <div><span>Incassato ${anno}</span><b>${money(tot.incasso)}</b></div>
      <div><span>Margine ${anno}</span><b>${money(tot.margine)}</b></div>
    </div>
    ${lista.length ? `<ul class="lista-merc">${lista.map((m) => {
    const r = riepilogo(m);
    return `<li><button data-a="apri-dettaglio" data-id="${m.id}">
        <div><b>${esc(m.nome)}</b><small>${fmtData(m.data)}${m.luogo ? " · " + esc(m.luogo) : ""}</small></div>
        <div class="dx"><span class="stato ${m.stato}">${m.stato === "aperto" ? "Aperto" : "Chiuso"}</span><b>${money(r.totale)}</b></div>
      </button></li>`;
  }).join("")}</ul>` : `<div class="vuoto"><p>Ancora nessun mercatino.</p></div>`}`;
}

function viewDettaglio(m) {
  const r = riepilogo(m);
  const ch = m.chiusura;
  const vendute = S.vendite.filter((v) => v.mercatinoId === m.id).sort((a, b) => b.ts - a.ts);
  const venduti = vendutiPer(m.id);
  const righeArt = { ...r.art };
  for (const id of Object.keys(m.scorte || {})) {
    if (!righeArt[id]) {
      const a = S.articoli.find((x) => x.id === id);
      righeArt[id] = { id, nome: a?.nome || "(articolo eliminato)", qta: 0, incasso: 0 };
    }
  }
  const art = Object.values(righeArt).sort((a, b) => b.qta - a.qta || a.nome.localeCompare(b.nome));
  return `<header class="top"><button class="icona" data-a="chiudi-dettaglio" aria-label="Indietro">${ico(I.indietro)}</button>
      <h1>${esc(m.nome)}</h1><div class="top-dx">${statoSync()}</div></header>
    <p class="sotto">${fmtData(m.data)}${m.luogo ? " · " + esc(m.luogo) : ""} · <span class="stato ${m.stato}">${m.stato === "aperto" ? "Aperto" : "Chiuso"}</span></p>
    <div class="bottoni">
      ${m.stato === "aperto"
    ? `<button class="btn primario" data-a="vai-cassa" data-id="${m.id}">Vai alla cassa</button>
         <button class="btn" data-a="scorte" data-id="${m.id}">Cosa porto</button>
         <button class="btn" data-a="chiudi-cassa" data-id="${m.id}">Chiudi cassa</button>`
    : `<button class="btn" data-a="riapri" data-id="${m.id}">Riapri</button>`}
      <button class="btn" data-a="modifica-mercatino" data-id="${m.id}">Modifica</button>
    </div>
    <div class="kpi">
      <div class="forte"><span>Incasso</span><b>${money(r.totale)}</b></div>
      <div><span>Vendite</span><b>${r.n}</b></div>
      <div><span>Pezzi</span><b>${r.pezzi}</b></div>
      <div><span>Margine</span><b>${money(r.margine)}</b></div>
    </div>
    <section class="scheda"><h2>Incassi</h2><dl class="tabella">
      ${metodiDa(r).map(([k, l]) => `<div><dt>${l}</dt><dd>${money(r.metodi[k])}</dd></div>`).join("")}
      ${r.sconti ? `<div><dt>Sconti fatti</dt><dd>−${money(r.sconti)}</dd></div>` : ""}
      <div><dt>Costo materiali venduti</dt><dd>−${money(r.costo)}</dd></div>
      ${r.banco ? `<div><dt>Costo del banco</dt><dd>−${money(r.banco)}</dd></div>` : ""}
      <div class="tot"><dt>Margine</dt><dd>${money(r.margine)}</dd></div>
    </dl></section>
    ${ch ? `<section class="scheda"><h2>Chiusura cassa</h2><dl class="tabella">
      <div><dt>Chiusa</dt><dd>${new Date(ch.chiusoAl).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" })}</dd></div>
      <div><dt>Fondo cassa</dt><dd>${money(m.fondo)}</dd></div>
      <div><dt>Contanti attesi</dt><dd>${money(ch.contantiAttesi)}</dd></div>
      ${ch.contantiContati != null ? `<div><dt>Contanti contati</dt><dd>${money(ch.contantiContati)}</dd></div>
      <div class="${ch.differenza ? "diff" : ""}"><dt>Differenza</dt><dd>${ch.differenza > 0 ? "+" : ""}${money(ch.differenza)}</dd></div>` : ""}
      </dl>${ch.note ? `<p class="note-testo">${esc(ch.note)}</p>` : ""}</section>` : ""}
    <section class="scheda"><h2>Articoli</h2>
      ${art.length ? `<table class="art"><thead><tr><th>Articolo</th><th>Venduti</th><th>Portati</th><th>Rimasti</th><th>Incasso</th></tr></thead><tbody>
      ${art.map((a) => {
    const p = a.id ? m.scorte?.[a.id] : null;
    return `<tr><td>${esc(a.nome)}</td><td>${a.qta}</td><td>${p ?? "–"}</td><td>${p != null ? p - (venduti[a.id] || 0) : "–"}</td><td>${money(a.incasso)}</td></tr>`;
  }).join("")}</tbody></table>` : `<p class="nota">Nessun articolo venduto o portato.</p>`}
    </section>
    <section class="scheda"><h2>Vendite</h2>
      ${vendute.length ? `<ul class="vendite">${vendute.map((v) => `<li class="${v.annullata ? "annullata" : ""}">
        <span class="ora">${fmtOra(v.ts)}</span>
        <span class="cosa">${v.righe.map((x) => `${x.qta}× ${esc(x.nome)}`).join(", ")}${v.sconto ? ` <small>(${etichettaSconto(v.sconto)})</small>` : ""}<small>${METODI[v.metodo] || v.metodo}</small></span>
        <b>${money(v.totale)}</b>
        <button class="link" data-a="${v.annullata ? "ripristina" : "annulla-vendita"}" data-id="${v.id}">${v.annullata ? "Ripristina" : "Annulla"}</button>
      </li>`).join("")}</ul>` : `<p class="nota">Nessuna vendita.</p>`}
    </section>`;
}

function formMercatino(m) {
  const nuovo = !m;
  m ??= { nome: "", data: oggi(), luogo: "", fondo: 0, costoBanco: 0, note: "" };
  modal(`<form><h3>${nuovo ? "Nuovo mercatino" : "Modifica mercatino"}</h3>
    <label>Nome<input name="nome" required value="${esc(m.nome)}" placeholder="Mercatino di Natale"></label>
    <div class="due"><label>Data<input type="date" name="data" required value="${esc(m.data)}"></label>
      <label>Luogo<input name="luogo" value="${esc(m.luogo)}"></label></div>
    <div class="due"><label>Fondo cassa<input name="fondo" inputmode="decimal" value="${euroInput(m.fondo)}"></label>
      <label>Costo del banco<input name="costoBanco" inputmode="decimal" value="${euroInput(m.costoBanco)}"></label></div>
    <label>Note<textarea name="note" rows="2">${esc(m.note)}</textarea></label>
    <div class="azioni">${nuovo ? "" : `<button type="button" class="btn pericolo" data-a="elimina">Elimina</button>`}<span class="spazio"></span>
      <button type="button" class="btn" data-a="chiudi">Annulla</button><button class="btn primario">${nuovo ? "Apri mercatino" : "Salva"}</button></div></form>`, {
    async elimina(b, d) {
      const n = S.vendite.filter((v) => v.mercatinoId === m.id).length;
      if (!await conferma(`Eliminare "${m.nome}"${n ? ` e le sue ${n} vendite` : ""}? Non si può tornare indietro.`, "Elimina", true)) return;
      for (const v of S.vendite.filter((x) => x.mercatinoId === m.id)) scrivi("remove", "vendite", v.id);
      // mercatino ancora aperto: i pezzi portati tornano tutti in magazzino
      if (m.stato === "aperto") for (const [id, n] of Object.entries(m.scorte || {})) muovi(id, n);
      scrivi("remove", "mercatini", m.id);
      S.dettaglio = null;
      d.close();
      render();
    },
    submit(f, d) {
      const fondo = parseEuro(f.get("fondo")) ?? 0;
      const costoBanco = parseEuro(f.get("costoBanco")) ?? 0;
      if (Number.isNaN(fondo) || Number.isNaN(costoBanco)) return toast("Importo non valido", { errore: true });
      const dati = { nome: f.get("nome").trim(), data: f.get("data"), luogo: f.get("luogo").trim(), fondo, costoBanco, note: f.get("note").trim() };
      d.close();
      if (nuovo) {
        const id = store.newId("mercatini");
        const nm = { ...dati, stato: "aperto", scorte: {}, creato: Date.now() };
        scrivi("set", "mercatini", id, nm);
        S.mercatinoSel = id;
        if (S.articoli.some((a) => a.attivo !== false)) formScorte({ id, ...nm });
      } else {
        scrivi("update", "mercatini", m.id, dati);
      }
      render();
    },
  });
}

function formScorte(m) {
  const prima = { ...(m.scorte || {}) };
  const att = S.articoli.filter((a) => a.attivo !== false || prima[a.id] != null)
    .sort((x, y) => x.nome.localeCompare(y.nome));
  // pezzi che puoi portare = quelli a casa + quelli già portati a questo mercatino
  const disponibili = (a) => (a.giacenza || 0) + (prima[a.id] || 0);
  const d = modal(`<form><h3>Cosa porto a ${esc(m.nome)}</h3>
    <p class="nota">I pezzi che porti escono dal magazzino; alla chiusura della cassa i non venduti rientrano. Lascia vuoto per non contarli.</p>
    <button type="button" class="btn piccolo" data-a="tutto">Porta tutto il magazzino</button>
    <ul class="scorte">${att.map((a) => `<li><span>${esc(a.nome)}<small>${tracciato(a) ? `a casa ${a.giacenza}` : "magazzino non conteggiato"}</small></span>
      <div class="qta"><button type="button" data-a="giu" data-id="${a.id}">−</button>
      <input name="q_${a.id}" inputmode="numeric" autocomplete="off" value="${prima[a.id] ?? ""}">
      <button type="button" data-a="su" data-id="${a.id}">+</button></div></li>`).join("")}</ul>
    <div class="azioni"><button type="button" class="btn" data-a="chiudi">Dopo</button><button class="btn primario">Salva</button></div></form>`, {
    giu(b) { const i = d.querySelector(`[name=q_${b.dataset.id}]`); i.value = Math.max(0, (parseInt(i.value, 10) || 0) - 1); },
    su(b) { const i = d.querySelector(`[name=q_${b.dataset.id}]`); i.value = (parseInt(i.value, 10) || 0) + 1; },
    tutto() {
      let n = 0;
      for (const a of att.filter(tracciato)) {
        d.querySelector(`[name=q_${a.id}]`).value = disponibili(a);
        n++;
      }
      if (!n) toast("Nessun articolo ha i pezzi in magazzino: aggiungili dal Catalogo con ± Pezzi");
    },
    submit(f, dd) {
      const scorte = {};
      for (const [k, v] of f) {
        if (!k.startsWith("q_") || String(v).trim() === "") continue;
        const n = parseInt(v, 10);
        if (Number.isFinite(n) && n >= 0) scorte[k.slice(2)] = n;
      }
      const troppi = att.filter((a) => tracciato(a) && (scorte[a.id] || 0) > disponibili(a));
      if (troppi.length) {
        return toast(`In magazzino non ne hai abbastanza: ${troppi.map((a) => `${a.nome} (max ${disponibili(a)})`).join(", ")}`, { errore: true, durata: 6000 });
      }
      for (const id of new Set([...Object.keys(prima), ...Object.keys(scorte)])) muovi(id, (prima[id] || 0) - (scorte[id] || 0));
      scrivi("update", "mercatini", m.id, { scorte });
      dd.close();
    },
  });
}

function chiudiCassa(m) {
  const r = riepilogo(m);
  const attesi = (m.fondo || 0) + (r.metodi.contanti || 0);
  const rientri = rientriChiusura(m);
  const tornano = Object.entries(rientri).filter(([, n]) => n > 0);
  const nomeArt = (id) => S.articoli.find((a) => a.id === id)?.nome || "?";
  const d = modal(`<form><h3>Chiudi cassa · ${esc(m.nome)}</h3>
    <dl class="tabella">
      <div><dt>Vendite</dt><dd>${r.n} (${r.pezzi} pezzi)</dd></div>
      ${metodiDa(r).map(([k, l]) => `<div><dt>${l}</dt><dd>${money(r.metodi[k])}</dd></div>`).join("")}
      <div class="tot"><dt>Incasso totale</dt><dd>${money(r.totale)}</dd></div>
      <div><dt>Fondo cassa</dt><dd>${money(m.fondo)}</dd></div>
      <div class="tot"><dt>Contanti attesi in cassa</dt><dd>${money(attesi)}</dd></div>
    </dl>
    ${tornano.length ? `<p class="nota">Tornano in magazzino: ${tornano.map(([id, n]) => `${n} ${esc(nomeArt(id))}`).join(", ")}.</p>` : ""}
    <label>Contanti contati <small>(facoltativo)</small><input name="contati" inputmode="decimal" autocomplete="off" placeholder="${euroInput(attesi)}"></label>
    <p class="diff-live"></p>
    <label>Note<textarea name="note" rows="2"></textarea></label>
    <div class="azioni"><button type="button" class="btn" data-a="chiudi">Annulla</button><button class="btn primario">Chiudi cassa</button></div></form>`, {
    submit(f, dd) {
      const contati = parseEuro(f.get("contati"));
      if (Number.isNaN(contati)) return toast("Importo non valido", { errore: true });
      for (const [id, n] of Object.entries(rientri)) muovi(id, n);
      scrivi("update", "mercatini", m.id, {
        stato: "chiuso",
        chiusura: {
          chiusoAl: Date.now(), da: S.user.email, vendite: r.n, pezzi: r.pezzi, totale: r.totale, metodi: r.metodi,
          contantiAttesi: attesi, contantiContati: contati, differenza: contati == null ? null : contati - attesi,
          note: f.get("note").trim(), rientri,
        },
      });
      dd.close();
      S.tab = "mercatini";
      S.dettaglio = m.id;
      render();
      toast("Cassa chiusa");
    },
  });
  d.querySelector("[name=contati]").addEventListener("input", (e) => {
    const c = parseEuro(e.target.value);
    const p = d.querySelector(".diff-live");
    if (c == null || Number.isNaN(c)) { p.textContent = ""; return; }
    const diff = c - attesi;
    p.textContent = diff === 0 ? "Torna al centesimo." : diff > 0 ? `In più: ${money(diff)}` : `Mancano: ${money(-diff)}`;
    p.className = "diff-live " + (diff === 0 ? "ok" : "ko");
  });
}

// ---------- catalogo ----------
function viewCatalogo() {
  const gruppi = {};
  for (const a of [...S.articoli].sort((x, y) => x.nome.localeCompare(y.nome))) (gruppi[a.categoria || ""] ??= []).push(a);
  const chiavi = Object.keys(gruppi).sort((a, b) => (!a) - (!b) || a.localeCompare(b));
  return top("Catalogo", `<button class="btn primario" data-a="nuovo-articolo">+ Articolo</button>`) +
    (S.articoli.length ? chiavi.map((c) => `<h2 class="gruppo">${esc(c || "Senza categoria")}</h2>
      <ul class="lista-art">${gruppi[c].map((a) => `<li class="${a.attivo === false ? "spento" : ""}"><button class="corpo" data-a="modifica-articolo" data-id="${a.id}">
        <span class="mini">${a.foto ? `<img src="${a.foto}" alt="">` : `<span class="iniziali" style="--h:${hue(a.nome)}">${esc(iniziali(a.nome))}</span>`}</span>
        <span class="info"><b>${esc(a.nome)}</b><small>${a.costo ? `costo ${money(a.costo)} · margine ${money(a.prezzo - a.costo)}` : "costo non indicato"}${a.attivo === false ? " · nascosto in cassa" : ""}</small></span>
        <span class="prezzo">${money(a.prezzo)}</span></button>
        <div class="magazzino"><span>${tracciato(a) ? `In magazzino <b class="${a.giacenza <= 0 ? "zero" : ""}">${a.giacenza}</b>${inBanco(a.id) ? ` <small>+ ${inBanco(a.id)} al banco</small>` : ""}` : `<small>Pezzi non conteggiati</small>`}</span>
        <button class="btn piccolo" data-a="produzione" data-id="${a.id}">± Pezzi</button></div></li>`).join("")}</ul>`).join("")
      : `<div class="vuoto">${ico(I.tag)}<h2>Catalogo vuoto</h2><p>Aggiungi le cose che vendi, con foto e prezzo: in cassa basta toccarle.</p>
         <button class="btn primario grande" data-a="nuovo-articolo">Aggiungi il primo articolo</button></div>`);
}

// pezzi portati ai mercatini aperti e non ancora venduti
function inBanco(artId) {
  let n = 0;
  for (const m of mercatiniAperti()) {
    const p = m.scorte?.[artId];
    if (p != null) n += Math.max(0, p - (vendutiPer(m.id)[artId] || 0));
  }
  return n;
}

// "Pezzi": aggiungere i nuovi, togliere rotti o persi, oppure scrivere il conteggio esatto
function formProduzione(a) {
  const modi = {
    piu: { tab: "Nuovi", lab: "Quanti pezzi nuovi hai fatto?", ok: "Aggiungi al magazzino", rapidi: [1, 5, 10] },
    meno: { tab: "Rotti o persi", lab: "Quanti pezzi togli?", ok: "Togli dal magazzino", rapidi: [1, 2, 5] },
    conta: { tab: "Conto esatto", lab: "Quanti pezzi hai a casa adesso?", ok: "Salva il conteggio", rapidi: [] },
  };
  const usabili = Object.keys(modi).filter((k) => k !== "meno" || tracciato(a));
  const d = modal(`<form><h3>${esc(a.nome)}</h3>
    <p>In magazzino adesso: <b>${tracciato(a) ? a.giacenza : "non conteggiati"}</b></p>
    <div class="segmenti" style="grid-template-columns:repeat(${usabili.length},1fr)">${usabili.map((k) =>
    `<label><input type="radio" name="modo" value="${k}" ${k === "piu" ? "checked" : ""}><span>${modi[k].tab}</span></label>`).join("")}</div>
    <label><span class="lab-n"></span><input name="n" inputmode="numeric" autocomplete="off" required></label>
    <div class="rapidi"></div>
    <p class="nota nota-conta" hidden>I pezzi portati ai mercatini aperti non vanno contati: sono già usciti dal magazzino.</p>
    <div class="azioni"><button type="button" class="btn" data-a="chiudi">Annulla</button><button class="btn primario ok-n"></button></div></form>`, {
    piu(b) {
      const i = d.querySelector("[name=n]");
      i.value = (parseInt(i.value, 10) || 0) + Number(b.dataset.v);
    },
    submit(f, dd) {
      const modo = f.get("modo");
      const n = parseInt(f.get("n"), 10);
      if (!Number.isFinite(n) || n < 0 || (n === 0 && modo !== "conta")) return toast("Numero non valido", { errore: true });
      const ora = a.giacenza || 0;
      let dopo;
      if (modo === "piu") {
        dopo = ora + n;
        if (tracciato(a)) muovi(a.id, n);
        else scrivi("update", "articoli", a.id, { giacenza: n });
      } else if (modo === "meno") {
        if (n > ora) return toast(`In magazzino ce ne sono solo ${ora}`, { errore: true });
        dopo = ora - n;
        muovi(a.id, -n);
      } else {
        dopo = n;
        scrivi("update", "articoli", a.id, { giacenza: n });
      }
      dd.close();
      toast(`${a.nome}: in magazzino ${dopo}`);
    },
  });
  const aggiorna = () => {
    const k = d.querySelector("[name=modo]:checked").value;
    const m = modi[k];
    d.querySelector(".lab-n").textContent = m.lab;
    d.querySelector(".ok-n").textContent = m.ok;
    d.querySelector(".rapidi").innerHTML = m.rapidi.map((x) => `<button type="button" class="btn" data-a="piu" data-v="${x}">${k === "meno" ? "−" : "+"}${x}</button>`).join("");
    d.querySelector(".rapidi").hidden = !m.rapidi.length;
    d.querySelector(".nota-conta").hidden = k !== "conta" || !inBanco(a.id);
    const i = d.querySelector("[name=n]");
    i.value = k === "conta" && tracciato(a) ? a.giacenza : "";
  };
  d.querySelector(".segmenti").addEventListener("change", aggiorna);
  aggiorna();
}

function riduciFoto(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const lato = Math.min(img.naturalWidth, img.naturalHeight);
      const out = Math.min(400, lato);
      const c = document.createElement("canvas");
      c.width = c.height = out;
      c.getContext("2d").drawImage(img, (img.naturalWidth - lato) / 2, (img.naturalHeight - lato) / 2, lato, lato, 0, 0, out, out);
      URL.revokeObjectURL(url);
      res(c.toDataURL("image/jpeg", 0.75));
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error("Immagine non leggibile")); };
    img.src = url;
  });
}

function formArticolo(a) {
  const nuovo = !a;
  a ??= { nome: "", prezzo: null, costo: null, categoria: "", attivo: true, foto: "" };
  let foto = a.foto || "";
  const cats = [...new Set(S.articoli.map((x) => x.categoria).filter(Boolean))];
  const anteprima = () => foto ? `<img src="${foto}" alt="">` : `<span class="vuota">Nessuna foto</span>`;
  const d = modal(`<form><h3>${nuovo ? "Nuovo articolo" : "Modifica articolo"}</h3>
    <div class="foto-campo"><div class="foto-prev">${anteprima()}</div>
      <div><label class="btn">Scegli foto<input type="file" accept="image/*" name="file" hidden></label>
      <button type="button" class="link" data-a="togli-foto" ${foto ? "" : "hidden"}>Togli foto</button></div></div>
    <label>Nome<input name="nome" required value="${esc(a.nome)}" autocomplete="off"></label>
    <div class="due"><label>Prezzo<input name="prezzo" inputmode="decimal" required value="${euroInput(a.prezzo)}" autocomplete="off"></label>
      <label>Costo materiali<input name="costo" inputmode="decimal" value="${euroInput(a.costo)}" autocomplete="off"></label></div>
    <div class="due"><label>Categoria<input name="categoria" list="elenco-cat" value="${esc(a.categoria)}" autocomplete="off"></label>
      <label>Pezzi in magazzino<input name="giacenza" inputmode="numeric" value="${a.giacenza ?? ""}" autocomplete="off" placeholder="non conto"></label></div>
    <p class="nota">Per aggiungere o togliere pezzi usa "± Pezzi" nel Catalogo; qui correggi il conteggio. Vuoto = non conto i pezzi.</p>
    <datalist id="elenco-cat">${cats.map((c) => `<option value="${esc(c)}">`).join("")}</datalist>
    <label class="check"><input type="checkbox" name="attivo" ${a.attivo !== false ? "checked" : ""}> Mostra in cassa</label>
    <div class="azioni">${nuovo ? "" : `<button type="button" class="btn pericolo" data-a="elimina">Elimina</button>`}<span class="spazio"></span>
      <button type="button" class="btn" data-a="chiudi">Annulla</button><button class="btn primario">Salva</button></div></form>`, {
    "togli-foto"(b) { foto = ""; d.querySelector(".foto-prev").innerHTML = anteprima(); b.hidden = true; },
    async elimina(b, dd) {
      if (!await conferma(`Eliminare "${a.nome}"? Le vendite già fatte restano nei riepiloghi.`, "Elimina", true)) return;
      scrivi("remove", "articoli", a.id);
      dd.close();
    },
    submit(f, dd) {
      const prezzo = parseEuro(f.get("prezzo"));
      const costo = parseEuro(f.get("costo"));
      if (prezzo == null || Number.isNaN(prezzo) || Number.isNaN(costo)) return toast("Prezzo o costo non valido", { errore: true });
      const gRaw = String(f.get("giacenza")).trim();
      const giacenza = gRaw === "" ? null : parseInt(gRaw, 10);
      if (giacenza !== null && !(giacenza >= 0)) return toast("Pezzi in magazzino non validi", { errore: true });
      const dati = { nome: f.get("nome").trim(), prezzo, costo: costo ?? 0, categoria: f.get("categoria").trim(), attivo: f.get("attivo") === "on", foto };
      // il conteggio si riscrive solo se l'hai cambiato (non cancella i "+ Pezzi" fatti da un altro dispositivo)
      if (nuovo || giacenza !== (a.giacenza ?? null)) dati.giacenza = giacenza;
      if (nuovo) scrivi("set", "articoli", store.newId("articoli"), { ...dati, creato: Date.now() });
      else scrivi("update", "articoli", a.id, dati);
      dd.close();
    },
  });
  d.querySelector("[name=file]").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      foto = await riduciFoto(file);
      d.querySelector(".foto-prev").innerHTML = anteprima();
      d.querySelector("[data-a=togli-foto]").hidden = false;
    } catch (err) { toast(err.message, { errore: true }); }
  });
}

// ---------- impostazioni ----------
function viewImpostazioni() {
  return top("Impostazioni") + `
    <section class="scheda"><h2>Account</h2>
      <p>${store.modo === "locale" ? "Prova locale: i dati restano su questo dispositivo." : `Accesso come <b>${esc(S.user.email)}</b>`}</p>
      <button class="btn" data-a="logout">Esci</button></section>
    <section class="scheda"><h2>PayPal</h2>
      <form data-form="paypal" class="riga-form">
        <label>Nome PayPal.Me<input name="paypal" value="${esc(S.config.paypal || "")}" placeholder="es. mionome" autocomplete="off" autocapitalize="off"></label>
        <button class="btn primario">Salva</button></form>
      <p class="nota">È la parte dopo paypal.me/ del tuo link. In cassa il QR apre PayPal con la cifra già scritta.</p></section>
    <section class="scheda"><h2>Sconti rapidi</h2>
      <div class="chips">${sconti().map((s, i) => `<span class="chip con-x">${etichettaSconto(s)}<button data-a="togli-sconto" data-i="${i}" aria-label="Togli">×</button></span>`).join("") || `<span class="nota">Nessuno</span>`}</div>
      <form data-form="sconto" class="riga-form">
        <label>Tipo<select name="tipo"><option value="perc">Percentuale</option><option value="eur">Euro in meno</option><option value="totale">Totale fisso</option><option value="arrotonda">Arrotonda all'euro</option></select></label>
        <label>Valore<input name="valore" inputmode="decimal" autocomplete="off"></label>
        <button class="btn">Aggiungi</button></form>
      <button class="link" data-a="sconti-default">Ripristina quelli predefiniti</button></section>
    <section class="scheda"><h2>Dati</h2>
      <p>${S.vendite.length} vendite in ${S.mercatini.length} mercatini, ${S.articoli.length} articoli.</p>
      <button class="btn" data-a="csv" ${S.vendite.length ? "" : "disabled"}>Scarica le vendite (CSV per Excel)</button></section>`;
}

function salvaConfig(patch) {
  const { id, ...attuale } = S.config;
  scrivi("set", "config", "generale", { ...attuale, ...patch });
}

function esportaCsv() {
  const mm = Object.fromEntries(S.mercatini.map((m) => [m.id, m]));
  const num = (c) => ((c || 0) / 100).toFixed(2).replace(".", ",");
  const rows = [["Data", "Ora", "Mercatino", "Articolo", "Quantità", "Prezzo", "Importo riga", "Sconto vendita", "Totale vendita", "Metodo", "Annullata"]];
  for (const v of [...S.vendite].sort((a, b) => a.ts - b.ts)) {
    const d = new Date(v.ts);
    v.righe.forEach((r, i) => rows.push([d.toLocaleDateString("it-IT"), fmtOra(v.ts), mm[v.mercatinoId]?.nome || "", r.nome, r.qta,
      num(r.prezzo), num(r.prezzo * r.qta), i ? "" : num(v.subtotale - v.totale), i ? "" : num(v.totale), METODI[v.metodo] || v.metodo, v.annullata ? "sì" : ""]));
  }
  const csv = "﻿" + rows.map((r) => r.map((c) => {
    c = String(c);
    return /[;"\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c;
  }).join(";")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = `vendite-${oggi()}.csv`;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// ---------- azioni ----------
const trova = (coll, id) => S[coll].find((x) => x.id === id);
const A = {
  login: () => store.login().catch((e) => toast("Accesso non riuscito: " + (e.code || e.message), { errore: true })),
  logout: () => store.logout(),
  tab(b) { S.tab = b.dataset.tab; S.dettaglio = null; S.carrelloAperto = false; render(); window.scrollTo(0, 0); },
  categoria(b) { S.categoria = b.dataset.c; render(); },
  "sel-mercatino"(b) { S.mercatinoSel = b.dataset.id; render(); },
  aggiungi(b) {
    const a = trova("articoli", b.dataset.id);
    if (a) aggiungiRiga({ articoloId: a.id, nome: a.nome, prezzo: a.prezzo, costo: a.costo || 0 });
  },
  "importo-libero": importoLibero,
  piu(b) {
    const r = S.carrello[b.dataset.i];
    if (!puoiAggiungere(r.articoloId)) return toast(`Non ci sono altri pezzi di ${r.nome}`, { errore: true });
    r.qta++;
    render();
  },
  meno(b) {
    const r = S.carrello[b.dataset.i];
    if (--r.qta <= 0) S.carrello.splice(b.dataset.i, 1);
    if (!S.carrello.length) { S.sconto = null; S.carrelloAperto = false; }
    render();
  },
  svuota() { S.carrello = []; S.sconto = null; S.carrelloAperto = false; render(); },
  sconto(b) { const s = sconti()[b.dataset.i]; S.sconto = scontoUguale(S.sconto, s) ? null : { ...s }; render(); },
  "sconto-altro": scontoAltro,
  paga: (b) => paga(b.dataset.m),
  "apri-carrello"() { S.carrelloAperto = true; $(".cassa")?.classList.add("aperto"); },
  "chiudi-carrello"() { S.carrelloAperto = false; $(".cassa")?.classList.remove("aperto"); },
  "nuovo-mercatino": () => formMercatino(null),
  "modifica-mercatino": (b) => formMercatino(trova("mercatini", b.dataset.id)),
  "apri-dettaglio"(b) { S.tab = "mercatini"; S.dettaglio = b.dataset.id; S.carrelloAperto = false; render(); window.scrollTo(0, 0); },
  "chiudi-dettaglio"() { S.dettaglio = null; render(); },
  "vai-cassa"(b) { S.mercatinoSel = b.dataset.id; S.tab = "cassa"; S.dettaglio = null; render(); },
  scorte: (b) => formScorte(trova("mercatini", b.dataset.id)),
  "chiudi-cassa": (b) => chiudiCassa(trova("mercatini", b.dataset.id)),
  async riapri(b) {
    if (await conferma("Riaprire il mercatino? Potrai vendere di nuovo e poi rifare la chiusura.", "Riapri")) {
      const m = trova("mercatini", b.dataset.id);
      // i pezzi rientrati alla chiusura tornano al banco
      for (const [id, n] of Object.entries(m?.chiusura?.rientri || {})) muovi(id, -n);
      scrivi("update", "mercatini", b.dataset.id, { stato: "aperto", chiusura: null });
    }
  },
  async "annulla-vendita"(b) {
    if (await conferma("Annullare questa vendita? Esce dai totali (puoi ripristinarla).", "Annulla vendita", true)) {
      scrivi("update", "vendite", b.dataset.id, { annullata: true });
      correggiDopoChiusura(trova("vendite", b.dataset.id), +1);
    }
  },
  ripristina(b) {
    scrivi("update", "vendite", b.dataset.id, { annullata: false });
    correggiDopoChiusura(trova("vendite", b.dataset.id), -1);
  },
  "nuovo-articolo": () => formArticolo(null),
  "modifica-articolo": (b) => formArticolo(trova("articoli", b.dataset.id)),
  produzione: (b) => formProduzione(trova("articoli", b.dataset.id)),
  "togli-sconto"(b) { const l = [...sconti()]; l.splice(b.dataset.i, 1); salvaConfig({ sconti: l }); },
  "sconti-default": () => salvaConfig({ sconti: SCONTI_DEFAULT }),
  csv: esportaCsv,
};
const FORMS = {
  paypal(f) {
    const v = String(f.get("paypal")).trim().replace(/^(https?:\/\/)?(www\.)?paypal\.me\//i, "").replace(/\/.*$/, "");
    salvaConfig({ paypal: v });
    toast(v ? "Nome PayPal.Me salvato" : "PayPal tolto");
  },
  sconto(f, form) {
    const tipo = f.get("tipo");
    let s = { tipo };
    if (tipo !== "arrotonda") {
      const raw = f.get("valore");
      const valore = tipo === "perc" ? Number(String(raw).replace(",", ".")) : parseEuro(raw);
      if (!Number.isFinite(valore) || valore <= 0 || (tipo === "perc" && valore > 100)) return toast("Valore non valido", { errore: true });
      s = { tipo, valore };
    }
    if (sconti().some((x) => scontoUguale(x, s))) return toast("C'è già");
    salvaConfig({ sconti: [...sconti(), s] });
    form.reset();
  },
};

// ---------- avvio ----------
function avviaDati() {
  unsub.forEach((f) => f());
  unsub = [];
  for (const c of ["articoli", "mercatini", "vendite", "config"]) {
    unsub.push(store.watch(c, (docs, pend) => {
      if (c === "config") S.config = docs.find((d) => d.id === "generale") || {};
      else S[c] = docs;
      S.pendenti[c] = pend;
      render();
    }, (err) => {
      if (err.code === "permission-denied") S.negato = true;
      else toast("Errore dati: " + err.message, { errore: true });
      render();
    }));
  }
}

// dati della versione con un solo spazio per tutti: li copia una volta nello spazio del proprietario
function spostaVecchiDati() {
  if (!store.copiaVecchiDati) return;
  store.copiaVecchiDati((n) => toast(`Sposto ${n} documenti nel tuo account, non chiudere l'app…`))
    .then((n) => { if (n) toast(`Fatto: ${n} documenti spostati nel tuo account`); })
    .catch((e) => toast("Spostamento dei dati non riuscito, riprovo al prossimo avvio: " + (e.code || e.message), { errore: true }));
}

const app = $("#app");
app.addEventListener("click", (e) => {
  const b = e.target.closest("[data-a]");
  if (b && A[b.dataset.a]) { e.preventDefault(); A[b.dataset.a](b); }
});
app.addEventListener("submit", (e) => {
  const f = e.target;
  if (!FORMS[f.dataset.form]) return;
  e.preventDefault();
  FORMS[f.dataset.form](new FormData(f), f);
});
addEventListener("online", () => { S.online = true; render(); });
addEventListener("offline", () => { S.online = false; render(); });
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

try {
  store = await initStore();
  store.onAuth((u) => {
    S.user = u;
    S.pronto = true;
    S.negato = false;
    if (u) { avviaDati(); spostaVecchiDati(); }
    else { unsub.forEach((f) => f()); unsub = []; }
    render();
  });
} catch (e) {
  app.innerHTML = `<div class="login"><h1>Banchetto</h1><p>Non riesco ad avviare l'app (${esc(e.message)}). Serve la connessione almeno al primo avvio.</p>
    <button class="btn" onclick="location.reload()">Riprova</button></div>`;
}
