var GENESYS_CONFIG = {
  environment: 'prod-euw1',
  deploymentId: 'efdfda93-c778-46ce-a580-45acf21d4a33'
};

var DEMO_CUSTOMER = { id: '8e5fbca8-84d5-4561-927d-ead9b71d831c', firstName: 'Marco', lastName: 'Bianchi' };
var CUSTOMER_KEY = 'genesys-banca-customer';

// Set before the body renders: without this class every element stays visible and still.
var MOTION = !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
if (MOTION) document.documentElement.classList.add('motion');

(function loadMessenger() {
  if (!GENESYS_CONFIG.deploymentId) {
    window.Genesys = function () {};
    console.warn('Genesys Banca: deploymentId non impostato, Messenger disattivato.');
    return;
  }
  (function (g, e, n, es, ys) {
    g['_genesysJs'] = e;
    g[e] = g[e] || function () { (g[e].q = g[e].q || []).push(arguments) };
    g[e].t = 1 * new Date();
    g[e].c = es;
    ys = document.createElement('script'); ys.async = 1; ys.src = n; ys.charset = 'utf-8'; document.head.appendChild(ys);
  })(window, 'Genesys', 'https://apps.mypurecloud.ie/genesys-bootstrap/genesys.min.js', GENESYS_CONFIG);
})();

var CHAT_ATTRIBUTES_KEY = 'genesys-banca-chat';
var SIMULATIONS_KEY = 'genesys-banca-simulazioni';
var ABANDON_KEY = 'genesys-banca-abbandono';

// Kept per tab so a chat accepted on another page still carries the simulation to the consultant.
var chatAttributes = JSON.parse(sessionStorage.getItem(CHAT_ATTRIBUTES_KEY) || '{}');
var messengerReady = false;

function pushAttributes() {
  if (!messengerReady || !Object.keys(chatAttributes).length) return;
  Genesys('command', 'Database.set', { messaging: { customAttributes: chatAttributes } });
}

// Database.set merges keys, so cleared values are sent as '' to overwrite stale ones.
function setChatAttributes(values) {
  Object.keys(values).forEach(function (key) {
    chatAttributes[key] = values[key] === null || values[key] === undefined ? '' : String(values[key]);
  });
  sessionStorage.setItem(CHAT_ATTRIBUTES_KEY, JSON.stringify(chatAttributes));
  pushAttributes();
}

Genesys('subscribe', 'Database.ready', function () {
  messengerReady = true;
  pushAttributes();
});

// Messenger keeps routing every later chat of the session to the accepted offer's flow, which reads
// Chat_Origine to choose between the expert consent and the virtual assistant.
Genesys('subscribe', 'MessagingService.conversationDisconnected', function () {
  setChatAttributes({ Chat_Origine: null });
});
Genesys('subscribe', 'MessagingService.conversationReset', pushAttributes);

function recordJourneyEvent(eventName, attributes) {
  Genesys('command', 'Journey.record', { eventName: eventName, customAttributes: attributes });
}

// Back on the home page after simulating a mortgage: Predictive Engagement offers the expert chat.
function recordMortgageAbandon() {
  var simulations = JSON.parse(sessionStorage.getItem(SIMULATIONS_KEY) || '[]');
  if (!document.querySelector('[data-home]') || !simulations.length || sessionStorage.getItem(ABANDON_KEY)) return;
  sessionStorage.setItem(ABANDON_KEY, '1');
  setChatAttributes({ Chat_Origine: 'proattiva' });
  recordJourneyEvent('mutuo_abbandono', { numero_simulazioni: simulations.length });
}

// Fresh demo run: Messenger.clear also wipes the Predictive Engagement visitor and session,
// so the proactive offer can fire again. The Marco login is kept.
function resetDemo() {
  Object.keys(sessionStorage).forEach(function (key) {
    if (key.indexOf('genesys-banca-') === 0) sessionStorage.removeItem(key);
  });
  var reload = function () { location.replace(location.pathname); };
  var fallback = setTimeout(reload, 3000);
  Genesys('command', 'Messenger.clear', {},
    function () { clearTimeout(fallback); reload(); },
    function () { clearTimeout(fallback); reload(); });
}

