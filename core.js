/* Onur BPM — hesap çekirdeği (Android sürümündeki Meter / ClickPlan / TapTempo / Store ile aynı kurallar). */
(function (g) {
  'use strict';
  const round1 = v => Math.floor(v * 10 + 0.5) / 10;
  const Meter = {
    round1,
    defaultGroups(num) {
      if (num <= 3) return [num];
      if (num % 3 === 0) return Array(num / 3).fill(3);
      const k = Math.floor(num / 2), a = Array(k).fill(2);
      if (num % 2) a[k - 1] = 3;
      return a;
    },
    parseGroups(s, num) {
      if (s == null) return null;
      const l = String(s).split(/[^0-9]+/).filter(Boolean).map(Number);
      if (!l.length || l.some(v => v < 1 || v > 32) || l.reduce((a, b) => a + b, 0) !== num) return null;
      return l;
    },
    formatGroups: a => a.join('+'),
    even: a => a.every(v => v === a[0]),
    barIntervals(bpm, num, den, big, groups) {
      const beat = 60 / bpm;
      if (den === 8 && big && groups && groups.length) {
        const ev = Meter.even(groups);
        return groups.map(v => ev ? beat : beat * v);
      }
      return Array(num).fill(beat);
    },
    toEighth: (bpm, big, a) => big && a && Meter.even(a) ? bpm * a[0] : bpm,
    fromEighth: (e, big, a) => big && a && Meter.even(a) ? e / a[0] : e
  };

  class ClickPlan {
    constructor(iv) {
      this.n = iv.length; this.cum = []; let t = 0;
      for (const d of iv) { this.cum.push(t); t += d; }
      this.barSec = t;
    }
    timeOf(k) { return Math.floor(k / this.n) * this.barSec + this.cum[k % this.n]; }
    /** Dolu / boş: on ölçü duyulur, off ölçü susar; sayım hiç durmaz. */
    gap(on, off) { this.on = on; this.off = off; return this; }
    audible(k) { return !this.off || Math.floor(k / this.n) % (this.on + this.off) < this.on; }
    accent(k) { return k % this.n === 0; }
    clickAt(t) {
      if (t < 0) return -1;
      const bar = Math.floor(t / this.barSec), x = t - bar * this.barSec;
      let i = this.n - 1;
      while (i > 0 && this.cum[i] > x + 1e-9) i--;
      return bar * this.n + i;
    }
  }

  class TapTempo {
    constructor(pattern) { this.p = pattern && pattern.length ? pattern.slice() : [1]; this.reset(); }
    reset() { this.xs = []; this.ts = []; this.pos = 0; this.x = 0; }
    get count() { return this.xs.length; }
    add(x, t) { this.xs.push(x); this.ts.push(t); this.x = x; }
    /** true: ölçüm bu dokunuşla yeniden başladı */
    tap(t) {
      if (!this.count) { this.add(0, t); return false; }
      const d = t - this.ts[this.count - 1];
      if (d < 0.06) return false;
      const per = this.period(); let again = false;
      if (this.p.length === 1) {
        let k = 1;
        if (!isNaN(per)) {
          k = Math.max(1, Math.round(d / per));
          if (d > 8 || (k > 4 && d > 2)) again = true;
        } else if (d > 3) again = true;
        if (!again) this.add(this.x + k, t);
      } else {
        const step = this.p[this.pos % this.p.length];
        if (d > 6 || (!isNaN(per) && d > 4 * per * step && d > 2)) again = true;
        if (!again) { this.pos++; this.add(this.x + step, t); }
      }
      if (again) { this.reset(); this.add(0, t); }
      return again;
    }
    period() {
      const n = this.count;
      if (n < 2) return NaN;
      let mx = 0, mt = 0;
      for (let i = 0; i < n; i++) { mx += this.xs[i]; mt += this.ts[i]; }
      mx /= n; mt /= n;
      let a = 0, b = 0;
      for (let i = 0; i < n; i++) { const dx = this.xs[i] - mx; a += dx * dx; b += dx * (this.ts[i] - mt); }
      const p = a > 0 ? b / a : NaN;
      return p > 0 ? p : NaN;
    }
    bpm() { const p = this.period(); return isNaN(p) ? 0 : 60 / p; }
  }

  const ROOT = 'root';
  const clampBpm = v => typeof v !== 'number' || isNaN(v) ? 120 : round1(Math.max(20, Math.min(400, v)));
  const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), b => b.toString(16).padStart(2, '0')).join('');

  class Store {
    constructor(persist) { this.persist = persist || (() => {}); this.songs = new Map(); this.folders = []; this.lastBars = 4; this.ensureRoot(); }
    ensureRoot() { if (!this.folder(ROOT)) this.folders.unshift({ id: ROOT, name: 'Onur BPM', parent: null, songs: [] }); }
    save() { this.persist(this.toJson()); }
    toJson() {
      return JSON.stringify({
        uygulama: 'metronom', version: 1, lastBars: this.lastBars,
        songs: [...this.songs.values()].map(s => {
          const j = { id: s.id, name: s.name, bpm: s.bpm, num: s.num, den: s.den, big: s.big };
          if (s.groups) j.groups = Meter.formatGroups(s.groups);
          j.note = s.note || ''; return j;
        }),
        folders: this.folders.map(f => {
          const j = { id: f.id, name: f.name };
          if (f.parent != null) j.parent = f.parent;
          j.songs = f.songs.slice(); return j;
        })
      }, null, 1);
    }
    /** Geçersiz veri hata fırlatır; o durumda eldeki veri değişmez. */
    fromJson(text) {
      const o = JSON.parse(text), ns = new Map(), nf = [];
      if (!o || !Array.isArray(o.songs) || !Array.isArray(o.folders)) throw new Error('biçim');
      const str = v => v == null ? '' : String(v);
      for (const j of o.songs) {
        if (!j || !j.id) throw new Error('şarkı');
        const num = Math.max(1, Math.min(32, Math.trunc(Number(j.num)) || 4));
        const den = [2, 4, 8, 16].includes(Number(j.den)) ? Number(j.den) : 4;
        ns.set(str(j.id), { id: str(j.id), name: str(j.name), bpm: clampBpm(Number(j.bpm)), num, den,
          big: j.big === true, groups: j.groups != null ? Meter.parseGroups(j.groups, num) : null, note: str(j.note) });
      }
      for (const j of o.folders) {
        if (!j || !j.id) throw new Error('klasör');
        const ids = [];
        for (const id of j.songs || []) if (ns.has(str(id)) && !ids.includes(str(id))) ids.push(str(id));
        nf.push({ id: str(j.id), name: str(j.name), parent: j.parent != null ? str(j.parent) : null, songs: ids });
      }
      this.songs = ns; this.folders = nf;
      this.lastBars = [-6, -5, -4, -3, -2, -1, 0, 2, 4, 8, 16].includes(o.lastBars) ? o.lastBars : 4;
      this.ensureRoot();
      for (const f of this.folders) {
        if (f.id === ROOT) { f.parent = null; continue; }
        // üstü olmayan ya da kendi içine dönen klasör köke bağlanır
        const seen = new Set([f.id]); let c = f;
        while (c && c.id !== ROOT) {
          c = c.parent == null ? null : this.folder(c.parent);
          if (c && seen.has(c.id)) c = null;
          if (c) seen.add(c.id);
        }
        if (!c) f.parent = ROOT;
      }
    }
    folder(id) { return this.folders.find(f => f.id === id) || null; }
    children(id) { return this.folders.filter(f => f.parent === id); }
    path(f) {
      let s = f.name, c = f, guard = 0;
      while (c.parent != null && guard++ < 50) { c = this.folder(c.parent); if (!c || c.id === ROOT) break; s = c.name + ' › ' + s; }
      return s;
    }
    addFolder(parent, name) { const f = { id: newId(), name, parent, songs: [] }; this.folders.push(f); this.save(); return f; }
    moveFolder(f, dir) {
      const sib = this.children(f.parent), o = sib[sib.indexOf(f) + dir];
      if (!o) return;
      const a = this.folders.indexOf(f), b = this.folders.indexOf(o);
      this.folders[a] = o; this.folders[b] = f; this.save();
    }
    moveSong(f, id, dir) {
      const i = f.songs.indexOf(id), j = i + dir;
      if (i < 0 || j < 0 || j >= f.songs.length) return;
      f.songs[i] = f.songs[j]; f.songs[j] = id; this.save();
    }
    countOf(id) { return this.folders.filter(f => f.songs.includes(id)).length; }
    dropOrphans() { for (const id of [...this.songs.keys()]) if (!this.countOf(id)) this.songs.delete(id); }
    removeFrom(f, id) { f.songs = f.songs.filter(x => x !== id); this.dropOrphans(); this.save(); }
    deleteSong(id) { for (const f of this.folders) f.songs = f.songs.filter(x => x !== id); this.songs.delete(id); this.save(); }
    deleteFolder(f) {
      if (f.id === ROOT) return;
      const all = new Set(), go = x => { if (all.has(x)) return; all.add(x); this.children(x.id).forEach(go); };
      go(f); this.folders = this.folders.filter(x => !all.has(x)); this.dropOrphans(); this.save();
    }
    summary(f) {
      const a = [], n = f.songs.length, k = this.children(f.id).length;
      if (n) a.push(n + ' şarkı'); if (k) a.push(k + ' klasör');
      return a.join(', ') || 'boş';
    }
  }
  const Song = {
    groups: s => s.groups && s.groups.length ? s.groups : Meter.defaultGroups(s.num),
    intervals: s => Meter.barIntervals(s.bpm, s.num, s.den, s.den === 8 && s.big, Song.groups(s)),
    meterText: s => s.num + '/' + s.den + (s.den === 8 && s.big ? ' (' + Meter.formatGroups(Song.groups(s)) + ')' : '')
  };
  g.Core = { Meter, ClickPlan, TapTempo, Store, Song, ROOT, clampBpm, newId };
})(typeof window !== 'undefined' ? window : globalThis);
