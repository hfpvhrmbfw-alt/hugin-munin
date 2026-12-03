// Logik: reine Funktionen. Daten rein, Daten raus. "Heute" kommt immer als Parameter.
import { SHOPPING_CATEGORIES, MEAL_SLOTS, TAB_MODULES } from './model.js';

const DAY_MS = 86400000;

// ---- Datum (UTC, ganze Tage) ---------------------------------------------

/** @param {string} iso 'YYYY-MM-DD' @returns {number} Tage seit 1970-01-01 */
export const dayNumber = (iso) => Math.round(Date.parse(iso + 'T00:00:00Z') / DAY_MS);

/** @param {number} n @returns {string} 'YYYY-MM-DD' */
export const isoFromDay = (n) => new Date(n * DAY_MS).toISOString().slice(0, 10);

export const addDays = (iso, n) => isoFromDay(dayNumber(iso) + n);

/** Wochentag 0 = Montag … 6 = Sonntag */
export const weekday = (iso) => (dayNumber(iso) + 3) % 7;

/** Montag der Woche, in der iso liegt. */
export const weekStart = (iso) => addDays(iso, -weekday(iso));

const ymd = (iso) => iso.split('-').map(Number);
const pad = (n) => String(n).padStart(2, '0');
const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m: 1-12

// ---- Termine und Wiederholungen ------------------------------------------

/**
 * Startdatum des k-ten Vorkommens, oder null, wenn es dieses Datum nicht gibt
 * (z. B. monatlich am 31. im April, jährlich am 29.02. in Nicht-Schaltjahren: wird übersprungen).
 */
function nthStart(event, k) {
  const step = event.repeatInterval * k;
  switch (event.repeat) {
    case 'none': return k === 0 ? event.startDate : null;
    case 'daily': return addDays(event.startDate, step);
    case 'weekly': return addDays(event.startDate, 7 * step);
    case 'monthly': {
      const [y, m, d] = ymd(event.startDate);
      const total = (y * 12 + (m - 1)) + step;
      const ny = Math.floor(total / 12); const nm = (total % 12) + 1;
      return d <= daysInMonth(ny, nm) ? `${ny}-${pad(nm)}-${pad(d)}` : null;
    }
    case 'yearly': {
      const [y, m, d] = ymd(event.startDate);
      const ny = y + step;
      return d <= daysInMonth(ny, m) ? `${ny}-${pad(m)}-${pad(d)}` : null;
    }
    default: return null;
  }
}

/**
 * Vorkommen eines Termins, die den Zeitraum [from, to] (beide inklusive) berühren.
 * Termine aus fremden Kalendern können skip haben: Tage, an denen eine Serie ausfällt.
 * @returns {{eventId:string, start:string, end:string, index:number}[]} sortiert nach start
 */
export function occurrences(event, from, to) {
  if (event.deleted) return [];
  const length = dayNumber(event.endDate) - dayNumber(event.startDate);
  const fromN = dayNumber(from); const toN = dayNumber(to);
  const untilN = event.repeatUntil ? dayNumber(event.repeatUntil) : Infinity;
  const out = [];
  // Erstes k grob abschätzen, damit lange Serien nicht von Anfang an durchlaufen werden.
  let k = 0;
  if (event.repeat === 'daily' || event.repeat === 'weekly') {
    const per = event.repeatInterval * (event.repeat === 'weekly' ? 7 : 1);
    k = Math.max(0, Math.floor((fromN - length - dayNumber(event.startDate)) / per));
  } else if (event.repeat === 'monthly' || event.repeat === 'yearly') {
    const per = event.repeatInterval * (event.repeat === 'yearly' ? 366 : 31);
    k = Math.max(0, Math.floor((fromN - length - dayNumber(event.startDate)) / per) - 1);
  }
  for (let guard = 0; guard < 5000; guard++, k++) {
    const start = nthStart(event, k);
    if (start === null) {
      if (event.repeat === 'none') break;
      continue; // übersprungenes Datum (31., 29.02.)
    }
    const s = dayNumber(start);
    if (s > toN || s > untilN) break;
    if (s + length >= fromN && !event.skip?.includes(start)) out.push({ eventId: event.id, start, end: isoFromDay(s + length), index: k });
    if (event.repeat === 'none') break;
  }
  return out;
}

// ---- Listen ----------------------------------------------------------------

export const alive = (records) => records.filter((r) => !r.deleted);

/** Einträge einer Liste, ohne gelöschte. */
export const itemsOf = (items, listId) => items.filter((i) => i.list === listId && !i.deleted);

const bySort = (a, b) => a.sort - b.sort || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Einkaufsliste nach Kategorie gruppiert (Reihenfolge der Stammdaten), erledigte am Ende.
 * @returns {{open:{category:string, items:object[]}[], done:object[]}}
 */
export function groupShopping(items) {
  const open = items.filter((i) => !i.done && !i.deleted);
  const groups = SHOPPING_CATEGORIES.map((category) => ({
    category,
    items: open.filter((i) => (i.category || 'other') === category).sort(bySort),
  })).filter((g) => g.items.length > 0);
  const done = items.filter((i) => i.done && !i.deleted).sort((a, b) => b.changedAt - a.changedAt || bySort(a, b));
  return { open: groups, done };
}

/**
 * Tage für die Monatsansicht: ganze Wochen (Montag bis Sonntag) rund um den Monat.
 * @param {string} today YYYY-MM-DD
 * @param {number} offset Monate von heute aus (−1 = Vormonat)
 * @returns {{month:string, days:string[]}} month als YYYY-MM, days 35 oder 42 Tage
 */
export function monthGrid(today, offset = 0) {
  const d = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 + offset, 1));
  const month = d.toISOString().slice(0, 7);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
  const days = [];
  for (let x = weekStart(`${month}-01`); x <= last || days.length % 7; x = addDays(x, 1)) days.push(x);
  return { month, days };
}

/** Aufgaben sortiert: offen vor erledigt, wichtig zuerst, nach Fälligkeit (ohne Datum zuletzt), dann Reihenfolge. */
export function sortTasks(items) {
  return [...items].filter((i) => !i.deleted).sort((a, b) =>
    (a.done - b.done)
    || (b.important - a.important)
    || ((a.dueDate === null) - (b.dueDate === null))
    || (a.dueDate && b.dueDate && a.dueDate !== b.dueDate ? (a.dueDate < b.dueDate ? -1 : 1) : 0)
    || bySort(a, b));
}

/** Text einer Schnelleingabe in einzelne Einträge zerlegen ("Milch, 2 Eier\nBrot"). */
export function splitQuickAdd(text) {
  return text.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean).map((s) => {
    const m = s.match(/^(\d+(?:[.,]\d+)?\s*(?:x|stk|g|kg|ml|l|pck|dose|bund)?\.?)\s+(.+)$/i);
    return m ? { title: m[2], quantity: m[1].trim() } : { title: s, quantity: null };
  });
}

