// Area filiali: agenda degli appuntamenti (workitem Genesys Cloud) con login utente PKCE.

var BRANCH_CONFIG = {
  clientId: '12b1fb7d-6155-4964-aaae-47ee588316a9',
  loginBase: 'https://login.mypurecloud.ie',
  apiBase: 'https://api.mypurecloud.ie',
  workbinId: 'cdcf645e-4b59-4473-9797-cab8e254806c',
  worktypeId: '1585d66d-4bf3-4dd5-bb5f-76dc48487101',
  refreshSeconds: 30
};

var STATUSES = {
  '96526ff3-c185-41a8-9611-fc9d8a0968de': { label: 'Prenotato', css: 'status-booked', open: true },
  '9d7a8c34-43aa-4064-8ed4-4b9020e97be5': { label: 'Spostato', css: 'status-moved', open: true },
  'f85db891-f786-4056-93b6-7b309f34c973': { label: 'Cliente non presentato', css: 'status-noshow', open: true },
  '3acea959-9e10-4759-a69e-99e27500552d': { label: 'Concluso', css: 'status-done', open: false },
  '4d6ec54e-0888-4c31-9872-f226192a95f5': { label: 'Annullato', css: 'status-cancelled', open: false }
};
var STATUS_MOVED = '9d7a8c34-43aa-4064-8ed4-4b9020e97be5';
var STATUS_CANCELLED = '4d6ec54e-0888-4c31-9872-f226192a95f5';

var BRANCHES = ['Buenos Aires', 'Torino', 'Monza', 'Sempione'];
// Same opening hours as the assistant (worker /banca/orari): weekdays, 9-12 and 14-16, Italian holidays excluded.
var SLOT_HOURS = [9, 10, 11, 12, 14, 15, 16];
var GRID_HOURS = [9, 10, 11, 12, 13, 14, 15, 16];
var FIXED_HOLIDAYS = ['01-01', '01-06', '04-25', '05-01', '06-02', '08-15', '11-01', '12-08', '12-25', '12-26'];
var WEEKDAYS = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
var MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto',
  'settembre', 'ottobre', 'novembre', 'dicembre'];
var WEEKDAY_LABEL = /(lunedì|martedì|mercoledì|giovedì|venerdì|sabato|domenica) .*$/;

var TOKEN_KEY = 'gb-branch-token';
var VERIFIER_KEY = 'gb-branch-verifier';
var STATE_KEY = 'gb-branch-state';

var state = {
  token: null,
  weekStart: null,
  branch: 'Tutte',
  showCancelled: false,
  items: [],
  versions: {},
  selected: null,
  dragId: null,
  timer: null
};

if (!matchMedia('(prefers-reduced-motion: reduce)').matches) document.documentElement.classList.add('motion');

/* ---------- Dates (Europe/Rome) ---------- */

function romeParts(date) {
  var parts = {};
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short'
  }).formatToParts(date).forEach(function (p) { parts[p.type] = p.value; });
  return { year: +parts.year, month: +parts.month, day: +parts.day, hour: +parts.hour, minute: +parts.minute };
}

function romeToDate(year, month, day, hour) {
  var guess = Date.UTC(year, month - 1, day, hour);
  var seen = romeParts(new Date(guess));
  var offsetHours = (Date.UTC(seen.year, seen.month - 1, seen.day, seen.hour) - guess) / 3600000;
  return new Date(guess - offsetHours * 3600000);
}

