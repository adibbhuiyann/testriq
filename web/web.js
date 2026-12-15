/* Testriq's look, part two: what goes with web/web.css.
   The website's header, its scrambling words, its 3D stage on the welcome screen, the dashboard and the
   course pages, and links from the website straight to an exam, a skill or a test (?open=...).
   Loaded on every screen, on the web and in the Android app. Everything here is an extra:
   without it the app works and reads the same. */
(() => {
  const doc = document;
  const $ = (s, r = doc) => r.querySelector(s);
  const ready = (fn) => (doc.readyState === 'loading' ? doc.addEventListener('DOMContentLoaded', fn) : fn());
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  /* the app's own globals, read only when they exist. Its current exam and its module and folder openers
     are private to the app, so the exam is read from the page and modules are opened with their own buttons. */
  const APP = {
    page: () => (typeof page === 'undefined' ? undefined : page),
    navigate: () => (typeof window.navigate === 'function' ? window.navigate : undefined),
    openCourse: () => (typeof window.openCourse === 'function' ? window.openCourse : undefined),
    start: () => (typeof window.start === 'function' ? window.start : undefined),
  };
  const app = (name) => { try { return APP[name](); } catch (e) { return undefined; } };

  /* ---------- one switch for all motion: off for people who ask their device for less motion ---------- */
  const listeners = [];
  /* an earlier version had a pause button that saved its choice; that choice no longer applies */
  try { localStorage.removeItem('testriq-motion'); } catch (e) { /* private mode */ }
  const motion = window.testriqMotion = {
    paused: reduced,
    reduced,
    on(fn) { listeners.push(fn); },
    set(p) { this.paused = p; listeners.forEach((fn) => fn(p)); },
  };

  /* ---------- scrambling words ---------- */
  const GLYPHS = 'abcdefghijklmnopqrstuvwxyz?*#&%';
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function scramble(el, from, to, dur, done) {
    const len = Math.max(from.length, to.length);
    const settle = Array.from({ length: len }, (_, i) => (i / len) * dur * 0.6 + Math.random() * dur * 0.4);
    const t0 = performance.now();
    let swap = 0, pick = [];
    const step = (now) => {
      const e = now - t0;
      if (now - swap > 60) { pick = Array.from({ length: len }, () => GLYPHS[(Math.random() * GLYPHS.length) | 0]); swap = now; }
      let html = '';
      for (let i = 0; i < len; i++) {
        if (e >= settle[i]) html += esc(to[i] || '');
        else if (e < settle[i] * 0.2 && from[i]) html += esc(from[i]);
        else if (i < Math.max(to.length, from.length * (1 - e / dur))) html += `<i class="g">${pick[i]}</i>`;
      }
      el.innerHTML = html;
      if (e < dur) requestAnimationFrame(step);
      else { el.textContent = to; if (done) done(); }
    };
    requestAnimationFrame(step);
  }
  const noise = (to) => Array.from(to, (c) => (c === ' ' ? ' ' : GLYPHS[(Math.random() * 26) | 0])).join('');
  /* a word settles once out of random letters */
  const settleOnce = (el) => { if (!el || reduced || motion.paused) return; const to = el.textContent; scramble(el, noise(to), to, 1000); };
  /* a word cycles through its list while it is on screen and motion is on */
  function cycle(el, words) {
    let i = 0, seen = false, timer = 0, busy = false;
    const tick = () => {
      timer = 0;
      if (!el.isConnected || !seen || motion.paused || doc.hidden) return;
      busy = true;
      const from = words[i]; i = (i + 1) % words.length;
      scramble(el, from, words[i], 900, () => { busy = false; schedule(); });
    };
    const schedule = () => { if (!timer && !busy && seen && !motion.paused && el.isConnected) timer = setTimeout(tick, 2600); };
    const stop = () => { clearTimeout(timer); timer = 0; };
    if (reduced) return;
    new IntersectionObserver(([e]) => { seen = e.isIntersecting; seen ? schedule() : stop(); }).observe(el);
    motion.on((p) => (p ? stop() : schedule()));
    doc.addEventListener('visibilitychange', () => (doc.hidden ? stop() : schedule()));
  }
  /* a heading whose last word moves: the full sentence for screen readers, the moving copy hidden from them */
  function movingHead(h, lead, words) {
    h.classList.add('w-moving');
    const bare = words.map((w) => w.replace(/\.$/, ''));
    const said = bare.length > 1 ? bare.slice(0, -1).join(', ') + ' and ' + bare[bare.length - 1] : bare[0];
    h.innerHTML = `<span class="w-sr">${esc(lead)} ${esc(said)}.</span>`
      + `<span aria-hidden="true">${esc(lead)} <span class="w-word">${esc(words[0])}</span></span>`;
    const w = $('.w-word', h);
    if (words.length > 1) cycle(w, words); else settleOnce(w);
    return w;
  }

  /* ---------- the 3D stage: loaded once, shown in one host at a time ---------- */
  let stageAsked = false;
  const stageApi = () => window.testriqStage;
  function loadStage() {
    if (stageAsked) return;
    stageAsked = true;
    const s = doc.createElement('script');
    s.src = 'web/stage.js';
    s.async = true;
    doc.head.appendChild(s);
  }
  doc.addEventListener('testriq-stage-ready', () => placeStage());
  function stageHost(preset, cls) {
    const d = doc.createElement('div');
    d.className = 'w-stage ' + (cls || '');
    d.dataset.preset = preset;
    d.setAttribute('aria-hidden', 'true');
    return d;
  }
  /* the welcome screen wins while it is open; otherwise the stage on the page in view */
  function placeStage() {
    const wl = $('#welcome');
    const target = wl && !wl.hidden ? $('.w-stage', wl) : $('#main .w-stage');
    if (!target) return;
    if (!stageApi()) { loadStage(); return; }
    if (stageApi().host !== target) stageApi().show(target, target.dataset.preset);
    else stageApi().sync();
  }
  motion.on(() => stageApi() && stageApi().sync());

  /* the exam on screen: from the course page's own title, or the last one opened */
  let lastExam = null;
  const examOf = (text) => (/IELTS/.test(text) ? 'IELTS' : /SAT/.test(text) ? 'SAT' : /PTE/.test(text) ? 'PTE' : null);
  function trackExam() {
    const open = window.openCourse;
    if (typeof open !== 'function' || open.webTracked) return;
    const wrapped = function (ex) { lastExam = ex; return open.apply(this, arguments); };
    wrapped.webTracked = true;
    window.openCourse = wrapped;
  }

  /* ---------- the header: the website's mark and its exam switch ---------- */
  function header() {
    const brand = $('header .brand');
    if (brand && !$('.w-mark', brand)) {
      const m = doc.createElement('span');
      m.className = 'w-mark';
      m.innerHTML = '<img src="web/icon-96.png" width="36" height="36" alt="">Testriq';
      brand.prepend(m);
    }
    const head = $('header');
    if (head && !$('.w-exams', head)) {
      const nav = doc.createElement('nav');
      nav.className = 'w-exams';
      nav.setAttribute('aria-label', 'Exams');
      nav.innerHTML = ['IELTS', 'SAT', 'PTE'].map((x) => `<button type="button" data-wexam="${x}">${x}</button>`).join('');
      nav.addEventListener('click', (e) => {
        const b = e.target.closest('[data-wexam]');
        const open = app('openCourse');
        if (b && open) open(b.dataset.wexam);
      });
      head.insertBefore(nav, $('.actions', head));
    }
    const page = app('page');
    const trail = $('#main .crumbbar .trail');
    const ex = examOf(trail ? trail.textContent : '') || lastExam;
    doc.querySelectorAll('[data-wexam]').forEach((b) => {
      const on = ['course', 'module', 'folder'].includes(page) && ex === b.dataset.wexam;
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
  }

  /* ---------- labels set in capitals in the markup, in sentence case here ---------- */
  const CAPS = [
    [/^WORKSPACE$/, 'Workspace'],
    [/^LIVE · 2 EXAMINERS$/, 'Two live examiners'],
    [/^(\d+) TESTS$/, '$1 tests'],
    [/^TESTRIQ · A SYMETREE learning product$/, 'Testriq, a SYMETREE learning product'],
  ];
  function sentenceCase(root) {
    const walk = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const t = n.nodeValue.trim();
      if (!t || t.length > 60) continue;
      for (const [re, to] of CAPS) if (re.test(t)) { n.nodeValue = n.nodeValue.replace(t, t.replace(re, to)); break; }
    }
  }

  /* ---------- the welcome screen: the website's hero ---------- */
  function welcome() {
    const wl = $('#welcome');
    if (!wl || wl.dataset.web) return;
    wl.dataset.web = '1';
    const inner = $('.wl-inner', wl);
    const stage = stageHost('home', 'w-stage--welcome');
    wl.insertBefore(stage, inner);
    const h = $('.wl-hero h1', wl);
    if (h) movingHead(h, 'An examiner who listens for', ['fluency.', 'vocabulary.', 'grammar.', 'pronunciation.']);
    new MutationObserver(() => { placeStage(); if (wl.hidden) runDeepLink(); }).observe(wl, { attributes: true, attributeFilter: ['hidden', 'class'] });
  }

  /* ---------- the dashboard and the course pages: a stage beside the headline ---------- */
  const PRESET = { IELTS: 'ielts', SAT: 'sat', PTE: 'pte' };
  const LINES = {
    IELTS: ['Listening.', 'Reading.', 'Writing.', 'Speaking.'],
    SAT: ['algebra.', 'geometry.', 'transitions.', 'central ideas.'],
    PTE: ['read aloud.', 'repeat sentence.', 'retell lecture.', 'write essay.'],
  };
  let homeSettled = false;
  function pages() {
    const main = $('#main');
    if (!main) return;
    const hero = $('.hero', main);
    if (hero && !hero.dataset.web) {
      hero.dataset.web = '1';
      hero.classList.add('w-hero');
      const stage = stageHost('home');
        hero.prepend(stage);
      const h = $('h1', hero);
      if (h) {
        h.innerHTML = 'Make every practice session <span class="w-word">count</span>.';
        if (!homeSettled) { homeSettled = true; settleOnce($('.w-word', h)); }
      }
    }
    const ch = $('.course-hero', main);
    if (ch && !ch.dataset.web) {
      ch.dataset.web = '1';
      const title0 = ($('h1', ch) || ch).textContent;
      const ex = examOf(title0) || lastExam;
      if (ex) lastExam = ex;
      ch.classList.add('w-hero');
      const stage = stageHost(PRESET[ex] || 'home');
        ch.prepend(stage);
      const h = $('h1', ch);
      if (h && LINES[ex]) {
        const title = h.textContent.trim();
        movingHead(h, `${title} practice for`, LINES[ex]);
      }
    }
  }

  /* ---------- empty screens: a 3D object instead of a drawn icon ---------- */
  const STILL = { review: 'die', results: 'die', notebook: 'notebook', progress: 'stopwatch' };
  function spots() {
    doc.querySelectorAll('#main .tq-empty-art:not(.w-still)').forEach((art) => {
      art.classList.add('w-still');
      const img = doc.createElement('img');
      img.alt = '';
      img.width = 160; img.height = 160;
      img.dataset.spec = STILL[app('page')] || 'die';
      art.appendChild(img);
    });
    if (!stageApi()) { if (doc.querySelector('#main .w-still img:not([src])')) loadStage(); return; }
    doc.querySelectorAll('#main .w-still img:not([src])').forEach((img) => {
      stageApi().still(img.dataset.spec).then((url) => { if (url) { img.src = url; img.closest('.w-still').classList.add('is-drawn'); } });
    });
  }
  doc.addEventListener('testriq-stage-ready', () => spots());

  /* ---------- inside a test ----------
     The start card of a full test shows the skill's object turning in 3D; quizzes keep a small 3D still of
     it afloat beside the exam tag; each new question turns in like a card; an answer pops or shakes; and
     the results open with the band die tumbling in to land on the score while the number counts up. */
  const SKILL_OBJ = [[/listening/i, 'headphones'], [/reading/i, 'book'], [/writing/i, 'pencil'], [/speaking/i, 'mic'], [/math/i, 'triangle'], [/english/i, 'book'], [/grammar|vocabulary/i, 'notebook'], [/overall|mock/i, 'stopwatch']];
  const objFor = (text) => (SKILL_OBJ.find(([re]) => re.test(text || '')) || [0, 'die'])[1];
  const calm = () => reduced || motion.paused || doc.documentElement.classList.contains('rm');
  let lastQuestion = '';
  let turnTimer = 0;
  function turn(body) {
    if (calm()) return;
    body.classList.remove('w-turn');
    void body.offsetWidth;
    body.classList.add('w-turn');
    clearTimeout(turnTimer);
    turnTimer = setTimeout(() => body.classList.remove('w-turn'), 900);
  }
  function countUp(el) {
    if (!el || el.dataset.counted) return;
    el.dataset.counted = '1';
    const text = el.textContent.trim();
    el.dataset.final = text;
    const m = /^(\d+(?:\.\d+)?)(.*)$/.exec(text);
    if (!m || calm()) return;
    const to = parseFloat(m[1]), places = (m[1].split('.')[1] || '').length, rest = m[2];
    const t0 = performance.now(), dur = 1100;
    const step = (now) => {
      const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      el.textContent = (to * e).toFixed(places) + rest;
      if (p < 1 && el.isConnected) requestAnimationFrame(step);
      else el.textContent = text;
    };
    requestAnimationFrame(step);
  }
  function scoreDie(body) {
    const band = $('.band-tile strong', body) || $('.esttile strong', body);
    const plain = $('.resultScore', body);
    const el = band || plain;
    const value = el ? (el.dataset.final || el.textContent).trim() : '';
    let host = $('.w-die', body);
    if (!el || !/\d/.test(value)) { if (host) host.remove(); return; }
    if (host && host.dataset.value === value) return;
    if (host) host.remove();
    host = doc.createElement('div');
    host.className = 'w-die';
    host.dataset.value = value;
    host.setAttribute('aria-hidden', 'true');
    const banner = band && band.closest('.report-banner');
    if (banner) banner.insertBefore(host, band.closest('.band-tile'));
    else { const head = $('.scorehead', body); if (!head) return; head.appendChild(host); }
    countUp(el);
    if (band && plain && band !== plain) countUp(plain);
    turn(body);
    if (!stageApi()) { loadStage(); return; }
    stageApi().die(host, value, { sub: band ? 'band' : 'score' });
  }
  function startCard(body) {
    const intro = $('.secintro', body);
    if (!intro || $('.w-spin', intro)) return;
    const host = doc.createElement('div');
    host.className = 'w-spin';
    host.setAttribute('aria-hidden', 'true');
    host.dataset.spec = objFor(($('.pill', intro) || intro).textContent);
    intro.prepend(host);
    if (!stageApi()) { loadStage(); return; }
    stageApi().spin(host, host.dataset.spec);
  }
  function floater(body) {
    const top = $('.testtop', body);
    if (!top || $('.w-float', top) || !$('.qhead, .writeprompt', body)) return;
    const img = doc.createElement('img');
    img.className = 'w-float';
    img.alt = '';
    img.width = img.height = 56;
    img.dataset.spec = objFor(($('.pill', top) || top).textContent);
    const pill = $('.pill', top);
    if (pill) pill.after(img); else top.prepend(img);
    if (!stageApi()) { loadStage(); return; }
    stageApi().still(img.dataset.spec).then((url) => { if (url && img.isConnected) { img.src = url; img.classList.add('is-drawn'); } });
  }
  function inTest() {
    const body = $('#modalBody');
    if (!body || !$('#practice[open]')) { lastQuestion = ''; return; }
    startCard(body);
    floater(body);
    scoreDie(body);
    const q = /Question\s+(\d+)\s+of\s+(\d+)/.exec(($('.qhead', body) || {}).textContent || '');
    const key = q ? (($('#dialogTitle') || {}).textContent || '') + '#' + q[1] : '';
    if (key && key !== lastQuestion) { if (lastQuestion) turn(body); lastQuestion = key; }
  }
  let testFrame = 0;
  const inTestSoon = () => { if (!testFrame) testFrame = requestAnimationFrame(() => { testFrame = 0; inTest(); }); };
  doc.addEventListener('testriq-stage-ready', inTestSoon);
  let answeredTimer = 0;
  doc.addEventListener('click', (e) => {
    const body = $('#modalBody');
    if (!body || calm() || !e.target.closest('#modalBody .option')) return;
    body.classList.add('w-answered');
    clearTimeout(answeredTimer);
    answeredTimer = setTimeout(() => body.classList.remove('w-answered'), 700);
  });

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
    const tries = { n: 0 };
    const attempt = () => {
      deepTimer = 0;
      const wl = $('#welcome'), splash = $('#splash');
      const blocked = (wl && !wl.hidden) || (splash && !splash.classList.contains('out') && getComputedStyle(splash).display !== 'none' && getComputedStyle(splash).visibility !== 'hidden');
      const openCourse = app('openCourse');
      if (blocked || !openCourse || !$('#main').children.length) {
        if (++tries.n < 150) deepTimer = setTimeout(attempt, 200);
        return;
      }
      try { sessionStorage.removeItem(OPEN_KEY); } catch (e) { /* private mode */ }
      follow(want.split('/').filter(Boolean));
    };
    attempt();
  }
  function follow(parts) {
    const pagesByName = { home: 'home', courses: 'courses', tests: 'tests', library: 'tests', results: 'review', notebook: 'notebook', settings: 'settings', profile: 'profile' };
    const navigate = app('navigate');
    if (parts.length === 1 && pagesByName[parts[0]] && navigate) { navigate(pagesByName[parts[0]]); return; }
    const ex = (parts[0] || '').toUpperCase();
    const openCourse = app('openCourse'), start = app('start');
    if (!['IELTS', 'SAT', 'PTE'].includes(ex) || !openCourse) return;
    openCourse(ex);
    const rest = parts.slice(1);
    const first = rest[rest.length - 1] === 'first' ? rest.pop() : null;
    const press = (attr, key) => { const b = key && $(`#main [${attr}="${CSS.escape(key)}"]`); if (b) b.click(); return !!b; };
    press('data-mod', rest[0]);
    press('data-folder', rest[1]);
    if (first && start) {
      const b = $('#main .classlist [data-start]') || $('#main [data-start]');
      if (b) start(b.dataset.start);
    }
  }

  /* ---------- keep it all in step with the app's renders ---------- */
  ready(() => {
    doc.documentElement.classList.add('tq-web-ready');
    trackExam();
    header();
    welcome();
    pages();
    spots();
    sentenceCase(doc.body);
    const main = $('#main');
    if (main) new MutationObserver(() => { header(); pages(); spots(); sentenceCase(main); placeStage(); }).observe(main, { childList: true });
    const dlg = $('#practice');
    if (dlg) new MutationObserver(() => { if (stageApi()) stageApi().sync(); inTestSoon(); }).observe(dlg, { attributes: true, attributeFilter: ['open'] });
    const mb = $('#modalBody');
    if (mb) new MutationObserver(inTestSoon).observe(mb, { childList: true, subtree: true });
    const card = $('#wlCard');
    if (card) new MutationObserver(() => sentenceCase(card)).observe(card, { childList: true, subtree: true });
    placeStage();
    runDeepLink();
  });
})();
