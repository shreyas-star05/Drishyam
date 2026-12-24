// Minimal DOM patcher: updates the live page to match new HTML without rebuilding it,
// so inputs keep focus, animations don't restart and nothing flickers.
// Elements with data-key are matched by key; changing a key replaces the element.

const keyOf = n => (n.nodeType === 1 ? n.getAttribute('data-key') : null);

function same(a, b) {
  if (a.nodeType !== b.nodeType) return false;
  if (a.nodeType !== 1) return true;
  return a.tagName === b.tagName && keyOf(a) === keyOf(b);
}

function syncAttrs(from, to) {
  for (const { name } of Array.from(from.attributes)) {
    if (!to.hasAttribute(name)) from.removeAttribute(name);
  }
  for (const { name, value } of Array.from(to.attributes)) {
    if (from.getAttribute(name) !== value) from.setAttribute(name, value);
  }
}

function patch(from, to) {
  if (from.nodeType !== 1) {
    if (from.nodeValue !== to.nodeValue) from.nodeValue = to.nodeValue;
    return;
  }
  syncAttrs(from, to);
  const tag = from.tagName;
  if (tag === 'INPUT') {
    if (document.activeElement !== from) {
      const v = to.getAttribute('value') || '';
      if (from.value !== v) from.value = v;
    }
    from.disabled = to.hasAttribute('disabled');
    return;
  }
  if (tag === 'TEXTAREA') {
    if (document.activeElement !== from && from.value !== to.value) from.value = to.value;
    return;
  }
  if (tag === 'BUTTON' || tag === 'SELECT') from.disabled = to.hasAttribute('disabled');
  if (from.hasAttribute('data-raw')) {
    // raw blocks (e.g. SVG) are replaced wholesale when their source changes
    if (from.getAttribute('data-raw') !== to.getAttribute('data-raw') || from.innerHTML !== to.innerHTML) from.innerHTML = to.innerHTML;
    return;
  }
  morphChildren(from, to);
}

export function morphChildren(from, to) {
  const newKids = Array.from(to.childNodes);
  const keyed = new Map();
  for (const n of Array.from(from.childNodes)) {
    const k = keyOf(n);
    if (k) keyed.set(k, n);
  }
  let i = 0;
  for (const nn of newKids) {
    const cur = from.childNodes[i] || null;
    const k = keyOf(nn);
    let match = null;
    if (k) {
      const cand = keyed.get(k);
      if (cand && same(cand, nn)) match = cand;
    } else if (cur && !keyOf(cur) && same(cur, nn)) {
      match = cur;
    }
    if (match) {
      if (k) keyed.delete(k);
      if (match !== cur) from.insertBefore(match, cur);
      patch(match, nn);
    } else {
      from.insertBefore(nn, cur);
    }
    i++;
  }
  while (from.childNodes.length > newKids.length) from.removeChild(from.lastChild);
}