/** Name zum Vergleichen: Groß/Klein und Leerzeichen zählen nicht. */
const sameName = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * Was beim Hinzufügen zum Einkauf passiert (Idee aus Magpie, Checklisten): steht der Name offen auf der Liste,
 * nichts; ist er abgehakt, kommt er zurück; sonst neu. Gelöschte Einträge zählen nicht.
 * @param {object[]} items alle Einträge
 * @param {string} listId Einkaufsliste
 * @param {string} title eingegebener Name
 * @returns {{action:'open'|'revive'|'new', id:string|null}}
 */
export function shoppingAdd(items, listId, title) {
  const key = sameName(title);
  const same = itemsOf(items, listId).filter((i) => sameName(i.title) === key);
  const open = same.find((i) => !i.done);
  if (open) return { action: 'open', id: open.id };
  const done = same.sort((a, b) => b.changedAt - a.changedAt)[0];
  return done ? { action: 'revive', id: done.id } : { action: 'new', id: null };
}

/**
 * Zutaten aus der Notiz eines Essens: jede Zeile eine, Aufzählungszeichen und leere Zeilen weg.
 * @param {string|null} note
 * @returns {string[]}
 */
export const ingredientLines = (note) => String(note ?? '').split(/\r?\n/).map((l) => l.replace(/^\s*[-–•*·]\s*/, '').trim()).filter(Boolean);

/** Wörter, an denen man den Bereich im Laden erkennt. Ohne Umlaute (siehe fold); zusammengesetzte Wörter zählen über ihr Ende. */
const CATEGORY_WORDS = {
  produce: 'obst gemuse apfel apfeln banane bananen birne birnen orange orangen mandarine mandarinen zitrone zitronen limette limetten traube trauben beere beeren erdbeeren himbeeren heidelbeeren kiwi mango ananas melone avocado avocados tomate tomaten gurke gurken salat paprika zwiebel zwiebeln knoblauch kartoffel kartoffeln mohre mohren karotte karotten zucchini aubergine brokkoli blumenkohl kohl lauch porree spinat pilze champignons ingwer petersilie basilikum schnittlauch kraut kurbis radieschen sellerie fenchel spargel rucola',
  bakery: 'brot brote brotchen semmel semmeln weckle toast baguette brezel brezeln croissant croissants kuchen torte zwieback knackebrot',
  dairy: 'milch butter kase joghurt jogurt quark sahne schmand frischkase mozzarella parmesan gouda feta eier skyr kefir buttermilch margarine',
  meat: 'fleisch hack hackfleisch wurst wurstchen salami schinken speck hahnchen huhn pute steak schnitzel bratwurst lachs fisch thunfisch garnelen aufschnitt',
  frozen: 'tiefkuhl pizza eis pommes fischstabchen tk',
  pantry: 'nudeln spaghetti reis mehl zucker salz pfeffer ol essig apfelmus musli haferflocken cornflakes honig marmelade nutella senf ketchup mayo bruhe konserve dose bohnen linsen kichererbsen tomatenmark passata gewurz backpulver hefe kaffee tee kakao schokolade kekse chips nusse mandeln',
  drinks: 'wasser sprudel saft apfelschorle schorle cola limo limonade bier wein sekt',
  household: 'spulmittel spultabs tabs waschmittel weichspuler mullbeutel mulltuten klopapier toilettenpapier kuchenrolle kuchenpapier kuchentucher taschentucher schwamm schwamme alufolie frischhaltefolie backpapier batterien gluhbirne putzmittel reiniger entkalker servietten kerzen',
  care: 'zahnpasta zahnburste shampoo duschgel seife deo creme sonnencreme rasierer windeln feuchttucher binden tampons wattepads pflaster',
};
const CATEGORY_INDEX = Object.entries(CATEGORY_WORDS)
  .flatMap(([cat, words]) => words.split(' ').map((w) => [w, cat]))
  .sort((a, b) => b[0].length - a[0].length);

/**
 * Bereich im Laden aus dem Namen raten ("Vollkornbrot" → Brot, "Bio-Milch" → Milch). Kurze Wörter zählen nur ganz.
 * @returns {string|null} Kategorie oder null, wenn nichts passt
 */
export function guessCategory(title) {
  const words = fold(title).split(/[^a-z0-9]+/).filter(Boolean);
  for (const [w, cat] of CATEGORY_INDEX) {
    if (words.some((x) => x === w || (w.length >= 4 && x.endsWith(w)))) return cat;
  }
  return null;
}

// ---- Überblick ---------------------------------------------------------------

/**
 * Tagesplan für einen Zeitraum: Terminvorkommen und fällige Aufgaben je Tag.
 * @returns {{date:string, events:{eventId:string,start:string,end:string,index:number}[], tasks:string[]}[]}
 *   nur Tage mit Inhalt, aufsteigend; events nach startTime sortiert (ganztägig zuerst); tasks = Item-IDs
 */
export function agenda(data, from, to) {
  const days = new Map();
  const day = (d) => { if (!days.has(d)) days.set(d, { date: d, events: [], tasks: [] }); return days.get(d); };
  const fromN = dayNumber(from); const toN = dayNumber(to);
  const eventsById = new Map(data.events.map((e) => [e.id, e]));
  for (const ev of alive(data.events)) {
    for (const occ of occurrences(ev, from, to)) {
      const a = Math.max(dayNumber(occ.start), fromN); const b = Math.min(dayNumber(occ.end), toN);
      for (let n = a; n <= b; n++) day(isoFromDay(n)).events.push(occ);
    }
  }
  const taskLists = new Set(data.lists.filter((l) => l.kind === 'tasks' && !l.deleted && !l.archived).map((l) => l.id));
  for (const it of data.items) {
    if (it.deleted || it.done || !it.dueDate || !taskLists.has(it.list)) continue;
    if (it.dueDate >= from && it.dueDate <= to) day(it.dueDate).tasks.push(it.id);
  }
  const t = (o) => eventsById.get(o.eventId).startTime || '';
  return [...days.values()].sort((a, b) => (a.date < b.date ? -1 : 1)).map((d) => ({
    ...d,
    events: d.events.sort((x, y) => (t(x) < t(y) ? -1 : t(x) > t(y) ? 1 : x.eventId < y.eventId ? -1 : 1)),
  }));
}

/**
 * Daten für die Startseite.
 * @param {string} today 'YYYY-MM-DD'
 * @returns {{today:string, todayPlan:object|null, week:object[], overdue:string[], shoppingOpen:number}}
 */
