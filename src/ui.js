// Oberfläche: Zustand der Ansicht und Rendering. Formatiert Daten aus der Logik zu Text und HTML.
// Aufbau nach Castra · Blei (mobil): .app > .apphead, main.wrap (.bigtitle, .item …), .tabbar
import { SHOPPING_CATEGORIES, REPEATS, MODULES, STORAGE_MODES, MEAL_SLOTS, CHORE_UNITS, GIFT_STATUS as GIFT_STATUSES } from './model.js';
import {
  groupShopping, sortTasks, itemsOf, overview, agenda, addDays, alive, tabLayout, addressFields, choreState, balances,
  settleUp, monthTotal, upcomingBirthdays, nextBirthday, mealWeek, pinnedNotes, visibleGifts, progress, weekStart,
  shoppingHistory, ingredientLines, search, closestNames, trash, TRASH_DAYS, monthGrid,
} from './logic.js';
import {
  APP_NAME, TABS, CATEGORY, REPEAT, REPEAT_EVERY, THEME, SYNC, MSG, MODULE, STORAGE, MEAL_SLOT, CHORE_UNIT, GIFT_STATUS, AREA, RAVEN,
} from './texts.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const attr = esc;

const fmtDay = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const fmtShort = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const fmtTime = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });
const fmtRange = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'numeric', timeZone: 'UTC' });
const fmtMonth = new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const fmtMoney = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const money = (cents) => fmtMoney.format(cents / 100);
const dayMonth = (mmdd) => `${Number(mmdd.slice(3))}.${Number(mmdd.slice(0, 2))}.`;
const asDate = (iso) => new Date(iso + 'T00:00:00Z');

/** "heute", "morgen", "gestern" oder Datum. */
export function dayLabel(iso, today, long = false) {
  if (iso === today) return 'heute';
  if (iso === addDays(today, 1)) return 'morgen';
  if (iso === addDays(today, -1)) return 'gestern';
  return (long ? fmtDay : fmtShort).format(asDate(iso));
}

/** Überschrift eines Tages: immer mit Datum, „heute“/„morgen“/„gestern“ davor und heute hervorgehoben. */
function dayHead(iso, today) {
  const date = fmtDay.format(asDate(iso));
  const rel = [addDays(today, -1), today, addDays(today, 1)].indexOf(iso);
  return `<h2 class="cap group${rel === 1 ? ' is-today' : ''}">${rel < 0 ? esc(date) : `${['gestern', 'heute', 'morgen'][rel]} · ${esc(date)}`}</h2>`;
}

const memberName = (state, id) => state.members.find((m) => m.id === id)?.name || '';

/**
 * Kleines Zeichen für eine Person: Anfangsbuchstabe in ihrer Farbe. Die Farbe folgt der Reihenfolge der IDs,
 * damit sie auf allen Geräten gleich ist. Nur, wenn mehr als eine Person im Haushalt ist.
 */
export function who(state, id) {
  if (!id || state.members.length < 2) return '';
  const ids = state.members.map((m) => m.id).sort();
  const i = ids.indexOf(id);
  if (i < 0) return '';
  const name = memberName(state, id) || '?';
  return `<span class="who p${i % 4}" title="${attr(name)}" aria-label="${attr(name)}">${esc(name.trim().charAt(0).toLowerCase() || '?')}</span>`;
}

/** Leere Seite mit Rabe. */
const emptyState = (motif, text) => {
  const img = RAVEN[motif] || RAVEN.today;
  return `<div class="empty-state"><span class="raven" style="--raven:url('icons/${img}');--raven-rand:url('icons/${img.replace('.png', '-rand.png')}')" aria-hidden="true"></span><p>${esc(text)}</p></div>`;
};

/** Alle Termine: eigene und die aus fremden Kalendern (nur die von noch eingetragenen Kalendern). */
function allEvents(state) {
  const cals = new Map(alive(state.data.calendars || []).map((c) => [c.id, c]));
  const feeds = Object.entries(state.feeds || {}).filter(([id]) => cals.has(id)).flatMap(([, f]) => f.events || []);
  return feeds.length ? state.data.events.concat(feeds) : state.data.events;
}
/** Ist ein Modul eingeschaltet? */
export const on = (state, module) => state.settings.modules.includes(module);

const group = (text) => `<h2 class="cap group">${esc(text)}</h2>`;
/** Kleine Raben-Silhouette (icons/mini-*.png), färbt sich mit der Schrift. */
const mini = (pose) => `<span class="mini" style="--mini:url('icons/mini-${pose}.png')" aria-hidden="true"></span>`;
const SYNC_RAVEN = { ok: 'zwei', syncing: 'fliegt', offline: 'schlaeft' };
const sep = '<span class="sep">·</span>';