function openChat() {
  Genesys('command', 'Messenger.open', {});
}

var TEASER_KEY = 'genesys-banca-teaser';
var LAUNCHER_ICON = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8z"/>' +
  '<path d="M19 15l.8 1.9 1.9.8-1.9.8L19 20.4l-.8-1.9-1.9-.8 1.9-.8z"/></svg>';

// The Messenger's own launcher is hidden (visibility OnDemand in the Genesys configuration): this one opens it.
function setUpChatLauncher() {
  var launcher = document.createElement('div');
  launcher.className = 'chat-launcher';
  launcher.innerHTML =
    '<div class="chat-teaser" hidden>' +
      '<button class="chat-teaser-close" type="button" aria-label="Chiudi">×</button>' +
      '<strong>Assistente Genesys Banca</strong><span data-teaser-text></span>' +
    '</div>' +
    '<button class="chat-launcher-btn" type="button" aria-label="Apri la chat con Genesys Banca">' +
      '<span class="chat-avatar">' + LAUNCHER_ICON + '</span>' +
      '<span class="chat-launcher-text">Parla con noi<small>Risposta immediata, 24 ore su 24</small></span>' +
    '</button>';
  document.body.appendChild(launcher);
  var teaser = launcher.querySelector('.chat-teaser');

  function hideTeaser() {
    teaser.hidden = true;
    sessionStorage.setItem(TEASER_KEY, '1');
  }
  function open() {
    hideTeaser();
    openChat();
  }
  launcher.querySelector('.chat-launcher-btn').addEventListener('click', open);
  teaser.addEventListener('click', open);
  launcher.querySelector('.chat-teaser-close').addEventListener('click', function (event) {
    event.stopPropagation();
    hideTeaser();
  });

  Genesys('subscribe', 'Messenger.opened', function () {
    launcher.hidden = true;
    hideTeaser();
  });
  Genesys('subscribe', 'Messenger.closed', function () { launcher.hidden = false; });

  // Never on top of the Predictive Engagement offer, which follows the mortgage simulations.
  setTimeout(function () {
    if (launcher.hidden || sessionStorage.getItem(TEASER_KEY) || sessionStorage.getItem(SIMULATIONS_KEY)) return;
    var customer = JSON.parse(localStorage.getItem(CUSTOMER_KEY) || 'null');
    launcher.querySelector('[data-teaser-text]').textContent =
      'Ciao' + (customer ? ' ' + customer.firstName : '') + ' 👋 Posso aiutarti con mutui, conti o appuntamenti?';
    teaser.hidden = false;
  }, 2500);
}

function renderAccount(customer) {
  document.querySelectorAll('[data-logged-out]').forEach(function (el) { el.hidden = !!customer; });
  document.querySelectorAll('[data-logged-in]').forEach(function (el) { el.hidden = !customer; });
  document.querySelectorAll('[data-customer-first-name]').forEach(function (el) {
    el.textContent = customer ? customer.firstName : '';
  });
}

function applyCustomer(customer) {
  renderAccount(customer);
  setChatAttributes({
    Customer_ID: customer ? customer.id || null : null,
    Customer_Name: customer ? customer.firstName + ' ' + customer.lastName : null
  });
}

// The browser Back button restores the home from the back/forward cache without a new DOMContentLoaded.
window.addEventListener('pageshow', function (event) {
  if (event.persisted) recordMortgageAbandon();
});

