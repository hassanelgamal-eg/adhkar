/* app.js - ES5, offline, no dependencies.
   If data.js uses another global name, add it to DATA_NAMES.
   Native contract (window.AdhkarNative):
     setFixedReminders('[{"hour":5,"minute":30}]')  enabled fixed times only
     setIntervalReminder(minutes)                   0 = off
     cancelReminders()
     requestNotificationPermission()
   Re-syncs on load and on every change; native should treat an identical re-sync as a no-op. */
(function () {
  'use strict';

  var KEY_STATE = 'adhkar_state_v2';
  var KEY_REM = 'adhkar_rem_v2';
  var AUDIO_SRC = 'audio/salat.mp3';
  var DATA_NAMES = ['ADHKAR', 'adhkar', 'ADHKAR_DATA', 'adhkarData', 'AZKAR', 'azkar', 'DATA', 'data', 'SECTIONS', 'sections'];
  var SECTION_TITLES = {
    morning: 'الصباح', evening: 'المساء', sleep: 'النوم', night: 'النوم',
    after_prayer: 'بعد الصلاة', afterPrayer: 'بعد الصلاة', prayer: 'بعد الصلاة'
  };

  var TAB_SHORT = { morning: 'الصباح', evening: 'المساء', sleep: 'النوم', after: 'بعد الصلاة' };

  var view = null;
  var DATA = [];
  var state = { p: {}, c: {}, t: 0 };
  var rem = { fixed: [], iv: { on: false, min: 60, anchor: 0 } };
  var armed = -1, armTimer = null;
  var skippedWeekly = false;
  var audio = null;
  var lastCycle = 0, lastFixed = '';

  /* ---------- helpers ---------- */
  function $(id) { return document.getElementById(id); }
  function isArr(a) { return Object.prototype.toString.call(a) === '[object Array]'; }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function ar(n) {
    return String(n).replace(/\d/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.charAt(+d); });
  }
  function lsGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { window.localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function parse(s, fb) {
    try { var v = JSON.parse(s); return v === null || v === undefined ? fb : v; } catch (e) { return fb; }
  }
  function vib() { try { if (navigator.vibrate) navigator.vibrate(12); } catch (e) {} }
  function mkBtn(label, cls, enabled, fn) {
    var b = el('button', cls, label);
    b.type = 'button';
    if (!enabled) { b.disabled = true; } else { b.addEventListener('click', fn); }
    return b;
  }
  function mkSwitch(on, fn, label) {
    var b = el('button', 'sw');
    b.type = 'button';
    b.setAttribute('role', 'switch');
    b.setAttribute('aria-checked', on ? 'true' : 'false');
    b.setAttribute('aria-label', label);
    b.appendChild(el('span', 'track'));
    b.addEventListener('click', fn);
    return b;
  }

  /* ---------- audio ---------- */
  function playSound() {
    try {
      if (!audio) { audio = new Audio(AUDIO_SRC); }
      try { audio.currentTime = 0; } catch (e) {}
      var p = audio.play();
      if (p && typeof p['catch'] === 'function') { p['catch'](function () {}); }
    } catch (e) {}
  }

  /* ---------- data ---------- */
  function findRaw() {
    var i, v;
    for (i = 0; i < DATA_NAMES.length; i++) {
      try {
        v = (new Function('return typeof ' + DATA_NAMES[i] + '!=="undefined"?' + DATA_NAMES[i] + ':undefined'))();
      } catch (e) { v = undefined; }
      if (v && typeof v === 'object') { return v; }
    }
    return null;
  }
  function toItems(s) {
    var keys = ['items', 'adhkar', 'azkar', 'list', 'data', 'dhikr'], i;
    if (isArr(s)) { return s; }
    if (!s || typeof s !== 'object') { return []; }
    for (i = 0; i < keys.length; i++) { if (isArr(s[keys[i]])) { return s[keys[i]]; } }
    return [];
  }
  function normItem(it) {
    if (typeof it === 'string') { return { text: it, count: 1, ref: '' }; }
    if (!it || typeof it !== 'object') { return null; }
    var text = it.text || it.t || it.zekr || it.dhikr || it.content || it.arabic || '';
    var c = parseInt(it.repeat || it.c || it.count || it.times || it.repeats || it.n || 1, 10);
    return {
      text: String(text),
      count: c > 0 ? c : 1,
      ref: String(it.reference || it.ref || it.source || it.fadl || '')
    };
  }
  function normalize(raw) {
    var out = [], key, i;
    function add(s, k) {
      var items = toItems(s), list = [], j, n, title;
      for (j = 0; j < items.length; j++) {
        n = normItem(items[j]);
        if (n && n.text) { list.push(n); }
      }
      if (!list.length) { return; }
      title = (s && !isArr(s) && (s.title || s.name || s.label || s.ar)) || SECTION_TITLES[k] || k || ('قسم ' + ar(out.length + 1));
      out.push({ id: (s && s.id) || k, title: String(title), items: list });
    }
    if (!raw) { return out; }
    if (!isArr(raw) && isArr(raw.sections)) { raw = raw.sections; }
    if (isArr(raw)) {
      for (i = 0; i < raw.length; i++) { add(raw[i], null); }
    } else {
      for (key in raw) { if (Object.prototype.hasOwnProperty.call(raw, key)) { add(raw[key], key); } }
    }
    return out;
  }

  /* ---------- progress state ---------- */
  function loadState() {
    var s = parse(lsGet(KEY_STATE), null);
    if (s && typeof s === 'object') {
      state.p = (s.p && typeof s.p === 'object') ? s.p : {};
      state.c = (s.c && typeof s.c === 'object') ? s.c : {};
      state.t = parseInt(s.t, 10) || 0;
    } else {
      var old = parse(lsGet('adhkar-v1'), null), i, j, counts;
      if (!old || !old.counts) return;
      for (i = 0; i < DATA.length; i++) {
        counts = old.counts[DATA[i].id];
        if (!isArr(counts)) continue;
        state.p[i] = {};
        for (j = 0; j < DATA[i].items.length; j++) {
          if (counts[j] > 0) state.p[i][j] = Math.min(Math.floor(counts[j]), DATA[i].items[j].count);
        }
      }
      saveState();
    }
  }
  function saveState() { lsSet(KEY_STATE, JSON.stringify(state)); }
  function getCount(si, ii) {
    var s = state.p[si], v = s ? s[ii] : 0;
    return v > 0 ? v : 0;
  }
  function setCount(si, ii, v) {
    if (!state.p[si]) { state.p[si] = {}; }
    state.p[si][ii] = v;
    saveState();
  }
  function doneCount(si) {
    var items = DATA[si].items, n = 0, i;
    for (i = 0; i < items.length; i++) { if (getCount(si, i) >= items[i].count) { n++; } }
    return n;
  }
  function curIdx(si) {
    var items = DATA[si].items, c = state.c[si], i;
    if (typeof c === 'number' && c >= 0 && c < items.length) { return c; }
    for (i = 0; i < items.length; i++) { if (getCount(si, i) < items[i].count) { return i; } }
    return 0;
  }
  function go(si, i) { state.c[si] = i; saveState(); renderSection(si, false); }

  /* ---------- section screen ---------- */
  function renderSection(si, keep) {
    var sec = DATA[si], items = sec.items, total = items.length;
    var cur = curIdx(si), it = items[cur];
    var cnt = Math.min(getCount(si, cur), it.count);
    var isDone = cnt >= it.count;
    var done = doneCount(si);
    var prevScroll = view.querySelector('.scroll');
    var top = prevScroll ? prevScroll.scrollTop : 0;

    view.innerHTML = '';
    var sc = el('div', 'scroll');
    sc.appendChild(el('h1', 'h1', sec.title));

    var prog = el('div', 'prog');
    prog.appendChild(el('span', '', ar(done) + ' من ' + ar(total)));
    if (done >= total) { prog.appendChild(el('span', 'ok', 'اكتمل القسم')); }
    sc.appendChild(prog);

    var bar = el('div', 'bar');
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', String(total));
    bar.setAttribute('aria-valuenow', String(done));
    var fill = el('div', 'fill');
    fill.style.width = Math.round(done * 100 / total) + '%';
    bar.appendChild(fill);
    sc.appendChild(bar);

    var card = el('section', 'card');
    card.appendChild(el('div', 'pos', 'الذكر ' + ar(cur + 1) + ' من ' + ar(total)));
    card.appendChild(el('p', 'dhikr' + (it.text.length > 180 ? ' long' : ''), it.text));
    if (it.ref) { card.appendChild(el('p', 'ref', it.ref)); }
    sc.appendChild(card);

    var rst = el('button', 'link' + (armed === si ? ' warn' : ''),
      armed === si ? 'اضغط مرة أخرى لتأكيد الإعادة' : 'إعادة ضبط هذا القسم');
    rst.type = 'button';
    rst.addEventListener('click', function () {
      clearTimeout(armTimer);
      if (armed === si) {
        armed = -1;
        state.p[si] = {};
        state.c[si] = 0;
        saveState();
        renderSection(si, false);
        return;
      }
      armed = si;
      armTimer = setTimeout(function () {
        armed = -1;
        if (state.t === si) { render(true); }
      }, 4000);
      renderSection(si, true);
    });
    sc.appendChild(rst);
    view.appendChild(sc);

    var dock = el('div', 'dock');
    var btn = el('button', 'count' + (isDone ? ' is-done' : ''));
    btn.type = 'button';
    var countLine = el('span', 'count-line');
    countLine.appendChild(el('span', 'count-main', isDone ? 'تم' : ar(cnt)));
    var sub = isDone ? (it.count > 1 ? ar(it.count) + ' من ' + ar(it.count) : '') : 'من ' + ar(it.count);
    if (sub) {
      countLine.appendChild(document.createTextNode(' '));
      countLine.appendChild(el('span', 'count-sub', sub));
    }
    btn.appendChild(countLine);
    btn.addEventListener('click', function () {
      if (isDone) { return; }
      vib();
      setCount(si, cur, cnt + 1);
      renderSection(si, true);
    });
    dock.appendChild(btn);

    var nav = el('div', 'nav');
    nav.appendChild(mkBtn('السابق', 'btn', cur > 0, function () { go(si, cur - 1); }));
    nav.appendChild(mkBtn('تراجع', 'btn', cnt > 0, function () { setCount(si, cur, cnt - 1); renderSection(si, true); }));
    nav.appendChild(mkBtn('التالي', 'btn' + (isDone && cur < total - 1 ? ' primary' : ''), cur < total - 1, function () { go(si, cur + 1); }));
    dock.appendChild(nav);
    view.appendChild(dock);

    if (keep) { sc.scrollTop = top; }
  }

  /* ---------- native bridge ---------- */
  function bridge() { try { return window.AdhkarNative || null; } catch (e) { return null; } }
  function nat(fn) {
    var b = bridge();
    if (!b) { return false; }
    try { fn(b); return true; } catch (e) { return false; }
  }
  function syncNative() {
    nat(function (b) {
      var list = [], i, p, mins = rem.iv.on ? rem.iv.min : 0;
      for (i = 0; i < rem.fixed.length; i++) {
        if (rem.fixed[i].on) {
          p = rem.fixed[i].t.split(':');
          list.push({ hour: +p[0], minute: +p[1] });
        }
      }
      if (!list.length && !mins) { b.cancelReminders(); return; }
      b.setFixedReminders(JSON.stringify(list));
      b.setIntervalReminder(mins);
    });
  }
  function askPerm() { nat(function (b) { b.requestNotificationPermission(); }); }
  window.AdhkarWeb = { resync: syncNative };

  /* ---------- reminder state ---------- */
  function loadRem() {
    var r = parse(lsGet(KEY_REM), null), old, i, f, m;
    if (!r) {
      old = parse(lsGet('adhkar-reminders-v1'), null);
      if (old) {
        r = { fixed: [], skippedWeekly: false, iv: { on: false, min: 10, anchor: 0 } };
        if (isArr(old.items)) for (i = 0; i < old.items.length; i++) {
          f = old.items[i];
          if (!f || !validTime(f.time)) continue;
          if (f.days === 'daily') r.fixed.push({ t: f.time, on: !!old.enabled && old.mode !== 'interval' });
          else if (old.enabled && old.mode !== 'interval') r.skippedWeekly = true;
        }
        if (old.interval) {
          r.iv.on = !!(old.enabled && old.mode === 'interval' && old.interval.enabled);
          r.iv.min = old.interval.minutes;
          r.iv.anchor = old.interval.since;
        }
      }
    }
    if (r && typeof r === 'object') {
      skippedWeekly = !!r.skippedWeekly;
      if (isArr(r.fixed)) {
        rem.fixed = [];
        for (i = 0; i < r.fixed.length; i++) {
          f = r.fixed[i];
          if (f && validTime(f.t)) { rem.fixed.push({ t: f.t, on: f.on !== false }); }
        }
      }
      if (r.iv && typeof r.iv === 'object') {
        m = parseInt(r.iv.min, 10);
        rem.iv.min = (m >= 1 && m <= 1440) ? m : 60;
        rem.iv.on = !!r.iv.on;
        rem.iv.anchor = +r.iv.anchor || 0;
      }
    }
    if (rem.iv.on && !rem.iv.anchor) { rem.iv.anchor = Date.now(); }
  }
  function validTime(v) { return typeof v === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v); }
  function saveRem() { rem.skippedWeekly = skippedWeekly; lsSet(KEY_REM, JSON.stringify(rem)); }
  function changed() { saveRem(); syncNative(); render(true); }

  function fmt12(t) {
    var p = t.split(':'), h = +p[0], m = +p[1];
    return ar(h % 12 || 12) + ':' + ar(pad2(m)) + ' ' + (h < 12 ? 'ص' : 'م');
  }
  function cycleOf(now) { return Math.floor((now - rem.iv.anchor) / (rem.iv.min * 60000)); }
  function startCycle() { lastCycle = rem.iv.on ? cycleOf(Date.now()) : 0; }

  function updateCountdown(now) {
    var n = $('cd');
    if (!n || !rem.iv.on) { return; }
    var ms = rem.iv.min * 60000;
    var left = ms - (((now - rem.iv.anchor) % ms) + ms) % ms;
    var b = bridge();
    if (b && typeof b.nextIntervalAt === 'function') {
      var due = +b.nextIntervalAt();
      if (due > 0) left = Math.max(0, due - now);
    }
    var s = Math.ceil(left / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    n.textContent = 'التالي بعد ' + ar((h ? pad2(h) + ':' : '') + pad2(m) + ':' + pad2(s % 60));
  }

  function tick() {
    try {
      var now = Date.now(), d = new Date(now), c, hm, key, i;
      if (!bridge()) {
        if (rem.iv.on) {
          c = cycleOf(now);
          if (c > lastCycle) { lastCycle = c; playSound(); }
        }
        hm = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
        key = d.toDateString() + hm;
        if (key !== lastFixed) {
          for (i = 0; i < rem.fixed.length; i++) {
            if (rem.fixed[i].on && rem.fixed[i].t === hm) { lastFixed = key; playSound(); break; }
          }
        }
      }
      updateCountdown(now);
    } catch (e) {}
  }

  /* ---------- reminder screen ---------- */
  function fixedRow(i) {
    var f = rem.fixed[i], row = el('div', 'row');
    row.appendChild(el('span', 'time' + (f.on ? '' : ' off'), fmt12(f.t)));
    row.appendChild(mkSwitch(f.on, function () {
      f.on = !f.on;
      if (f.on) { askPerm(); }
      changed();
    }, 'تفعيل ' + fmt12(f.t)));
    row.appendChild(mkBtn('حذف', 'btn small', true, function () { rem.fixed.splice(i, 1); changed(); }));
    return row;
  }

  function renderReminder(keep) {
    var prev = view.querySelector('.scroll'), top = prev ? prev.scrollTop : 0, i;
    view.innerHTML = '';
    var sc = el('div', 'scroll');
    sc.appendChild(el('h1', 'h1', 'التذكير'));

    var g1 = el('section', 'group');
    g1.appendChild(el('h2', 'h2', 'مواعيد يومية ثابتة'));
    if (skippedWeekly) {
      g1.appendChild(el('p', 'muted', 'المواعيد الأسبوعية من النسخة القديمة لم تُنقل. يمكنك إضافة مواعيد يومية هنا.'));
      g1.appendChild(mkBtn('تمام', 'btn small', true, function () { skippedWeekly = false; changed(); }));
    }
    if (!rem.fixed.length) { g1.appendChild(el('p', 'muted', 'لا توجد مواعيد بعد. أضف وقتًا من الأسفل.')); }
    for (i = 0; i < rem.fixed.length; i++) { g1.appendChild(fixedRow(i)); }
    var add = el('div', 'row add');
    var ti = document.createElement('input');
    ti.type = 'time'; ti.value = '08:00'; ti.className = 'inp';
    ti.setAttribute('aria-label', 'وقت التذكير');
    add.appendChild(ti);
    add.appendChild(mkBtn('إضافة', 'btn primary', true, function () {
      var v = ti.value, j;
      if (!validTime(v)) { return; }
      for (j = 0; j < rem.fixed.length; j++) { if (rem.fixed[j].t === v) { return; } }
      rem.fixed.push({ t: v, on: true });
      rem.fixed.sort(function (a, b) { return a.t < b.t ? -1 : (a.t > b.t ? 1 : 0); });
      askPerm();
      changed();
    }));
    g1.appendChild(add);
    sc.appendChild(g1);

    var g2 = el('section', 'group');
    var h = el('div', 'row');
    h.appendChild(el('h2', 'h2 grow', 'تذكير متكرر'));
    h.appendChild(mkSwitch(rem.iv.on, function () {
      rem.iv.on = !rem.iv.on;
      if (rem.iv.on) { rem.iv.anchor = Date.now(); startCycle(); askPerm(); }
      changed();
    }, 'تفعيل التذكير المتكرر'));
    g2.appendChild(h);
    var r2 = el('div', 'row');
    r2.appendChild(el('span', 'grow', 'كل'));
    var ni = document.createElement('input');
    ni.type = 'number'; ni.className = 'inp num'; ni.min = '1'; ni.max = '1440';
    ni.setAttribute('inputmode', 'numeric');
    ni.setAttribute('aria-label', 'عدد الدقائق');
    ni.value = String(rem.iv.min);
    ni.addEventListener('change', function () {
      var v = parseInt(ni.value, 10);
      if (!(v >= 1 && v <= 1440)) { ni.value = String(rem.iv.min); return; }
      if (v === rem.iv.min) { return; }
      rem.iv.min = v;
      rem.iv.anchor = Date.now();
      startCycle();
      saveRem();
      syncNative();
      updateCountdown(Date.now());
    });
    r2.appendChild(ni);
    r2.appendChild(el('span', '', 'دقيقة'));
    g2.appendChild(r2);
    if (rem.iv.on) {
      var cd = el('div', 'cd');
      cd.id = 'cd';
      g2.appendChild(cd);
    }
    sc.appendChild(g2);

    var g3 = el('section', 'group');
    g3.appendChild(mkBtn('جرّب دلوقتي', 'btn big', true, playSound));
    if (bridge()) {
      var pb = mkBtn('إعداد أذونات التذكير', 'btn big', true, function () { nat(function (b) { b.openReminderSettings(); }); });
      pb.style.marginTop = '10px';
      g3.appendChild(pb);
      g3.appendChild(el('p', 'muted', 'اسمح بالإشعارات والمنبّهات. ممكن يتأخر التذكير مع توفير البطارية. بعد الإيقاف الإجباري، افتح التطبيق تاني.'));
    } else {
      g3.appendChild(el('p', 'muted', 'التذكير يعمل والتطبيق مفتوح فقط.'));
    }
    sc.appendChild(g3);

    view.appendChild(sc);
    updateCountdown(Date.now());
    if (keep) { sc.scrollTop = top; }
  }

  function renderEmpty() {
    view.innerHTML = '';
    var sc = el('div', 'scroll');
    sc.appendChild(el('h1', 'h1', 'الأذكار'));
    sc.appendChild(el('p', 'muted', 'تعذّر تحميل الأذكار.'));
    view.appendChild(sc);
  }

  /* ---------- shell ---------- */
  function sectionCount() { return Math.max(DATA.length, 1); }

  function renderTabs() {
    var nav = $('tabs'), n = sectionCount(), i, b, label;
    if (!nav) { return; }
    nav.innerHTML = '';
    for (i = 0; i <= n; i++) {
      label = i === n ? 'التذكير' : (DATA[i] ? DATA[i].title : 'الأذكار');
      b = el('button', 'tab' + (i === state.t ? ' on' : ''), DATA[i] ? (TAB_SHORT[DATA[i].id] || label) : label);
      b.setAttribute('aria-label', label);
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', i === state.t ? 'true' : 'false');
      (function (idx) { b.addEventListener('click', function () { show(idx); }); })(i);
      nav.appendChild(b);
    }
  }

  function fail() {
    try {
      view.innerHTML = '';
      var sc = el('div', 'scroll');
      sc.appendChild(el('p', 'muted', 'حدث خطأ غير متوقع.'));
      sc.appendChild(mkBtn('إعادة المحاولة', 'btn primary big', true, function () { render(false); }));
      view.appendChild(sc);
    } catch (e) {}
  }

  function render(keep) {
    try {
      if (state.t >= sectionCount()) { renderReminder(keep); }
      else if (!DATA.length) { renderEmpty(); }
      else { renderSection(state.t, keep); }
    } catch (e) { fail(); }
  }

  function show(i) {
    state.t = i;
    armed = -1;
    clearTimeout(armTimer);
    saveState();
    renderTabs();
    render(false);
  }

  function init() {
    view = $('view');
    if (!view) { return; }
    try { DATA = normalize(findRaw()); } catch (e) { DATA = []; }
    loadState();
    loadRem();
    saveRem();
    if (!(state.t >= 0 && state.t <= sectionCount())) { state.t = 0; }
    if (/(?:^|[?&])s=reminder(?:&|$)/.test(location.search)) state.t = sectionCount();
    startCycle();
    syncNative();
    renderTabs();
    render(false);
    setInterval(tick, 1000);
  }

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }
  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', init); }
  else { init(); }
})();
