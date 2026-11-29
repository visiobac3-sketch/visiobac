/* dc-lite : petit moteur qui fait tourner les pages VisioBac (format x-dc) sans l'éditeur. */
(function () {
  'use strict';

  class DCLogic {
    constructor(props) { this.props = props || {}; this.state = {}; }
    setState(patch, cb) {
      const p = typeof patch === 'function' ? patch(this.state, this.props) : patch;
      this.state = Object.assign({}, this.state, p || {});
      schedule();
      if (cb) setTimeout(cb, 0);
    }
    forceUpdate() { schedule(); }
  }
  window.DCLogic = DCLogic;

  let comp = null, root = null, tpl = null, pending = false;

  function schedule() {
    if (pending) return;
    pending = true;
    Promise.resolve().then(() => { pending = false; render(); });
  }

  const HOLE = /\{\{\s*([^}]*?)\s*\}\}/g;
  const ONLY = /^\{\{\s*([^}]*?)\s*\}\}$/;

  function lookup(expr, scope) {
    if (expr === 'true') return true;
    if (expr === 'false') return false;
    if (expr === 'null') return null;
    if (/^-?\d+(\.\d+)?$/.test(expr)) return Number(expr);
    if (/^'.*'$|^".*"$/.test(expr)) return expr.slice(1, -1);
    let v = scope;
    for (const k of expr.split('.')) { if (v == null) return undefined; v = v[k]; }
    return v;
  }
  function interp(str, scope) {
    const m = str.match(ONLY);
    if (m) return lookup(m[1], scope);
    return str.replace(HOLE, (_, e) => { const v = lookup(e, scope); return v == null ? '' : String(v); });
  }

  const EVENTS = { onClick: 'click', onSubmit: 'submit', onInput: 'input', onKeyDown: 'keydown', onKeyUp: 'keyup', onFocus: 'focus', onBlur: 'blur', onMouseEnter: 'mouseenter', onMouseLeave: 'mouseleave', onPointerDown: 'pointerdown', onTouchStart: 'touchstart' };
  const XHTML = 'http://www.w3.org/1999/xhtml';

  function build(node, scope, key, out) {
    if (node.nodeType === 3) { out.push(document.createTextNode(interp(node.nodeValue, scope))); return; }
    if (node.nodeType !== 1) return;
    const tag = node.tagName.toLowerCase();
    if (tag === 'sc-if') {
      if (interp(node.getAttribute('value') || '', scope)) kids(node, scope, key, out);
      return;
    }
    if (tag === 'sc-for') {
      const list = interp(node.getAttribute('list') || '', scope) || [];
      const as = node.getAttribute('as') || 'item';
      Array.from(list).forEach((item, i) => {
        const s = Object.create(scope); s[as] = item; s[as + 'Index'] = i;
        kids(node, s, key + '.' + i, out);
      });
      return;
    }
    const el = node.namespaceURI === XHTML ? document.createElement(node.localName) : document.createElementNS(node.namespaceURI, node.localName);
    for (const a of Array.from(node.attributes)) {
      const name = a.name, raw = a.value;
      if (name.startsWith('hint-')) continue;
      const ev = Object.keys(EVENTS).find(k => k.toLowerCase() === name);
      if (ev || name === 'onchange') {
        const fn = interp(raw, scope);
        if (typeof fn !== 'function') continue;
        const type = ev ? EVENTS[ev] : (tag === 'select' || el.type === 'checkbox' || el.type === 'radio' ? 'change' : 'input');
        el.addEventListener(type, e => { if (type === 'submit') e.preventDefault(); fn(e); });
        continue;
      }
      const v = interp(raw, scope);
      if (name === 'value' && (tag === 'input' || tag === 'textarea' || tag === 'select')) { el.__val = v == null ? '' : String(v); continue; }
      if (name === 'checked' || name === 'disabled' || name === 'hidden' || name === 'required' || name === 'open') { if (v && v !== 'false') el.setAttribute(name, ''); continue; }
      if (v === false || v == null) continue;
      el.setAttribute(name, v === true ? '' : String(v));
    }
    el.setAttribute('data-k', key);
    const cs = [];
    kids(node, scope, key, cs);
    cs.forEach(c => el.appendChild(c));
    if (el.__val !== undefined) el.value = el.__val;
    out.push(el);
  }
  function kids(node, scope, key, out) {
    Array.from(node.childNodes).forEach((c, i) => build(c, scope, key + '/' + i, out));
  }

  function render() {
    const vals = comp.renderVals() || {};
    const act = document.activeElement, k = act && act.getAttribute && act.getAttribute('data-k');
    let sel = null;
    try { if (k && 'selectionStart' in act) sel = [act.selectionStart, act.selectionEnd]; } catch (e) {}
    const x = window.scrollX, y = window.scrollY;
    const out = [];
    kids(tpl, vals, 'r', out);
    root.replaceChildren(...out);
    if (k) {
      const n = root.querySelector('[data-k="' + k + '"]');
      if (n) { n.focus({ preventScroll: true }); try { if (sel) n.setSelectionRange(sel[0], sel[1]); } catch (e) {} }
    }
    window.scrollTo(x, y);
  }

  function boot() {
    const xdc = document.querySelector('x-dc');
    if (!xdc) return;
    const helmet = xdc.querySelector('helmet');
    if (helmet) { Array.from(helmet.childNodes).forEach(n => document.head.appendChild(n)); helmet.remove(); }
    tpl = document.createElement('div');
    Array.from(xdc.childNodes).forEach(n => tpl.appendChild(n));
    root = xdc;
    const sc = document.querySelector('script[data-dc-script]');
    let props = {};
    if (sc) {
      try {
        const dp = JSON.parse(sc.getAttribute('data-props') || '{}');
        for (const k in dp) if (k[0] !== '$' && dp[k] && 'default' in dp[k]) props[k] = dp[k].default;
      } catch (e) {}
      const Cls = new Function('DCLogic', sc.textContent + '\n;return Component;')(DCLogic);
      comp = new Cls(props);
    } else {
      comp = new DCLogic(props); comp.renderVals = () => ({});
    }
    render();
    root.setAttribute('data-ready', '');
    if (comp.componentDidMount) comp.componentDidMount();
    window.addEventListener('pagehide', () => { if (comp.componentWillUnmount) comp.componentWillUnmount(); });
    if (location.hash) { const t = document.getElementById(location.hash.slice(1)); if (t) setTimeout(() => t.scrollIntoView(), 0); }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