export function overview(data, today) {
  const weekEnd = addDays(today, 6);
  const plan = agenda(data, today, weekEnd);
  const taskLists = new Set(data.lists.filter((l) => l.kind === 'tasks' && !l.deleted && !l.archived).map((l) => l.id));
  const shopLists = new Set(data.lists.filter((l) => l.kind === 'shopping' && !l.deleted && !l.archived).map((l) => l.id));
  const overdue = sortTasks(data.items.filter((i) => taskLists.has(i.list) && !i.done && i.dueDate && i.dueDate < today))
    .map((i) => i.id);
  return {
    today,
    todayPlan: plan.find((d) => d.date === today) || null,
    week: plan.filter((d) => d.date !== today),
    overdue,
    shoppingOpen: data.items.filter((i) => shopLists.has(i.list) && !i.done && !i.deleted).length,
  };
}

// ---- Module und Tabs ------------------------------------------------------------

/**
 * Welche Tabs unten stehen und welche unter "Mehr" landen. Heute und Mehr stehen immer da.
 * @param {string[]} modules eingeschaltete Module (Reihenfolge aus MODULES)
 * @param {number} slots Plätze zwischen Heute und Mehr
 * @returns {{bar:string[], more:string[]}}
 */
export function tabLayout(modules, slots = 3) {
  const tabs = TAB_MODULES.filter((m) => modules.includes(m));
  return { bar: ['today', ...tabs.slice(0, slots), 'more'], more: tabs.slice(slots) };
}

/** Stand des Abgleichs, der oben angezeigt wird: nur Probleme, alles andere bleibt ruhig. */
export const syncProblem = (status) => ['offline', 'error', 'auth'].includes(status);

/**
 * Wohin die Schnelleingabe auf „heute“ einträgt: mit Uhrzeit ein Termin, sonst eine Aufgabe.
 * Ist nur eins der beiden Module an, landet alles dort.
 * @returns {'calendar'|'tasks'|''}
 */
export function quickTarget(q, hasTasks, hasCalendar) {
  if (!hasTasks) return hasCalendar ? 'calendar' : '';
  return hasCalendar && q.startTime ? 'calendar' : 'tasks';
}

// ---- Serveradresse -----------------------------------------------------------------

const HOST_RE = /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/i;

/**
 * Adresse aus den Feldern der Einrichtung bauen.
 *   tailscale: host (Gerätename) + tailnet (z. B. tail1234.ts.net) → https://host.tailnet
 *              Steht im Gerätenamen schon eine ganze Adresse, gilt sie.
 *   domain: url, nur https (http nur für localhost zum Ausprobieren)
 * @param {string} mode aus STORAGE_MODES
 * @param {{host?:string, tailnet?:string, url?:string}} f
 * @returns {{ok:true, url:string} | {ok:false, error:'missing_host'|'bad_host'|'need_https'|'bad_url'}}
 */
