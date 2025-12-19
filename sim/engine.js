// MMSEngine: M/M/S con llegadas por ráfagas (batch por segundo sim) y servicio ~ Exp(μ)
// - Motor en tiempo simulado, desacoplado del render.
// - Reproducible mediante PRNG con semilla.

function makePRNGFromSeed(seedStr) {
  // sfc32 seeded via string hash (Mash)
  function xfnv1a(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return function () {
      h += h << 13; h ^= h >>> 7; h += h << 3; h ^= h >>> 17; h += h << 5;
      return h >>> 0;
    };
  }
  const mash = xfnv1a(String(seedStr));
  const a = mash();
  const b = mash();
  const c = mash();
  const d = mash();
  function sfc32(a, b, c, d) {
    return function () {
      a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
      let t = (a + b) | 0;
      a = b ^ (b >>> 9);
      b = (c + (c << 3)) | 0;
      c = (c << 21) | (c >>> 11);
      d = (d + 1) | 0;
      t = (t + d) | 0;
      c = (c + t) | 0;
      return (t >>> 0) / 4294967296;
    };
  }
  const rng = sfc32(a, b, c, d);
  // Warm up
  for (let i = 0; i < 15; i++) rng();
  return rng;
}

function expSample(rng, mu) {
  // ST = -ln(1-u)/μ with u~U(0,1)
  let u = rng();
  // avoid log(0)
  if (u === 0) u = Number.MIN_VALUE;
  if (u === 1) u = 1 - Number.EPSILON;
  return -Math.log(1 - u) / mu;
}

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

export class MMSEngine {
  constructor(cfg) {
    this._handlers = new Set();
    this.reset(cfg);
  }

  reset(cfg) {
    // Validate config
    if (!cfg) cfg = this._cfg || {};
    const servers = Math.max(1, (cfg.servers | 0) || 1);
    const mode = cfg.capacityMode === 'mu' ? 'mu' : 'tps';
    const TPS_total = Number(cfg.TPS_total ?? 0);
    const muPerServer = Number(cfg.muPerServer ?? 0);
    const simSpeed = Number(cfg.simSpeed ?? 8);
    const maxRenderFps = Number(cfg.maxRenderFps ?? 30);
    const arrival = cfg.arrival || { type: 'uniformInt', min: 0, max: 6 };
    const seed = cfg.seed ?? '12345';

    // μ derivation
    let mu;
    if (mode === 'tps') {
      mu = servers > 0 ? (TPS_total / servers) : TPS_total;
    } else {
      mu = muPerServer;
    }
    mu = Math.max(1e-6, mu || 1e-6);

    this._cfg = { servers, capacityMode: mode, TPS_total, muPerServer: mu, arrival, seed, simSpeed, maxRenderFps };
    this._rng = makePRNGFromSeed(seed);

    // State
    this._running = false;
    this._tSim = 0;
    this._lastReal = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    this._nextArrivalSec = 0; // genera en t = 0,1,2,...

    this._F = new Array(servers).fill(0); // tiempo de liberación por servidor
    this._sumService = new Array(servers).fill(0);
    this._sumIdle = new Array(servers).fill(0);

    this._queueLen = 0; // real (sim)
    this._inService = 0;
    this._totalMessages = 0;
    this._sumWq = 0;
    this._sumWs = 0;
    this._completed = 0;
    this._msgId = 0;

    // Event timelines (sorted by time)
    this._evStart = []; // {time, server, st, id}
    this._evDone = [];  // {time, server, id}

    // Interval handle
    if (this._tickHandle) clearInterval(this._tickHandle);
  }

  getConfig() { return { ...this._cfg, mu: this.mu(), capacity: this.capacity() }; }
  mu() { return this._cfg.muPerServer; }
  capacity() { return this._cfg.servers * this.mu(); }
  get tSim() { return this._tSim; }
  get running() { return this._running; }

  start() {
    if (this._running) return;
    this._running = true;
    this._lastReal = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    this._tickHandle = setInterval(() => this._tick(), 16);
  }

  stop() {
    this._running = false;
    if (this._tickHandle) clearInterval(this._tickHandle);
    this._tickHandle = null;
  }

  onEvent(handler) {
    this._handlers.add(handler);
    return () => this._handlers.delete(handler);
  }

  _emit(type, payload) {
    const evt = { type, payload };
    this._handlers.forEach(h => { try { h(evt); } catch { /* noop */ } });
  }