// Linien-Symbole, 24er Raster, Strich aus dem Stylesheet
const ICON = {
  today: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4L6 18M18 6l1.4-1.4"/>',
  shopping: '<path d="M5.5 8h13l-1 12h-11z"/><path d="M9 8a3 3 0 0 1 6 0"/>',
  tasks: '<path d="M4 7l2 2 3.5-3.5M4 16l2 2 3.5-3.5M13 8h7M13 17h7"/>',
  calendar: '<rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M4 10h16M9 3v4M15 3v4"/>',
  more: '<path d="M5.5 12h.01M12 12h.01M18.5 12h.01" stroke-width="3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13 7l4 4"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  down: '<path d="M7 10l5 5 5-5"/>',
  next: '<path d="M9 5l7 7-7 7"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  meals: '<circle cx="12" cy="13" r="6.5"/><path d="M3 4v5a2 2 0 0 0 2 2V20M21 4c-1.5 1-2 3-2 5s.8 2 2 2v9"/>',
  chores: '<path d="M4 11l8-6.5 8 6.5M6 9.5V20h12V9.5"/><path d="M10 20v-5h4v5"/>',
  expenses: '<circle cx="12" cy="12" r="8"/><path d="M15 8.8a3.5 3.5 0 1 0 0 6.4M8 11h5M8 13.5h5"/>',
  projects: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  notes: '<path d="M6 3.5h9l4 4V20.5H6z"/><path d="M14.5 3.5v4.5H19M9 12h6M9 16h6"/>',
  contacts: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5"/>',
  gifts: '<rect x="4" y="9" width="16" height="11" rx="1.5"/><path d="M3 9h18M12 9v11M12 9c-2-4-6-4-6-1.5S12 9 12 9zM12 9c2-4 6-4 6-1.5S12 9 12 9z"/>',
  templates: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="1.5"/><path d="M15.5 8.5V6A1.5 1.5 0 0 0 14 4.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/>',
  share: '<path d="M12 15V3.5M8 7.5l4-4 4 4"/><path d="M8.5 11H6.5A1.5 1.5 0 0 0 5 12.5v6A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5v-6a1.5 1.5 0 0 0-1.5-1.5h-2"/>',
};
const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[name]}</svg>`;
const iconBtn = (name, label, data) => `<button class="iconbtn" type="button" aria-label="${attr(label)}" title="${attr(label)}" ${data}>${icon(name)}</button>`;

// ---- Rahmen ------------------------------------------------------------------

/** Tab, der wirklich gezeigt wird: ausgeschaltete Module fallen auf "Heute" zurück. */
function currentTab(state) {
  return ['today', 'more', 'search'].includes(state.tab) || on(state, state.tab) ? state.tab : 'today';
}

export function renderShell(state) {
  if (state.setup) return renderSetup(state);
  state.events = allEvents(state); // einmal je Zeichnen, für Heute und Kalender
  const tab = currentTab(state);
  const layout = tabLayout(state.settings.modules);
  const selected = tab === 'search' ? '' : layout.bar.includes(tab) ? tab : 'more';
  const tabs = layout.bar.map((id) =>
    `<button role="tab" type="button" data-action="tab" data-tab="${id}" aria-selected="${selected === id}" tabindex="${selected === id ? 0 : -1}">${icon(id)}${TABS[id]}</button>`).join('');
  const s = state.sync;
  const syncText = !state.session ? SYNC.local
    : s.status === 'ok' ? `${SYNC.ok} ${fmtTime.format(new Date(s.at))}` : (s.message || SYNC[s.status] || '');
  // Unterseiten aus „mehr“ bekommen einen Weg zurück (Projekt-Details haben ihren eigenen).
  const sub = layout.more.includes(tab) && !(tab === 'projects' && state.projectId);
  return `<div class="app">
  <header class="apphead"><div class="wrap"><h1>${mini('kopf')}${esc(APP_NAME)}</h1>
    <button type="button" class="sync cap" data-action="open-storage" data-status="${attr(state.session ? s.status : 'local')}" aria-live="polite" title="${attr(state.session ? syncText : MSG.syncLocalLong)}">${state.session && SYNC_RAVEN[s.status] ? mini(SYNC_RAVEN[s.status]) : ''}${esc(syncText)}</button>
    ${iconBtn('search', 'Suche', `data-action="tab" data-tab="search"${tab === 'search' ? ' aria-current="page"' : ''}`)}</div></header>
  <main class="wrap" id="main">${sub ? backLink('more', TABS.more) : ''}${renderTab(state, tab)}</main>
  ${flashNote(state)}
  ${state.undo ? `<div class="toast" role="status"><span>${esc(state.undo.text)}</span><button class="btn small" type="button" data-action="undo">rückgängig</button></div>` : ''}
  <nav class="tabbar" aria-label="Bereiche"><div class="wrap" role="tablist">${tabs}</div></nav></div>`;
}

const backLink = (tab, label) => `<button type="button" class="backlink cap" data-action="back" data-tab="${tab}">${icon('back')}${esc(label)}</button>`;

// Kurze Rückmeldung unten wie „rückgängig“, damit oben nichts verrutscht.
const flashNote = (state) => (state.flash && !state.undo ? `<div class="toast flash" role="status"><span>${esc(state.flash)}</span></div>` : '');

function renderTab(state, tab) {
  switch (tab) {
    case 'shopping': return renderShopping(state);
    case 'tasks': return renderTasks(state);
    case 'calendar': return renderCalendar(state);
    case 'meals': return renderMeals(state);
    case 'chores': return renderChores(state);
    case 'expenses': return renderExpenses(state);
    case 'projects': return renderProjects(state);
    case 'notes': return renderNotes(state);
    case 'contacts': return renderContacts(state);
    case 'gifts': return renderGifts(state);
    case 'templates': return renderTemplates(state);
    case 'more': return renderMore(state);
    case 'search': return renderSearch(state);
    default: return renderToday(state);
  }
}

// ---- Zeilen ------------------------------------------------------------------

function eventParts(state, occ, today) {
  const ev = (state.events || state.data.events).find((e) => e.id === occ.eventId);
  const multi = occ.start !== occ.end;
  const cal = ev.feed ? state.data.calendars.find((c) => c.id === ev.feed) : null;
  const sub = [
    !ev.startTime ? 'ganztägig' : ev.endTime ? `bis ${ev.endTime}` : '',
    multi ? `${dayLabel(occ.start, today)} bis ${dayLabel(occ.end, today)}` : '',
    ev.feed ? ev.notes || '' : '',
  ].filter(Boolean).map(esc).join(sep);
  const people = ev.people.map((p) => who(state, p) || esc(memberName(state, p))).filter(Boolean).join('');
  const tag = cal ? `<span class="tag">${esc(cal.title || 'kalender')}</span>` : '';
  return { ev, inner: `<span class="t"><b>${esc(ev.title || 'Termin')}</b>${sub || tag ? `<span>${sub}${tag}</span>` : ''}</span>${people}<span class="n">${esc(ev.startTime || '')}</span>` };
}

function eventLine(state, occ, today, current = false) {
  return `<div class="item"${current ? ' aria-current="true"' : ''}>${eventParts(state, occ, today).inner}</div>`;
}

function taskTags(state, item, today, showDue) {
  const overdue = item.dueDate && item.dueDate < today && !item.done;
  return [
    item.dueDate && (showDue || overdue) ? `<span class="tag${overdue ? ' late' : ''}">${overdue && showDue ? 'überfällig · ' : ''}${esc(dayLabel(item.dueDate, today))}</span>` : '',
    item.important ? '<span class="tag inv">wichtig</span>' : '',
    item.assignee && !who(state, item.assignee) ? `<span class="tag">${esc(memberName(state, item.assignee))}</span>` : '',
  ].join('');
}

/**
 * Zeile zum Abhaken. Nach rechts wischen hakt ab, nach links löscht.
 * editing: true/false macht den Text zum Knopf, der die Zeile zum Bearbeiten öffnet (der Kreis hakt ab).
 */
function checkLine(item, title, sub, extra = '', editing = null) {
  const text = `<b>${title}</b>${sub ? `<span>${sub}</span>` : ''}`;
  const box = `<input type="checkbox" data-action="toggle" data-id="${item.id}" ${item.done ? 'checked' : ''}`;
  if (editing === null) return `<div class="item" data-swipe data-id="${item.id}"><label class="check">${box}><span class="t">${text}</span></label>${extra}</div>`;
  return `<div class="item" data-swipe data-id="${item.id}"><label class="check box">${box} aria-label="${attr(item.title)} abhaken"></label>
    <button type="button" class="t open" data-action="edit" data-id="${item.id}" aria-expanded="${editing}" title="Ändern">${text}</button>${extra}</div>`;
}

const taskLine = (state, item, today) => checkLine(item, esc(item.title), taskTags(state, item, today, false), who(state, item.assignee));

// ---- Heute -----------------------------------------------------------------

/** Daten für "Heute" und den Kalender ohne ausgeschaltete Module. */
function visibleData(state) {
  const d = state.data;
  return {
    ...d,
    events: on(state, 'calendar') ? d.events : [],
    lists: d.lists.filter((l) => (l.kind !== 'tasks' || on(state, 'tasks')) && (l.kind !== 'shopping' || on(state, 'shopping'))),
  };
}

function renderToday(state) {
  const o = overview({ ...visibleData(state), events: on(state, 'calendar') ? state.events : [] }, state.today);
  const byId = new Map(state.data.items.map((i) => [i.id, i]));
  const plan = o.todayPlan;
  // Fokus: der nächste Termin, der heute noch nicht vorbei ist
  const now = state.now || '';
  const evOf = (occ) => state.events.find((e) => e.id === occ.eventId);
  const next = plan ? plan.events.find((occ) => { const ev = evOf(occ); return ev.startTime && (ev.endTime || ev.startTime) >= now; }) : null;
  const todayRows = plan ? plan.events.map((e) => eventLine(state, e, state.today, e === next)).join('') + plan.tasks.map((id) => taskLine(state, byId.get(id), state.today)).join('') : '';
  const week = o.week.map((d) => `<div class="day">${dayHead(d.date, state.today)}
    ${d.events.map((e) => eventLine(state, e, state.today)).join('')}${d.tasks.map((id) => taskLine(state, byId.get(id), state.today)).join('')}</div>`).join('');
  const meta = [
    esc(fmtDay.format(asDate(state.today))),
    on(state, 'shopping') ? esc(MSG.shoppingOpen(o.shoppingOpen)) : '',
    o.overdue.length ? esc(MSG.overdue(o.overdue.length)) : '',
  ].filter(Boolean).join(sep);
  const hasPlan = on(state, 'calendar') || on(state, 'tasks');
  const extras = todayMeals(state) + todayChores(state);
  const open = on(state, 'tasks') ? todayOpen(state) : '';
  // Pinnwand oben nur, wenn etwas dranhängt; das leere Eingabefeld steht unten.
  const pins = on(state, 'board') && pinnedNotes(state.data.notes).length > 0;
  return `
  <h1 class="bigtitle">heute</h1>
  <p class="meta-line">${meta}</p>
  ${quickAdd(state)}
  ${pins ? todayBoard(state) : ''}
  ${o.overdue.length ? `<section class="section">${group('überfällig')}${o.overdue.map((id) => taskLine(state, byId.get(id), state.today)).join('')}</section>` : ''}
  ${hasPlan || on(state, 'meals') || on(state, 'chores') ? `<section class="section">${group('heute')}${extras}${todayRows || (extras || open ? `<p class="empty">${esc(MSG.nothingToday)}</p>` : emptyState('today', MSG.nothingToday))}</section>` : ''}
  ${open}
  ${todayHint(state)}
  ${on(state, 'contacts') ? todayBirthdays(state) : ''}
  ${hasPlan ? `<section class="section"><h2 class="head2">diese woche</h2>${week || `<p class="empty">${esc(MSG.nothingWeek)}</p>`}</section>` : ''}
  ${on(state, 'calendar') ? todayLater(state) : ''}
  ${on(state, 'board') && !pins ? todayBoard(state) : ''}`;
}

/** Termine nach dieser Woche (bis drei Monate), zum Vorausplanen. Höchstens acht, dann Verweis auf den Kalender. */
function todayLater(state) {
  const from = addDays(state.today, 7);
  const occs = agenda({ ...state.data, events: state.events, items: [] }, from, addDays(state.today, 90))
    .flatMap((d) => d.events.filter((e) => e.start === d.date || d.date === from).map((e) => ({ ...e, day: d.date })));
  const rows = occs.slice(0, 8).map((occ) => {
    const p = eventParts(state, occ, state.today);
    return `<div class="item">${p.inner.replace('<span class="n">', `<span class="n">${esc(dayLabel(occ.day, state.today))} `)}</div>`;
  }).join('');
  return `<section class="section"><h2 class="head2">demnächst</h2>${rows || `<p class="empty">${esc(MSG.nothingLater)}</p>`}
    <button type="button" class="item more-link" data-action="cal-month"><span class="t"><span>${esc(MSG.toMonth)}</span></span>${icon('next')}</button></section>`;
}

/** Offene Aufgaben ohne Datum, damit sie auf „heute“ nicht untergehen. Wichtige zuerst, höchstens fünf. */
function todayOpen(state) {
  const lists = new Set(alive(state.data.lists).filter((l) => l.kind === 'tasks' && !l.archived).map((l) => l.id));
  const open = sortTasks(state.data.items.filter((i) => lists.has(i.list) && !i.done && !i.dueDate));
  if (!open.length) return '';
  const more = open.length > 5 ? `<button type="button" class="item more-link" data-action="tab" data-tab="tasks"><span class="t"><span>${esc(MSG.moreTasks(open.length - 5))}</span></span>${icon('next')}</button>` : '';
  return `<section class="section">${group('offen, ohne datum')}${open.slice(0, 5).map((i) => taskLine(state, i, state.today)).join('')}${more}</section>`;
}

/** Schnell etwas eintragen, ohne den Bereich zu wechseln. Tag und Uhrzeit dürfen im Text stehen. */
function quickAdd(state) {
  const kinds = [['tasks', 'aufgabe'], ['shopping', 'einkauf'], ['calendar', 'termin']].filter(([m]) => on(state, m));
  if (!kinds.length) return '';
  const pick = kinds.some(([m]) => m === state.quickKind) ? state.quickKind : kinds[0][0];
  const select = kinds.length > 1
    ? `<select name="kind" aria-label="Art">${kinds.map(([m, label]) => `<option value="${m}" ${m === pick ? 'selected' : ''}>${label}</option>`).join('')}</select>`
    : `<input type="hidden" name="kind" value="${pick}">`;
  return `<form class="search quick" data-form="quick-add">
    <input name="text" autocomplete="off" aria-label="Schnell eintragen" placeholder="Neu, z. B. Zahnarzt morgen 9 Uhr" enterkeyhint="done">
    ${select}<button class="iconbtn" type="submit" aria-label="Eintragen" title="Eintragen">${icon('plus')}</button></form>`;
}

/** Ein Hinweis zur Zeit, klein unter dem Tag: App auf den Home-Bildschirm holen, sonst Sicherung fällig. */
function todayHint(state) {
  if (state.installHint) {
    const btn = state.installHint === 'prompt' ? '<button class="btn small primary" type="button" data-action="install">Installieren</button>' : '';
    return `<div class="hintline"><p><span class="cap">tipp</span>${esc(state.installHint === 'ios' ? MSG.installIos : MSG.installOther)}</p>
      <div class="actions-row">${btn}<button class="btn small quiet" type="button" data-action="dismiss-hint" data-hint="install">Verstanden</button></div></div>`;
  }
  if (state.backupDue) {
    return `<div class="hintline"><p><span class="cap">sicherung</span>${esc(state.lastExport ? MSG.backupDue : MSG.backupNever)}</p>
      <div class="actions-row"><button class="btn small" type="button" data-action="export">Jetzt sichern</button><button class="btn small quiet" type="button" data-action="dismiss-hint" data-hint="backup">Später</button></div></div>`;
  }
  return '';
}

function todayBoard(state) {
  const notes = pinnedNotes(state.data.notes);
  const cards = notes.map((n) => `<div class="pin"><div class="t">${n.title ? `<b>${esc(n.title)}</b>` : ''}${n.body ? `<p>${esc(n.body)}</p>` : ''}
    ${who(state, n.changedBy) || `<span class="cap">${esc(memberName(state, n.changedBy) || '')}</span>`}</div>${iconBtn('close', 'Abnehmen', `data-action="unpin" data-id="${n.id}"`)}</div>`).join('');
  return `<section class="section board"><h2 class="cap group">${mini('traegt')}pinnwand</h2>${cards}
    <form class="search" data-form="add-pin"><input name="body" autocomplete="off" aria-label="Auf die Pinnwand" placeholder="Nachricht an alle" required>
    <button class="iconbtn" type="submit" aria-label="Anheften" title="Anheften">${icon('plus')}</button></form></section>`;
}

function todayMeals(state) {
  if (!on(state, 'meals')) return '';
  const meals = alive(state.data.meals).filter((m) => m.date === state.today).sort((a, b) => MEAL_SLOTS.indexOf(a.slot) - MEAL_SLOTS.indexOf(b.slot));
  return meals.map((m) => `<div class="item"><span class="t"><b>${esc(m.title)}</b><span>essen${sep}${esc(MEAL_SLOT[m.slot])}</span></span></div>`).join('');
}

function todayChores(state) {
  if (!on(state, 'chores')) return '';
  return alive(state.data.chores).map((c) => ({ c, st: choreState(c, state.today) }))
    .filter(({ st }) => !st.notYet && !st.done)
    .map(({ c, st }) => choreLine(state, c, st)).join('');
}

function todayBirthdays(state) {
  const list = upcomingBirthdays(state.data.contacts, state.today, 14);
  if (!list.length) return '';
  const byId = new Map(state.data.contacts.map((c) => [c.id, c]));
  return `<section class="section">${group('geburtstage')}${list.map((b) => birthdayLine(state, byId.get(b.contactId), b)).join('')}</section>`;
}

function birthdayLine(state, c, b) {
  const when = b.inDays === 0 ? 'heute' : b.inDays === 1 ? 'morgen' : `in ${b.inDays} tagen`;
  return `<div class="item"${b.inDays === 0 ? ' aria-current="true"' : ''}><span class="t"><b>${esc(c.name)}</b><span>${esc(dayLabel(b.date, state.today))}${b.age !== null ? `${sep}wird ${b.age}` : ''}</span></span><span class="n">${esc(when)}</span></div>`;
}

// ---- Listen ------------------------------------------------------------------

function listPicker(state, kind, currentId) {
  const lists = alive(state.data.lists).filter((l) => l.kind === kind && !l.archived).sort((a, b) => a.sort - b.sort);
  const current = lists.find((l) => l.id === currentId);
  const opts = lists.map((l) => `<option value="${l.id}" ${l.id === currentId ? 'selected' : ''}>${esc(l.name.toLocaleLowerCase('de-DE'))}</option>`).join('');
  // Umbenennen und neue Liste stehen im Listenmenü, sichtbar bleibt nur „teilen“.
  const what = kind === 'template' ? 'vorlage' : 'liste';
  return `<div class="listbar">
    <label class="listpick"><span class="name">${esc(current?.name || '')}</span>${icon('down')}<select aria-label="Liste wählen, umbenennen oder neu" data-action="pick-list" data-kind="${kind}">${opts}
      <option disabled>──────────</option><option value="__rename">${what} umbenennen …</option><option value="__new">neue ${what} …</option></select></label>
    ${kind !== 'template' ? iconBtn('share', 'Liste teilen', `data-action="share-list" data-id="${currentId}"`) : ''}</div>`;
}

function doneBlock(listId, rows) {
  return `<details><summary>erledigt (${rows.length})</summary><div>${rows.join('')}
    <div class="actions-row"><button class="btn small" type="button" data-action="clear-done" data-id="${listId}">Erledigte entfernen</button></div></div></details>`;
}

function renderShopping(state) {
  const list = state.data.lists.find((l) => l.id === state.shopListId);
  if (!list) return '';
  const g = groupShopping(itemsOf(state.data.items, list.id));
  const open = g.open.reduce((n, grp) => n + grp.items.length, 0);
  const groups = g.open.map((grp) => `<section class="section compact">${group(CATEGORY[grp.category])}
    ${grp.items.map((i) => shopRow(state, i)).join('')}</section>`).join('');
  // Vorschläge aus früheren Einkäufen, ohne das, was gerade offen auf der Liste steht
  const shopLists = new Set(state.data.lists.filter((l) => l.kind === 'shopping' || l.kind === 'template').map((l) => l.id));
  const onList = new Set(g.open.flatMap((grp) => grp.items.map((i) => i.title.toLowerCase())));
  const suggest = shoppingHistory(state.data.items, shopLists).titles.filter((t) => !onList.has(t.toLowerCase()));
  return `${listPicker(state, 'shopping', list.id)}
  <p class="meta-line">${open} offen${g.done.length ? `${sep}${g.done.length} erledigt` : ''}</p>
  <form class="search" data-form="add-shopping">
    <input name="text" autocomplete="off" list="shop-suggest" aria-label="Hinzufügen" placeholder="2 Milch, Brot, Äpfel" enterkeyhint="done">
    ${categorySelect()}
    <button class="iconbtn" type="submit" aria-label="Dazu" title="Dazu">${icon('plus')}</button></form>
  <datalist id="shop-suggest">${suggest.map((t) => `<option value="${attr(t)}">`).join('')}</datalist>
  ${groups ? `${groups}<div class="list-end">${mini('schaut')}</div>` : emptyState('shopping', MSG.emptyList)}
  ${g.done.length ? doneBlock(list.id, g.done.map((i) => shopRow(state, i))) : ''}
  ${templatePicker(state, list.id)}`;
}

/** Bereich beim Hinzufügen: „automatisch“ rät aus dem Namen und merkt sich, was ihr umsortiert habt. */
const categorySelect = () => `<select name="category" aria-label="Bereich"><option value="">auto</option>${SHOPPING_CATEGORIES.map((c) => `<option value="${c}">${esc(CATEGORY[c])}</option>`).join('')}</select>`;

function shopRow(state, i) {
  const editing = state.editing === i.id;
  const title = `${i.quantity ? `<span class="fill">${esc(i.quantity)}</span> ` : ''}${esc(i.title)}`;
  // Wer etwas auf die Liste gesetzt hat, steht nur bei den anderen dabei.
  const by = i.changedBy && i.changedBy !== state.session?.user.id ? who(state, i.changedBy) : '';
  const head = checkLine(i, title, i.note ? esc(i.note) : '', by, editing);
  if (!editing) return head;
  return head + `<form class="editor taskedit" data-form="edit-shop" data-id="${i.id}">
    <div class="pair"><label class="field"><span class="cap">was</span><input name="title" value="${attr(i.title)}" required></label>
      <label class="field"><span class="cap">menge</span><input name="quantity" value="${attr(i.quantity || '')}" placeholder="2, 500 g"></label></div>
    <label class="field"><span class="cap">bereich</span><select name="category">${SHOPPING_CATEGORIES.map((c) => `<option value="${c}" ${c === (i.category || 'other') ? 'selected' : ''}>${esc(CATEGORY[c])}</option>`).join('')}</select></label>
    <label class="field"><span class="cap">notiz</span><input name="note" value="${attr(i.note || '')}" placeholder="z. B. die laktosefreie"></label>
    <div class="actions"><button class="btn primary" type="submit">Speichern</button>
      <button class="btn" type="button" data-action="edit" data-id="${i.id}">Schließen</button>
      <button class="btn" type="button" data-action="delete-item" data-id="${i.id}">Löschen</button></div></form>`;
}

function renderTasks(state) {
  const list = state.data.lists.find((l) => l.id === state.taskListId);
  if (!list) return '';
  const items = sortTasks(itemsOf(state.data.items, list.id));
  const open = items.filter((i) => !i.done); const done = items.filter((i) => i.done);
  return `${listPicker(state, 'tasks', list.id)}
  <p class="meta-line">${open.length} offen${done.length ? `${sep}${done.length} erledigt` : ''}</p>
  <form class="search" data-form="add-task">
    <input name="title" autocomplete="off" aria-label="Neue Aufgabe" placeholder="Neue Aufgabe" required>
    <input name="dueDate" type="date" aria-label="Fällig">
    <button class="iconbtn" type="submit" aria-label="Dazu" title="Dazu">${icon('plus')}</button></form>
  <section class="section">${open.length ? `${open.map((i) => taskRow(state, i)).join('')}<div class="list-end">${mini('schaut')}</div>` : emptyState('tasks', done.length ? MSG.allDone : MSG.emptyList)}</section>
  ${done.length ? doneBlock(list.id, done.map((i) => taskRow(state, i))) : ''}
  ${templatePicker(state, list.id)}`;
}

/** Auswahl "Vorlage einfügen" unter einer Liste, nur mit eingeschalteten Vorlagen. */
function templatePicker(state, listId) {
  if (!on(state, 'templates')) return '';
  const t = alive(state.data.lists).filter((l) => l.kind === 'template').sort((a, b) => a.sort - b.sort);
  if (!t.length) return '';
  return `<label class="field inline-field"><span class="cap">vorlage einfügen</span>
    <select data-action="apply-template" data-list="${listId}"><option value="">auswählen …</option>${t.map((l) => `<option value="${l.id}">${esc(l.name)}</option>`).join('')}</select></label>`;
}

function taskRow(state, i) {
  const editing = state.editing === i.id;
  const head = checkLine(i, esc(i.title), taskTags(state, i, state.today, true), who(state, i.assignee), editing);
  if (!editing) return head;
  const members = state.members.map((m) => `<option value="${m.id}" ${m.id === i.assignee ? 'selected' : ''}>${esc(m.name || 'ohne Namen')}</option>`).join('');
  return head + `<form class="editor taskedit" data-form="edit-task" data-id="${i.id}">
    <label class="field"><span class="cap">titel</span><input name="title" value="${attr(i.title)}" required></label>
    <label class="field"><span class="cap">fällig</span><input name="dueDate" type="date" value="${attr(i.dueDate || '')}"></label>
    ${members ? `<label class="field"><span class="cap">wer</span><select name="assignee"><option value="">niemand</option>${members}</select></label>` : ''}
    <label class="field"><span class="cap">notiz</span><input name="note" value="${attr(i.note || '')}"></label>
    <label class="check inline"><input type="checkbox" name="important" ${i.important ? 'checked' : ''}><span class="t"><b>wichtig</b></span></label>
    <div class="actions"><button class="btn primary" type="submit">Speichern</button>
      <button class="btn" type="button" data-action="edit" data-id="${i.id}">Schließen</button>
      <button class="btn" type="button" data-action="delete-item" data-id="${i.id}">Löschen</button></div></form>`;
}

// ---- Kalender ------------------------------------------------------------------

const quickEvent = () => `<form class="search" data-form="quick-event">
    <input name="text" autocomplete="off" aria-label="Neuer Termin" placeholder="z. B. Elternabend morgen 19 Uhr" enterkeyhint="done" required>
    <button class="iconbtn" type="submit" aria-label="Eintragen" title="Eintragen">${icon('plus')}</button></form>`;

function renderCalendar(state) {
  const month = state.calView === 'month';
  const editing = state.editing && state.data.events.find((e) => e.id === state.editing);
  const eventRow = (occ) => { const p = eventParts(state, occ, state.today); return p.ev.feed ? `<div class="item feed">${p.inner}</div>` : `<button type="button" class="item" data-action="edit-event" data-id="${p.ev.id}">${p.inner}</button>`; };
  const views = `<div class="seg" role="group" aria-label="Ansicht">${[['list', 'liste'], ['month', 'monat']].map(([v, label]) =>
    `<button type="button" class="btn small" data-action="cal-view" data-view="${v}" aria-pressed="${(state.calView || 'list') === v}">${label}</button>`).join('')}</div>`;
  if (month) {
    const g = monthGrid(state.today, state.calOffset);
    const byDay = new Map(agenda({ ...state.data, events: state.events, items: [] }, g.days[0], g.days.at(-1)).map((d) => [d.date, d]));
    const pick = state.calDay && state.calDay.startsWith(g.month) ? state.calDay : state.today.startsWith(g.month) ? state.today : `${g.month}-01`;
    const cells = g.days.map((d) => {
      const n = byDay.get(d)?.events.length || 0;
      const label = `${fmtDay.format(asDate(d))}${n ? `, ${n} ${n === 1 ? 'termin' : 'termine'}` : ''}`;
      return `<button type="button" class="mday${d.startsWith(g.month) ? '' : ' out'}${d === state.today ? ' is-today' : ''}" data-action="cal-day" data-date="${d}" aria-pressed="${d === pick}" aria-label="${attr(label)}">
        <span>${Number(d.slice(8))}</span><i>${'<b></b>'.repeat(Math.min(n, 3))}</i></button>`;
    }).join('');
    const sel = byDay.get(pick);
    return `
  <h1 class="bigtitle">Kalender</h1>
  <div class="calbar">${iconBtn('back', 'Monat zurück', 'data-action="cal-move" data-step="-1"')}
    <span class="cap">${esc(fmtMonth.format(asDate(`${g.month}-01`)))}</span>
    ${iconBtn('next', 'Monat weiter', 'data-action="cal-move" data-step="1"')}</div>
  ${views}
  ${quickEvent()}
  <div class="month"><div class="wdays" aria-hidden="true">${['mo', 'di', 'mi', 'do', 'fr', 'sa', 'so'].map((x) => `<span>${x}</span>`).join('')}</div><div class="mgrid">${cells}</div></div>
  <section class="section">${dayHead(pick, state.today)}${sel ? sel.events.map(eventRow).join('') : `<p class="empty small">${esc(MSG.noEventsDay)}</p>`}</section>
  ${eventForm(state, editing || null, pick)}
  ${feedSection(state)}
  ${aboSection(state)}`;
  }
  const from = addDays(state.today, state.calOffset * 28);
  const to = addDays(from, 27);
  const days = agenda({ ...state.data, events: state.events, items: [] }, from, to);
  const list = days.map((d) => `<div class="day">${dayHead(d.date, state.today)}
    ${d.events.map(eventRow).join('')}</div>`).join('');
  return `
  <h1 class="bigtitle">Kalender</h1>
  <div class="calbar">${iconBtn('back', 'Vier Wochen zurück', 'data-action="cal-move" data-step="-1"')}
    <span class="cap">${esc(fmtRange.format(asDate(from)))} – ${esc(fmtRange.format(asDate(to)))}</span>
    ${iconBtn('next', 'Vier Wochen weiter', 'data-action="cal-move" data-step="1"')}</div>
  ${views}
  ${quickEvent()}
  ${editing ? eventForm(state, editing) : ''}
  <section class="section">${list || emptyState('calendar', MSG.noEvents)}</section>
  ${editing ? '' : eventForm(state, null)}
  ${feedSection(state)}
  ${aboSection(state)}`;
}

/** Adresse des Kalender-Abos (Termine des Haushalts für den Apple-Kalender), '' wenn aus. */
export const aboUrl = (state) => (state.session?.household && state.feedLink ? `${state.session.serverUrl}/api/hm/feed/${state.feedLink}.ics` : '');

/** Eigene Termine im Apple-Kalender: geheimen Link anlegen, kopieren, erneuern, abschalten. */
function aboSection(state) {
  const s = state.session;
  const steps = (title, list) => `<p class="cap">${title}</p><ol>${list.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>`;
  let body;
  if (!s?.household) body = `<p class="empty small">${esc(MSG.aboLocal)}</p>`;
  else if (state.feedLink === null) body = `<p class="empty small">${esc(MSG.aboOldServer)}</p>`;
  else if (!state.feedLink) body = `<p class="empty small">${esc(MSG.aboHint)}</p>
    <div class="actions"><button class="btn primary" type="button" data-action="abo-on">Link erstellen</button></div>`;
  else body = `<p class="empty small">${esc(MSG.aboHint)}</p>
    <div class="item"><span class="t"><span>link zum abonnieren</span><b><code class="invite">${esc(aboUrl(state))}</code></b></span>
      <button class="btn small" type="button" data-action="abo-copy">Kopieren</button></div>
    <div class="howto small">${steps('iphone', MSG.aboIphone)}${steps('mac', MSG.aboMac)}<p class="empty">${esc(MSG.aboNote)}</p></div>
    <div class="actions"><button class="btn" type="button" data-action="abo-renew">Neuer Link</button>
      <button class="btn quiet" type="button" data-action="abo-off">Abschalten</button></div>`;
  return `<details${state.editing === 'abo' ? ' open' : ''}><summary>im apple-kalender anzeigen</summary><div>${body}</div></details>`;
}

/** Fremde Kalender: Liste mit Stand und Formular zum Hinzufügen. */
function feedSection(state) {
  const cals = alive(state.data.calendars).sort((a, b) => a.title.localeCompare(b.title, 'de'));
  const rows = cals.map((c) => {
    const f = state.feeds?.[c.id];
    const status = !f ? 'lädt …' : f.error ? esc(MSG.feedErrors[f.error] || MSG.feedError) : `${MSG.feedLoaded(f.events.length)}${sep}${esc(new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' }).format(new Date(f.at)))}`;
    return `<div class="item"><span class="t"><b>${esc(c.title || 'kalender')}</b><span${f?.error ? ' class="err"' : ''}>${status}</span></span>
      ${iconBtn('close', 'Kalender entfernen', `data-action="delete" data-collection="calendars" data-id="${c.id}"`)}</div>`;
  }).join('');
  return `<details${state.editing === 'feeds' ? ' open' : ''}><summary>fremde kalender${cals.length ? ` (${cals.length})` : ''}</summary><div>
    <p class="empty small">${esc(MSG.feedsHint)}${state.session ? '' : ` ${esc(MSG.feedsLocal)}`}</p>
    ${rows}
    <details class="howto"><summary>apple-kalender einblenden</summary><div class="small">
      ${state.session?.household ? '' : `<p class="err">${esc(MSG.feedErrors.local)}</p>`}
      <p>${esc(MSG.appleIntro)}</p>
      <p class="cap">iphone</p><ol>${MSG.appleIphone.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
      <p class="cap">mac</p><ol>${MSG.appleMac.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
      <p class="empty">${esc(MSG.appleNote)}</p></div></details>
    <form class="editor" data-form="add-calendar">
      <div class="pair"><label class="field"><span class="cap">name</span><input name="title" placeholder="optional"></label>
        <label class="field"><span class="cap">adresse</span><input name="url" autocomplete="off" autocapitalize="none" placeholder="webcal://…" required></label></div>
      <div class="actions"><button class="btn primary" type="submit">Hinzufügen</button>
        ${cals.length ? '<button class="btn" type="button" data-action="reload-feeds">Neu laden</button>' : ''}</div></form></div></details>`;
}