export function serverAddress(mode, f) {
  const t = (v) => String(v ?? '').trim();
  if (mode === 'local') return { ok: true, url: '' };
  if (mode === 'tailscale') {
    let host = t(f.host).replace(/^https?:\/\//i, '').replace(/\/+$/, '').toLowerCase();
    const tailnet = t(f.tailnet).replace(/^\.+/, '').replace(/\/+$/, '').toLowerCase();
    if (!host) return { ok: false, error: 'missing_host' };
    if (!host.endsWith('.ts.net')) {
      if (!tailnet) return { ok: false, error: 'missing_host' };
      host = `${host}.${tailnet.endsWith('.ts.net') ? tailnet : tailnet + '.ts.net'}`;
    }
    return HOST_RE.test(host) ? { ok: true, url: `https://${host}` } : { ok: false, error: 'bad_host' };
  }
  const url = t(f.url).replace(/\/+$/, '');
  if (!url) return { ok: false, error: 'missing_host' };
  const m = url.match(/^(https?):\/\/([^/:?#]+)(:\d{1,5})?(\/[^\s?#]*)?$/i);
  if (!m || !HOST_RE.test(m[2])) return { ok: false, error: 'bad_url' };
  const host = m[2].toLowerCase();
  const scheme = m[1].toLowerCase();
  if (scheme !== 'https' && !['localhost', '127.0.0.1'].includes(host)) return { ok: false, error: 'need_https' };
  return { ok: true, url: `${scheme}://${host}${m[3] || ''}${m[4] || ''}` };
}

/**
 * Umkehrung von serverAddress: gespeicherte Adresse in Felder zerlegen (zum Vorbelegen).
 * @returns {{host:string, tailnet:string, url:string}}
 */
export function addressFields(mode, url) {
  const out = { host: '', tailnet: '', url: url || '' };
  const m = (url || '').match(/^https:\/\/([^/:]+\.ts\.net)/i);
  if (mode !== 'tailscale' || !m) return out;
  const [host, ...rest] = m[1].split('.');
  return { ...out, host, tailnet: rest.join('.') };
}

// ---- Essensplan ---------------------------------------------------------------------

/**
 * Sieben Tage ab Montag mit den Essen je Tag (Reihenfolge der Mahlzeiten aus MEAL_SLOTS).
 * @returns {{date:string, meals:string[]}[]} meals = IDs
 */
export function mealWeek(meals, monday) {
  const slot = (m) => MEAL_SLOTS.indexOf(m.slot);
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(monday, i);
    const list = alive(meals).filter((m) => m.date === date).sort((a, b) => slot(a) - slot(b) || a.changedAt - b.changedAt);
    return { date, meals: list.map((m) => m.id) };
  });
}

// ---- Haushaltsplan im Wechsel --------------------------------------------------------

/** Datum + n Monate, Tag auf das Monatsende begrenzt (31.01. + 1 = 28./29.02.). */
export function addMonths(iso, n) {
  const [y, m, d] = ymd(iso);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12); const nm = (total % 12) + 1;
  return `${ny}-${pad(nm)}-${pad(Math.min(d, daysInMonth(ny, nm)))}`;
}

/**
 * Wer ist gerade dran? Die Zeit ab startDate ist in Abschnitte (interval Tage/Wochen/Monate) geteilt,
 * im k-ten Abschnitt ist people[k mod n] dran. Erledigt = lastDone liegt im aktuellen Abschnitt.
 * @returns {{choreId:string, period:number, periodStart:string, periodEnd:string, assignee:string|null,
 *   next:string|null, done:boolean, notYet:boolean}}
 */
export function choreState(chore, today) {
  const notYet = today < chore.startDate;
  let k = 0; let periodStart = chore.startDate; let periodEnd;
  if (chore.unit === 'monthly') {
    if (!notYet) {
      const [sy, sm, sd] = ymd(chore.startDate); const [ty, tm, td] = ymd(today);
      const months = (ty * 12 + tm) - (sy * 12 + sm) - (td < Math.min(sd, daysInMonth(ty, tm)) ? 1 : 0);
      k = Math.floor(months / chore.interval);
      periodStart = addMonths(chore.startDate, k * chore.interval);
    }
    periodEnd = addDays(addMonths(chore.startDate, (k + 1) * chore.interval), -1);
  } else {
    const per = chore.interval * (chore.unit === 'weekly' ? 7 : 1);
    if (!notYet) k = Math.floor((dayNumber(today) - dayNumber(chore.startDate)) / per);
    periodStart = addDays(chore.startDate, k * per);
    periodEnd = addDays(periodStart, per - 1);
  }
  const n = chore.people.length;
  return {
    choreId: chore.id,
    period: k,
    periodStart,
    periodEnd,
    assignee: n ? chore.people[k % n] : null,
    next: n ? chore.people[(k + 1) % n] : null,
    done: !notYet && chore.lastDone !== null && chore.lastDone >= periodStart,
    notYet,
  };
}

// ---- Ausgaben ---------------------------------------------------------------------------

const byIdStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Salden in Cent je Person: positiv = bekommt noch Geld, negativ = schuldet.
 * Ausgabe: paidBy +Betrag, jede beteiligte Person −Anteil (Restcent gehen der Reihe nach an die kleinsten IDs).
 * Ohne beteiligte Personen zählt die Ausgabe für alle in people. Ausgleich: paidBy +Betrag, people[0] −Betrag.
 * @param {object[]} expenses
 * @param {string[]} people alle Personen des Haushalts
 * @returns {{person:string, cents:number}[]} nach ID sortiert
 */
export function balances(expenses, people) {
  const bal = new Map([...new Set(people)].sort(byIdStr).map((p) => [p, 0]));
  const add = (p, v) => bal.set(p, (bal.get(p) || 0) + v);
  for (const e of alive(expenses)) {
    if (!e.paidBy || e.amount <= 0) continue;
    const among = (e.kind === 'settle' ? e.people.slice(0, 1) : e.people.length ? e.people : [...bal.keys()]).slice().sort(byIdStr);
    if (among.length === 0) continue;
    add(e.paidBy, e.amount);
    const share = Math.floor(e.amount / among.length); const rest = e.amount - share * among.length;
    among.forEach((p, i) => add(p, -(share + (i < rest ? 1 : 0))));
  }
  return [...bal.entries()].sort((a, b) => byIdStr(a[0], b[0])).map(([person, cents]) => ({ person, cents }));
}

/**
 * Möglichst wenige Überweisungen, damit alle Salden 0 werden.
 * @returns {{from:string, to:string, cents:number}[]}
 */
export function settleUp(bals) {
  const debt = bals.filter((b) => b.cents < 0).map((b) => ({ ...b, cents: -b.cents }));
  const credit = bals.filter((b) => b.cents > 0).map((b) => ({ ...b }));
  const order = (a, b) => b.cents - a.cents || byIdStr(a.person, b.person);
  const out = [];
  while (debt.length && credit.length) {
    debt.sort(order); credit.sort(order);
    const d = debt[0]; const c = credit[0];
    const cents = Math.min(d.cents, c.cents);
    out.push({ from: d.person, to: c.person, cents });
    d.cents -= cents; c.cents -= cents;
    if (d.cents === 0) debt.shift();
    if (c.cents === 0) credit.shift();
  }
  return out;
}

/** Summe der Ausgaben (ohne Ausgleiche) in einem Monat 'YYYY-MM', in Cent. */
export const monthTotal = (expenses, month) => alive(expenses)
  .filter((e) => e.kind === 'expense' && e.date.slice(0, 7) === month).reduce((s, e) => s + e.amount, 0);

/** Betrag aus Eingabe ("12,50", "12.5", "1.234,56") in Cent, oder null. */
export function parseAmount(text) {
  let s = String(text ?? '').trim().replace(/\s|€/g, '');
  if (!s) return null;
  if (/,/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const cents = Math.round(Number(s) * 100);
  return cents > 0 && cents <= 100000000 ? cents : null;
}

// ---- Geburtstage -------------------------------------------------------------------------

const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/**
 * Nächster Geburtstag ab heute (heute zählt). 29.02. fällt in Nicht-Schaltjahren auf den 28.02.
 * @returns {{contactId:string, date:string, inDays:number, age:number|null}|null}
 */
export function nextBirthday(contact, today) {
  if (contact.deleted || !contact.birthday) return null;
  const at = (y) => (contact.birthday === '02-29' && !isLeap(y) ? `${y}-02-28` : `${y}-${contact.birthday}`);
  let y = Number(today.slice(0, 4));
  if (at(y) < today) y++;
  const date = at(y);
  return { contactId: contact.id, date, inDays: dayNumber(date) - dayNumber(today), age: contact.birthYear ? y - contact.birthYear : null };
}

/** Eingabe "24.12." oder "24.12" → 'MM-DD', sonst null. */
export function parseDayMonth(text) {
  const m = String(text ?? '').trim().match(/^(\d{1,2})\.(\d{1,2})\.?$/);
  if (!m) return null;
  const d = Number(m[1]); const mo = Number(m[2]);
  return mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonth(2000, mo) ? `${pad(mo)}-${pad(d)}` : null;
}

const WEEKDAYS = ['montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag', 'sonntag'];
const hhmm = (h, m) => (Number(h) <= 23 && Number(m || 0) <= 59 ? `${pad(Number(h))}:${pad(Number(m || 0))}` : null);

/**
 * Schnelleingabe für Termine und Aufgaben: Tag und Uhrzeit aus dem Text lesen, der Rest ist der Titel.
 *   „Elternabend morgen 19 Uhr“, „Zahnarzt am Freitag um 8:30“, „Kino 24.12. 20-22 Uhr“, „Müll übermorgen“
 * Wochentage meinen den nächsten (heute zählt). Ein Datum ohne Jahr, das schon vorbei ist, liegt im nächsten Jahr.
 * @returns {{title:string, date:string|null, startTime:string|null, endTime:string|null}}
 */
export function parseQuickWhen(text, today) {
  let s = ` ${String(text ?? '').replace(/\s+/g, ' ').trim()} `;
  let date = null; let startTime = null; let endTime = null;
  const take = (re, fn) => { s = s.replace(re, (...m) => (fn(m) === false ? m[0] : ' ')); };
  // Uhrzeit: von–bis, dann eine einzelne. Ohne „uhr“, Doppelpunkt oder „um“ ist eine Zahl keine Uhrzeit.
  take(/\s(?:(?:um|von|ab)\s)?(\d{1,2})(?:[:.](\d{2}))?\s?(?:-|–|bis)\s?(\d{1,2})(?:[:.](\d{2}))?(\s?uhr)?(?=[\s,.!]|$)/i, (m) => {
    if (!m[5] && !m[2] && !m[4]) return false;
    const a = hhmm(m[1], m[2]); const b = hhmm(m[3], m[4]);
    if (!a || !b) return false;
    startTime = a; endTime = b; return true;
  });
  if (!startTime) {
    take(/\s(?:(um|ab)\s)?(\d{1,2})(?:([:.])(\d{2}))?(\s?uhr)?(?=[\s,!]|\.(?:\s|$)|$)/i, (m) => {
      if (!m[1] && !m[5] && m[3] !== ':') return false;
      const t = hhmm(m[2], m[4]);
      if (!t) return false;
      startTime = t; return true;
    });
  }
  // Tag
  take(/\s(?:am\s)?(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})?(?=[\s,!]|$)/i, (m) => {
    const d = Number(m[1]); const mo = Number(m[2]);
    let y = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : Number(today.slice(0, 4));
    if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) return false;
    let iso = `${y}-${pad(mo)}-${pad(d)}`;
    if (!m[3] && iso < today) { y++; iso = `${y}-${pad(mo)}-${pad(Math.min(d, daysInMonth(y, mo)))}`; }
    date = iso; return true;
  });
  if (!date) {
    take(/\s(heute|übermorgen|morgen)(?=[\s,.!]|$)/i, (m) => { date = addDays(today, { heute: 0, morgen: 1, übermorgen: 2 }[m[1].toLowerCase()]); });
  }
  if (!date) {
    take(new RegExp(`\\s(?:am\\s|nächsten\\s|kommenden\\s)?(${WEEKDAYS.join('|')})(?=[\\s,.!]|$)`, 'i'), (m) => {
      date = addDays(today, (WEEKDAYS.indexOf(m[1].toLowerCase()) - weekday(today) + 7) % 7);
    });
  }
  const title = s.replace(/\s+/g, ' ').replace(/^[\s,.-]+|[\s,-]+$/g, '').trim();
  return { title, date, startTime, endTime };
}