document.addEventListener('DOMContentLoaded', function () {
  var modal = document.querySelector('[data-login-modal]');
  applyCustomer(JSON.parse(localStorage.getItem(CUSTOMER_KEY) || 'null'));
  recordMortgageAbandon();

  document.querySelectorAll('[data-open-login]').forEach(function (button) {
    button.addEventListener('click', function () { if (modal) modal.hidden = false; });
  });
  if (modal) {
    document.querySelector('[data-close-login]').addEventListener('click', function () { modal.hidden = true; });
    modal.addEventListener('click', function (event) { if (event.target === modal) modal.hidden = true; });
    document.querySelector('[data-login]').addEventListener('click', function () {
      localStorage.setItem(CUSTOMER_KEY, JSON.stringify(DEMO_CUSTOMER));
      applyCustomer(DEMO_CUSTOMER);
      modal.hidden = true;
    });
  }
  document.querySelectorAll('[data-logout]').forEach(function (button) {
    button.addEventListener('click', function () {
      localStorage.removeItem(CUSTOMER_KEY);
      applyCustomer(null);
    });
  });
  document.querySelectorAll('[data-reset-demo]').forEach(function (button) {
    button.addEventListener('click', resetDemo);
  });
  document.querySelectorAll('[data-open-chat]').forEach(function (button) {
    button.addEventListener('click', openChat);
  });
  if (!document.body.classList.contains('pwa')) setUpChatLauncher();
});

/* Motion */

// Italian format with thousands dots even on four digits ("3.482,15"), which Intl it-IT leaves ungrouped.
function formatItalian(value, decimals) {
  var parts = Math.abs(value).toFixed(decimals).split('.');
  var integer = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (value < 0 ? '−' : '') + integer + (decimals ? ',' + parts[1] : '');
}

function tween(from, to, duration, render) {
  if (!MOTION || from === to) { render(to); return; }
  var start = null;
  function frame(now) {
    if (start === null) start = now;
    var t = Math.min((now - start) / duration, 1);
    render(from + (to - from) * (1 - Math.pow(1 - t, 3)));
    if (t < 1) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

// Rolls an element to a new value; the previous value is kept on the element.
function tweenNumber(el, to, format) {
  var from = el.dataset.value === undefined ? 0 : Number(el.dataset.value);
  el.dataset.value = to;
  tween(from, to, 600, function (v) { el.textContent = format(v); });
}

// Counts the first number of an element's leading text up from zero, keeping what surrounds it.
function countUp(el) {
  var node = el.firstChild;
  if (!node || node.nodeType !== 3) return;
  var match = node.nodeValue.match(/\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?/);
  if (!match) return;
  var before = node.nodeValue.slice(0, match.index);
  var after = node.nodeValue.slice(match.index + match[0].length);
  var decimals = (match[0].split(',')[1] || '').length;
  var target = Number(match[0].replace(/\./g, '').replace(',', '.'));
  tween(0, target, 1100, function (v) { node.nodeValue = before + formatItalian(v, decimals) + after; });
}

function splitHeroTitle() {
  document.querySelectorAll('.hero h1').forEach(function (title) {
    var index = 0;
    (function wrap(parent) {
      Array.prototype.slice.call(parent.childNodes).forEach(function (node) {
        if (node.nodeType === 1) { wrap(node); return; }
        if (node.nodeType !== 3) return;
        var fragment = document.createDocumentFragment();
        node.nodeValue.split(/(\s+)/).forEach(function (piece) {
          if (!piece) return;
          if (/^\s+$/.test(piece)) { fragment.appendChild(document.createTextNode(piece)); return; }
          var word = document.createElement('span');
          word.className = 'word';
          word.style.setProperty('--i', index++);
          word.textContent = piece;
          fragment.appendChild(word);
        });
        parent.replaceChild(fragment, node);
      });
    })(title);
  });
}

var REVEAL_SELECTOR = '.section .eyebrow, .section h2, .section .lead, .section .card, .feature-stats li, ' +
  '.assist-list li, .steps > li, .section .btn-primary';
var COUNT_SELECTOR = '.feature-stats strong, .type-rate strong, .app-balance strong';

function setUpReveal() {
  var targets = Array.prototype.filter.call(document.querySelectorAll(REVEAL_SELECTOR), function (el) {
    return !el.closest('.hero') && !el.closest('[data-login-modal]');
  });
  var counters = document.querySelectorAll(COUNT_SELECTOR);
  if (!MOTION || !('IntersectionObserver' in window)) return;

  targets.forEach(function (el) {
    var siblings = Array.prototype.filter.call(el.parentNode.children, function (c) { return targets.indexOf(c) !== -1; });
    var delay = Math.min(siblings.indexOf(el), 5);
    el.setAttribute('data-reveal', '');
    el.style.setProperty('--d', delay);
  });
  var revealer = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) return;
      var el = entry.target;
      revealer.unobserve(el);
      el.classList.add('is-visible');
      setTimeout(function () {
        el.removeAttribute('data-reveal');
        el.classList.remove('is-visible');
        el.style.removeProperty('--d');
      }, 700 + Number(el.style.getPropertyValue('--d') || 0) * 80);
    });
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.15 });
  targets.forEach(function (el) { revealer.observe(el); });

  var counter = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) return;
      counter.unobserve(entry.target);
      countUp(entry.target);
    });
  }, { threshold: 0.6 });
  counters.forEach(function (el) { counter.observe(el); });
}

