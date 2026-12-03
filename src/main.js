// Start, Aktionen, Ereignisse. Einzige Stelle, die die Uhr liest und den Zufall holt.
import {
  makeId, newList, newItem, newEvent, newRecord, change, sanitizeSettings, buildExport, parseImport,
  DEFAULT_SETTINGS, COLLECTIONS, SANITIZERS,
} from './model.js';
import {
  splitQuickAdd, itemsOf, serverAddress, fromTemplate, parseAmount, parseDayMonth,
  shoppingHistory, shoppingAdd, pendingIds, parseIcs, icsName, addDays, alive, guessCategory, parseQuickWhen, dayNumber, quickTarget, syncProblem,
} from './logic.js';
import * as storage from './storage.js';
import { createClient, markDirty, syncOnce, subscribe } from './sync.js';
import { renderShell, on, shareText, aboUrl, dayLabel } from './ui.js';
import { HOPPER_SVG } from './raven.js';
import { DEFAULT_LIST_NAME, MSG, IMPORT_ERROR, SYNC, ADDRESS_ERROR, errorText } from './texts.js';

const fmtTime = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });

const root = document.getElementById('app');
const rid = () => makeId(crypto.getRandomValues(new Uint8Array(15)));
const now = () => Date.now();
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

let store; let client = null; let unsubscribe = () => {}; let syncTimer = 0; let syncing = false; let again = false;

const state = {
  data: Object.fromEntries(COLLECTIONS.map((c) => [c, []])),
  settings: { ...DEFAULT_SETTINGS },
  session: null, // { serverUrl, token, user:{id,email,name}, household:{id,name,inviteCode}|null }
  householdId: '',
  members: [],
  tab: 'today', shopListId: '', taskListId: '', templateId: '', projectId: '',
  editing: null, calOffset: 0, calView: 'list', calDay: '', mealOffset: 0, flash: '',
  undo: null, // { text, changes:[{collection, id, fields}] } für „rückgängig“
  query: '', prevTab: 'today',
  closeForms: false, fresh: '', // nach dem Speichern: Formulare zu, neuen Eintrag zeigen
  feeds: {}, // fremde Kalender: { [calendarId]: { url, at, events, error } }
  feedLink: '', // Kalender-Abo: geheimer Schlüssel, '' = aus, null = Server kennt es nicht
  push: '', // Erinnerungen auf diesem Gerät, siehe pushSection in ui.js
  lastExport: '',
  installHint: '', // 'ios' | 'prompt' | '' : Hinweis „auf den Home-Bildschirm“
  backupDue: false, // nur auf diesem Gerät und lange nicht gesichert
  sync: { status: 'local', at: 0, message: '' },
  pending: new Set(), // IDs, die noch nicht beim Server sind (Ausgang)
  today: localToday(),
  setup: false, // Einrichtung beim ersten Start
  setupMode: 'local', // gewählter Speicherort im Formular
  // Wurde die App direkt vom Server geöffnet (z. B. über Tailscale), ist das die Serveradresse. GitHub Pages ist kein Server.
  defaultServer: /^https?:$/.test(location.protocol) && !location.hostname.endsWith('github.io') && !['localhost', '127.0.0.1'].includes(location.hostname) ? location.origin : '',
};

// ---- Darstellung -------------------------------------------------------------