function eventForm(state, ev, day = state.today) {
  const v = ev || { title: '', startDate: day, endDate: day, startTime: null, endTime: null, repeat: 'none', repeatInterval: 1, repeatUntil: null, notes: null, people: [] };
  const people = state.members.map((m) => `<label class="check inline"><input type="checkbox" name="people" value="${m.id}" ${v.people.includes(m.id) ? 'checked' : ''}><span class="t"><b>${esc(m.name || 'ohne Namen')}</b></span></label>`).join('');
  // Das Übliche (Titel, Tag, Uhrzeit) offen, der Rest unter „mehr angaben“. Offen, wenn dort schon etwas steht.
  const extra = v.endDate !== v.startDate || v.repeat !== 'none' || v.notes || v.people.length;
  return `<details ${ev ? 'open' : ''} class="event-form" data-key="event-form"><summary>${ev ? 'termin ändern' : 'neuer termin mit allen angaben'}</summary><div>
  <form class="editor" data-form="save-event" data-id="${ev ? ev.id : ''}">
    <label class="field"><span class="cap">titel</span><input name="title" value="${attr(v.title)}" required></label>
    <label class="field"><span class="cap">tag</span><input name="startDate" type="date" value="${v.startDate}" required></label>
    <div class="pair"><label class="field"><span class="cap">beginn</span><input name="startTime" type="time" value="${attr(v.startTime || '')}"></label>
      <label class="field"><span class="cap">ende</span><input name="endTime" type="time" value="${attr(v.endTime || '')}"></label></div>
    <details class="more-fields" data-key="event-more"${extra ? ' open' : ''}><summary>mehr angaben: mehrtägig, wiederholen, wer, notiz</summary><div class="editor">
    <label class="field"><span class="cap">bis (bei mehreren tagen)</span><input name="endDate" type="date" value="${v.endDate}"></label>
    <div class="pair"><label class="field"><span class="cap">wiederholen</span><select name="repeat">${REPEATS.map((r) => `<option value="${r}" ${r === v.repeat ? 'selected' : ''}>${esc(REPEAT[r])}</option>`).join('')}</select></label>
      <label class="field"><span class="cap">alle … ${esc(REPEAT_EVERY[v.repeat] || '')}</span><input name="repeatInterval" type="number" min="1" max="99" value="${v.repeatInterval}"></label></div>
    <label class="field"><span class="cap">wiederholen bis (optional)</span><input name="repeatUntil" type="date" value="${attr(v.repeatUntil || '')}"></label>
    ${people ? `<fieldset class="people"><legend class="cap">wer</legend>${people}</fieldset>` : ''}
    <label class="field"><span class="cap">notiz</span><input name="notes" value="${attr(v.notes || '')}"></label></div></details>
    <div class="actions"><button class="btn primary" type="submit">Speichern</button>
      ${ev ? `<button class="btn" type="button" data-action="cancel-edit">Abbrechen</button><button class="btn" type="button" data-action="delete-event" data-id="${ev.id}">Löschen</button>` : ''}</div>
  </form></div></details>`;
}