/** Geburtstage in den nächsten days Tagen (heute = 0), nach Nähe sortiert. */
export function upcomingBirthdays(contacts, today, days) {
  return contacts.map((c) => nextBirthday(c, today)).filter((b) => b && b.inDays < days)
    .sort((a, b) => a.inDays - b.inDays || byIdStr(a.contactId, b.contactId));
}

// ---- Notizen, Geschenke, Vorlagen ----------------------------------------------------------

/** Angeheftete Notizen für die Pinnwand, neueste zuerst. */
export const pinnedNotes = (notes) => alive(notes).filter((n) => n.pinned).sort((a, b) => b.changedAt - a.changedAt);

/** Geschenkideen, die diese Person sehen darf (private nur die eigenen). */
export const visibleGifts = (gifts, userId) => alive(gifts).filter((g) => !g.private || !g.owner || g.owner === userId);

/**
 * Einträge einer Vorlage, die in eine Liste übernommen werden sollen. Was dort schon offen steht
 * (gleicher Titel, Groß/klein egal), wird übersprungen.
 * @returns {{title:string, quantity:string|null, category:string|null, note:string|null}[]}
 */
export function fromTemplate(templateItems, targetItems) {
  const open = new Set(targetItems.filter((i) => !i.done && !i.deleted).map((i) => i.title.toLowerCase()));
  return [...templateItems].filter((i) => !i.deleted).sort(bySort)
    .filter((i) => !open.has(i.title.toLowerCase()))
    .map((i) => ({ title: i.title, quantity: i.quantity, category: i.category, note: i.note }));
}

/** Fortschritt eines Projekts: erledigte und alle Schritte. */
export function progress(items, listId) {
  const list = itemsOf(items, listId);
  return { done: list.filter((i) => i.done).length, total: list.length };
}

// ---- Einkauf: Vorschläge -------------------------------------------------------------

/**
 * Frühere Einkäufe als Vorschläge: jeder Titel einmal (Groß/klein egal), häufige und zuletzt
 * gekaufte zuerst. Dazu der zuletzt benutzte Bereich je Titel.
 * @param {object[]} items alle Einträge, auch erledigte und gelöschte
 * @param {Set<string>} shopListIds Listen der Art shopping
 * @returns {{titles:string[], category:Map<string,string>}} category: Titel klein → Bereich
 */
export function shoppingHistory(items, shopListIds, max = 300) {
  const seen = new Map();
  for (const i of items) {
    if (!shopListIds.has(i.list) || !i.title) continue;
    const key = i.title.toLowerCase();
    const s = seen.get(key) || { title: i.title, n: 0, at: 0, category: null, catAt: -1 };
    s.n++;
    if (i.changedAt >= s.at) { s.at = i.changedAt; s.title = i.title; }
    if (i.category && i.changedAt >= s.catAt) { s.category = i.category; s.catAt = i.changedAt; }
    seen.set(key, s);
  }
  const list = [...seen.values()].sort((a, b) => b.n - a.n || b.at - a.at || a.title.localeCompare(b.title, 'de'));
  const category = new Map();
  for (const [k, s] of seen) if (s.category) category.set(k, s.category);
  return { titles: list.slice(0, max).map((s) => s.title), category };
}

// ---- Suche ------------------------------------------------------------------------

/** Für die Suche: klein, ohne Akzente (ä → a), damit „apfel“ auch „Äpfel“ findet. */
export const fold = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Suche über alle Bereiche. Treffer, deren Titel mit der Suche beginnt, stehen vorn; Erledigtes hinten.
 * @param {object} data Sammlungen (Geschenke schon auf die sichtbaren gefiltert)
 * @returns {{area:string, id:string, title:string, sub:string, list:string|null, done:boolean}[]}
 *   area: shopping, tasks, project, calendar, notes, contacts, gifts, meals, expenses, chores
 */
export function search(data, query, max = 80) {
  const q = fold(query).trim();
  if (q.length < 2) return [];
  const words = q.split(/\s+/);
  const out = searchRecords(data).filter((r) => { const text = fold(r.text.filter(Boolean).join(' ')); return words.every((w) => text.includes(w)); })
    .map(({ text, ...hit }) => hit);
  const starts = (r) => (fold(r.title).startsWith(words[0]) ? 0 : 1);
  return out.sort((a, b) => a.done - b.done || starts(a) - starts(b) || a.title.localeCompare(b.title, 'de')).slice(0, max);
}