function applyTheme() {
  if (state.settings.theme === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', state.settings.theme);
}

let lastTab = '';
function render(focusSelector) {
  state.today = localToday();
  state.now = fmtTime.format(new Date());
  state.nowMs = now();
  updateHints();
  const active = document.activeElement;
  const form = active && active.name ? active.closest('form') : null;
  const keep = focusSelector || (form ? `form[data-form="${form.dataset.form}"] [name="${active.name}"]` : null);
  const typed = !focusSelector && form && 'value' in active ? { value: active.value, start: active.selectionStart } : null;
  // Aufgeklappte Bereiche („neuer kontakt“ …) bleiben beim Neuzeichnen offen, solange man im selben Bereich bleibt.
  const sameTab = lastTab === state.tab;
  // Nach dem Speichern klappen die Formulare zu, damit der neue Eintrag zu sehen ist.
  const key = (d) => d.dataset.key || d.querySelector(':scope > summary')?.textContent;
  const opened = sameTab && !state.closeForms ? new Set([...root.querySelectorAll('details[open]')].map(key)) : new Set();
  state.closeForms = false;
  lastTab = state.tab;
  root.innerHTML = renderShell(state);
  for (const d of root.querySelectorAll('details:not([open])')) if (opened.has(key(d))) d.open = true;
  markPending();
  if (state.fresh) { showFresh(state.fresh); state.fresh = ''; return; }
  const el = keep ? root.querySelector(keep) : null;
  if (!el) return;
  el.focus();
  if (!typed) return;
  if (el.value !== typed.value) el.value = typed.value;
  try { el.setSelectionRange(typed.start, typed.start); } catch { /* kein Textfeld */ }
}

/** Zeilen von Einträgen, die noch nicht beim Server sind, bekommen einen ruhigen Punkt (Idee aus Magpie). */
function markPending() {
  for (const id of state.pending) {
    for (const el of root.querySelectorAll(`[data-id="${id}"]`)) {
      const row = el.closest('.item') || el;
      if (row.classList.contains('pending')) continue;
      row.classList.add('pending');
      row.insertAdjacentHTML('beforeend', `<span class="pending-dot" title="${MSG.pending}"><span class="sr">${MSG.pending}</span></span>`);
    }
  }
}

/** Ausgang neu lesen; true, wenn sich die Markierungen ändern. */
async function loadPending() {
  const next = state.session?.household ? pendingIds(await store.getMeta('outbox')) : new Set();
  const changed = next.size !== state.pending.size || [...next].some((id) => !state.pending.has(id));
  state.pending = next;
  return changed;
}

/** Gerade gespeicherten Eintrag in den Blick holen und kurz hervorheben. */
function showFresh(id) {
  const el = root.querySelector(`[data-id="${id}"]`);
  const row = el?.closest('.item, .taskedit') || el;
  if (!row) return;
  row.classList.add('fresh');
  row.scrollIntoView({ block: 'center', behavior: calm() ? 'smooth' : 'auto' });
}

/** Nach dem Speichern: Bearbeiten beenden, Formulare zuklappen, den Eintrag zeigen. */
function saved(id) {
  state.editing = null; state.closeForms = true; state.fresh = id || '';
  render();
}

// ---- Verlauf: Zurück-Geste und Zurück-Taste bleiben in der App ---------------------------

const view = () => ({ tab: state.tab, projectId: state.projectId });
const sameView = (a, b) => a && b && a.tab === b.tab && (a.projectId || '') === (b.projectId || '');

/** Zu einer Ansicht wechseln und sie im Verlauf merken. */
function navigate(changes, replace = false) {
  Object.assign(state, changes);
  state.editing = null;
  const v = view();
  const depth = history.state?.depth || 0;
  if (replace || sameView(history.state, v)) history.replaceState({ ...v, depth }, '');
  else history.pushState({ ...v, depth: depth + 1 }, '');
  render(); scrollTo(0, 0);
}

addEventListener('popstate', (e) => {
  const v = e.state || { tab: 'today', projectId: '' };
  state.tab = v.tab; state.projectId = v.projectId || ''; state.editing = null;
  render(); scrollTo(0, 0);
});

function flash(text) { state.flash = text; render(); setTimeout(() => { if (state.flash === text) { state.flash = ''; render(); } }, 4000); }

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const calm = () => !matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Ist das der letzte offene Eintrag seiner Liste? Dann gibt es den Raben als kleine Belohnung. */
const lastOpen = (id) => {
  const item = state.data.items.find((i) => i.id === id);
  return !!item && !itemsOf(state.data.items, item.list).some((i) => !i.done && i.id !== id);
};

/** Beim Abhaken der letzten Aufgabe hüpft rechts in der Zeile kurz ein kleiner Rabe und fliegt dann davon. */
function hop(row) {
  if (!row || !lastOpen(row.dataset.id)) return;
  const r = row.getBoundingClientRect();
  const box = document.createElement('div');
  box.innerHTML = HOPPER_SVG;
  const el = box.firstElementChild;
  el.style.left = `${r.right - 120}px`;
  el.style.top = `${r.top + r.height / 2 - 24}px`;
  document.body.append(el);
  if (!calm()) setTimeout(() => el.classList.add('away'), 500);
  setTimeout(() => el.remove(), 1600);
}

/** Kurzes Antippen spürbar machen: Android vibriert, das iPhone (ab iOS 18) klickt über ein Schalter-Feld. */
function haptic() {
  if (navigator.vibrate) { navigator.vibrate(8); return; }
  const label = document.createElement('label');
  const input = document.createElement('input');
  input.type = 'checkbox'; input.setAttribute('switch', '');
  label.append(input); label.style.display = 'none';
  document.body.append(label); label.click(); label.remove();
}

let undoTimer = 0;
/**
 * Felder ändern und „rückgängig“ anbieten: die alten Werte werden gemerkt und beim Rückgängigmachen
 * als neue Änderung gespeichert (damit es auch auf dem anderen Gerät ankommt).
 */
async function changeWithUndo(collection, ids, fields, text) {
  const changes = [];
  for (const id of ids) {
    const rec = state.data[collection].find((r) => r.id === id);
    if (!rec) continue;
    changes.push({ collection, id, fields: Object.fromEntries(Object.keys(fields).map((k) => [k, rec[k]])) });
    await update(collection, id, fields);
  }
  if (text) offerUndo(text, changes);
}

/** „rückgängig“ für 7 Sekunden anbieten; changes setzen beim Antippen die alten Felder wieder. */
function offerUndo(text, changes) {
  if (!changes.length) return;
  state.undo = { text, changes };
  clearTimeout(undoTimer);
  undoTimer = setTimeout(() => { state.undo = null; render(); }, 7000);
}

// ---- Daten -------------------------------------------------------------------

async function loadData() {
  for (const c of COLLECTIONS) state.data[c] = await store.all(c);
}

const ctx = () => ({ id: rid(), household: state.householdId, now: now(), user: state.session?.user.id || null });

async function save(collection, record) {
  await store.put(collection, record);
  const arr = state.data[collection];
  const i = arr.findIndex((r) => r.id === record.id);
  if (i >= 0) arr[i] = record; else arr.push(record);
  if (state.session?.household) { await markDirty(store, collection, record); state.pending.add(record.id); scheduleSync(600); }
}

const update = (collection, id, fields) => {
  const rec = state.data[collection].find((r) => r.id === id);
  return rec ? save(collection, change(collection, rec, fields, now(), state.session?.user.id || null)) : null;
};

const LIST_KEY = { shopping: 'shopListId', tasks: 'taskListId', template: 'templateId' };

async function ensureLists() {
  for (const kind of ['shopping', 'tasks', 'template']) {
    const lists = state.data.lists.filter((l) => l.kind === kind && !l.deleted && !l.archived).sort((a, b) => a.sort - b.sort);
    if (lists.length === 0 && kind !== 'template') { const l = newList(ctx(), kind, DEFAULT_LIST_NAME[kind]); await save('lists', l); lists.push(l); }
    // Bei den Aufgaben darf auch ein Projekt gewählt sein (auch ein abgeschlossenes).
    const project = kind === 'tasks' && state.data.lists.some((l) => l.id === state.taskListId && l.kind === 'project' && !l.deleted);
    if (!project && !lists.some((l) => l.id === state[LIST_KEY[kind]])) state[LIST_KEY[kind]] = lists[0]?.id || '';
  }
}

async function saveSettings(fields) {
  state.settings = sanitizeSettings({ ...state.settings, ...fields });
  await store.setMeta('settings', state.settings);
}

/** Einträge einer Vorlage in eine Liste übernehmen. */
async function applyTemplate(templateId, listId) {
  const target = state.data.lists.find((l) => l.id === listId);
  if (!templateId || !target) return;
  const add = fromTemplate(itemsOf(state.data.items, templateId), itemsOf(state.data.items, listId));
  for (const it of add) {
    await save('items', newItem(ctx(), listId, it.title, target.kind === 'shopping' ? { quantity: it.quantity, category: it.category } : { note: it.note }));
  }
  flash(MSG.templateApplied(add.length));
}

/** Offene Einträge einer Liste als neue Vorlage speichern. */
async function saveTemplate(listId) {
  const list = state.data.lists.find((l) => l.id === listId); if (!list) return;
  const name = prompt('Name der Vorlage', list.name); if (!name) return;
  const t = newList(ctx(), 'template', name); await save('lists', t);
  const open = itemsOf(state.data.items, listId).filter((i) => !i.done);
  for (const i of open) await save('items', newItem(ctx(), t.id, i.title, { quantity: i.quantity, category: i.category, note: i.note }));
  flash(MSG.templateSaved(open.length));
}

/**
 * Speicherort aus dem Formular übernehmen (Einrichtung und Mehr): nur Gerät, oder anmelden / Konto anlegen.
 * @returns {Promise<boolean>} true, wenn es geklappt hat
 */
async function chooseStorage(f, submitter) {
  const fd = new FormData(f);
  const mode = fd.get('storage') || 'local';
  if (mode === 'local') { await saveSettings({ storage: 'local' }); return true; }
  const addr = serverAddress(mode, { host: fd.get('host'), tailnet: fd.get('tailnet'), url: fd.get('url') });
  if (!addr.ok) { alert(ADDRESS_ERROR[addr.error]); return false; }
  const c = createClient(addr.url);
  const email = String(fd.get('email') || ''); const password = String(fd.get('password') || '');
  try {
    if (submitter?.value === 'register') {
      try { await c.register(email, password, String(fd.get('name') || '')); } catch (err) { if (err.status) { alert(MSG.registerFailed); return false; } throw err; }
    }
    const r = await c.login(email, password).catch((err) => { if (err.status) { alert(MSG.loginFailed); return null; } throw err; });
    if (!r) return false;
    await saveSettings({ serverUrl: addr.url, storage: mode });
    state.session = { serverUrl: addr.url, token: r.token, user: r.user, household: null };
    await store.setMeta('session', state.session);
    await connect();
    return true;
  } catch { alert(MSG.serverUnreachable); return false; }
}

/** Alle lokalen Einträge in einen anderen Haushalt verschieben (nach Beitritt). Leere Listen fallen weg. */
async function moveToHousehold(householdId) {
  state.householdId = householdId;
  await store.setMeta('household', householdId);
  for (const c of COLLECTIONS) {
    for (const r of state.data[c]) {
      if (r.household === householdId) continue;
      const empty = c === 'lists' && itemsOf(state.data.items, r.id).length === 0;
      await save(c, change(c, r, { household: householdId, deleted: r.deleted || empty }, now(), state.session?.user.id || null));
    }
  }
}

// ---- Fremde Kalender -----------------------------------------------------------------

const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Berlin';
const FEED_TTL = 30 * 60000;
let feedsLoading = false;

/** Grund, warum ein Kalender nicht lädt, als Schlüssel für MSG.feedErrors. */
function feedErrorCode(status, body) {
  const m = body.match(/feed_(\d+|unreachable|too_large)/i);
  if (m) return /^(401|403|404|410)$/.test(m[1]) ? 'gone' : m[1] === 'too_large' ? 'large' : 'remote';
  if (/unknown_calendar/i.test(body)) return 'sync';
  if (status === 404) return 'oldserver';
  return status === 401 ? 'auth' : 'remote';
}

/** Kalender-Abos laden, die neu sind oder deren letzter Abruf länger als 30 Minuten her ist. */
async function refreshFeeds(force = false) {
  if (feedsLoading) return;
  feedsLoading = true;
  try {
    const cals = alive(state.data.calendars).filter((c) => c.url);
    let changed = false;
    for (const c of cals) {
      const f = state.feeds[c.id];
      if (!force && f && f.url === c.url && now() - f.at < (f.error ? 60000 : FEED_TTL)) continue;
      let next;
      const s = state.session;
      try {
        let res;
        try {
          res = s?.household
            ? await fetch(`${s.serverUrl}/api/hm/ics?url=${encodeURIComponent(c.url)}`, { headers: { Authorization: client?.token || s.token } })
            : await fetch(c.url);
        } catch {
          // Ohne Server sperrt meist der Browser (CORS), mit Server ist der Mac mini nicht erreichbar.
          throw new Error(s?.household ? 'server' : 'local');
        }
        if (!res.ok) throw new Error(feedErrorCode(res.status, await res.text().catch(() => '')));
        const text = await res.text();
        if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error('notics');
        next = { url: c.url, at: now(), events: parseIcs(text, c.id, ZONE, addDays(state.today, -60)), error: '' };
        // Ohne eigenen Namen den des Kalenders übernehmen (Apple-Kalender bringen ihn mit), für alle im Haushalt.
        const name = !c.title && icsName(text);
        if (name) await update('calendars', c.id, { title: name });
      } catch (err) {
        // Alte Termine behalten, wenn der Kalender gerade nicht erreichbar ist.
        next = { url: c.url, at: now(), events: f?.url === c.url ? f.events : [], error: String(err?.message || err) };
      }
      state.feeds = { ...state.feeds, [c.id]: next };
      changed = true;
    }
    for (const id of Object.keys(state.feeds)) if (!cals.some((c) => c.id === id)) { const { [id]: _, ...rest } = state.feeds; state.feeds = rest; changed = true; }
    if (changed) { await store.setMeta('feeds', state.feeds); render(); }
  } finally { feedsLoading = false; }
}

/** Link des Kalender-Abos anlegen, erneuern oder abschalten (fn liefert den neuen Schlüssel). */
async function aboChange(fn) {
  state.editing = 'abo';
  try { state.feedLink = await fn(); } catch { alert(MSG.aboFailed); }
  render();
}

// ---- Erinnerungen (Web Push) -----------------------------------------------------------

const b64urlBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));

