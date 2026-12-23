const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../logic.js');
const base = () => ({ ...L.empty(), projects: [{ id: 'p', name: 'Home', key: 'HOME', color: 0, next: 1 }] });
const add = (s, f, now = '2026-01-05') => L.addItem(s, { projectId: 'p', ...f }, now);

test('tasks get running numbers and record when they finish', () => {
  let [s, a] = add(base(), { title: 'A' }); let b; [s, b] = add(s, { title: 'B' });
  assert.equal(L.itemKey(s, b), 'HOME-2');
  s = L.updateItem(s, a.id, { state: 'done' }, '2026-01-06');
  assert.equal(s.items[0].doneAt, '2026-01-06');
  s = L.updateItem(s, a.id, { state: 'todo' }, '2026-01-07');
  assert.equal(s.items[0].doneAt, '');
  assert.equal(s.items[0].activity.length, 3);
});
test('finishing a repeating task creates one next copy, even after reopening', () => {
  let [s, a] = add(base(), { title: 'Rent', repeat: 'monthly', start: '2026-01-29', due: '2026-01-31' });
  s = L.updateItem(s, a.id, { state: 'done' }, '2026-01-31');
  assert.equal(s.items.length, 2);
  assert.deepEqual([s.items[1].due, s.items[1].start, s.items[1].repeat, s.items[1].state], ['2026-02-28', '2026-02-26', 'monthly', 'todo']);
  s = L.updateItem(L.updateItem(s, a.id, { state: 'todo' }), a.id, { state: 'done' });
  assert.equal(s.items.length, 2);
});
test('a repeating task finished late skips to a future date', () => {
  let [s, a] = add(base(), { title: 'Water', repeat: 'weekly', due: '2026-01-01' });
  s = L.updateItem(s, a.id, { state: 'done' }, '2026-01-20');
  assert.equal(s.items[1].due, '2026-01-22');
});
test('loops between parents or blockers are refused', () => {
  let [s, a] = add(base(), { title: 'A' }); let b; [s, b] = add(s, { title: 'B', parentId: a.id, blockedBy: [a.id] });
  assert.throws(() => L.updateItem(s, a.id, { parentId: b.id }));
  assert.throws(() => L.updateItem(s, a.id, { blockedBy: [b.id] }));
  assert.throws(() => L.updateItem(s, a.id, { parentId: a.id }));
  assert.equal(L.openBlockers(s, b).length, 1);
});
test('deleting a task removes subtasks and every reference to them', () => {
  let [s, a] = add(base(), { title: 'A' }); let b, c; [s, b] = add(s, { title: 'B', parentId: a.id }); [s, c] = add(s, { title: 'C', blockedBy: [b.id] });
  s.pages = [{ id: 'g', parentId: '', title: '', icon: '', blocks: [L.block('task', '', { itemId: b.id })] }];
  s = L.removeItem(s, a.id);
  assert.deepEqual(s.items.map((i) => i.id), [c.id]); assert.deepEqual(s.items[0].blockedBy, []); assert.equal(s.pages[0].blocks.length, 0);
});
test('quick add reads priority, labels and dates', () => {
  assert.deepEqual(L.quickParse('Fix login !high #backend @fri issue #12 a@b.c', '2026-01-05'), { title: 'Fix login issue #12 a@b.c', labels: ['backend'], priority: 'high', due: '2026-01-09' });
  assert.equal(L.quickParse('x @monday', '2026-01-05').due, '2026-01-12');
  assert.equal(L.quickParse('ping @someone').title, 'ping @someone');
});
test('filters, sorting and manual order', () => {
  let [s, a] = add(base(), { title: 'A', due: '2026-01-01', priority: 'low' }); let b, c; [s, b] = add(s, { title: 'B', due: '2026-01-07', priority: 'urgent' }); [s, c] = add(s, { title: 'C', state: 'done', due: '2026-01-01' });
  const f = (x) => L.filterItems(s.items, x, '2026-01-05').map((i) => i.title).join('');
  assert.equal(f({ due: 'overdue' }), 'A'); assert.equal(f({ due: 'week' }), 'B'); assert.equal(f({ state: 'open' }), 'AB');
  assert.equal(L.sortItems(s.items, 'priority')[0].title, 'B');
  s = L.updateItem(s, c.id, { order: L.orderBefore(s.items, c.id, b.id) });
  assert.equal(L.sortItems(s.items).map((i) => i.title).join(''), 'ACB');
  assert.equal(L.groupItems(s, s.items, 'state').find((g) => g.id === 'done').items.length, 1);
});
test('burndown counts what was left at the end of each day', () => {
  let [s, a] = add(base(), { title: 'A' }); [s] = add(s, { title: 'B' }); [s] = add(s, { title: 'X', state: 'cancelled' });
  s = L.updateItem(s, a.id, { state: 'done' }, '2026-01-06');
  assert.deepEqual(L.burndown({ start: '2026-01-05', end: '2026-01-07' }, s.items, '2026-01-06').map((d) => d.left), [2, 1, null]);
  assert.equal(L.finishedPerWeek(s.items, 2, '2026-01-12')[0].count, 1);
});
test('calendar covers whole weeks from Monday', () => {
  const g = L.monthGrid('2026-02');
  assert.equal(g[0], '2026-01-26'); assert.equal(g.length % 7, 0); assert.ok(g.includes('2026-02-28'));
  assert.equal(L.monthGrid('2026-12').at(-1), '2027-01-03');
});
test('page markdown survives a round trip', () => {
  const md = '# Doc\n\n## Plan\n\n1. one\n2. two\n  - inner\n- [x] ticked\n\n> said\n\n```\na\n\nb\n```\n\n---\n\nend\n';
  const blocks = L.fromMarkdown(md).slice(1);
  assert.deepEqual(blocks.map((b) => b.type), ['h2', 'number', 'number', 'bullet', 'todo', 'quote', 'code', 'divider', 'text']);
  assert.equal(L.toMarkdown({ title: 'Doc', blocks }, L.empty()), md);
});
test('typing shortcuts need the space and keep the rest of the line', () => {
  assert.deepEqual(L.shortcut('## Plan'), { type: 'h2', checked: false, text: 'Plan', cut: 3 });
  assert.equal(L.shortcut('## ').type, 'h2'); assert.equal(L.shortcut('##'), null); assert.equal(L.shortcut('[x] ').checked, true); assert.equal(L.shortcut('```').type, 'code'); assert.equal(L.shortcut('a - '), null);
});
test('backups round trip, and damaged ones are repaired or refused', () => {
  let [s, a] = add(base(), { title: 'A', labels: ['x'] }); [s] = add(s, { title: 'B', parentId: a.id });
  assert.deepEqual(L.normalise(JSON.parse(JSON.stringify(s))), s);
  const bad = L.normalise({ projects: [{ id: 'p', name: 'P', key: 'p!', next: 1 }], items: [{ id: '1', projectId: 'p', num: 9, parentId: '2', state: 'zzz', due: '2026-02-31' }, { id: '2', projectId: 'p', num: 3, parentId: '1' }, { id: '3', projectId: 'gone' }] });
  assert.equal(bad.items.length, 2); assert.equal(bad.items[0].state, 'todo'); assert.equal(bad.items[0].due, ''); assert.equal(bad.projects[0].next, 10);
  assert.ok(bad.items.some((i) => !i.parentId));
  assert.throws(() => L.normalise({ rows: [] }));
});
test('csv neutralises formulas; search finds keys and page text', () => {
  let [s] = add(base(), { title: '=SUM(1)' }); s.pages = [{ id: 'g', parentId: '', title: 'Notes', icon: '', blocks: [L.block('text', 'garden hose')] }];
  assert.ok(L.toCsv(s, s.items).includes(`"'=SUM(1)"`));
  assert.equal(L.search(s, 'home-1')[0].kind, 'item'); assert.equal(L.search(s, 'hose')[0].kind, 'page');
});
