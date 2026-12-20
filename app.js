(() => {
  'use strict';

  const STORAGE_KEY = 'gatecraft-lite-v1';
  const BOARD_W = 1200;
  const BOARD_H = 760;
  const NODE_W = 156;
  const NODE_H = 92;
  const GRID = 20;
  const MAX_HISTORY = 40;
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const $ = s => document.querySelector(s);
  const board = $('#board');
  const boardStage = $('#boardStage');
  const svg = $('#wires');
  const logEl = $('#log');
  const countsEl = $('#counts');
  const selInfoEl = $('#selInfo');
  const runStatusEl = $('#runStatus');
  const tickBadgeEl = $('#tickBadge');
  const circuitStateEl = $('#circuitState');
  const speedInput = $('#speed');
  const speedVal = $('#speedVal');
  const snapToggle = $('#snapToggle');
  const undoBtn = $('#undoBtn');
  const redoBtn = $('#redoBtn');
  const deleteBtn = $('#deleteBtn');
  const zoomOutBtn = $('#zoomOut');
  const zoomInBtn = $('#zoomIn');
  const zoomVal = $('#zoomVal');

  const TYPES = {
    AND: { ins: 2, outs: 1, foot: '2-IN / 1-OUT' },
    OR: { ins: 2, outs: 1, foot: '2-IN / 1-OUT' },
    NOT: { ins: 1, outs: 1, foot: 'INVERTER' },
    NAND: { ins: 2, outs: 1, foot: '2-IN / 1-OUT' },
    NOR: { ins: 2, outs: 1, foot: '2-IN / 1-OUT' },
    XOR: { ins: 2, outs: 1, foot: '2-IN / 1-OUT' },
    XNOR: { ins: 2, outs: 1, foot: '2-IN / 1-OUT' },
    INPUT: { ins: 0, outs: 1, foot: 'MANUAL SOURCE' },
    CLOCK: { ins: 0, outs: 1, foot: 'TOGGLES / TICK' },
    LED: { ins: 1, outs: 0, foot: 'OUTPUT LAMP' }
  };

  let nodes = [];
  let wires = [];
  let seq = 1;
  let tick = 0;
  let selected = null;
  let selectedWire = null;
  let wireStart = null; // { id, kind: 'out' | 'in', index }
  let pointerPos = null;
  let running = false;
  let timer = null;
  let zoom = 1;
  let snapEnabled = true;
  let stateHistory = [];
  let circuitMode = 'IDLE'; // IDLE | SETTLED | PROPAGATING | OSCILLATING
  let undoStack = [];
  let redoStack = [];
  let lastSaveAt = 0;
  let pendingSaveTimer = null;

  const hasType = type => Object.prototype.hasOwnProperty.call(TYPES, type);
  const nodeBy = id => nodes.find(n => n.id === id);
  const wireKey = w => `${w.from}:${w.fi}->${w.to}:${w.ti}`;
  const snap = v => (snapEnabled ? Math.round(v / GRID) * GRID : Math.round(v));
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

  function say(msg, tone = 'info') {
    logEl.textContent = msg;
    logEl.className = `log ${tone}`;
  }

  function snapshotData() {
    return {
      version: 2,
      nodes: nodes.map(n => ({
        id: n.id,
        type: n.type,
        label: n.label || '',
        x: n.x,
        y: n.y,
        value: n.value ? 1 : 0,
        prev: n.prev ? 1 : 0,
        out: n.out ? 1 : 0
      })),
      wires: wires.map(w => ({ from: w.from, fi: w.fi, to: w.to, ti: w.ti })),
      seq,
      tick,
      snap: snapEnabled
    };
  }

  function pushUndo() {
    undoStack.push(JSON.stringify(snapshotData()));
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
    redoStack = [];
    updateHistoryButtons();
  }

  function updateHistoryButtons() {
    undoBtn.disabled = undoStack.length === 0;
    redoBtn.disabled = redoStack.length === 0;
    deleteBtn.disabled = !selected && selectedWire === null;
  }

  function resetOscillationTracker() {
    stateHistory = [];
    circuitMode = 'IDLE';
    updateBadges();
  }

  function serializeOutputs() {
    return nodes
      .slice()
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map(n => (n.out ? '1' : '0'))
      .join('');
  }

  function updateBadges() {
    tickBadgeEl.textContent = `TICK ${tick}`;
    circuitStateEl.textContent = circuitMode;
    circuitStateEl.className = `meta-pill state-pill ${circuitMode.toLowerCase()}`;
    runStatusEl.textContent = running ? '● RUNNING' : '● PAUSED';
    runStatusEl.className = `status ${running ? 'running' : 'paused'}`;
    countsEl.textContent = `${nodes.length} NODES / ${wires.length} WIRES`;

    if (wireStart) {
      const n = nodeBy(wireStart.id);
      const label = n ? displayTitle(n) : wireStart.id.toUpperCase();
      selInfoEl.textContent =
        wireStart.kind === 'out'
          ? `WIRING FROM ${label} OUT → CLICK INPUT`
          : `WIRING TO ${label} IN${wireStart.index + 1} → CLICK OUTPUT`;
    } else if (selected) {
      const n = nodeBy(selected);
      selInfoEl.textContent = n ? `SELECTED: ${displayTitle(n)}` : 'NO SELECTION';
    } else if (selectedWire !== null && wires[selectedWire]) {
      const w = wires[selectedWire];
      selInfoEl.textContent = `WIRE: ${w.from.toUpperCase()} → ${w.to.toUpperCase()} IN${w.ti + 1}`;
    } else {
      selInfoEl.textContent = 'NO SELECTION';
    }
    updateHistoryButtons();
  }

  function displayTitle(n) {
    return n.label ? `${n.label} (${n.type})` : `${n.type} · ${n.id.toUpperCase()}`;
  }

  function createSvgEl(tag, attrs = {}) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    return el;
  }

  function buildGateIcon(type) {
    const icon = createSvgEl('svg', { class: 'gate-svg', viewBox: '0 0 48 30', 'aria-hidden': 'true' });
    const add = (tag, attrs) => icon.appendChild(createSvgEl(tag, attrs));

    if (type === 'AND' || type === 'NAND') {
      add('path', { d: 'M9 4 H22 A11 11 0 0 1 22 26 H9 Z' });
      add('path', { d: 'M2 10 H9 M2 20 H9' });
      if (type === 'NAND') {
        add('circle', { cx: 36.5, cy: 15, r: 3.3 });
        add('path', { d: 'M40 15 H46' });
      } else {
        add('path', { d: 'M33 15 H46' });
      }
    } else if (type === 'OR' || type === 'NOR') {
      add('path', { d: 'M8 4 Q15 15 8 26 H18 Q30 26 35 15 Q30 4 18 4 Z' });
      add('path', { d: 'M2 10 H11 M2 20 H11' });
      if (type === 'NOR') {
        add('circle', { cx: 38.5, cy: 15, r: 3.2 });
        add('path', { d: 'M42 15 H46' });
      } else {
        add('path', { d: 'M35 15 H46' });
      }
    } else if (type === 'XOR' || type === 'XNOR') {
      add('path', { d: 'M5 4 Q12 15 5 26' });
      add('path', { d: 'M10 4 Q17 15 10 26 H19 Q30 26 35 15 Q30 4 19 4 Z' });
      add('path', { d: 'M2 10 H8 M2 20 H8' });
      if (type === 'XNOR') {
        add('circle', { cx: 38.5, cy: 15, r: 3.2 });
        add('path', { d: 'M42 15 H46' });
      } else {
        add('path', { d: 'M35 15 H46' });
      }
    } else if (type === 'NOT') {
      add('path', { d: 'M10 4 L31 15 L10 26 Z' });
      add('circle', { cx: 34.8, cy: 15, r: 3.4 });
      add('path', { d: 'M2 15 H10 M38.5 15 H46' });
    }
    return icon;
  }

  function inputValue(n, i) {
    const w = wires.find(w => w.to === n.id && w.ti === i);
    return w ? (nodeBy(w.from)?.out ? 1 : 0) : 0;
  }

  function addNode(type, x, y, value = 0, label = '') {
    if (!hasType(type)) return null;
    pushUndo();
    const defaultX = 80 + (nodes.length % 4) * 220;
    const defaultY = 80 + Math.floor(nodes.length / 4) * 140;
    const nx = clamp(snap(x ?? defaultX), 20, BOARD_W - NODE_W - 20);
    const ny = clamp(snap(y ?? defaultY), 20, BOARD_H - NODE_H - 20);
    const bit = value ? 1 : 0;
    const n = {
      id: 'n' + seq++,
      type,
      label: typeof label === 'string' ? label.slice(0, 18) : '',
      x: nx,
      y: ny,
      value: bit,
      prev: bit,
      out: type === 'INPUT' ? bit : 0
    };
    nodes.push(n);
    selected = n.id;
    selectedWire = null;
    resetOscillationTracker();
    render();
    saveNow();
    return n;
  }

  function renameNode(n) {
    const nextLabel = window.prompt(`Custom label for ${n.type} (${n.id.toUpperCase()}):`, n.label || '');
    if (nextLabel === null) return;
    pushUndo();
    n.label = nextLabel.trim().slice(0, 18);
    render();
    saveNow();
    say(n.label ? `Renamed node to "${n.label}".` : `Cleared custom label for ${n.id.toUpperCase()}.`, 'ok');
  }

  function deleteSelected() {
    if (selected) {
      const target = nodeBy(selected);
      if (!target) {
        selected = null;
        render();
        return;
      }
      pushUndo();
      nodes = nodes.filter(n => n.id !== selected);
      wires = wires.filter(w => w.from !== selected && w.to !== selected);
      if (wireStart && wireStart.id === selected) wireStart = null;
      const name = displayTitle(target);
      selected = null;
      resetOscillationTracker();
      render();
      saveNow();
      say(`Removed ${name} and attached wires.`, 'info');
      return;
    }

    if (selectedWire !== null && wires[selectedWire]) {
      pushUndo();
      wires.splice(selectedWire, 1);
      selectedWire = null;
      resetOscillationTracker();
      render();
      saveNow();
      say('Wire removed.', 'info');
    }
  }

  function cancelActive() {
    let changed = false;
    if (wireStart) {
      wireStart = null;
      pointerPos = null;
      changed = true;
      say('Wiring cancelled.', 'info');
    } else if (selected !== null || selectedWire !== null) {
      selected = null;
      selectedWire = null;
      changed = true;
    }
    if (changed) render();
  }

  function getPinCenter(id, kind, index) {
    const selector = `.pin[data-node="${id}"][data-pin="${kind}"][data-i="${index}"]`;
    const pinEl = board.querySelector(selector);
    if (pinEl) {
      const br = board.getBoundingClientRect();
      const pr = pinEl.getBoundingClientRect();
      if (br.width > 0 && pr.width > 0) {
        return {
          x: (pr.left + pr.width / 2 - br.left) / zoom,
          y: (pr.top + pr.height / 2 - br.top) / zoom
        };
      }
    }
    // Fallback geometry if called before layout
    const n = nodeBy(id);
    if (!n) return { x: 0, y: 0 };
    const spec = TYPES[n.type];
    const count = kind === 'in' ? spec.ins : spec.outs;
    const offset = count === 2 ? (index === 0 ? 44 : 66) : 55;
    return { x: n.x + (kind === 'in' ? 0 : NODE_W), y: n.y + offset };
  }

  function wirePathD(p, q) {
    const dx = Math.abs(q.x - p.x);
    if (q.x >= p.x) {
      const curve = Math.max(40, dx * 0.5);
      return `M${p.x} ${p.y} C${p.x + curve} ${p.y}, ${q.x - curve} ${q.y}, ${q.x} ${q.y}`;
    }
    // Smooth loopback arc for feedback wires (like SR latch cross-coupling!)
    const loopX = Math.max(48, Math.min(110, 48 + dx * 0.12));
    const midY = (p.y + q.y) / 2;
    const yDip = Math.abs(q.y - p.y) < 30 ? p.y - 54 : midY;
    return `M${p.x} ${p.y} C${p.x + loopX} ${p.y}, ${p.x + loopX} ${yDip}, ${(p.x + q.x) / 2} ${yDip} S${q.x - loopX} ${q.y}, ${q.x} ${q.y}`;
  }

  function drawWires() {
    svg.textContent = '';

    wires.forEach((w, idx) => {
      const a = nodeBy(w.from);
      const b = nodeBy(w.to);
      if (!a || !b) return;
      const p = getPinCenter(a.id, 'out', w.fi);
      const q = getPinCenter(b.id, 'in', w.ti);
      const d = wirePathD(p, q);
      const isHigh = Boolean(a.out);
      const isSel = selectedWire === idx;

      const hit = createSvgEl('path', {
        d,
        class: 'wire-hit',
        'data-wire-idx': idx
      });
      hit.addEventListener('click', e => {
        e.stopPropagation();
        if (wireStart) {
          wireStart = null;
          pointerPos = null;
        }
        selected = null;
        selectedWire = idx;
        renderSelectionOnly();
        say(`Wire selected (${a.id.toUpperCase()} → ${b.id.toUpperCase()} IN${w.ti + 1}). Press Delete to remove.`, 'info');
      });

      const line = createSvgEl('path', {
        d,
        class: `wire ${isHigh ? 'high' : 'low'}${isSel ? ' selected' : ''}`
      });

      svg.appendChild(hit);
      svg.appendChild(line);
    });

    if (wireStart && pointerPos) {
      const anchor = getPinCenter(wireStart.id, wireStart.kind, wireStart.index);
      const p = wireStart.kind === 'out' ? anchor : pointerPos;
      const q = wireStart.kind === 'out' ? pointerPos : anchor;
      svg.appendChild(createSvgEl('path', { d: wirePathD(p, q), class: 'wire-preview' }));
    }
  }

  function renderSelectionOnly() {
    board.querySelectorAll('.node').forEach(el => {
      el.classList.toggle('selected', el.dataset.id === selected);
    });
    drawWires();
    updateBadges();
  }

  function isValidWireTarget(n, kind, index) {
    if (!wireStart) return false;
    if (wireStart.kind === kind) return false;
    if (wireStart.id === n.id) return false;
    const toNode = kind === 'in' ? n.id : wireStart.id;
    const toIdx = kind === 'in' ? index : wireStart.index;
    return !wires.some(w => w.to === toNode && w.ti === toIdx);
  }

  function pinClick(n, kind, i) {
    // Re-clicking active pin cancels wiring
    if (wireStart && wireStart.id === n.id && wireStart.kind === kind && wireStart.index === i) {
      wireStart = null;
      pointerPos = null;
      render();
      say('Wiring cancelled.', 'info');
      return;
    }

    // Start a new wire from either an output or an input pin
    if (!wireStart) {
      if (kind === 'in' && wires.some(w => w.to === n.id && w.ti === i)) {
        say('That input already has a wire. Click the wire to select and delete it first.', 'warn');
        return;
      }
      wireStart = { id: n.id, kind, index: i };
      selected = null;
      selectedWire = null;
      render();
      say(
        kind === 'out'
          ? `Output selected on ${displayTitle(n)}. Click an available input pin (Esc to cancel).`
          : `Input IN${i + 1} selected on ${displayTitle(n)}. Click an output pin (Esc to cancel).`,
        'info'
      );
      return;
    }

    // Complete or replace start if same kind clicked
    if (wireStart.kind === kind) {
      if (kind === 'in' && wires.some(w => w.to === n.id && w.ti === i)) {
        say('That input already has a wire.', 'warn');
        return;
      }
      wireStart = { id: n.id, kind, index: i };
      render();
      say(`Switched start pin to ${displayTitle(n)} ${kind === 'out' ? 'OUT' : 'IN' + (i + 1)}.`, 'info');
      return;
    }

    const from = wireStart.kind === 'out' ? wireStart.id : n.id;
    const fi = wireStart.kind === 'out' ? wireStart.index : i;
    const to = wireStart.kind === 'in' ? wireStart.id : n.id;
    const ti = wireStart.kind === 'in' ? wireStart.index : i;

    if (from === to) {
      say('A node cannot wire directly to itself.', 'warn');
      return;
    }
    if (wires.some(w => w.to === to && w.ti === ti)) {
      say('That input pin already has a driver wire. Delete the existing wire first.', 'warn');
      return;
    }

    pushUndo();
    wires.push({ from, fi, to, ti });
    wireStart = null;
    pointerPos = null;
    selectedWire = wires.length - 1;
    resetOscillationTracker();
    render();
    saveNow();
    say(`Connected ${from.toUpperCase()} → ${to.toUpperCase()} IN${ti + 1}.`, 'ok');
  }

  function render() {
    board.classList.toggle('wiring', Boolean(wireStart));
    board.querySelectorAll('.node').forEach(e => e.remove());

    nodes.forEach(n => {
      const spec = TYPES[n.type];
      const el = document.createElement('div');
      el.className = `node${selected === n.id ? ' selected' : ''}${n.out ? ' is-high' : ''}`;
      el.dataset.id = n.id;
      el.dataset.type = n.type;
      el.style.left = `${n.x}px`;
      el.style.top = `${n.y}px`;

      // Header
      const head = document.createElement('div');
      head.className = 'node-head';
      head.title = 'Drag to move · Double-click to rename';

      const title = document.createElement('span');
      title.className = 'node-title';
      title.textContent = n.label ? n.label : `${n.type} · ${n.id.toUpperCase()}`;

      const grip = document.createElement('span');
      grip.className = 'node-grip';
      grip.textContent = '⋮⋮';

      head.append(title, grip);
      head.addEventListener('pointerdown', e => dragStart(e, n, el));
      head.addEventListener('dblclick', e => {
        e.stopPropagation();
        renameNode(n);
      });

      // Body
      const body = document.createElement('div');
      body.className = 'node-body';

      if (spec.ins > 0) {
        const insCol = document.createElement('div');
        insCol.className = 'pin-col ins';
        for (let i = 0; i < spec.ins; i++) {
          const row = document.createElement('span');
          row.className = 'pin-row';

          const pin = document.createElement('span');
          const isPending = wireStart && wireStart.id === n.id && wireStart.kind === 'in' && wireStart.index === i;
          const targetOk = isValidWireTarget(n, 'in', i);
          pin.className = `pin ${inputValue(n, i) ? 'high' : 'low'}${isPending ? ' pending' : ''}${targetOk ? ' target-ok' : ''}`;
          pin.dataset.node = n.id;
          pin.dataset.pin = 'in';
          pin.dataset.i = String(i);
          pin.title = `Input ${i + 1} (${inputValue(n, i) ? 'HIGH' : 'LOW'})`;
          pin.addEventListener('click', e => {
            e.stopPropagation();
            pinClick(n, 'in', i);
          });

          const lbl = document.createElement('span');
          lbl.className = 'pin-label';
          lbl.textContent = spec.ins === 1 ? 'IN' : `IN${i + 1}`;

          row.append(pin, lbl);
          insCol.appendChild(row);
        }
        body.appendChild(insCol);
      }

      const center = document.createElement('div');
      center.className = 'node-center';
      if (n.type === 'INPUT') {
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = `toggle-btn${n.value ? ' high' : ''}`;
        toggle.setAttribute('aria-pressed', n.value ? 'true' : 'false');
        toggle.textContent = n.value ? 'HIGH · 1' : 'LOW · 0';
        toggle.addEventListener('click', e => {
          e.stopPropagation();
          pushUndo();
          n.value = n.value ? 0 : 1;
          n.prev = n.out;
          n.out = n.value;
          resetOscillationTracker();
          render();
          saveNow();
          say(`${displayTitle(n)} toggled to ${n.value ? 'HIGH (1)' : 'LOW (0)'}.`, 'info');
        });
        center.appendChild(toggle);
      } else if (n.type === 'CLOCK') {
        const pill = document.createElement('span');
        pill.className = `clock-pill${n.out ? ' high' : ''}`;
        pill.textContent = n.out ? 'CLK · 1' : 'CLK · 0';
        center.appendChild(pill);
      } else if (n.type === 'LED') {
        const led = document.createElement('span');
        led.className = `led${n.out ? ' high' : ''}`;
        led.title = n.out ? 'LED ON (1)' : 'LED OFF (0)';
        center.appendChild(led);
      } else {
        center.appendChild(buildGateIcon(n.type));
      }
      body.appendChild(center);

      if (spec.outs > 0) {
        const outsCol = document.createElement('div');
        outsCol.className = 'pin-col outs';
        for (let i = 0; i < spec.outs; i++) {
          const row = document.createElement('span');
          row.className = 'pin-row';

          const lbl = document.createElement('span');
          lbl.className = 'pin-label';
          lbl.textContent = 'OUT';

          const pin = document.createElement('span');
          const isPending = wireStart && wireStart.id === n.id && wireStart.kind === 'out' && wireStart.index === i;
          const targetOk = isValidWireTarget(n, 'out', i);
          pin.className = `pin ${n.out ? 'high' : 'low'}${isPending ? ' pending' : ''}${targetOk ? ' target-ok' : ''}`;
          pin.dataset.node = n.id;
          pin.dataset.pin = 'out';
          pin.dataset.i = String(i);
          pin.title = `Output (${n.out ? 'HIGH' : 'LOW'})`;
          pin.addEventListener('click', e => {
            e.stopPropagation();
            pinClick(n, 'out', i);
          });

          row.append(lbl, pin);
          outsCol.appendChild(row);
        }
        body.appendChild(outsCol);
      }

      // Footer
      const foot = document.createElement('div');
      foot.className = 'node-foot';
      const footLabel = document.createElement('span');
      footLabel.textContent = n.label ? `${n.type} · ${n.id.toUpperCase()}` : spec.foot;
      const valBadge = document.createElement('span');
      valBadge.className = `node-val${n.out ? ' high' : ''}`;
      valBadge.textContent = n.out ? '1' : '0';
      foot.append(footLabel, valBadge);

      el.append(head, body, foot);
      el.addEventListener('click', e => {
        if (e.target.closest('.pin') || e.target.closest('.toggle-btn')) return;
        e.stopPropagation();
        selected = n.id;
        selectedWire = null;
        renderSelectionOnly();
      });

      board.appendChild(el);
    });

    drawWires();
    updateBadges();
  }

  function dragStart(e, n, el) {
    if (e.button !== 0) return;
    e.stopPropagation();
    const sx = e.clientX;
    const sy = e.clientY;
    const ox = n.x;
    const oy = n.y;
    let moved = false;
    let pushedUndo = false;

    selected = n.id;
    selectedWire = null;
    renderSelectionOnly();
    el.classList.add('dragging');
    el.setPointerCapture(e.pointerId);

    const move = ev => {
      const dx = (ev.clientX - sx) / zoom;
      const dy = (ev.clientY - sy) / zoom;
      if (!moved && Math.hypot(dx, dy) < 2) return;
      if (!pushedUndo) {
        pushUndo();
        pushedUndo = true;
      }
      moved = true;
      n.x = clamp(snap(ox + dx), 0, BOARD_W - NODE_W);
      n.y = clamp(snap(oy + dy), 0, BOARD_H - NODE_H);
      el.style.left = `${n.x}px`;
      el.style.top = `${n.y}px`;
      drawWires();
    };

    const cleanup = () => {
      el.classList.remove('dragging');
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', cleanup);
      el.removeEventListener('pointercancel', cleanup);
      if (moved) {
        saveNow();
      }
    };

    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', cleanup);
    el.addEventListener('pointercancel', cleanup);
  }

  function evaluate(n, vals) {
    switch (n.type) {
      case 'INPUT':
        return n.value ? 1 : 0;
      case 'CLOCK':
        return n.out ? 0 : 1;
      case 'LED':
        return vals[0] ? 1 : 0;
      case 'AND':
        return vals.length === 2 && vals[0] && vals[1] ? 1 : 0;
      case 'NAND':
        return vals.length === 2 && vals[0] && vals[1] ? 0 : 1;
      case 'OR':
        return vals.some(Boolean) ? 1 : 0;
      case 'NOR':
        return vals.some(Boolean) ? 0 : 1;
      case 'NOT':
        return vals[0] ? 0 : 1;
      case 'XOR':
        return vals.filter(Boolean).length % 2;
      case 'XNOR':
        return vals.filter(Boolean).length % 2 === 0 ? 1 : 0;
      default:
        return 0;
    }
  }

  function step(silent = false) {
    const prevKey = serializeOutputs();
    const snapMap = new Map(nodes.map(n => [n.id, n.out ? 1 : 0]));
    const nextMap = new Map();

    nodes.forEach(n => {
      const ins = TYPES[n.type].ins;
      const vals = [];
      for (let i = 0; i < ins; i++) {
        const w = wires.find(w => w.to === n.id && w.ti === i);
        vals.push(w ? snapMap.get(w.from) || 0 : 0);
      }
      nextMap.set(n.id, evaluate(n, vals));
    });

    nodes.forEach(n => {
      n.prev = n.out;
      n.out = nextMap.get(n.id) || 0;
    });

    tick++;
    const currKey = serializeOutputs();

    if (nodes.length === 0) {
      circuitMode = 'IDLE';
    } else if (currKey === prevKey) {
      circuitMode = 'SETTLED';
    } else if (stateHistory.includes(currKey)) {
      circuitMode = 'OSCILLATING';
    } else {
      circuitMode = 'PROPAGATING';
    }

    stateHistory.push(prevKey);
    if (stateHistory.length > 12) stateHistory.shift();

    render();
    if (running) saveThrottled();
    else saveNow();

    if (!silent && circuitMode === 'OSCILLATING') {
      say(`Tick ${tick}: feedback oscillation detected (handled safely without stack overflow).`, 'warn');
    }
  }

  function play() {
    if (running) return;
    running = true;
    updateBadges();
    schedule();
    say(`Simulation running at ${speedInput.value} ticks/sec.`, 'ok');
  }

  function schedule() {
    if (!running) return;
    const delay = Math.max(80, Math.round(1000 / Number(speedInput.value || 2)));
    timer = setTimeout(() => {
      step(true);
      schedule();
    }, delay);
  }

  function pause(silent = false) {
    if (!running && !timer) {
      updateBadges();
      return;
    }
    running = false;
    clearTimeout(timer);
    timer = null;
    updateBadges();
    saveNow();
    if (!silent) say(`Simulation paused at tick ${tick}.`, 'info');
  }

  function saveNow() {
    clearTimeout(pendingSaveTimer);
    pendingSaveTimer = null;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshotData()));
      lastSaveAt = Date.now();
    } catch (e) {
      say('Autosave unavailable: ' + e.message, 'warn');
    }
  }

  function saveThrottled() {
    if (Date.now() - lastSaveAt > 600) {
      saveNow();
      return;
    }
    if (!pendingSaveTimer) {
      pendingSaveTimer = setTimeout(saveNow, 650);
    }
  }

  function validateAndNormalize(data) {
    if (!data || typeof data !== 'object' || !Array.isArray(data.nodes) || !Array.isArray(data.wires)) {
      throw new Error('JSON must be an object with "nodes" and "wires" arrays.');
    }

    const ids = new Set();
    const normNodes = data.nodes.map((n, idx) => {
      if (!n || typeof n !== 'object') throw new Error(`Node #${idx + 1} is not an object.`);
      if (typeof n.id !== 'string' || !n.id.trim()) throw new Error(`Node #${idx + 1} has an invalid id.`);
      if (ids.has(n.id)) throw new Error(`Duplicate node id "${n.id}".`);
      if (!hasType(n.type)) throw new Error(`Unsupported node type "${n.type}".`);
      if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) throw new Error(`Node "${n.id}" has invalid coordinates.`);
      ids.add(n.id);

      const val = n.value ? 1 : 0;
      return {
        id: n.id,
        type: n.type,
        label: typeof n.label === 'string' ? n.label.trim().slice(0, 18) : '',
        x: clamp(Math.round(n.x), 0, BOARD_W - NODE_W),
        y: clamp(Math.round(n.y), 0, BOARD_H - NODE_H),
        value: val,
        prev: n.prev ? 1 : 0,
        out: n.out ? 1 : 0
      };
    });

    const nodeMap = new Map(normNodes.map(n => [n.id, n]));
    const drivenInputs = new Set();
    const seenWires = new Set();

    const normWires = data.wires.map((w, idx) => {
      if (!w || typeof w !== 'object') throw new Error(`Wire #${idx + 1} is not an object.`);
      const a = nodeMap.get(w.from);
      const b = nodeMap.get(w.to);
      if (!a || !b) throw new Error(`Wire #${idx + 1} references a missing node.`);
      if (w.from === w.to) throw new Error(`Wire #${idx + 1} connects a node to itself.`);
      if (!Number.isInteger(w.fi) || w.fi < 0 || w.fi >= TYPES[a.type].outs) {
        throw new Error(`Wire #${idx + 1} has invalid output pin index.`);
      }
      if (!Number.isInteger(w.ti) || w.ti < 0 || w.ti >= TYPES[b.type].ins) {
        throw new Error(`Wire #${idx + 1} has invalid input pin index.`);
      }
      const key = wireKey(w);
      if (seenWires.has(key)) throw new Error(`Duplicate wire detected (${key}).`);
      seenWires.add(key);

      const targetKey = `${w.to}:${w.ti}`;
      if (drivenInputs.has(targetKey)) throw new Error(`Input ${targetKey} has multiple driver wires.`);
      drivenInputs.add(targetKey);

      return { from: w.from, fi: w.fi, to: w.to, ti: w.ti };
    });

    const maxIdNum = normNodes.reduce((max, n) => {
      const m = /^n(\d+)$/.exec(n.id);
      return m ? Math.max(max, parseInt(m[1], 10)) : max;
    }, 0);

    const parsedSeq = Number.isInteger(data.seq) && data.seq > 0 ? data.seq : 1;
    return {
      nodes: normNodes,
      wires: normWires,
      seq: Math.max(parsedSeq, maxIdNum + 1),
      tick: Number.isInteger(data.tick) && data.tick >= 0 ? data.tick : 0,
      snap: typeof data.snap === 'boolean' ? data.snap : snapEnabled
    };
  }

  function applyState(state, shouldSave = true) {
    nodes = state.nodes;
    wires = state.wires;
    seq = state.seq;
    tick = state.tick;
    snapEnabled = state.snap;
    snapToggle.checked = snapEnabled;
    selected = null;
    selectedWire = null;
    wireStart = null;
    pointerPos = null;
    resetOscillationTracker();
    render();
    if (shouldSave) saveNow();
  }

  function loadData(data, recordUndo = false) {
    const clean = validateAndNormalize(data);
    if (recordUndo) pushUndo();
    applyState(clean, true);
  }

  function loadPreset(name) {
    pause(true);
    pushUndo();

    if (name === 'sr') {
      // Cross-coupled NOR SR-Latch initialized in settled Hold state (S=0, R=0 -> Q=0, Q̄=1)
      applyState({
        nodes: [
          { id: 'n1', type: 'INPUT', label: 'S (SET)', x: 80, y: 420, value: 0, prev: 0, out: 0 },
          { id: 'n2', type: 'INPUT', label: 'R (RESET)', x: 80, y: 160, value: 0, prev: 0, out: 0 },
          { id: 'n3', type: 'NOR', label: 'NOR · Q', x: 380, y: 160, value: 0, prev: 0, out: 0 },
          { id: 'n4', type: 'NOR', label: 'NOR · Q̄', x: 380, y: 420, value: 0, prev: 1, out: 1 },
          { id: 'n5', type: 'LED', label: 'Q', x: 700, y: 160, value: 0, prev: 0, out: 0 },
          { id: 'n6', type: 'LED', label: 'Q̄', x: 700, y: 420, value: 0, prev: 1, out: 1 }
        ],
        wires: [
          { from: 'n2', fi: 0, to: 'n3', ti: 0 }, // R -> NOR1.in1
          { from: 'n4', fi: 0, to: 'n3', ti: 1 }, // Q̄ -> NOR1.in2 (feedback)
          { from: 'n1', fi: 0, to: 'n4', ti: 0 }, // S -> NOR2.in1
          { from: 'n3', fi: 0, to: 'n4', ti: 1 }, // Q -> NOR2.in2 (feedback)
          { from: 'n3', fi: 0, to: 'n5', ti: 0 }, // Q -> LED Q
          { from: 'n4', fi: 0, to: 'n6', ti: 0 }  // Q̄ -> LED Q̄
        ],
        seq: 7,
        tick: 0,
        snap: snapEnabled
      });
      circuitMode = 'SETTLED';
      updateBadges();
      say('SR-Latch loaded (settled at Q=0, Q̄=1). Toggle S or R, then press Step or Play to watch memory hold/switch.', 'ok');
    } else if (name === 'half') {
      applyState({
        nodes: [
          { id: 'n1', type: 'INPUT', label: 'A', x: 80, y: 160, value: 0, prev: 0, out: 0 },
          { id: 'n2', type: 'INPUT', label: 'B', x: 80, y: 380, value: 0, prev: 0, out: 0 },
          { id: 'n3', type: 'XOR', label: 'SUM GATE', x: 380, y: 160, value: 0, prev: 0, out: 0 },
          { id: 'n4', type: 'AND', label: 'CARRY GATE', x: 380, y: 380, value: 0, prev: 0, out: 0 },
          { id: 'n5', type: 'LED', label: 'SUM', x: 680, y: 160, value: 0, prev: 0, out: 0 },
          { id: 'n6', type: 'LED', label: 'CARRY', x: 680, y: 380, value: 0, prev: 0, out: 0 }
        ],
        wires: [
          { from: 'n1', fi: 0, to: 'n3', ti: 0 },
          { from: 'n2', fi: 0, to: 'n3', ti: 1 },
          { from: 'n1', fi: 0, to: 'n4', ti: 0 },
          { from: 'n2', fi: 0, to: 'n4', ti: 1 },
          { from: 'n3', fi: 0, to: 'n5', ti: 0 },
          { from: 'n4', fi: 0, to: 'n6', ti: 0 }
        ],
        seq: 7,
        tick: 0,
        snap: snapEnabled
      });
      circuitMode = 'SETTLED';
      updateBadges();
      say('Half Adder loaded. Toggle A and B, then Step or Play to compute SUM and CARRY.', 'ok');
    } else if (name === 'ring') {
      applyState({
        nodes: [
          { id: 'n1', type: 'NOT', label: 'INV 1', x: 160, y: 220, value: 0, prev: 0, out: 1 },
          { id: 'n2', type: 'NOT', label: 'INV 2', x: 420, y: 220, value: 0, prev: 0, out: 0 },
          { id: 'n3', type: 'NOT', label: 'INV 3', x: 680, y: 220, value: 0, prev: 0, out: 1 },
          { id: 'n4', type: 'LED', label: 'PULSE', x: 940, y: 220, value: 0, prev: 0, out: 1 }
        ],
        wires: [
          { from: 'n1', fi: 0, to: 'n2', ti: 0 },
          { from: 'n2', fi: 0, to: 'n3', ti: 0 },
          { from: 'n3', fi: 0, to: 'n1', ti: 0 },
          { from: 'n3', fi: 0, to: 'n4', ti: 0 }
        ],
        seq: 5,
        tick: 0,
        snap: snapEnabled
      });
      say('Ring Oscillator loaded. Press Play to observe continuous odd-cycle feedback without stack overflow.', 'ok');
    }
  }

  function undo() {
    if (!undoStack.length) return;
    pause(true);
    redoStack.push(JSON.stringify(snapshotData()));
    const prev = JSON.parse(undoStack.pop());
    applyState(validateAndNormalize(prev), true);
    say('Undid last change.', 'info');
  }

  function redo() {
    if (!redoStack.length) return;
    pause(true);
    undoStack.push(JSON.stringify(snapshotData()));
    const next = JSON.parse(redoStack.pop());
    applyState(validateAndNormalize(next), true);
    say('Redid change.', 'info');
  }

  function setZoom(next) {
    zoom = clamp(Math.round(next * 100) / 100, 0.6, 1.4);
    board.style.transform = `scale(${zoom})`;
    boardStage.style.width = `${Math.round(BOARD_W * zoom)}px`;
    boardStage.style.height = `${Math.round(BOARD_H * zoom)}px`;
    zoomVal.textContent = `${Math.round(zoom * 100)}%`;
    zoomOutBtn.disabled = zoom <= 0.6;
    zoomInBtn.disabled = zoom >= 1.4;
    drawWires();
  }

  // Board pointer events (live wire preview & canvas click cancel/deselect)
  board.addEventListener('pointermove', e => {
    if (!wireStart) return;
    const rect = board.getBoundingClientRect();
    pointerPos = {
      x: clamp((e.clientX - rect.left) / zoom, 0, BOARD_W),
      y: clamp((e.clientY - rect.top) / zoom, 0, BOARD_H)
    };
    drawWires();
  });

  board.addEventListener('click', e => {
    if (e.target.closest('.node') || e.target.closest('.wire-hit')) return;
    if (wireStart || selected !== null || selectedWire !== null) {
      cancelActive();
    }
  });

  // Global keyboard shortcuts
  document.addEventListener('keydown', e => {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    if (e.key === 'Escape') {
      cancelActive();
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && (selected || selectedWire !== null)) {
      e.preventDefault();
      deleteSelected();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      redo();
      return;
    }
    if (e.code === 'Space' && !e.ctrlKey && !e.metaKey && !e.altKey && tag !== 'BUTTON') {
      e.preventDefault();
      if (running) pause();
      else play();
      return;
    }
    if (e.key.toLowerCase() === 's' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      pause(true);
      step();
    }
  });

  // Palette buttons
  document.querySelectorAll('[data-add]').forEach(btn => {
    btn.addEventListener('click', () => {
      const n = addNode(btn.dataset.add);
      if (n) say(`${n.type} (${n.id.toUpperCase()}) added to workspace.`, 'ok');
    });
  });

  // Simulation controls
  $('#play').addEventListener('click', play);
  $('#pause').addEventListener('click', () => pause());
  $('#step').addEventListener('click', () => {
    pause(true);
    step();
    if (circuitMode !== 'OSCILLATING') say(`Stepped to tick ${tick} (${circuitMode}).`, 'info');
  });
  $('#reset').addEventListener('click', () => {
    pause(true);
    pushUndo();
    nodes.forEach(n => {
      n.prev = 0;
      n.out = n.type === 'INPUT' ? (n.value ? 1 : 0) : 0;
    });
    tick = 0;
    resetOscillationTracker();
    render();
    saveNow();
    say('Simulation outputs and tick count reset.', 'info');
  });
  speedInput.addEventListener('input', e => {
    speedVal.textContent = e.target.value;
    if (running) {
      clearTimeout(timer);
      schedule();
    }
  });

  // Presets & board actions
  $('#sr').addEventListener('click', () => loadPreset('sr'));
  $('#half').addEventListener('click', () => loadPreset('half'));
  $('#ring').addEventListener('click', () => loadPreset('ring'));
  $('#clear').addEventListener('click', () => {
    pause(true);
    if (nodes.length || wires.length) pushUndo();
    applyState({ nodes: [], wires: [], seq: 1, tick: 0, snap: snapEnabled });
    say('Board cleared.', 'info');
  });

  // Edit controls
  undoBtn.addEventListener('click', undo);
  redoBtn.addEventListener('click', redo);
  deleteBtn.addEventListener('click', deleteSelected);
  snapToggle.addEventListener('change', e => {
    snapEnabled = e.target.checked;
    saveNow();
    say(snapEnabled ? 'Grid snapping enabled (20px).' : 'Free placement enabled.', 'info');
  });

  // Zoom controls
  zoomOutBtn.addEventListener('click', () => setZoom(zoom - 0.1));
  zoomInBtn.addEventListener('click', () => setZoom(zoom + 0.1));
  window.addEventListener('resize', drawWires);

  // JSON Export / Import
  $('#export').addEventListener('click', () => {
    const payload = JSON.stringify(snapshotData(), null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'gatecraft-circuit.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    say('Circuit exported to gatecraft-circuit.json.', 'ok');
  });

  $('#importBtn').addEventListener('click', () => $('#file').click());
  $('#file').addEventListener('change', async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      pause(true);
      const parsed = JSON.parse(await file.text());
      loadData(parsed, true);
      say(`Imported "${file.name}" (${nodes.length} nodes, ${wires.length} wires).`, 'ok');
    } catch (err) {
      say('Import failed: ' + err.message, 'err');
    } finally {
      e.target.value = '';
    }
  });

  // Restore saved board or load starter circuit
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      loadData(JSON.parse(saved), false);
      say(`Restored autosaved circuit (${nodes.length} nodes, ${wires.length} wires).`, 'info');
    } else {
      loadPreset('sr');
      undoStack = [];
      redoStack = [];
      updateHistoryButtons();
    }
  } catch (e) {
    loadPreset('half');
    undoStack = [];
    redoStack = [];
    updateHistoryButtons();
    say('Autosave could not be restored (' + e.message + '). Loaded Half Adder instead.', 'warn');
  }
})();
