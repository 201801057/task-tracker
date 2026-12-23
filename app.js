/* Sidebar, task views, task panel, search and shortcuts. */
(function () {
  const L = window.Logic; const A = window.App;
  const { $, el, svg, icon, stateIcon, priorityIcon, button, iconButton, pick, plural, niceDate, dueText, commit, attempt, toast, liveText, formDialog } = A;
  const ui = { open: '', month: L.today().slice(0, 7), collapsed: new Set(), editor: null, editorPage: '', focusTitle: false };
  const PREFS = 'groundwork-prefs-v1';
  let prefs = {}; try { prefs = JSON.parse(localStorage.getItem(PREFS)) || {}; } catch { /* start with defaults */ }
  const get = (list, id) => A.state[list].find((x) => x.id === id);
  const put = (state, list, id, props) => ({ ...state, [list]: state[list].map((x) => (x.id === id ? { ...x, ...props } : x)) });
  const route = () => { const [name = 'home', id = '', tab = ''] = location.hash.replace(/^#\/?/, '').split('/'); return { name: name || 'home', id, tab }; };
  const go = (path) => { if (location.hash === `#/${path}`) A.refresh(); else location.hash = `#/${path}`; document.body.classList.remove('menu-open'); };
  const openItem = (id) => { ui.open = id; A.refresh(); };
  const setItem = (id, patch, message) => attempt((s) => L.updateItem(s, id, patch), message);
  const swatch = (color) => el('i', { className: `swatch c${color}` });

  /* Create dialogs */
  function newProject() {
    formDialog('New project', [['name', 'Name', 'text'], ['key', 'Short code for task numbers, such as WEB', 'text']], (v) => {
      if (!v.name) return 'Enter a project name.';
      const key = (v.key || v.name).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
      if (!key) return 'Enter a short code using letters or numbers.';
      if (A.state.projects.some((p) => p.key === key)) return `${key} is already used. Choose another code.`;
      const p = { id: L.newId(), name: v.name, key, color: A.state.projects.length % 6, next: 1 };
      commit({ ...A.state, projects: [...A.state.projects, p] }); go(`project/${p.id}`);
    }, 'Create project');
  }
  function newTask(defaults = {}) {
    const { projects } = A.state; if (!projects.length) return newProject();
    const r = route(); const here = r.name === 'project' ? r.id : (get('cycles', r.id) || get('modules', r.id) || get('views', r.id) || {}).projectId;
    formDialog('New task', [['title', 'Task', 'text'], ['projectId', 'Project', 'select', here || projects[0].id, projects.map((p) => [p.id, p.name])], ['priority', 'Priority', 'select', 'none', L.PRIORITIES], ['due', 'Due date', 'date', defaults.due || '']], (v) => {
      const q = L.quickParse(v.title); if (!q.title) return 'Enter what needs doing.';
      create({ ...defaults, ...q, projectId: v.projectId, priority: q.priority || v.priority, due: q.due || v.due });
    }, 'Create task');
  }
  function create(fields) {
    // A cycle or module belongs to one project, so drop it when the task goes elsewhere.
    const f = { ...fields };
    for (const [k, list] of [['cycleId', 'cycles'], ['moduleId', 'modules']]) if (f[k] && (get(list, f[k]) || {}).projectId !== f.projectId) delete f[k];
    const [next, item] = L.addItem(A.state, f); commit(next, `${L.itemKey(next, item)} created`); return item;
  }
  function newCycle(projectId, c) {
    formDialog(c ? 'Edit cycle' : 'New cycle', [['name', 'Name', 'text', c ? c.name : `Cycle ${A.state.cycles.filter((x) => x.projectId === projectId).length + 1}`], ['start', 'Starts', 'date', c ? c.start : L.today()], ['end', 'Ends', 'date', c ? c.end : L.addDays(L.today(), 13)]], (v) => {
      if (!v.name) return 'Enter a name.'; if (!L.isDate(v.start) || !L.isDate(v.end)) return 'Choose both dates.'; if (v.end < v.start) return 'The end date is before the start date.'; if (L.daysBetween(v.start, v.end) > 365) return 'A cycle can be up to a year long.';
      commit(c ? put(A.state, 'cycles', c.id, v) : { ...A.state, cycles: [...A.state.cycles, { id: L.newId(), projectId, ...v }] });
    });
  }
  function newModule(projectId, m) {
    formDialog(m ? 'Rename module' : 'New module', [['name', 'Name', 'text', m ? m.name : '']], (v) => { if (!v.name) return 'Enter a name.'; commit(m ? put(A.state, 'modules', m.id, v) : { ...A.state, modules: [...A.state.modules, { id: L.newId(), projectId, ...v }] }); });
  }
  const TEMPLATES = { '': '', meeting: '## Agenda\n- \n## Notes\n- \n## Decisions\n- \n## Actions\n- [ ] ', week: '## This week’s goals\n- [ ] \n## Monday\n- [ ] \n## Tuesday\n- [ ] \n## Wednesday\n- [ ] \n## Thursday\n- [ ] \n## Friday\n- [ ] \n## What went well\n- ', spec: '## Problem\nWhat is wrong today, and for whom?\n## Goals\n- \n## Not included\n- \n## Design\nHow it works.\n## Data changes\n- \n## Rollout and rollback\n1. \n## Open questions\n- [ ] ' };
  function newPage(parentId = '') {
    formDialog(parentId ? 'New page inside this one' : 'New page', [['title', 'Title', 'text'], ['template', 'Start from', 'select', '', [['', 'Empty page'], ['meeting', 'Meeting notes'], ['week', 'Weekly plan'], ['spec', 'Tech spec']]]], (v) => {
      const blocks = L.fromMarkdown(TEMPLATES[v.template].replace(/^(- \[ \]|-|\d\.) $/gm, '$1 \u200b')).map((b) => ({ ...b, text: b.text.replace('\u200b', '') }));
      const p = { id: L.newId(), parentId, title: v.title, icon: '', updated: L.today(), blocks: blocks.length ? blocks : [L.block()] };
      commit({ ...A.state, pages: [...A.state.pages, p] }); ui.focusTitle = !v.title; go(`page/${p.id}`);
    }, 'Create page');
  }

  /* Sidebar */
  function drawSide() {
    const r = route(); const on = (path) => (`${r.name}/${r.id}`.replace(/\/$/, '') === path ? 'nav on' : 'nav');
    const link = (path, label, lead, extra) => { const a = el('a', { className: on(path), href: `#/${path}`, onclick: () => document.body.classList.remove('menu-open') }, lead, el('span', { textContent: label }), extra); if (on(path) === 'nav on') a.ariaCurrent = 'page'; return a; };
    const tree = (parentId, depth) => A.state.pages.filter((p) => p.parentId === parentId).map((p) => {
      const kids = A.state.pages.some((x) => x.parentId === p.id); const shut = ui.collapsed.has(p.id);
      return el('div', { style: { '--depth': depth } }, el('div', { className: 'tree' },
        kids ? iconButton('caret', shut ? 'Show pages inside' : 'Hide pages inside', () => { if (shut) ui.collapsed.delete(p.id); else ui.collapsed.add(p.id); drawSide(); }, `twist${shut ? '' : ' open'}`) : el('span', { className: 'twist' }),
        link(`page/${p.id}`, p.title || 'Untitled', p.icon ? el('span', { className: 'emoji', textContent: p.icon }) : icon('page'))), kids && !shut ? tree(p.id, depth + 1) : null);
    });
    const head = (label, act, hint) => el('div', { className: 'side-head' }, el('h2', { textContent: label }), act && iconButton('plus', hint, act));
    const late = L.filterItems(A.state.items, { due: 'overdue' }).length;
    const top = $('side').scrollTop;
    $('side').replaceChildren(
      el('a', { className: 'brand', href: '#/home' }, el('img', { src: 'favicon.svg', alt: '' }), 'Groundwork'),
      el('div', { className: 'side-actions' }, button('New task', () => newTask(), 'primary', 'plus'), iconButton('search', 'Search (Ctrl or ⌘ K)', openPalette, 'ib boxed')),
      el('nav', { ariaLabel: 'Main' }, link('home', 'Home', icon('home'), late ? el('b', { className: 'count', textContent: late, title: `${late} overdue` }) : null), link('all', 'All tasks', icon('all')),
        head('Projects', newProject, 'New project'), A.state.projects.map((p) => link(`project/${p.id}`, p.name, swatch(p.color))),
        A.state.views.length ? [head('Saved views'), A.state.views.map((v) => link(`view/${v.id}`, v.name, icon('view')))] : null,
        head('Pages', () => newPage(), 'New page'), tree('', 0)),
      el('div', { className: 'side-foot' }, button('Download backup', backup, 'link'), button('Import backup', () => $('file').click(), 'link'), button('Keyboard shortcuts', shortcuts, 'link'), button('Delete everything', wipe, 'link')));
    $('side').scrollTop = top;
  }
  const backup = () => A.download(`groundwork-${L.today()}.json`, 'application/json', JSON.stringify(A.state, null, 2));
  function wipe() { if (confirm('Delete every project, task and page from this browser?')) { ui.open = ''; commit(L.empty(), 'Everything deleted'); go('home'); } }
  $('file').onchange = async () => {
    const f = $('file').files[0]; $('file').value = ''; if (!f) return;
    try {
      const next = L.normalise(JSON.parse(await f.text())); const has = A.state.items.length + A.state.pages.length + A.state.projects.length;
      if (has && !confirm('Replace everything here with this backup?')) return;
      ui.open = ''; A.redrawEditor = true; commit(next, `Backup loaded: ${plural(next.items.length, 'task')}, ${plural(next.pages.length, 'page')}`); go('home');
    } catch { toast('That file isn’t a Groundwork backup.'); }
  };

  /* Shared pieces */
  const header = (title, ...actions) => el('header', { className: 'head' }, iconButton('menu', 'Open menu', () => document.body.classList.add('menu-open'), 'ib burger'), typeof title === 'string' ? el('h1', { textContent: title }) : title, el('div', { className: 'head-actions' }, actions));
  const chips = (item) => item.labels.map((l) => el('span', { className: 'chip', textContent: l }));
  function dueChip(item) { if (!item.due) return null; const d = dueText(item); return el('span', { className: `due${d.late ? ' late' : d.soon ? ' soon' : ''}`, textContent: d.text }); }
  const blocked = (item) => (L.isOpen(item) && L.openBlockers(A.state, item).length ? el('span', { className: 'blocked', title: `Blocked by ${L.openBlockers(A.state, item).map((b) => L.itemKey(A.state, b)).join(', ')}` }, icon('block'), 'Blocked') : null);
  function subCount(item) { const kids = A.state.items.filter((i) => i.parentId === item.id); if (!kids.length) return null; const p = L.progress(kids); return el('span', { className: 'soft', textContent: `${p.done}/${p.total}`, title: 'Subtasks done' }); }
  function check(item) { const done = item.state === 'done'; return el('button', { type: 'button', className: 'check', ariaLabel: `${done ? 'Reopen' : 'Finish'} ${item.title}`, title: done ? 'Reopen' : 'Mark done', onclick: () => setItem(item.id, { state: done ? 'todo' : 'done' }, done ? 'Task reopened' : 'Task done') }, stateIcon(item.state)); }
  function row(item, dnd) {
    const n = el('div', { className: `row${L.isOpen(item) ? '' : ' closed'}${ui.open === item.id ? ' on' : ''}`, draggable: Boolean(dnd) }, check(item), el('span', { className: 'key', textContent: L.itemKey(A.state, item) }),
      el('button', { type: 'button', className: 'title', textContent: item.title || 'Untitled', onclick: () => openItem(item.id) }), el('div', { className: 'meta' }, blocked(item), subCount(item), chips(item), dueChip(item), item.priority !== 'none' && priorityIcon(item.priority)));
    if (dnd) dnd(n, item); return n;
  }
  const empty = (title, text, ...actions) => el('div', { className: 'empty' }, el('h2', { textContent: title }), el('p', { textContent: text }), el('div', { className: 'row-gap' }, actions));
  function quickAdd(defaults, hint = 'Add a task. Try: Book dentist @fri !high #health') {
    const input = el('input', { type: 'text', className: 'quick', placeholder: hint, ariaLabel: 'Add a task', maxLength: 300, id: 'quick' });
    input.onkeydown = (e) => {
      if (e.key !== 'Enter' || e.isComposing) return; const q = L.quickParse(input.value); if (!q.title) return;
      const projectId = defaults.projectId || (A.state.projects[0] || {}).id; if (!projectId) return newProject();
      create({ ...defaults, projectId, ...q, labels: [...new Set([...(defaults.labels || []), ...q.labels])] }); const next = $('quick'); if (next) next.focus();
    };
    return input;
  }
  const bar = (ratio) => el('div', { className: 'bar' }, el('i', { style: { width: `${Math.round(ratio * 100)}%` } }));

  /* Task layouts */
  function dragTo(node, item) { node.ondragstart = (e) => { e.dataTransfer.setData('application/x-task', item.id); e.dataTransfer.effectAllowed = 'move'; node.classList.add('dragging'); }; node.ondragend = () => node.classList.remove('dragging'); }
  function dropOn(node, run) {
    const ok = (e) => e.dataTransfer.types.includes('application/x-task');
    node.ondragover = (e) => { if (ok(e)) { e.preventDefault(); e.stopPropagation(); node.classList.add('over'); } };
    node.ondragleave = (e) => { if (!node.contains(e.relatedTarget)) node.classList.remove('over'); };
    node.ondrop = (e) => { if (!ok(e)) return; e.preventDefault(); e.stopPropagation(); node.classList.remove('over'); run(e.dataTransfer.getData('application/x-task')); };
  }
  function place(id, group, beforeId) {
    if (id === beforeId) return; const item = get('items', id); if (!item) return;
    for (const [k, list] of [['cycleId', 'cycles'], ['moduleId', 'modules']]) if (group.patch && group.patch[k] && get(list, group.patch[k]).projectId !== item.projectId) return toast('That belongs to a different project.');
    setItem(id, { ...(group.patch || {}), order: L.orderBefore(A.state.items, id, beforeId) });
  }
  const groupsOf = (items, p) => L.groupItems(A.state, L.sortItems(items, p.sort), p.group);
  const groupHead = (g, by) => el('div', { className: 'group-head' }, by === 'state' && stateIcon(g.id), by === 'priority' && priorityIcon(g.id), el('h2', { textContent: g.name }), el('span', { className: 'soft', textContent: g.items.length }));
  const LAYOUT = {
    list: (items, p) => el('div', { className: 'list' }, groupsOf(items, p).filter((g) => g.items.length).map((g) => {
      const s = el('section', {}, p.group !== 'none' && groupHead(g, p.group), g.items.map((i) => row(i, (n, it) => { dragTo(n, it); dropOn(n, (id) => place(id, g, it.id)); }))); dropOn(s, (id) => place(id, g)); return s;
    })),
    board: (items, p, defaults) => el('div', { className: 'board' }, groupsOf(items, p.group === 'none' ? { ...p, group: 'state' } : p).map((g) => {
      const by = p.group === 'none' ? 'state' : p.group;
      const col = el('section', { className: 'column', ariaLabel: g.name }, el('div', { className: 'column-head' }, groupHead(g, by), g.patch && iconButton('plus', `Add task to ${g.name}`, () => newTask({ ...defaults, ...g.patch }))),
        g.items.map((i) => { const c = el('article', { className: `card${ui.open === i.id ? ' on' : ''}`, draggable: true }, el('div', { className: 'card-top' }, el('span', { className: 'key', textContent: L.itemKey(A.state, i) }), i.priority !== 'none' && priorityIcon(i.priority)), el('button', { type: 'button', className: 'title', textContent: i.title || 'Untitled', onclick: () => openItem(i.id) }), el('div', { className: 'meta' }, dueChip(i), blocked(i), subCount(i), chips(i))); dragTo(c, i); dropOn(c, (id) => place(id, g, i.id)); return c; }));
      dropOn(col, (id) => place(id, g)); return col;
    })),
    table: (items, p) => el('div', { className: 'scroll' }, el('table', {}, el('thead', {}, el('tr', {}, ['Key', 'Task', 'State', 'Priority', 'Start', 'Due', 'Cycle', 'Module', 'Estimate'].map((t) => el('th', { textContent: t, scope: 'col' })))), el('tbody', {}, groupsOf(items, { ...p, group: 'none' })[0].items.map((i) => {
      const own = (list, none) => [['', none], ...A.state[list].filter((c) => c.projectId === i.projectId).map((c) => [c.id, c.name])]; const set = (k) => (v) => setItem(i.id, { [k]: v });
      const date = (k, label) => el('input', { type: 'date', value: i[k], ariaLabel: `${label} for ${i.title}`, onchange: (e) => set(k)(e.target.value) });
      return el('tr', {}, el('td', { className: 'key', textContent: L.itemKey(A.state, i) }), el('td', {}, el('button', { type: 'button', className: 'title', textContent: i.title || 'Untitled', onclick: () => openItem(i.id) })), el('td', {}, pick(i.state, L.STATES, set('state'), 'State')), el('td', {}, pick(i.priority, L.PRIORITIES, set('priority'), 'Priority')), el('td', {}, date('start', 'Start date')), el('td', {}, date('due', 'Due date')), el('td', {}, pick(i.cycleId, own('cycles', 'None'), set('cycleId'), 'Cycle')), el('td', {}, pick(i.moduleId, own('modules', 'None'), set('moduleId'), 'Module')), el('td', {}, el('input', { type: 'number', min: 0, step: 0.5, value: i.estimate || '', ariaLabel: `Estimate for ${i.title}`, onchange: (e) => set('estimate')(Math.max(0, Number(e.target.value) || 0)) })));
    })))),
    calendar: (items, p, defaults) => {
      const days = L.monthGrid(ui.month); const move = (n) => { const d = L.toDate(`${ui.month}-01`); d.setMonth(d.getMonth() + n); ui.month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; A.refresh(); }; const undated = items.filter((i) => !i.due && L.isOpen(i)).length;
      return el('div', {}, el('div', { className: 'cal-head' }, el('h2', { textContent: L.toDate(`${ui.month}-01`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) }), button('Previous', () => move(-1)), button('This month', () => { ui.month = L.today().slice(0, 7); A.refresh(); }), button('Next', () => move(1)), undated ? el('span', { className: 'soft', textContent: `${plural(undated, 'open task')} without a due date` }) : null),
        el('div', { className: 'scroll' }, el('div', { className: 'cal' }, ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => el('div', { className: 'dow', textContent: d })), days.map((day) => {
          const c = el('div', { className: `day${day.startsWith(ui.month) ? '' : ' out'}${day === L.today() ? ' today' : ''}` }, el('div', { className: 'day-top' }, el('span', { textContent: Number(day.slice(8)) }), iconButton('plus', `Add task due ${niceDate(day)}`, () => newTask({ ...defaults, due: day }))),
            L.sortItems(items.filter((i) => i.due === day), p.sort).map((i) => { const b = el('button', { type: 'button', className: `event${L.isOpen(i) ? '' : ' closed'}`, draggable: true, title: i.title, onclick: () => openItem(i.id) }, stateIcon(i.state), el('span', { textContent: i.title })); dragTo(b, i); return b; }));
          dropOn(c, (id) => setItem(id, { due: day })); return c;
        }))));
    },
    timeline: (items) => {
      const dated = L.sortItems(items.filter((i) => i.due || i.start).map((i) => { const a = i.start || i.due; const b = i.due || i.start; return { ...i, a: a < b ? a : b, b: a < b ? b : a }; }), 'manual').sort((x, y) => x.a.localeCompare(y.a));
      if (!dated.length) return empty('Nothing to place yet', 'Give a task a start or due date and it will show here.');
      const t = L.today(); const low = L.addDays(t, -60); const high = L.addDays(t, 300);
      const min = dated.reduce((m, i) => (i.a < m ? i.a : m), t); const max = dated.reduce((m, i) => (i.b > m ? i.b : m), t);
      const from = L.addDays(min < low ? low : min, -3); const to = L.addDays(max > high ? high : max, 10); const count = L.daysBetween(from, to) + 1;
      const shown = dated.filter((i) => i.b >= from && i.a <= to); const col = (d) => Math.max(0, Math.min(count - 1, L.daysBetween(from, d)));
      return el('div', { className: 'scroll' }, el('div', { className: 'gantt', style: { '--days': count } }, el('div', { className: 'gantt-head' }, Array.from({ length: count }, (_, n) => L.addDays(from, n)).map((d, n) => (L.toDate(d).getDay() === 1 || n === 0 ? el('span', { style: { '--at': n }, textContent: niceDate(d) }) : null))), el('i', { className: 'now', style: { '--at': col(t) }, title: 'Today' }),
        shown.map((i) => { const start = col(i.a); const len = col(i.b) - start + 1; return el('div', { className: 'lane' }, el('button', { type: 'button', className: `span ${i.state}`, style: { '--at': start, '--len': len }, title: `${i.title}: ${niceDate(i.a)} to ${niceDate(i.b)}`, onclick: () => openItem(i.id), ariaLabel: i.title }), el('span', { className: 'span-label', style: { '--at': start + len }, textContent: i.title })); })),
      dated.length > shown.length ? el('p', { className: 'soft', textContent: `${plural(dated.length - shown.length, 'task')} outside this range` }) : null);
    },
  };

  function tasksView(all, key, defaults, base = {}) {
    const p = { layout: 'list', group: 'state', sort: 'manual', filter: {}, ...base, ...prefs[key] };
    const set = (x) => { prefs[key] = { ...p, ...x }; try { localStorage.setItem(PREFS, JSON.stringify(prefs)); } catch { /* preferences are optional */ } A.refresh(); };
    const setF = (k) => (v) => set({ filter: { ...p.filter, [k]: v } });
    const items = L.filterItems(all, p.filter); const active = Object.values(p.filter).some(Boolean);
    const find = el('input', { type: 'search', className: 'find', placeholder: 'Filter by text', ariaLabel: 'Filter by text', value: p.filter.text || '', id: 'find' });
    find.oninput = () => { const pos = find.selectionStart; setF('text')(find.value); const n = $('find'); if (n && n !== find) { n.focus(); n.setSelectionRange(pos, pos); } };
    const saveView = () => formDialog('Save this view', [['name', 'Name', 'text']], (v) => { if (!v.name) return 'Enter a name.'; const view = { id: L.newId(), projectId: defaults.projectId || '', name: v.name, layout: p.layout, group: p.group, sort: p.sort, filter: p.filter }; commit({ ...A.state, views: [...A.state.views, view] }); go(`view/${view.id}`); });
    return [
      el('div', { className: 'tools' }, el('div', { className: 'segments', role: 'group', ariaLabel: 'Layout' }, L.LAYOUTS.map(([id, label]) => { const b = button(label, () => set({ layout: id }), ''); b.ariaPressed = String(p.layout === id); return b; })),
        ['list', 'board'].includes(p.layout) && pick(p.group, [['state', 'Group: state'], ['priority', 'Group: priority'], ['label', 'Group: label'], ['cycle', 'Group: cycle'], ['module', 'Group: module'], ['none', 'No groups']], (v) => set({ group: v }), 'Group by'),
        ['list', 'board', 'table'].includes(p.layout) && pick(p.sort, [['manual', 'Sort: my order'], ['priority', 'Sort: priority'], ['due', 'Sort: due date'], ['created', 'Sort: newest'], ['title', 'Sort: name']], (v) => set({ sort: v }), 'Sort by')),
      el('div', { className: 'tools filters' }, find, pick(p.filter.state || '', [['', 'Any state'], ['open', 'Not finished'], ...L.STATES], setF('state'), 'Filter by state', p.filter.state ? 'set' : ''), pick(p.filter.priority || '', [['', 'Any priority'], ...L.PRIORITIES], setF('priority'), 'Filter by priority', p.filter.priority ? 'set' : ''),
        pick(p.filter.label || '', [['', 'Any label'], ...L.allLabels(all).map((l) => [l, l])], setF('label'), 'Filter by label', p.filter.label ? 'set' : ''), pick(p.filter.due || '', [['', 'Any due date'], ['overdue', 'Overdue'], ['week', 'Next 7 days'], ['none', 'No due date']], setF('due'), 'Filter by due date', p.filter.due ? 'set' : ''),
        active && button('Clear filters', () => set({ filter: {} }), 'link'), key.startsWith('view/') ? null : button('Save view', saveView, 'link'), button('Export to CSV', () => A.download(`groundwork-tasks-${L.today()}.csv`, 'text/csv', `\ufeff${L.toCsv(A.state, items)}`), 'link')),
      quickAdd(defaults),
      items.length || ['board', 'calendar'].includes(p.layout) ? LAYOUT[p.layout](items, p, defaults) : active ? empty('No tasks match these filters', 'Clear a filter to see more.', button('Clear filters', () => set({ filter: {} }))) : empty('No tasks yet', 'Type one in the box above and press Enter.'),
    ];
  }

  /* Screens */
  const SCREENS = {
    home() {
      const { state } = A;
      if (!state.projects.length && !state.pages.length) return [header('Home'), empty('Set up your workspace', 'Projects hold tasks. Pages hold notes, plans and specs. Everything is saved in this browser only.', button('Create a project', newProject, 'primary'), button('Write a page', () => newPage()), button('Look around with sample data', sample))];
      const t = L.today(); const open = state.items.filter(L.isOpen); const late = open.filter((i) => i.due && i.due < t); const now = open.filter((i) => i.due === t); const soon = open.filter((i) => i.due > t && i.due <= L.addDays(t, 7)); const doing = open.filter((i) => i.state === 'doing' && !late.includes(i) && !now.includes(i) && !soon.includes(i));
      const title = late.length ? `${plural(late.length, 'task is', 'tasks are')} overdue` : now.length ? `${plural(now.length, 'task')} due today` : 'Nothing due today';
      const part = (name, list) => (list.length ? el('section', {}, el('div', { className: 'group-head' }, el('h2', { textContent: name }), el('span', { className: 'soft', textContent: list.length })), L.sortItems(list, 'due').map((i) => row(i))) : null);
      const recent = [...state.pages].sort((a, b) => b.updated.localeCompare(a.updated)).slice(0, 6);
      return [header(title), state.projects.length ? quickAdd({}, `Add a task to ${state.projects[0].name}. Try: Call the bank @tomorrow !high`) : null, el('div', { className: 'home' }, el('div', { className: 'list' }, part('Overdue', late), part('Today', now), part('Next 7 days', soon), part('Also in progress', doing), late.length + now.length + soon.length + doing.length ? null : empty('You’re clear for the week', 'Tasks show here when they’re due soon or in progress.')),
        el('div', { className: 'rail' }, state.projects.length ? [el('h2', { textContent: 'Projects' }), state.projects.map((p) => { const g = L.progress(state.items.filter((i) => i.projectId === p.id)); return el('a', { className: 'mini', href: `#/project/${p.id}` }, el('span', {}, swatch(p.color), p.name), el('span', { className: 'soft', textContent: `${g.done} of ${g.total} done` }), bar(g.ratio)); })] : null, recent.length ? [el('h2', { textContent: 'Recent pages' }), recent.map((p) => el('a', { className: 'mini', href: `#/page/${p.id}`, textContent: `${p.icon ? `${p.icon} ` : ''}${p.title || 'Untitled'}` }))] : null))];
    },
    all: () => [header('All tasks'), ...(A.state.projects.length ? tasksView(A.state.items, 'all', {}) : [empty('No projects yet', 'Tasks live inside projects.', button('Create a project', newProject, 'primary'))])],
    project({ id, tab }) {
      const p = get('projects', id); if (!p) return missing(); const items = A.state.items.filter((i) => i.projectId === id);
      const rename = () => formDialog('Edit project', [['name', 'Name', 'text', p.name], ['color', 'Colour', 'select', String(p.color), [['0', 'Green'], ['1', 'Orange'], ['2', 'Blue'], ['3', 'Pink'], ['4', 'Yellow'], ['5', 'Teal']]]], (v) => { if (!v.name) return 'Enter a name.'; commit(put(A.state, 'projects', id, { name: v.name, color: Number(v.color) })); });
      const remove = () => { ui.open = ''; commit(L.removeProject(A.state, id), `${p.name} and its ${plural(items.length, 'task')} deleted`); go('home'); };
      const tabs = el('nav', { className: 'tabs', ariaLabel: 'Project sections' }, [['', 'Tasks'], ['cycles', 'Cycles'], ['modules', 'Modules'], ['insights', 'Insights']].map(([t, label]) => { const a = el('a', { href: `#/project/${id}${t ? `/${t}` : ''}`, textContent: label }); if (t === tab) a.ariaCurrent = 'page'; return a; }));
      const body = { cycles: () => cycles(id), modules: () => modules(id), insights: () => insights(items) }[tab] || (() => tasksView(items, `project/${id}`, { projectId: id }));
      return [header(p.name, button('Edit', rename, 'link'), button('Delete', remove, 'link')), tabs, ...body()];
    },
    cycle({ id }) {
      const c = get('cycles', id); if (!c) return missing(); const items = A.state.items.filter((i) => i.cycleId === id); const g = L.progress(items); const left = L.daysBetween(L.today(), c.end);
      const unfinished = items.filter(L.isOpen); const following = A.state.cycles.filter((x) => x.projectId === c.projectId && x.start > c.start).sort((a, b) => a.start.localeCompare(b.start))[0];
      const carry = () => attempt((s) => unfinished.reduce((acc, i) => L.updateItem(acc, i.id, { cycleId: following.id }), s), `${plural(unfinished.length, 'task')} moved to ${following.name}`);
      return [header(c.name, button('Edit', () => newCycle(c.projectId, c), 'link'), button('Delete', () => { commit({ ...A.state, cycles: A.state.cycles.filter((x) => x.id !== id), items: A.state.items.map((i) => (i.cycleId === id ? { ...i, cycleId: '' } : i)) }, `${c.name} deleted. Its tasks were kept.`); go(`project/${c.projectId}/cycles`); }, 'link')),
        el('div', { className: 'cycle-top' }, el('div', {}, el('p', { className: 'big', textContent: `${g.done} of ${g.total} done` }), bar(g.ratio), el('p', { className: 'soft', textContent: `${niceDate(c.start)} to ${niceDate(c.end)}. ${left < 0 ? 'Finished' : left === 0 ? 'Ends today' : c.start > L.today() ? 'Not started' : `${plural(left, 'day')} left`}.` }), unfinished.length && following ? button(`Move ${plural(unfinished.length, 'unfinished task')} to ${following.name}`, carry) : null), burn(c, items)),
        ...tasksView(items, `cycle/${id}`, { projectId: c.projectId, cycleId: id }, { layout: 'board' })];
    },
    module({ id }) {
      const m = get('modules', id); if (!m) return missing(); const items = A.state.items.filter((i) => i.moduleId === id); const g = L.progress(items);
      return [header(m.name, button('Rename', () => newModule(m.projectId, m), 'link'), button('Delete', () => { commit({ ...A.state, modules: A.state.modules.filter((x) => x.id !== id), items: A.state.items.map((i) => (i.moduleId === id ? { ...i, moduleId: '' } : i)) }, `${m.name} deleted. Its tasks were kept.`); go(`project/${m.projectId}/modules`); }, 'link')), el('div', { className: 'module-top' }, el('p', { className: 'big', textContent: `${g.done} of ${g.total} done` }), bar(g.ratio)), ...tasksView(items, `module/${id}`, { projectId: m.projectId, moduleId: id })];
    },
    view({ id }) {
      const v = get('views', id); if (!v) return missing(); const items = v.projectId ? A.state.items.filter((i) => i.projectId === v.projectId) : A.state.items; const { layout, group, sort, filter } = v;
      return [header(v.name, button('Delete view', () => { commit({ ...A.state, views: A.state.views.filter((x) => x.id !== id) }, 'View deleted. Its tasks were kept.'); go('all'); }, 'link')), ...tasksView(items, `view/${id}`, v.projectId ? { projectId: v.projectId } : {}, { layout, group, sort, filter })];
    },
    page({ id }) {
      const p = get('pages', id); if (!p) return missing();
      const title = liveText(A.autosize(el('textarea', { className: 'page-title', value: p.title, rows: 1, placeholder: 'Untitled', ariaLabel: 'Page title', maxLength: 300 })), (s, v) => put(s, 'pages', id, { title: v.replace(/\n/g, ' '), updated: L.today() }));
      title.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); ui.editor.focusFirst(); } };
      ui.editor = A.editor(id, openItem); ui.editorPage = id;
      const trail = []; for (let x = get('pages', p.parentId); x; x = get('pages', x.parentId)) trail.unshift(el('a', { href: `#/page/${x.id}`, textContent: x.title || 'Untitled' }));
      const kids = A.state.pages.filter((x) => x.parentId === id);
      const inside = (x) => { for (let y = x; y; y = get('pages', y.parentId)) if (y.id === id) return true; return false; };
      const settings = () => formDialog('Page settings', [['icon', 'Icon (one emoji)', 'text', p.icon], ['parentId', 'Keep inside', 'select', p.parentId, [['', 'Top level'], ...A.state.pages.filter((x) => !inside(x)).map((x) => [x.id, x.title || 'Untitled'])]]], (v) => { A.redrawEditor = true; commit(put(A.state, 'pages', id, { icon: [...v.icon].slice(0, 4).join(''), parentId: v.parentId })); });
      const copy = () => { const twin = { ...get('pages', id), id: L.newId(), title: `${get('pages', id).title || 'Untitled'} (copy)`, updated: L.today() }; twin.blocks = twin.blocks.map((b) => ({ ...b, id: L.newId() })); commit({ ...A.state, pages: [...A.state.pages, twin] }, 'Page copied'); go(`page/${twin.id}`); };
      if (ui.focusTitle) { ui.focusTitle = false; setTimeout(() => title.focus(), 0); }
      return [header(el('div', { className: 'trail' }, trail), button('Add page inside', () => newPage(id), 'link'), button('Settings', settings, 'link'), button('Duplicate', copy, 'link'), button('Export Markdown', () => A.download(`${(get('pages', id).title || 'untitled').replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase()}.md`, 'text/markdown', L.toMarkdown(get('pages', id), A.state)), 'link'), button('Delete', () => { commit(L.removePage(A.state, id), kids.length ? 'Page and the pages inside it deleted' : 'Page deleted'); go(p.parentId ? `page/${p.parentId}` : 'home'); }, 'link')),
        el('article', { className: 'page' }, p.icon ? el('div', { className: 'page-icon', textContent: p.icon }) : null, title, ui.editor.root, kids.length ? el('div', { className: 'inside' }, el('h2', { textContent: 'Pages inside' }), kids.map((k) => el('a', { className: 'mini', href: `#/page/${k.id}`, textContent: `${k.icon ? `${k.icon} ` : ''}${k.title || 'Untitled'}` }))) : null)];
    },
  };
  const missing = () => [header('Not here any more'), empty('This was deleted or moved', 'Pick something from the menu, or go home.', button('Go home', () => go('home'), 'primary'))];

  function cycles(projectId) {
    const list = A.state.cycles.filter((c) => c.projectId === projectId).sort((a, b) => b.start.localeCompare(a.start)); const t = L.today(); const add = button('New cycle', () => newCycle(projectId), 'primary');
    if (!list.length) return [empty('No cycles yet', 'A cycle is a fixed stretch of time, such as two weeks, with the tasks you plan to finish in it.', add)];
    return [el('div', { className: 'tools' }, add), el('div', { className: 'tiles' }, list.map((c) => { const g = L.progress(A.state.items.filter((i) => i.cycleId === c.id)); return el('a', { className: 'tile', href: `#/cycle/${c.id}` }, el('h2', { textContent: c.name }), el('p', { className: 'soft', textContent: `${niceDate(c.start)} to ${niceDate(c.end)}, ${c.end < t ? 'finished' : c.start > t ? 'upcoming' : 'running now'}` }), bar(g.ratio), el('p', { textContent: `${g.done} of ${g.total} done` })); }))];
  }
  function modules(projectId) {
    const list = A.state.modules.filter((m) => m.projectId === projectId); const add = button('New module', () => newModule(projectId), 'primary');
    if (!list.length) return [empty('No modules yet', 'A module groups tasks for one feature or goal, with no fixed dates.', add)];
    return [el('div', { className: 'tools' }, add), el('div', { className: 'tiles' }, list.map((m) => { const g = L.progress(A.state.items.filter((i) => i.moduleId === m.id)); return el('a', { className: 'tile', href: `#/module/${m.id}` }, el('h2', { textContent: m.name }), bar(g.ratio), el('p', { textContent: `${g.done} of ${g.total} done` })); }))];
  }
  function burn(c, items) {
    const data = L.burndown(c, items); const total = Math.max(1, ...data.map((d) => d.ideal), ...data.map((d) => d.left || 0)); const x = (n) => 28 + (data.length > 1 ? n / (data.length - 1) : 0) * 324; const y = (v) => 12 + (1 - v / total) * 100; const real = data.filter((d) => d.left !== null);
    const pts = (rows, k) => rows.map((d, n) => `${x(n)},${y(d[k])}`).join(' '); const s = svg('svg', { viewBox: '0 0 360 136', class: 'burn', role: 'img', 'aria-label': `Tasks left: ${real.length ? real.at(-1).left : items.length}` }, svg('line', { x1: 28, x2: 352, y1: 112, y2: 112, class: 'axis' }), svg('polyline', { points: pts(data, 'ideal'), class: 'ideal' }), svg('polyline', { points: pts(real, 'left'), class: 'real' }));
    if (real.length) s.append(svg('circle', { cx: x(real.length - 1), cy: y(real.at(-1).left), r: 4, class: 'dot' }));
    for (const [tx, ty, text, anchor] of [[22, 16, total, 'end'], [22, 116, 0, 'end'], [28, 130, niceDate(c.start), 'start'], [352, 130, niceDate(c.end), 'end']]) { const t = svg('text', { x: tx, y: ty, 'text-anchor': anchor }); t.textContent = text; s.append(t); }
    return el('figure', {}, s, el('figcaption', { className: 'soft', textContent: 'Tasks left each day. The dashed line is an even pace.' }));
  }
  function insights(items) {
    if (!items.length) return [empty('Nothing to measure yet', 'Add some tasks first.')];
    const bars = (title, rows) => { const max = Math.max(1, ...rows.map((r) => r[1])); return el('section', { className: 'chart' }, el('h2', { textContent: title }), rows.map(([name, n]) => el('div', { className: 'hbar' }, el('span', { textContent: name }), bar(n / max), el('b', { textContent: n })))); };
    const count = (list, k) => list.map(([id, name]) => [name, items.filter((i) => i[k] === id).length]); const open = items.filter(L.isOpen); const weeks = L.finishedPerWeek(items); const late = L.filterItems(items, { due: 'overdue' }).length;
    return [el('p', { className: 'big', textContent: `${open.length} open, ${late} overdue, ${items.filter((i) => i.state === 'done').length} done` }), el('div', { className: 'charts' }, bars('By state', count(L.STATES, 'state')), bars('Open tasks by priority', L.PRIORITIES.map(([id, name]) => [name, open.filter((i) => i.priority === id).length])), bars('Finished each week, starting', weeks.map((w) => [niceDate(w.start), w.count])), bars('Open tasks by label', [...L.allLabels(open).map((l) => [l, open.filter((i) => i.labels.includes(l)).length]), ['No label', open.filter((i) => !i.labels.length).length]].sort((a, b) => b[1] - a[1]).slice(0, 8)))];
  }

  /* Task panel */
  function drawPanel() {
    const panel = $('panel'); const item = ui.open && get('items', ui.open); if (!item) { ui.open = ''; panel.hidden = true; panel.replaceChildren(); panel.dataset.id = ''; return; }
    const keep = panel.dataset.id === item.id ? panel.scrollTop : 0; const project = get('projects', item.projectId); const set = (k) => (v) => setItem(item.id, { [k]: v });
    const own = (list, none) => [['', none], ...A.state[list].filter((c) => c.projectId === item.projectId).map((c) => [c.id, c.name])];
    const prop = (label, node) => el('label', { className: 'prop' }, el('span', { textContent: label }), node); const date = (k) => el('input', { type: 'date', value: item[k], onchange: (e) => set(k)(e.target.value) });
    const title = liveText(A.autosize(el('textarea', { className: 'panel-title', value: item.title, rows: 1, ariaLabel: 'Task name', maxLength: 300 })), (s, v) => put(s, 'items', item.id, { title: v.replace(/\n/g, ' ') })); title.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); title.blur(); } };
    const desc = liveText(A.autosize(el('textarea', { className: 'desc', value: item.desc, rows: 3, placeholder: 'Add details', ariaLabel: 'Details', maxLength: 20000 })), (s, v) => put(s, 'items', item.id, { desc: v }));
    const kids = L.sortItems(A.state.items.filter((i) => i.parentId === item.id)); const blockers = item.blockedBy.map((b) => get('items', b)).filter(Boolean); const parent = get('items', item.parentId); const mentions = A.state.pages.filter((p) => p.blocks.some((b) => b.itemId === item.id));
    const enter = (placeholder, run, id) => el('input', { type: 'text', placeholder, ariaLabel: placeholder, id, onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing && e.target.value.trim()) { run(e.target.value.trim()); const n = $(id); if (n) n.focus(); } } });
    const others = A.state.items.filter((i) => i.id !== item.id && !item.blockedBy.includes(i.id)).map((i) => [i.id, `${L.itemKey(A.state, i)} ${i.title}`]);
    const history = [...item.comments.map((c, n) => ({ ...c, n, said: true })), ...item.activity].sort((a, b) => b.at.localeCompare(a.at));
    const duplicate = () => { const { title: t, desc: d, state, priority, labels, start, due, parentId, cycleId, moduleId, estimate, projectId } = item; ui.open = create({ title: `${t} (copy)`, desc: d, state, priority, labels, start, due, parentId, cycleId, moduleId, estimate, projectId }).id; A.refresh(); };
    panel.replaceChildren(...[el('div', { className: 'panel-head' }, swatch(project.color), el('span', { className: 'key', textContent: L.itemKey(A.state, item) }), button('Duplicate', duplicate, 'link'), button('Delete', () => { ui.open = ''; commit(L.removeItem(A.state, item.id), kids.length ? 'Task and its subtasks deleted' : 'Task deleted'); }, 'link'), iconButton('close', 'Close (Esc)', () => openItem(''))),
      parent ? button(`Part of ${L.itemKey(A.state, parent)} ${parent.title}`, () => openItem(parent.id), 'link') : null, title, desc,
      el('div', { className: 'props' }, prop('State', pick(item.state, L.STATES, set('state'), 'State')), prop('Priority', pick(item.priority, L.PRIORITIES, set('priority'), 'Priority')), prop('Start', date('start')), prop('Due', date('due')), prop('Repeats', pick(item.repeat, L.REPEATS, set('repeat'), 'Repeats')), prop('Estimate (hours)', el('input', { type: 'number', min: 0, step: 0.5, value: item.estimate || '', onchange: (e) => set('estimate')(Math.max(0, Number(e.target.value) || 0)) })), prop('Cycle', pick(item.cycleId, own('cycles', 'None'), set('cycleId'), 'Cycle')), prop('Module', pick(item.moduleId, own('modules', 'None'), set('moduleId'), 'Module'))),
      el('section', {}, el('h2', { textContent: 'Labels' }), item.labels.length ? el('div', { className: 'chips' }, item.labels.map((l) => el('button', { type: 'button', className: 'chip', title: 'Remove label', ariaLabel: `Remove label ${l}`, onclick: () => set('labels')(item.labels.filter((x) => x !== l)) }, l, icon('close')))) : null, enter('Add a label and press Enter', (v) => set('labels')([...new Set([...item.labels, v.toLowerCase().slice(0, 60)])]), 'add-label')),
      el('section', {}, el('h2', { textContent: kids.length ? `Subtasks (${L.progress(kids).done} of ${L.progress(kids).total} done)` : 'Subtasks' }), kids.map((k) => row(k)), enter('Add a subtask and press Enter', (v) => { const q = L.quickParse(v); if (q.title) create({ ...q, projectId: item.projectId, parentId: item.id, cycleId: item.cycleId, moduleId: item.moduleId }); }, 'add-sub')),
      el('section', {}, el('h2', { textContent: 'Blocked by' }), blockers.map((b) => el('div', { className: 'blocker' }, row(b), iconButton('close', `Remove ${L.itemKey(A.state, b)} as a blocker`, () => set('blockedBy')(item.blockedBy.filter((x) => x !== b.id))))), others.length ? pick('', [['', 'Choose a task that must finish first'], ...others], (v) => v && set('blockedBy')([...item.blockedBy, v]), 'Add a blocker') : null),
      mentions.length ? el('section', {}, el('h2', { textContent: 'Linked from' }), mentions.map((p) => el('a', { className: 'mini', href: `#/page/${p.id}`, textContent: p.title || 'Untitled' }))) : null,
      el('section', {}, el('h2', { textContent: 'Comments and history' }), enter('Write a comment and press Enter', (v) => commit(put(A.state, 'items', item.id, { comments: [...item.comments, { at: L.today(), text: v }] })), 'add-comment'), history.map((h) => el('div', { className: h.said ? 'log said' : 'log' }, el('p', { textContent: h.text }), el('span', { className: 'soft', textContent: niceDate(h.at) }), h.said ? button('Delete', () => commit(put(A.state, 'items', item.id, { comments: item.comments.filter((_, n) => n !== h.n) }), 'Comment deleted'), 'link') : null)))].filter(Boolean));
    const fresh = panel.hidden; panel.hidden = false; panel.dataset.id = item.id; panel.scrollTop = keep; if (fresh) panel.querySelector('.panel-head button:last-child').focus({ preventScroll: true });
  }

  /* Search and commands */
  let results = []; let cursor = 0;
  function openPalette() { $('palette-input').value = ''; $('palette').showModal(); drawPalette(); }
  function drawPalette() {
    const q = $('palette-input').value.trim(); const cmds = [['New task', () => newTask()], ['New project', newProject], ['New page', () => newPage()], ['Go home', () => go('home')], ['All tasks', () => go('all')], ['Download backup', backup], ['Undo last change', A.stepBack]].filter(([n]) => n.toLowerCase().includes(q.toLowerCase())).map(([title, run]) => ({ title, note: 'Command', run }));
    const found = q ? L.search(A.state, q) : []; results = [...found.map((f) => ({ ...f, run: () => (f.kind === 'item' ? openItem(f.id) : go(`${f.kind}/${f.id}`)) })), ...cmds]; if (q && !found.length && A.state.projects.length) results.push({ title: `Create task “${q}”`, note: 'Command', run: () => { const p = L.quickParse(q); if (p.title) openItem(create({ ...p, projectId: A.state.projects[0].id }).id); } }); cursor = 0;
    $('palette-list').replaceChildren(...results.map((r, n) => el('button', { type: 'button', className: n ? '' : 'on', onclick: () => run(n) }, el('span', { textContent: r.title }), el('span', { className: 'soft', textContent: r.note }))));
  }
  function run(n) { $('palette').close(); if (results[n]) results[n].run(); }
  $('palette-input').oninput = drawPalette;
  $('palette-input').onkeydown = (e) => { const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (d && results.length) { e.preventDefault(); cursor = (cursor + d + results.length) % results.length; [...$('palette-list').children].forEach((b, i) => { b.className = i === cursor ? 'on' : ''; if (i === cursor) b.scrollIntoView({ block: 'nearest' }); }); } if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); run(cursor); } };
  for (const id of ['palette', 'dialog']) $(id).addEventListener('click', (e) => { if (e.target === $(id) && id === 'palette') $(id).close(); });

  function shortcuts() {
    const rows = [['C', 'New task'], ['P', 'New page'], ['/ or Ctrl/⌘ K', 'Search and commands'], ['1 to 5', 'List, board, table, calendar, timeline'], ['Ctrl/⌘ Z', 'Undo, when you’re not typing'], ['Esc', 'Close the task']]; const page = [['/', 'Choose a block'], ['# , ## , ###', 'Headings'], ['- , 1. , []', 'Bullets, numbers, checklist'], ['> , ! , ``` , ---', 'Quote, callout, code, divider'], ['Tab, Shift Tab', 'Move a list item in or out'], ['Alt Shift ↑ ↓', 'Move a block'], ['Ctrl/⌘ Enter', 'Leave a code block']];
    const table = (list) => el('dl', {}, list.map(([k, v]) => [el('dt', { textContent: k }), el('dd', { textContent: v })])); const d = $('dialog'); d.setAttribute('aria-labelledby', 'dialog-title'); d.replaceChildren(el('h2', { textContent: 'Keyboard shortcuts', id: 'dialog-title' }), table(rows), el('h3', { textContent: 'In a page' }), table(page), el('div', { className: 'actions' }, button('Close', () => d.close(), 'primary'))); d.showModal();
  }
  addEventListener('keydown', (e) => {
    const mod = e.metaKey || e.ctrlKey; if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); if ($('palette').open) $('palette').close(); else if (!$('dialog').open) openPalette(); return; }
    if ($('palette').open || $('dialog').open) return; const typing = e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
    if (e.key === 'Escape') { if (document.body.classList.contains('menu-open')) document.body.classList.remove('menu-open'); else if (ui.open) openItem(''); return; }
    if (typing) return; if (mod && !e.shiftKey && e.key.toLowerCase() === 'z') { e.preventDefault(); return A.stepBack(); } if (mod || e.altKey) return;
    const act = { c: () => newTask(), p: () => newPage(), '/': openPalette, '?': shortcuts }[e.key]; if (act) { e.preventDefault(); return act(); }
    const seg = document.querySelectorAll('.segments button')[Number(e.key) - 1]; if (seg) seg.click();
  });

  function sample() {
    const t = L.today(); const d = (n) => L.addDays(t, n); let s = L.empty(); const p = { id: L.newId(), name: 'Garden studio build', key: 'BUILD', color: 0, next: 1 }; const h = { id: L.newId(), name: 'Home admin', key: 'HOME', color: 1, next: 1 };
    const c1 = { id: L.newId(), projectId: p.id, name: 'Groundworks', start: d(-6), end: d(7) }; const c2 = { id: L.newId(), projectId: p.id, name: 'Frame and roof', start: d(8), end: d(21) }; const m1 = { id: L.newId(), projectId: p.id, name: 'Foundation' }; const m2 = { id: L.newId(), projectId: p.id, name: 'Electrics' }; s = { ...s, projects: [p, h], cycles: [c1, c2], modules: [m1, m2] };
    const add = (f, doneOn) => { let i; [s, i] = L.addItem(s, { projectId: p.id, ...f }, d(-7)); if (doneOn !== undefined) s = L.updateItem(s, i.id, { state: 'done' }, d(doneOn)); return i.id; };
    add({ title: 'Mark out the footprint', cycleId: c1.id, moduleId: m1.id, start: d(-6), due: d(-5) }, -5); const dig = add({ title: 'Dig and level the base', cycleId: c1.id, moduleId: m1.id, priority: 'high', start: d(-5), due: d(-2), labels: ['outdoor'] }, -2); const slab = add({ title: 'Pour the concrete slab', state: 'doing', cycleId: c1.id, moduleId: m1.id, priority: 'urgent', start: d(-1), due: d(1), labels: ['outdoor'], blockedBy: [dig], desc: 'Needs two dry days. Check the forecast the night before.' });
    add({ title: 'Book the cement mixer', parentId: slab, cycleId: c1.id, due: d(-1) }, -1); add({ title: 'Buy damp-proof membrane', parentId: slab, cycleId: c1.id, due: d(0), priority: 'medium' }); add({ title: 'Lay conduit for the power cable', cycleId: c1.id, moduleId: m2.id, blockedBy: [slab], start: d(3), due: d(6), priority: 'high' }); add({ title: 'Order timber', cycleId: c2.id, due: d(9), start: d(5), labels: ['buying'] }); add({ title: 'Raise the wall frames', cycleId: c2.id, blockedBy: [slab], start: d(10), due: d(15) }); add({ title: 'Get three quotes from electricians', moduleId: m2.id, state: 'backlog', labels: ['buying'], due: d(-2) }); add({ title: 'Pay water bill', projectId: h.id, repeat: 'monthly', due: d(4), priority: 'medium', labels: ['bills'] }); add({ title: 'Renew car insurance', projectId: h.id, due: d(12), labels: ['bills'] });
    const pg = { id: L.newId(), parentId: '', title: 'Studio plan', icon: '🛠️', updated: t, blocks: [...L.fromMarkdown('A 4 by 3 metre studio at the end of the garden, warm enough to work in all year.\n## Decisions\n- Timber frame on a concrete slab\n- Door faces the house\n## Before pouring\n- [x] Check for buried pipes\n- [ ] Two dry days in the forecast\n> Neighbours prefer deliveries after 9.\n## Being tracked'), L.block('task', '', { itemId: slab }), L.block()] };
    const sub = { id: L.newId(), parentId: pg.id, title: 'Supplier notes', icon: '', updated: t, blocks: L.fromMarkdown('## Timber yard\n1. Order by Tuesday for Friday delivery\n2. Ask for treated battens') }; commit({ ...s, pages: [pg, sub] }, 'Sample data added');
  }

  let shown = '';
  A.render = function render() {
    const r = route(); const key = location.hash; drawSide();
    // Leave a page's editor alone while it's in use, so the caret and typing survive.
    const keepPage = r.name === 'page' && ui.editorPage === r.id && shown === key && !A.redrawEditor && get('pages', r.id);
    if (keepPage) { const active = document.activeElement; if (!ui.editor.root.contains(active)) ui.editor.draw(); }
    else {
      const main = $('main'); const top = shown === key ? main.scrollTop : 0; const quick = shown === key && document.activeElement && ['quick', 'find'].includes(document.activeElement.id) ? document.activeElement.id : ''; const scroller = shown === key && main.querySelector('.board, .scroll'); const left = scroller ? scroller.scrollLeft : 0; ui.editorPage = '';
      main.replaceChildren(...(SCREENS[r.name] || missing)(r).filter(Boolean)); main.scrollTop = top; if (quick && $(quick)) $(quick).focus(); const s2 = main.querySelector('.board, .scroll'); if (s2) s2.scrollLeft = left;
      if (shown !== key) { const lane = main.querySelector('.gantt .now'); if (lane) lane.closest('.scroll').scrollLeft = lane.offsetLeft - 200; }
    }
    A.redrawEditor = false; shown = key; drawPanel(); const h = document.querySelector('#main h1'); document.title = `${h ? h.textContent : (get('pages', r.id) || {}).title || 'Untitled'} | Groundwork`;
  };
  addEventListener('hashchange', () => { A.refresh(); $('main').focus({ preventScroll: true }); });
  $('scrim').onclick = () => document.body.classList.remove('menu-open');
  A.load(); A.render();
})();