async function pushKey() {
  const res = await fetch(`${state.session.serverUrl}/api/hm/push-key`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()).publicKey;
}

/** Stand der Erinnerungen auf diesem Gerät ermitteln. */
async function checkPush() {
  if (!state.session) { state.push = ''; return; }
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) { state.push = 'unsupported'; render(); return; }
  try {
    if (!(await pushKey())) { state.push = 'no-server'; render(); return; }
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    state.push = sub ? 'on' : Notification.permission === 'denied' ? 'denied' : 'off';
  } catch { state.push = ''; }
  render();
}

async function pushOn() {
  try {
    const key = await pushKey();
    if (!key) { state.push = 'no-server'; render(); return; }
    if ((await Notification.requestPermission()) !== 'granted') { state.push = 'denied'; render(); return; }
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlBytes(key) });
    const j = sub.toJSON();
    try {
      await client.request('POST', '/api/collections/push_subs/records', { user: state.session.user.id, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth });
    } catch (err) { if (err?.status !== 400) throw err; } // 400: Gerät ist schon angemeldet
    state.push = 'on'; haptic(); render();
  } catch { alert(MSG.pushFailed); }
}

async function pushOff() {
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      const filter = encodeURIComponent(`endpoint = "${sub.endpoint.replace(/"/g, '')}"`);
      const found = await client.request('GET', `/api/collections/push_subs/records?filter=${filter}`).catch(() => ({ items: [] }));
      for (const r of found.items) await client.request('DELETE', `/api/collections/push_subs/records/${r.id}`).catch(() => {});
      await sub.unsubscribe();
    }
    state.push = 'off'; render();
  } catch { alert(MSG.pushFailed); }
}

