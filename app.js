(function () {
  'use strict';

  var STORE = 'adhkar-v1';
  var DIGITS = '٠١٢٣٤٥٦٧٨٩';

  function ar(n) {
    return String(n).replace(/\d/g, function (d) { return DIGITS[+d]; });
  }

  var state = { counts: {} };
  try {
    var saved = JSON.parse(localStorage.getItem(STORE) || 'null');
    if (saved && saved.counts && typeof saved.counts === 'object') state = saved;
  } catch (e) { /* ignore corrupt storage */ }

  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) { /* storage full or blocked */ }
  }

  function section(id) {
    for (var i = 0; i < SECTIONS.length; i++) if (SECTIONS[i].id === id) return SECTIONS[i];
    return SECTIONS[0];
  }

  function countsFor(sec) {
    var arr = state.counts[sec.id];
    if (!Array.isArray(arr) || arr.length !== sec.items.length) {
      arr = sec.items.map(function (it, i) {
        var old = Array.isArray(arr) ? arr[i] : 0;
        return typeof old === 'number' && old >= 0 ? Math.min(old, it.c) : 0;
      });
      state.counts[sec.id] = arr;
    }
    return arr;
  }

  function doneCount(sec, arr) {
    var n = 0;
    for (var i = 0; i < sec.items.length; i++) if (arr[i] >= sec.items[i].c) n++;
    return n;
  }

  var current = section(new URLSearchParams(location.search).get('s') || SECTIONS[0].id).id;

  var tabsEl = document.getElementById('tabs');
  var cardsEl = document.getElementById('cards');
  var progBar = document.getElementById('progBar');
  var progEl = document.getElementById('prog');
  var progText = document.getElementById('progText');
  var resetBtn = document.getElementById('resetBtn');

  function buildTabs() {
    tabsEl.innerHTML = '';
    SECTIONS.forEach(function (sec) {
      var arr = countsFor(sec);
      var done = doneCount(sec, arr) === sec.items.length;
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'tab' + (done ? ' all-done' : '');
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', sec.id === current ? 'true' : 'false');
      b.dataset.id = sec.id;
      b.innerHTML = '<span class="tick" aria-hidden="true">✓</span>' + sec.name;
      tabsEl.appendChild(b);
    });
  }

  function buildCards() {
    var sec = section(current);
    var arr = countsFor(sec);
    cardsEl.innerHTML = '';
    sec.items.forEach(function (it, i) {
      var count = arr[i];
      var done = count >= it.c;

      var card = document.createElement('article');
      card.className = 'card' + (done ? ' done' : '');
      card.dataset.i = String(i);

      var p = document.createElement('p');
      p.className = 'dhikr';
      p.dir = 'rtl';
      p.textContent = it.t;

      var row = document.createElement('div');
      row.className = 'row';

      var tap = document.createElement('button');
      tap.type = 'button';
      tap.className = 'tap' + (done ? ' done' : '');
      tap.dataset.i = String(i);
      tap.textContent = done ? 'تم ✓' : ar(count) + ' من ' + ar(it.c);
      tap.setAttribute('aria-label', done ? 'تم' : 'اذكر — ' + ar(count) + ' من ' + ar(it.c));

      var undo = document.createElement('button');
      undo.type = 'button';
      undo.className = 'undo' + (count > 0 ? ' show' : '');
      undo.dataset.i = String(i);
      undo.textContent = 'تراجع';

      row.appendChild(tap);
      row.appendChild(undo);
      card.appendChild(p);
      card.appendChild(row);
      cardsEl.appendChild(card);
    });
    updateProgress();
  }

  function updateProgress() {
    var sec = section(current);
    var arr = countsFor(sec);
    var done = doneCount(sec, arr);
    var total = sec.items.length;
    var pct = total ? Math.round((done / total) * 100) : 0;
    progBar.style.width = pct + '%';
    progEl.setAttribute('aria-valuenow', String(pct));
    progText.textContent = ar(done) + ' من ' + ar(total);
    var tab = tabsEl.querySelector('.tab[data-id="' + sec.id + '"]');
    if (tab) {
      tab.classList.toggle('all-done', done === total);
      tab.setAttribute('aria-selected', 'true');
    }
  }

  function refreshCard(i) {
    var sec = section(current);
    var arr = countsFor(sec);
    var it = sec.items[i];
    var card = cardsEl.querySelector('.card[data-i="' + i + '"]');
    if (!card) return;
    var done = arr[i] >= it.c;
    card.classList.toggle('done', done);
    var tap = card.querySelector('.tap');
    tap.classList.toggle('done', done);
    tap.textContent = done ? 'تم ✓' : ar(arr[i]) + ' من ' + ar(it.c);
    tap.setAttribute('aria-label', done ? 'تم' : 'اذكر — ' + ar(arr[i]) + ' من ' + ar(it.c));
    card.querySelector('.undo').classList.toggle('show', arr[i] > 0);
    updateProgress();
  }

  cardsEl.addEventListener('click', function (e) {
    var btn = e.target.closest('button');
    if (!btn || !cardsEl.contains(btn)) return;
    var i = Number(btn.dataset.i);
    var sec = section(current);
    var arr = countsFor(sec);
    if (btn.classList.contains('tap')) {
      if (arr[i] >= sec.items[i].c) return;
      arr[i] = arr[i] + 1;
    } else if (btn.classList.contains('undo')) {
      if (arr[i] <= 0) return;
      arr[i] = arr[i] - 1;
    } else {
      return;
    }
    save();
    refreshCard(i);
  });

  tabsEl.addEventListener('click', function (e) {
    var tab = e.target.closest('.tab');
    if (!tab) return;
    current = tab.dataset.id;
    Array.prototype.forEach.call(tabsEl.querySelectorAll('.tab'), function (t) {
      t.setAttribute('aria-selected', t === tab ? 'true' : 'false');
    });
    buildCards();
    try { history.replaceState(null, '', '?s=' + encodeURIComponent(current)); } catch (err) {}
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  var resetTimer = null;
  resetBtn.addEventListener('click', function () {
    if (!resetBtn.classList.contains('confirm')) {
      resetBtn.classList.add('confirm');
      resetBtn.textContent = 'متأكد؟ اضغط تاني';
      clearTimeout(resetTimer);
      resetTimer = setTimeout(function () {
        resetBtn.classList.remove('confirm');
        resetBtn.textContent = 'ابدأ من جديد';
      }, 6000);
      return;
    }
    clearTimeout(resetTimer);
    resetBtn.classList.remove('confirm');
    resetBtn.textContent = 'ابدأ من جديد';
    var sec = section(current);
    state.counts[sec.id] = sec.items.map(function () { return 0; });
    save();
    buildCards();
  });

  buildTabs();
  buildCards();

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () { /* offline mode unavailable */ });
    });
  }
})();