/** Alles, was die Suche kennt: Treffer-Felder plus `text`, die durchsuchten Werte. */
function searchRecords(data) {
  const lists = new Map(alive(data.lists).filter((l) => l.kind !== 'template').map((l) => [l.id, l]));
  const out = [];
  const add = (area, r, title, sub, text, extra = {}) => out.push({ area, id: r.id, title, sub, list: null, done: false, ...extra, text });
  for (const i of alive(data.items)) {
    const l = lists.get(i.list);
    if (l) add(l.kind, i, i.title, l.name, [i.title, i.note, i.quantity], { list: l.id, done: i.done });
  }
  for (const l of lists.values()) if (l.kind === 'project') add('project', l, l.name, '', [l.name], { list: l.id, done: l.archived });
  for (const e of alive(data.events)) add('calendar', e, e.title, e.startDate, [e.title, e.notes]);
  for (const n of alive(data.notes)) add('notes', n, n.title || n.body.split('\n')[0], n.title ? n.body.split('\n')[0] : '', [n.title, n.body]);
  for (const c of alive(data.contacts)) add('contacts', c, c.name, c.phone || c.email || '', [c.name, c.phone, c.email, c.address, c.note]);
  for (const g of alive(data.gifts)) add('gifts', g, g.title, g.forName, [g.title, g.forName, g.note], { done: g.status === 'given' });
  for (const m of alive(data.meals)) add('meals', m, m.title, m.date, [m.title, m.note]);
  for (const e of alive(data.expenses)) if (e.kind === 'expense') add('expenses', e, e.title, e.date, [e.title]);
  for (const c of alive(data.chores)) add('chores', c, c.title, '', [c.title]);
  return out;
}

/** Zum Vergleichen von Namen: wie fold, dazu ß = ss, ohne Satzzeichen, in Wörtern. */
const nameWords = (s) => fold(s).replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter((w) => w.length >= 2);

/** Editierdistanz: wie viele Buchstaben man ändern, einfügen, streichen oder vertauschen muss („mlich“ → „milch“ ist 1). */
export function editDistance(a, b) {
  let before = []; let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], before[j - 2] + 1);
    }
    before = prev; prev = cur;
  }
  return prev[b.length];
}

/** Wie ähnlich zwei Wörter sind, 0 bis 1. Ein Wortanfang ab 4 Buchstaben zählt fast wie gleich. */
function wordLikeness(a, b) {
  if (a === b) return 1;
  if (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a))) return 0.85;
  return 1 - editDistance(a, b) / Math.max(a.length, b.length);
}

/** Ab dieser Ähnlichkeit gilt ein Name als „meintest du“: „zahnartz“ zu „zahnarzt“ ist 0,875, „auto“ zu „brot“ 0,25. */
export const CLOSE_ENOUGH = 0.7;

/**
 * „Meintest du …?“ für eine Suche ohne Treffer (Idee aus Magpie, closestTitles): die gespeicherten Namen, die dem
 * Gesuchten am nächsten kommen. Jedes gesuchte Wort nimmt das ähnlichste Wort im Namen, der Schnitt zählt.
 * @returns {{area:string, id:string, title:string, list:string|null}[]} höchstens max, ähnlichste zuerst, Namen nur einmal
 */
export function closestNames(data, query, max = 3) {
  const asked = nameWords(query);
  if (!asked.length) return [];
  const scored = [];
  for (const r of searchRecords(data)) {
    const have = nameWords(r.title);
    if (!have.length) continue;
    const score = asked.reduce((sum, w) => sum + Math.max(...have.map((h) => wordLikeness(w, h))), 0) / asked.length;
    if (score >= CLOSE_ENOUGH) scored.push({ score, hit: { area: r.area, id: r.id, title: r.title, list: r.list } });
  }
  const seen = new Set();
  return scored.sort((a, b) => b.score - a.score || a.hit.title.localeCompare(b.hit.title, 'de'))
    .filter((s) => { const k = fold(s.hit.title); if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, max).map((s) => s.hit);
}

// ---- Noch nicht gesendet ----------------------------------------------------------

/**
 * IDs der Einträge, die noch im Ausgang liegen, also noch nicht beim Server sind.
 * @param {Record<string, number>|null} outbox Meta 'outbox', Schlüssel "sammlung/id"
 * @returns {Set<string>}
 */
export const pendingIds = (outbox) => new Set(Object.keys(outbox || {}).map((k) => k.slice(k.indexOf('/') + 1)));

// ---- Papierkorb ---------------------------------------------------------------------

/** So lange steht Gelöschtes im Papierkorb. */
export const TRASH_DAYS = 30;

const trashTitle = {
  items: (r) => r.title, lists: (r) => r.name, events: (r) => r.title, notes: (r) => r.title || r.body.split('\n')[0],
  expenses: (r) => r.title, meals: (r) => r.title, chores: (r) => r.title, contacts: (r) => r.name, gifts: (r) => r.title,
  calendars: (r) => r.title || r.url,
};

/**
 * Papierkorb (Idee aus Magpie): als gelöscht markierte Einträge der letzten TRASH_DAYS Tage, neueste zuerst.
 * Fremde private Geschenkideen und Listen, in denen nie etwas stand, bleiben verborgen.
 * @param {Record<string, object[]>} data alle Sammlungen
 * @param {number} now Zeitpunkt in ms
 * @param {string|null} userId angemeldete Person
 * @returns {{collection:string, id:string, title:string, area:string, deletedAt:number}[]}
 */
export function trash(data, now, userId) {
  const since = now - TRASH_DAYS * DAY_MS;
  const kind = new Map((data.lists || []).map((l) => [l.id, l.kind]));
  const used = new Set((data.items || []).map((i) => i.list));
  const area = (c, r) => (c === 'items' ? kind.get(r.list) || 'tasks' : c === 'lists' ? r.kind : c === 'events' || c === 'calendars' ? 'calendar' : c);
  const out = [];
  for (const [c, title] of Object.entries(trashTitle)) {
    for (const r of data[c] || []) {
      if (!r.deleted || r.changedAt < since) continue;
      if (c === 'gifts' && r.private && r.owner && r.owner !== userId) continue;
      if (c === 'lists' && !used.has(r.id)) continue; // leere Listen, z. B. die vorab angelegten beim Beitritt zu einem Haushalt
      out.push({ collection: c, id: r.id, title: title(r) || '–', area: area(c, r), deletedAt: r.changedAt });
    }
  }
  return out.sort((a, b) => b.deletedAt - a.deletedAt || (a.id < b.id ? -1 : 1));
}

// ---- Fremde Kalender (ICS) ---------------------------------------------------------------

const ICS_DAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const ICS_FREQ = { DAILY: 'daily', WEEKLY: 'weekly', MONTHLY: 'monthly', YEARLY: 'yearly' };

/** Gefaltete Zeilen zusammensetzen und in Name, Parameter, Wert zerlegen. */
function icsProps(text) {
  const lines = String(text).replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/);
  const out = [];
  for (const line of lines) {
    let quoted = false; let colon = -1;
    for (let i = 0; i < line.length; i++) {
      if (line[i] === '"') quoted = !quoted;
      else if (line[i] === ':' && !quoted) { colon = i; break; }
    }
    if (colon < 1) continue;
    const [name, ...rest] = line.slice(0, colon).split(';');
    const params = {};
    for (const p of rest) { const eq = p.indexOf('='); if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, ''); }
    out.push({ name: name.toUpperCase(), params, value: line.slice(colon + 1) });
  }
  return out;
}