// ---- Abgleich ------------------------------------------------------------------

function setSync(status, message = '') {
  const before = syncProblem(state.sync.status) ? `${state.sync.status}:${state.sync.message}` : '';
  state.sync = { status, at: status === 'ok' ? now() : state.sync.at, message };
  // Oben steht nur etwas, wenn der Abgleich nicht klappt; „syncing“ ändert daran nichts.
  if (status === 'syncing') return;
  const after = syncProblem(status) ? `${status}:${message}` : '';
  if (state.session && before !== after) render();
}

function scheduleSync(ms = 0) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(runSync, ms);
}

async function runSync() {
  if (!client || !state.session?.household) return;
  if (syncing) { again = true; return; }
  syncing = true;
  setSync('syncing');
  try {
    const r = await syncOnce(client, store, state.session.household.id);
    if (r.pulled) await loadData();
    const marks = await loadPending();
    if (r.pulled) await ensureLists();
    if (r.pulled || marks) render();
    setSync('ok');
    refreshFeeds();
  } catch (err) {
    if (await loadPending()) render();
    setSync(navigator.onLine === false ? 'offline' : 'error', errorText(err));
  } finally {
    syncing = false;
    if (again) { again = false; scheduleSync(0); }
  }
}

async function connect() {
  const s = state.session;
  client = createClient(s.serverUrl);
  client.setToken(s.token);
  try {
    const r = await client.refresh();
    s.token = r.token; s.user = r.user;
    const households = await client.households();
    const current = households.find((h) => h.id === s.household?.id) || households[0] || null;
    s.household = current ? { id: current.id, name: current.name, inviteCode: current.inviteCode } : null;
    await store.setMeta('session', s);
    if (s.household && s.household.id !== state.householdId) await moveToHousehold(s.household.id);
    // Private Geschenkideen, die vor der Anmeldung entstanden sind, gehören ab jetzt diesem Konto.
    for (const g of state.data.gifts.filter((x) => x.private && !x.owner)) await update('gifts', g.id, { owner: s.user.id });
    if (s.household) {
      state.members = (await client.members()).filter((m) => m.household === s.household.id);
      // Kalender-Abo: null, wenn der Server es noch nicht kennt (ältere Mac-App).
      state.feedLink = await client.feedToken(s.household.id).catch(() => null);
      unsubscribe(); unsubscribe = subscribe(client, () => scheduleSync(300));
      scheduleSync(0);
    }
    render();
    checkPush();
  } catch (err) {
    setSync(err?.status === 401 ? 'auth' : 'offline', errorText(err));
  }
}

// ---- Aktionen --------------------------------------------------------------------