// ---- Essensplan --------------------------------------------------------------

function renderMeals(state) {
  const monday = addDays(weekStart(state.today), state.mealOffset * 7);
  const week = mealWeek(state.data.meals, monday);
  const byId = new Map(state.data.meals.map((m) => [m.id, m]));
  const days = week.map((d) => `<div class="day">${dayHead(d.date, state.today)}
    ${d.meals.map((id) => { const m = byId.get(id); const lines = on(state, 'shopping') ? ingredientLines(m.note) : []; const editing = state.editing === m.id; return `<div class="item"><button type="button" class="t open" data-action="edit" data-id="${m.id}" aria-expanded="${editing}" title="Ändern"><b>${esc(m.title)}</b>${m.note ? `<span>${esc(ingredientLines(m.note).join(', '))}</span>` : ''}</button>
      <span class="tag">${esc(MEAL_SLOT[m.slot])}</span>${lines.length ? iconBtn('shopping', 'Auf die Einkaufsliste', `data-action="meal-shop" data-id="${m.id}" aria-expanded="${state.mealShop === m.id}"`) : ''}${iconBtn('close', 'Entfernen', `data-action="delete" data-collection="meals" data-id="${m.id}"`)}</div>
      ${editing ? mealForm(m) : ''}${state.mealShop === m.id && lines.length ? mealShopForm(state, m, lines) : ''}`; }).join('')
      || `<p class="empty small">${esc(MSG.noMeals)}</p>`}</div>`).join('');
  const dayOpts = week.map((d) => `<option value="${d.date}" ${d.date === state.today ? 'selected' : ''}>${esc(dayLabel(d.date, state.today))}</option>`).join('');
  return `
  <h1 class="bigtitle">Essen</h1>
  <div class="calbar">${iconBtn('back', 'Woche zurück', 'data-action="meal-move" data-step="-1"')}
    <span class="cap">${esc(fmtRange.format(asDate(monday)))} – ${esc(fmtRange.format(asDate(addDays(monday, 6))))}</span>
    ${iconBtn('next', 'Woche weiter', 'data-action="meal-move" data-step="1"')}</div>
  <form class="search" data-form="add-meal">
    <input name="title" autocomplete="off" aria-label="Gericht" placeholder="Gericht" required>
    <select name="date" aria-label="Tag">${dayOpts}</select>
    <select name="slot" aria-label="Mahlzeit">${MEAL_SLOTS.map((m) => `<option value="${m}" ${m === 'dinner' ? 'selected' : ''}>${esc(MEAL_SLOT[m])}</option>`).join('')}</select>
    <button class="iconbtn" type="submit" aria-label="Dazu" title="Dazu">${icon('plus')}</button></form>
  <section class="section">${days}</section>`;
}

