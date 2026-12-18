"use strict";
/* SHUT · Расширение: подсказка под полем входа. Пароль приходит сюда только после нажатия на подсказку. */
(() => {
  const ask = m => new Promise(r => { try { chrome.runtime.sendMessage({ ...m, above: [...location.ancestorOrigins] }, x => { void chrome.runtime.lastError; r(x || {}); }); } catch { r({}); } });
  const ru = /^(ru|be|uk|kk|ky|uz|tg|hy|az)\b/i.test(navigator.language || ""), T = (a, b) => ru ? a : b;
  const seen = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 20 && r.height > 8 && s.visibility !== "hidden" && s.display !== "none" && +s.opacity > 0.1; };
  const usable = el => el instanceof HTMLInputElement && !el.disabled && !el.readOnly && seen(el);
  const isPass = el => el.type === "password" && el.autocomplete !== "new-password" && el.autocomplete !== "one-time-code";
  const HINT = /user|login|email|e-mail|mail|account|phone|логин|почт/i;
  const isText = el => /^(text|email|tel)$/.test(el.type);
  const named = el => /\b(username|email)\b/.test(el.autocomplete) || el.type === "email" || HINT.test([el.name, el.id, el.placeholder, el.getAttribute("aria-label")].join(" "));
  const inputs = root => [...root.querySelectorAll("input")].filter(usable);

  // Пара «логин + пароль» вокруг выбранного поля
  function pair(el) {
    const all = inputs(el && el.form || document), pass = el && isPass(el) ? el : all.find(isPass) || null;
    if (pass) { const before = all.slice(0, all.indexOf(pass)).filter(isText); return { pass, user: before.reverse().find(named) || before[0] || null }; }
    const user = el && isText(el) ? el : all.find(x => isText(x) && named(x)); return { pass: null, user: user || null }; // вход в два шага: сначала только логин
  }
  const isLogin = el => usable(el) && (isPass(el) || isText(el) && (pair(el).user === el && (pair(el).pass || /\b(username|email)\b/.test(el.autocomplete) && /log|sign|auth|вход/i.test(location.pathname + " " + (el.form ? el.form.action + el.form.id + el.form.className : "")))));

  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
  function put(el, v) { // так значение замечают и сайты на React/Vue
    if (!el || !v) return; el.focus(); setter.call(el, v);
    el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: v })); el.dispatchEvent(new Event("change", { bubbles: true }));
  }
  let quiet = 0; // после подстановки подсказку не показываем снова
  async function fill(id, el) {
    const x = await ask({ t: "fill", id }); if (!x.pass && !x.login) return false;
    const p = pair(el); quiet = Date.now() + 800; put(p.user, x.login); put(p.pass, x.pass); return !!(p.user || p.pass);
  }

  /* ---------- подсказка ---------- */
  let box = null, field = null, shownAt = 0, turn = 0;
  const hide = () => { turn++; if (box) box.remove(); box = null; field = null; };
  function place() { if (!box || !field) return; if (!field.isConnected || !seen(field)) return hide(); const r = field.getBoundingClientRect(), w = Math.max(260, Math.min(r.width, 380)); box.style.setProperty("left", Math.max(8, Math.min(r.left, innerWidth - w - 8)) + "px", "important"); box.style.setProperty("top", (r.bottom + 6 + box.offsetHeight > innerHeight && r.top > box.offsetHeight + 12 ? r.top - box.offsetHeight - 6 : r.bottom + 6) + "px", "important"); box.style.setProperty("width", w + "px", "important"); }
  // Защита от обмана: страница не должна прятать подсказку под прозрачным слоем и собирать нажатия
  function honest(e) {
    if (!e.isTrusted || !box || Date.now() - shownAt < 350) return false;
    for (const n of [document.documentElement, box]) { const s = getComputedStyle(n); if (+s.opacity < 1 || s.visibility !== "visible" || s.filter !== "none" || s.clipPath !== "none" || s.maskImage && s.maskImage !== "none" || s.mixBlendMode !== "normal") return false; }
    return document.elementFromPoint(e.clientX, e.clientY) === box;
  }
  function show(el, res) {
    hide(); field = el; box = document.createElement("div");
    box.setAttribute("popover", "manual");
    box.style.cssText = "all:initial!important;position:fixed!important;display:block!important;margin:0!important;padding:0!important;border:0!important;background:none!important;overflow:visible!important;inset:auto!important;z-index:2147483647!important;opacity:1!important";
    const sh = box.attachShadow({ mode: "closed" }), css = new CSSStyleSheet();
    css.replaceSync(`.b{font:14px/1.35 system-ui,sans-serif;background:#15171A;color:#F2F3F5;border:1px solid #34383E;border-radius:14px;box-shadow:0 12px 34px rgba(0,0,0,.45);padding:6px;overflow:hidden}
      button{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:10px;width:100%;min-height:46px;padding:6px 10px;border-radius:10px;cursor:pointer}button:hover,button:focus-visible{background:#272B30}
      svg{flex:none;width:22px;height:22px}span{min-width:0}b,i{display:block;font-style:normal;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}b{font-weight:600}i{font-size:12.5px;color:#A9AEB6}`);
    sh.adoptedStyleSheets = [css];
    const wrap = document.createElement("div"); wrap.className = "b"; sh.append(wrap);
    const row = (title, sub, act) => {
      const b = document.createElement("button"), sp = document.createElement("span"), t = document.createElement("b"), s = document.createElement("i");
      const g = document.createElementNS("http://www.w3.org/2000/svg", "svg"), d = document.createElementNS("http://www.w3.org/2000/svg", "path");
      g.setAttribute("viewBox", "0 0 24 24"); d.setAttribute("d", "M12 2l8 3v6c0 5-3.4 9-8 11-4.6-2-8-6-8-11V5l8-3zm0 6a2 2 0 0 0-1 3.7V15h2v-3.3A2 2 0 0 0 12 8z"); d.setAttribute("fill", "#F2F3F5"); g.append(d);
      t.textContent = title; s.textContent = sub; sp.append(t, s); b.append(g, sp);
      b.addEventListener("mousedown", e => e.preventDefault()); b.addEventListener("click", e => { if (honest(e)) act(); }); wrap.append(b);
    };
    if (res.locked) row(T("SHUT закрыт", "SHUT is locked"), T("Нажмите, чтобы открыть сейф", "Click to unlock"), async () => { const r = await ask({ t: "popup" }); if (r.ok) hide(); else wrap.querySelector("i").textContent = T("Откройте значок SHUT вверху браузера", "Open the SHUT icon in the toolbar"); });
    else res.items.forEach(x => row(x.login || x.title, x.login ? x.title : "", async () => { const f = field; hide(); await fill(x.id, f); }));
    document.documentElement.append(box); if (box.showPopover) try { box.showPopover(); } catch {}
    place(); shownAt = Date.now();
  }
  async function offer(el) {
    if (field === el) return;
    if (Date.now() < quiet || !isLogin(el)) return hide();
    hide(); const my = turn, res = await ask({ t: "match" });
    if (my !== turn || document.activeElement !== el || !(res.locked || res.items && res.items.length)) return;
    show(el, res);
  }
  const target = e => e.composedPath()[0];
  addEventListener("focusin", e => { const el = target(e); if (el instanceof HTMLInputElement) offer(el); else hide(); }, true);
  addEventListener("click", e => { const el = target(e); if (e.isTrusted && el instanceof HTMLInputElement && document.activeElement === el) offer(el); else if (box && el !== box) hide(); }, true);
  addEventListener("keydown", e => { if (box && (e.key === "Escape" || e.key === "Tab")) hide(); }, true);
  addEventListener("input", e => { if (box && e.isTrusted && target(e) === field) hide(); }, true);
  addEventListener("scroll", place, { capture: true, passive: true }); addEventListener("resize", place); addEventListener("blur", hide);
  if (document.activeElement instanceof HTMLInputElement) offer(document.activeElement);

  // Кнопка «Вписать» в окне расширения
  chrome.runtime.onMessage.addListener((m, s, reply) => {
    if (s.id !== chrome.runtime.id || s.tab) return;
    if (m.t === "where") { reply({ url: location.href }); return; } // показывает, какие записи подходят; пароль всё равно выдаётся по адресу от браузера
    if (m.t !== "put") return;
    const a = document.activeElement, p = pair(a instanceof HTMLInputElement ? a : null); if (!p.pass && !p.user) return;
    fill(m.id, p.pass || p.user).then(ok => reply({ ok })); return true;
  });
})();