const icsText = (v) => v.replace(/\\[nN]/g, '\n').replace(/\\([,;\\])/g, '$1').trim();

const zoneFormat = new Map();
/** Wanduhrzeit in einer Zeitzone zu einem Zeitpunkt (ms) als [y, m, d, h, min]. */
function wallClock(ms, zone) {
  if (!zoneFormat.has(zone)) {
    zoneFormat.set(zone, new Intl.DateTimeFormat('en-US', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    }));
  }
  const p = Object.fromEntries(zoneFormat.get(zone).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return [Number(p.year), Number(p.month), Number(p.day), Number(p.hour) % 24, Number(p.minute)];
}

const validZone = (zone) => { try { wallClock(0, zone); return true; } catch { return false; } };

/**
 * ICS-Datum in Ortszeit: { date:'YYYY-MM-DD', time:'HH:MM'|null }.
 * UTC (…Z) und TZID werden nach zone umgerechnet; unbekannte TZID und „schwebende“ Zeiten gelten als Ortszeit.
 */
function icsDate(prop, zone) {
  const m = prop.value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1, 6).map((x) => (x === undefined ? undefined : Number(x)));
  if (h === undefined) return { date: `${m[1]}-${m[2]}-${m[3]}`, time: null };
  let wall = [y, mo, d, h, mi];
  const from = m[7] ? 'UTC' : prop.params.TZID && validZone(prop.params.TZID) ? prop.params.TZID : null;
  if (from && from !== zone) {
    // Zeitpunkt suchen, an dem die Uhr in "from" die angegebene Zeit zeigt (zweimal nähern wegen Sommerzeit).
    const target = Date.UTC(y, mo - 1, d, h, mi);
    let t = target;
    for (let i = 0; i < 2; i++) { const w = wallClock(t, from); t += target - Date.UTC(w[0], w[1] - 1, w[2], w[3], w[4]); }
    wall = wallClock(t, zone);
  }
  return { date: `${wall[0]}-${pad(wall[1])}-${pad(wall[2])}`, time: `${pad(wall[3])}:${pad(wall[4])}` };
}

function icsDuration(v) {
  const m = String(v).match(/^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?/);
  if (!m) return 0;
  return ((Number(m[1] || 0) * 7 + Number(m[2] || 0)) * 24 * 60) + Number(m[3] || 0) * 60 + Number(m[4] || 0);
}

const plusMinutes = (date, time, minutes) => {
  const total = dayNumber(date) * 1440 + Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) + minutes;
  const day = Math.floor(total / 1440); const rest = total - day * 1440;
  return { date: isoFromDay(day), time: `${pad(Math.floor(rest / 60))}:${pad(rest % 60)}` };
};

/** Name, den der Kalender selbst mitbringt (X-WR-CALNAME, z. B. bei Apple- und Google-Kalendern), sonst ''. */
export function icsName(text) {
  for (const p of icsProps(text)) {
    if (p.name === 'BEGIN' && p.value.toUpperCase() !== 'VCALENDAR') return '';
    if (p.name === 'X-WR-CALNAME') return icsText(p.value).slice(0, 80);
  }
  return '';
}

/**
 * Kalenderdatei (ICS) in Termine im Format der App umwandeln. Unterstützt: ganztägig und mit Uhrzeit,
 * Zeitzonen, Dauer, Wiederholung täglich/wöchentlich (auch an mehreren Wochentagen)/monatlich/jährlich mit
 * Abstand, Ende oder Anzahl, ausfallende Tage (EXDATE) und einzeln geänderte Termine einer Serie.
 * Seltene Regeln (z. B. „jeden 2. Dienstag im Monat“) zeigen nur den ersten Termin.
 * @param {string} text Inhalt der .ics-Datei
 * @param {string} feedId ID des Kalenders in der App
 * @param {string} zone Zeitzone des Geräts, z. B. 'Europe/Berlin'
 * @param {string} from Termine, die vor diesem Tag enden und sich nicht wiederholen, fallen weg
 * @returns {object[]} Termine mit id, feed, title, notes, startDate, endDate, startTime, endTime, repeat,
 *   repeatInterval, repeatUntil, skip, people, deleted
 */
export function parseIcs(text, feedId, zone, from, max = 3000) {
  const raw = [];
  let cur = null; let depth = 0;
  for (const p of icsProps(text)) {
    if (p.name === 'BEGIN') {
      if (p.value.toUpperCase() === 'VEVENT' && depth === 0) { cur = { exdates: [] }; } else if (cur) depth++;
      continue;
    }
    if (p.name === 'END') {
      if (cur && depth > 0) depth--;
      else if (cur && p.value.toUpperCase() === 'VEVENT') { raw.push(cur); cur = null; }
      continue;
    }
    if (!cur || depth > 0) continue;
    if (p.name === 'EXDATE') { for (const v of p.value.split(',')) cur.exdates.push({ ...p, value: v.trim() }); } else cur[p.name] = p;
  }
  const masters = new Map();
  for (const r of raw) if (r.UID && !r['RECURRENCE-ID']) masters.set(r.UID.value, r);
  const out = [];
  let n = 0;
  const push = (ev) => { if (out.length < max) out.push({ ...ev, id: `${feedId}-${n++}`, feed: feedId, notes: ev.notes || null, people: [], deleted: false }); };
  for (const r of raw) {
    if (!r.DTSTART || (r.STATUS && r.STATUS.value.toUpperCase() === 'CANCELLED' && !r['RECURRENCE-ID'])) continue;
    const start = icsDate(r.DTSTART, zone);
    if (!start) continue;
    if (r['RECURRENCE-ID']) {
      const master = r.UID && masters.get(r.UID.value);
      const rid = icsDate(r['RECURRENCE-ID'], zone);
      if (master && rid) (master.skip ||= []).push(rid.date);
      if (r.STATUS && r.STATUS.value.toUpperCase() === 'CANCELLED') continue;
    }
    let end = r.DTEND ? icsDate(r.DTEND, zone) : null;
    if (!end && r.DURATION) end = start.time ? plusMinutes(start.date, start.time, icsDuration(r.DURATION.value)) : { date: addDays(start.date, Math.max(1, Math.round(icsDuration(r.DURATION.value) / 1440))), time: null };
    let endDate = start.date; let endTime = null;
    if (end && !start.time) endDate = end.date > start.date ? addDays(end.date, -1) : start.date; // Ende ist bei ganztägigen exklusiv
    if (end && start.time) {
      if (end.time === '00:00' && end.date > start.date) { endDate = addDays(end.date, -1); endTime = end.date === addDays(start.date, 1) ? '23:59' : null; } else { endDate = end.date < start.date ? start.date : end.date; endTime = end.time; }
      if (endDate === start.date && endTime && endTime < start.time) endTime = null;
    }
    const base = {
      title: r.SUMMARY ? icsText(r.SUMMARY.value) : '', notes: r.LOCATION ? icsText(r.LOCATION.value) : null,
      startDate: start.date, endDate, startTime: start.time, endTime, repeat: 'none', repeatInterval: 1, repeatUntil: null,
      skip: r.exdates.map((x) => icsDate(x, zone)?.date).filter(Boolean),
    };
    r.base = base; // skip aus RECURRENCE-ID wird unten noch ergänzt, deshalb erst am Ende ausgeben
    const rule = r.RRULE && !r['RECURRENCE-ID'] ? Object.fromEntries(r.RRULE.value.split(';').map((x) => x.split('=')).map(([k, v]) => [k.toUpperCase(), v])) : null;
    r.events = rule ? expandRule(base, rule, zone) : [base];
  }
  for (const r of raw) {
    if (!r.events) continue;
    for (const ev of r.events) {
      const skip = [...ev.skip, ...(r.skip || [])];
      if (ev.repeat === 'none' && ev.endDate < from) continue;
      if (ev.repeatUntil && ev.repeatUntil < from) continue;
      push({ ...ev, skip });
    }
  }
  return out;
}