/** Essen ändern: Name und Zutaten, eine pro Zeile (daraus wird „auf die einkaufsliste“). */
const mealForm = (m) => `<form class="editor taskedit" data-form="edit-meal" data-id="${m.id}">
    <label class="field"><span class="cap">gericht</span><input name="title" value="${attr(m.title)}" required></label>
    <label class="field"><span class="cap">zutaten oder notiz (eine pro zeile)</span><textarea name="note" rows="4" placeholder="500 g Hackfleisch&#10;Zwiebeln&#10;Spaghetti">${esc(m.note || '')}</textarea></label>
    <div class="actions"><button class="btn primary" type="submit">Speichern</button>
      <button class="btn" type="button" data-action="edit" data-id="${m.id}">Schließen</button></div></form>`;

/** Zutaten eines Essens ankreuzen und auf eine Einkaufsliste setzen. Alle sind vorab angekreuzt. */
function mealShopForm(state, m, lines) {
  const lists = alive(state.data.lists).filter((l) => l.kind === 'shopping' && !l.archived).sort((a, b) => a.sort - b.sort);
  return `<form class="editor" data-form="meal-shop" data-id="${m.id}">
    <fieldset class="choices"><legend class="cap">auf die einkaufsliste</legend>
      ${lines.map((l) => `<label class="check inline"><input type="checkbox" name="line" value="${attr(l)}" checked><span class="t"><b>${esc(l)}</b></span></label>`).join('')}</fieldset>
    ${lists.length > 1 ? `<label class="field"><span class="cap">liste</span><select name="list">${lists.map((l) => `<option value="${l.id}" ${l.id === state.shopListId ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label>` : `<input type="hidden" name="list" value="${attr(lists[0]?.id || state.shopListId)}">`}
    <div class="actions"><button class="btn primary" type="submit">Auf die Liste</button>
      <button class="btn" type="button" data-action="meal-shop" data-id="${m.id}">Abbrechen</button></div></form>`;
}

// ---- Haushaltsplan ------------------------------------------------------------

function choreLine(state, c, st) {
  const name = (id) => memberName(state, id) || 'jemand';
  const parts = st.notYet ? [`ab ${dayLabel(c.startDate, state.today)}`]
    : st.done ? [`erledigt${c.doneBy ? ` von ${name(c.doneBy)}` : ''}`, st.next && st.next !== st.assignee ? `als nächstes ${name(st.next)}` : '']
      : [`dran: ${st.assignee ? name(st.assignee) : 'alle'}`, `bis ${dayLabel(st.periodEnd, state.today)}`];
  const edit = currentTab(state) === 'chores'
    ? `<button class="iconbtn" type="button" data-action="edit" data-id="${c.id}" aria-expanded="${state.editing === c.id}" aria-label="Ändern" title="Ändern">${icon('edit')}</button>` : '';
  return `<div class="item"><label class="check"><input type="checkbox" data-action="chore-done" data-id="${c.id}" ${st.done ? 'checked' : ''} ${st.notYet ? 'disabled' : ''}>
    <span class="t"><b>${esc(c.title)}</b><span>${parts.filter(Boolean).map(esc).join(sep)}</span></span></label>${!st.done && !st.notYet ? who(state, st.assignee) : ''}${edit}</div>`;
}

function renderChores(state) {
  const chores = alive(state.data.chores).sort((a, b) => a.title.localeCompare(b.title, 'de'));
  const rows = chores.map((c) => { const st = choreState(c, state.today); return choreLine(state, c, st) + (state.editing === c.id ? choreForm(state, c) : ''); }).join('');
  return `
  <h1 class="bigtitle">Haushalt</h1>
  <p class="meta-line">im wechsel${sep}wer dran ist, steht auch auf „heute“</p>
  <details><summary>neue aufgabe im plan</summary><div>${choreForm(state, null)}</div></details>
  <section class="section">${rows || emptyState('tasks', MSG.noChores)}</section>`;
}

function choreForm(state, c) {
  const v = c || { title: '', unit: 'weekly', interval: 1, startDate: weekStart(state.today), people: state.members.map((m) => m.id) };
  // Reihenfolge: erst die gewählten in ihrer Reihenfolge, dann der Rest
  const ordered = [...v.people.filter((p) => state.members.some((m) => m.id === p)), ...state.members.map((m) => m.id).filter((p) => !v.people.includes(p))];
  const people = ordered.map((p) => `<label class="check inline"><input type="checkbox" name="people" value="${p}" ${v.people.includes(p) ? 'checked' : ''}><span class="t"><b>${esc(memberName(state, p) || 'ohne Namen')}</b></span></label>`).join('');
  return `<form class="editor${c ? ' taskedit' : ''}" data-form="save-chore" data-id="${c ? c.id : ''}">
    <label class="field"><span class="cap">was</span><input name="title" value="${attr(v.title)}" placeholder="Bad putzen" required></label>
    <div class="pair"><label class="field"><span class="cap">alle</span><input name="interval" type="number" min="1" max="99" value="${v.interval}"></label>
      <label class="field"><span class="cap">einheit</span><select name="unit">${CHORE_UNITS.map((u) => `<option value="${u}" ${u === v.unit ? 'selected' : ''}>${esc(CHORE_UNIT[u])}</option>`).join('')}</select></label></div>
    <label class="field"><span class="cap">ab</span><input name="startDate" type="date" value="${attr(v.startDate)}" required></label>
    ${people ? `<fieldset class="people"><legend class="cap">im wechsel (in dieser reihenfolge)</legend>${people}</fieldset>` : `<p class="empty small">Ohne Haushalt ist niemand bestimmtes dran.</p>`}
    <div class="actions"><button class="btn primary" type="submit">Speichern</button>
      ${c ? `<button class="btn" type="button" data-action="delete" data-collection="chores" data-id="${c.id}">Löschen</button>` : ''}</div></form>`;
}

// ---- Ausgaben -----------------------------------------------------------------

function renderExpenses(state) {
  const people = state.members.map((m) => m.id);
  const exps = alive(state.data.expenses).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.changedAt - a.changedAt));
  const month = state.today.slice(0, 7);
  let settle;
  if (people.length < 2) settle = `<p class="empty">${esc(MSG.noMembers)}</p>`;
  else {
    const t = settleUp(balances(exps, people));
    settle = t.length ? t.map((x) => `<div class="item"><span class="t"><b>${esc(memberName(state, x.from))} → ${esc(memberName(state, x.to))}</b></span>
      <span class="n">${esc(money(x.cents))}</span><button class="btn small" type="button" data-action="settle" data-from="${x.from}" data-to="${x.to}" data-cents="${x.cents}">ausgeglichen</button></div>`).join('')
      : `<p class="empty">${esc(MSG.settled)}</p>`;
  }
  const byMonth = new Map();
  for (const e of exps) { const k = e.date.slice(0, 7); if (!byMonth.has(k)) byMonth.set(k, []); byMonth.get(k).push(e); }
  const list = [...byMonth.entries()].map(([k, es]) => `<section class="section">${group(`${fmtMonth.format(asDate(k + '-01'))} · ${money(monthTotal(es, k))}`)}
    ${es.map((e) => expenseRow(state, e)).join('')}</section>`).join('');
  return `
  <h1 class="bigtitle">Ausgaben</h1>
  <p class="meta-line">${esc(fmtMonth.format(asDate(month + '-01')))}${sep}${esc(money(monthTotal(exps, month)))}</p>
  <details><summary>neue ausgabe</summary><div>${expenseForm(state)}</div></details>
  <section class="section">${group('wer schuldet wem')}${settle}</section>
  ${list}`;
}

function expenseRow(state, e) {
  const sub = e.kind === 'settle'
    ? `ausgleich an ${memberName(state, e.people[0]) || '–'}`
    : [e.paidBy ? `${memberName(state, e.paidBy) || 'jemand'} hat bezahlt` : '', e.people.length === 1 ? `für ${memberName(state, e.people[0])}` : '', dayLabel(e.date, state.today)].filter(Boolean).join(' · ');
  return `<div class="item"><span class="t"><b>${esc(e.kind === 'settle' ? `${memberName(state, e.paidBy)} → ${memberName(state, e.people[0])}` : e.title || 'Ausgabe')}</b><span>${esc(sub)}</span></span>
    <span class="n">${esc(money(e.amount))}</span>${iconBtn('close', 'Löschen', `data-action="delete" data-collection="expenses" data-id="${e.id}"`)}</div>`;
}

function expenseForm(state) {
  const me = state.session?.user.id || '';
  const payers = state.members.map((m) => `<option value="${m.id}" ${m.id === me ? 'selected' : ''}>${esc(m.name || 'ohne Namen')}</option>`).join('');
  const people = state.members.map((m) => `<label class="check inline"><input type="checkbox" name="people" value="${m.id}" checked><span class="t"><b>${esc(m.name || 'ohne Namen')}</b></span></label>`).join('');
  return `<form class="editor" data-form="add-expense">
    <label class="field"><span class="cap">wofür</span><input name="title" placeholder="Wocheneinkauf" required></label>
    <div class="pair"><label class="field"><span class="cap">betrag in €</span><input name="amount" inputmode="decimal" placeholder="12,50" required></label>
      <label class="field"><span class="cap">datum</span><input name="date" type="date" value="${state.today}" required></label></div>
    ${payers ? `<label class="field"><span class="cap">bezahlt von</span><select name="paidBy">${payers}</select></label>
      <fieldset class="people"><legend class="cap">für wen</legend>${people}</fieldset>` : ''}
    <div class="actions"><button class="btn primary" type="submit">Speichern</button></div></form>`;
}

// ---- Projekte ------------------------------------------------------------------

function renderProjects(state) {
  const projects = alive(state.data.lists).filter((l) => l.kind === 'project').sort((a, b) => a.archived - b.archived || a.sort - b.sort);
  const p = projects.find((x) => x.id === state.projectId);
  if (p) return renderProject(state, p);
  const row = (l) => { const pr = progress(state.data.items, l.id); return `<button type="button" class="item" data-action="open-project" data-id="${l.id}">
    <span class="t"><b>${esc(l.name)}</b><span>${l.archived ? 'abgeschlossen' : pr.total ? `${pr.done} von ${pr.total} schritten` : 'noch keine schritte'}</span></span>
    <span class="n">${pr.total ? `${Math.round((pr.done / pr.total) * 100)} %` : ''}</span></button>`; };
  const active = projects.filter((l) => !l.archived); const archived = projects.filter((l) => l.archived);
  return `
  <h1 class="bigtitle">Projekte</h1>
  <form class="search" data-form="add-project"><input name="name" autocomplete="off" aria-label="Neues Projekt" placeholder="Neues Projekt, z. B. Kinderzimmer streichen" required>
    <button class="iconbtn" type="submit" aria-label="Anlegen" title="Anlegen">${icon('plus')}</button></form>
  <section class="section">${active.map(row).join('') || emptyState('projects', MSG.noProjects)}</section>
  ${archived.length ? `<details><summary>abgeschlossen (${archived.length})</summary><div>${archived.map(row).join('')}</div></details>` : ''}`;
}

function renderProject(state, p) {
  const items = sortTasks(itemsOf(state.data.items, p.id));
  const open = items.filter((i) => !i.done); const done = items.filter((i) => i.done);
  const pr = progress(state.data.items, p.id);
  return `<div class="listbar">${iconBtn('back', 'Alle Projekte', 'data-action="back" data-tab="projects"')}
    <h1 class="bigtitle inline">${esc(p.name)}</h1>${iconBtn('edit', 'Umbenennen', `data-action="rename-list" data-id="${p.id}"`)}</div>
  <p class="meta-line">${pr.done} von ${pr.total} erledigt</p>
  ${pr.total ? `<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="${pr.total}" aria-valuenow="${pr.done}"><span style="width:${(pr.done / pr.total) * 100}%"></span></div>` : ''}
  <form class="search" data-form="add-step" data-list="${p.id}">
    <input name="title" autocomplete="off" aria-label="Neuer Schritt" placeholder="Nächster Schritt" required>
    <input name="dueDate" type="date" aria-label="Fällig">
    <button class="iconbtn" type="submit" aria-label="Dazu" title="Dazu">${icon('plus')}</button></form>
  <section class="section">${open.map((i) => taskRow(state, i)).join('') || `<p class="empty">${esc(MSG.emptyList)}</p>`}</section>
  ${done.length ? doneBlock(p.id, done.map((i) => taskRow(state, i))) : ''}
  <div class="actions-row"><button class="btn" type="button" data-action="archive-project" data-id="${p.id}">${p.archived ? 'Wieder öffnen' : 'Abschließen'}</button>
    <button class="btn quiet" type="button" data-action="delete" data-collection="lists" data-id="${p.id}" data-confirm="1">Projekt löschen</button></div>`;
}

// ---- Notizen -------------------------------------------------------------------

function renderNotes(state) {
  const notes = alive(state.data.notes).sort((a, b) => b.pinned - a.pinned || b.changedAt - a.changedAt);
  const rows = notes.map((n) => (state.editing === n.id ? noteForm(state, n)
    : `<button type="button" class="item" data-action="edit" data-id="${n.id}"><span class="t"><b>${esc(n.title || n.body.split('\n')[0] || 'Notiz')}</b>
      ${n.title && n.body ? `<span>${esc(n.body.split('\n')[0])}</span>` : ''}</span>${n.pinned && on(state, 'board') ? '<span class="tag">pinnwand</span>' : ''}</button>`)).join('');
  return `
  <h1 class="bigtitle">Notizen</h1>
  <details><summary>neue notiz</summary><div>${noteForm(state, null)}</div></details>
  <section class="section">${rows || emptyState('notes', MSG.noNotes)}</section>`;
}

function noteForm(state, n) {
  const v = n || { title: '', body: '', pinned: false };
  return `<form class="editor${n ? ' taskedit' : ''}" data-form="save-note" data-id="${n ? n.id : ''}">
    <label class="field"><span class="cap">titel</span><input name="title" value="${attr(v.title)}"></label>
    <label class="field"><span class="cap">text</span><textarea name="body" rows="${n ? 6 : 3}">${esc(v.body)}</textarea></label>
    ${on(state, 'board') ? `<label class="check inline"><input type="checkbox" name="pinned" ${v.pinned ? 'checked' : ''}><span class="t"><b>an die pinnwand</b></span></label>` : ''}
    <div class="actions"><button class="btn primary" type="submit">Speichern</button>
      ${n ? `<button class="btn" type="button" data-action="cancel-edit">Schließen</button><button class="btn" type="button" data-action="delete" data-collection="notes" data-id="${n.id}">Löschen</button>` : ''}</div></form>`;
}

// ---- Kontakte ------------------------------------------------------------------

function renderContacts(state) {
  const contacts = alive(state.data.contacts).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const soon = upcomingBirthdays(contacts, state.today, 60);
  const byId = new Map(contacts.map((c) => [c.id, c]));
  const rows = contacts.map((c) => {
    if (state.editing === c.id) return contactForm(state, c);
    const b = nextBirthday(c, state.today);
    const sub = [c.birthday ? `geburtstag ${dayMonth(c.birthday)}${b && b.age !== null ? ` (wird ${b.age})` : ''}` : '', c.phone || ''].filter(Boolean).join(' · ');
    const open = state.contactOpen === c.id;
    const values = contactValues(c);
    const name = values.length
      ? `<button type="button" class="t open" data-action="contact-open" data-id="${c.id}" aria-expanded="${open}"><b>${esc(c.name)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</button>`
      : `<span class="t"><b>${esc(c.name)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</span>`;
    return `<div class="item">${name}
      ${c.phone ? `<a class="btn small" href="tel:${attr(c.phone.replace(/[^\d+]/g, ''))}">anrufen</a>` : ''}
      <button class="iconbtn" type="button" data-action="edit" data-id="${c.id}" aria-label="Ändern" title="Ändern">${icon('edit')}</button></div>
      ${open ? `<div class="values">${values.map((v) => `<div class="item"><a class="t" href="${attr(v.href)}"${v.external ? ' target="_blank" rel="noopener"' : ''}><span>${esc(v.label)}</span><b>${esc(v.text)}</b></a>
        ${iconBtn('copy', `${v.label} kopieren`, `data-action="copy" data-text="${attr(v.text)}"`)}</div>`).join('')}</div>` : ''}`;
  }).join('');
  return `
  <h1 class="bigtitle">Kontakte</h1>
  ${soon.length ? `<section class="section">${group('nächste geburtstage')}${soon.map((b) => birthdayLine(state, byId.get(b.contactId), b)).join('')}</section>` : ''}
  <details><summary>neuer kontakt</summary><div>${contactForm(state, null)}</div></details>
  <section class="section">${group('alle')}${rows || emptyState('contacts', MSG.noContacts)}</section>`;
}

/** Telefon, E-Mail und Adresse eines Kontakts zum Antippen (Idee aus Magpie). Leere Felder fehlen. */
function contactValues(c) {
  return [
    c.phone && { label: 'telefon', text: c.phone, href: `tel:${c.phone.replace(/[^\d+]/g, '')}` },
    c.email && { label: 'e-mail', text: c.email, href: `mailto:${c.email}` },
    c.address && { label: 'adresse', text: c.address, href: `https://maps.apple.com/?q=${encodeURIComponent(c.address.replace(/\s*\n\s*/g, ', '))}`, external: true },
  ].filter(Boolean);
}

function contactForm(state, c) {
  const v = c || { name: '', birthday: null, birthYear: null, phone: '', email: '', address: '', note: '' };
  return `<form class="editor${c ? ' taskedit' : ''}" data-form="save-contact" data-id="${c ? c.id : ''}">
    <label class="field"><span class="cap">name</span><input name="name" value="${attr(v.name)}" required></label>
    <div class="pair"><label class="field"><span class="cap">geburtstag (tt.mm.)</span><input name="birthday" inputmode="decimal" placeholder="24.12." value="${attr(v.birthday ? dayMonth(v.birthday) : '')}"></label>
      <label class="field"><span class="cap">jahr (optional)</span><input name="birthYear" type="number" min="1900" max="2200" value="${attr(v.birthYear || '')}"></label></div>
    <div class="pair"><label class="field"><span class="cap">telefon</span><input name="phone" type="tel" value="${attr(v.phone || '')}"></label>
      <label class="field"><span class="cap">e-mail</span><input name="email" type="email" value="${attr(v.email || '')}"></label></div>
    <label class="field"><span class="cap">adresse</span><textarea name="address" rows="2">${esc(v.address || '')}</textarea></label>
    <label class="field"><span class="cap">notiz</span><input name="note" value="${attr(v.note || '')}"></label>
    <div class="actions"><button class="btn primary" type="submit">Speichern</button>
      ${c ? `<button class="btn" type="button" data-action="cancel-edit">Schließen</button><button class="btn" type="button" data-action="delete" data-collection="contacts" data-id="${c.id}">Löschen</button>` : ''}</div></form>`;
}

// ---- Geschenkideen ---------------------------------------------------------------

function renderGifts(state) {
  const gifts = visibleGifts(state.data.gifts, state.session?.user.id || null);
  const groups = new Map();
  for (const g of gifts.sort((a, b) => GIFT_STATUSES.indexOf(a.status) - GIFT_STATUSES.indexOf(b.status) || b.changedAt - a.changedAt)) {
    const k = g.forName || 'ohne Person'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(g);
  }
  const names = [...new Set(alive(state.data.contacts).map((c) => c.name).filter(Boolean))];
  const list = [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0], 'de')).map(([k, gs]) => `<section class="section">${group(k)}
    ${gs.map((g) => `<div class="item"><span class="t"><b>${esc(g.title)}</b>${g.note || g.link ? `<span>${esc(g.note || '')}${g.link ? ` <a href="${attr(g.link)}" target="_blank" rel="noopener noreferrer">link</a>` : ''}</span>` : ''}</span>
      ${g.private ? '<span class="tag">nur ich</span>' : ''}
      <select class="mini status" aria-label="Stand" data-action="gift-status" data-id="${g.id}">${GIFT_STATUSES.map((st) => `<option value="${st}" ${st === g.status ? 'selected' : ''}>${esc(GIFT_STATUS[st])}</option>`).join('')}</select>
      ${iconBtn('close', 'Löschen', `data-action="delete" data-collection="gifts" data-id="${g.id}"`)}</div>`).join('')}</section>`).join('');
  return `
  <h1 class="bigtitle">Geschenke</h1>
  <details><summary>neue idee</summary><div>
  <form class="editor" data-form="add-gift">
    <div class="pair"><label class="field"><span class="cap">für</span><input name="forName" list="gift-names" autocomplete="off" required></label>
      <label class="field"><span class="cap">idee</span><input name="title" required></label></div>
    ${names.length ? `<datalist id="gift-names">${names.map((n) => `<option value="${attr(n)}">`).join('')}</datalist>` : ''}
    <label class="field"><span class="cap">link oder notiz</span><input name="extra" autocomplete="off"></label>
    <label class="check inline"><input type="checkbox" name="private" checked><span class="t"><b>nur für mich sichtbar</b></span></label>
    <div class="actions"><button class="btn primary" type="submit">Merken</button></div></form></div></details>
  ${list || emptyState('gifts', MSG.noGifts)}`;
}

