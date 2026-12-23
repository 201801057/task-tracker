/* Pure functions, no DOM. Shared by the page and by `node --test`. */
(function (root) {
  const STATES = [['backlog', 'Backlog'], ['todo', 'To do'], ['doing', 'In progress'], ['done', 'Done'], ['cancelled', 'Cancelled']];
  const PRIORITIES = [['urgent', 'Urgent'], ['high', 'High'], ['medium', 'Medium'], ['low', 'Low'], ['none', 'No priority']];
  const REPEATS = [['', 'Doesn’t repeat'], ['daily', 'Every day'], ['weekly', 'Every week'], ['monthly', 'Every month']];
  const BLOCKS = [['text', 'Text'], ['h1', 'Heading 1'], ['h2', 'Heading 2'], ['h3', 'Heading 3'], ['todo', 'Checklist'], ['bullet', 'Bulleted list'], ['number', 'Numbered list'], ['quote', 'Quote'], ['callout', 'Callout'], ['code', 'Code'], ['divider', 'Divider'], ['task', 'Linked task']];
  const LAYOUTS = [['list', 'List'], ['board', 'Board'], ['table', 'Table'], ['calendar', 'Calendar'], ['timeline', 'Timeline']];
  const ids = (list) => list.map((x) => x[0]);
  const labelOf = (list, id) => (list.find((x) => x[0] === id) || ['', ''])[1];

  /* Dates are local calendar days, always YYYY-MM-DD. */
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const toDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const today = () => iso(new Date());
  const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && iso(toDate(s)) === s;
  const addDays = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return iso(d); };
  const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / 864e5);
  function addMonth(s) {
    const d = toDate(s); const day = d.getDate();
    d.setDate(1); d.setMonth(d.getMonth() + 1);
    d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
    return iso(d);
  }
  const step = (s, repeat) => (repeat === 'daily' ? addDays(s, 1) : repeat === 'weekly' ? addDays(s, 7) : addMonth(s));

  let seq = 0;
  const newId = () => `${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  const empty = () => ({ v: 1, projects: [], items: [], cycles: [], modules: [], views: [], pages: [] });
  const block = (type = 'text', text = '', extra = {}) => ({ id: newId(), type, text, checked: false, indent: 0, itemId: '', ...extra });
  const isOpen = (i) => i.state !== 'done' && i.state !== 'cancelled';

  /* Tasks */
  function addItem(state, fields, now = today()) {
    const project = state.projects.find((p) => p.id === fields.projectId);
    if (!project) throw new Error('Task needs a project');
    const item = {
      title: '', desc: '', state: 'todo', priority: 'none', labels: [], start: '', due: '', parentId: '', blockedBy: [], cycleId: '', moduleId: '', estimate: 0, repeat: '',
      ...fields, id: newId(), num: project.next, created: now, comments: [], activity: [{ at: now, text: 'Created' }],
      doneAt: fields.state === 'done' ? now : '', order: Math.max(0, ...state.items.map((i) => i.order)) + 1,
    };
    return [{ ...state, projects: state.projects.map((p) => (p === project ? { ...p, next: p.next + 1 } : p)), items: [...state.items, item] }, item];
  }

  /* Would following `field` from `target` lead back to `id`? */
  function loops(items, id, target, field) {
    const seen = new Set(); const queue = [target];
    while (queue.length) {
      const cur = queue.pop();
      if (cur === id) return true;
      if (!cur || seen.has(cur)) continue;
      seen.add(cur);
      const it = items.find((i) => i.id === cur);
      if (it) queue.push(...[].concat(it[field]));
    }
    return false;
  }

  function updateItem(state, id, patch, now = today()) {
    const old = state.items.find((i) => i.id === id);
    if (!old) return state;
    if (patch.parentId && loops(state.items, id, patch.parentId, 'parentId')) throw new Error('A task can’t be inside its own subtask.');
    if (patch.blockedBy && patch.blockedBy.some((b) => !old.blockedBy.includes(b) && loops(state.items, id, b, 'blockedBy'))) throw new Error('These two tasks would block each other.');
    const notes = [];
    const nameIn = (list, x) => (list.find((c) => c.id === x) || { name: 'none' }).name;
    const say = { state: (v) => `Moved to ${labelOf(STATES, v)}`, priority: (v) => `Priority set to ${labelOf(PRIORITIES, v)}`, due: (v) => (v ? `Due date set to ${v}` : 'Due date removed'), cycleId: (v) => `Cycle set to ${nameIn(state.cycles, v)}`, moduleId: (v) => `Module set to ${nameIn(state.modules, v)}` };
    for (const k of Object.keys(say)) if (k in patch && patch[k] !== old[k]) notes.push({ at: now, text: say[k](patch[k]) });
    const next = { ...old, ...patch, activity: [...old.activity, ...notes].slice(-60) };
    if ('state' in patch && patch.state !== old.state) next.doneAt = patch.state === 'done' ? now : '';
    let out = { ...state, items: state.items.map((i) => (i === old ? next : i)) };
    if (old.repeat && next.state === 'done' && old.state !== 'done') {
      // The finished copy stops repeating, so reopening and closing it can't create extra copies.
      out.items = out.items.map((i) => (i.id === id ? { ...i, repeat: '' } : i));
      let due = step(old.due || now, old.repeat);
      while (due < now) due = step(due, old.repeat);
      const start = old.start && old.due ? addDays(due, -daysBetween(old.start, old.due)) : '';
      const { title, desc, priority, labels, moduleId, estimate, repeat, projectId, parentId } = next;
      [out] = addItem(out, { title, desc, priority, labels, moduleId, estimate, repeat: old.repeat || repeat, projectId, parentId, due, start }, now);
    }
    return out;
  }

  function removeItem(state, id) {
    const gone = new Set([id]);
    for (let grew = true; grew;) { grew = false; for (const i of state.items) if (gone.has(i.parentId) && !gone.has(i.id)) { gone.add(i.id); grew = true; } }
    return {
      ...state,
      items: state.items.filter((i) => !gone.has(i.id)).map((i) => (i.blockedBy.some((b) => gone.has(b)) ? { ...i, blockedBy: i.blockedBy.filter((b) => !gone.has(b)) } : i)),
      pages: state.pages.map((p) => (p.blocks.some((b) => gone.has(b.itemId)) ? { ...p, blocks: p.blocks.filter((b) => !gone.has(b.itemId)) } : p)),
    };
  }
  function removeProject(state, id) {
    let out = state;
    for (const i of state.items.filter((x) => x.projectId === id)) out = removeItem(out, i.id);
    const keep = (x) => x.projectId !== id;
    return { ...out, projects: out.projects.filter((p) => p.id !== id), cycles: out.cycles.filter(keep), modules: out.modules.filter(keep), views: out.views.filter(keep) };
  }
  function removePage(state, id) {
    const gone = new Set([id]);
    for (let grew = true; grew;) { grew = false; for (const p of state.pages) if (gone.has(p.parentId) && !gone.has(p.id)) { gone.add(p.id); grew = true; } }
    return { ...state, pages: state.pages.filter((p) => !gone.has(p.id)) };
  }

  const openBlockers = (state, item) => state.items.filter((i) => item.blockedBy.includes(i.id) && isOpen(i));

  /* "Fix login !high #backend @fri" */
  function quickParse(input, now = today()) {
    const out = { title: '', labels: [] };
    const words = input.trim().split(/\s+/).filter((w) => {
      const p = /^!(urgent|high|medium|low)$/i.exec(w);
      if (p) { out.priority = p[1].toLowerCase(); return false; }
      const l = /^#([\p{L}\p{N}_-]*\p{L}[\p{L}\p{N}_-]*)$/u.exec(w);
      if (l) { if (!out.labels.includes(l[1].toLowerCase())) out.labels.push(l[1].toLowerCase()); return false; }
      const d = /^@(.+)$/.exec(w);
      if (d) {
        const v = d[1].toLowerCase(); const day = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].findIndex((x) => v === x || (v.startsWith(x) && v.endsWith('day')));
        if (v === 'today') out.due = now;
        else if (v === 'tomorrow') out.due = addDays(now, 1);
        else if (isDate(v)) out.due = v;
        else if (day >= 0) out.due = addDays(now, ((day - toDate(now).getDay() + 6) % 7) + 1);
        else return true;
        return false;
      }
      return true;
    });
    out.title = words.join(' ');
    return out;
  }

  /* Filtering, sorting, grouping */
  function filterItems(items, f = {}, now = today()) {
    const q = (f.text || '').trim().toLowerCase();
    return items.filter((i) => (!q || `${i.title} ${i.desc}`.toLowerCase().includes(q))
      && (!f.projectId || i.projectId === f.projectId) && (!f.cycleId || i.cycleId === f.cycleId) && (!f.moduleId || i.moduleId === f.moduleId)
      && (!f.state || (f.state === 'open' ? isOpen(i) : i.state === f.state))
      && (!f.priority || i.priority === f.priority) && (!f.label || i.labels.includes(f.label))
      && (!f.due || (f.due === 'none' ? !i.due : f.due === 'overdue' ? Boolean(i.due) && i.due < now && isOpen(i) : Boolean(i.due) && i.due >= now && i.due <= addDays(now, 7))));
  }
  function sortItems(items, by = 'manual') {
    const rank = (i) => ids(PRIORITIES).indexOf(i.priority);
    const cmp = { manual: () => 0, priority: (a, b) => rank(a) - rank(b), due: (a, b) => (a.due || '9999').localeCompare(b.due || '9999'), created: (a, b) => b.created.localeCompare(a.created), title: (a, b) => a.title.localeCompare(b.title) }[by] || (() => 0);
    return [...items].sort((a, b) => cmp(a, b) || a.order - b.order);
  }
  function groupItems(state, items, by) {
    const named = (list, field, none) => {
      const used = new Set(items.map((i) => i.projectId));
      return [...list.filter((c) => used.has(c.projectId) || items.some((i) => i[field] === c.id)).map((c) => [c.id, c.name]), ['', none]].map(([id, name]) => ({ id, name, patch: { [field]: id }, items: items.filter((i) => i[field] === id) }));
    };
    if (by === 'state') return STATES.map(([id, name]) => ({ id, name, patch: { state: id }, items: items.filter((i) => i.state === id) }));
    if (by === 'priority') return PRIORITIES.map(([id, name]) => ({ id, name, patch: { priority: id }, items: items.filter((i) => i.priority === id) }));
    if (by === 'cycle') return named(state.cycles, 'cycleId', 'No cycle');
    if (by === 'module') return named(state.modules, 'moduleId', 'No module');
    if (by === 'label') return [...allLabels(items).map((l) => ({ id: l, name: l, patch: null, items: items.filter((i) => i.labels.includes(l)) })), { id: '', name: 'No label', patch: null, items: items.filter((i) => !i.labels.length) }];
    return [{ id: 'all', name: 'All tasks', patch: {}, items }];
  }
  const allLabels = (items) => [...new Set(items.flatMap((i) => i.labels))].sort();
  /* Order value that puts a task right before `beforeId`, or at the end. */
  function orderBefore(items, id, beforeId) {
    const rest = items.filter((i) => i.id !== id).sort((a, b) => a.order - b.order);
    const at = rest.findIndex((i) => i.id === beforeId);
    if (at < 0) return (rest.length ? rest[rest.length - 1].order : 0) + 1;
    return at === 0 ? rest[0].order - 1 : (rest[at - 1].order + rest[at].order) / 2;
  }

  /* Reporting */
  function progress(items) {
    const counted = items.filter((i) => i.state !== 'cancelled');
    const done = counted.filter((i) => i.state === 'done').length;
    return { total: counted.length, done, ratio: counted.length ? done / counted.length : 0 };
  }
  function burndown(cycle, items, now = today()) {
    const counted = items.filter((i) => i.state !== 'cancelled');
    const len = Math.max(0, daysBetween(cycle.start, cycle.end));
    return Array.from({ length: len + 1 }, (_, n) => {
      const day = addDays(cycle.start, n);
      return { day, ideal: len ? counted.length * (1 - n / len) : 0, left: day > now ? null : counted.filter((i) => !i.doneAt || i.doneAt > day).length };
    });
  }
  function finishedPerWeek(items, weeks = 8, now = today()) {
    const monday = addDays(now, -((toDate(now).getDay() + 6) % 7));
    return Array.from({ length: weeks }, (_, n) => {
      const start = addDays(monday, -7 * (weeks - 1 - n)); const end = addDays(start, 6);
      return { start, count: items.filter((i) => i.doneAt >= start && i.doneAt <= end).length };
    });
  }
  function monthGrid(month) {
    const first = `${month}-01`; const start = addDays(first, -((toDate(first).getDay() + 6) % 7));
    const last = addDays(addMonth(first), -1);
    const weeks = Math.ceil((daysBetween(start, last) + 1) / 7);
    return Array.from({ length: weeks * 7 }, (_, n) => addDays(start, n));
  }

  /* Pages */
  /* `cut` is how many typed characters the shortcut used up; `text` is what stays. */
  function shortcut(text) {
    if (text === '```') return { type: 'code', checked: false, text: '', cut: 3 };
    if (text === '---') return { type: 'divider', checked: false, text: '', cut: 3 };
    const m = /^(#{1,3}|[-*]|1[.)]|\[ ?\]|\[x\]|>|!) /.exec(text);
    if (!m) return null;
    const map = { '#': 'h1', '##': 'h2', '###': 'h3', '-': 'bullet', '*': 'bullet', '1.': 'number', '1)': 'number', '[]': 'todo', '[ ]': 'todo', '[x]': 'todo', '>': 'quote', '!': 'callout' };
    return { type: map[m[1]], checked: m[1] === '[x]', text: text.slice(m[0].length), cut: m[0].length };
  }
  function fromMarkdown(md) {
    const out = []; let code = null;
    for (const line of md.replace(/\r\n?/g, '\n').split('\n')) {
      if (/^\s*```/.test(line)) { if (code) { out.push(block('code', code.join('\n'))); code = null; } else code = []; continue; }
      if (code) { code.push(line); continue; }
      if (!line.trim()) continue;
      const indent = Math.min(4, Math.floor(/^\s*/.exec(line)[0].replace(/\t/g, '  ').length / 2)); const s = line.trim();
      let m;
      if (/^(-{3,}|\*{3,})$/.test(s)) out.push(block('divider'));
      else if ((m = /^(#{1,6})\s+(.*)$/.exec(s))) out.push(block(`h${Math.min(3, m[1].length)}`, m[2]));
      else if ((m = /^(?:[-*]\s+)?\[([ xX])\]\s+(.*)$/.exec(s))) out.push(block('todo', m[2], { checked: m[1] !== ' ', indent }));
      else if ((m = /^[-*+]\s+(.*)$/.exec(s))) out.push(block('bullet', m[1], { indent }));
      else if ((m = /^\d+[.)]\s+(.*)$/.exec(s))) out.push(block('number', m[1], { indent }));
      else if ((m = /^>\s?(.*)$/.exec(s))) out.push(block('quote', m[1]));
      else out.push(block('text', s));
    }
    if (code) out.push(block('code', code.join('\n')));
    return out;
  }
  function listNumbers(blocks) {
    const counts = []; const out = {};
    for (const b of blocks) {
      if (b.type === 'number') { counts.length = b.indent + 1; counts[b.indent] = (counts[b.indent] || 0) + 1; out[b.id] = counts[b.indent]; }
      else counts.length = Math.min(counts.length, b.indent);
    }
    return out;
  }
  const itemKey = (state, i) => `${(state.projects.find((p) => p.id === i.projectId) || { key: '?' }).key}-${i.num}`;
  function toMarkdown(page, state) {
    const nums = listNumbers(page.blocks);
    const isList = (b) => b && ['bullet', 'number', 'todo'].includes(b.type);
    let out = `# ${page.title || 'Untitled'}\n`;
    page.blocks.forEach((b, n) => {
      const pre = '  '.repeat(b.indent);
      const item = b.type === 'task' && state.items.find((i) => i.id === b.itemId);
      const line = { h1: `# ${b.text}`, h2: `## ${b.text}`, h3: `### ${b.text}`, bullet: `${pre}- ${b.text}`, number: `${pre}${nums[b.id]}. ${b.text}`, todo: `${pre}- [${b.checked ? 'x' : ' '}] ${b.text}`, quote: `> ${b.text}`, callout: `> **Note:** ${b.text}`, code: `\`\`\`\n${b.text}\n\`\`\``, divider: '---', task: item ? `[${item.state === 'done' ? 'x' : ' '}] ${itemKey(state, item)} ${item.title}` : '' }[b.type] ?? b.text;
      out += `${isList(b) && isList(page.blocks[n - 1]) ? '' : '\n'}${line}\n`;
    });
    return out;
  }

  function search(state, q, limit = 12) {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const hit = (s) => words.every((w) => s.toLowerCase().includes(w));
    const rows = [
      ...state.projects.filter((p) => hit(`${p.name} ${p.key}`)).map((p) => ({ kind: 'project', id: p.id, title: p.name, note: 'Project' })),
      ...state.items.filter((i) => hit(`${itemKey(state, i)} ${i.title}`)).sort((a, b) => isOpen(b) - isOpen(a)).map((i) => ({ kind: 'item', id: i.id, title: i.title, note: itemKey(state, i) })),
      ...state.pages.filter((p) => hit(`${p.title} ${words.length ? p.blocks.map((b) => b.text).join(' ') : ''}`)).map((p) => ({ kind: 'page', id: p.id, title: p.title || 'Untitled', note: 'Page' })),
    ];
    return rows.slice(0, limit);
  }

  /* Everything read from storage or a file passes through here. */
  function normalise(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.projects) || !Array.isArray(raw.items)) throw new Error('Not a Groundwork backup');
    const str = (v, max = 300) => (typeof v === 'string' ? v.slice(0, max) : '');
    const date = (v) => (isDate(v) ? v : ''); const num = (v, d) => (Number.isFinite(v) ? v : d);
    const pick = (list, v, d) => (ids(list).includes(v) ? v : d);
    const rows = (k) => { const seen = new Set(); return (Array.isArray(raw[k]) ? raw[k] : []).filter((r) => r && typeof r === 'object' && str(r.id, 60) && !seen.has(r.id) && seen.add(r.id)); };
    const strs = (v) => (Array.isArray(v) ? [...new Set(v.map((x) => str(x, 60)).filter(Boolean))] : []);
    const projects = rows('projects').map((p) => ({ id: p.id, name: str(p.name, 80) || 'Untitled', key: str(p.key, 5).toUpperCase().replace(/[^A-Z0-9]/g, '') || 'TASK', color: Math.abs(Math.trunc(num(p.color, 0))) % 6, next: Math.max(1, Math.trunc(num(p.next, 1))) }));
    const inProject = (r) => projects.some((p) => p.id === r.projectId);
    const cycles = rows('cycles').filter((c) => inProject(c) && isDate(c.start) && isDate(c.end) && c.start <= c.end).map((c) => ({ id: c.id, projectId: c.projectId, name: str(c.name, 80), start: c.start, end: c.end }));
    const modules = rows('modules').filter(inProject).map((m) => ({ id: m.id, projectId: m.projectId, name: str(m.name, 80) }));
    const kept = rows('items').filter(inProject); const has = (list, id) => list.some((x) => x.id === id);
    const log = (v, max) => (Array.isArray(v) ? v.filter((c) => c && isDate(c.at)).map((c) => ({ at: c.at, text: str(c.text, max) })) : []);
    const items = kept.map((i, n) => ({
      id: i.id, projectId: i.projectId, num: Math.max(1, Math.trunc(num(i.num, n + 1))), title: str(i.title), desc: str(i.desc, 20000), state: pick(STATES, i.state, 'todo'), priority: pick(PRIORITIES, i.priority, 'none'), labels: strs(i.labels),
      start: date(i.start), due: date(i.due), parentId: has(kept, i.parentId) ? i.parentId : '', blockedBy: strs(i.blockedBy).filter((b) => b !== i.id && has(kept, b)), cycleId: has(cycles, i.cycleId) ? i.cycleId : '', moduleId: has(modules, i.moduleId) ? i.moduleId : '',
      estimate: Math.max(0, num(i.estimate, 0)), repeat: pick(REPEATS, i.repeat, ''), order: num(i.order, n), created: date(i.created) || today(), doneAt: i.state === 'done' ? date(i.doneAt) || today() : '', comments: log(i.comments, 5000), activity: log(i.activity, 200),
    }));
    for (const i of items) if (i.parentId && loops(items, i.id, i.parentId, 'parentId')) i.parentId = '';
    for (const p of projects) p.next = Math.max(p.next, 1 + Math.max(0, ...items.filter((i) => i.projectId === p.id).map((i) => i.num)));
    const views = rows('views').filter((v) => !v.projectId || inProject(v)).map((v) => ({ id: v.id, projectId: str(v.projectId), name: str(v.name, 80), layout: pick(LAYOUTS, v.layout, 'list'), group: str(v.group, 20) || 'state', sort: str(v.sort, 20) || 'manual', filter: Object.fromEntries(['text', 'state', 'priority', 'label', 'due'].map((k) => [k, str((v.filter || {})[k], 100)])) }));
    const rawPages = rows('pages');
    const pages = rawPages.map((p) => ({ id: p.id, parentId: has(rawPages, p.parentId) ? p.parentId : '', title: str(p.title), icon: str(p.icon, 8), updated: date(p.updated) || today(), blocks: (Array.isArray(p.blocks) ? p.blocks : []).filter((b) => b && typeof b === 'object').map((b) => ({ id: str(b.id, 60) || newId(), type: pick(BLOCKS, b.type, 'text'), text: str(b.text, 50000), checked: b.checked === true, indent: Math.min(4, Math.max(0, Math.trunc(num(b.indent, 0)))), itemId: str(b.itemId, 60) })).filter((b) => b.type !== 'task' || has(items, b.itemId)) }));
    for (const p of pages) if (p.parentId && loops(pages, p.id, p.parentId, 'parentId')) p.parentId = '';
    return { v: 1, projects, items, cycles, modules, views, pages };
  }

  function toCsv(state, items) {
    const cell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
    const name = (list, id) => (list.find((x) => x.id === id) || { name: '' }).name;
    return ['key,title,project,state,priority,labels,start,due,cycle,module,estimate,description', ...items.map((i) => [itemKey(state, i), i.title, name(state.projects, i.projectId), labelOf(STATES, i.state), labelOf(PRIORITIES, i.priority), i.labels.join(' '), i.start, i.due, name(state.cycles, i.cycleId), name(state.modules, i.moduleId), i.estimate || '', i.desc].map(cell).join(','))].join('\r\n');
  }

  const api = { STATES, PRIORITIES, REPEATS, BLOCKS, LAYOUTS, labelOf, today, isDate, toDate, addDays, addMonth, daysBetween, newId, empty, block, isOpen, addItem, updateItem, removeItem, removeProject, removePage, openBlockers, quickParse, filterItems, sortItems, groupItems, allLabels, orderBefore, progress, burndown, finishedPerWeek, monthGrid, shortcut, fromMarkdown, toMarkdown, listNumbers, itemKey, search, normalise, toCsv };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Logic = api;
})(globalThis);