/** RRULE auf die Wiederholung der App abbilden; mehrere Wochentage werden mehrere Serien. */
function expandRule(base, rule, zone) {
  let repeat = ICS_FREQ[rule.FREQ];
  let interval = Math.min(99, Math.max(1, Number(rule.INTERVAL) || 1));
  let days = rule.BYDAY ? rule.BYDAY.split(',').map((d) => d.trim().toUpperCase()) : [];
  if (repeat === 'daily' && days.length) { repeat = 'weekly'; interval = 1; }
  const plain = days.every((d) => ICS_DAYS.includes(d));
  // Unbekannte Regeln (stündlich, „2. Dienstag“, mehrere Monatstage): nur der erste Termin.
  if (!repeat || !plain || (repeat !== 'weekly' && days.length) || (rule.BYMONTHDAY && rule.BYMONTHDAY.includes(','))
    || (rule.BYMONTH && rule.BYMONTH.includes(',')) || rule.BYSETPOS) return [base];
  let until = rule.UNTIL ? icsDate({ value: rule.UNTIL, params: {} }, zone)?.date || null : null;
  const count = Number(rule.COUNT) || 0;
  if (repeat !== 'weekly' || days.length <= 1) {
    let startDate = base.startDate;
    if (days.length === 1) { const want = ICS_DAYS.indexOf(days[0]); startDate = addDays(startDate, (want - weekday(startDate) + 7) % 7); }
    const span = dayNumber(base.endDate) - dayNumber(base.startDate);
    if (count) {
      const k = (count - 1) * interval;
      const last = repeat === 'daily' ? addDays(startDate, k) : repeat === 'weekly' ? addDays(startDate, 7 * k)
        : addMonths(startDate, repeat === 'monthly' ? k : 12 * k);
      until = until && until < last ? until : last;
    }
    return [{ ...base, startDate, endDate: addDays(startDate, span), repeat, repeatInterval: interval, repeatUntil: until }];
  }
  // Wöchentlich an mehreren Tagen: je Wochentag eine Serie ab dem ersten Vorkommen nach DTSTART.
  const monday = weekStart(base.startDate);
  const span = dayNumber(base.endDate) - dayNumber(base.startDate);
  if (count) {
    const weeks = Math.ceil(count / days.length);
    const last = addDays(monday, 7 * interval * (weeks - 1) + 6);
    until = until && until < last ? until : last;
  }
  days = [...new Set(days)].sort((a, b) => ICS_DAYS.indexOf(a) - ICS_DAYS.indexOf(b));
  return days.map((d) => {
    let s = addDays(monday, ICS_DAYS.indexOf(d));
    if (s < base.startDate) s = addDays(s, 7 * interval);
    return { ...base, startDate: s, endDate: addDays(s, span), repeat: 'weekly', repeatInterval: interval, repeatUntil: until };
  }).filter((ev) => !until || ev.startDate <= until);
}

// ---- Abgleich ------------------------------------------------------------------

/**
 * Welche Fassung eines Eintrags gilt? Neuere Änderung gewinnt, bei Gleichstand die größere changedBy-ID,
 * damit beide Geräte dasselbe Ergebnis wählen.
 * @returns {'local'|'remote'}
 */
export function pickWinner(local, remote) {
  if (!local) return 'remote';
  if (!remote) return 'local';
  if (remote.changedAt !== local.changedAt) return remote.changedAt > local.changedAt ? 'remote' : 'local';
  return (remote.changedBy || '') > (local.changedBy || '') ? 'remote' : 'local';
}

/**
 * Server-Einträge in den lokalen Stand einspielen.
 * @param {object[]} localRecords aktueller lokaler Stand einer Sammlung
 * @param {object[]} remoteRecords vom Server geholt (bereits geprüft)
 * @param {Set<string>} pendingIds IDs mit noch nicht hochgeladenen Änderungen
 * @returns {{put:object[], keepPending:string[]}} put = lokal zu speichern;
 *   keepPending = lokale Änderung ist neuer und muss weiter hochgeladen werden
 */
export function mergeRemote(localRecords, remoteRecords, pendingIds) {
  const local = new Map(localRecords.map((r) => [r.id, r]));
  const put = []; const keepPending = [];
  for (const remote of remoteRecords) {
    const mine = local.get(remote.id);
    if (pickWinner(mine, remote) === 'remote') {
      if (!mine || JSON.stringify(mine) !== JSON.stringify(remote)) put.push(remote);
    } else if (pendingIds.has(remote.id)) {
      keepPending.push(remote.id);
    }
  }
  return { put, keepPending };
}

/** Größter Server-Zeitstempel "updated" einer Antwort, als Merker für den nächsten Abruf. */
export function nextCursor(previous, serverRecords) {
  let max = previous || '';
  for (const r of serverRecords) if (typeof r.updated === 'string' && r.updated > max) max = r.updated;
  return max;
}