// ---- Vorlagen ----------------------------------------------------------------------

function renderTemplates(state) {
  const t = state.data.lists.find((l) => l.id === state.templateId && !l.deleted && l.kind === 'template');
  if (!t) {
    return `<h1 class="bigtitle">Vorlagen</h1>${emptyState('projects', MSG.noTemplates)}
      <div class="actions-row"><button class="btn primary" type="button" data-action="new-list" data-kind="template">Neue Vorlage</button></div>`;
  }
  const items = itemsOf(state.data.items, t.id).sort((a, b) => a.sort - b.sort);
  const targets = alive(state.data.lists).filter((l) => !l.archived && ((l.kind === 'shopping' && on(state, 'shopping')) || (l.kind === 'tasks' && on(state, 'tasks'))));
  return `${listPicker(state, 'template', t.id)}
  <p class="meta-line">vorlage${sep}${items.length} einträge</p>
  <form class="search" data-form="add-template-item">
    <input name="text" autocomplete="off" aria-label="Hinzufügen" placeholder="Milch, 6 Eier, Brot" required>
    ${categorySelect()}
    <button class="iconbtn" type="submit" aria-label="Dazu" title="Dazu">${icon('plus')}</button></form>
  <section class="section">${items.map((i) => `<div class="item"><span class="t"><b>${i.quantity ? `<span class="fill">${esc(i.quantity)}</span> ` : ''}${esc(i.title)}</b><span>${esc(i.category ? CATEGORY[i.category] : '')}</span></span>
    ${iconBtn('close', 'Entfernen', `data-action="delete-item" data-id="${i.id}"`)}</div>`).join('') || `<p class="empty">${esc(MSG.emptyList)}</p>`}</section>
  ${targets.length && items.length ? `<label class="field inline-field"><span class="cap">übernehmen in</span>
    <select data-action="apply-template-from" data-template="${t.id}"><option value="">liste wählen …</option>${targets.map((l) => `<option value="${l.id}">${esc(l.name)}</option>`).join('')}</select></label>` : ''}
  <div class="actions-row"><button class="btn quiet" type="button" data-action="delete" data-collection="lists" data-id="${t.id}" data-confirm="1">Vorlage löschen</button></div>`;
}