const actions = {
  tab: (el) => {
    if (el.dataset.tab === 'search' && state.tab === 'search') { actions.back({ dataset: { tab: state.prevTab } }); return; }
    if (el.dataset.tab === 'search') state.prevTab = state.tab;
    navigate({ tab: el.dataset.tab });
    if (el.dataset.tab === 'search') root.querySelector('[data-live="search"]')?.focus();
  },
  /** Zurück wie die Geste; ohne Verlauf (z. B. frisch geöffnet) zur übergeordneten Seite. */
  back: (el) => {
    if ((history.state?.depth || 0) > 0) history.back();
    else navigate({ tab: el.dataset.tab || 'today', projectId: '' }, true);
  },
  toggle: async (el) => {
    haptic();
    // Abgehakte Zeile erst ruhig ausblenden, dann umsortieren.
    const row = el.closest('.item');
    if (el.checked) hop(row);
    if (el.checked && row && calm()) { row.classList.add('settling'); await wait(420); }
    await changeWithUndo('items', [el.dataset.id], { done: el.checked }, el.checked ? MSG.undoDone : '');
    render();
  },
  undo: async () => {
    const u = state.undo; if (!u) return;
    state.undo = null; clearTimeout(undoTimer);
    for (const c of u.changes) await update(c.collection, c.id, c.fields);
    haptic(); render();
  },
  'share-list': async (el) => {
    const list = state.data.lists.find((l) => l.id === el.dataset.id); if (!list) return;
    const text = shareText(state, list.id);
    if (navigator.share) { try { await navigator.share({ title: list.name, text }); } catch { /* abgebrochen */ } return; }
    try { await navigator.clipboard.writeText(text); flash(MSG.listCopied); } catch { /* Kopieren nicht erlaubt */ }
  },
  'meal-shop': (el) => { state.mealShop = state.mealShop === el.dataset.id ? '' : el.dataset.id; render(); },
  'contact-open': (el) => { state.contactOpen = state.contactOpen === el.dataset.id ? '' : el.dataset.id; render(); },
  copy: async (el) => { try { await navigator.clipboard.writeText(el.dataset.text); haptic(); flash(MSG.copiedValue); } catch { /* Kopieren nicht erlaubt */ } },
  'search-for': (el) => { state.query = el.dataset.text; render('[data-live="search"]'); },
  'open-result': (el) => {
    const { area, id, list } = el.dataset;
    if (area === 'shopping' || area === 'tasks') { state[LIST_KEY[area]] = list; navigate({ tab: area }); state.editing = id; }
    else if (area === 'project') { state.taskListId = list; navigate({ tab: 'tasks' }); state.editing = id === list ? null : id; }
    else if (area === 'gifts') navigate({ tab: 'contacts' });
    else { navigate({ tab: area }); if (['calendar', 'notes', 'contacts', 'chores'].includes(area)) state.editing = id; }
    render();
    const target = root.querySelector(`[data-id="${id}"]`);
    if (target) target.scrollIntoView({ block: 'center' }); else scrollTo(0, 0);
  },
  'abo-on': () => aboChange(() => client.newFeedToken(state.session.household.id)),
  'abo-renew': () => confirm(MSG.aboRenewAsk) && aboChange(() => client.newFeedToken(state.session.household.id)),
  'abo-off': () => confirm(MSG.aboOffAsk) && aboChange(async () => { await client.feedOff(state.session.household.id); return ''; }),
  'abo-copy': async () => { try { await navigator.clipboard.writeText(aboUrl(state)); flash(MSG.aboCopied); } catch { /* Kopieren nicht erlaubt */ } },
  'reload-feeds': () => { state.editing = 'feeds'; refreshFeeds(true); },
  'push-on': () => pushOn(),
  'push-off': () => pushOff(),
  'push-test': async () => {
    try { await client.request('POST', '/api/hm/push-test'); flash(MSG.pushTestSent); } catch { alert(MSG.pushFailed); }
  },
  'pick-list': (el) => {
    // Im Listenmenü stehen auch „umbenennen“, „neue liste“, „neues projekt“ und die Vorlagen.
    const current = state[LIST_KEY[el.dataset.kind]];
    const pick = el.value;
    if (pick.startsWith('__') || pick.startsWith('tpl:')) el.value = current;
    if (pick === '__project') { actions['new-list']({ dataset: { kind: 'project' } }); return; }
    if (pick === '__save-template') { saveTemplate(current); return; }
    if (pick.startsWith('tpl:')) { applyTemplate(pick.slice(4), current); return; }
    if (el.value === '__new') { el.value = current; actions['new-list'](el); return; }
    if (el.value === '__rename') { el.value = current; actions['rename-list']({ dataset: { id: current } }); return; }
    state[LIST_KEY[el.dataset.kind]] = el.value; render();
  },
  'new-list': async (el) => {
    const name = prompt(el.dataset.kind === 'template' ? 'Name der Vorlage' : 'Name der neuen Liste', el.dataset.kind === 'template' && !state.templateId ? DEFAULT_LIST_NAME.template : ''); if (!name) return;
    const l = newList(ctx(), el.dataset.kind, name); await save('lists', l);
    state[LIST_KEY[el.dataset.kind === 'project' ? 'tasks' : el.dataset.kind]] = l.id; render();
  },
  'rename-list': async (el) => {
    const l = state.data.lists.find((x) => x.id === el.dataset.id);
    const name = prompt('Neuer Name', l?.name || ''); if (!name) return;
    await update('lists', l.id, { name }); render();
  },
  'clear-done': async (el) => {
    const done = itemsOf(state.data.items, el.dataset.id).filter((x) => x.done).map((x) => x.id);
    await changeWithUndo('items', done, { deleted: true }, MSG.undoCleared(done.length));
    render();
  },
  edit: (el) => { state.editing = state.editing === el.dataset.id ? null : el.dataset.id; render(); },
  'delete-item': async (el) => { await changeWithUndo('items', [el.dataset.id], { deleted: true }, MSG.undoDeleted); state.editing = null; render(); },
  'edit-event': (el) => { state.editing = el.dataset.id; render(); root.querySelector('.event-form')?.scrollIntoView({ block: 'start' }); },
  'cancel-edit': () => { state.editing = null; render(); },
  'delete-event': async (el) => { await changeWithUndo('events', [el.dataset.id], { deleted: true }, MSG.undoDeleted); state.editing = null; render(); },
  'cal-move': (el) => { state.calOffset += Number(el.dataset.step); render(); },
  'cal-view': (el) => { state.calView = el.dataset.view; state.calOffset = 0; state.calDay = ''; store.setMeta('calView', state.calView); render(); },
  'cal-month': () => { state.calView = 'month'; state.calOffset = 0; state.calDay = ''; store.setMeta('calView', 'month'); navigate({ tab: 'calendar' }); },
  'cal-week': () => { state.calView = 'list'; state.calOffset = 0; store.setMeta('calView', 'list'); navigate({ tab: 'calendar' }); },
  'cal-day': (el) => { state.calDay = el.dataset.date; state.editing = null; render(); },
  'meal-move': (el) => { state.mealOffset += Number(el.dataset.step); render(); },
  theme: async (el) => { await saveSettings({ theme: el.value }); applyTheme(); render(); },
  'pick-storage': (el) => {
    // Nur ein- und ausblenden, nicht neu zeichnen, damit Eingetipptes erhalten bleibt.
    state.setupMode = el.value;
    for (const box of el.form.querySelectorAll('[data-modes]')) {
      const show = box.dataset.modes.split(' ').includes(el.value);
      box.hidden = !show;
      if (box.tagName === 'FIELDSET') box.disabled = !show;
    }
  },
  'toggle-module': async (el) => {
    const set = new Set(state.settings.modules);
    if (el.checked) set.add(el.value); else set.delete(el.value);
    await saveSettings({ modules: [...set] }); render();
  },
  delete: async (el) => {
    if (el.dataset.confirm && !confirm(MSG.confirmDelete)) return;
    await changeWithUndo(el.dataset.collection, [el.dataset.id], { deleted: true }, MSG.undoDeleted);
    state.editing = null;
    if (el.dataset.id === state.projectId) state.projectId = '';
    if (el.dataset.collection === 'lists') await ensureLists();
    if (el.dataset.collection === 'calendars') refreshFeeds();
    render();
  },
  restore: async (el) => {
    const { collection, id } = el.dataset;
    await update(collection, id, { deleted: false });
    if (collection === 'lists') await ensureLists();
    if (collection === 'calendars') refreshFeeds();
    haptic(); flash(MSG.restored);
  },
  unpin: async (el) => { await changeWithUndo('notes', [el.dataset.id], on(state, 'notes') ? { pinned: false } : { deleted: true }, MSG.undoUnpinned); render(); },
  'chore-done': async (el) => {
    await update('chores', el.dataset.id, el.checked ? { lastDone: state.today, doneBy: state.session?.user.id || null } : { lastDone: null, doneBy: null });
    render();
  },
  settle: async (el) => {
    await save('expenses', newRecord('expenses', ctx(), { kind: 'settle', title: 'Ausgleich', amount: Number(el.dataset.cents), date: state.today, paidBy: el.dataset.from, people: [el.dataset.to] }));
    render();
  },
  'archive-project': async (el) => {
    const p = state.data.lists.find((l) => l.id === el.dataset.id);
    await update('lists', p.id, { archived: !p.archived }); render();
  },
  'gift-status': (el) => update('gifts', el.dataset.id, { status: el.value }),
  'sync-now': () => scheduleSync(0),
  'open-storage': () => { state.openStorage = true; navigate({ tab: 'more' }); state.openStorage = false; },
  'dismiss-hint': async (el) => {
    if (el.dataset.hint === 'install') hintMeta.installDismissed = true; else hintMeta.backupLater = state.today;
    await store.setMeta('hints', hintMeta); render();
  },
  install: async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice.catch(() => null);
    installPrompt = null; render();
  },
  'copy-code': async () => { try { await navigator.clipboard.writeText(state.session.household.inviteCode); flash(MSG.copied); } catch { /* Kopieren nicht erlaubt */ } },
  logout: async () => {
    if (!confirm(MSG.confirmLogout)) return;
    unsubscribe(); client = null; state.session = null; state.members = [];
    state.setupMode = state.settings.storage;
    await store.setMeta('session', null); render();
  },
  export: async () => {
    const data = buildExport(state.data, state.settings, new Date().toISOString());
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    a.download = `hugin-munin-${state.today}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    state.lastExport = state.today; await store.setMeta('lastExport', state.today); render();
  },
  import: async (el) => {
    const file = el.files?.[0]; if (!file) return;
    const r = parseImport(await file.text());
    el.value = '';
    if (!r.ok) { alert(IMPORT_ERROR[r.error]); return; }
    const n = COLLECTIONS.reduce((s, c) => s + r.data[c].length, 0);
    if (!confirm(MSG.confirmImport(n))) return;
    for (const c of COLLECTIONS) {
      for (const rec of r.data[c]) await save(c, SANITIZERS[c]({ ...rec, household: state.householdId, changedAt: Math.max(rec.changedAt, now()) }));
    }
    await ensureLists(); flash(MSG.imported(n, r.skipped));
  },
};

/**
 * Einkauf eintragen, ohne Doppelte (shoppingAdd): Offenes bleibt, Abgehaktes kommt zurück.
 * Bereich: von Hand gewählt, sonst wie beim letzten Mal, sonst aus dem Namen geraten.
 * Liefert die Zählung und die Änderungen für „rückgängig“.
 */
async function addShopping(text, chosen, listId = state.shopListId) {
  const known = shoppingHistory(state.data.items, new Set(state.data.lists.filter((l) => l.kind === 'shopping').map((l) => l.id))).category;
  const r = { added: 0, revived: 0, already: 0, changes: [] };
  for (const p of splitQuickAdd(text)) {
    const hit = shoppingAdd(state.data.items, listId, p.title);
    if (hit.action === 'open') { r.already++; continue; }
    if (hit.action === 'revive') {
      const old = state.data.items.find((i) => i.id === hit.id);
      r.changes.push({ collection: 'items', id: hit.id, fields: { done: true, sort: old.sort, quantity: old.quantity } });
      await update('items', hit.id, { done: false, sort: now(), ...(p.quantity ? { quantity: p.quantity } : {}) });
      r.revived++; continue;
    }
    const category = chosen || known.get(p.title.toLowerCase()) || guessCategory(p.title) || 'other';
    const item = newItem(ctx(), listId, p.title, { quantity: p.quantity, category });
    await save('items', item);
    r.changes.push({ collection: 'items', id: item.id, fields: { deleted: true } });
    r.added++;
  }
  return r;
}

const quickEventFields = (q, date) => ({
  title: q.title, startDate: date, endDate: date, startTime: q.startTime, endTime: q.endTime,
  repeat: 'none', repeatInterval: 1, repeatUntil: null, notes: '', people: [],
});

const forms = {
  /** Zutaten eines Essens auf die Einkaufsliste, ohne Doppelte, mit einem „rückgängig“ für alles. */
  'meal-shop': async (f) => {
    const lines = [...f.querySelectorAll('[name="line"]:checked')].map((x) => x.value);
    state.mealShop = '';
    if (!lines.length) { render(); return; }
    const r = await addShopping(lines.join('\n'), '', f.list.value);
    offerUndo(MSG.mealToShop(r.added + r.revived, r.already), r.changes);
    if (!r.changes.length) flash(MSG.alreadyOnList(r.already)); else render();
  },
  'add-shopping': async (f) => {
    const r = await addShopping(f.text.value, f.category.value);
    if (r.already && !r.added && !r.revived) flash(MSG.alreadyOnList(r.already));
    render('form[data-form="add-shopping"] [name="text"]');
  },
  /** Schnelleingabe auf „heute“: mit Uhrzeit ein Termin, sonst eine Aufgabe. Tag und Uhrzeit stehen im Text. */
  'quick-add': async (f) => {
    const text = f.text.value.trim();
    if (!text) return;
    const q = parseQuickWhen(text, state.today);
    if (!q.title) { alert(MSG.quickNoTitle); return; }
    const kind = quickTarget(q, on(state, 'tasks'), on(state, 'calendar'));
    if (!kind) return;
    if (kind === 'calendar') {
      const date = q.date || state.today;
      await save('events', newEvent(ctx(), quickEventFields(q, date)));
      flash(MSG.quickEvent(dayLabel(date, state.today), q.startTime));
    } else {
      await save('items', newItem(ctx(), state.taskListId, q.title, { dueDate: q.date }));
      flash(MSG.quickTask(q.date ? dayLabel(q.date, state.today) : ''));
    }
    render('form[data-form="quick-add"] [name="text"]');
  },
  'quick-event': async (f) => {
    const q = parseQuickWhen(f.text.value, state.today);
    if (!q.title) { alert(MSG.quickNoTitle); return; }
    const month = state.calView === 'month';
    const date = q.date || (month && state.calDay) || state.today;
    const ev = newEvent(ctx(), quickEventFields(q, date));
    await save('events', ev);
    // Dorthin blättern, wo der Termin steht.
    if (month) { state.calOffset = (Number(date.slice(0, 4)) - Number(state.today.slice(0, 4))) * 12 + Number(date.slice(5, 7)) - Number(state.today.slice(5, 7)); state.calDay = date; }
    else state.calOffset = Math.floor((dayNumber(date) - dayNumber(state.today)) / 28);
    f.reset();
    saved(ev.id);
  },
  'edit-meal': async (f) => { await update('meals', f.dataset.id, { title: f.title.value, note: f.note.value }); saved(f.dataset.id); },
  'edit-shop': async (f) => {
    await update('items', f.dataset.id, { title: f.title.value, quantity: f.quantity.value, category: f.category.value, note: f.note.value });
    state.editing = null; render();
  },
  search: () => { document.activeElement?.blur(); },
  'add-calendar': async (f) => {
    const c = newRecord('calendars', ctx(), { title: f.title.value, url: f.url.value });
    if (!c.url) { alert(MSG.badFeedUrl); return; }
    state.editing = 'feeds';
    await save('calendars', c); render();
    // Der Server lädt nur Kalender, die er schon kennt: erst abgleichen.
    if (state.session?.household) {
      clearTimeout(syncTimer);
      while (syncing) await wait(100);
      await runSync();
    }
    refreshFeeds(true);
  },
  'add-task': async (f) => {
    await save('items', newItem(ctx(), state.taskListId, f.title.value, { dueDate: f.dueDate.value || null }));
    render('form[data-form="add-task"] [name="title"]');
  },
  'edit-task': async (f) => {
    await update('items', f.dataset.id, {
      title: f.title.value, dueDate: f.dueDate.value || null, note: f.note.value,
      assignee: f.assignee ? f.assignee.value || null : null, important: f.important.checked,
    });
    state.editing = null; render();
  },
  'save-event': async (f) => {
    const fields = {
      title: f.title.value, startDate: f.startDate.value, endDate: f.endDate.value || f.startDate.value,
      startTime: f.startTime.value || null, endTime: f.endTime.value || null, repeat: f.repeat.value,
      repeatInterval: Number(f.repeatInterval.value) || 1, repeatUntil: f.repeatUntil.value || null,
      notes: f.notes.value, people: [...f.querySelectorAll('[name="people"]:checked')].map((x) => x.value),
    };
    let id = f.dataset.id;
    if (id) await update('events', id, fields);
    else { const ev = newEvent(ctx(), fields); id = ev.id; await save('events', ev); }
    saved(id);
  },
  setup: async (f, submitter) => {
    await saveSettings({ modules: new FormData(f).getAll('modules') });
    if (!(await chooseStorage(f, submitter))) return;
    state.setup = false; await store.setMeta('setupPending', false);
    navigate({ tab: state.session && !state.session.household ? 'more' : 'today' }, true);
  },
  login: async (f, submitter) => { if (await chooseStorage(f, submitter)) render(); },
  'add-meal': async (f) => {
    await save('meals', newRecord('meals', ctx(), { date: f.date.value, slot: f.slot.value, title: f.title.value }));
    render('form[data-form="add-meal"] [name="title"]');
  },
  'save-chore': async (f) => {
    const fields = {
      title: f.title.value, unit: f.unit.value, interval: Number(f.interval.value) || 1, startDate: f.startDate.value,
      people: [...f.querySelectorAll('[name="people"]:checked')].map((x) => x.value),
    };
    let id = f.dataset.id;
    if (id) await update('chores', id, fields);
    else { const c = newRecord('chores', ctx(), { ...fields }); id = c.id; await save('chores', c); }
    saved(id);
  },
  'add-expense': async (f) => {
    const amount = parseAmount(f.amount.value);
    if (amount === null) { alert(MSG.badAmount); return; }
    // Beteiligte ausdrücklich speichern, damit alte Ausgaben nicht auf später Dazugekommene verteilt werden.
    const people = [...f.querySelectorAll('[name="people"]:checked')].map((x) => x.value);
    const e = newRecord('expenses', ctx(), {
      kind: 'expense', title: f.title.value, amount, date: f.date.value,
      paidBy: f.paidBy ? f.paidBy.value : state.session?.user.id || null, people,
    });
    await save('expenses', e);
    saved(e.id);
  },
  'save-note': async (f) => {
    const fields = { title: f.title.value, body: f.body.value, ...(f.pinned ? { pinned: f.pinned.checked } : {}) };
    if (!fields.title.trim() && !fields.body.trim()) return;
    let id = f.dataset.id;
    if (id) await update('notes', id, fields);
    else { const n = newRecord('notes', ctx(), { ...fields }); id = n.id; await save('notes', n); }
    saved(id);
  },
  'save-contact': async (f) => {
    const birthday = f.birthday.value.trim() ? parseDayMonth(f.birthday.value) : null;
    if (f.birthday.value.trim() && !birthday) { alert(MSG.badBirthday); return; }
    const fields = {
      name: f.name.value, birthday, birthYear: Number(f.birthYear.value) || null, phone: f.phone.value,
      email: f.email.value, address: f.address.value, note: f.note.value,
    };
    let id = f.dataset.id;
    if (id) await update('contacts', id, fields);
    else { const c = newRecord('contacts', ctx(), { ...fields }); id = c.id; await save('contacts', c); }
    saved(id);
  },
  'add-gift': async (f) => {
    const extra = f.extra.value.trim(); const isLink = /^https?:\/\/\S+$/.test(extra);
    const g = newRecord('gifts', ctx(), {
      forName: f.forName.value, title: f.title.value, link: isLink ? extra : null, note: isLink ? null : extra,
      private: f.private.checked, owner: state.session?.user.id || null,
    });
    await save('gifts', g);
    saved(g.id);
  },
  'create-household': async (f) => {
    const inviteCode = rid() + rid().slice(0, 9);
    const h = await client.createHousehold({ id: state.householdId, name: f.name.value, members: [state.session.user.id], inviteCode });
    state.session.household = { id: h.id, name: h.name, inviteCode: h.inviteCode };
    await store.setMeta('session', state.session);
    for (const c of COLLECTIONS) for (const r of state.data[c]) await markDirty(store, c, r);
    await connect();
  },
  join: async (f) => {
    if (state.data.items.some((i) => !i.deleted) && !confirm(MSG.confirmJoin)) return;
    try {
      const h = await client.join(f.code.value.trim());
      state.session.household = { id: h.id, name: h.name, inviteCode: f.code.value.trim() };
      await store.setMeta('session', state.session);
      await moveToHousehold(h.id);
      await connect();
    } catch (err) { alert(err?.status === 404 || err?.status === 400 ? MSG.joinFailed : errorText(err)); }
  },
};

root.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || isInput(el)) return;
  actions[el.dataset.action]?.(el);
});
const isInput = (el) => el.tagName === 'SELECT' || ['checkbox', 'radio', 'file'].includes(el.type);
root.addEventListener('change', (e) => {
  const el = e.target.closest('[data-action]');
  if (el && isInput(el)) actions[el.dataset.action]?.(el);
});
root.addEventListener('input', (e) => {
  if (e.target.dataset.live !== 'search') return;
  state.query = e.target.value; render();
});
root.addEventListener('submit', (e) => {
  const f = e.target.closest('form[data-form]'); if (!f) return;
  e.preventDefault();
  forms[f.dataset.form]?.(f, e.submitter);
});
root.addEventListener('keydown', (e) => {
  if (e.target.getAttribute('role') !== 'tab' || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  const tabs = [...root.querySelectorAll('[role="tab"]')];
  const next = tabs[(tabs.indexOf(e.target) + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
  actions.tab(next); root.querySelector(`[data-tab="${next.dataset.tab}"]`)?.focus();
});
// ---- Wischen: nach rechts abhaken, nach links löschen ---------------------------------

let swipe = null;
root.addEventListener('touchstart', (e) => {
  const row = e.target.closest('[data-swipe]');
  if (!row || e.touches.length > 1 || e.target.closest('select, button:not(.open), input:not([type="checkbox"]), textarea')) { swipe = null; return; }
  swipe = { row, x: e.touches[0].clientX, y: e.touches[0].clientY, dx: 0, on: false, armed: 0 };
}, { passive: true });
root.addEventListener('touchmove', (e) => {
  if (!swipe) return;
  const dx = e.touches[0].clientX - swipe.x; const dy = e.touches[0].clientY - swipe.y;
  if (!swipe.on) {
    if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)) { swipe = null; return; }
    if (Math.abs(dx) < 12) return;
    swipe.on = true; swipe.row.classList.add('swiping');
  }
  e.preventDefault();
  const { row } = swipe;
  swipe.dx = dx;
  row.style.setProperty('--dx', `${dx}px`);
  row.dataset.dir = dx > 0 ? 'right' : 'left';
  const armed = Math.abs(dx) > Math.min(140, row.offsetWidth * 0.3) ? Math.sign(dx) : 0;
  if (armed !== swipe.armed) { swipe.armed = armed; row.classList.toggle('armed', armed !== 0); if (armed) haptic(); }
}, { passive: false });
root.addEventListener('touchend', async () => {
  const s = swipe; swipe = null;
  if (!s || !s.on) return;
  const { row } = s; const id = row.dataset.id;
  row.classList.remove('swiping', 'armed'); row.style.removeProperty('--dx');
  const item = state.data.items.find((i) => i.id === id);
  if (!item || !s.armed) return;
  if (s.armed > 0) {
    if (!item.done) hop(row);
    if (!item.done && calm()) { row.querySelector('input[type="checkbox"]').checked = true; row.classList.add('settling'); await wait(420); }
    await changeWithUndo('items', [id], { done: !item.done }, item.done ? '' : MSG.undoDone);
  } else {
    await changeWithUndo('items', [id], { deleted: true }, MSG.undoDeleted);
  }
  render();
});
root.addEventListener('touchcancel', () => {
  if (swipe?.on) { swipe.row.classList.remove('swiping', 'armed'); swipe.row.style.removeProperty('--dx'); }
  swipe = null;
});

document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { render(); scheduleSync(0); refreshFeeds(); } });
addEventListener('online', () => scheduleSync(0));
setInterval(() => scheduleSync(0), 60000);
setInterval(() => refreshFeeds(), FEED_TTL);

// ---- Daten schützen und Hinweise ----------------------------------------------------

let installPrompt = null; // Chrome/Android: Installieren-Dialog für später
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; if (store) render(); });
addEventListener('appinstalled', () => { installPrompt = null; if (store) render(); });

const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const ios = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

let hintMeta = { installDismissed: false, backupLater: '' };

/** Ob „heute“ zum Installieren oder Sichern rät. Sicherung: nur ohne Server, ab 10 Einträgen, monatlich, „später“ hält zwei Wochen. */
function updateHints() {
  state.installHint = standalone() || hintMeta.installDismissed ? '' : installPrompt ? 'prompt' : ios() ? 'ios' : '';
  const count = COLLECTIONS.reduce((n, c) => n + alive(state.data[c]).length, 0);
  state.backupDue = !state.session && count >= 10
    && (!state.lastExport || state.lastExport < addDays(state.today, -30))
    && (!hintMeta.backupLater || hintMeta.backupLater < addDays(state.today, -14));
}

/** Den Browser bitten, die Einträge nicht bei Platzmangel oder nach längerer Pause zu löschen. */
async function keepData() {
  try { if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist(); } catch { /* nicht unterstützt */ }
}

// ---- Start -----------------------------------------------------------------------

async function start() {
  store = await storage.open().catch(() => { throw new Error(MSG.noStorage); });
  const savedSettings = await store.getMeta('settings');
  state.settings = sanitizeSettings(savedSettings || { serverUrl: state.defaultServer });
  state.setupMode = state.settings.storage;
  state.householdId = (await store.getMeta('household')) || rid();
  await store.setMeta('household', state.householdId);
  state.session = (await store.getMeta('session')) || null;
  applyTheme();
  await loadData();
  await loadPending();
  state.feeds = (await store.getMeta('feeds')) || {};
  state.calView = (await store.getMeta('calView')) === 'month' ? 'month' : 'list';
  state.lastExport = (await store.getMeta('lastExport')) || '';
  // Erster Start: noch nichts gespeichert (Version 1 hatte schon Listen, dann keine Einrichtung).
  if (!savedSettings && !state.session && state.data.lists.length === 0) await store.setMeta('setupPending', true);
  state.setup = (await store.getMeta('setupPending')) === true;
  hintMeta = { ...hintMeta, ...((await store.getMeta('hints')) || {}) };
  await ensureLists();
  history.replaceState({ ...view(), depth: 0 }, '');
  if (sessionStorage.getItem('hm-updated')) { sessionStorage.removeItem('hm-updated'); flash(MSG.newVersion); }
  render();
  keepData();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    // Neue Version: sobald der neue Service Worker übernimmt, einmal neu laden. Beim Zurückkehren nach Updates schauen.
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloaded) return;
      reloaded = true;
      const reload = () => { try { sessionStorage.setItem('hm-updated', '1'); } catch { /* privat */ } location.reload(); };
      // Wer gerade tippt, verliert nichts: dann erst neu laden, wenn die App im Hintergrund ist.
      const typing = document.activeElement?.matches?.('input, textarea') && document.activeElement.value;
      if (!typing) { reload(); return; }
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') reload(); });
    });
    navigator.serviceWorker.register('sw.js').then((reg) => {
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    }).catch(() => {});
  }
  if (state.session) await connect();
  refreshFeeds();
}

start().catch((err) => { root.textContent = err.message || String(err); });
