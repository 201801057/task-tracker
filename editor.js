/* Block editor for pages. It owns its own DOM so typing never triggers a full redraw. */
(function () {
  const L = window.Logic; const A = window.App; const { el } = A;
  const LISTS = ['bullet', 'number', 'todo'];

  A.editor = function editor(pageId, openItem) {
    const root = el('div', { className: 'blocks' });
    const page = () => A.state.pages.find((p) => p.id === pageId);
    const write = (blocks) => A.quiet({ ...A.state, pages: A.state.pages.map((p) => (p.id === pageId ? { ...p, blocks, updated: L.today() } : p)) });
    const change = (blocks, focusId, offset) => { A.remember(); write(blocks); draw(focusId, offset); };
    const patch = (id, props) => page().blocks.map((b) => (b.id === id ? { ...b, ...props } : b));
    const at = (id) => page().blocks.findIndex((b) => b.id === id);
    const field = (id) => root.querySelector(`[data-id="${CSS.escape(id)}"] .edit`);
    let menu = null; let dragged = null; let before = null;

    const read = (n) => (n.tagName === 'TEXTAREA' ? n.value : n.textContent.replace(/\n/g, ' '));
    function caret(n) {
      if (n.tagName === 'TEXTAREA') return n.selectionStart;
      const s = getSelection(); if (!s.rangeCount || !n.contains(s.focusNode)) return 0;
      const r = document.createRange(); r.selectNodeContents(n); r.setEnd(s.getRangeAt(0).startContainer, s.getRangeAt(0).startOffset);
      return r.toString().length;
    }
    function focus(id, offset) {
      const n = field(id); if (!n) return; n.focus();
      if (n.tagName === 'TEXTAREA') { const p = Math.min(offset, n.value.length); n.setSelectionRange(p, p); return; }
      const s = getSelection(); const r = document.createRange(); const t = n.firstChild;
      if (t) r.setStart(t, Math.min(offset, t.textContent.length)); else r.setStart(n, 0);
      r.collapse(true); s.removeAllRanges(); s.addRange(r);
    }
    function near(id, dir, offset) {
      const list = page().blocks;
      for (let i = at(id) + dir; list[i]; i += dir) if (field(list[i].id)) { focus(list[i].id, offset); return true; }
      return false;
    }
    function insertAfter(id, blocks, focusId, offset = 0) { const list = [...page().blocks]; list.splice(at(id) + 1, 0, ...blocks); change(list, focusId, offset); }
    function setType(id, type, props = {}, offset = props.text === undefined ? 1e9 : 0) {
      if (type === 'task') return chooseTask(id);
      let list = patch(id, { type, ...props });
      let target = id;
      if (type === 'divider') { const extra = L.block(); list = list.map((b) => (b.id === id ? { ...b, text: '' } : b)); list.splice(at(id) + 1, 0, extra); target = extra.id; }
      change(list, target, offset);
    }
    function remove(id) {
      const i = at(id); let list = page().blocks.filter((b) => b.id !== id);
      if (!list.length) list = [L.block()];
      change(list, list[Math.max(0, i - 1)].id, 1e9);
    }
    function shift(id, to) { const list = [...page().blocks]; const i = at(id); if (to < 0 || to >= list.length) return; const [b] = list.splice(i, 1); list.splice(to, 0, b); change(list, id, 1e9); }
    function chooseTask(id) {
      const open = A.state.items.map((i) => [i.id, `${L.itemKey(A.state, i)} ${i.title}`]);
      if (!open.length) { change(patch(id, { text: '' }), id, 0); return A.toast('Create a task first, then link it here.'); }
      A.formDialog('Link a task', [['item', 'Task', 'select', open[0][0], open]], (v) => { change(patch(id, { type: 'task', itemId: v.item, text: '' }), id, 0); }, 'Link task');
    }
    function makeTask(id) {
      const b = page().blocks[at(id)]; const p = A.state.projects;
      if (!p.length) return A.toast('Create a project first. Tasks live inside projects.');
      if (!b.text.trim()) return A.toast('Write the task’s name in this block first.');
      A.formDialog('Turn into a task', [['project', 'Project', 'select', p[0].id, p.map((x) => [x.id, x.name])]], (v) => {
        const snapshot = A.state; const [next, item] = L.addItem(A.state, { projectId: v.project, title: b.text.trim().slice(0, 300), state: b.checked ? 'done' : 'todo' });
        A.quiet(next); write(patch(id, { type: 'task', itemId: item.id, text: '' })); A.remember(snapshot); draw();
      }, 'Create task');
    }

    /* Menu: opened by "/" while typing, or by the handle next to a block. */
    function closeMenu() { if (menu) { menu.node.remove(); menu = null; } }
    function openMenu(id, rows, slash) {
      closeMenu(); if (!rows.length) return;
      const node = el('div', { className: 'menu', role: 'listbox' }, rows.map(([label, run]) => el('button', { type: 'button', role: 'option', textContent: label, onmousedown: (e) => e.preventDefault(), onclick: () => { closeMenu(); run(); } })));
      menu = { node, rows, index: 0, slash };
      root.querySelector(`[data-id="${CSS.escape(id)}"]`).append(node); mark();
    }
    function mark() { [...menu.node.children].forEach((n, i) => { n.ariaSelected = String(i === menu.index); if (i === menu.index) n.scrollIntoView({ block: 'nearest' }); }); }
    const typeRows = (id, props) => L.BLOCKS.map(([t, label]) => [label, () => setType(id, t, props)]);

    function onInput(b, n) {
      if (!before) before = A.state;
      const text = read(n); const s = b.type === 'text' ? L.shortcut(text.replace(/\u00a0/g, ' ')) : null;
      if (s) { const pos = caret(n); closeMenu(); return setType(b.id, s.type, { checked: s.checked, text: s.text }, Math.max(0, pos - s.cut)); }
      write(patch(b.id, { text }));
      if (b.type !== 'code' && text.startsWith('/')) {
        const q = text.slice(1).toLowerCase();
        openMenu(b.id, typeRows(b.id, { text: '' }).filter(([label]) => label.toLowerCase().includes(q)), true);
      } else closeMenu();
    }
    function onKey(e, id, n) {
      const b = page().blocks[at(id)];
      if (menu && ['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(e.key)) {
        e.preventDefault(); e.stopPropagation();
        if (e.key === 'Escape') return closeMenu();
        if (e.key === 'Enter') { const run = menu.rows[menu.index][1]; closeMenu(); return run(); }
        menu.index = (menu.index + (e.key === 'ArrowDown' ? 1 : -1) + menu.rows.length) % menu.rows.length; return mark();
      }
      if (e.isComposing) return;
      const code = b.type === 'code'; const pos = caret(n); const text = read(n); const selected = n.tagName === 'TEXTAREA' ? n.selectionStart !== n.selectionEnd : !getSelection().isCollapsed;
      if (e.key === 'Enter' && code && (e.metaKey || e.ctrlKey)) { e.preventDefault(); const x = L.block(); return insertAfter(id, [x], x.id); }
      if (e.key === 'Enter' && !code) {
        e.preventDefault();
        if (!text && b.type !== 'text') return setType(id, 'text', { indent: 0 });
        const end = selected ? pos + getSelection().toString().length : pos;
        const x = L.block(LISTS.includes(b.type) ? b.type : 'text', text.slice(end), { indent: LISTS.includes(b.type) ? b.indent : 0 });
        const list = patch(id, { text: text.slice(0, pos) }); list.splice(at(id) + 1, 0, x); return change(list, x.id, 0);
      }
      if (e.key === 'Backspace' && !selected && pos === 0) {
        if (b.indent) { e.preventDefault(); return change(patch(id, { indent: b.indent - 1 }), id, 0); }
        if (b.type !== 'text' && !(code && text)) { e.preventDefault(); return setType(id, 'text'); }
        const prev = page().blocks[at(id) - 1]; if (code || !prev) return;
        e.preventDefault();
        if (!field(prev.id)) return change(page().blocks.filter((x) => x.id !== prev.id), id, 0);
        const joined = page().blocks.filter((x) => x.id !== id).map((x) => (x.id === prev.id ? { ...x, text: prev.text + text } : x));
        return change(joined, prev.id, prev.text.length);
      }
      if (e.key === 'Tab' && LISTS.includes(b.type)) { e.preventDefault(); return change(patch(id, { indent: Math.max(0, Math.min(4, b.indent + (e.shiftKey ? -1 : 1))) }), id, pos); }
      if (e.altKey && e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); return shift(id, at(id) + (e.key === 'ArrowUp' ? -1 : 1)); }
      if (e.key === 'ArrowUp' && pos === 0 && near(id, -1, 1e9)) e.preventDefault();
      if (e.key === 'ArrowDown' && pos >= text.length && near(id, 1, 0)) e.preventDefault();
    }
    function onPaste(e, id, n) {
      const text = e.clipboardData.getData('text/plain'); const b = page().blocks[at(id)];
      if (b.type === 'code' || !text.trim().includes('\n')) return;
      e.preventDefault(); const blocks = L.fromMarkdown(text); if (!blocks.length) return;
      if (!read(n)) { const list = [...page().blocks]; list.splice(at(id), 1, ...blocks); change(list, blocks.at(-1).id, 1e9); } else insertAfter(id, blocks, blocks.at(-1).id, 1e9);
    }

    function row(b, numbers) {
      let body; const label = L.labelOf(L.BLOCKS, b.type);
      const item = b.type === 'task' && A.state.items.find((i) => i.id === b.itemId);
      if (b.type === 'divider') body = el('hr');
      else if (b.type === 'task') body = item ? el('button', { type: 'button', className: 'task-link', onclick: () => openItem(item.id) }, A.stateIcon(item.state), el('span', { className: 'key', textContent: L.itemKey(A.state, item) }), el('span', { textContent: item.title }), el('span', { className: 'soft', textContent: L.labelOf(L.STATES, item.state) })) : el('p', { className: 'soft', textContent: 'This task was deleted.' });
      else {
        if (b.type === 'code') body = A.autosize(el('textarea', { className: 'edit', value: b.text, rows: 1, spellcheck: false, ariaLabel: label }));
        else { body = el('div', { className: 'edit', ariaLabel: label, textContent: b.text, data: { hint: { text: 'Write, or type / for blocks', h1: 'Heading 1', h2: 'Heading 2', h3: 'Heading 3', todo: 'To do' }[b.type] || label } }); body.setAttribute('role', 'textbox'); body.contentEditable = 'plaintext-only'; }
        body.oninput = () => onInput(b, body);
        body.onkeydown = (e) => onKey(e, b.id, body);
        body.onpaste = (e) => onPaste(e, b.id, body);
        body.onfocus = () => { before = A.state; };
        body.onblur = () => { if (before && before !== A.state) A.remember(before); before = null; setTimeout(() => { if (menu && menu.slash && !root.contains(document.activeElement)) closeMenu(); }, 100); };
      }
      const lead = b.type === 'todo' ? el('input', { type: 'checkbox', checked: b.checked, ariaLabel: `Done: ${b.text || 'item'}`, onchange: (e) => change(patch(b.id, { checked: e.target.checked }), b.id, 1e9) })
        : b.type === 'bullet' ? el('span', { className: 'lead', textContent: '•' }) : b.type === 'number' ? el('span', { className: 'lead', textContent: `${numbers[b.id]}.` }) : null;
      const handle = A.iconButton('grip', 'Drag to move, or click for options', () => {
        if (menu) return closeMenu();
        const text = !['divider', 'task'].includes(b.type);
        openMenu(b.id, [['Add block below', () => { const x = L.block(); insertAfter(b.id, [x], x.id); }], ['Move up', () => shift(b.id, at(b.id) - 1)], ['Move down', () => shift(b.id, at(b.id) + 1)], ...(text ? [['Turn into a tracked task', () => makeTask(b.id)]] : []), ['Delete block', () => remove(b.id)], ...(text ? L.BLOCKS.filter(([t]) => t !== b.type).map(([t, l]) => [`Change to ${l.toLowerCase()}`, () => setType(b.id, t)]) : [])]);
      }, 'handle');
      handle.draggable = true;
      handle.ondragstart = (e) => { dragged = b.id; e.dataTransfer.setData('text/plain', ''); e.dataTransfer.effectAllowed = 'move'; };
      handle.ondragend = () => { dragged = null; };
      const node = el('div', { className: `block ${b.type}${b.checked && b.type === 'todo' ? ' ticked' : ''}`, data: { id: b.id }, style: { '--indent': b.indent } }, handle, lead, body);
      node.ondragover = (e) => { if (dragged) { e.preventDefault(); node.classList.add('drop'); } };
      node.ondragleave = () => node.classList.remove('drop');
      node.ondrop = (e) => { e.preventDefault(); node.classList.remove('drop'); if (dragged && dragged !== b.id) { const from = at(dragged); const to = at(b.id); shift(dragged, from < to ? to - 1 : to); } };
      return node;
    }
    function draw(focusId, offset = 0) {
      const p = page(); if (!p) return; menu = null; before = null;
      if (!p.blocks.length) write([L.block()]);
      const { blocks } = page(); const numbers = L.listNumbers(blocks);
      root.replaceChildren(...blocks.map((b) => row(b, numbers)), el('button', { type: 'button', className: 'tail', ariaLabel: 'Add a block at the end', onclick: () => { const last = page().blocks.at(-1); if (last.type === 'text' && !last.text) return focus(last.id, 0); const x = L.block(); insertAfter(last.id, [x], x.id); } }));
      if (focusId) focus(focusId, offset);
    }
    root.addEventListener('keydown', (e) => { if (menu && e.key === 'Escape') { e.stopPropagation(); closeMenu(); } });
    draw();
    return { root, draw, focusFirst: () => { const b = page().blocks.find((x) => field(x.id)); if (b) focus(b.id, 0); } };
  };
})();
