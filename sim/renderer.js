// Renderer desacoplado: consume eventos del motor con rate limiting y
// aplica animaciones perceptibles sin alterar métricas.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class Renderer {
  constructor({ engine, maxFps = 30 }) {
    this.engine = engine;
    this.maxFps = Math.max(5, maxFps | 0);
    this.pending = [];
    this._visualQueue = 0;
    this._serverTaskById = new Map(); // id -> {server, el, timer}
    this._activeTaskByServer = new Map(); // server -> id
    this._lastFrame = 0;
    this._running = true;
    this._unsub = this.engine.onEvent((ev) => this._enqueue(ev));
    this._serversRoot = document.getElementById('servers');
    this._serverSlots = Array.from(this._serversRoot.querySelectorAll('.server-slot'));
    this._raf = requestAnimationFrame((ts) => this._loop(ts));
  }

  destroy() {
    this._running = false;
    if (this._unsub) this._unsub();
    if (this._raf) cancelAnimationFrame(this._raf);
    // Clear visuals
    this._serverTaskById.forEach(({ el, timer }) => { if (timer) clearTimeout(timer); if (el?.parentNode) el.parentNode.innerHTML=''; });
    this._serverTaskById.clear();
    this._activeTaskByServer.clear();
  }

  getVisualQueue() { return this._visualQueue | 0; }

  _enqueue(ev) {
    // Aggregate arrivals by summing counts; keep starts/completes as-is but queue them.
    this.pending.push(ev);
  }

  _loop(ts) {
    if (!this._running) return;
    const minDt = 1000 / this.maxFps;
    if (this._lastFrame === 0 || (ts - this._lastFrame) >= minDt) {
      this._lastFrame = ts;
      this._drain();
      this._updateQueueBar();
    }
    this._raf = requestAnimationFrame((t) => this._loop(t));
  }

  _updateQueueBar() {
    const bar = document.getElementById('queue-bar');
    if (!bar) return;
    // small pulse when arrivals processed is handled per event
  }

  _drain() {
    // Process a reasonable budget per frame to avoid jank
    const budget = 20; // events per frame max
    let processed = 0;
    while (this.pending.length && processed < budget) {
      const ev = this.pending.shift();
      processed++;
      if (ev.type === 'arrivalsBatch') {
        this._visualQueue += ev.payload.count;
        this._visualQueue = Math.max(0, this._visualQueue);
        const qb = document.getElementById('queue-bar');
        if (qb) {
          qb.classList.remove('pulse');
          // reflow to restart animation
          // eslint-disable-next-line no-unused-expressions
          qb.offsetWidth;
          qb.classList.add('pulse');
        }
      } else if (ev.type === 'serviceStart') {
        // decrement visual queue (aggregate). Clamp to real queue
        const realQ = this.engine.getSnapshot().queueLen;
        this._visualQueue = Math.max(0, Math.min(this._visualQueue - 1, realQ));
        this._startTask(ev.payload);
      } else if (ev.type === 'serviceComplete') {
        this._completeTask(ev.payload);
      }
    }
  }

  _startTask({ t, server, st, id }) {
    const slot = this._serverSlots[server];
    if (!slot) return;

    // If an active task exists for server, clear it visually (catch-up)
    const prevId = this._activeTaskByServer.get(server);
    if (prevId != null) {
      const prev = this._serverTaskById.get(prevId);
      if (prev) {
        if (prev.timer) clearTimeout(prev.timer);
        if (prev.el?.parentNode) prev.el.parentNode.innerHTML='';
        this._serverTaskById.delete(prevId);
      }
    }

    slot.setAttribute('data-busy', '1');
    const task = document.createElement('div');
    task.className = 'task';
    const prog = document.createElement('div');
    prog.className = 'progress';
    task.appendChild(prog);
    slot.innerHTML = '';
    slot.appendChild(task);

    const simSpeed = this.engine.getConfig().simSpeed;
    const target = clamp(st / simSpeed, 0.3, 4.0);

    // Animate progress from 100% to 0%
    prog.style.transition = `width ${target}s linear`;
    // start at 100%
    prog.style.width = '100%';
    // next frame collapse to 0
    requestAnimationFrame(() => { prog.style.width = '0%'; });

    const timer = setTimeout(() => {
      // mark done visually if completion hasn't already cleared
      if (slot.getAttribute('data-busy') === '1' && this._activeTaskByServer.get(server) === id) {
        slot.setAttribute('data-busy', '0');
        slot.classList.add('flash');
        setTimeout(() => slot.classList.remove('flash'), 250);
        slot.innerHTML = '';
      }
      this._serverTaskById.delete(id);
    }, Math.max(10, target * 1000));

    this._serverTaskById.set(id, { server, el: task, timer });
    this._activeTaskByServer.set(server, id);
  }

  _completeTask({ server, id }) {
    const slot = this._serverSlots[server];
    const rec = this._serverTaskById.get(id);
    if (!slot) return;
    // End visual if still active
    if (this._activeTaskByServer.get(server) === id) {
      slot.setAttribute('data-busy', '0');
      slot.classList.add('flash');
      setTimeout(() => slot?.classList?.remove('flash'), 250);
      slot.innerHTML = '';
      this._activeTaskByServer.delete(server);
    }
    if (rec) {
      if (rec.timer) clearTimeout(rec.timer);
      this._serverTaskById.delete(id);
    }
  }
}

