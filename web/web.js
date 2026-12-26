/* Testriq's look, part two: how the app moves. Part one is web/web.css.
   Pressing a coloured tile grows it into the next page's header while its object flies along; Back folds it
   up again. The band ruler slides under the pencil, a new question turns in, results throw a little paper.
   It also puts the mark and the exam switch in the header, sets the sign-in desk, and opens links from the
   website (?open=...). Only transform and opacity ever move, and nothing moves when the device or
   Settings asks for less motion. Everything here is an extra: without it the app works and reads the same. */
(() => {
  'use strict';
  const doc = document, root = doc.documentElement;
  const $ = (s, r = doc) => r.querySelector(s);
  const $$ = (s, r = doc) => [...r.querySelectorAll(s)];
  const ready = (fn) => (doc.readyState === 'loading' ? doc.addEventListener('DOMContentLoaded', fn) : fn());
  const less = matchMedia('(prefers-reduced-motion: reduce)');
  const canMove = typeof Element.prototype.animate === 'function';
  const calm = () => !canMove || less.matches || root.classList.contains('rm');
  const EASE = 'cubic-bezier(0.2, 0, 0, 1)', OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';
  const play = (el, frames, o) => el.animate(frames, { easing: OUT, fill: 'backwards', ...o });
  /* the app's own globals, read only when they exist */
  const APP = {
    page: () => (typeof page === 'undefined' ? undefined : page),
    navigate: () => (typeof window.navigate === 'function' ? window.navigate : undefined),
    openCourse: () => (typeof window.openCourse === 'function' ? window.openCourse : undefined),
    start: () => (typeof window.start === 'function' ? window.start : undefined),
  };
  const app = (name) => { try { return APP[name](); } catch (e) { return undefined; } };
  const at = () => (window.TQC && TQC.at ? TQC.at() : { page: app('page') });

  /* ---------- the header: the mark, and on wide screens the exam switch ---------- */
  function header() {
    const brand = $('header .brand');
    if (brand && !$('.w-mark', brand)) {
      const m = doc.createElement('span');
      m.className = 'w-mark';
      m.innerHTML = '<b>Testriq</b>';
      brand.prepend(m);
    }
    const head = $('header');
    if (head && !$('.w-exams', head)) {
      const nav = doc.createElement('nav');
      nav.className = 'w-exams';
      nav.setAttribute('aria-label', 'Exams');
      nav.innerHTML = ['IELTS', 'SAT', 'PTE'].map((x) => `<button type="button" data-wexam="${x}">${x}</button>`).join('');
      nav.addEventListener('click', (e) => {
        const b = e.target.closest('[data-wexam]'), open = app('openCourse');
        if (b && open) open(b.dataset.wexam);
      });
      head.insertBefore(nav, $('.actions', head));
    }
    const here = at(), inCourse = ['course', 'module', 'folder'].includes(here.page);
    $$('[data-wexam]').forEach((b) => {
      if (inCourse && here.exam === b.dataset.wexam) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
  }

  /* "IELTS · Speaking · Part 1" reads like a label from a machine; commas read as if someone wrote it */
  function undot(el) {
    if (!el) return;
    const walk = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (n.nodeValue.indexOf(' \u00b7 ') < 0 && n.nodeValue.indexOf('TESTRIQ') < 0) continue;
      const p = n.parentNode && n.parentNode.nodeName;
      if (p !== 'SCRIPT' && p !== 'STYLE' && p !== 'TEXTAREA') n.nodeValue = n.nodeValue.replace(/^TESTRIQ \u00b7 /, 'Testriq, ').replace('SYMETREE', 'Symetree').replace(/ \u00b7 /g, ', ');
    }
  }

  /* ---------- from one page to the next ---------- */
  const TABS = ['home', 'courses', 'tests', 'review', 'notebook'];
  let going = null, leaving = null, lastPlace = null, lastPage = null;
  const placeNow = () => { const m = $('#main'); return m ? app('page') + '|' + (m.dataset.exam || '') + '|' + (m.dataset.skill || '') + '|' + ((at().page === 'folder' && at().folder) || '') : ''; };
  const boxOf = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height, bottom: r.bottom }; };
  const inView = (r) => r.bottom > 40 && r.top < innerHeight - 40;
  const toneOf = (el) => { const c = getComputedStyle(el), bg = c.backgroundColor; return bg && bg !== 'transparent' && !/, 0\)$/.test(bg) ? bg : ''; };
  const artIn = (el) => { const a = el && $('.art', el), o = a && $('.art-o', a); return o ? { name: a.dataset.a, box: boxOf(o) } : null; };
  /* what was pressed, noted before the app draws the next page */
  doc.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('#main :is([data-course], [data-mod], [data-folder], [data-place], [data-hx=plan])');
    going = b && !calm() ? { t: performance.now(), box: boxOf(b), color: toneOf(b), art: artIn(b) } : null;
  }, true);
  /* the header of the page being left, and which tile it came from */
  function noteLeaving() {
    const f = $('#main .fld'), p = at();
    leaving = f && !calm() ? { t: performance.now(), box: boxOf(f), color: toneOf(f), art: artIn(f),
      from: p.page === 'plan' ? '[data-hx=plan]' : p.page === 'course' ? `[data-course="${p.exam}"]` : `[data-folder="${p.folder}"], [data-mod="${p.mod}"], [data-place="${p.exam}/${p.mod}"]` } : null;
  }
  function curtain(main, color, z) {
    const c = doc.createElement('div');
    c.className = 'w-curtain';
    c.setAttribute('aria-hidden', 'true');
    c.style.background = color;
    c.style.zIndex = z;
    main.prepend(c);
    return c;
  }
  const shape = (el, b) => { el.style.left = b.left + 'px'; el.style.top = b.top + 'px'; el.style.width = b.width + 'px'; el.style.height = b.height + 'px'; };
  const between = (from, to) => `translate(${(from.left - to.left).toFixed(1)}px, ${(from.top - to.top).toFixed(1)}px) scale(${(from.width / to.width).toFixed(4)}, ${(from.height / to.height).toFixed(4)})`;
  /* the object itself travels: a copy flies, the real one waits */
  function fly(main, from, art, dur, z) {
    const o = $('.art-o', art), to = boxOf(o);
    if (!to.width) return;
    const f = art.cloneNode(true);
    f.classList.add('w-fly');
    f.style.zIndex = z;
    f.style.setProperty('--aw', to.width + 'px');
    f.style.left = to.left + 'px';
    f.style.top = to.top + 'px';
    main.append(f);
    art.style.visibility = 'hidden';
    const a = f.animate([{ transform: between(from, to) }, { transform: 'none' }], { duration: dur, easing: OUT });
    a.onfinish = a.oncancel = () => { art.style.visibility = ''; f.remove(); };
  }
  function opening(main, g) {
    const f = $('.fld', main);
    if (!f) return arrive(main, 0);
    const r = boxOf(f), top = Math.min(0, r.top), to = matchMedia('(max-width: 850px)').matches ? { left: r.left, top, width: r.width, height: r.bottom - top } : r;
    const c = curtain(main, toneOf(f), 0);
    shape(c, to);
    main.classList.add('is-opening');
    const a = c.animate([{ transform: between(g.box, to), opacity: g.color ? 1 : 0 }, { opacity: 1, offset: 0.25 }, { transform: 'none', opacity: 1 }], { duration: 380, easing: EASE });
    a.onfinish = a.oncancel = () => { main.classList.remove('is-opening'); c.remove(); };
    const art = $(':scope > .art, .cal-w .art', f);
    if (g.art && art && art.dataset.a === g.art.name && art.parentNode === f) fly(main, g.art.box, art, 460, 1);
    else if (art) play(art, [{ transform: 'translate(46px, 18px) rotate(5deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 460, delay: 90 });
    $$(':scope > :not(.art, .w-curtain)', f).forEach((el, i) => play(el, [{ transform: 'translateY(16px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300, delay: 50 + i * 30 }));
    const bar = $('.crumbbar', main);
    if (bar) play(bar, [{ opacity: 0 }, { opacity: 1 }], { duration: 180, delay: 60 });
    const s = $('.sheet', main);
    if (s) play(s, [{ transform: 'translateY(44px)', opacity: 0.2 }, { transform: 'none', opacity: 1 }], { duration: 360, delay: 20 });
  }
  function closing(main, l) {
    const back = $(l.from, main), to = back && boxOf(back);
    $$(':scope > :not(.w-curtain, .w-fly)', main).forEach((el) => play(el, [{ opacity: 0 }, { opacity: 1 }], { duration: 170, easing: 'linear' }));
    if (!back || !inView(to)) return;
    const c = curtain(main, l.color, 5), wide = matchMedia('(max-width: 850px)').matches ? { left: l.box.left, top: Math.min(0, l.box.top), width: l.box.width, height: Math.max(80, l.box.bottom) } : l.box;
    shape(c, to);
    c.style.borderRadius = getComputedStyle(back).borderRadius;
    const a = c.animate([{ transform: between(wide, to), opacity: 1 }, { opacity: 1, offset: 0.55 }, { transform: 'none', opacity: 0 }], { duration: 300, easing: EASE });
    a.onfinish = a.oncancel = () => c.remove();
    const art = $('.art', back);
    if (l.art && art && art.dataset.a === l.art.name) fly(main, l.art.box, art, 340, 6);
  }
  /* a tab: its blocks come in from the side you are moving towards */
  function arrive(main, side) {
    const els = $$(':scope > :not(footer, .fld, .sheet, .crumbbar, .w-curtain), :scope > .fld > :not(.rl, .art), :scope > .sheet > *', main).filter((el) => inView(boxOf(el))).slice(0, 9);
    els.forEach((el, i) => play(el, [{ transform: side ? `translateX(${side * 26}px)` : 'translateY(16px)', opacity: 0.25 }, { transform: 'none', opacity: 1 }], { duration: 280, delay: i * 22 }));
    const art = $(':scope > .fld > .art', main);
    if (art) play(art, [{ transform: 'translate(46px, 18px) rotate(5deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 520, delay: 60 });
  }
  function enter() {
    const main = $('#main');
    if (!main) return;
    const p = placeNow(), pg = app('page'), same = p === lastPlace, was = lastPage;
    lastPlace = p;
    lastPage = pg;
    const g = going, l = leaving, now = performance.now();
    going = leaving = null;
    if (same) return;
    if (calm()) return ruler(main, true);
    if (l && now - l.t < 900) closing(main, l);
    else if (g && now - g.t < 900) opening(main, g);
    else arrive(main, TABS.includes(was) && TABS.includes(pg) ? Math.sign(TABS.indexOf(pg) - TABS.indexOf(was)) : 0);
    ruler(main);
    counters(main);
  }

  /* the ruler starts where it last stood and slides until the new band is under the pencil */
  const stood = {};
  function ruler(main, still) {
    $$('.rl:not(.is-pick)', main).forEach((rl) => {
      const s = $('.rl-strip', rl), x = parseFloat(s.style.getPropertyValue('--x')), k = (rl.getAttribute('aria-label') || '').slice(0, 10);
      const from = stood[k] == null || stood[k] === x ? x - 230 : stood[k];
      stood[k] = x;
      if (still) return;
      rl.classList.add('is-in');
      s.animate([{ transform: `translate3d(${-from}px, 0, 0)` }, { transform: `translate3d(${-x}px, 0, 0)` }], { duration: 1150, easing: 'cubic-bezier(0.22, 1.1, 0.36, 1)' });
    });
  }
  /* big numbers count up once per visit to the page */
  const counted = {};
  function counters(main) {
    $$('.hx-band b, .px-n b', main).forEach((b) => {
      const k = b.className + b.parentNode.className, text = b.textContent.trim();
      const was = counted[k];
      counted[k] = text;
      if (was !== text) countUp(b, was);
    });
  }
  function countUp(el, from) {
    if (!el || calm()) return;
    const text = el.textContent.trim(), m = /^(\d+(?:\.\d+)?)(.*)$/.exec(text);
    if (!m) return;
    const to = parseFloat(m[1]), f = parseFloat(from), a = isFinite(f) ? f : 0, places = (m[1].split('.')[1] || '').length, rest = m[2], t0 = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - t0) / 900), e = 1 - Math.pow(1 - p, 3);
      if (!el.isConnected) return;
      el.textContent = p < 1 ? (a + (to - a) * e).toFixed(places) + rest : text;
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /* day to night and back: a circle of the new paper grows from the switch, the colours change while it covers
     the screen, then it fades. One flat shape, so a slow phone never has to repaint a moving picture */
  window.TQLamp = (btn, next, go, after) => {
    if (calm()) return false;
    const r = boxOf(btn), x = r.left + r.width / 2, y = r.top + r.height / 2, c = doc.createElement('div');
    c.className = 'w-lamp';
    c.dataset.to = next;
    c.setAttribute('aria-hidden', 'true');
    c.style.left = x + 'px';
    c.style.top = y + 'px';
    doc.body.append(c);
    const big = (Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) * 2 + 40) / 200;
    const grow = c.animate([{ transform: 'scale(0)' }, { transform: `scale(${big.toFixed(2)})` }], { duration: 300, easing: 'cubic-bezier(0.45, 0, 0.8, 0.7)', fill: 'forwards' });
    grow.onfinish = grow.oncancel = () => {
      grow.onfinish = grow.oncancel = null;
      go();
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const fade = c.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, easing: 'ease-out', fill: 'forwards' });
        fade.onfinish = fade.oncancel = () => { c.remove(); after(); };
      }));
    };
    return true;
  };

  /* the bar at the top turns solid once the page has moved under it */
  let down = false;
  addEventListener('scroll', () => { const d = scrollY > 6; if (d !== down) root.classList.toggle('is-down', down = d); }, { passive: true });

  /* ---------- small pieces of paper, when something is finished ---------- */
  function burst(x, y, n = 18) {
    if (calm()) return;
    const fx = doc.createElement('div');
    fx.className = 'w-fx';
    fx.setAttribute('aria-hidden', 'true');
    let html = '';
    for (let k = 0; k < n; k++) {
      const a = (Math.PI * 2 * k) / n + Math.random() * 0.6, sp = 50 + Math.random() * 100;
      html += `<i style="--x:${Math.round(x)}px;--y:${Math.round(y)}px;--dx:${Math.round(Math.cos(a) * sp)}px;--dy:${Math.round(Math.sin(a) * sp - 80)}px;--r:${Math.round(Math.random() * 540 - 270)}deg;--d:${Math.round(800 + Math.random() * 400)}ms"></i>`;
    }
    fx.innerHTML = html;
    ($('dialog[open]') || doc.body).append(fx);
    setTimeout(() => fx.remove(), 1500);
  }
  window.TQBurst = burst;
  /* a ticked task throws a few; the last one of the day throws more */
  doc.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-xd-tick]');
    if (!b || b.getAttribute('aria-pressed') === 'true') return;
    const r = boxOf($('.bx', b) || b);
    requestAnimationFrame(() => {
      const li = $$('#hxToday li');
      burst(r.left + r.width / 2, r.top + r.height / 2, li.length && li.every((x) => x.classList.contains('done')) ? 40 : 14);
    });
  }, true);

  /* ---------- inside a test ---------- */
  let lastQuestion = '', turnTimer = 0, answeredTimer = 0, testFrame = 0;
  function turn(body) {
    if (calm()) return;
    body.classList.remove('w-turn');
    $$('.option', body).forEach((o, i) => o.style.setProperty('--j', Math.min(i, 8)));
    void body.offsetWidth;
    body.classList.add('w-turn');
    clearTimeout(turnTimer);
    turnTimer = setTimeout(() => body.classList.remove('w-turn'), 800);
  }
  function inTest() {
    const body = $('#modalBody');
    if (!body || !$('#practice[open]')) { lastQuestion = ''; return; }
    const report = $('.report-banner, .scorehead', body);
    if (report && !report.dataset.seen) {
      report.dataset.seen = '1';
      if (lastQuestion || window.TQFinished) {
        window.TQFinished = 0;
        const r = boxOf(report);
        setTimeout(() => burst(r.left + r.width / 2, r.top + Math.min(r.height, 160) / 2, 34), 700);
      }
    }
    const five = $('.d5[data-at]', body), q = /Question\s+(\d+)\s+of\s+(\d+)/.exec(($('.qhead', body) || {}).textContent || '');
    const key = five ? '5#' + five.dataset.at : q ? (($('#dialogTitle') || {}).textContent || '') + '#' + q[1] : '';
    if (key && key !== lastQuestion) { if (lastQuestion || five) turn(body); lastQuestion = key; }
  }
  const inTestSoon = () => { if (!testFrame) testFrame = requestAnimationFrame(() => { testFrame = 0; inTest(); }); };
  doc.addEventListener('click', (e) => {
    const body = $('#modalBody');
    if (!body || calm() || !e.target.closest || !e.target.closest('#modalBody .option')) return;
    body.classList.add('w-answered');
    clearTimeout(answeredTimer);
    answeredTimer = setTimeout(() => body.classList.remove('w-answered'), 900);
  });

  /* ---------- the sign-in screen: a candidate's desk ----------
     The objects lie round the headline at different depths and lean a little with the phone. */
  const DESK = ['watch', 'phones', 'book', 'mic', 'pencil'];
  let desk = null;
  function welcome() {
    const wl = $('#welcome'), hero = wl && $('.wl-hero', wl);
    if (!hero || desk || !window.TQC) return;
    desk = doc.createElement('div');
    desk.className = 'wl-desk';
    desk.setAttribute('aria-hidden', 'true');
    desk.innerHTML = DESK.map((n, i) => `<span class="wl-o" data-o="${n}" style="--i:${i}"><span class="wl-d">${TQC.art(n)}</span></span>`).join('');
    wl.prepend(desk);
    const h1 = $('h1', hero);
    if (h1) {
      const said = h1.textContent.trim(), m = /^(.*?)\s+(real exam\.?)$/i.exec(said), words = (m ? m[1] : said).split(/\s+/);
      h1.setAttribute('aria-label', said);
      h1.innerHTML = words.map((w, i) => `<span class="wl-w" style="--w:${i}" aria-hidden="true">${w}</span>`).join(' ') + (m ? ` <span class="wl-w" style="--w:${words.length}" aria-hidden="true"><span class="mk" data-t="${m[2]}">${m[2]}</span></span>` : '');
    }
    let was = wl.hidden;
    new MutationObserver(() => {
      if (wl.hidden !== was) {
        was = wl.hidden;
        if (was) { runDeepLink(); lastPlace = null; enter(); } else opened();
      }
    }).observe(wl, { attributes: true, attributeFilter: ['hidden'] });
    lean();
    if (!wl.hidden) opened();
  }
  function opened() {
    const wl = $('#welcome');
    if (!desk || calm()) return;
    wl.classList.remove('wl-play');
    void wl.offsetWidth;
    wl.classList.add('wl-play');
    const mk = $('.wl-hero .mk', wl);
    if (mk) { mk.classList.remove('is-on'); void mk.offsetWidth; mk.classList.add('is-on'); }
  }
  function lean() {
    let tx = 0, ty = 0, x = 0, y = 0, raf = 0;
    const loop = () => {
      x += (tx - x) * 0.09;
      y += (ty - y) * 0.09;
      desk.style.setProperty('--lx', x.toFixed(3));
      desk.style.setProperty('--ly', y.toFixed(3));
      raf = Math.abs(tx - x) + Math.abs(ty - y) > 0.003 ? requestAnimationFrame(loop) : 0;
    };
    const aim = (a, b) => { if (calm() || $('#welcome').hidden) return; tx = Math.max(-1, Math.min(1, a)); ty = Math.max(-1, Math.min(1, b)); if (!raf) raf = requestAnimationFrame(loop); };
    doc.addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') aim((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1); }, { passive: true });
    addEventListener('deviceorientation', (e) => { if (e.gamma != null) aim(e.gamma / 28, (e.beta - 45) / 32); }, { passive: true });
  }

  /* ---------- links from the website: ?open=ielts, ?open=ielts/speaking/s1/first, ?open=tests ---------- */
  const OPEN_KEY = 'testriq-open';
  (function keepDeepLink() {
    const m = /[?&]open=([^&#]+)/.exec(location.search);
    if (!m) return;
    try { sessionStorage.setItem(OPEN_KEY, decodeURIComponent(m[1]).toLowerCase()); } catch (e) { /* private mode */ }
    const url = new URL(location.href);
    url.searchParams.delete('open');
    history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  })();
  let deepTimer = 0;
  function runDeepLink() {
    let want = null;
    try { want = sessionStorage.getItem(OPEN_KEY); } catch (e) { return; }
    if (!want || deepTimer) return;
    let n = 0;
    const attempt = () => {
      deepTimer = 0;
      const wl = $('#welcome'), splash = $('#splash');
      const blocked = (wl && !wl.hidden) || (splash && !splash.classList.contains('out') && getComputedStyle(splash).display !== 'none' && getComputedStyle(splash).visibility !== 'hidden');
      if (blocked || !app('openCourse') || !$('#main').children.length) {
        if (++n < 150) deepTimer = setTimeout(attempt, 200);
        return;
      }
      try { sessionStorage.removeItem(OPEN_KEY); } catch (e) { /* private mode */ }
      follow(want.split('/').filter(Boolean));
    };
    attempt();
  }
  /* the Android app passes links from widgets and reminders ("home", "settings", "test/<id>") */
  window.TQOpenLink = (path) => {
    if (!path) return;
    try { sessionStorage.setItem(OPEN_KEY, String(path)); } catch (e) { return; }
    runDeepLink();
  };
  function follow(parts) {
    const start = app('start'), navigate = app('navigate'), openCourse = app('openCourse');
    if (parts[0] === 'test' && parts[1]) { if (start) start(parts.slice(1).join('/')); return; }
    if (parts[0] === 'plan' && window.openPlan) { window.openPlan(); return; }
    const byName = { home: 'home', courses: 'courses', tests: 'tests', library: 'tests', results: 'review', notebook: 'notebook', settings: 'settings', profile: 'profile' };
    if (parts.length === 1 && byName[parts[0]] && navigate) { navigate(byName[parts[0]]); return; }
    const ex = (parts[0] || '').toUpperCase();
    if (!['IELTS', 'SAT', 'PTE'].includes(ex) || !openCourse) return;
    openCourse(ex);
    const rest = parts.slice(1), first = rest[rest.length - 1] === 'first' ? rest.pop() : null;
    const press = (attr, key) => { const b = key && $(`#main [${attr}="${CSS.escape(key)}"]`); if (b) b.click(); return !!b; };
    press('data-mod', rest[0]);
    press('data-folder', rest[1]);
    if (first && start) {
      const b = $('#main .classlist [data-start]') || $('#main [data-start]');
      if (b) start(b.dataset.start);
    }
  }

  /* the objects are decoded while nothing else happens, so a page never waits for its picture */
  function warm() {
    if (!window.TQC) return;
    const list = Object.keys(TQC.ART).flatMap((n) => [n, n + '-s']);
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 60));
    const next = () => {
      const n = list.shift();
      if (!n) return;
      const im = new Image();
      im.src = `web/img/${n}.webp`;
      (im.decode ? im.decode() : Promise.resolve()).catch(() => {}).then(() => idle(next));
    };
    idle(next);
  }

  /* ---------- in step with the app's own drawing ---------- */
  ready(() => {
    root.classList.add('tq-web-ready');
    const up = window.tqPageUp;
    if (typeof up === 'function') window.tqPageUp = function () { noteLeaving(); return up.apply(this, arguments); };
    header();
    welcome();
    undot(doc.body);
    const main = $('#main');
    if (main) {
      enter();
      new MutationObserver((l) => {
        if (l.every((m) => [...m.addedNodes, ...m.removedNodes].every((n) => n.classList && (n.classList.contains('w-curtain') || n.classList.contains('w-fly'))))) return;
        header();
        undot(main);
        enter();
      }).observe(main, { childList: true });
    }
    const dlg = $('#practice'), body = $('#modalBody');
    if (dlg) new MutationObserver(() => {
      inTestSoon();
      if (window.TQ && TQ.bars) TQ.bars();
      // the dialog lands on its title, so a tap never leaves a focus ring on Back
      const t = $('#dialogTitle');
      if (dlg.open && t) { t.tabIndex = -1; t.focus({ preventScroll: true }); undot(t); }
    }).observe(dlg, { attributes: true, attributeFilter: ['open'] });
    let dotFrame = 0;
    if (body) new MutationObserver(() => {
      inTestSoon();
      if (!dotFrame) dotFrame = requestAnimationFrame(() => { dotFrame = 0; undot(body); undot($('#dialogTitle')); });
    }).observe(body, { childList: true, subtree: true });
    runDeepLink();
    setTimeout(warm, 1200);
  });
})();
