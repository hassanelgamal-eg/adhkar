(function () {
  'use strict';

  var STORE = 'adhkar-v1';
  var REM = 'adhkar-reminders-v1';
  var DIGITS = '٠١٢٣٤٥٦٧٨٩';
  var SALAT_TEXT = 'اللهم صلّ وسلّم على نبينا محمد';

  function ar(n) {
    return String(n).replace(/\d/g, function (d) { return DIGITS[+d]; });
  }

  /* ---------- أذكار ---------- */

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

  var params = new URLSearchParams(location.search);
  var current = params.get('s') === 'reminder' ? 'reminder' : section(params.get('s') || SECTIONS[0].id).id;

  var tabsEl = document.getElementById('tabs');
  var cardsEl = document.getElementById('cards');
  var progBar = document.getElementById('progBar');
  var progEl = document.getElementById('prog');
  var progText = document.getElementById('progText');
  var resetBtn = document.getElementById('resetBtn');
  var sectionHead = document.getElementById('sectionHead');
  var reminderPanel = document.getElementById('reminderPanel');

  var TABS = SECTIONS.map(function (s) { return { id: s.id, name: s.name }; })
    .concat([{ id: 'reminder', name: '⏰ التذكير' }]);

  function buildTabs() {
    tabsEl.innerHTML = '';
    TABS.forEach(function (t) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'tab';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', t.id === current ? 'true' : 'false');
      b.dataset.id = t.id;
      if (t.id === 'reminder') {
        b.innerHTML = t.name;
      } else {
        var sec = section(t.id);
        var done = doneCount(sec, countsFor(sec)) === sec.items.length;
        b.classList.toggle('all-done', done);
        b.innerHTML = '<span class="tick" aria-hidden="true">✓</span>' + t.name;
      }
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

  function showTab(id) {
    current = id;
    Array.prototype.forEach.call(tabsEl.querySelectorAll('.tab'), function (t) {
      t.setAttribute('aria-selected', t.dataset.id === id ? 'true' : 'false');
    });
    var isReminder = id === 'reminder';
    cardsEl.hidden = isReminder;
    sectionHead.hidden = isReminder;
    reminderPanel.hidden = !isReminder;
    if (isReminder) renderReminders(); else buildCards();
    var activeTab = tabsEl.querySelector('.tab[data-id="' + id + '"]');
    if (activeTab && activeTab.scrollIntoView) {
      try { activeTab.scrollIntoView({ inline: 'center', block: 'nearest' }); } catch (err) {}
    }
    try { history.replaceState(null, '', '?s=' + encodeURIComponent(id)); } catch (err) {}
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  tabsEl.addEventListener('click', function (e) {
    var tab = e.target.closest('.tab');
    if (!tab) return;
    showTab(tab.dataset.id);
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

  /* ---------- تذكير الصلاة على النبي ---------- */

  var rem = {
    enabled: false,
    mode: 'times',
    items: [{ id: 'r1', time: '10:00', days: 'friday' }],
    fired: {},
    interval: { minutes: 10, enabled: false, since: null }
  };
  try {
    var r = JSON.parse(localStorage.getItem(REM) || 'null');
    if (r && typeof r === 'object') {
      rem.enabled = !!r.enabled;
      rem.mode = r.mode === 'interval' ? 'interval' : 'times';
      rem.items = Array.isArray(r.items) ? r.items : rem.items;
      rem.fired = r.fired || {};
      if (r.interval && typeof r.interval === 'object') {
        rem.interval = {
          minutes: Number(r.interval.minutes) || 10,
          enabled: !!r.interval.enabled,
          since: r.interval.since || null
        };
      }
    }
  } catch (e) { /* ignore */ }

  function saveRem() {
    try { localStorage.setItem(REM, JSON.stringify(rem)); } catch (e) { /* ignore */ }
    syncRemToWorker();
  }

  var remEnabled = document.getElementById('remEnabled');
  var remModeEl = document.getElementById('remMode');
  var timesBlock = document.getElementById('timesBlock');
  var intervalBlock = document.getElementById('intervalBlock');
  var remList = document.getElementById('remList');
  var remTime = document.getElementById('remTime');
  var remDays = document.getElementById('remDays');
  var remAdd = document.getElementById('remAdd');
  var remTest = document.getElementById('remTest');
  var remPerm = document.getElementById('remPerm');
  var remStatus = document.getElementById('remStatus');
  var intEnabled = document.getElementById('intEnabled');
  var intMinutes = document.getElementById('intMinutes');
  var intCountdown = document.getElementById('intCountdown');
  var audio = document.getElementById('remAudio');

  var ALLOWED_MINUTES = [5, 10, 15, 30, 60];

  function safeMinutes(v) {
    var m = Number(v);
    return ALLOWED_MINUTES.indexOf(m) >= 0 ? m : 10;
  }

  var DAY_NAMES = { friday: 'كل جمعة', daily: 'كل يوم', '0': 'الأحد', '1': 'الاتنين', '2': 'الثلاث', '3': 'الأربع', '4': 'الخميس', '6': 'السبت' };

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function todayKey() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function dayMatches(item, day) {
    if (item.days === 'daily') return true;
    if (item.days === 'friday') return day === 5;
    return String(day) === String(item.days);
  }

  function renderReminders() {
    remEnabled.checked = !!rem.enabled;

    Array.prototype.forEach.call(remModeEl.querySelectorAll('.seg-btn'), function (b) {
      var on = b.dataset.mode === rem.mode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    timesBlock.hidden = rem.mode !== 'times';
    intervalBlock.hidden = rem.mode !== 'interval';

    remList.innerHTML = '';
    rem.items.forEach(function (it) {
      var row = document.createElement('div');
      row.className = 'rem-item';
      var label = document.createElement('span');
      label.textContent = it.time + ' — ' + (DAY_NAMES[it.days] || 'كل يوم');
      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'rem-del';
      del.textContent = 'حذف';
      del.dataset.id = it.id;
      row.appendChild(label);
      row.appendChild(del);
      remList.appendChild(row);
    });
    if (!rem.items.length) {
      var empty = document.createElement('p');
      empty.className = 'hint';
      empty.textContent = 'مفيش أوقات. زوّد وقت من تحت.';
      remList.appendChild(empty);
    }

    rem.interval.minutes = safeMinutes(rem.interval.minutes);
    intEnabled.checked = !!rem.interval.enabled;
    intMinutes.value = String(rem.interval.minutes);
    updateCountdown();
    updateStatus();
  }

  function updateCountdown() {
    if (!intCountdown) return;
    if (rem.mode !== 'interval') { intCountdown.textContent = ''; return; }
    if (!rem.enabled) { intCountdown.textContent = 'التذكير مقفول — فعّله من فوق.'; return; }
    if (!rem.interval.enabled || !rem.interval.since) {
      intCountdown.textContent = 'التذكير المتكرر مقفول.';
      return;
    }
    var left = rem.interval.minutes * 60000 - (Date.now() - rem.interval.since);
    if (left <= 0) { intCountdown.textContent = 'جاهز…'; return; }
    var mins = Math.ceil(left / 60000);
    intCountdown.textContent = mins <= 1 ? 'الباقي أقل من دقيقة' : 'الباقي ' + String(mins) + ' دقيقة';
  }

  function updateStatus() {
    var perm = ('Notification' in window) ? Notification.permission : 'unsupported';
    var txt;
    if (perm === 'granted') txt = 'الإشعارات: مسموح ✓';
    else if (perm === 'denied') txt = 'الإشعارات: مرفوضة من إعدادات المتصفح — لازم تسمحها من إعدادات الموقع.';
    else if (perm === 'unsupported') txt = 'المتصفح ده مش بيدعم الإشعارات.';
    else txt = 'الإشعارات: لسه مسموحش — اضغط «فعّل الإشعارات».';
    remStatus.textContent = txt;
  }

  function syncRemToWorker() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.ready.then(function (reg) {
      if (reg.active) reg.active.postMessage({ type: 'reminder-config', config: rem });
      if (reg.periodicSync && reg.periodicSync.register) {
        reg.periodicSync.register('adhkar-reminder', { minInterval: 15 * 60 * 1000 }).catch(function () {});
      }
    }).catch(function () {});
  }

  var audioUnlocked = false;
  function unlockAudio() {
    if (audioUnlocked) return;
    audioUnlocked = true;
    try {
      audio.muted = true;
      var p = audio.play();
      if (p && p.then) p.then(function () { audio.pause(); audio.currentTime = 0; audio.muted = false; }).catch(function () { audio.muted = false; });
      else { audio.pause(); audio.currentTime = 0; audio.muted = false; }
    } catch (e) { /* ignore */ }
  }
  document.addEventListener('pointerdown', unlockAudio, { once: true });

  function playSalat() {
    audio.muted = false;
    try { audio.currentTime = 0; } catch (e) { /* ignore */ }
    var p = audio.play();
    if (p && p.catch) {
      p.catch(function () {
        try {
          var Ctx = window.AudioContext || window.webkitAudioContext;
          if (!Ctx) return;
          var ctx = new Ctx();
          fetch('audio/salat.mp3').then(function (res) { return res.arrayBuffer(); }).then(function (buf) {
            return ctx.decodeAudioData(buf);
          }).then(function (decoded) {
            var src = ctx.createBufferSource();
            src.buffer = decoded;
            src.connect(ctx.destination);
            src.start(0);
          }).catch(function () {});
        } catch (e) { /* ignore */ }
      });
    }
  }

  function notifySalat() {
    var title = 'صلّ على النبي ﷺ';
    var opts = {
      body: SALAT_TEXT,
      icon: 'icons/icon-192.png',
      badge: 'icons/icon-192.png',
      tag: 'adhkar-salat',
      renotify: true,
      dir: 'rtl',
      lang: 'ar'
    };
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.ready.then(function (reg) {
        if (reg.showNotification) reg.showNotification(title, opts);
        else new Notification(title, opts);
      }).catch(function () { try { new Notification(title, opts); } catch (e) {} });
    } else {
      try { new Notification(title, opts); } catch (e) { /* ignore */ }
    }
  }

  function fireReminder() {
    playSalat();
    notifySalat();
  }

  var lastMinute = '';
  function checkDue() {
    if (!rem.enabled) return;
    var now = new Date();

    if (rem.mode === 'times') {
      var hhmm = pad(now.getHours()) + ':' + pad(now.getMinutes());
      var stamp = todayKey() + ' ' + hhmm;
      if (stamp === lastMinute) return;
      lastMinute = stamp;
      rem.items.forEach(function (it) {
        if (!dayMatches(it, now.getDay())) return;
        if (it.time !== hhmm) return;
        if (rem.fired[it.id + '@' + todayKey()]) return;
        rem.fired[it.id + '@' + todayKey()] = true;
        saveRem();
        fireReminder();
      });
      return;
    }

    if (rem.mode === 'interval' && rem.interval.enabled && rem.interval.since) {
      var span = rem.interval.minutes * 60000;
      var elapsed = Date.now() - rem.interval.since;
      if (elapsed >= span) {
        if (elapsed >= span * 2) {
          rem.interval.since = Date.now();
        } else {
          rem.interval.since = Date.now();
          fireReminder();
        }
        saveRem();
      }
    }
  }

  remEnabled.addEventListener('change', function () {
    rem.enabled = remEnabled.checked;
    if (rem.enabled && rem.mode === 'interval' && rem.interval.enabled && !rem.interval.since) {
      rem.interval.since = Date.now();
    }
    saveRem();
    if (rem.enabled && 'Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().then(function () { updateStatus(); }).catch(function () {});
    }
    updateStatus();
    updateCountdown();
  });

  remModeEl.addEventListener('click', function (e) {
    var btn = e.target.closest('.seg-btn');
    if (!btn) return;
    rem.interval.minutes = safeMinutes(rem.interval.minutes);
    rem.mode = btn.dataset.mode === 'interval' ? 'interval' : 'times';
    if (rem.mode === 'interval' && rem.interval.enabled && !rem.interval.since) {
      rem.interval.since = Date.now();
    }
    saveRem();
    renderReminders();
  });

  intEnabled.addEventListener('change', function () {
    rem.interval.enabled = intEnabled.checked;
    rem.interval.since = intEnabled.checked ? Date.now() : null;
    saveRem();
    updateCountdown();
  });

  intMinutes.addEventListener('change', function () {
    rem.interval.minutes = safeMinutes(intMinutes.value);
    if (rem.interval.enabled) rem.interval.since = Date.now();
    saveRem();
    updateCountdown();
  });

  remAdd.addEventListener('click', function () {
    var t = remTime.value || '10:00';
    var d = remDays.value;
    if (rem.items.some(function (x) { return x.time === t && x.days === d; })) return;
    rem.items.push({ id: 'r' + Date.now(), time: t, days: d });
    rem.items.sort(function (a, b) { return a.time < b.time ? -1 : 1; });
    saveRem();
    renderReminders();
  });

  remList.addEventListener('click', function (e) {
    var btn = e.target.closest('.rem-del');
    if (!btn) return;
    rem.items = rem.items.filter(function (x) { return x.id !== btn.dataset.id; });
    saveRem();
    renderReminders();
  });

  remTest.addEventListener('click', function () {
    unlockAudio();
    playSalat();
    if ('Notification' in window && Notification.permission === 'granted') notifySalat();
  });

  remPerm.addEventListener('click', function () {
    if (!('Notification' in window)) { updateStatus(); return; }
    Notification.requestPermission().then(function () { updateStatus(); syncRemToWorker(); }).catch(function () {});
  });

  /* ---------- تشغيل ---------- */

  buildTabs();
  if (current === 'reminder') {
    cardsEl.hidden = true;
    sectionHead.hidden = true;
    reminderPanel.hidden = false;
    renderReminders();
  } else {
    reminderPanel.hidden = true;
    buildCards();
  }
  syncRemToWorker();
  setInterval(checkDue, 15000);
  setInterval(function () {
    if (current === 'reminder' && !reminderPanel.hidden) updateCountdown();
  }, 1000);
  checkDue();

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').then(syncRemToWorker).catch(function () { /* offline mode unavailable */ });
    });
  }
})();