// ---- Speicherort (Einrichtung und Mehr) ------------------------------------------------

/**
 * Auswahl des Speicherorts mit den passenden Feldern. Felder anderer Speicherorte sind ausgeblendet
 * und abgeschaltet, damit nur die gewählten abgeschickt werden.
 */
function storageFields(state, mode, setup = false) {
  const f = addressFields(mode, state.settings.serverUrl || state.defaultServer);
  const showIf = (modes) => (modes.split(' ').includes(mode) ? '' : 'hidden disabled');
  const radios = STORAGE_MODES.map((m) => `<label class="choice"><input type="radio" name="storage" value="${m}" data-action="pick-storage" ${m === mode ? 'checked' : ''}>
    <span class="t"><b>${esc(STORAGE[m][0])}</b><span>${esc(STORAGE[m][1])}</span></span></label>`).join('');
  return `<fieldset class="choices"><legend class="cap">wo sollen eure daten liegen?</legend>${radios}</fieldset>
  <fieldset class="fields" data-modes="tailscale" ${showIf('tailscale')}>
    <div class="pair"><label class="field"><span class="cap">gerätename</span><input name="host" autocomplete="off" autocapitalize="none" placeholder="hugin-munin" value="${attr(mode === 'tailscale' ? f.host : '')}" required></label>
      <label class="field"><span class="cap">tailnet</span><input name="tailnet" autocomplete="off" autocapitalize="none" placeholder="tail1234.ts.net" value="${attr(f.tailnet)}"></label></div>
    <p class="empty small">Zeigt die Mac-App im Rabenmenü, z. B. hugin-munin.tail1234.ts.net.</p></fieldset>
  <fieldset class="fields" data-modes="domain" ${showIf('domain')}>
    <label class="field"><span class="cap">adresse</span><input name="url" type="url" autocomplete="off" autocapitalize="none" placeholder="https://planer.example.de" value="${attr(mode === 'domain' ? f.url : '')}" required></label>
    <p class="empty small">Nur mit https. Der Server ist dann aus dem Internet erreichbar: starkes Passwort und nach dem Anlegen eurer Konten die Registrierung sperren (siehe Anleitung Mac-App).</p></fieldset>
  <fieldset class="fields" data-modes="tailscale domain" ${showIf('tailscale domain')}>
    <label class="field"><span class="cap">e-mail</span><input name="email" type="email" autocomplete="username" required></label>
    <label class="field"><span class="cap">passwort</span><input name="password" type="password" autocomplete="current-password" minlength="8" required></label>
    <label class="field"><span class="cap">dein name (nur bei neuem konto)</span><input name="name" autocomplete="nickname"></label>
    ${setup ? '' : accountButtons}</fieldset>`;
}

const accountButtons = `<div class="actions"><button class="btn primary" type="submit" name="mode" value="login">Anmelden</button>
  <button class="btn" type="submit" name="mode" value="register">Neues Konto</button></div>`;

/** Ohne gemeinsamen Haushalt bringen diese Module wenig: dazuschreiben. */
const PAIR_MODULES = ['chores', 'expenses'];

function moduleChecks(state, form) {
  const alone = !state.session?.household;
  return MODULES.map((m) => `<label class="choice"><input type="checkbox" name="modules" value="${m}" ${form ? '' : 'data-action="toggle-module"'} ${on(state, m) ? 'checked' : ''}>
    <span class="t"><b>${esc(MODULE[m][0])}</b><span>${esc(MODULE[m][1])}${alone && PAIR_MODULES.includes(m) ? ` <em class="needs">${esc(MSG.needsPartner)}</em>` : ''}</span></span></label>`).join('');
}

// ---- Einrichtung -----------------------------------------------------------------------

function renderSetup(state) {
  const mode = state.setupMode;
  return `<div class="app setup">
  <header class="apphead"><div class="wrap"><h1>${mini('kopf')}${esc(APP_NAME)}</h1><span class="sync cap">einrichtung</span></div></header>
  <main class="wrap" id="main">${flashNote(state)}
    <h1 class="bigtitle">Willkommen</h1>
    <p class="meta-line">zwei fragen, dann geht's los.</p>
    <form class="editor" data-form="setup">
      ${storageFields(state, mode, true)}
      <fieldset class="choices"><legend class="cap">was braucht ihr? (später unter „mehr“ änderbar)</legend>${moduleChecks(state, true)}</fieldset>
      <fieldset class="fields" data-modes="local" ${mode === 'local' ? '' : 'hidden disabled'}>
        <div class="actions"><button class="btn primary" type="submit" name="mode" value="local">Los geht's</button></div></fieldset>
      <fieldset class="fields" data-modes="tailscale domain" ${mode === 'local' ? 'hidden disabled' : ''}>${accountButtons}</fieldset>
    </form>
  </main></div>`;
}

