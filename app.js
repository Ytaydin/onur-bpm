/* Onur BPM — ekranlar */
(function () {
  'use strict';
  const { Meter, ClickPlan, TapTempo, Store, Song, ROOT, newId } = Core, Eng = Ses.Engine;
  const VERSION = '1.4 (iPhone)', KEY = 'onurbpm.data', KMIX = 'onurbpm.mix', LENGTHS = [2, 4, 8, 16, 0, -1, -2, -3, -4, -5, -6]; // 0: sürekli · eksi: dolu/boş ölçü
  const GAPS = { '-1': [1, 3], '-2': [2, 2], '-3': [3, 1], '-4': [4, 4], '-5': [2, 6], '-6': [1, 7] };
  const root = document.getElementById('app'), layer = document.getElementById('layer');

  // ---------- küçük yardımcılar
  function h(tag, a, ...kids) {
    const e = document.createElement(tag);
    for (const k in a || {}) {
      const v = a[k];
      if (k === 'on') for (const ev in v) e.addEventListener(ev, v[ev]);
      else if (k === 'class') e.className = v;
      else if (v === true) e.setAttribute(k, '');
      else if (v !== false && v != null) e.setAttribute(k, v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) e.append(c);
    return e;
  }
  const btn = (t, cls, fn, a) => h('button', Object.assign({ type: 'button', class: 'btn ' + (cls || ''), on: { click: fn } }, a), t);
  const fmt1 = b => b.toFixed(1).replace('.', ',');
  const fmtBpm = b => { const r = Meter.round1(b); return Number.isInteger(r) ? String(r) : fmt1(r); };
  const parseBpm = s => /^\s*\d+([.,]\d*)?\s*$/.test(s) ? parseFloat(s.trim().replace(',', '.')) : NaN;
  const vis = (e, on) => { e.hidden = !on; };
  let toastT;
  function toast(s) {
    const t = document.getElementById('toast');
    t.textContent = s; t.classList.add('on'); clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove('on'), 2600);
  }
  const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }

  const store = new Store(t => { if (!lsSet(KEY, t)) toast('Kaydedilemedi: telefonda yer yok ya da gizli sekme açık'); });
  const raw = lsGet(KEY);
  if (raw) { try { store.fromJson(raw); } catch (e) { lsSet(KEY + '.bozuk', raw); } }
  Eng.mix = lsGet(KMIX) === '1';
  Eng.onFail = () => { idle(); toast('Ses açılamadı. Uzunluk düğmesine bir daha dokun.'); };

  // ---------- pencereler
  function sheet(title, body, buttons) {
    const old = layer.firstChild; if (old) old.remove();
    const close = () => { box.remove(); };
    const box = h('div', { class: 'dim', on: { click: e => { if (e.target === box) close(); } } },
      h('div', { class: 'dlg', role: 'dialog', 'aria-modal': 'true', 'aria-label': title || 'Onay' },
        title && h('h2', {}, title), body, buttons && h('div', { class: 'dbtns' }, buttons(close))));
    layer.append(box);
    return close;
  }
  function menu(title, items) {
    let close;
    close = sheet(title, h('div', { class: 'items' }, items.map(([t, fn]) =>
      h('button', { type: 'button', on: { click: () => { close(); fn(); } } }, t))), c => [btn('Vazgeç', 'flat', c)]);
  }
  const confirm_ = (msg, yes, fn) => sheet('', h('p', {}, msg), c => [btn('İptal', 'flat', c), btn(yes, 'flat amb', () => { c(); fn(); })]);
  const info = (t, msg) => sheet(t, h('p', {}, msg), c => [btn('Tamam', 'flat amb', c)]);
  function prompt_(title, init, fn) {
    const i = h('input', { class: 'field', type: 'text', value: init || '', autocapitalize: 'sentences', autocomplete: 'off', enterkeyhint: 'done', 'aria-label': title });
    let close; const ok = () => { const s = i.value.trim(); if (s) { close(); fn(s); } };
    i.addEventListener('keydown', e => { if (e.key === 'Enter') ok(); });
    close = sheet(title, i, c => [btn('İptal', 'flat', c), btn('Tamam', 'flat amb', ok)]);
    i.focus(); i.setSelectionRange(i.value.length, i.value.length);
  }

  // ---------- gezinme
  const stack = []; let idle = () => {}, gen = 0;
  function show(...kids) { gen++; root.replaceChildren(...kids); }
  function open(fn) { Eng.stop(); wake(false); stack.push(fn); fn(); }
  function back() { Eng.stop(); wake(false); if (stack.length > 1) stack.pop(); stack[stack.length - 1](); }
  const refresh = () => stack[stack.length - 1]();
  const head = (title, isBack, rt, rf, aria) => h('header', {},
    isBack && h('button', { type: 'button', class: 'back', 'aria-label': 'Geri', on: { click: back } }, '‹'),
    h('h1', {}, title), rt && btn(rt, 'small', rf, { 'aria-label': aria || rt }));

  let lock = null, wantLock = false;
  async function wake(on) {
    wantLock = on;
    try {
      if (on && !lock && navigator.wakeLock) {
        const l = await navigator.wakeLock.request('screen');
        if (wantLock && !lock) { lock = l; l.addEventListener('release', () => { if (lock === l) lock = null; }); } else l.release();
      } else if (!on && lock) { const l = lock; lock = null; l.release(); }
    } catch (e) { /* ekranı açık tutma desteklenmiyor */ }
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden && Eng.playing) { Eng.stop(); idle(); } });

  /** Dokun = tap, basılı tut = hold (iPhone'da uzun basma olayı yok, elle ölçülür). */
  function pressable(el, tap, hold) {
    let t = 0, sx = 0, sy = 0, held = false;
    const cancel = () => { clearTimeout(t); t = 0; };
    el.addEventListener('pointerdown', e => {
      held = false; sx = e.clientX; sy = e.clientY; cancel();
      if (e.button === 0) t = setTimeout(() => { held = true; t = 0; hold(); }, 480);
    });
    el.addEventListener('pointermove', e => { if (t && Math.hypot(e.clientX - sx, e.clientY - sy) > 10) cancel(); });
    for (const n of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(n, cancel);
    el.addEventListener('contextmenu', e => { e.preventDefault(); if (!held) { cancel(); held = true; hold(); } });
    el.addEventListener('click', e => { cancel(); if (held && e.detail) { held = false; return; } held = false; tap(); });
    return el;
  }

  // ---------- klasör ekranı
  const folderScreen = id => () => {
    const f = store.folder(id);
    if (!f) { stack.pop(); return refresh(); }
    const isRoot = id === ROOT, subs = store.children(id), list = h('div', { class: 'list' });
    for (const s of subs) list.append(pressable(h('button', { type: 'button', class: 'row' },
      h('span', { class: 'ic', 'aria-hidden': 'true' }, '📁'), h('span', { class: 'nm' }, s.name), h('span', { class: 'dimt' }, store.summary(s))),
      () => open(folderScreen(s.id)), () => folderMenu(s)));
    for (const sid of f.songs) {
      const s = store.songs.get(sid); if (!s) continue;
      list.append(pressable(h('button', { type: 'button', class: 'row' },
        h('span', { class: 'nm' }, s.name, s.note.trim() && h('small', {}, s.note.trim())),
        h('span', { class: 'rt' }, h('b', {}, fmtBpm(s.bpm)), h('small', {}, Song.meterText(s)))),
        () => open(playScreen(s.id, f.id)), () => songMenu(s, f)));
    }
    if (!subs.length && !f.songs.length) list.append(h('p', { class: 'empty' }, isRoot
      ? 'Henüz bir şey yok.\n\nÖnce bir klasör aç (ör. grubun adı), sonra içine şarkıları ekle.\nŞarkıya dokununca metronomu çalar.'
      : 'Bu liste boş.\nAşağıdan şarkı ya da alt klasör ekle.'));
    show(head(isRoot ? 'Onur BPM' : f.name, !isRoot, '⋮', mainMenu, 'Menü'), h('main', {}, list),
      h('footer', {}, btn('+ Şarkı', 'amb-bg', () => addSong(f)),
        btn('+ Klasör', '', () => prompt_('Yeni klasör / liste adı', '', s => { store.addFolder(f.id, s); refresh(); }))));
  };

  function addSong(f) {
    const others = [...store.songs.values()].filter(s => !f.songs.includes(s.id));
    const fresh = () => open(editScreen(null, f.id));
    if (!others.length) return fresh();
    menu('Şarkı ekle', [['Yeni şarkı', fresh], ['Kayıtlı bir şarkıyı bu listeye ekle', () => {
      others.sort((a, b) => a.name.localeCompare(b.name, 'tr'));
      menu('Hangi şarkı?', others.map(s => [s.name + '  ·  ' + fmtBpm(s.bpm) + '  ·  ' + Song.meterText(s),
        () => { f.songs.push(s.id); store.save(); refresh(); }]));
    }]]);
  }
  function songMenu(s, f) {
    menu(s.name, [['Düzenle', () => open(editScreen(s.id, f.id))],
      ['Yukarı taşı', () => { store.moveSong(f, s.id, -1); refresh(); }],
      ['Aşağı taşı', () => { store.moveSong(f, s.id, 1); refresh(); }],
      ['Başka listeye de ekle', () => {
        const t = store.folders.filter(x => !x.songs.includes(s.id));
        if (!t.length) return toast('Eklenecek başka liste yok. Önce yeni bir klasör aç.');
        menu('Hangi listeye?', t.map(x => [x.id === ROOT ? 'Ana liste' : store.path(x), () => { x.songs.push(s.id); store.save(); toast('Eklendi'); refresh(); }]));
      }],
      ['Sil', () => {
        const all = () => { store.deleteSong(s.id); refresh(); };
        if (store.countOf(s.id) < 2) return confirm_('«' + s.name + '» silinsin mi?', 'Sil', all);
        menu('«' + s.name + '» birden çok listede', [['Yalnız bu listeden çıkar', () => { store.removeFrom(f, s.id); refresh(); }],
          ['Her yerden sil', () => confirm_('«' + s.name + '» bütün listelerden silinsin mi?', 'Sil', all)]]);
      }]]);
  }
  function folderMenu(f) {
    menu(f.name, [['Yeniden adlandır', () => prompt_('Klasör adı', f.name, s => { f.name = s; store.save(); refresh(); })],
      ['Yukarı taşı', () => { store.moveFolder(f, -1); refresh(); }],
      ['Aşağı taşı', () => { store.moveFolder(f, 1); refresh(); }],
      ['Sil', () => confirm_('«' + f.name + '» klasörü ve içindeki alt klasörler silinsin mi?\nYalnız bu klasörde bulunan şarkılar da silinir.', 'Sil', () => { store.deleteFolder(f); refresh(); })]]);
  }

  // ---------- ana menü, yedek
  function mainMenu() {
    menu('Onur BPM', [['Listeyi dosyaya yedekle', exportFile], ['Yedekten geri yükle', () => document.getElementById('file').click()],
      ['Ses: ' + (Eng.mix ? 'müziğin üstüne biniyor' : 'sessiz modda da duyuluyor'), soundMenu],
      ['Hakkında', () => info('Onur BPM ' + VERSION, store.songs.size + ' şarkı, ' + (store.folders.length - 1) + ' klasör kayıtlı.\n\nŞarkıya dokun: metronom çalar.\nŞarkıya ya da klasöre basılı tut: düzenle, taşı, sil.')]]);
  }
  function soundMenu() {
    const set = v => () => { Eng.mix = v; lsSet(KMIX, v ? '1' : '0'); toast(v ? 'Tık müziğin üstüne biner. Telefon sessizdeyse duyulmaz.' : 'Tık sessiz modda da duyulur. Çalan müziği durdurur.'); };
    menu('Tık sesi nasıl çalsın?', [['Sessiz modda da duyulsun (çalan müzik durur)', set(false)], ['Spotify\'ın üstüne binsin (telefon sessizdeyse duyulmaz)', set(true)]]);
  }
  async function exportFile() {
    const d = new Date(), p = n => String(n).padStart(2, '0');
    const name = 'onurbpm_yedek_' + d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()), text = store.toJson();
    if (navigator.canShare && navigator.maxTouchPoints > 0) {
      for (const [ext, type] of [['.json', 'application/json'], ['.txt', 'text/plain']]) {
        const files = [new File([text], name + ext, { type })];
        if (!navigator.canShare({ files })) continue;
        try { await navigator.share({ files }); return; } catch (e) { if (e.name === 'AbortError') return; break; }
      }
    }
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = h('a', { href: url, download: name + '.json' }); document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  document.getElementById('file').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const text = await f.text(), probe = new Store(); probe.fromJson(text);
      confirm_('Şu anki liste silinecek; yedekteki ' + probe.songs.size + ' şarkı ve ' + (probe.folders.length - 1) + ' klasör yüklenecek. Emin misin?', 'Yükle', () => {
        store.fromJson(text); store.save(); stack.length = 0; open(folderScreen(ROOT)); toast('Yedek yüklendi');
      });
    } catch (x) { toast('Bu dosya bir Onur BPM yedeği değil'); }
    e.target.value = '';
  });

  // ---------- çalma ekranı
  function playScreen(sid, fid) {
    let first = true;
    return () => { const a = first; first = false; buildPlay(sid, fid, a); };
  }
  function buildPlay(sid, fid, auto) {
    const s = store.songs.get(sid);
    if (!s) { stack.pop(); return refresh(); }
    const n = Song.intervals(s).length, dots = [];
    for (let i = 0; i < Math.min(n, 16); i++) dots.push(h('i'));
    const dotBox = h('div', { class: 'dots', 'aria-hidden': 'true' }, dots);
    const counter = h('div', { class: 'cnt' }, '\u00a0');
    const lit = k => dots.forEach((d, i) => d.classList.toggle('on', i === k));
    const stopB = btn('❚❚   Durdur', 'red big', () => { Eng.stop(); idle(); }, { hidden: true });
    let my;
    const rest = () => { lit(-1); dotBox.classList.remove('quiet'); counter.textContent = '\u00a0'; vis(stopB, false); wake(false); };
    const lens = LENGTHS.map(b => b < 0
      ? btn(GAPS[b][0] + '\u00a0dolu ' + GAPS[b][1] + '\u00a0boş', 'gapb', () => play(b))
      : btn(b ? String(b) : 'Sürekli', b ? 'len' : 'loop', () => play(b)));
    const mark = () => LENGTHS.forEach((b, i) => { lens[i].classList.toggle('sel', b === store.lastBars); lens[i].setAttribute('aria-pressed', b === store.lastBars); });
    function play(bars) {
      if (store.lastBars !== bars) { store.lastBars = bars; store.save(); }
      mark(); lit(-1); dotBox.classList.remove('quiet'); counter.textContent = '\u00a0'; vis(stopB, bars <= 0); wake(true);
      idle = () => { if (my === gen) rest(); };
      const plan = new ClickPlan(Song.intervals(s));
      if (bars < 0) plan.gap(...GAPS[bars]);
      Eng.start(plan, bars, idle);
      const tok = Eng.token;
      (function tick() {
        if (my !== gen || tok !== Eng.token) return;
        const k = Eng.current();
        if (k >= 0) { lit(k % n); const quiet = !plan.audible(k); dotBox.classList.toggle('quiet', quiet); counter.textContent = (quiet ? 'boş   ·   ' : '') + 'ölçü ' + (Math.floor(k / n) + 1) + '   ·   vuruş ' + (k % n + 1); }
        requestAnimationFrame(tick);
      })();
    }
    mark();
    let mode = null;
    if (s.den === 8) {
      const sw = want => () => {
        if (want === s.big) return;
        const g = Song.groups(s), e = Meter.toEighth(s.bpm, s.big, g);
        s.big = want; s.groups = g; s.bpm = Core.clampBpm(Meter.fromEighth(e, want, g));
        store.save(); Eng.stop(); wake(false); refresh();
      };
      mode = h('div', { class: 'two' }, btn('Sekizlik', s.big ? '' : 'sel', sw(false)), btn('Büyük vuruş', s.big ? 'sel' : '', sw(true)));
    }
    show(head(s.name, true, 'Düzenle', () => open(editScreen(sid, fid))),
      h('main', { class: 'play' }, h('div', { class: 'bpm' }, fmtBpm(s.bpm)),
        h('div', { class: 'unit' }, 'BPM  ·  ' + Song.meterText(s) + (s.den === 8 ? (s.big ? '  ·  büyük vuruş' : '  ·  sekizlik') : '')),
        s.note.trim() && h('div', { class: 'note' }, s.note.trim()),
        dotBox, counter, mode, h('div', { class: 'grow' }),
        h('div', { class: 'q' }, 'Kaç ölçü çalsın?'), h('div', { class: 'lens' }, lens.slice(0, 4)), h('div', { class: 'lens loops' }, lens[4]), h('div', { class: 'lens loops' }, lens.slice(5, 8)), h('div', { class: 'lens loops' }, lens.slice(8))),
      h('div', { class: 'stopbar' }, stopB));
    my = gen; idle = () => { if (my === gen) rest(); };
    if (auto) play(store.lastBars);
  }

  // ---------- düzenleme ekranı
  const editScreen = (sid, fid) => () => {
    const o = sid ? store.songs.get(sid) : null;
    let num = o ? o.num : 4, den = o ? o.den : 4, big = !!(o && o.den === 8 && o.big), tap;
    const lab = (t, el) => h('label', { class: 'lab' }, h('span', {}, t), el);
    const name = h('input', { class: 'field', type: 'text', placeholder: 'ör. Que Sera Sera', autocapitalize: 'sentences', autocomplete: 'off', value: o ? o.name : '' });
    const bpm = h('input', { class: 'field bpmf', type: 'text', inputmode: 'decimal', placeholder: '120', autocomplete: 'off', 'aria-label': 'BPM', value: o ? fmt1(o.bpm) : '' });
    const step = d => () => { let b = parseBpm(bpm.value); if (isNaN(b)) b = 120; bpm.value = fmt1(Math.max(20, Math.min(400, Meter.round1(b + d)))); };
    const hint = h('p', { class: 'hint' }), area = h('div', { class: 'tap', role: 'button', 'aria-label': 'Tap tempo alanı' }, 'DOKUN'), tinfo = h('span', { class: 'dimt' });
    const clear = () => { tap.reset(); area.textContent = 'DOKUN'; tinfo.textContent = 'Henüz dokunuş yok'; };
    const numT = h('b', { class: 'num' }), dens = [2, 4, 8, 16].map(d => btn(String(d), 'den', () => { den = d; if (d !== 8) big = false; sync(); }));
    const e8 = btn('Sekizlik', '', () => setBig(false)), bg = btn('Büyük vuruş', '', () => setBig(true));
    // "tel" klavyesinde + işareti vardır; sayı klavyesinde yoktur
    const groups = h('input', { class: 'field', type: 'text', inputmode: 'tel', placeholder: '2+2+3', autocomplete: 'off', value: Meter.formatGroups(o && o.den === 8 ? Song.groups(o) : Meter.defaultGroups(num)) });
    const pg = lab('Gruplama (büyük vuruşlar) — ör. 3+3 ya da 2+2+3', groups);
    const p8 = h('div', {}, h('div', { class: 'lab' }, h('span', {}, 'Tık neyi saysın?')), h('div', { class: 'two' }, e8, bg), pg);
    const note = h('textarea', { class: 'field', rows: 2, placeholder: 'ör. girişte 2 ölçü davul', autocapitalize: 'sentences' });
    note.value = o ? o.note : '';

    function sync() {
      numT.textContent = num; dens.forEach((b, i) => b.classList.toggle('sel', [2, 4, 8, 16][i] === den));
      const is8 = den === 8; vis(p8, is8); vis(pg, is8 && big); e8.classList.toggle('sel', !big); bg.classList.toggle('sel', big);
      let pat = null;
      if (is8 && big) {
        const g = Meter.parseGroups(groups.value, num);
        if (!g) hint.textContent = 'Gruplamanın toplamı ' + num + ' olmalı.';
        else if (Meter.even(g)) hint.textContent = 'BPM = büyük vuruşun hızı (ölçüde ' + g.length + ' tık).';
        else { pat = g; hint.textContent = 'Aksak ölçü: BPM = sekizliğin hızı. Tık büyük vuruşlarda çalar (' + Meter.formatGroups(g) + "). Dokunurken ölçünün 1'inden başla ve büyük vuruşlara dokun."; }
      } else hint.textContent = is8 ? 'BPM = sekizliğin hızı (ölçüde ' + num + ' tık).' : 'BPM = tıkın hızı (ölçüde ' + num + ' tık, ilki vurgulu).';
      tap = new TapTempo(pat); clear();
    }
    const setNum = d => () => { if (num + d < 1 || num + d > 32) return; num += d; groups.value = Meter.formatGroups(Meter.defaultGroups(num)); regroup(); };
    function setBig(want) {
      if (want === big) return;
      let g = Meter.parseGroups(groups.value, num);
      if (!g) { g = Meter.defaultGroups(num); groups.value = Meter.formatGroups(g); }
      lastG = g;
      const b = parseBpm(bpm.value);
      if (!isNaN(b)) bpm.value = fmt1(Math.max(20, Math.min(400, Meter.fromEighth(Meter.toEighth(b, big, g), want, g))));
      big = want; sync();
    }
    // gruplama değişince sekizliğin hızı sabit kalır, BPM ona göre çevrilir (3+3+3'te 80 → 2+2+2+3'te 240)
    let lastG = Meter.parseGroups(groups.value, num);
    function regroup() {
      const g = Meter.parseGroups(groups.value, num), b = parseBpm(bpm.value);
      if (g && lastG && big && !isNaN(b)) {
        const v = Meter.fromEighth(Meter.toEighth(b, true, lastG), true, g);
        if (Math.abs(v - b) > 1e-9) bpm.value = fmt1(Math.max(20, Math.min(400, v)));
      }
      if (g) lastG = g;
      sync();
    }
    groups.addEventListener('input', regroup);
    let flash;
    area.addEventListener('pointerdown', e => {
      e.preventDefault(); if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      const again = tap.tap(e.timeStamp / 1000), c = tap.count, b = tap.bpm();
      if (c >= 2 && b >= 20 && b <= 400) { bpm.value = fmt1(b); area.textContent = fmt1(b); }
      else area.textContent = c >= 2 ? (b > 400 ? 'çok hızlı' : 'çok yavaş') : 'DOKUN';
      tinfo.textContent = again ? 'Ara verildi, ölçüm yeniden başladı · 1 dokunuş' : c + ' dokunuş';
      area.classList.add('hit'); clearTimeout(flash); flash = setTimeout(() => area.classList.remove('hit'), 70);
    });
    // iPhone: hızlı dokunuşta yakınlaştırma, büyüteç ve kaydırma olmasın
    for (const n of ['touchstart', 'touchmove', 'touchend']) area.addEventListener(n, e => e.preventDefault(), { passive: false });

    function save() {
      const nm = name.value.trim(), b = parseBpm(bpm.value);
      if (!nm) { toast('Şarkı adını yaz'); return name.focus(); }
      if (isNaN(b) || b < 20 || b > 400) return toast('BPM 20 ile 400 arasında olmalı');
      let g = null;
      if (den === 8) {
        g = Meter.parseGroups(groups.value, num);
        if (!g && big) return toast('Gruplamanın toplamı ' + num + ' olmalı (ör. ' + Meter.formatGroups(Meter.defaultGroups(num)) + ')');
        g = g || Meter.defaultGroups(num);
      }
      let s = o;
      if (!s) { s = { id: newId() }; store.songs.set(s.id, s); (store.folder(fid) || store.folder(ROOT)).songs.push(s.id); }
      Object.assign(s, { name: nm, bpm: Meter.round1(b), num, den, big: den === 8 && big, groups: g, note: note.value.trim() });
      toast('Kaydedildi'); store.save(); back();
    }
    show(head(o ? 'Şarkıyı düzenle' : 'Yeni şarkı', true, 'Kaydet', save), h('main', { class: 'edit' },
      lab('Şarkı adı', name), h('div', { class: 'lab' }, h('span', {}, 'BPM (metronom)')),
      h('div', { class: 'bpmr' }, btn('− 0,1', '', step(-0.1)), bpm, btn('+ 0,1', '', step(0.1))), hint,
      h('div', { class: 'lab' }, h('span', {}, 'Tap tempo — şarkıyı dinlerken ritimle dokun, istediğin kadar')), area,
      h('div', { class: 'tapr' }, tinfo, btn('Sıfırla', 'small', () => clear())),
      h('div', { class: 'lab' }, h('span', {}, 'Ölçü birimi')),
      h('div', { class: 'meter' }, btn('−', 'pm', setNum(-1), { 'aria-label': 'Üst sayıyı azalt' }), numT, btn('+', 'pm', setNum(1), { 'aria-label': 'Üst sayıyı artır' }), h('span', { class: 'sl' }, '/'), dens),
      p8, lab('Not (isteğe bağlı)', note), btn('Kaydet', 'amb-bg big', save)));
    sync();
  };

  // ---------- kurulum ekranı (iPhone'da Safari'den açılınca)
  const ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  function installScreen() {
    const share = document.getElementById('share').content;
    show(h('main', { class: 'inst' }, h('img', { src: 'simge-180.png', alt: '', width: 96, height: 96 }), h('h1', {}, 'Onur BPM'),
      h('p', {}, 'Bir kez ana ekrana ekle; sonra uygulama gibi simgesinden açılır, internetsiz de çalışır.'),
      h('ol', {}, h('li', {}, h('span', {}, 'Bu sayfayı ', h('b', {}, 'Safari'), "'de aç.")),
        h('li', {}, h('span', {}, h('b', {}, 'Paylaş'), ' düğmesine ', share.cloneNode(true), ' dokun. Görünmüyorsa önce ', h('b', {}, '•••'), ' düğmesine dokun.')),
        h('li', {}, h('span', {}, 'Listeyi aşağı kaydır, ', h('b', {}, 'Ana Ekrana Ekle'), "'yi seç.")),
        h('li', {}, h('span', {}, h('b', {}, 'Web Uygulaması Olarak Aç'), ' seçeneği çıkarsa açık kalsın; ', h('b', {}, 'Ekle'), "'ye dokun."))),
      h('p', { class: 'warn' }, 'Şarkılarını eklemeden önce bunu yap. Buraya, tarayıcıya yazdığın liste ana ekrandaki uygulamaya geçmez.'),
      btn('Yalnız denemek istiyorum', '', () => { stack.length = 0; open(folderScreen(ROOT)); })));
  }

  open(ios && !installed ? installScreen : folderScreen(ROOT));
  if (installed && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
})();
