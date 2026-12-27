/* 毛概刷题 · 简洁版交互 */
(function () {
  'use strict';

  const DATA = window.QUIZ_DATA || { units: [] };
  const UNITS = DATA.units || [];
  const UNIT_BY_ID = Object.fromEntries(UNITS.map((u) => [u.id, u]));
  const QINDEX = Object.create(null);
  let TOTAL = 0;
  for (const unit of UNITS) {
    for (const q of unit.questions) {
      q.unitId = unit.id;
      QINDEX[q.id] = { q, unit };
      TOTAL++;
    }
  }

  const STORAGE_KEY = 'xinghuo-quiz-v2';
  const TYPE_LABEL = { single: '单选题', multi: '多选题', judge: '判断题' };
  const LETTERS = 'ABCD';
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const defaultState = () => ({ version: 2, unitStats: {}, questionStats: {}, wrongBook: {} });
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const s = Object.assign(defaultState(), JSON.parse(raw));
      if (!s.unitStats || typeof s.unitStats !== 'object') s.unitStats = {};
      if (!s.questionStats || typeof s.questionStats !== 'object') s.questionStats = {};
      if (!s.wrongBook || typeof s.wrongBook !== 'object') s.wrongBook = {};
      return s;
    } catch (err) { return defaultState(); }
  }
  let state = loadState();
  function saveState() { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (err) {} }

  let currentView = 'home';
  let session = null;
  let lastResult = null;
  let pendingSetup = null;
  let wrongFilterUnit = 'all';
  let toastTimer = null;

  // ---------- helpers ----------
  const pad2 = (n) => String(n).padStart(2, '0');
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function stemHtml(stem) {
    return esc(stem).replace(/（ ）([。？：，；、]?)/g, (m, p) => `<span class="blank-unit"><span class="blank" aria-hidden="true"></span>${p}</span>`);
  }
  function answerLetters(q) { return q.type === 'judge' ? ((q.answer === '对' || q.answer === 'A') ? 'A' : 'B') : String(q.answer || ''); }
  function sortLetters(s) { return String(s || '').split('').sort().join(''); }
  function isCorrect(q, picked) { return !!picked && sortLetters(picked) === sortLetters(answerLetters(q)); }
  function formatAnswer(q) { return q.type === 'judge' ? (answerLetters(q) === 'A' ? '对' : '错') : answerLetters(q).split('').join('、'); }
  function pickedDisplay(q, picked) { if (!picked) return '未作答'; return q.type === 'judge' ? (picked === 'A' ? '对' : '错') : picked.split('').join('、'); }
  function countTypes(unit) { const c = { single: 0, multi: 0, judge: 0 }; for (const q of unit.questions) c[q.type]++; return c; }
  function shuffle(arr) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  function fmtDuration(sec) { const s = Math.max(0, Math.round(sec)); const m = Math.floor(s / 60); const r = s % 60; return m ? `${m} 分 ${r} 秒` : `${r} 秒`; }
  function fmtWhen(ts) { if (!ts) return '—'; const d = new Date(ts); return `${d.getMonth() + 1} 月 ${d.getDate()} 日 ${pad2(d.getHours())}:${pad2(d.getMinutes())}`; }
  function toast(msg) { const el = $('#toast'); el.textContent = msg; el.classList.add('is-show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('is-show'), 2200); }
  function noteHtml(q) { return q.note ? `<div class="note-box"><strong>说明：</strong>${esc(q.note)}</div>` : ''; }
  function explainHtml(q) { return q.explain ? `<div class="explain-box"><strong>解析：</strong>${esc(q.explain)}</div>` : ''; }

  // ---------- navigation ----------
  function renderNavCounts() {
    const n = Object.keys(state.wrongBook).filter((id) => QINDEX[id]).length;
    $('#navWrongCount').textContent = String(n);
    const btn = $('#btnRedoWrong');
    if (btn) btn.disabled = n === 0;
    const c = $('#wrongTodoCount');
    if (c) c.textContent = String(n);
  }
  function showView(name) {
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
    window.scrollTo(0, 0);
  }

  // ---------- home ----------
  function renderHome() {
    $('#heroTotal').textContent = String(TOTAL);
    $('#statTotal').textContent = String(TOTAL);
    let seen = 0;
    for (const id in state.questionStats) if (state.questionStats[id] && state.questionStats[id].seen > 0 && QINDEX[id]) seen++;
    const us = Object.values(state.unitStats);
    const answered = us.reduce((n, s) => n + (s.answered || 0), 0);
    const correct = us.reduce((n, s) => n + (s.correct || 0), 0);
    $('#statSeen').textContent = String(seen);
    $('#statAcc').textContent = answered ? Math.round((correct / answered) * 100) + '%' : '—';
    $('#statWrong').textContent = String(Object.keys(state.wrongBook).filter((id) => QINDEX[id]).length);
    $('#unitGrid').innerHTML = UNITS.map(unitCardHtml).join('');
  }
  function unitCardHtml(unit) {
    const total = unit.questions.length;
    const c = countTypes(unit);
    const parts = [];
    if (c.single) parts.push(`单选 ${c.single}`);
    if (c.multi) parts.push(`多选 ${c.multi}`);
    if (c.judge) parts.push(`判断 ${c.judge}`);
    let seen = 0;
    for (const q of unit.questions) { const s = state.questionStats[q.id]; if (s && s.seen > 0) seen++; }
    const st = state.unitStats[unit.id] || { answered: 0, correct: 0 };
    const accText = st.answered ? ` · 正确率 ${Math.round((st.correct / st.answered) * 100)}%` : '';
    return `<button class="unit-card" type="button" data-unit="${esc(unit.id)}">
      <span class="unit-top"><span class="unit-no">${esc(unit.no)}</span><span class="unit-total">${total} 题</span></span>
      <span class="unit-title">${esc(unit.title)}</span>
      <span class="unit-types">${esc(parts.join(' · '))}</span>
      <span class="unit-foot"><span class="unit-seen">已练 ${seen} / ${total}${accText}</span><span class="unit-go">开始练习 →</span></span>
    </button>`;
  }

  // ---------- setup ----------
  function openSetup(unitId) {
    const unit = UNIT_BY_ID[unitId];
    if (!unit) return;
    pendingSetup = { unitId, count: '10', mode: 'practice' };
    renderSetup();
    $('#setupModal').classList.remove('hidden');
    document.body.classList.add('modal-open');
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
    const total = unit.questions.length;
    const c = countTypes(unit);
    $('#setupNo').textContent = unit.no === '专项' ? '判断题专项' : unit.no;
    $('#setupTitle').textContent = unit.title;
    $('#setupDesc').textContent = `共 ${total} 题：单选 ${c.single || 0} · 多选 ${c.multi || 0} · 判断 ${c.judge || 0}`;
    const countOptions = [];
    if (total <= 10) countOptions.push({ value: 'all', label: `全部 ${total} 题` });
    else {
      countOptions.push({ value: '10', label: '10 题' });
      if (total > 20) countOptions.push({ value: '20', label: '20 题' });
      countOptions.push({ value: 'all', label: `全部 ${total} 题` });
    }
    if (!countOptions.some((o) => o.value === pendingSetup.count)) pendingSetup.count = countOptions[0].value;
    $('#setupCount').innerHTML = segHtml(countOptions, pendingSetup.count);
    $('#setupMode').innerHTML = segHtml([{ value: 'practice', label: '练习模式' }, { value: 'exam', label: '测试模式' }], pendingSetup.mode);
    const n = pendingSetup.count === 'all' ? total : Math.min(Number(pendingSetup.count), total);
    const how = pendingSetup.count === 'all' ? `按顺序练习全部 ${total} 题` : `随机抽取 ${n} 题`;
    const mode = pendingSetup.mode === 'practice' ? '答完一题立刻看解析' : '全部答完统一看答案';
    $('#setupHint').textContent = `${how}，${mode}。做错的题会自动记入错题本。`;
  }

  // ---------- quiz ----------
  function startQuiz(opts) {
    if (!opts.questions || !opts.questions.length) { toast('这里暂时没有题目'); return; }
    session = {
      title: opts.title || '练习', questions: opts.questions.slice(), instant: opts.instant !== false,
      source: opts.source || 'unit', again: opts.again || null, index: 0, selected: '', submitted: false,
      answers: new Array(opts.questions.length).fill(null), correct: 0, missed: [], startedAt: Date.now(),
    };
    showView('quiz');
    renderQuiz();
  }
  function startFromSetup(cfg) {
    const unit = UNIT_BY_ID[cfg.unitId];
    if (!unit) return;
    const all = unit.questions.slice();
    const qs = cfg.count === 'all' ? all : shuffle(all).slice(0, Math.min(Number(cfg.count) || 10, all.length));
    startQuiz({ title: `${unit.no} · ${unit.title}`, questions: qs, instant: cfg.mode === 'practice', source: 'unit', again: { type: 'unit', unitId: unit.id, config: Object.assign({}, cfg) } });
  }
  function startWrongRedo() {
    const ids = Object.keys(state.wrongBook).filter((id) => QINDEX[id]);
    if (!ids.length) { toast('错题本还是空的'); return; }
    const qs = shuffle(ids.map((id) => QINDEX[id].q));
    startQuiz({ title: '错题重练', questions: qs, instant: true, source: 'wrong', again: { type: 'wrong' } });
  }
  function currentQ() { return session ? session.questions[session.index] : null; }

  function renderQuiz() {
    if (!session) return;
    const q = currentQ();
    const idx = session.index;
    const total = session.questions.length;
    session.selected = ''; session.submitted = false;
    $('#quizTitle').textContent = session.title;
    $('#quizProgressText').textContent = `${idx + 1} / ${total}`;
    $('#quizProgressFill').style.width = `${((idx + 1) / total) * 100}%`;
    $('#qTypeBadge').textContent = TYPE_LABEL[q.type] || '题目';
    $('#qNumLabel').textContent = `第 ${idx + 1} 题`;
    $('#qStem').innerHTML = stemHtml(q.stem);
    $('#qOptions').innerHTML = q.options.map((opt, i) => `<button class="option" type="button" data-key="${LETTERS[i]}" aria-pressed="false"><span class="option-key" aria-hidden="true">${LETTERS[i]}</span><span class="option-text">${esc(opt)}</span><span class="option-mark" aria-hidden="true"></span></button>`).join('');
    const fb = $('#quizFeedback');
    fb.classList.add('hidden'); fb.className = 'feedback hidden'; fb.innerHTML = '';
    const submit = $('#btnSubmit');
    submit.classList.remove('hidden'); submit.disabled = true; submit.textContent = q.type === 'multi' ? '确认答案（可多选）' : '确认答案';
    $('#btnNext').classList.add('hidden');
    $('#btnNext').textContent = '下一题';
  }
  function updateSelectionUi() {
    if (!session) return;
    $$('#qOptions .option').forEach((btn) => { const on = session.selected.includes(btn.dataset.key); btn.classList.toggle('is-picked', on); btn.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    const q = currentQ();
    const btn = $('#btnSubmit');
    btn.disabled = !session.selected;
    btn.textContent = q.type === 'multi' ? (session.selected ? `确认答案（已选 ${session.selected.length} 项）` : '确认答案（可多选）') : '确认答案';
  }
  function chooseOption(key) {
    if (!session || session.submitted) return;
    const q = currentQ();
    if (!q || !LETTERS.slice(0, q.options.length).includes(key)) return;
    if (q.type === 'multi') {
      let arr = session.selected.split('');
      if (arr.includes(key)) arr = arr.filter((k) => k !== key); else arr.push(key);
      arr.sort(); session.selected = arr.join('');
    } else session.selected = key;
    updateSelectionUi();
  }
  function recordAnswer(q, picked, correct) {
    const us = state.unitStats[q.unitId] || (state.unitStats[q.unitId] = { answered: 0, correct: 0 });
    us.answered++; if (correct) us.correct++;
    const qs = state.questionStats[q.id] || (state.questionStats[q.id] = { seen: 0, right: 0, wrong: 0, last: '' });
    qs.seen++; if (correct) qs.right++; else qs.wrong++;
    qs.last = correct ? 'right' : 'wrong'; qs.unitId = q.unitId;
    if (correct) {
      if (state.wrongBook[q.id]) delete state.wrongBook[q.id]; // 答对即移出错题本
    } else {
      const e = state.wrongBook[q.id] || (state.wrongBook[q.id] = { wrongCount: 0, lastWrongAt: 0, lastPicked: '' });
      e.wrongCount++; e.lastWrongAt = Date.now(); e.lastPicked = picked || '';
    }
  }
  function paintOptionsAfterSubmit(q, picked) {
    const ans = answerLetters(q);
    $$('#qOptions .option').forEach((btn) => {
      const k = btn.dataset.key; btn.disabled = true; btn.classList.add('is-locked');
      const mark = btn.querySelector('.option-mark');
      if (!session.instant) { if (picked.includes(k)) btn.classList.add('is-picked'); return; }
      btn.classList.remove('is-picked');
      if (ans.includes(k)) { btn.classList.add('is-correct'); if (mark) mark.textContent = '✓ 正确答案'; }
      else if (picked.includes(k)) { btn.classList.add('is-wrong'); if (mark) mark.textContent = '✗ 你的答案'; }
      else btn.classList.add('is-faded');
    });
  }
  function showFeedback(q, picked, correct) {
    const fb = $('#quizFeedback');
    fb.className = 'feedback';
    if (!session.instant) {
      fb.classList.add('neutral');
      fb.innerHTML = '<div class="fb-title">已记录答案</div><p>测试模式下先不显示对错，交卷后统一查看。</p>';
    } else if (correct) {
      fb.classList.add('correct');
      fb.innerHTML = `<div class="fb-title">答对了</div><p>正确答案：<span class="good">${esc(formatAnswer(q))}</span></p>${explainHtml(q)}${noteHtml(q)}`;
    } else {
      fb.classList.add('wrong');
      fb.innerHTML = `<div class="fb-title">答错了</div><p>你的答案：<span class="bad">${esc(pickedDisplay(q, picked))}</span>　正确答案：<span class="good">${esc(formatAnswer(q))}</span></p>${explainHtml(q)}${noteHtml(q)}`;
    }
    fb.classList.remove('hidden');
  }
  function submitAnswer() {
    if (!session || session.submitted) return;
    const q = currentQ();
    const picked = session.selected;
    if (!q || !picked) return;
    const correct = isCorrect(q, picked);
    session.submitted = true;
    session.answers[session.index] = { picked, correct };
    if (correct) session.correct++; else session.missed.push(q);
    recordAnswer(q, picked, correct);
    saveState();
    paintOptionsAfterSubmit(q, picked);
    showFeedback(q, picked, correct);
    $('#btnSubmit').classList.add('hidden');
    const next = $('#btnNext');
    next.textContent = session.index === session.questions.length - 1 ? '交卷看结果' : '下一题';
    next.classList.remove('hidden');
  }
  function nextQuestion() {
    if (!session || !session.submitted) return;
    if (session.index >= session.questions.length - 1) { finishQuiz(); return; }
    session.index++;
    renderQuiz();
  }
  function quitQuiz() {
    if (!session) { showView('home'); return; }
    if (!window.confirm('确定退出本轮练习吗？已作答的题目会保留在练习记录里。')) return;
    session = null;
    showView('home');
  }
  function finishQuiz() {
    if (!session) return;
    const total = session.questions.length;
    const correct = session.correct;
    const elapsed = Math.max(1, Math.round((Date.now() - session.startedAt) / 1000));
    const result = { total, correct, pct: total ? Math.round((correct / total) * 100) : 0, elapsed, missed: session.missed.slice(), answers: session.answers.slice(), questions: session.questions.slice(), again: session.again };
    lastResult = result;
    session = null;
    renderResult(result);
    showView('result');
  }

  // ---------- review / result ----------
  function reviewOptionsHtml(q, picked) {
    const ans = answerLetters(q);
    return '<ul class="review-options">' + q.options.map((opt, i) => {
      const k = LETTERS[i];
      let cls = '', mark = '';
      if (ans.includes(k)) { cls = 'correct'; mark = '✓ 正确答案'; }
      else if (picked && picked.includes(k)) { cls = 'wrong'; mark = '✗ ' + (q.type === 'judge' ? '你的答案' : '你选的'); }
      return `<li class="review-opt ${cls}"><span class="k">${k}.</span><span class="txt">${esc(opt)}</span>${mark ? `<span class="mark">${mark}</span>` : ''}</li>`;
    }).join('') + '</ul>';
  }
  function renderResult(result) {
    $('#resultHeadline').textContent = `答对 ${result.correct} / ${result.total}`;
    $('#resultSub').textContent = `正确率 ${result.pct}% · 用时 ${fmtDuration(result.elapsed)}` + (result.missed.length ? ` · ${result.missed.length} 道错题已进入错题本` : '');
    const redo = $('#btnResultRedoWrong');
    if (result.missed.length) { redo.classList.remove('hidden'); redo.disabled = false; redo.textContent = `重练本轮错题（${result.missed.length}）`; } else redo.classList.add('hidden');
    const review = $('#resultReview');
    review.classList.remove('hidden');
    $('#resultPerfect').classList.add('hidden');
    review.innerHTML = `<h3 class="review-title">本轮题目与解析<small>共 ${result.questions.length} 道 · 含每道题的解析</small></h3>` + result.questions.map((q, i) => {
      const a = result.answers[i] || { picked: '', correct: false };
      const ok = !!a.correct;
      const unit = UNIT_BY_ID[q.unitId];
      return `<article class="review-item ${ok ? 'is-right' : 'is-wrong'}">
        <div class="review-top"><span class="unit-pill">${esc(unit.no)}</span><span class="type-pill">${TYPE_LABEL[q.type]}</span><span class="result-badge ${ok ? 'right' : 'wrong'}">${ok ? '✓ 答对' : '✗ 答错'}</span><span class="wrong-index">本轮第 ${i + 1} 题</span></div>
        <h4 class="review-stem">${stemHtml(q.stem)}</h4>
        ${reviewOptionsHtml(q, a.picked || '')}
        <div class="answer-row"><span>你的答案：<b class="${ok ? 'good' : 'bad'}">${esc(a.picked ? pickedDisplay(q, a.picked) : '未作答')}</b></span><span>正确答案：<b class="good">${esc(formatAnswer(q))}</b></span></div>
        ${explainHtml(q)}
        ${noteHtml(q)}
      </article>`;
    }).join('');
  }
  function redoMissed() {
    if (!lastResult || !lastResult.missed.length) return;
    startQuiz({ title: '错题重练', questions: lastResult.missed.slice(), instant: true, source: 'wrong', again: { type: 'wrong' } });
  }
  function againFromResult() {
    if (!lastResult || !lastResult.again) { showView('home'); return; }
    const ag = lastResult.again;
    if (ag.type === 'unit') startFromSetup(ag.config);
    else if (ag.type === 'wrong') startWrongRedo();
    else showView('home');
  }

  // ---------- wrong book ----------
  function wrongEntries() {
    return Object.keys(state.wrongBook).map((id) => { const meta = QINDEX[id]; if (!meta) return null; return { id, e: state.wrongBook[id], q: meta.q, unit: meta.unit }; }).filter(Boolean).sort((a, b) => (b.e.lastWrongAt || 0) - (a.e.lastWrongAt || 0));
  }
  function renderWrongView() {
    const entries = wrongEntries();
    const count = entries.length;
    $('#navWrongCount').textContent = String(count);
    $('#wrongTodoCount').textContent = String(count);
    $('#btnRedoWrong').disabled = count === 0;
    $('#btnClearWrong').disabled = count === 0;
    const sel = $('#wrongUnitFilter');
    const unitCounts = {};
    entries.forEach((x) => { unitCounts[x.unit.id] = (unitCounts[x.unit.id] || 0) + 1; });
    if (wrongFilterUnit !== 'all' && !unitCounts[wrongFilterUnit]) wrongFilterUnit = 'all';
    sel.innerHTML = `<option value="all">全部单元（${count}）</option>` + UNITS.filter((u) => unitCounts[u.id]).map((u) => `<option value="${esc(u.id)}">${esc(u.no)} · ${esc(u.title)}（${unitCounts[u.id]}）</option>`).join('');
    sel.value = wrongFilterUnit;
    const filtered = wrongFilterUnit === 'all' ? entries : entries.filter((x) => x.unit.id === wrongFilterUnit);
    const list = $('#wrongList');
    const empty = $('#wrongEmpty');
    if (!filtered.length) {
      list.innerHTML = '';
      empty.classList.remove('hidden');
      $('#wrongEmptyText').textContent = count === 0 ? '错题本还是空的。去刷几题，错题会自动记在这里。' : '这个单元暂时没有错题。';
      empty.querySelector('.btn').classList.toggle('hidden', count !== 0);
      return;
    }
    empty.classList.add('hidden');
    list.innerHTML = filtered.map(({ e, q, unit }) => `<article class="wrong-card">
      <div class="wrong-top"><span class="unit-pill">${esc(unit.no)}</span><span class="type-pill">${TYPE_LABEL[q.type]}</span><span class="wrong-index">累计错 ${e.wrongCount || 1} 次</span></div>
      <h3 class="wrong-stem">${stemHtml(q.stem)}</h3>
      ${reviewOptionsHtml(q, e.lastPicked || '')}
      <div class="answer-row"><span>上次答案：<b class="bad">${esc(e.lastPicked ? pickedDisplay(q, e.lastPicked) : '未作答')}</b></span><span>正确答案：<b class="good">${esc(formatAnswer(q))}</b></span></div>
      ${explainHtml(q)}
      ${noteHtml(q)}
      <div class="wrong-foot"><span>最近做错：${esc(fmtWhen(e.lastWrongAt))}</span><button class="text-btn" type="button" data-remove-wrong="${esc(q.id)}">移出错题本</button></div>
    </article>`).join('');
  }
  function clearWrongBook() {
    const n = Object.keys(state.wrongBook).length;
    if (!n) { toast('错题本已经是空的'); return; }
    if (!window.confirm(`确定清空错题本里的全部 ${n} 道题吗？`)) return;
    state.wrongBook = {};
    saveState(); renderWrongView(); renderNavCounts();
    toast('错题本已清空');
  }

  // ---------- wire events ----------
  function wire() {
    $('#brandHome').addEventListener('click', () => { if (currentView !== 'quiz') showView('home'); });
    document.addEventListener('click', (e) => {
      const navEl = e.target.closest('[data-nav]');
      if (navEl) { e.preventDefault(); const nav = navEl.dataset.nav; if (nav === 'home' || nav === 'wrong') showView(nav); }
    });
    $('#unitGrid').addEventListener('click', (e) => { const card = e.target.closest('.unit-card'); if (card) openSetup(card.dataset.unit); });
    $('#setupClose').addEventListener('click', closeSetup);
    $('#setupModal').addEventListener('click', (e) => { if (e.target === $('#setupModal')) closeSetup(); });
    ['setupCount', 'setupMode'].forEach((id) => document.getElementById(id).addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn'); if (!btn || !pendingSetup) return;
      if (id === 'setupCount') pendingSetup.count = btn.dataset.value; else pendingSetup.mode = btn.dataset.value;
      renderSetup();
    }));
    $('#setupStart').addEventListener('click', () => { if (!pendingSetup) return; const cfg = Object.assign({}, pendingSetup); closeSetup(); startFromSetup(cfg); });
    $('#qOptions').addEventListener('click', (e) => { const btn = e.target.closest('.option'); if (!btn || btn.disabled) return; chooseOption(btn.dataset.key); });
    $('#btnSubmit').addEventListener('click', submitAnswer);
    $('#btnNext').addEventListener('click', nextQuestion);
    $('#btnQuitQuiz').addEventListener('click', quitQuiz);
    $('#btnResultRedoWrong').addEventListener('click', redoMissed);
    $('#btnResultAgain').addEventListener('click', againFromResult);
    $('#btnResultHome').addEventListener('click', () => showView('home'));
    $('#btnRedoWrong').addEventListener('click', startWrongRedo);
    $('#btnClearWrong').addEventListener('click', clearWrongBook);
    $('#wrongUnitFilter').addEventListener('change', (e) => { wrongFilterUnit = e.target.value; renderWrongView(); });
    $('#wrongList').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-remove-wrong]'); if (!btn) return;
      delete state.wrongBook[btn.dataset.removeWrong]; saveState(); renderWrongView(); renderNavCounts(); toast('已移出错题本');
    });
    document.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (!$('#setupModal').classList.contains('hidden')) { if (e.key === 'Escape') closeSetup(); return; }
      if (currentView !== 'quiz' || !session) return;
      if (e.key === 'Escape') { e.preventDefault(); quitQuiz(); return; }
      if (e.key === 'Enter') { e.preventDefault(); if (!session.submitted) submitAnswer(); else nextQuestion(); return; }
      if (session.submitted) return;
      const k = e.key.toUpperCase();
      const idx = '1234'.indexOf(e.key);
      const letter = LETTERS.includes(k) ? k : (idx >= 0 ? LETTERS[idx] : '');
      if (letter) { const q = currentQ(); if (q && q.options.length > LETTERS.indexOf(letter)) { e.preventDefault(); chooseOption(letter); } }
    });
    window.addEventListener('storage', (e) => {
      if (e.key === STORAGE_KEY) { state = loadState(); renderNavCounts(); if (currentView === 'home') renderHome(); if (currentView === 'wrong') renderWrongView(); }
    });
  }

  function init() {
    if (!TOTAL) { $('#main').innerHTML = '<div class="empty"><p>题库加载失败，请检查 js/questions.js 是否存在。</p></div>'; return; }
    wire();
    renderNavCounts();
    showView('home');
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