// The phone on the home page: a new movement every few seconds and the assistant bubble changing message.
var PHONE_MOVES = [
  { logo: 'B', kind: 'move-shop', name: 'Bar Brera', amount: -3.2 },
  { logo: '€', kind: 'move-salary', name: 'Bonifico da Laura', amount: 50 },
  { logo: 'A', kind: 'move-sub', name: 'Amazon', amount: -24.9 },
  { logo: 'M', kind: 'move-shop', name: 'ATM Milano', amount: -2.2 },
  { logo: 'S', kind: 'move-sub', name: 'Spotify', amount: -10.99 },
];
var PHONE_MESSAGES = [
  'Ciao Marco, vuoi aumentare il limite della carta per questo mese?',
  'Il tuo appuntamento in filiale è confermato: ti mando un promemoria il giorno prima.',
  'Hai speso il 20% in meno al bar rispetto al mese scorso. Ottimo lavoro!',
];

function animatePhone() {
  var list = document.querySelector('.app-moves');
  var balanceEl = document.querySelector('.app-balance strong');
  var payText = document.querySelector('.float-pay > span:last-child');
  var chatText = document.querySelector('.float-chat > span:last-child');
  if (!MOTION || !list || !balanceEl || !payText || !chatText) return;
  payText.classList.add('float-text');
  chatText.classList.add('float-text');

  var balance = 3482.15;
  var tick = 0;
  function renderBalance(value) {
    var text = formatItalian(value, 2).split(',');
    balanceEl.innerHTML = text[0] + '<small>,' + text[1] + ' €</small>';
  }
  function swap(el, html) {
    el.classList.add('is-swapping');
    setTimeout(function () { el.innerHTML = html; el.classList.remove('is-swapping'); }, 240);
  }
  function step() {
    if (document.hidden) return;
    var move = PHONE_MOVES[tick % PHONE_MOVES.length];
    var amount = (move.amount > 0 ? '+' : '') + formatItalian(move.amount, 2) + ' €';
    var item = document.createElement('li');
    item.className = 'is-new';
    item.innerHTML = '<span class="move-logo ' + move.kind + '">' + move.logo + '</span><span>' + move.name +
      '<small>Adesso</small></span><strong' + (move.amount > 0 ? ' class="move-in"' : '') + '>' + amount + '</strong>';
    list.insertBefore(item, list.firstChild);
    var last = list.lastElementChild;
    last.classList.add('is-leaving');
    setTimeout(function () { last.remove(); item.classList.remove('is-new'); }, 520);

    var from = balance;
    balance = Math.round((balance + move.amount) * 100) / 100;
    tween(from, balance, 700, renderBalance);
    swap(payText, move.amount > 0
      ? '<strong>Bonifico ricevuto</strong>' + move.name.replace('Bonifico da ', '') + ' · ' + amount
      : '<strong>Pagamento con carta</strong>' + move.name + ' · ' + formatItalian(-move.amount, 2) + ' €');
    if (tick % 2 === 1) {
      swap(chatText, '<strong>Assistente Genesys Banca</strong>' + PHONE_MESSAGES[((tick + 1) / 2) % PHONE_MESSAGES.length]);
    }
    tick++;
  }
  setTimeout(function () { step(); setInterval(step, 6000); }, 4000);
}

document.addEventListener('DOMContentLoaded', function () {
  if (MOTION) splitHeroTitle();
  setUpReveal();
  animatePhone();
});
