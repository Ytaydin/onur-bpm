/* Onur BPM — ses motoru. Tıklar ses donanımının saatine göre ileriye yazılır; zamanlayıcı yalnız sırayı besler, tempo kaymaz. */
(function (g) {
  'use strict';
  const LEAD = 0.12, AHEAD = 1.2;

  function wave(ctx, freq, dur, amp) {
    const sr = ctx.sampleRate, n = Math.floor(sr * dur), b = ctx.createBuffer(1, n, sr), w = b.getChannelData(0);
    const tau = dur / 4, at = Math.max(1, Math.floor(sr / 2000));
    for (let i = 0; i < n; i++) {
      const t = i / sr; let e = Math.exp(-t / tau);
      if (i < at) e *= i / at;
      if (n - i < at * 4) e *= (n - i) / (at * 4);
      w[i] = Math.sin(2 * Math.PI * freq * t) * e * amp;
    }
    return b;
  }

  /** Bir çalma: feed(limit) limit anına kadar olan tıkları kuyruğa yazar. */
  class Run {
    constructor(ctx, plan, bars, t0) {
      this.ctx = ctx; this.plan = plan; this.k = 0;
      this.total = bars > 0 ? bars * plan.n : Infinity;
      this.f0 = Math.round(t0 * ctx.sampleRate);
      this.out = ctx.createGain(); this.out.connect(ctx.destination);
      this.acc = wave(ctx, 1760, 0.040, 0.95); this.nor = wave(ctx, 1100, 0.030, 0.60);
    }
    at(k) { return (this.f0 + Math.round(this.plan.timeOf(k) * this.ctx.sampleRate)) / this.ctx.sampleRate; }
    get end() { return this.total === Infinity ? Infinity : this.at(this.total - 1) + 0.05; }
    feed(limit) {
      while (this.k < this.total && this.at(this.k) < limit) {
        if (!this.plan.audible(this.k)) { this.k++; continue; }
        const s = this.ctx.createBufferSource();
        s.buffer = this.plan.accent(this.k) ? this.acc : this.nor;
        s.connect(this.out); s.start(this.at(this.k)); this.k++;
      }
    }
    current(now) {
      const k = this.plan.clickAt(now - this.f0 / this.ctx.sampleRate + 1e-6);
      return Math.min(k, this.total - 1);
    }
  }

  const Engine = {
    ctx: null, run: null, timer: 0, token: 0, playing: false, mix: false, onFail: null,
    session(type) { try { if (navigator.audioSession) navigator.audioSession.type = type; } catch (e) { /* desteklenmiyor */ } },
    /** Dokunuşun içinden çağrılmalı (iPhone sesi yalnız dokunuşla açar). */
    start(plan, bars, onFinish) {
      this.stop();
      const my = ++this.token; this.playing = true;
      // playback: sessiz modda da duyulur, başka müziği susturur · ambient: müziğin üstüne biner, sessiz modda duyulmaz
      this.session(this.mix ? 'ambient' : 'playback');
      const AC = g.AudioContext || g.webkitAudioContext;
      if (this.ctx && this.ctx.state !== 'running' && this.ctx.state !== 'suspended') { try { this.ctx.close(); } catch (e) { /* zaten kapalı */ } this.ctx = null; }
      if (!this.ctx) this.ctx = new AC({ latencyHint: 'interactive' });
      const ctx = this.ctx;
      const go = () => {
        if (my !== this.token || this.run) return;
        const r = this.run = new Run(ctx, plan, bars, ctx.currentTime + LEAD);
        const pump = () => {
          if (my !== this.token) return;
          r.feed(ctx.currentTime + AHEAD);
          if (ctx.currentTime > r.end + 0.1) { this.stop(); if (onFinish) onFinish(); }
        };
        pump(); this.timer = setInterval(pump, 100);
      };
      const p = ctx.resume();
      if (p && p.then) p.then(go, () => {}); else go();
      setTimeout(() => {
        if (my !== this.token || this.run) return;
        this.stop(); try { ctx.close(); } catch (e) { /* zaten kapalı */ }
        this.ctx = null; if (this.onFail) this.onFail();
      }, 1500);
    },
    stop() {
      this.token++; this.playing = false; clearInterval(this.timer);
      if (this.run) {
        this.run.out.disconnect(); this.run = null;
        if (this.ctx && this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
      }
    },
    current() {
      if (!this.playing || !this.run) return -1;
      const lat = this.ctx.outputLatency || 0;
      return this.run.current(this.ctx.currentTime - (lat < 0.5 ? lat : 0));
    }
  };
  g.Ses = { Engine, Run };
})(window);