// ---- Mehr --------------------------------------------------------------------

const infoRow = (label, value) => `<div class="item"><span class="t"><span>${esc(label)}</span><b>${value}</b></span></div>`;

/** Eingeklappte Einstellung mit einer Zeile, die sagt, wie es gerade steht. */
const setting = (key, title, summary, body, open = false) => `<details class="setting" data-key="${key}"${open ? ' open' : ''}>
  <summary><span>${esc(title)}</span><span class="sum">${esc(summary)}</span></summary><div>${body}</div></details>`;

function renderMore(state) {
  const s = state.session;
  const extra = tabLayout(state.settings.modules).more;
  const account = s
    ? `${infoRow('speicherort', esc(STORAGE[state.settings.storage][0]))}
       ${infoRow('server', `<code class="invite">${esc(s.serverUrl)}</code>`)}
       ${infoRow('angemeldet als', esc(s.user.name || s.user.email))}
       ${infoRow('haushalt', esc(s.household?.name || '–'))}
       ${s.household?.inviteCode ? `<div class="item"><span class="t"><span>einladungscode für deinen partner</span><b><code class="invite">${esc(s.household.inviteCode)}</code></b></span>
         <button class="btn small" type="button" data-action="copy-code">Kopieren</button></div>` : ''}
       ${infoRow('mitglieder', state.members.map((m) => `${who(state, m.id)}${esc(m.name || '–')}`).join('<span class="sep">·</span>') || '–')}
       ${!s.household ? householdForms() : `<details><summary>anderem haushalt beitreten</summary><div>${joinForm()}</div></details>`}
       <div class="actions-row"><button class="btn" type="button" data-action="sync-now">Jetzt abgleichen</button>
          <button class="btn quiet" type="button" data-action="logout">Abmelden / Speicherort wechseln</button></div>`
    : `<form class="editor" data-form="login">${storageFields(state, state.setupMode)}
       <div data-modes="local" class="fields" ${state.setupMode === 'local' ? '' : 'hidden'}><p class="empty">Alles bleibt auf diesem Gerät. Zum Teilen mit dem Partner meldet ihr euch beide am selben Server an.</p></div></form>`;
  const where = s
    ? [STORAGE[state.settings.storage][0], s.household ? (state.members.length === 1 ? '1 person' : `${state.members.length} personen`) : 'noch kein haushalt'].join(' · ')
    : STORAGE.local[0];
  const n = state.settings.modules.length;
  const push = !s ? 'nur mit server' : state.push === 'on' ? 'an' : state.push === 'off' ? 'aus' : '';
  const backup = state.lastExport ? `zuletzt ${dayLabel(state.lastExport, state.today)}` : 'noch nie';
  // Aufgeklappt, wenn dort gerade etwas zu tun ist: Server gewählt, aber noch nicht angemeldet; angemeldet ohne Haushalt.
  const storageOpen = state.openStorage || (!s && state.setupMode !== 'local') || (s && !s.household);
  return `
  <h1 class="bigtitle">Mehr</h1>
  ${extra.length ? `<section class="section">${group('bereiche')}${extra.map((m) => `<button type="button" class="item" data-action="tab" data-tab="${m}">
    <span class="ico">${icon(m)}</span><span class="t"><b>${esc(TABS[m])}</b></span>${icon('next')}</button>`).join('')}</section>` : ''}
  <section class="section settings">${group('einstellungen')}
  ${setting('storage', 'speicherort und teilen', where, account, storageOpen)}
  ${setting('modules', 'module', `${n} von ${MODULES.length} an`, `<p class="empty">Was ausgeschaltet ist, verschwindet überall. Die Einträge bleiben gespeichert.</p>
    <div class="choices">${moduleChecks(state, false)}</div>`)}
  ${setting('push', 'erinnerungen', push, pushSection(state))}
  ${setting('theme', 'darstellung', THEME[state.settings.theme] || '', `<label class="field"><span class="cap">farbschema</span><select data-action="theme">${Object.entries(THEME).map(([k, v]) => `<option value="${k}" ${k === state.settings.theme ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>`)}
  ${trashSetting(state)}
  ${setting('backup', 'sicherung', backup, `<p class="empty">Alle Einträge als Datei sichern oder aus einer Sicherung zurückholen.
      ${s ? esc(MSG.backupServer) : ''}</p>
    <div class="actions-row"><button class="btn" type="button" data-action="export">Sicherung speichern</button>
      <label class="btn">Sicherung laden<input type="file" accept="application/json,.json" data-action="import" hidden></label></div>`)}
  </section>`;
}

/** Papierkorb: Gelöschtes der letzten 30 Tage, einzeln wiederherstellen. */
function trashSetting(state) {
  const rows = trash(state.data, state.nowMs, state.session?.user.id || null);
  const day = (ms) => { const d = new Date(ms); return dayLabel(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, state.today); };
  const body = rows.length
    ? `<p class="empty">${esc(MSG.trashHint(TRASH_DAYS))}</p>${rows.map((r) => `<div class="item"><span class="t"><b>${esc(r.title)}</b><span>${esc(AREA[r.area] || '')}${sep}gelöscht ${esc(day(r.deletedAt))}</span></span>
      <button class="btn small" type="button" data-action="restore" data-collection="${r.collection}" data-id="${r.id}">Wiederherstellen</button></div>`).join('')}`
    : `<p class="empty">${esc(MSG.trashEmpty(TRASH_DAYS))}</p>`;
  return setting('trash', 'papierkorb', rows.length ? `${rows.length} ${rows.length === 1 ? 'eintrag' : 'einträge'}` : 'leer', body);
}

/** Erinnerungen ein- und ausschalten, je Gerät. state.push: unsupported | no-server | off | on | denied */
function pushSection(state) {
  const p = state.push;
  if (!state.session) return `<p class="empty">${esc(MSG.pushLocal)}</p>`;
  const text = { unsupported: MSG.pushUnsupported, 'no-server': MSG.pushNoServer, denied: MSG.pushDenied, on: MSG.pushOn, off: MSG.pushOff }[p] || '';
  const buttons = p === 'on'
    ? '<button class="btn" type="button" data-action="push-test">Test senden</button><button class="btn quiet" type="button" data-action="push-off">Ausschalten</button>'
    : p === 'off' ? '<button class="btn primary" type="button" data-action="push-on">Einschalten</button>' : '';
  return `<p class="empty">${esc(MSG.pushHint)} ${esc(text)}</p>${buttons ? `<div class="actions-row">${buttons}</div>` : ''}`;
}

// ---- Suche ---------------------------------------------------------------------

/** Daten der eingeschalteten Module, für die Suche. */
function searchable(state) {
  const d = state.data;
  const kinds = new Set([on(state, 'shopping') && 'shopping', on(state, 'tasks') && 'tasks', on(state, 'projects') && 'project'].filter(Boolean));
  const off = (m, list) => (on(state, m) ? list : []);
  return {
    lists: d.lists.filter((l) => kinds.has(l.kind)), items: d.items, events: off('calendar', d.events), notes: off('notes', d.notes),
    contacts: off('contacts', d.contacts), gifts: off('gifts', visibleGifts(d.gifts, state.session?.user.id || null)),
    meals: off('meals', d.meals), expenses: off('expenses', d.expenses), chores: off('chores', d.chores),
  };
}

function renderSearch(state) {
  const q = state.query || '';
  const hits = search(searchable(state), q);
  const areas = [...new Set(hits.map((h) => h.area))];
  const sub = (h) => (/^\d{4}-\d{2}-\d{2}$/.test(h.sub) ? dayLabel(h.sub, state.today) : h.sub);
  const list = areas.map((a) => `<section class="section">${group(AREA[a])}${hits.filter((h) => h.area === a).map((h) => `<button type="button" class="item${h.done ? ' done' : ''}" data-action="open-result" data-area="${h.area}" data-id="${h.id}" data-list="${h.list || ''}">
    <span class="t"><b>${esc(h.title || '–')}</b>${h.sub ? `<span>${esc(sub(h))}</span>` : ''}</span>${icon('next')}</button>`).join('')}</section>`).join('');
  return `
  <h1 class="bigtitle">Suche</h1>
  <form class="search" data-form="search" role="search">
    <input name="q" type="search" autocomplete="off" aria-label="Suchen" placeholder="Was suchst du?" value="${attr(q)}" data-live="search" enterkeyhint="search">
  </form>
  ${q.trim().length < 2 ? `<p class="empty">${esc(MSG.searchHint)}</p>` : list || didYouMean(state, q)}`;
}

/** Suche ohne Treffer: bis zu drei ähnliche Namen, ein Tipp sucht danach. Sonst der Rabe. */
function didYouMean(state, q) {
  const near = closestNames(searchable(state), q);
  if (!near.length) return emptyState('search', MSG.noResults);
  return `<p class="empty">${esc(MSG.noResults)}</p><section class="section">${group('meintest du …?')}${near.map((h) => `<button type="button" class="item" data-action="search-for" data-text="${attr(h.title)}">
    <span class="t"><b>${esc(h.title)}</b><span>${esc(AREA[h.area])}</span></span>${icon('search')}</button>`).join('')}</section>`;
}

/** Liste als Text zum Teilen; Einkauf nach Bereich im Laden, Aufgaben nur die offenen. */
export function shareText(state, listId) {
  const list = state.data.lists.find((l) => l.id === listId);
  const items = itemsOf(state.data.items, listId);
  if (list.kind === 'shopping') {
    const g = groupShopping(items);
    return `${list.name}\n${g.open.map((grp) => `\n${CATEGORY[grp.category]}\n${grp.items.map((i) => `– ${i.quantity ? `${i.quantity} ` : ''}${i.title}`).join('\n')}`).join('\n')}`;
  }
  return `${list.name}\n\n${sortTasks(items).filter((i) => !i.done).map((i) => `– ${i.title}${i.dueDate ? ` (${dayLabel(i.dueDate, state.today)})` : ''}`).join('\n')}`;
}

function householdForms() {
  return `<form class="editor" data-form="create-household">
    <label class="field"><span class="cap">neuer haushalt</span><input name="name" value="Zuhause" required></label>
    <div class="actions"><button class="btn primary" type="submit">Haushalt anlegen</button></div></form>
    <p class="cap empty">oder</p>${joinForm()}`;
}

function joinForm() {
  return `<form class="editor" data-form="join">
    <label class="field"><span class="cap">einladungscode</span><input name="code" autocomplete="off" required minlength="12"></label>
    <div class="actions"><button class="btn" type="submit">Beitreten</button></div></form>`;
}
