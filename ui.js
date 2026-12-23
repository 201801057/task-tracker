/* Element helpers, saved state, undo and re-rendering. */
(function () {
  const L = window.Logic;
  const KEY = 'groundwork-v1';
  const $ = (id) => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) { if (k === 'data') Object.assign(n.dataset, v); else if (k === 'style') for (const [a, b] of Object.entries(v)) n.style.setProperty(a, b); else if (k === 'list') n.setAttribute('list', v); else n[k] = v; }
    n.append(...kids.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false));
    return n;
  };
  const svg = (tag, attrs = {}, ...kids) => { const n = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); n.append(...kids); return n; };

  const PATHS = { search: 'M7 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm3.700-1.300L14 14', plus: 'M8 3v10M3 8h10', home: 'M2.500 7.500 8 3l5.500 4.500V13h-11Z', all: 'M3 4h10M3 8h10M3 12h10', page: 'M4 2h5l3 3v9H4ZM9 2v3h3', view: 'M2 4h12M4.500 8h7M7 12h2', close: 'M4 4l8 8M12 4l-8 8', menu: 'M2 4h12M2 8h12M2 12h12', caret: 'M6 4l4 4-4 4', grip: 'M6 4v.010M10 4v.010M6 8v.010M10 8v.010M6 12v.010M10 12v.010', block: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12ZM4 4l8 8', more: 'M3 8v.010M8 8v.010M13 8v.010' };
  const icon = (name) => svg('svg', { viewBox: '0 0 16 16', class: 'icon', 'aria-hidden': 'true' }, svg('path', { d: PATHS[name] }));
  const pie = { backlog: 0, todo: 0, doing: 0.5, done: 1, cancelled: 1 };
  function stateIcon(state) {
    const s = svg('svg', { viewBox: '0 0 16 16', class: `state ${state}`, 'aria-hidden': 'true' }, svg('circle', { cx: 8, cy: 8, r: 6, class: 'ring' }));
    if (pie[state] === 0.5) s.append(svg('path', { d: 'M8 4.500a3.500 3.500 0 0 1 0 7Z', class: 'fill' }));
    if (state === 'done') s.append(svg('circle', { cx: 8, cy: 8, r: 6, class: 'fill' }), svg('path', { d: 'M5.300 8.200l1.900 1.900 3.600-4', class: 'mark' }));
    if (state === 'cancelled') s.append(svg('path', { d: 'M5.800 5.800l4.400 4.400M10.200 5.800l-4.400 4.400', class: 'cross' }));
    return s;
  }
  function priorityIcon(p) {
    const level = { urgent: 4, high: 3, medium: 2, low: 1, none: 0 }[p];
    return svg('svg', { viewBox: '0 0 16 16', class: `prio ${p}`, role: 'img', 'aria-label': L.labelOf(L.PRIORITIES, p) }, ...[0, 1, 2, 3].map((n) => svg('rect', { x: 1 + n * 3.8, y: 10 - n * 2.6, width: 2.6, height: 4 + n * 2.6, rx: 1, class: n < level ? 'on' : 'off' })));
  }
  const button = (label, onclick, cls = 'plain', ic) => el('button', { type: 'button', className: cls, onclick }, ic && icon(ic), label);
  const iconButton = (name, label, onclick, cls = 'ib') => el('button', { type: 'button', className: cls, title: label, ariaLabel: label, onclick }, icon(name));
  function pick(value, options, onChange, label, cls = '') {
    const s = el('select', { ariaLabel: label, className: cls }, options.map(([v, t]) => el('option', { value: v, textContent: t })));
    s.value = value; s.onchange = () => onChange(s.value);
    return s;
  }
  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const niceDate = (d) => { const x = L.toDate(d); return x.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(x.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) }); };
  function dueText(item) {
    const n = L.daysBetween(L.today(), item.due);
    return { text: n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n === -1 ? 'Yesterday' : niceDate(item.due), late: n < 0 && L.isOpen(item), soon: n === 0 && L.isOpen(item) };
  }

  /* Store */
  const App = { state: L.empty(), render() {} };
  const undo = [];
  let saveFailed = false;
  function load() {
    let text = null;
    try { text = localStorage.getItem(KEY); if (text) App.state = L.normalise(JSON.parse(text)); }
    catch {
      // Keep the unreadable copy so a later save can't destroy it.
      if (text) { try { localStorage.setItem(`${KEY}-unreadable`, text); } catch { /* storage full or blocked */ } toast('Saved data couldn’t be read. A copy was kept in this browser.'); }
    }
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(App.state)); saveFailed = false; }
    catch { if (!saveFailed) toast('This browser couldn’t save. Download a backup before you leave.'); saveFailed = true; }
  }
  const remember = (snapshot = App.state) => { undo.push(snapshot); if (undo.length > 50) undo.shift(); };
  /* State is never edited in place, so an old reference is a full snapshot. */
  function commit(next, message) {
    if (next === App.state) return;
    remember(); App.state = next; save(); refresh();
    if (message) toast(message, stepBack);
  }
  function attempt(fn, message) { try { commit(fn(App.state), message); } catch (e) { toast(e.message); refresh(); } }
  function quiet(next) { App.state = next; save(); }
  function stepBack() {
    if (!undo.length) return toast('Nothing to undo.');
    App.state = undo.pop(); save(); App.redrawEditor = true; refresh(); $('toast').hidden = true;
  }

  /* Redrawing between mousedown and click would swallow the click, so wait for it. */
  let pressed = false; let waiting = false;
  addEventListener('pointerdown', () => { pressed = true; }, true);
  const release = () => { pressed = false; if (waiting) setTimeout(() => { if (waiting) { waiting = false; App.render(); } }, 0); };
  for (const e of ['pointerup', 'pointercancel', 'dragend']) addEventListener(e, release, true);
  function refresh() { if (pressed) waiting = true; else { waiting = false; App.render(); } }

  let timer;
  function toast(message, action) {
    clearTimeout(timer); const t = $('toast'); const b = t.querySelector('button');
    t.querySelector('span').textContent = message; b.hidden = !action; b.onclick = action || null; t.hidden = false;
    timer = setTimeout(() => { t.hidden = true; }, 6000);
  }
  /* Text that saves on every keystroke but redraws and records undo once, on leaving. */
  function liveText(node, apply) {
    let before = null;
    node.addEventListener('focus', () => { before = App.state; });
    node.addEventListener('input', () => { if (!before) before = App.state; quiet(apply(App.state, node.value)); });
    node.addEventListener('blur', () => { if (before && before !== App.state) { remember(before); refresh(); } before = null; });
    return node;
  }
  function autosize(t) { const fit = () => { t.style.height = 'auto'; t.style.height = `${t.scrollHeight}px`; }; t.addEventListener('input', fit); requestAnimationFrame(fit); return t; }

  /* fields: [name, label, type, value, options] */
  function formDialog(title, fields, onSave, saveLabel = 'Save') {
    const d = $('dialog'); const err = el('p', { className: 'error', role: 'alert', hidden: true });
    const form = el('form', { noValidate: true }, el('h2', { textContent: title, id: 'dialog-title' }), err,
      fields.map(([name, label, type, value = '', options]) => el('label', {}, label, type === 'select' ? Object.assign(pick(value, options, () => {}, label), { name }) : el('input', { name, type, value, maxLength: 80, autocomplete: 'off' }))),
      el('div', { className: 'actions' }, button('Cancel', () => d.close()), el('button', { type: 'submit', className: 'primary', textContent: saveLabel })));
    form.onsubmit = (e) => {
      e.preventDefault();
      const problem = onSave(Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, v.trim()])));
      if (problem) { err.textContent = problem; err.hidden = false; } else d.close();
    };
    d.setAttribute('aria-labelledby', 'dialog-title'); d.replaceChildren(form); d.showModal();
  }
  function download(name, type, body) { const a = el('a', { href: URL.createObjectURL(new Blob([body], { type })), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }

  addEventListener('storage', (e) => { if (e.key === KEY && e.newValue) { load(); App.redrawEditor = true; refresh(); } });
  Object.assign(App, { $, el, svg, icon, stateIcon, priorityIcon, button, iconButton, pick, plural, niceDate, dueText, load, save, remember, commit, attempt, quiet, stepBack, refresh, toast, liveText, autosize, formDialog, download });
  window.App = App;
})();