  _pushSorted(arr, ev) {
    // Insert keeping ascending order by time (stable)
    let i = arr.length - 1;
    while (i >= 0 && arr[i].time > ev.time) i--;
    arr.splice(i + 1, 0, ev);
  }

  _arrivalBatchAt(t) {
    const { arrival } = this._cfg;
    let N = 0;
    if (arrival.type === 'uniformInt') {
      const a = Math.floor(arrival.min ?? 0);
      const b = Math.floor(arrival.max ?? 0);
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      const u = this._rng();
      N = lo + Math.floor(u * (hi - lo + 1));
    } else if (arrival.type === 'poisson') {
      // Optional Poisson arrivals per second with mean lambda.
      const lambda = Math.max(0, Number(arrival.lambda ?? 0));
      // Knuth
      let L = Math.exp(-lambda), k = 0, p = 1;
      do { k++; p *= this._rng(); } while (p > L);
      N = k - 1;
    } else {
      N = 0;
    }

    if (N <= 0) return 0;

    // Schedule N messages arriving at t
    // For batch assignment, each message uses current F_j
    for (let k = 0; k < N; k++) {
      // Find j* = argmin(F_j)
      let jStar = 0;
      let Fmin = this._F[0];
      for (let j = 1; j < this._cfg.servers; j++) {
        if (this._F[j] < Fmin) { Fmin = this._F[j]; jStar = j; }
      }
      const Fprev = this._F[jStar];
      const Si = Math.max(t, Fprev);
      const STi = expSample(this._rng, this.mu());
      const Ci = Si + STi;
      const Wqi = Si - t;
      const Wsi = Ci - t;
      const Idle_i = Math.max(0, Si - Fprev);

      this._F[jStar] = Ci; // update server availability

      // Metrics
      this._sumService[jStar] += STi;
      this._sumIdle[jStar] += Idle_i;
      this._sumWq += Wqi;
      this._sumWs += Wsi;
      const id = ++this._msgId;
      this._pushSorted(this._evStart, { time: Si, server: jStar, st: STi, id });
      this._pushSorted(this._evDone, { time: Ci, server: jStar, id });
    }

    this._queueLen += N;
    this._totalMessages += N;
    this._emit('arrivalsBatch', { t, count: N });
    return N;
  }

  _drainEventsUpTo(tNew) {
    // Start events
    while (this._evStart.length && this._evStart[0].time <= tNew) {
      const ev = this._evStart.shift();
      // queue -> service
      this._queueLen = Math.max(0, this._queueLen - 1);
      this._inService += 1;
      const now = ev.time;
      // Emit service start
      this._emit('serviceStart', {
        t: now,
        server: ev.server,
        st: ev.st,
        id: ev.id,
      });
    }

    // Completion events
    while (this._evDone.length && this._evDone[0].time <= tNew) {
      const ev = this._evDone.shift();
      this._inService = Math.max(0, this._inService - 1);
      const now = ev.time;
      this._completed += 1;
      this._emit('serviceComplete', { t: now, server: ev.server, id: ev.id });
    }
  }

  _tick() {
    if (!this._running) return;
    const nowReal = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const dtReal = Math.max(0, (nowReal - this._lastReal) / 1000);
    this._lastReal = nowReal;

    const tNew = this._tSim + dtReal * this._cfg.simSpeed;

    // Generate batches on each integer second crossed
    while (this._nextArrivalSec <= Math.floor(tNew + 1e-9)) {
      this._arrivalBatchAt(this._nextArrivalSec);
      this._nextArrivalSec += 1;
    }

    // Drain events up to tNew
    this._drainEventsUpTo(tNew + 1e-12);

    this._tSim = tNew;
  }

  getSnapshot() {
    const T = Math.max(this._tSim, 1e-9);
    const servers = this._cfg.servers;
    const mu = this.mu();
    const cap = servers * mu;
    return {
      tSim: this._tSim,
      servers,
      mu,
      capacity: cap,
      totalMessages: this._totalMessages,
      lambdaAvg: this._totalMessages / T,
      queueLen: this._queueLen,
      inService: this._inService,
      sumWq: this._sumWq,
      sumWs: this._sumWs,
      serverUtil: this._sumService.map(x => x / T),
      serverIdlePct: this._sumIdle.map(x => x / T),
    };
  }
}