function dayKey(y, m, d) { return y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0'); }

function addDays(day, n) {
  var date = new Date(Date.UTC(day.year, day.month - 1, day.day + n));
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

function weekdayOf(day) { return new Date(Date.UTC(day.year, day.month - 1, day.day)).getUTCDay(); }

function easterMonday(year) {
  var a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4;
  var f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  var i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  var month = Math.floor((h + l - 7 * m + 114) / 31), dayOfMonth = ((h + l - 7 * m + 114) % 31) + 1;
  return addDays({ year: year, month: month, day: dayOfMonth }, 1);
}

function isBusinessDay(day) {
  var wd = weekdayOf(day);
  if (wd === 0 || wd === 6) return false;
  var mmdd = String(day.month).padStart(2, '0') + '-' + String(day.day).padStart(2, '0');
  if (FIXED_HOLIDAYS.indexOf(mmdd) >= 0) return false;
  var em = easterMonday(day.year);
  return !(em.month === day.month && em.day === day.day);
}

function slotLabel(date) {
  var p = romeParts(date);
  var wd = weekdayOf(p);
  return WEEKDAYS[wd] + ' ' + p.day + ' ' + MONTHS[p.month - 1] + ' ' + p.year + ', ore ' + p.hour + ':' + String(p.minute).padStart(2, '0');
}

function mondayOf(day) {
  var wd = weekdayOf(day);
  return addDays(day, wd === 0 ? -6 : 1 - wd);
}

function defaultWeek() {
  var today = romeParts(new Date());
  var wd = weekdayOf(today);
  var monday = mondayOf(today);
  return wd === 6 || wd === 0 ? addDays(monday, 7) : monday;
}

/* ---------- Auth (PKCE) ---------- */

function base64Url(bytes) {
  return btoa(String.fromCharCode.apply(null, new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomString(length) {
  var bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return base64Url(bytes).slice(0, length);
}

function redirectUri() { return location.origin + location.pathname; }

async function signIn() {
  var verifier = randomString(64);
  var challenge = base64Url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  var nonce = randomString(24);
  sessionStorage.setItem(VERIFIER_KEY, verifier);
  sessionStorage.setItem(STATE_KEY, nonce);
  var params = new URLSearchParams({
    response_type: 'code', client_id: BRANCH_CONFIG.clientId, redirect_uri: redirectUri(),
    code_challenge: challenge, code_challenge_method: 'S256', state: nonce
  });
  location.assign(BRANCH_CONFIG.loginBase + '/oauth/authorize?' + params.toString());
}

async function completeSignIn(code, returnedState) {
  var verifier = sessionStorage.getItem(VERIFIER_KEY);
  var expected = sessionStorage.getItem(STATE_KEY);
  sessionStorage.removeItem(VERIFIER_KEY);
  sessionStorage.removeItem(STATE_KEY);
  history.replaceState(null, '', location.pathname);
  if (!verifier || returnedState !== expected) throw new Error('Accesso non valido, riprova.');
  var response = await fetch(BRANCH_CONFIG.loginBase + '/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code', code: code, redirect_uri: redirectUri(),
      client_id: BRANCH_CONFIG.clientId, code_verifier: verifier
    })
  });
  var data = await response.json().catch(function () { return {}; });
  if (!response.ok || !data.access_token) throw new Error('Accesso non riuscito (' + (data.error_description || data.error || response.status) + ').');
  var token = { value: data.access_token, expires: Date.now() + (data.expires_in || 3600) * 1000 - 60000 };
  sessionStorage.setItem(TOKEN_KEY, JSON.stringify(token));
  return token;
}

function storedToken() {
  try {
    var token = JSON.parse(sessionStorage.getItem(TOKEN_KEY));
    return token && token.expires > Date.now() ? token : null;
  } catch (e) { return null; }
}

function signOut() {
  sessionStorage.removeItem(TOKEN_KEY);
  location.replace(location.pathname);
}

async function api(method, path, body) {
  var response = await fetch(BRANCH_CONFIG.apiBase + path, {
    method: method,
    headers: { 'Authorization': 'Bearer ' + state.token.value, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
  if (response.status === 401) { sessionStorage.removeItem(TOKEN_KEY); showGate('Sessione scaduta: accedi di nuovo.'); throw new Error('401'); }
  var text = await response.text();
  var data = text ? JSON.parse(text) : {};
  if (!response.ok) {
    var message = response.status === 403
      ? 'Il tuo utente non ha i permessi sui workitem (Task Management).'
      : (data.message || 'Errore ' + response.status);
    throw new Error(message);
  }
  return data;
}

/* ---------- Data ---------- */

async function loadItems() {
  var items = [];
  var after = null;
  do {
    var body = {
      filters: [
        { name: 'workbinId', type: 'String', operator: 'EQ', values: [BRANCH_CONFIG.workbinId] },
        { name: 'typeId', type: 'String', operator: 'EQ', values: [BRANCH_CONFIG.worktypeId] }
      ],
      sort: { name: 'dateDue', ascending: true },
      pageSize: 200
    };
    if (after) body.after = after;
    var page = await api('POST', '/api/v2/taskmanagement/workitems/query', body);
    items = items.concat(page.entities || []);
    after = page.after;
  } while (after);
  return items
    .map(function (item) {
      var cf = item.customFields || {};
      var when = cf.appuntamento_datetime || item.dateDue;
      return when ? { raw: item, id: item.id, when: new Date(when), fields: cf, status: (item.status || {}).id } : null;
    })
    .filter(Boolean);
}

function branchShort(item) {
  var name = item.fields.filiale_text || '';
  for (var i = 0; i < BRANCHES.length; i++) if (name.indexOf(BRANCHES[i]) >= 0) return BRANCHES[i];
  return name.replace('Filiale ', '');
}

function statusOf(item) { return STATUSES[item.status] || { label: 'Aperto', css: 'status-booked', open: true }; }

async function refresh(quiet) {
  var sync = document.querySelector('.agenda-sync');
  try {
    var items = await loadItems();
    var changed = {};
    if (quiet) {
      items.forEach(function (item) {
        var previous = state.versions[item.id];
        if (previous && previous !== item.raw.dateModified) changed[item.id] = true;
      });
    }
    state.versions = {};
    items.forEach(function (item) { state.versions[item.id] = item.raw.dateModified; });
    state.items = items;
    render(changed);
    sync.classList.remove('is-error');
    var now = romeParts(new Date());
    document.querySelector('[data-sync-label]').textContent =
      'Aggiornato alle ' + now.hour + ':' + String(now.minute).padStart(2, '0') + ' · ' + items.filter(function (i) { return i.status !== STATUS_CANCELLED; }).length + ' appuntamenti attivi';
  } catch (error) {
    if (error.message === '401') return;
    sync.classList.add('is-error');
    document.querySelector('[data-sync-label]').textContent = error.message;
  }
}

/* ---------- Rendering ---------- */

function el(tag, className, text) {
  var node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function formatEuro(value, decimals) {
  if (value == null || value === '') return '–';
  var parts = Number(value).toFixed(decimals).split('.');
  return parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (parts[1] ? ',' + parts[1] : '') + ' €';
}

function timeLabel(date) {
  var p = romeParts(date);
  return p.hour + ':' + String(p.minute).padStart(2, '0');
}

function renderFilter() {
  var box = document.querySelector('[data-branch-filter]');
  box.innerHTML = '';
  ['Tutte'].concat(BRANCHES).forEach(function (name) {
    var button = el('button', null, name);
    button.type = 'button';
    button.setAttribute('aria-pressed', String(state.branch === name));
    button.addEventListener('click', function () { state.branch = name; renderFilter(); render({}); });
    box.appendChild(button);
  });
}

function render(changed) {
  var grid = document.querySelector('[data-grid]');
  grid.innerHTML = '';
  var days = [0, 1, 2, 3, 4].map(function (n) { return addDays(state.weekStart, n); });
  var friday = days[4];
  var sameMonth = state.weekStart.month === friday.month;
  document.querySelector('[data-week-label]').textContent =
    state.weekStart.day + (sameMonth ? '' : ' ' + MONTHS[state.weekStart.month - 1]) + ' – ' +
    friday.day + ' ' + MONTHS[friday.month - 1] + ' ' + friday.year;

  var today = romeParts(new Date());
  var todayKey = dayKey(today.year, today.month, today.day);
  var now = Date.now();

  grid.appendChild(el('div', 'grid-corner'));
  days.forEach(function (day) {
    var head = el('div', 'grid-day');
    if (dayKey(day.year, day.month, day.day) === todayKey) head.classList.add('is-today');
    if (!isBusinessDay(day)) head.classList.add('is-closed');
    head.appendChild(document.createTextNode(WEEKDAYS[weekdayOf(day)] + (isBusinessDay(day) ? '' : ' · chiuso')));
    head.appendChild(el('strong', null, day.day + ' ' + MONTHS[day.month - 1].slice(0, 3)));
    grid.appendChild(head);
  });

  var byCell = {};
  state.items.forEach(function (item) {
    if (state.branch !== 'Tutte' && branchShort(item) !== state.branch) return;
    if (item.status === STATUS_CANCELLED && !state.showCancelled) return;
    var p = romeParts(item.when);
    var hour = Math.min(Math.max(p.hour, GRID_HOURS[0]), GRID_HOURS[GRID_HOURS.length - 1]);
    var key = dayKey(p.year, p.month, p.day) + '|' + hour;
    (byCell[key] = byCell[key] || []).push(item);
  });

  GRID_HOURS.forEach(function (hour, rowIndex) {
    var lunch = SLOT_HOURS.indexOf(hour) < 0;
    var last = rowIndex === GRID_HOURS.length - 1;
    var hourCell = el('div', 'grid-hour' + (lunch ? ' is-lunch' : '') + (last ? ' grid-row-last' : ''), lunch ? '' : hour + ':00');
    grid.appendChild(hourCell);
    days.forEach(function (day) {
      var cell = el('div', 'grid-cell' + (last ? ' grid-row-last' : ''));
      var start = romeToDate(day.year, day.month, day.day, hour);
      var bookable = !lunch && isBusinessDay(day) && start.getTime() > now;
      if (lunch) cell.classList.add('is-lunch');
      if (!isBusinessDay(day) || lunch) cell.classList.add('is-closed');
      else if (start.getTime() <= now) cell.classList.add('is-past');
      if (bookable) wireDrop(cell, start);
      (byCell[dayKey(day.year, day.month, day.day) + '|' + hour] || []).forEach(function (item) {
        cell.appendChild(renderAppointment(item, changed[item.id]));
      });
      grid.appendChild(cell);
    });
  });
}

function renderAppointment(item, changed) {
  var status = statusOf(item);
  var card = el('button', 'appt ' + status.css + (changed ? ' is-changed' : ''));
  card.type = 'button';
  card.dataset.id = item.id;
  card.appendChild(el('span', 'appt-time', timeLabel(item.when) + ' · ' + status.label));
  card.appendChild(el('span', 'appt-name', item.fields.cliente_text || item.raw.name));
  card.appendChild(el('span', 'appt-meta', branchShort(item) + ' · ' + formatEuro(item.fields.importo_mutuo_number, 0)));
  card.setAttribute('aria-label', (item.fields.cliente_text || item.raw.name) + ', ' + slotLabel(item.when) + ', ' + status.label);
  card.addEventListener('click', function () { openDetail(item); });
  if (status.open) {
    card.draggable = true;
    card.addEventListener('dragstart', function (event) {
      state.dragId = item.id;
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', item.id);
      requestAnimationFrame(function () { card.classList.add('is-dragging'); });
    });
    card.addEventListener('dragend', function () { state.dragId = null; card.classList.remove('is-dragging'); });
  }
  return card;
}

function wireDrop(cell, start) {
  cell.addEventListener('dragover', function (event) {
    if (!state.dragId) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    cell.classList.add('is-drop');
  });
  cell.addEventListener('dragleave', function () { cell.classList.remove('is-drop'); });
  cell.addEventListener('drop', function (event) {
    event.preventDefault();
    cell.classList.remove('is-drop');
    var item = state.items.find(function (i) { return i.id === state.dragId; });
    state.dragId = null;
    if (!item || item.when.getTime() === start.getTime()) return;
    openDetail(item, start);
  });
}

/* ---------- Detail, move, cancel ---------- */

function bookableSlots(from) {
  var slots = [];
  var start = romeParts(new Date());
  for (var n = 0; n < 30 && slots.length < 15; n++) {
    var day = addDays(start, n);
    if (!isBusinessDay(day)) continue;
    var hours = SLOT_HOURS.filter(function (h) { return romeToDate(day.year, day.month, day.day, h).getTime() > Date.now(); });
    if (hours.length) slots.push({ day: day, hours: hours });
  }
  if (from) {
    var p = romeParts(from);
    var exists = slots.some(function (s) { return s.day.year === p.year && s.day.month === p.month && s.day.day === p.day; });
    if (!exists) slots.push({ day: { year: p.year, month: p.month, day: p.day }, hours: SLOT_HOURS.slice() });
  }
  return slots;
}

function fillMoveForm(target) {
  var daySelect = document.querySelector('[data-move-day]');
  var hourSelect = document.querySelector('[data-move-hour]');
  var slots = bookableSlots(target);
  daySelect.innerHTML = '';
  slots.forEach(function (slot, index) {
    var option = el('option', null, WEEKDAYS[weekdayOf(slot.day)] + ' ' + slot.day.day + ' ' + MONTHS[slot.day.month - 1]);
    option.value = String(index);
    daySelect.appendChild(option);
  });
  function fillHours(selectedHour) {
    var slot = slots[+daySelect.value];
    hourSelect.innerHTML = '';
    slot.hours.forEach(function (h) {
      var option = el('option', null, h + ':00');
      option.value = String(h);
      hourSelect.appendChild(option);
    });
    if (selectedHour != null && slot.hours.indexOf(selectedHour) >= 0) hourSelect.value = String(selectedHour);
  }
  daySelect.onchange = function () { fillHours(); };
  if (target) {
    var p = romeParts(target);
    var index = slots.findIndex(function (s) { return s.day.year === p.year && s.day.month === p.month && s.day.day === p.day; });
    daySelect.value = String(Math.max(index, 0));
    fillHours(p.hour);
  } else {
    fillHours();
  }
  return function selected() {
    var slot = slots[+daySelect.value];
    return romeToDate(slot.day.year, slot.day.month, slot.day.day, +hourSelect.value);
  };
}

function openDetail(item, moveTarget) {
  state.selected = item;
  var status = statusOf(item);
  var f = item.fields;
  var modal = document.querySelector('[data-detail]');
  var card = modal.querySelector('.detail-card');
  card.className = 'modal-card detail-card ' + status.css;
  modal.querySelector('[data-detail-status]').textContent = status.label;
  modal.querySelector('[data-detail-title]').textContent = f.cliente_text || item.raw.name;
  var when = slotLabel(item.when);
  modal.querySelector('[data-detail-when]').textContent = when.charAt(0).toUpperCase() + when.slice(1) + ' · ' + (f.filiale_text || '');

  var rows = [
    ['Indirizzo', f.indirizzo_filiale_text],
    ['Telefono', f.telefono_cliente_text],
    ['Email', f.email_cliente_text],
    ['Mutuo', f.tipologia_mutuo_text],
    ['Importo', formatEuro(f.importo_mutuo_number, 0)],
    ['Valore immobile', formatEuro(f.valore_immobile_number, 0)],
    ['Durata', f.durata_anni_integer ? f.durata_anni_integer + ' anni' : null],
    ['Tasso', [f.tipo_tasso_text, f.tan_number != null ? 'TAN ' + String(f.tan_number).replace('.', ',') + '%' : null].filter(Boolean).join(' · ')],
    ['Rata', formatEuro(f.rata_number, 2)],
    ['Condizioni', f.sconto_longtext],
    ['Spostamenti', String(f.numero_spostamenti_integer || 0)]
  ];
  var list = modal.querySelector('[data-detail-list]');
  list.innerHTML = '';
  rows.forEach(function (row) {
    if (!row[1]) return;
    list.appendChild(el('dt', null, row[0]));
    list.appendChild(el('dd', null, row[1]));
  });

  var moveForm = modal.querySelector('[data-move-form]');
  var actions = modal.querySelector('[data-detail-actions]');
  var confirm = modal.querySelector('[data-confirm-actions]');
  var error = modal.querySelector('[data-detail-error]');
  error.hidden = true;
  moveForm.hidden = true;
  confirm.hidden = true;
  actions.hidden = !status.open;
  modal.hidden = false;

  var selected = null;
  function askMove() {
    selected = fillMoveForm(moveTarget || null);
    moveForm.hidden = false;
    actions.hidden = true;
    confirm.hidden = false;
    var yes = confirm.querySelector('[data-confirm-yes]');
    yes.textContent = 'Conferma spostamento';
    yes.onclick = function () { save(yes, function () { return moveAppointment(item, selected()); }); };
  }
  function askCancel() {
    actions.hidden = true;
    confirm.hidden = false;
    var yes = confirm.querySelector('[data-confirm-yes]');
    yes.textContent = 'Sì, annulla l\'appuntamento';
    yes.onclick = function () { save(yes, function () { return cancelAppointment(item); }); };
  }
  modal.querySelector('[data-action-move]').onclick = function () { moveTarget = null; askMove(); };
  modal.querySelector('[data-action-cancel]').onclick = askCancel;
  confirm.querySelector('[data-confirm-no]').onclick = function () {
    if (moveTarget) { closeDetail(); return; }
    moveForm.hidden = true;
    confirm.hidden = true;
    actions.hidden = false;
  };
  if (moveTarget && status.open) askMove();

  async function save(button, run) {
    error.hidden = true;
    button.disabled = true;
    try {
      var message = await run();
      closeDetail();
      toast(message);
      await refresh(false);
    } catch (e) {
      if (e.message === '401') return;
      error.textContent = e.message;
      error.hidden = false;
    } finally {
      button.disabled = false;
    }
  }
}

function closeDetail() {
  document.querySelector('[data-detail]').hidden = true;
  state.selected = null;
}

async function moveAppointment(item, date) {
  if (date.getTime() === item.when.getTime()) throw new Error('Scegli un orario diverso da quello attuale.');
  var iso = date.toISOString();
  var label = slotLabel(date);
  var description = (item.raw.description || '').replace(WEEKDAY_LABEL, label);
  await api('PATCH', '/api/v2/taskmanagement/workitems/' + item.id, {
    statusId: STATUS_MOVED,
    dateDue: iso,
    description: description,
    customFields: {
      appuntamento_datetime: iso,
      numero_spostamenti_integer: (item.fields.numero_spostamenti_integer || 0) + 1
    }
  });
  return 'Appuntamento spostato a ' + label + '. ' + (item.fields.cliente_text || 'Il cliente') + ' riceve email e notifica.';
}

async function cancelAppointment(item) {
  await api('PATCH', '/api/v2/taskmanagement/workitems/' + item.id, { statusId: STATUS_CANCELLED });
  return 'Appuntamento annullato. ' + (item.fields.cliente_text || 'Il cliente') + ' riceve email e notifica.';
}

var toastTimer = null;
function toast(message) {
  var node = document.querySelector('[data-toast]');
  node.textContent = message;
  node.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { node.hidden = true; }, 5000);
}

/* ---------- Start ---------- */

function showGate(message) {
  clearInterval(state.timer);
  document.querySelector('[data-gate]').hidden = false;
  document.querySelector('[data-agenda]').hidden = true;
  document.querySelector('[data-signed-in]').hidden = true;
  var error = document.querySelector('[data-gate-error]');
  error.hidden = !message;
  error.textContent = message || '';
}

async function startAgenda() {
  document.querySelector('[data-gate]').hidden = true;
  document.querySelector('[data-agenda]').hidden = false;
  document.querySelector('[data-signed-in]').hidden = false;
  state.weekStart = defaultWeek();
  renderFilter();
  render({});
  api('GET', '/api/v2/users/me').then(function (me) {
    document.querySelector('[data-user-name]').textContent = me.name || '';
  }).catch(function () {});
  await refresh(false);
  state.timer = setInterval(function () { if (!document.hidden) refresh(true); }, BRANCH_CONFIG.refreshSeconds * 1000);
}

document.addEventListener('DOMContentLoaded', async function () {
  document.querySelector('[data-sign-in]').addEventListener('click', signIn);
  document.querySelector('[data-sign-out]').addEventListener('click', signOut);
  document.querySelectorAll('[data-week]').forEach(function (button) {
    button.addEventListener('click', function () {
      var step = +button.dataset.week;
      state.weekStart = step === 0 ? defaultWeek() : addDays(state.weekStart, step * 7);
      render({});
    });
  });
  document.querySelector('[data-show-cancelled]').addEventListener('change', function (event) {
    state.showCancelled = event.target.checked;
    render({});
  });
  var modal = document.querySelector('[data-detail]');
  modal.querySelector('[data-close]').addEventListener('click', closeDetail);
  modal.addEventListener('click', function (event) { if (event.target === modal) closeDetail(); });
  document.addEventListener('keydown', function (event) { if (event.key === 'Escape' && !modal.hidden) closeDetail(); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden && state.token) refresh(true); });

  var params = new URLSearchParams(location.search);
  try {
    if (params.get('error')) {
      history.replaceState(null, '', location.pathname);
      throw new Error('Accesso non riuscito (' + (params.get('error_description') || params.get('error')) + ').');
    }
    state.token = params.get('code') ? await completeSignIn(params.get('code'), params.get('state')) : storedToken();
  } catch (error) {
    showGate(error.message);
    return;
  }
  if (state.token) startAgenda();
  else showGate();
});
