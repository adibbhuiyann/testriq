/* Testriq's look, part two: what goes with web/web.css.
   The header's mark and exam switch, labels in sentence case, a short fade between questions, and links
   from the website straight to an exam, a skill or a test (?open=...). Since 1.0.3.5 the app moves when
   something changes (a new screen, an answer, a ticked task) and keeps still otherwise.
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
    return; // 1.0.3.5: no 3D stage in the app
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
      nav.innerHTML = ['IELTS', 'SAT', 'PTE'].map((x) => `<button type="button" data-wexam="${x}" data-exam="${x.toLowerCase()}">${x}</button>`).join('');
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

  const calm = () => reduced || motion.paused || doc.documentElement.classList.contains('rm');

  /* ---------- labels set in capitals in the markup, in sentence case here ---------- */
  const CAPS = [
    [/^WORKSPACE$/, 'Workspace'],
    [/^LIVE · 2 EXAMINERS$/, 'Two live examiners'],
    [/^(\d+) TESTS$/, '$1 tests'],
    [/^TESTRIQ · A SYMETREE learning product$/, 'Testriq, a SYMETREE learning product'],
  ];
  /* "IELTS · Speaking · Part 1" reads as a generated label; commas read like a person wrote it */
  function undot(root) {
    if (!root) return;
    const walk = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (n.nodeValue.indexOf(' \u00b7 ') < 0) continue;
      const p = n.parentNode && n.parentNode.nodeName;
      if (p === 'SCRIPT' || p === 'STYLE' || p === 'TEXTAREA') continue;
      n.nodeValue = n.nodeValue.replace(/ \u00b7 /g, ', ');
    }
  }
  function sentenceCase(root) {
    undot(root);
    const walk = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const t = n.nodeValue.trim();
      if (!t || t.length > 60) continue;
      for (const [re, to] of CAPS) if (re.test(t)) { n.nodeValue = n.nodeValue.replace(t, t.replace(re, to)); break; }
    }
  }

  /* ---------- colour: each exam and each skill keeps one colour everywhere it appears ---------- */
  const EXAM_KEY = (t) => (/IELTS/i.test(t) ? 'ielts' : /\bSAT\b/i.test(t) ? 'sat' : /PTE/i.test(t) ? 'pte' : '');
  const SKILL_KEY = (t) => (/speaking/i.test(t) ? 'speaking' : /writing/i.test(t) && !/reading/i.test(t) ? 'writing' : /listening/i.test(t) ? 'listening'
    : /math/i.test(t) ? 'math' : /reading/i.test(t) ? 'reading' : /grammar|vocab/i.test(t) ? 'words' : /mock|full test|practice test/i.test(t) ? 'mock' : '');
  function paint(root) {
    if (!root) return;
    root.querySelectorAll('.coursecard:not([data-exam])').forEach((c) => { const k = EXAM_KEY(($('h3', c) || c).textContent); if (k) c.dataset.exam = k; });
    root.querySelectorAll('.seccard:not([data-skill]), .foldercard:not([data-skill])').forEach((c) => { const k = SKILL_KEY(($('h3', c) || c).textContent); if (k) c.dataset.skill = k; });
    root.querySelectorAll('.libgroup:not([data-skill])').forEach((c) => { const k = SKILL_KEY(($('.lib-name b', c) || c).textContent); if (k) c.dataset.skill = k; });
    const hero = $('.course-hero', root);
    const main = $('#main');
    if (main) {
      const crumb = ($('.crumbbar .trail', root) || {}).textContent || '';
      const k = EXAM_KEY(hero ? ($('h1', hero) || hero).textContent : crumb);
      if (k) main.dataset.exam = k; else delete main.dataset.exam;
      const sk = hero ? '' : SKILL_KEY(crumb.replace(/^.*?(IELTS|SAT|PTE)[^›·]*/i, ''));
      if (sk) main.dataset.skill = sk; else delete main.dataset.skill;
    }
    root.querySelectorAll('.panel.continue:not([data-exam])').forEach((c) => { const k = EXAM_KEY(c.textContent); if (k) c.dataset.exam = k; });
    root.querySelectorAll('.goal-card:not([data-exam])').forEach((c) => { const k = EXAM_KEY(($('.eyebrow', c) || c).textContent); if (k) c.dataset.exam = k; });
  }
  function paintTest() {
    const dlg = $('#practice');
    if (!dlg) return;
    const t = (($('#dialogTitle') || {}).textContent || '') + ' ' + ((($('#modalBody .testtop .pill') || {}).textContent) || '');
    const sk = SKILL_KEY(t), ex = EXAM_KEY(t);
    if (sk) dlg.dataset.skill = sk; else delete dlg.dataset.skill;
    if (ex) dlg.dataset.exam = ex;
  }

  /* ---------- the welcome screen: the website's hero ---------- */
  function welcome() {
    const wl = $('#welcome');
    if (!wl || wl.dataset.web) return;
    wl.dataset.web = '1';
    deck(wl);
    let wasHidden = wl.hidden;
    new MutationObserver(() => {
      if (wl.hidden) { runDeepLink(); if (!wasHidden && $('#main')) enter($('#main'), true); } else deal();
      wasHidden = wl.hidden;
    }).observe(wl, { attributes: true, attributeFilter: ['hidden', 'class'] });
  }

  /* ---------- the sign-in screen: three exam cards, fanned out in 3D ----------
     They deal in when the screen opens, lean towards the finger or the way the phone is tilted, and a
     tap brings the next card to the front. Plain CSS 3D; still for anyone who asks for less motion. */
  const DECK = [
    { exam: 'pte', html: '<small>PTE Academic</small><div class="w-dc-wave">' + [5, 9, 14, 8, 17, 11, 6, 13, 18, 9, 5, 12, 16, 7, 10, 15, 6, 11].map((h) => `<i style="--h:${h}"></i>`).join('') + '</div><p>Repeat sentence</p><b>79</b><span>overall score</span>' },
    { exam: 'sat', html: '<small>Digital SAT</small><div class="w-dc-q"><p>If 3x + 7 = 22, what is the value of x?</p><ol><li>3</li><li class="on">5</li><li>7</li><li>15</li></ol></div><b>1450</b><span>total score</span>' },
    { exam: 'ielts', get html() { return `<small>IELTS Speaking</small><div class="w-dc-ex">${examinerSymbol('jishad')}<p><em>Zara Ahmed</em>Tell me about the area where you live.</p></div><b>7.5</b><span>band estimate</span>`; } },
  ];
  const examinerSymbol = (id) => { try { return (window.TQ && window.TQ.avatarFor && window.TQ.avatarFor(id)) || ''; } catch (e) { return ''; } };
  /* specks of cyan light drifting up behind the sign-in screen: left %, top %, size px, seconds, delay */
  const GLINTS = [[8, 22, 3, 14, -2], [18, 64, 2, 18, -9], [29, 38, 2, 12, -5], [41, 80, 3, 16, -12], [52, 14, 2, 20, -3], [63, 52, 3, 13, -7],
    [74, 30, 2, 17, -11], [86, 70, 3, 15, -4], [92, 18, 2, 19, -14], [12, 90, 2, 16, -8], [58, 92, 2, 14, -1], [36, 8, 2, 18, -6]];
  let deckEl = null, tiltOn = false;
  function deck(wl) {
    const hero = $('.wl-hero', wl);
    if (!hero || $('.w-deck', wl)) return;
    deckEl = doc.createElement('div');
    deckEl.className = 'w-deck';
    deckEl.setAttribute('aria-hidden', 'true');
    deckEl.innerHTML = `<div class="w-deck-tilt"><div class="w-deck-in">${DECK.map((c, i) => `<div class="w-dc" data-exam="${c.exam}" style="--i:${i}">${c.html}</div>`).join('')}</div></div>`;
    hero.before(deckEl);
    const glints = doc.createElement('div');
    glints.className = 'wl-glints';
    glints.setAttribute('aria-hidden', 'true');
    glints.innerHTML = GLINTS.map(([x, y, sz, d, t]) => `<i style="--x:${x}%;--y:${y}%;--s:${sz}px;--d:${d}s;--t:${t}s"></i>`).join('');
    wl.prepend(glints);
    /* the headline rises word by word; screen readers get it whole */
    const h1 = $('h1', hero);
    if (h1 && !h1.dataset.split) {
      const said = h1.textContent.trim();
      h1.dataset.split = '1';
      h1.setAttribute('aria-label', said);
      h1.innerHTML = said.split(/\s+/).map((w, i) => `<span class="wl-w" style="--w:${i}" aria-hidden="true">${esc(w)}</span>`).join(' ');
    }
    deckEl.addEventListener('click', () => {
      const cards = [...deckEl.querySelectorAll('.w-dc')];
      const front = cards[cards.length - 1];
      front.classList.add('w-dc-out');
      setTimeout(() => {
        front.classList.remove('w-dc-out');
        front.parentNode.prepend(front);
        [...deckEl.querySelectorAll('.w-dc')].forEach((c, i) => c.style.setProperty('--i', i));
      }, calm() ? 0 : 260);
    });
    tilt();
    if (!wl.hidden) deal();
  }
  function deal() {
    const wl = $('#welcome');
    if (!deckEl || calm() || !wl || wl.hidden || wl.classList.contains('out')) return;
    const inner = $('.wl-inner', wl);
    deckEl.classList.remove('is-dealt');
    if (inner) inner.classList.remove('wl-play');
    void deckEl.offsetWidth;
    deckEl.classList.add('is-dealt');
    if (inner) inner.classList.add('wl-play');
    deckEl.querySelectorAll('.w-dc > b').forEach((b) => { delete b.dataset.counted; setTimeout(() => countUp(b), 650); });
  }
  function tilt() {
    if (tiltOn || calm() || !deckEl) return;
    tiltOn = true;
    const box = $('.w-deck-tilt', deckEl);
    let tx = 0, ty = 0, x = 0, y = 0, raf = 0;
    const loop = () => {
      x += (tx - x) * 0.08; y += (ty - y) * 0.08;
      box.style.setProperty('--rx', `${(-y * 10).toFixed(2)}deg`);
      box.style.setProperty('--ry', `${(x * 14).toFixed(2)}deg`);
      raf = Math.abs(tx - x) + Math.abs(ty - y) > 0.002 ? requestAnimationFrame(loop) : 0;
    };
    const aim = (nx, ny) => { tx = Math.max(-1, Math.min(1, nx)); ty = Math.max(-1, Math.min(1, ny)); if (!raf) raf = requestAnimationFrame(loop); };
    const live = () => deckEl.isConnected && !$('#welcome').hidden;
    doc.addEventListener('pointermove', (e) => { if (!live() || e.pointerType === 'touch') return; aim((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1); }, { passive: true });
    deckEl.addEventListener('pointerleave', () => aim(0, 0));
    addEventListener('deviceorientation', (e) => { if (!live() || e.gamma == null) return; aim(e.gamma / 30, (e.beta - 45) / 30); }, { passive: true });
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
    return; // 1.0.3.5: the app's own headings stay as they are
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
    return; // 1.0.3.5: empty screens keep the app's own drawing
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
    let lastQuestion = '';
  let turnTimer = 0;
  function turn(body) {
    if (calm()) return;
    body.classList.remove('w-turn');
    body.querySelectorAll('.option').forEach((o, i) => o.style.setProperty('--j', Math.min(i, 8)));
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
    paintTest();
    const body = $('#modalBody');
    if (!body || !$('#practice[open]')) { lastQuestion = ''; return; }
    const report = $('.report-banner, .scorehead', body);
    if (report && lastQuestion && !report.dataset.cheered) {
      report.dataset.cheered = '1';
      const r = report.getBoundingClientRect();
      setTimeout(() => burst(r.left + r.width / 2, r.top + Math.min(r.height, 160) / 2, 34), 380);
    }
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

  /* ---------- motion around the app ----------
     A new screen comes in block by block and rows one after another; the days left count up; a ticked
     task pops and throws a little confetti. Nothing moves when the device or Settings asks for less motion. */
  function burst(x, y, n = 18) {
    if (calm()) return;
    const fx = doc.createElement('div');
    fx.className = 'w-fx';
    fx.setAttribute('aria-hidden', 'true');
    let html = '';
    for (let k = 0; k < n; k++) {
      const a = (Math.PI * 2 * k) / n + Math.random() * 0.6, sp = 50 + Math.random() * 90;
      html += `<i style="--x:${Math.round(x)}px;--y:${Math.round(y)}px;--dx:${Math.round(Math.cos(a) * sp)}px;--dy:${Math.round(Math.sin(a) * sp - 70)}px;--r:${Math.round(Math.random() * 540 - 270)}deg;--d:${Math.round(800 + Math.random() * 400)}ms"></i>`;
    }
    fx.innerHTML = html;
    doc.body.appendChild(fx);
    setTimeout(() => fx.remove(), 1500);
  }
  const SUN = '<svg class="w-sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.6"/><path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5.3 5.3 7 7M17 17l1.7 1.7M5.3 18.7 7 17M17 7l1.7-1.7"/></svg>';
  const MOON = '<svg class="w-moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M15.5 3.2A8.6 8.6 0 1 0 20.8 15 7 7 0 0 1 15.5 3.2z"/><circle cx="19.5" cy="5" r="1"/><circle cx="21.5" cy="9.5" r="0.7"/></svg>';
  function sky(main) {
    const h = [...main.querySelectorAll('h1, h2, b, strong')].find((el) => el.children.length < 2 && /^good (morning|afternoon|evening|night)/i.test(el.textContent.trim()));
    if (!h || $('.w-greet-sky', h)) return;
    const hr = new Date().getHours();
    const span = doc.createElement('span');
    span.className = 'w-greet-sky';
    span.setAttribute('aria-hidden', 'true');
    span.innerHTML = hr >= 6 && hr < 18 ? SUN : MOON;
    h.prepend(span);
  }
  let lastPage, enterTimer = 0;
  function enter(main, force) {
    sky(main);
    const pg = app('page');
    const changed = force || pg !== lastPage;
    lastPage = pg;
    if (!changed || calm()) return;
    [...main.children].forEach((el, i) => el.style.setProperty('--i', Math.min(i, force ? 8 : 4)));
    if (force) main.querySelectorAll('.examgrid, .secgrid, .grid.stats, .classlist, .xd-list, .libgrid, .testlist').forEach((list) => {
      [...list.children].forEach((el, j) => el.style.setProperty('--j', Math.min(j, 8)));
    });
    main.classList.remove('w-enter', 'w-arrive');
    void main.offsetWidth;
    main.classList.add('w-enter');
    main.classList.toggle('w-arrive', !!force);
    const days = $('.xd-count b', main);
    if (days) countUp(days);
    clearTimeout(enterTimer);
    enterTimer = setTimeout(() => main.classList.remove('w-enter', 'w-arrive'), force ? 1500 : 1250);
  }
  /* ticking a task: the app redraws the card, so the new tick is found again and played */
  doc.addEventListener('click', (e) => {
    const b = e.target.closest('[data-xd-tick]');
    if (!b) return;
    const id = b.dataset.xdTick, was = b.classList.contains('on');
    requestAnimationFrame(() => {
      const now = $(`[data-xd-tick="${CSS.escape(id)}"]`);
      if (!now || was || !now.classList.contains('on')) return;
      now.classList.add('w-just');
      const r = now.getBoundingClientRect();
      const list = now.closest('.xd-list');
      const all = list && ![...list.querySelectorAll('.xd-tick')].some((t) => !t.classList.contains('on'));
      burst(r.left + r.width / 2, r.top + r.height / 2, all ? 40 : 16);
    });
  }, true);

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
  /* the Android app passes links from widgets and reminders ("home", "settings", "test/<id>") */
  window.TQOpenLink = (path) => {
    if (!path) return;
    try { sessionStorage.setItem(OPEN_KEY, String(path)); } catch (e) { return; }
    runDeepLink();
  };
  function follow(parts) {
    if (parts[0] === 'test' && parts[1]) {
      const start = app('start');
      if (start) start(parts.slice(1).join('/'));
      return;
    }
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
    paint($('#main'));
    sentenceCase(doc.body);
    const main = $('#main');
    if (main) { enter(main); new MutationObserver(() => { header(); paint(main); sentenceCase(main); enter(main); }).observe(main, { childList: true }); }
    const dlg = $('#practice');
    if (dlg) new MutationObserver(() => {
      if (stageApi()) stageApi().sync();
      inTestSoon();
      // the dialog lands on its title, so a tap never leaves a focus ring on Back
      const t = $('#dialogTitle');
      if (dlg.open && t) { t.tabIndex = -1; t.focus({ preventScroll: true }); undot(t); }
    }).observe(dlg, { attributes: true, attributeFilter: ['open'] });
    const mb = $('#modalBody');
    let dotFrame = 0;
    const undotSoon = () => { if (!dotFrame) dotFrame = requestAnimationFrame(() => { dotFrame = 0; undot(mb); undot($('#dialogTitle')); }); };
    if (mb) new MutationObserver(() => { inTestSoon(); undotSoon(); }).observe(mb, { childList: true, subtree: true });
    const card = $('#wlCard');
    if (card) new MutationObserver(() => sentenceCase(card)).observe(card, { childList: true, subtree: true });
    placeStage();
    runDeepLink();
  });
})();
