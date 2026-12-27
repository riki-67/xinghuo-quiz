/* =========================================================
   星火刷题 · 交互逻辑
   纯前端单页应用，无外部依赖；所有数据来自 js/questions.js
   ========================================================= */
(function () {
  'use strict';

  const DATA = window.QUIZ_DATA || { units: [] };
  const UNITS = DATA.units || [];
  const UNIT_BY_ID = Object.fromEntries(UNITS.map((u) => [u.id, u]));
  const QINDEX = Object.create(null);

  // Give each question its unit id; build a globally de-duplicated pool for mixed modes.
  const GLOBAL_POOL = [];
  {
    const seenStems = new Set();
    for (const unit of UNITS) {
      for (const q of unit.questions) {
        q.unitId = unit.id;
        QINDEX[q.id] = { q, unit };
        const key = q.type + '|' + q.stem.replace(/[\s，。、；：！？（）()“”‘’"'…—\-]/g, '');
        if (!seenStems.has(key)) {
          seenStems.add(key);
          GLOBAL_POOL.push(q);
        }
      }
    }
  }

  const STORAGE_KEY = 'xinghuo-quiz-v1';
  const DAILY_GOAL = 20;
  const TYPE_LABEL = { single: '单选题', multi: '多选题', judge: '判断题' };
  const LETTERS = 'ABCD';
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const defaultState = () => ({
    version: 1,
    xp: 0,
    streak: 0,
    lastStudyDate: '',
    dailyDate: '',
    dailyCount: 0,
    unitStats: {},
    questionStats: {},
    wrongBook: {},
    history: [],
    settings: { sound: true },
  });

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      const s = Object.assign(defaultState(), parsed);
      s.settings = Object.assign({ sound: true }, parsed.settings || {});
      if (!s.unitStats || typeof s.unitStats !== 'object') s.unitStats = {};
      if (!s.questionStats || typeof s.questionStats !== 'object') s.questionStats = {};
      if (!s.wrongBook || typeof s.wrongBook !== 'object') s.wrongBook = {};
      if (!Array.isArray(s.history)) s.history = [];
      return s;
    } catch (err) {
      return defaultState();
    }
  }

  let state = loadState();
  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (err) { /* storage might be unavailable */ }
  }

  // ---------- date helpers ----------
  const pad2 = (n) => String(n).padStart(2, '0');
  function dateKey(d = new Date()) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
  function dayNumber(key) {
    const [y, m, d] = key.split('-').map(Number);
    return Math.floor(new Date(y, m - 1, d).getTime() / 86400000);
  }
  function daysBetween(fromKey, toKey) { return dayNumber(toKey) - dayNumber(fromKey); }
  function dailyCount() { return state.dailyDate === dateKey() ? (state.dailyCount || 0) : 0; }
  function effectiveStreak() {
    if (!state.lastStudyDate) return 0;
    const diff = daysBetween(state.lastStudyDate, dateKey());
    return diff === 0 || diff === 1 ? (state.streak || 0) : 0;
  }
  function fmtClock(totalSec) {
    const s = Math.max(0, Math.floor(totalSec));
    return `${pad2(Math.floor(s / 60))}:${pad2(s % 60)}`;
  }
  function fmtDuration(totalSec) {
    const s = Math.max(0, Math.round(totalSec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    if (m === 0) return `${r} 秒`;
    return r === 0 ? `${m} 分钟` : `${m} 分 ${r} 秒`;
  }
  function fmtWhen(ts) {
    if (!ts) return '—';
    const d = new Date(ts);
    const today = new Date();
    const sameDay = dateKey(d) === dateKey(today);
    const yest = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    const hm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    if (sameDay) return `今天 ${hm}`;
    if (dateKey(d) === dateKey(yest)) return `昨天 ${hm}`;
    return `${d.getMonth() + 1} 月 ${d.getDate()} 日 ${hm}`;
  }

  // ---------- levels ----------
  const LEVELS = [
    { min: 0, title: '拾火者' },
    { min: 120, title: '点火学徒' },
    { min: 300, title: '追光新手' },
    { min: 560, title: '刷题好手' },
    { min: 900, title: '理论新星' },
    { min: 1350, title: '星火行者' },
    { min: 1900, title: '思辨达人' },
    { min: 2600, title: '通关大师' },
    { min: 3500, title: '燎原之火' },
  ];
  function levelInfo(xp) {
    let i = 0;
    while (i + 1 < LEVELS.length && xp >= LEVELS[i + 1].min) i++;
    const cur = LEVELS[i];
    const next = LEVELS[i + 1] || null;
    const pct = next ? Math.max(0, Math.min(100, ((xp - cur.min) / (next.min - cur.min)) * 100)) : 100;
    return { title: cur.title, next, pct, index: i };
  }

  // ---------- small utilities ----------
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function stemHtml(stem) {
    return esc(stem).replace(/（ ）([。？：，；、]?)/g, (m, p) => `<span class="blank-unit"><span class="blank" aria-hidden="true"></span>${p}</span>`);
  }
  function answerLetters(q) {
    if (q.type === 'judge') return (q.answer === '对' || q.answer === 'A') ? 'A' : 'B';
    return String(q.answer || '');
  }
  function sortLetters(s) { return String(s || '').split('').sort().join(''); }
  function isCorrect(q, picked) { return !!picked && sortLetters(picked) === sortLetters(answerLetters(q)); }
  function formatAnswer(q) {
    const a = answerLetters(q);
    if (q.type === 'judge') return a === 'A' ? '对' : '错';
    return a.split('').join('、');
  }
  function pickedDisplay(q, picked) {
    if (!picked) return '未作答';
    if (q.type === 'judge') return picked === 'A' ? '对' : '错';
    return picked.split('').join('、');
  }
  function optionText(q, i) { return q.options[i] == null ? '' : String(q.options[i]); }
  function countTypes(unit) {
    const c = { single: 0, multi: 0, judge: 0 };
    for (const q of unit.questions) c[q.type] = (c[q.type] || 0) + 1;
    return c;
  }
  function typeTagHtml(type) { return `<span class="type-badge type-${type}">${TYPE_LABEL[type] || type}</span>`; }
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  function hashString(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function seededShuffle(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // ---------- app state beyond persistence ----------
  let currentView = 'home';
  let session = null;
  let lastResult = null;
  let pendingSetup = null;
  let wrongFilter = { status: 'all', unit: 'all' };
  let toastTimer = null;

  // =========================================================
  // Toast, sound, confetti
  // =========================================================
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('is-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('is-show'), 2400);
  }

  let audioCtx = null;
  function beep(freq, dur, type, peak, delay) {
    if (!state.settings.sound) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const t0 = audioCtx.currentTime + (delay || 0);
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(peak || 0.05, t0 + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.03);
    } catch (err) { /* audio is optional */ }
  }
  function soundCorrect() { beep(660, 0.12, 'sine', 0.055, 0); beep(880, 0.18, 'sine', 0.05, 0.085); }
  function soundWrong() { beep(220, 0.15, 'triangle', 0.048, 0); beep(175, 0.22, 'triangle', 0.04, 0.11); }
  function soundFinish() { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => beep(f, 0.26, 'sine', 0.05, i * 0.1)); }

  function fireConfetti() {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const canvas = $('#confettiCanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = window.innerWidth;
    const H = window.innerHeight;
    canvas.width = Math.floor(W * dpr);
    canvas.height = Math.floor(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const colors = ['#c4472f', '#edb347', '#347b5b', '#34617f', '#ffe2a0', '#f27632'];
    const pieces = [];
    for (let i = 0; i < 120; i++) {
      const angle = (-Math.PI / 2) + (Math.random() - 0.5) * Math.PI * 1.25;
      const power = 5 + Math.random() * 9;
      pieces.push({
        x: W / 2 + (Math.random() - 0.5) * 60, y: H * 0.24,
        vx: Math.cos(angle) * power, vy: Math.sin(angle) * power,
        w: 5 + Math.random() * 7, h: 7 + Math.random() * 9,
        rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.35,
        color: colors[Math.floor(Math.random() * colors.length)], shape: Math.random() > 0.72 ? 'circle' : 'rect',
      });
    }
    let raf = 0;
    const start = performance.now();
    function tick(now) {
      const t = (now - start) / 1000;
      ctx.clearRect(0, 0, W, H);
      const alpha = Math.max(0, 1 - Math.max(0, t - 1.7) / 1.1);
      for (const p of pieces) {
        p.vy += 0.27;
        p.vx *= 0.992;
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vr;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        if (p.shape === 'circle') { ctx.beginPath(); ctx.arc(0, 0, p.w / 2, 0, Math.PI * 2); ctx.fill(); }
        else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      if (t < 2.9) raf = requestAnimationFrame(tick);
      else { ctx.clearRect(0, 0, W, H); cancelAnimationFrame(raf); }
    }
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(tick);
  }

  // =========================================================
  // Navigation / views
  // =========================================================
  function showView(name) {
    if (name !== 'quiz' && name !== 'result') {
      const q = $('#view-quiz');
      // leaving quiz by any route should stop an active timer
      if (session && session.timerId) { clearInterval(session.timerId); session.timerId = null; }
    }
    currentView = name;
    $$('.view').forEach((v) => v.classList.add('hidden'));
    const view = $('#view-' + name);
    if (view) view.classList.remove('hidden');
    document.body.classList.toggle('quiz-mode', name === 'quiz' || name === 'result');
    $$('.nav-btn[data-nav]').forEach((b) => {
      const active = b.dataset.nav === name;
      b.classList.toggle('is-active', active);
      if (active) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    renderNavCounts();
    if (name === 'home') renderHome();
    if (name === 'wrong') renderWrongView();
    if (name === 'history') renderHistoryView();
    window.scrollTo(0, 0);
  }

  function renderNavCounts() {
    const todo = Object.values(state.wrongBook).filter((e) => e && !e.mastered).length;
    const el = $('#navWrongCount');
    if (el) { el.textContent = String(todo); el.dataset.zero = todo === 0 ? 'true' : 'false'; }
  }

  function updateSoundButton() {
    const b = $('#soundToggle');
    if (!b) return;
    b.textContent = state.settings.sound ? '🔊' : '🔇';
    b.setAttribute('aria-label', state.settings.sound ? '关闭音效' : '开启音效');
    b.setAttribute('aria-pressed', state.settings.sound ? 'true' : 'false');
    b.title = state.settings.sound ? '音效：开' : '音效：关';
  }

  // =========================================================
  // Home
  // =========================================================
  function renderHome() {
    const totalQuestions = UNITS.reduce((n, u) => n + u.questions.length, 0);
    $('#heroTotal').textContent = String(totalQuestions);

    const st = Object.values(state.unitStats);
    const answered = st.reduce((n, s) => n + (s.answered || 0), 0);
    const correct = st.reduce((n, s) => n + (s.correct || 0), 0);
    const acc = answered ? Math.round((correct / answered) * 100) : null;
    const todo = Object.values(state.wrongBook).filter((e) => e && !e.mastered).length;
    $('#statSolved').textContent = String(answered);
    $('#statAcc').textContent = acc === null ? '—' : acc + '%';
    $('#statStreak').textContent = String(effectiveStreak());
    $('#statWrong').textContent = String(todo);

    const todayCount = dailyCount();
    const goalPct = Math.min(100, (todayCount / DAILY_GOAL) * 100);
    $('#dailyCount').textContent = String(Math.min(todayCount, DAILY_GOAL));
    $('#dailyRing').style.setProperty('--p', goalPct + '%');
    $('#dailyStatus').textContent = todayCount >= DAILY_GOAL
      ? '今日目标达成，明天继续！'
      : todayCount > 0 ? `再刷 ${DAILY_GOAL - todayCount} 题，点亮今日小火苗` : '刷 20 题，点亮小火苗';

    const lvl = levelInfo(state.xp || 0);
    $('#levelName').textContent = lvl.title;
    $('#xpNum').textContent = String(state.xp || 0);
    $('#xpFill').style.width = lvl.pct + '%';

    const speech = $('#mascotSpeech');
    if (speech) {
      if (todayCount >= DAILY_GOAL) speech.textContent = '今日份火苗，满格！';
      else if (effectiveStreak() >= 3) speech.textContent = `连续打卡 ${effectiveStreak()} 天啦，稳住！`;
      else if (answered > 0) speech.textContent = '不错，小火苗正在长高。';
      else speech.textContent = '今天也来点星火？';
    }

    renderUnitGrid();
  }

  function unitCardHtml(unit) {
    const counts = countTypes(unit);
    const total = unit.questions.length;
    const us = state.unitStats[unit.id] || { answered: 0, correct: 0 };
    let seen = 0;
    for (const q of unit.questions) {
      const qs = state.questionStats[q.id];
      if (qs && qs.seen > 0) seen++;
    }
    const pct = total ? Math.round((seen / total) * 100) : 0;
    const acc = us.answered ? Math.round((us.correct / us.answered) * 100) : null;
    const tags = [];
    if (counts.single) tags.push(`单选 ${counts.single}`);
    if (counts.multi) tags.push(`多选 ${counts.multi}`);
    if (counts.judge) tags.push(`判断 ${counts.judge}`);
    if (seen === total) tags.push('<span class="tag is-done">已探完 ✓</span>');
    const kicker = unit.id === 'judge' ? '易混判断专项' : '教材单元';
    const footer = us.answered
      ? `已答 ${us.answered} 题次 · 对 ${us.correct} 次`
      : (total <= 10 ? '点一下，把这一组刷完' : '点一下，先拿 10 题热身');
    return `
      <button class="unit-card" type="button" data-unit="${esc(unit.id)}" style="--h:${Number(unit.hue) || 20}" aria-label="进入${esc(unit.no)} ${esc(unit.title)}">
        <span class="unit-top">
          <span class="unit-no"><span class="num">${esc(unit.no)}</span>${kicker}</span>
          <span class="unit-icon" aria-hidden="true">${esc(unit.icon || '📖')}</span>
        </span>
        <span class="unit-title">${esc(unit.title)}</span>
        <span class="unit-sub">${esc(unit.sub || '')}</span>
        <span class="unit-meta">${tags.map((t) => t.startsWith('<span') ? t : `<span class="tag">${esc(t)}</span>`).join('')}</span>
        <span class="unit-progress">
          <span class="row"><span>已探 ${seen} / ${total}</span><span>${acc === null ? '还没开刷' : '正确率 ' + acc + '%'}</span></span>
          <span class="bar"><span style="width:${pct}%"></span></span>
        </span>
        <span class="unit-foot">
          <span class="unit-acc">${esc(footer)}</span>
          <span class="unit-start">开刷 <svg viewBox="0 0 24 24" aria-hidden="true"><use href="#ic-arrow"></use></svg></span>
        </span>
      </button>`;
  }

  function renderUnitGrid() {
    const grid = $('#unitGrid');
    if (!grid) return;
    grid.innerHTML = UNITS.map(unitCardHtml).join('');
  }

  // =========================================================
  // Setup modal
  // =========================================================
  function openSetup(unitId) {
    const unit = UNIT_BY_ID[unitId];
    if (!unit) return;
    pendingSetup = { unitId, type: 'all', count: '10', order: 'random', mode: 'practice' };
    renderSetup();
    const modal = $('#setupModal');
    modal.classList.remove('hidden');
    document.body.classList.add('modal-open');
    const closeBtn = $('#setupClose');
    if (closeBtn) setTimeout(() => closeBtn.focus(), 30);
  }
  function closeSetup() {
    $('#setupModal').classList.add('hidden');
    document.body.classList.remove('modal-open');
    pendingSetup = null;
  }
  function segHtml(options, current) {
    return options.map((o) => `<button type="button" class="seg-btn${o.value === current ? ' is-active' : ''}" data-value="${esc(o.value)}" aria-pressed="${o.value === current}">${esc(o.label)}</button>`).join('');
  }
  function renderSetup() {
    if (!pendingSetup) return;
    const unit = UNIT_BY_ID[pendingSetup.unitId];
    if (!unit) return;
    const counts = countTypes(unit);
    const total = unit.questions.length;
    $('#setupNo').textContent = unit.id === 'judge' ? '易混判断专项' : unit.no;
    $('#setupTitle').textContent = unit.title;
    $('#setupDesc').textContent = `共 ${total} 题：单选 ${counts.single || 0} · 多选 ${counts.multi || 0} · 判断 ${counts.judge || 0}。挑一个舒服的刷法，随时可以重来。`;

    // type
    const typeOptions = [{ value: 'all', label: `全部 ${total}` }];
    if (counts.single) typeOptions.push({ value: 'single', label: `单选 ${counts.single}` });
    if (counts.multi) typeOptions.push({ value: 'multi', label: `多选 ${counts.multi}` });
    if (counts.judge) typeOptions.push({ value: 'judge', label: `判断 ${counts.judge}` });
    if (!typeOptions.some((o) => o.value === pendingSetup.type)) pendingSetup.type = 'all';
    $('#setupTypeGroup').classList.toggle('hidden', typeOptions.length <= 2);
    $('#setupType').innerHTML = segHtml(typeOptions, pendingSetup.type);
    const pool = unit.questions.filter((q) => pendingSetup.type === 'all' || q.type === pendingSetup.type);
    const poolCount = pool.length;

    // count (valid options depend on pool size)
    const countOptions = [];
    if (poolCount <= 10) countOptions.push({ value: 'all', label: `全部 ${poolCount} 题` });
    else {
      countOptions.push({ value: '10', label: '10 题' });
      if (poolCount > 20) countOptions.push({ value: '20', label: '20 题' });
      countOptions.push({ value: 'all', label: `全部 ${poolCount} 题` });
    }
    if (!countOptions.some((o) => o.value === pendingSetup.count)) pendingSetup.count = countOptions[0].value;
    $('#setupCount').innerHTML = segHtml(countOptions, pendingSetup.count);

    $('#setupOrder').innerHTML = segHtml([{ value: 'random', label: '随机打乱' }, { value: 'seq', label: '按顺序' }], pendingSetup.order);
    $('#setupMode').innerHTML = segHtml([{ value: 'practice', label: '练习 · 即时解析' }, { value: 'exam', label: '测试 · 交卷看分' }], pendingSetup.mode);

    const n = pendingSetup.count === 'all' ? poolCount : Math.min(Number(pendingSetup.count), poolCount);
    const typeLabel = pendingSetup.type === 'all' ? '题' : (TYPE_LABEL[pendingSetup.type] + '题');
    $('#setupHint').textContent = `将从 ${poolCount} 道${typeLabel}中${pendingSetup.order === 'random' ? '随机抽取' : '按顺序选取'} ${n} 题。${pendingSetup.mode === 'practice' ? '答完立刻看解析；' : '全部答完统一对答案；'}错题会自动收进错题本。`;
  }

  function onSetupSegClick(e) {
    const btn = e.target.closest('.seg-btn');
    if (!btn || !pendingSetup) return;
    const seg = btn.parentElement;
    const value = btn.dataset.value;
    if (seg.id === 'setupType') pendingSetup.type = value;
    else if (seg.id === 'setupCount') pendingSetup.count = value;
    else if (seg.id === 'setupOrder') pendingSetup.order = value;
    else if (seg.id === 'setupMode') pendingSetup.mode = value;
    renderSetup();
  }

  // =========================================================
  // Starting a session
  // =========================================================
  function startQuiz(opts) {
    stopSessionTimer();
    if (!opts.questions || !opts.questions.length) { toast('这里暂时没有可以练习的题目'); return; }
    session = {
      title: opts.title || '练习',
      shortLabel: opts.shortLabel || '练习',
      questions: opts.questions.slice(),
      instant: opts.instant !== false,
      source: opts.source || 'unit',
      again: opts.again || null,
      index: 0,
      selected: '',
      submitted: false,
      answers: new Array(opts.questions.length).fill(null),
      streak: 0,
      maxCombo: 0,
      correct: 0,
      xpEarned: 0,
      missed: [],
      startedAt: Date.now(),
      elapsed: 0,
      timerId: null,
    };
    showView('quiz');
    renderQuiz();
    startSessionTimer();
  }
  function stopSessionTimer() {
    if (session && session.timerId) { clearInterval(session.timerId); session.timerId = null; }
  }
  function startSessionTimer() {
    if (!session) return;
    stopSessionTimer();
    $('#quizTimer').textContent = '00:00';
    session.timerId = setInterval(() => {
      if (!session) return;
      const sec = Math.floor((Date.now() - session.startedAt) / 1000);
      const timer = $('#quizTimer');
      if (timer) timer.textContent = fmtClock(sec);
    }, 500);
  }

  function startFromSetup(cfg) {
    const unit = UNIT_BY_ID[cfg.unitId];
    if (!unit) return;
    let pool = unit.questions.filter((q) => cfg.type === 'all' || q.type === cfg.type);
    if (cfg.order === 'random') pool = shuffle(pool);
    const n = cfg.count === 'all' ? pool.length : Math.min(Number(cfg.count) || 10, pool.length);
    const questions = pool.slice(0, n);
    startQuiz({
      title: `${unit.no} · ${unit.title}`,
      shortLabel: unit.no,
      questions,
      instant: cfg.mode === 'practice',
      source: 'unit',
      again: { type: 'unit', unitId: unit.id, config: Object.assign({}, cfg) },
    });
  }

  function startDaily() {
    const rng = mulberry32(hashString('xinghuo-daily-' + dateKey()));
    const questions = seededShuffle(GLOBAL_POOL, rng).slice(0, 10);
    startQuiz({ title: '今日一练', shortLabel: '今日一练', questions, instant: true, source: 'daily', again: { type: 'daily' } });
  }
  function startRandom() {
    const questions = shuffle(GLOBAL_POOL).slice(0, 20);
    startQuiz({ title: '全库随机 20 题', shortLabel: '随机混刷', questions, instant: true, source: 'random', again: { type: 'random' } });
  }
  function startWrongRedo() {
    const entries = Object.keys(state.wrongBook)
      .map((id) => ({ id, e: state.wrongBook[id] }))
      .filter((x) => x.e && !x.e.mastered && QINDEX[x.id]);
    if (!entries.length) { toast('待攻克的错题已经清空，去刷点新题吧～'); return; }
    entries.sort((a, b) => (b.e.lastWrongAt || 0) - (a.e.lastWrongAt || 0));
    const questions = shuffle(entries.map((x) => QINDEX[x.id].q));
    startQuiz({ title: '错题重练', shortLabel: '错题本', questions, instant: true, source: 'wrong', again: { type: 'wrong' } });
  }
  function redoMissed() {
    if (!lastResult || !lastResult.missed.length) return;
    startQuiz({ title: '本轮错题重练', shortLabel: '错题重练', questions: lastResult.missed.slice(), instant: true, source: 'wrong', again: { type: 'wrong' } });
  }
  function againFromResult() {
    if (!lastResult || !lastResult.again) { showView('home'); return; }
    const again = lastResult.again;
    if (again.type === 'unit') startFromSetup(again.config);
    else if (again.type === 'daily') startDaily();
    else if (again.type === 'random') startRandom();
    else if (again.type === 'wrong') startWrongRedo();
    else showView('home');
  }

  // =========================================================
  // Quiz rendering & interaction
  // =========================================================
  function currentQ() { return session ? session.questions[session.index] : null; }

  function renderQuiz() {
    if (!session) return;
    const q = currentQ();
    if (!q) { finishQuiz(); return; }
    const idx = session.index;
    const total = session.questions.length;
    session.selected = '';
    session.submitted = false;

    $('#quizUnitLabel').textContent = session.shortLabel;
    $('#quizTitle').textContent = session.title;
    $('#quizProgressText').textContent = `${idx + 1} / ${total}`;
    $('#quizProgressFill').style.width = `${((idx + 1) / total) * 100}%`;
    $('#quizTimer').textContent = fmtClock(session.elapsed || 0);
    $('#comboNum').textContent = String(session.streak);
    $('#comboBadge').classList.toggle('hidden', session.streak < 2);
    $('#comboBadge').classList.toggle('is-blazing', session.streak >= 5);

    const badge = $('#qTypeBadge');
    badge.textContent = TYPE_LABEL[q.type] || '题目';
    badge.className = `type-badge type-${q.type}`;
    $('#qNumLabel').textContent = `第 ${idx + 1} 题`;
    const wb = state.wrongBook[q.id];
    const flag = $('#qNoteFlag');
    if (wb && !wb.mastered) { flag.textContent = '曾答错 · 这次拿下它'; flag.classList.remove('hidden'); }
    else flag.classList.add('hidden');

    $('#qStem').innerHTML = stemHtml(q.stem);

    $('#qOptions').innerHTML = q.options.map((opt, i) => {
      const k = LETTERS[i];
      return `<button class="option" type="button" data-key="${k}" aria-pressed="false">
        <span class="option-key" aria-hidden="true">${k}</span>
        <span class="option-text">${esc(optionText(q, i))}</span>
        <span class="option-mark" aria-hidden="true"></span>
      </button>`;
    }).join('');

    const fb = $('#quizFeedback');
    fb.classList.add('hidden');
    fb.className = 'quiz-feedback hidden';
    fb.innerHTML = '';
    $('#btnSubmit').classList.remove('hidden');
    $('#btnSubmit').disabled = true;
    $('#btnSubmit').textContent = q.type === 'multi' ? '确认答案（可多选）' : '确认答案';
    $('#btnReveal').classList.toggle('hidden', !session.instant);
    $('#btnReveal').disabled = false;
    $('#btnNext').classList.add('hidden');
    $('#quizCard').classList.remove('is-shaking', 'is-popping');

    // Restore lock state if this question was already answered (only happens if render called again)
    if (session.answers[idx]) {
      session.submitted = true;
      session.selected = session.answers[idx].picked || '';
      finishAnswerUi(q, session.selected, session.answers[idx].correct, 0, session.answers[idx].revealed || false);
    }
  }

  function updateSelectionUi() {
    if (!session) return;
    $$('#qOptions .option').forEach((btn) => {
      const k = btn.dataset.key;
      const on = session.selected.includes(k);
      btn.classList.toggle('is-picked', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    const multi = currentQ() && currentQ().type === 'multi';
    $('#btnSubmit').disabled = !session.selected;
    $('#btnSubmit').textContent = multi
      ? (session.selected ? `确认答案（已选 ${session.selected.length} 项）` : '确认答案（可多选）')
      : '确认答案';
  }

  function chooseOption(key) {
    if (!session || session.submitted) return;
    const q = currentQ();
    if (!q) return;
    if (!LETTERS.slice(0, q.options.length).includes(key)) return;
    if (q.type === 'multi') {
      let arr = session.selected.split('');
      if (arr.includes(key)) arr = arr.filter((k) => k !== key);
      else arr.push(key);
      arr.sort();
      session.selected = arr.join('');
    } else {
      session.selected = key;
    }
    updateSelectionUi();
  }

  function paintOptionsAfterSubmit(q, picked, correct, instant) {
    const ans = answerLetters(q);
    $$('#qOptions .option').forEach((btn) => {
      const k = btn.dataset.key;
      btn.disabled = true;
      btn.classList.add('is-locked');
      const mark = btn.querySelector('.option-mark');
      if (instant) {
        btn.classList.remove('is-picked');
        if (ans.includes(k)) {
          btn.classList.add('is-correct');
          if (mark) mark.textContent = '✓ 正确答案';
        } else if (picked && picked.includes(k)) {
          btn.classList.add('is-wrong');
          if (mark) mark.textContent = '✗ 你的选择';
        } else {
          btn.classList.add('is-faded');
        }
      } else {
        if (picked && picked.includes(k)) btn.classList.add('is-picked');
      }
    });
  }

  function noteHtml(q) {
    return q.note ? `<div class="note-box"><strong>小火笔记：</strong>${esc(q.note)}</div>` : '';
  }

  function showFeedback(q, picked, correct, gain, isReveal) {
    const fb = $('#quizFeedback');
    fb.className = 'quiz-feedback';
    if (!session.instant) {
      fb.classList.add('is-neutral');
      fb.innerHTML = `<div class="fb-head"><span class="fb-icon" aria-hidden="true">✓</span><span class="fb-title">答案已记下</span></div>
        <p class="fb-detail">测试模式下先不剧透。${session.index === session.questions.length - 1 ? '点“交卷看结果”，统一对答案。' : '把这一组做完，交卷时统一看解析。'}</p>`;
      fb.classList.remove('hidden');
      return;
    }
    if (correct) {
      const titles = ['答对了，稳！', '漂亮，这题拿捏了。', '知识点在发光 ✨', '稳稳拿下！', '小火苗为你鼓掌 👏'];
      const title = titles[Math.floor(Math.random() * titles.length)];
      fb.classList.remove('is-wrong', 'is-neutral');
      fb.innerHTML = `<div class="fb-head"><span class="fb-icon" aria-hidden="true">✓</span><span class="fb-title">${title}</span><span class="fb-xp">+${gain} XP</span></div>
        <p class="fb-detail">正确答案：<b class="good">${esc(formatAnswer(q))}</b>${q.type === 'multi' ? '（多选题要全部选对才算对哦）' : ''}</p>${noteHtml(q)}`;
    } else {
      const titles = ['没关系，先收进错题本。', '这一步踩了个小坑，记住它。', '差一点点，看看解析怎么说。', '错题 +1，下次见面就是送分题。'];
      const title = isReveal ? '不会没关系，先看解析。' : titles[Math.floor(Math.random() * titles.length)];
      fb.classList.add('is-wrong');
      fb.innerHTML = `<div class="fb-head"><span class="fb-icon" aria-hidden="true">×</span><span class="fb-title">${title}</span></div>
        <p class="fb-detail">你的答案：<b class="bad">${esc(isReveal ? '未作答' : pickedDisplay(q, picked))}</b>　·　正确答案：<b class="good">${esc(formatAnswer(q))}</b></p>${noteHtml(q) || '<p class="fb-detail">已经记进错题本，可以在首页的“错题本”里重练。</p>'}`;
    }
    fb.classList.remove('hidden');
  }

  function finishAnswerUi(q, picked, correct, gain, isReveal) {
    paintOptionsAfterSubmit(q, picked, correct, session.instant);
    const fb = $('#quizFeedback');
    fb.className = 'quiz-feedback';
    if (!session.instant) {
      showFeedback(q, picked, correct, gain, isReveal);
    } else {
      showFeedback(q, picked, correct, gain, isReveal);
    }
    $('#btnSubmit').classList.add('hidden');
    $('#btnReveal').classList.add('hidden');
    const next = $('#btnNext');
    next.classList.remove('hidden');
    next.innerHTML = (session.index === session.questions.length - 1 ? '交卷看结果' : '下一题') + ' <span class="arrow" aria-hidden="true">→</span>';
    $('#qHint') && ($('#qHint').textContent = '');
  }

  function recordAnswer(q, picked, correct, opts) {
    const today = dateKey();
    if (state.dailyDate !== today) { state.dailyDate = today; state.dailyCount = 0; }
    if (state.lastStudyDate !== today) {
      if (state.lastStudyDate && daysBetween(state.lastStudyDate, today) === 1) state.streak = (state.streak || 0) + 1;
      else state.streak = 1;
      state.lastStudyDate = today;
    }
    state.dailyCount = (state.dailyCount || 0) + 1;

    const us = state.unitStats[q.unitId] || (state.unitStats[q.unitId] = { answered: 0, correct: 0 });
    us.answered++;
    if (correct) us.correct++;

    const qs = state.questionStats[q.id] || (state.questionStats[q.id] = { seen: 0, right: 0, wrong: 0, last: '', unitId: q.unitId });
    qs.seen++;
    if (correct) qs.right = (qs.right || 0) + 1; else qs.wrong = (qs.wrong || 0) + 1;
    qs.last = correct ? 'right' : 'wrong';
    qs.unitId = q.unitId;

    let wb = state.wrongBook[q.id];
    if (!correct) {
      if (!wb) wb = state.wrongBook[q.id] = { wrongCount: 0, correctStreak: 0, mastered: false, lastWrongAt: 0, lastPicked: '' };
      wb.wrongCount = (wb.wrongCount || 0) + 1;
      wb.correctStreak = 0;
      wb.mastered = false;
      wb.lastWrongAt = Date.now();
      wb.lastPicked = picked || '';
      wb.unitId = q.unitId;
      wb.type = q.type;
    } else if (wb) {
      wb.correctStreak = (wb.correctStreak || 0) + 1;
      if (opts.source === 'wrong') wb.mastered = true;
      else if (wb.correctStreak >= 2) wb.mastered = true;
    }
  }

  function submitAnswer(isReveal) {
    if (!session || session.submitted) return;
    const q = currentQ();
    if (!q) return;
    const picked = isReveal ? '' : session.selected;
    if (!isReveal && !picked) return;
    const correct = picked !== '' && isCorrect(q, picked);
    session.submitted = true;
    session.answers[session.index] = { picked, correct, revealed: !!isReveal };

    let gain = 0;
    if (correct) {
      session.correct++;
      session.streak++;
      session.maxCombo = Math.max(session.maxCombo, session.streak);
      gain = 10 + (session.streak >= 3 ? 5 : 0);
      session.xpEarned += gain;
      state.xp = (state.xp || 0) + gain;
    } else {
      session.streak = 0;
      session.missed.push(q);
    }
    recordAnswer(q, picked, correct, { source: session.source });
    saveState();

    $('#comboNum').textContent = String(session.streak);
    $('#comboBadge').classList.toggle('hidden', session.streak < 2);
    $('#comboBadge').classList.toggle('is-blazing', session.streak >= 5);
    $('#quizProgressFill').style.width = `${((session.index + 1) / session.questions.length) * 100}%`;

    finishAnswerUi(q, picked, correct, gain, isReveal);

    if (session.instant) {
      if (correct) { soundCorrect(); $('#quizCard').classList.add('is-popping'); }
      else { soundWrong(); $('#quizCard').classList.add('is-shaking'); }
    } else {
      beep(520, 0.06, 'sine', 0.035, 0);
    }
  }

  function nextQuestion() {
    if (!session || !session.submitted) return;
    if (session.index >= session.questions.length - 1) { finishQuiz(); return; }
    session.index++;
    renderQuiz();
  }

  function quitQuiz() {
    if (!session) { showView('home'); return; }
    const ok = window.confirm('确定退出本轮练习吗？已答的题目会保留在错题本和统计里，但这轮不会记入练习记录。');
    if (!ok) return;
    stopSessionTimer();
    session = null;
    showView('home');
  }

  function finishQuiz() {
    if (!session) return;
    stopSessionTimer();
    const total = session.questions.length;
    const correct = session.correct;
    const elapsed = Math.max(1, Math.round((Date.now() - session.startedAt) / 1000));
    const pct = total ? Math.round((correct / total) * 100) : 0;
    const result = {
      title: session.title, shortLabel: session.shortLabel, total, correct, pct, elapsed,
      maxCombo: session.maxCombo, xpEarned: session.xpEarned, source: session.source,
      instant: session.instant, again: session.again, missed: session.missed.slice(),
      answers: session.answers.slice(), questions: session.questions.slice(),
    };
    lastResult = result;
    state.history.unshift({
      t: Date.now(), title: result.title, shortLabel: result.shortLabel,
      mode: result.instant ? '练习' : '测试', total, correct, pct, duration: elapsed,
      maxCombo: result.maxCombo, xp: result.xpEarned, source: result.source,
    });
    if (state.history.length > 40) state.history.length = 40;
    saveState();
    session = null;
    const elapsedBefore = result.elapsed;
    renderResult(result, elapsedBefore);
    showView('result');
    if (pct >= 60) { soundFinish(); fireConfetti(); }
    else { soundWrong(); }
  }

  // =========================================================
  // Result view
  // =========================================================
  function optionReviewHtml(q, picked, revealCorrect) {
    const ans = answerLetters(q);
    return '<ul class="review-options">' + q.options.map((opt, i) => {
      const k = LETTERS[i];
      let cls = '';
      let mark = '';
      if (revealCorrect) {
        if (ans.includes(k)) {
          cls = 'correct';
          mark = (picked && picked.includes(k)) ? '✓ 你选的' : '✓ 正确答案';
        } else if (picked && picked.includes(k)) {
          cls = 'wrong';
          mark = '✗ 你上次选的';
        }
      }
      return `<li class="review-opt ${cls}"><span class="k">${k}.</span><span class="txt">${esc(optionText(q, i))}</span>${mark ? `<span class="mark">${mark}</span>` : ''}</li>`;
    }).join('') + '</ul>';
  }

  function renderResult(result) {
    const pct = result.pct;
    let headline, sub;
    if (pct === 100) {
      headline = '星火燎原！';
      sub = `这一组 ${result.total} 道题全对，一个坑都没踩。`;
    } else if (pct >= 85) {
      headline = '稳稳进阶！';
      sub = `${result.total} 道题答对 ${result.correct} 道，手感正热。错题已经收进错题本，回头再收拾一遍就稳了。`;
    } else if (pct >= 60) {
      headline = '渐入佳境！';
      sub = `${result.total} 道题答对 ${result.correct} 道。错题已经帮你记好了，重练一遍比什么都管用。`;
    } else {
      headline = '再攒一把火！';
      sub = `${result.total} 道题答对 ${result.correct} 道。别急，先把错题本里的这几道老朋友认熟。`;
    }
    $('#resultHeadline').textContent = headline;
    $('#resultSub').textContent = sub;
    $('#resultTime').textContent = fmtDuration(result.elapsed);
    $('#resultCombo').textContent = String(result.maxCombo);
    $('#resultXp').textContent = `+${result.xpEarned}`;
    $('#resultScore').textContent = String(result.correct);
    $('#resultTotal').textContent = `/${result.total}`;
    $('#resultPct').textContent = `${pct}%`;
    $('#resultRing').style.setProperty('--p', pct + '%');

    const missed = [];
    for (let i = 0; i < result.questions.length; i++) {
      const a = result.answers[i];
      if (!a || !a.correct) missed.push({ i, q: result.questions[i], a: a || { picked: '', corrected: false } });
    }
    const redoBtn = $('#btnResultRedoWrong');
    if (missed.length) {
      redoBtn.classList.remove('hidden');
      redoBtn.disabled = false;
      redoBtn.textContent = `只重练本轮错题（${missed.length}）`;
      $('#resultReview').classList.remove('hidden');
      $('#resultReview').innerHTML = `<h3 class="review-title">本轮错题 <small>${missed.length} 道 · 已自动记进错题本</small></h3>` + missed.map(({ i, q, a }) => {
        const unit = UNIT_BY_ID[q.unitId];
        return `<article class="review-item is-wrong" style="--h:${Number(unit.hue) || 20}">
          <div class="review-top">
            <span class="unit-pill">${esc(unit.no)}</span>
            ${typeTagHtml(q.type)}
            <span class="review-index">本轮第 ${i + 1} 题</span>
          </div>
          <h4 class="review-stem">${stemHtml(q.stem)}</h4>
          ${optionReviewHtml(q, a.picked || '', true)}
          <div class="answer-row"><span>你的答案：<b class="bad">${esc(a.picked ? pickedDisplay(q, a.picked) : '未作答')}</b></span><span>正确答案：<b class="good">${esc(formatAnswer(q))}</b></span></div>
          ${noteHtml(q)}
        </article>`;
      }).join('');
      $('#resultPerfect').classList.add('hidden');
    } else {
      redoBtn.classList.add('hidden');
      $('#resultReview').classList.add('hidden');
      $('#resultReview').innerHTML = '';
      $('#resultPerfect').classList.remove('hidden');
    }
  }

  // =========================================================
  // Wrong book view
  // =========================================================
  function wrongEntries() {
    return Object.keys(state.wrongBook).map((id) => {
      const e = state.wrongBook[id];
      const meta = QINDEX[id];
      if (!meta || !e) return null;
      return { id, e, q: meta.q, unit: meta.unit };
    }).filter(Boolean).sort((a, b) => ((b.e.lastWrongAt || 0) - (a.e.lastWrongAt || 0)));
  }

  function renderWrongView() {
    const entries = wrongEntries();
    const counts = {
      all: entries.length,
      todo: entries.filter((x) => !x.e.mastered).length,
      mastered: entries.filter((x) => x.e.mastered).length,
    };
    $('#navWrongCount').textContent = String(counts.todo);
    $('#navWrongCount').dataset.zero = counts.todo === 0 ? 'true' : 'false';
    $('#wrongTodoCount').textContent = String(counts.todo);
    $('#wrongAllNum').textContent = String(counts.all);
    $('#wrongTodoNum').textContent = String(counts.todo);
    $('#wrongMasteredNum').textContent = String(counts.mastered);
    $('#btnRedoWrong').disabled = counts.todo === 0;
    $('#btnClearMastered').disabled = counts.mastered === 0;
    $('#btnClearAllWrong').disabled = counts.all === 0;

    $$('#wrongStatusChips .chip').forEach((btn) => {
      const active = btn.dataset.wrongStatus === wrongFilter.status;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    // unit filter options
    const sel = $('#wrongUnitFilter');
    const unitCounts = {};
    entries.forEach((x) => { unitCounts[x.unit.id] = (unitCounts[x.unit.id] || 0) + 1; });
    if (wrongFilter.unit !== 'all' && !unitCounts[wrongFilter.unit]) wrongFilter.unit = 'all';
    sel.innerHTML = `<option value="all">全部单元（${counts.all}）</option>` + UNITS.filter((u) => unitCounts[u.id]).map((u) => `<option value="${esc(u.id)}">${esc(u.no)} · ${esc(u.title)}（${unitCounts[u.id]}）</option>`).join('');
    sel.value = wrongFilter.unit;

    let filtered = entries;
    if (wrongFilter.status === 'todo') filtered = filtered.filter((x) => !x.e.mastered);
    else if (wrongFilter.status === 'mastered') filtered = filtered.filter((x) => x.e.mastered);
    if (wrongFilter.unit !== 'all') filtered = filtered.filter((x) => x.unit.id === wrongFilter.unit);

    const list = $('#wrongList');
    const empty = $('#wrongEmpty');
    if (!filtered.length) {
      list.innerHTML = '';
      empty.classList.remove('hidden');
      if (!entries.length) {
        $('#wrongEmptyTitle').textContent = '错题本还是空的';
        $('#wrongEmptyText').textContent = '去刷几题吧，错题会自动来报到。每道错题都会记住你上次选了什么、正确答案是什么。';
        empty.querySelector('.btn').classList.remove('hidden');
        empty.querySelector('.empty-art').textContent = '📭';
      } else {
        $('#wrongEmptyTitle').textContent = '这个筛选下暂时没有错题';
        $('#wrongEmptyText').textContent = wrongFilter.status === 'todo' ? '待攻克的错题已经清空了，去刷新题吧。' : wrongFilter.status === 'mastered' ? '还没有已掌握的错题。' : '换一个单元或筛选条件看看。';
        empty.querySelector('.btn').classList.toggle('hidden', wrongFilter.unit !== 'all' || wrongFilter.status !== 'todo');
        empty.querySelector('.empty-art').textContent = '🎉';
      }
      return;
    }
    empty.classList.add('hidden');
    list.innerHTML = filtered.map(({ e, q, unit }) => {
      const mastered = !!e.mastered;
      return `<article class="wrong-card${mastered ? ' is-mastered' : ''}" style="--h:${Number(unit.hue) || 20}">
        <div class="wrong-top">
          <span class="unit-pill">${esc(unit.no)}</span>
          ${typeTagHtml(q.type)}
          <span class="wrong-count">累计错 ${e.wrongCount || 1} 次</span>
          ${mastered ? '<span class="mastered-badge">✓ 已掌握</span>' : ''}
        </div>
        <h3 class="wrong-stem">${stemHtml(q.stem)}</h3>
        ${optionReviewHtml(q, e.lastPicked || '', true)}
        <div class="answer-row">
          <span>上次作答：<b class="bad">${esc(e.lastPicked ? pickedDisplay(q, e.lastPicked) : '未作答')}</b></span>
          <span>正确答案：<b class="good">${esc(formatAnswer(q))}</b></span>
        </div>
        ${noteHtml(q)}
        <div class="wrong-foot">
          <span>最近做错：${esc(fmtWhen(e.lastWrongAt))}</span>
          <span>
            <button class="text-btn" type="button" data-redo-one="${esc(q.id)}" style="margin-right:1rem">单独再练一次</button>
            <button class="text-btn" type="button" data-remove-wrong="${esc(q.id)}">移出错题本</button>
          </span>
        </div>
      </article>`;
    }).join('');
  }

  function removeWrong(id) {
    if (!state.wrongBook[id]) return;
    delete state.wrongBook[id];
    saveState();
    renderWrongView();
    renderNavCounts();
    toast('已移出错题本');
  }

  function clearMastered() {
    const ids = Object.keys(state.wrongBook).filter((id) => state.wrongBook[id] && state.wrongBook[id].mastered);
    if (!ids.length) { toast('还没有已掌握的错题'); return; }
    if (!window.confirm(`确定清除 ${ids.length} 道“已掌握”的错题吗？清除后它们的错题记录就不在了。`)) return;
    ids.forEach((id) => delete state.wrongBook[id]);
    saveState();
    renderWrongView();
    renderNavCounts();
    toast(`清掉了 ${ids.length} 道已掌握错题`);
  }
  function clearAllWrong() {
    const n = Object.keys(state.wrongBook).length;
    if (!n) { toast('错题本已经是空的了'); return; }
    if (!window.confirm(`确定清空错题本里的全部 ${n} 道题吗？这个操作无法撤销。`)) return;
    state.wrongBook = {};
    saveState();
    renderWrongView();
    renderNavCounts();
    toast('错题本已清空');
  }

  // =========================================================
  // History view
  // =========================================================
  function renderHistoryView() {
    const st = Object.values(state.unitStats);
    const answered = st.reduce((n, s) => n + (s.answered || 0), 0);
    const correct = st.reduce((n, s) => n + (s.correct || 0), 0);
    const acc = answered ? Math.round((correct / answered) * 100) : 0;
    const maxCombo = state.history.reduce((n, h) => Math.max(n, h.maxCombo || 0), 0);
    const metrics = [
      { value: String(answered), label: '累计刷题 · 题次' },
      { value: answered ? acc + '%' : '—', label: '总正确率' },
      { value: String(state.history.length), label: '完成练习组数' },
      { value: String(maxCombo), label: '单组最高连对' },
    ];
    $('#historyMetrics').innerHTML = metrics.map((m) => `<div class="metric"><strong>${esc(m.value)}</strong><span>${esc(m.label)}</span></div>`).join('');
    const list = $('#historyList');
    const empty = $('#historyEmpty');
    $('#btnClearHistory').disabled = state.history.length === 0;
    if (!state.history.length) {
      list.innerHTML = '';
      empty.classList.remove('hidden');
      return;
    }
    empty.classList.add('hidden');
    list.innerHTML = state.history.map((h) => {
      const low = (h.pct || 0) < 60 ? ' class="low"' : '';
      return `<article class="history-item">
        <div class="history-main">
          <span class="history-date">${esc(fmtWhen(h.t))}</span>
          <span class="history-title">${esc(h.title)}</span>
          <span class="history-tags">${esc(h.mode || '练习')} · ${h.total} 题 · ${esc(fmtDuration(h.duration || 0))} · 最高连对 ${h.maxCombo || 0}</span>
        </div>
        <div class="history-score"><strong>${h.correct}</strong><small> / ${h.total}</small><span${low}>${h.pct}%</span></div>
        <div class="bar"><span style="width:${h.pct}%"></span></div>
      </article>`;
    }).join('');
  }
  function clearHistory() {
    if (!state.history.length) { toast('还没有练习记录'); return; }
    if (!window.confirm('确定清空全部练习记录吗？累计统计和错题本不会受影响。')) return;
    state.history = [];
    saveState();
    renderHistoryView();
    toast('练习记录已清空');
  }

  // =========================================================
  // Event wiring
  // =========================================================
  function wire() {
    $('#brandHome').addEventListener('click', () => {
      if (currentView === 'quiz' && session) return;
      showView('home');
    });
    $('#soundToggle').addEventListener('click', () => {
      state.settings.sound = !state.settings.sound;
      saveState();
      updateSoundButton();
      if (state.settings.sound) soundCorrect();
    });

    // nav buttons and empty-state buttons
    document.addEventListener('click', (e) => {
      const navEl = e.target.closest('[data-nav]');
      if (navEl) {
        e.preventDefault();
        const nav = navEl.dataset.nav;
        if (['home', 'wrong', 'history'].includes(nav)) showView(nav);
        return;
      }
    });

    $('#btnDaily').addEventListener('click', startDaily);
    $('#btnRandom').addEventListener('click', startRandom);

    $('#unitGrid').addEventListener('click', (e) => {
      const card = e.target.closest('.unit-card');
      if (card && card.dataset.unit) openSetup(card.dataset.unit);
    });

    // setup modal
    $('#setupClose').addEventListener('click', closeSetup);
    $('#setupModal').addEventListener('click', (e) => { if (e.target === $('#setupModal')) closeSetup(); });
    ['setupType', 'setupCount', 'setupOrder', 'setupMode'].forEach((id) => {
      const el = document.getElementById(id);
      el.addEventListener('click', onSetupSegClick);
    });
    $('#setupStart').addEventListener('click', () => {
      if (!pendingSetup) return;
      const cfg = Object.assign({}, pendingSetup);
      closeSetup();
      startFromSetup(cfg);
    });

    // quiz
    $('#qOptions').addEventListener('click', (e) => {
      const btn = e.target.closest('.option');
      if (!btn || btn.disabled) return;
      chooseOption(btn.dataset.key);
    });
    $('#btnSubmit').addEventListener('click', () => submitAnswer(false));
    $('#btnReveal').addEventListener('click', () => submitAnswer(true));
    $('#btnNext').addEventListener('click', nextQuestion);
    $('#btnQuitQuiz').addEventListener('click', quitQuiz);

    // result
    $('#btnResultHome0').addEventListener('click', () => showView('home'));
    $('#btnResultHome').addEventListener('click', () => showView('home'));
    $('#btnResultAgain').addEventListener('click', againFromResult);
    $('#btnResultRedoWrong').addEventListener('click', redoMissed);

    // wrong book
    $('#btnRedoWrong').addEventListener('click', startWrongRedo);
    $('#btnClearMastered').addEventListener('click', clearMastered);
    $('#btnClearAllWrong').addEventListener('click', clearAllWrong);
    $('#wrongStatusChips').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-wrong-status]');
      if (!btn) return;
      wrongFilter.status = btn.dataset.wrongStatus;
      renderWrongView();
    });
    $('#wrongUnitFilter').addEventListener('change', (e) => {
      wrongFilter.unit = e.target.value;
      renderWrongView();
    });
    $('#wrongList').addEventListener('click', (e) => {
      const rm = e.target.closest('[data-remove-wrong]');
      if (rm) { removeWrong(rm.dataset.removeWrong); return; }
      const one = e.target.closest('[data-redo-one]');
      if (one) {
        const meta = QINDEX[one.dataset.redoOne];
        if (meta) startQuiz({ title: '错题单练', shortLabel: '错题本', questions: [meta.q], instant: true, source: 'wrong', again: { type: 'wrong' } });
      }
    });

    // history
    $('#btnClearHistory').addEventListener('click', clearHistory);

    // keyboard
    document.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (currentView === 'quiz' && session) {
        if (e.key === 'Escape') { e.preventDefault(); quitQuiz(); return; }
        if (e.key === 'Enter') {
          e.preventDefault();
          if (!session.submitted) submitAnswer(false); else nextQuestion();
          return;
        }
        const key = e.key.toUpperCase();
        const idx = '1234'.indexOf(e.key);
        const letter = LETTERS.includes(key) ? key : (idx >= 0 ? LETTERS[idx] : '');
        if (letter && !session.submitted) {
          const q = currentQ();
          if (q && q.options.length > LETTERS.indexOf(letter)) { e.preventDefault(); chooseOption(letter); }
        }
        return;
      }
      if (currentView === 'home' && e.key === 'Escape' && pendingSetup) closeSetup();
      if (e.key === 'Escape' && !$('#setupModal').classList.contains('hidden')) closeSetup();
    });

    // If another tab changes state, reload the persisted state before rendering.
    window.addEventListener('storage', (e) => {
      if (e.key === STORAGE_KEY) {
        state = loadState();
        renderNavCounts();
        if (currentView === 'home') renderHome();
        else if (currentView === 'wrong') renderWrongView();
        else if (currentView === 'history') renderHistoryView();
      }
    });
  }

  // =========================================================
  // Service worker (offline support on GitHub Pages / localhost)
  // =========================================================
  function registerSW() {
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
      });
    }
  }

  // =========================================================
  // Init
  // =========================================================
  function init() {
    if (!UNITS.length) {
      const main = $('#main');
      if (main) main.innerHTML = '<div class="empty-state"><h3>题库加载失败</h3><p>没有找到题目数据，请确认 js/questions.js 与页面在同一个站点里。</p></div>';
      return;
    }
    wire();
    updateSoundButton();
    renderNavCounts();
    showView('home');
    registerSW();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
