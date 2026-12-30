/* ============================================================================
   TCI 기질·성격 7축 심화 진단 — 참가자 앱 (캐릭터 없음 · 타이포그래피 리포트)
   - 56문항(7축 × 8) 5점 리커트 · 8문항 × 7쪽 · localStorage 자동 저장
   - 결과: 7축 레이더·막대 · 축별 높음/보통/낮음 상세 해설 · 조합 주의 패턴 · 어르신 갈등 3상황 반응 · PNG 카드
   - Firebase: tci_pro_sessions/{세션}/responses/{respId}  (요약 점수만, 원응답 미전송)
   ========================================================================== */
(function () {
  'use strict';
  var FB = 'https://hi-lab-34a5e-default-rtdb.asia-southeast1.firebasedatabase.app';
  var LSP = 'hilab.tci.v1.';
  var TOTAL = 56, PER_PAGE = 8, NPAGES = 7;
  var LV_TXT = { high: '높음', mid: '보통', low: '낮음' };

  var S = {
    ans: [], page: 0, nick: '', group: '', share: true, session: '',
    respId: '', sub: null, submitting: false, scores: null, started: false,
    viewLevel: {}, side: {}
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
  }
  function lsGet(k) { try { var v = localStorage.getItem(LSP + k); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(LSP + k, JSON.stringify(v)); } catch (e) {} }
  function lsDel(k) { try { localStorage.removeItem(LSP + k); } catch (e) {} }
  var toastTimer;
  function toast(msg) {
    var t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }
  function pad2(n) { return ('0' + n).slice(0, 2); }
  function todayCode() { var d = new Date(); return pad2(d.getMonth() + 1) + pad2(d.getDate()) + '-A'; }
  function fmtDate(ts) { var d = new Date(ts); return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
  function scrollTopNow() { try { window.scrollTo({ top: 0, left: 0, behavior: 'instant' }); } catch (e) { window.scrollTo(0, 0); } }

  /* ---------------- 모달 ---------------- */
  function showModal(title, text, buttons) {
    $('mTitle').textContent = title; $('mText').innerHTML = text || '';
    var row = $('mRow'); row.innerHTML = '';
    (buttons || []).forEach(function (b) {
      var el = document.createElement('button'); el.type = 'button'; el.className = 'btn small ' + (b.cls || 'ghost'); el.textContent = b.label;
      el.addEventListener('click', function () { closeModal(); if (b.fn) b.fn(); });
      row.appendChild(el);
    });
    $('modal').classList.add('show');
  }
  function closeModal() { $('modal').classList.remove('show'); }
  $('modal').addEventListener('click', function (e) { if (e.target === $('modal')) closeModal(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && $('modal').classList.contains('show')) closeModal(); });

  function showScreen(name) {
    var map = { start: 'scStart', test: 'scTest', load: 'scLoad', result: 'scResult' };
    ['scStart', 'scTest', 'scLoad', 'scResult'].forEach(function (id) { $(id).classList.toggle('hide', id !== map[name]); });
    scrollTopNow();
  }

  /* ---------------- 문항 구성 (7축 × 8, 축 번갈아) ---------------- */
  var Q = [];
  (function buildQuestions() {
    var t = window.TP;
    for (var k = 0; k < 8; k++) {
      for (var i = 0; i < t.axisOrder.length; i++) {
        var a = t.axisOrder[i], it = t.items[a][k];
        Q.push({ axis: a, idx: k, sign: it.s, text: it.t });
      }
    }
  })();
  function countAns() { var c = 0; for (var i = 0; i < Q.length; i++) if (S.ans[i]) c++; return c; }

  /* ---------------- 시작 ---------------- */
  function initSession() {
    var s = '';
    try { s = new URLSearchParams(location.search).get('s') || ''; } catch (e) {}
    if (!/^[A-Za-z0-9_-]{2,32}$/.test(s)) s = todayCode();
    S.session = s; $('sesCode').textContent = s;
  }
  function readForm() {
    S.nick = ($('nick').value || '').trim().slice(0, 16);
    S.group = ($('grp').value || '').trim().slice(0, 12);
    S.share = !!$('shareChk').checked;
    lsSet('profile', { nick: S.nick, group: S.group, share: S.share });
  }
  ['nick', 'grp', 'shareChk'].forEach(function (id) {
    $(id).addEventListener('change', readForm);
    $(id).addEventListener('input', function () { if (id !== 'shareChk') readForm(); });
  });

  function renderStartState() {
    var prog = lsGet('progress');
    var n = 0;
    if (prog && prog.ans && prog.ans.length === TOTAL) for (var i = 0; i < TOTAL; i++) if (prog.ans[i]) n++;
    if (n > 0 && n < TOTAL) {
      $('resumeBox').classList.remove('hide');
      $('resumeTitle').textContent = '이어서 할 검사가 있어요 (' + n + ' / ' + TOTAL + '문항)';
      $('resumeDesc').textContent = (prog.nick ? prog.nick + ' 님, ' : '') + '지난번에 ' + n + '문항까지 답했어요. 이어서 마저 하시면 돼요.';
    } else $('resumeBox').classList.add('hide');
    var last = lsGet('last');
    if (last && last.ans && last.ans.length === TOTAL) {
      var sc = score(last.ans);
      if (sc) {
        $('lastBox').classList.remove('hide');
        $('lastTitle').textContent = '지난 결과가 있어요 — ' + sc.profileTitle;
        $('lastDesc').textContent = fmtDate(last.ts) + ' 검사 결과를 다시 볼 수 있어요.';
      } else $('lastBox').classList.add('hide');
    } else $('lastBox').classList.add('hide');
  }

  $('startBtn').addEventListener('click', function () {
    readForm();
    if (!S.nick) { $('startErr').textContent = '별명(번호)을 입력해 주세요. 결과 카드에 이 이름이 표시돼요.'; $('nick').focus(); return; }
    $('startErr').textContent = '';
    var prog = lsGet('progress'), n = 0;
    if (prog && prog.ans) for (var i = 0; i < TOTAL; i++) if (prog.ans[i]) n++;
    if (n > 0) {
      showModal('새로 검사할까요?', '이어서 할 답이 <b>' + n + '문항</b> 남아 있어요. 처음부터 새로 시작하면 저장된 답은 지워져요.', [
        { label: '이어서 하기', cls: 'primary', fn: function () { resumeProgress(prog); } },
        { label: '처음부터 새로', cls: 'coral', fn: function () { startFresh(); } },
        { label: '취소', cls: 'ghost', fn: function () {} }
      ]);
    } else startFresh();
  });
  $('resumeBtn').addEventListener('click', function () { var p = lsGet('progress'); if (p) resumeProgress(p); });
  $('discardBtn').addEventListener('click', function () { lsDel('progress'); renderStartState(); startFresh(); });
  $('lastBtn').addEventListener('click', function () {
    var last = lsGet('last'); if (!last) return;
    S.ans = last.ans.slice(); S.nick = last.nick || ''; S.group = last.group || ''; S.respId = last.respId || '';
    S.scores = score(S.ans); initView(); renderResult(); showScreen('result'); updateSubState();
  });

  function startFresh() {
    S.ans = new Array(TOTAL).fill(0); S.page = 0; S.respId = ''; S.sub = null; S.started = true;
    lsDel('progress'); lsDel('last');
    saveProgress(); showScreen('test'); renderPage();
  }
  function resumeProgress(p) {
    S.ans = (p.ans || []).slice(0, TOTAL); while (S.ans.length < TOTAL) S.ans.push(0);
    S.page = Math.min(NPAGES - 1, Math.max(0, p.page || 0));
    S.respId = p.respId || ''; S.sub = null; S.started = true;
    saveProgress(); showScreen('test'); renderPage();
  }
  function saveProgress() {
    if (!S.started) return;
    lsSet('progress', { ans: S.ans, page: S.page, ts: Date.now(), nick: S.nick, group: S.group, share: S.share, respId: S.respId });
  }

  /* ---------------- 검사 화면 ---------------- */
  var LIKERT_LABEL = ['전혀 아니다', '아니다', '보통', '그렇다', '매우 그렇다'];
  function updateProgress() {
    var c = countAns();
    $('progText').textContent = c + ' / ' + TOTAL;
    $('progFill').style.width = Math.round(c / TOTAL * 100) + '%';
  }
  function renderPage() {
    var start = S.page * PER_PAGE, html = '';
    for (var j = 0; j < PER_PAGE; j++) {
      var i = start + j, q = Q[i]; if (!q) break;
      var v = S.ans[i] || 0, btns = '';
      for (var k = 1; k <= 5; k++) {
        btns += '<button type="button" data-i="' + i + '" data-v="' + k + '" class="' + (v === k ? 'on' : '') + '" aria-label="' + k + ' ' + LIKERT_LABEL[k - 1] + '"><b>' + k + '</b><span>' + LIKERT_LABEL[k - 1] + '</span></button>';
      }
      html += '<div class="qcard" id="q' + i + '" data-i="' + i + '">'
        + '<div class="qt"><span class="qn">' + (i + 1) + '</span><span>' + esc(q.text) + '</span></div>'
        + '<div class="likert">' + btns + '</div></div>';
    }
    $('qlist').innerHTML = html;
    $('btnPrev').style.visibility = S.page === 0 ? 'hidden' : 'visible';
    $('btnNext').textContent = S.page === NPAGES - 1 ? '내 결과 보기 →' : '다음 →';
    updateProgress();
  }
  $('qlist').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-v]'); if (!b) return;
    var i = Number(b.getAttribute('data-i')), v = Number(b.getAttribute('data-v'));
    S.ans[i] = v;
    var card = b.closest('.qcard'); card.classList.remove('need');
    var bs = card.querySelectorAll('.likert button');
    for (var k = 0; k < bs.length; k++) bs[k].classList.toggle('on', Number(bs[k].getAttribute('data-v')) === v);
    saveProgress(); updateProgress();
    var nx = -1;
    for (var n = i + 1; n < S.page * PER_PAGE + PER_PAGE && n < TOTAL; n++) { if (!S.ans[n]) { nx = n; break; } }
    if (nx >= 0) setTimeout(function () { var el = $('q' + nx); if (el && el.getBoundingClientRect().top > window.innerHeight - 220) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 140);
  });
  $('btnPrev').addEventListener('click', function () { if (S.page <= 0) return; S.page--; saveProgress(); renderPage(); scrollTopNow(); });
  $('btnNext').addEventListener('click', function () {
    var start = S.page * PER_PAGE, missing = [];
    for (var j = 0; j < PER_PAGE; j++) { var i = start + j; if (i < TOTAL && !S.ans[i]) missing.push(i); }
    if (missing.length) {
      missing.forEach(function (i) { var el = $('q' + i); if (el) el.classList.add('need'); });
      var first = $('q' + missing[0]); if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
      toast('아직 답하지 않은 문항이 ' + missing.length + '개 있어요'); return;
    }
    if (S.page < NPAGES - 1) { S.page++; saveProgress(); renderPage(); scrollTopNow(); }
    else finishTest();
  });

  /* ---------------- 채점 ---------------- */
  function lvlOf(p) { return p >= 67 ? 'high' : (p <= 33 ? 'low' : 'mid'); }
  function score(ans) {
    var t = window.TP, out = { axes: {}, detail: [] };
    for (var i = 0; i < Q.length; i++) { var vv = Number(ans[i]); if (!(vv >= 1 && vv <= 5)) return null; }
    for (var a = 0; a < t.axisOrder.length; a++) {
      var key = t.axisOrder[a], meta = t.axes[key], sum = 0, n = 0;
      for (var qi = 0; qi < Q.length; qi++) {
        var q = Q[qi]; if (q.axis !== key) continue;
        var v = Number(ans[qi]); sum += (q.sign > 0) ? v : (6 - v); n++;
      }
      var pct = clamp(Math.round((sum - n) / (4 * n) * 100), 0, 100);
      var lv = lvlOf(pct);
      var o = { key: key, name: meta.name, en: meta.en, kind: meta.kind, color: meta.color, icon: meta.icon, short: meta.short, pct: pct, level: lv, n: n };
      out.axes[key] = o; out.detail.push(o);
    }
    var t4 = t.temperKeys.slice().sort(function (x, y) { return out.axes[y].pct - out.axes[x].pct; });
    out.primary = t4[0]; out.secondary = t4[1]; out.gap = out.axes[t4[0]].pct - out.axes[t4[1]].pct; out.close = out.gap < 8;
    out.profileTitle = t.axes[out.primary].name + (out.close ? ' · ' + t.axes[out.secondary].name : '') + ' 주도형';
    out.matched = [];
    t.patterns.forEach(function (p) {
      var c = p.cond, ok = true;
      for (var k = 0; k < c.length; k += 3) {
        var val = out.axes[c[k]].pct, op = c[k + 1], lim = c[k + 2];
        if (op === '>=' ? !(val >= lim) : !(val <= lim)) ok = false;
      }
      if (ok) out.matched.push(p.id);
    });
    return out;
  }
  function initView() {
    S.viewLevel = {}; S.side = {};
    window.TP.axisOrder.forEach(function (k) {
      var a = S.scores.axes[k];
      S.viewLevel[k] = a.level;
      S.side[k] = a.pct >= 50 ? 'high' : 'low';
    });
  }
  function finishTest() {
    S.scores = score(S.ans);
    if (!S.scores) { toast('채점에 실패했어요. 답을 다시 확인해 주세요.'); return; }
    if (!S.respId) S.respId = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    S.sub = null; initView();
    lsSet('last', { ans: S.ans.slice(), ts: Date.now(), nick: S.nick, group: S.group, respId: S.respId });
    lsDel('progress'); S.started = false;
    showScreen('load');
    setTimeout(function () {
      S.scores = score(S.ans); initView(); renderResult(); showScreen('result');
      updateSubState(); if (S.share) submitResult();
    }, 850);
  }

  /* ---------------- 레이더 SVG ---------------- */
  function radarSvg(sc) {
    var t = window.TP, keys = t.axisOrder, cx = 210, cy = 180, R = 108;
    function pt(i, pct) {
      var ang = (-90 + i * 360 / keys.length) * Math.PI / 180, r = R * pct / 100;
      return [cx + r * Math.cos(ang), cy + r * Math.sin(ang)];
    }
    var rings = [33, 67, 100].map(function (p) {
      var pts = keys.map(function (_, i) { var q = pt(i, p); return q[0].toFixed(1) + ',' + q[1].toFixed(1); }).join(' ');
      return '<polygon points="' + pts + '" fill="none" stroke="#D9DEE6" stroke-width="1.2" stroke-dasharray="' + (p === 100 ? '0' : '4 4') + '"/>';
    }).join('');
    var spokes = keys.map(function (_, i) { var q = pt(i, 100); return '<line x1="' + cx + '" y1="' + cy + '" x2="' + q[0].toFixed(1) + '" y2="' + q[1].toFixed(1) + '" stroke="#E3E7ED" stroke-width="1"/>'; }).join('');
    var polyPts = keys.map(function (k, i) { var q = pt(i, sc.axes[k].pct); return q[0].toFixed(1) + ',' + q[1].toFixed(1); }).join(' ');
    var dots = '', labels = '';
    keys.forEach(function (k, i) {
      var a = sc.axes[k], q = pt(i, a.pct), lp = pt(i, 132);
      var col = a.kind === 'temper' ? '#D97706' : '#6D28D9';
      dots += '<circle cx="' + q[0].toFixed(1) + '" cy="' + q[1].toFixed(1) + '" r="5.5" fill="' + col + '" stroke="#fff" stroke-width="2"/>';
      var anchor = Math.abs(lp[0] - cx) < 14 ? 'middle' : (lp[0] > cx ? 'start' : 'end');
      labels += '<text x="' + lp[0].toFixed(1) + '" y="' + (lp[1] - 2).toFixed(1) + '" text-anchor="' + anchor + '" font-size="13" font-weight="800" fill="' + (a.kind === 'temper' ? '#7A4103' : '#4C1D95') + '">' + esc(a.name) + '</text>'
        + '<text x="' + lp[0].toFixed(1) + '" y="' + (lp[1] + 13).toFixed(1) + '" text-anchor="' + anchor + '" font-size="12" font-weight="700" fill="#6B7280">' + a.pct + ' · ' + LV_TXT[a.level] + '</text>';
    });
    return '<svg viewBox="0 0 420 360" role="img" aria-label="7축 레이더 차트">'
      + rings + spokes
      + '<polygon points="' + polyPts + '" fill="rgba(15,92,92,.14)" stroke="#0F5C5C" stroke-width="2.4" stroke-linejoin="round"/>'
      + dots + labels + '</svg>';
  }

  /* ---------------- 결과 렌더 ---------------- */
  function renderResult() {
    var sc = S.scores, t = window.TP;
    var prim = sc.axes[sc.primary], sec = sc.axes[sc.secondary];
    $('resWho').innerHTML = '<b>' + esc(S.nick || '익명') + '</b> 님의 TCI 기질·성격 결과' + (S.group ? ' · ' + esc(S.group) : '') + ' · 56문항';
    var html = '';

    /* ① 프로필 */
    html += '<section class="rsec" id="secType"><span class="rlabel">① 내 프로필</span>'
      + '<div class="typehero">'
      + '<div class="th-top"><span class="th-kick">MY TCI PROFILE</span><span class="th-grp">기질 4축 × 성격 3축</span></div>'
      + '<div class="bigprofile">' + esc(sc.profileTitle) + '</div>'
      + '<p class="typesub">가장 두드러진 기질은 <b>' + esc(prim.name) + ' ' + prim.pct + '점(' + LV_TXT[prim.level] + ')</b>' + (sc.close ? ', 뒤이어 <b>' + esc(sec.name) + ' ' + sec.pct + '점(' + LV_TXT[sec.level] + ')</b>이 함께 주도해요.' : '이고, 다음 주축은 <b>' + esc(sec.name) + ' ' + sec.pct + '점(' + LV_TXT[sec.level] + ')</b>이에요.') + ' 기질은 타고난 반응 엔진, 성격은 그 엔진을 다스리는 조절 핸들이에요.</p>'
      + '<div class="typechips">' + t.axisOrder.map(function (k) { var a = sc.axes[k]; return '<span><b>' + k + '</b> ' + esc(a.name) + ' ' + a.pct + ' · ' + LV_TXT[a.level] + '</span>'; }).join('') + '</div>'
      + '</div></section>';

    /* ② 차트 */
    html += '<section class="rsec" id="secChart"><span class="rlabel">② 7축 프로필 차트</span>'
      + '<p class="sec-sub" style="margin-top:8px">0~100점 기준으로 <b>높음(67↑) · 보통(34~66) · 낮음(33↓)</b>으로 읽어요. 주황 점·막대는 타고난 <b>기질 4축</b>, 보라 점·막대(보조 색)는 자라나는 <b>성격 3축</b>이에요.</p>'
      + '<div class="radar-card"><h4>7축 레이더 <small>기질 4축 · 성격 3축</small></h4><div class="radar-wrap">' + radarSvg(sc) + '</div>'
      + '<div class="legend-row"><span class="temper"><i></i>기질 4축 — 반응 엔진</span><span class="char"><i></i>성격 3축 — 조절 핸들</span></div></div>'
      + '<div class="temp-group-title">기질 4축 <small>타고난 반응 엔진 — 자극 · 조심 · 정서 · 끈기</small></div>';
    t.temperKeys.forEach(function (k) { html += trowHtml(k); });
    html += '<div class="temp-group-title ch">성격 3축 <small>자라나는 조절 핸들 — 나를 이끌고, 잇고, 넓히는</small></div>';
    t.charKeys.forEach(function (k) { html += trowHtml(k); });
    html += '</section>';

    /* ③ 축별 상세 해설 */
    html += '<section class="rsec" id="secAxes"><span class="rlabel">③ 축별 높음·보통·낮음 상세 해설</span>'
      + '<p class="sec-sub" style="margin-top:8px">내 결과 수준을 먼저 보여드려요. <b>높음·보통·낮음</b> 버튼을 누르면 각 수준에서 나타나는 특징·함정·조절 팁을 모두 볼 수 있어요.</p>';
    t.axisOrder.forEach(function (k) { html += axcardHtml(k); });
    html += '</section>';

    /* ④ 조합 패턴 */
    html += '<section class="rsec" id="secPat"><span class="rlabel">④ 기질·성격 조합 주의 패턴</span>'
      + '<p class="sec-sub" style="margin-top:8px">높음(67↑)·낮음(33↓) 조합에서 자주 나타나는 패턴 4가지예요. 내 점수에 <b>해당하는 패턴은 진하게 표시</b>돼요.</p>';
    if (!sc.matched.length) html += '<div class="nopat">지금 점수에서는 두드러진 주의 패턴이 없어요. 그래도 미리 알아 두면 좋은 4가지 패턴이에요.</div>';
    html += '<div class="patgrid">';
    t.patterns.forEach(function (p) {
      var on = sc.matched.indexOf(p.id) >= 0;
      html += '<div class="pat' + (on ? ' on' : '') + '" data-pat="' + p.id + '">'
        + '<div class="ph"><div class="ptitle">' + esc(p.title) + '<small>' + esc(p.sub) + '</small></div><span class="pflag">' + (on ? '✔ 나에게 해당' : '해당 없음') + '</span></div>'
        + '<div class="phead">' + esc(p.headline) + '</div>'
        + '<ul>' + p.symptoms.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ul>'
        + '<div class="psig"><b>현장 신호</b> ' + esc(p.signal) + '</div>'
        + '<div class="prx">💡 한 줄 처방 — ' + esc(p.rx) + '</div>'
        + '</div>';
    });
    html += '</div></section>';

    /* ⑤ 상황별 반응 */
    html += '<section class="rsec" id="secSit"><span class="rlabel">⑤ 어르신 갈등 3상황 × TCI 성향별 반응</span>'
      + '<p class="sec-sub" style="margin-top:8px">교안과 <b>똑같은 3개 상황</b>이에요. 7축 각각에 대해 내 점수에 가까운 쪽(높음↑/낮음↓)의 <b>속마음·반응·주의·조절법</b>을 먼저 보여드려요. 버튼으로 반대쪽 반응도 비교해 볼 수 있어요.</p>'
      + '<div id="sitHost"></div></section>';

    /* ⑥ 저장 */
    html += '<section class="rsec" id="secSave"><div class="savecard"><h3>결과 카드 저장 &amp; 다시 보내기</h3>'
      + '<p>캐릭터 그림 없이 프로필·7축 점수·해당 패턴·3상황 한 줄이 담긴 깔끔한 리포트 카드(PNG)로 저장해요.</p>'
      + '<div class="save-row"><button class="btn coral" id="btnPng" type="button">📸 결과 카드 저장 (PNG)</button>'
      + '<button class="btn soft" id="btnResend" type="button">📤 다시 보내기</button>'
      + '<button class="btn ghost" id="btnRestart" type="button">↺ 새로 검사</button></div></div></section>';

    $('resBody').innerHTML = html;
    renderSituations();
  }

  function trowHtml(k) {
    var t = window.TP, a = S.scores.axes[k], meta = t.axes[k];
    var dotCol = a.kind === 'temper' ? meta.color : '#6D28D9';
    var tag = meta.levels[a.level].tag;
    return '<div class="trow2" data-axis="' + k + '">'
      + '<div class="th"><div class="tl"><span class="ti" style="background:' + meta.color + '1f">' + meta.icon + '</span>'
      + '<div><b>' + a.name + ' <span style="font-weight:700;color:var(--mute);font-size:11.5px">' + k + '</span></b><small>' + meta.en + ' · ' + meta.short + '</small></div></div>'
      + '<div class="tr2"><span class="pct">' + a.pct + '</span><span class="lvlbadge ' + a.level + '">' + LV_TXT[a.level] + '</span></div></div>'
      + '<div class="tbar-line"><i style="width:' + a.pct + '%;background:' + dotCol + '"></i><em style="left:33%"></em><em style="left:67%"></em></div>'
      + '<p class="tshort">' + esc(tag) + '</p></div>';
  }

  function axcardHtml(k) {
    var t = window.TP, a = S.scores.axes[k], meta = t.axes[k], lv = S.viewLevel[k] || a.level, lvObj = meta.levels[lv];
    var isCur = lv === a.level;
    var seg = ['high', 'mid', 'low'].map(function (l) {
      return '<button type="button" data-axis="' + k + '" data-level="' + l + '" class="' + (l === lv ? 'on' : '') + '">' + (l === 'high' ? '↑ ' : (l === 'low' ? '↓ ' : '– ')) + LV_TXT[l] + (l === a.level ? ' · 내 결과' : '') + '</button>';
    }).join('');
    return '<div class="axcard" data-axis="' + k + '">'
      + '<div class="axh"><div class="axn"><span class="ti" style="background:' + meta.color + '1f">' + meta.icon + '</span><div><b>' + a.name + ' ' + k + (a.kind === 'temper' ? ' <span class="lvlbadge high" style="background:#FEF1DC;color:#A95505">기질</span>' : ' <span class="lvlbadge" style="background:#F1EAFE;color:#5B21B6">성격</span>') + '</b><small>' + esc(meta.short) + '</small></div></div>'
      + '<div class="axscore"><b>' + a.pct + '</b><span class="lvlbadge ' + a.level + '">' + LV_TXT[a.level] + '</span></div></div>'
      + '<p class="tshort" style="margin-top:7px">' + esc(meta.oneLine) + '</p>'
      + '<div class="level-seg" role="tablist">' + seg + '</div>'
      + '<div class="axbody' + (isCur ? ' cur' : '') + '" style="' + (isCur ? 'border-color:' + meta.color : '') + '">'
      + (isCur ? '' : '<div style="font-size:11px;font-weight:800;color:var(--coral-d);margin-bottom:4px">다른 수준 미리보기 — ' + LV_TXT[lv] + '일 때의 모습이에요</div>')
      + '<div class="btag">' + LV_TXT[lv] + ' · ' + esc(lvObj.tag) + '</div>'
      + '<p class="bsum">' + esc(lvObj.summary) + '</p>'
      + '<ul>' + lvObj.feat.map(function (f) { return '<li>' + esc(f) + '</li>'; }).join('') + '</ul>'
      + '<div class="quad">'
      + '<div class="qitem st"><b>강점</b>' + esc(lvObj.strength) + '</div>'
      + '<div class="qitem hd"><b>어려움</b>' + esc(lvObj.hard) + '</div>'
      + '<div class="qitem tr"><b>어르신 대할 때 함정</b>' + esc(lvObj.trap) + '</div>'
      + '<div class="qitem tp"><b>조절 팁</b>' + esc(lvObj.tip) + '</div>'
      + '</div></div></div>';
  }

  $('resBody').addEventListener('click', function (e) {
    var seg = e.target.closest('.level-seg button');
    if (seg) {
      var k = seg.getAttribute('data-axis'), lv = seg.getAttribute('data-level');
      S.viewLevel[k] = lv;
      var card = seg.closest('.axcard'); var holder = document.createElement('div'); holder.innerHTML = axcardHtml(k);
      card.innerHTML = holder.firstChild.innerHTML; return;
    }
    var st = e.target.closest('.tax .seg button');
    if (st) {
      var ax = st.getAttribute('data-axis'), side = st.getAttribute('data-side');
      S.side[ax] = side;
      Array.prototype.forEach.call($('sitHost').querySelectorAll('.tax[data-axis="' + ax + '"]'), function (card) {
        var sid = card.getAttribute('data-sid');
        card.querySelector('.taxbody').innerHTML = taxBodyHtml(sid, ax, side);
        Array.prototype.forEach.call(card.querySelectorAll('.seg button'), function (b) { b.classList.toggle('on', b.getAttribute('data-side') === side); });
      });
      return;
    }
    var t = e.target.closest('button'); if (!t) return;
    if (t.id === 'btnPng') drawCard();
    else if (t.id === 'btnResend') resend();
    else if (t.id === 'btnRestart') restart();
  });

  function taxBodyHtml(sid, k, side) {
    var r = window.TP.resp[sid][k][side];
    return '<div class="tb think"><h6>💭 속마음</h6><p>“' + esc(r.think) + '”</p></div>'
      + '<div class="tb react"><h6>🗣️ 반응 · 말투</h6><p>' + esc(r.react) + '</p></div>'
      + '<div class="tb watch"><h6>⚠️ 주의</h6><p>' + esc(r.watch) + '</p></div>'
      + '<div class="tb tip"><h6>💡 조절법</h6><p>' + esc(r.tip) + '</p></div>';
  }

  function renderSituations() {
    var t = window.TP, sc = S.scores, html = '';
    t.situations.forEach(function (s) {
      html += '<div class="sit" data-sid="' + s.id + '">'
        + '<div class="sh"><span class="se">' + esc(s.badge) + '</span><b>' + esc(s.title) + '</b></div>'
        + '<div class="quote">“' + esc(s.quote) + '”</div>'
        + '<p class="scene">' + esc(s.scene) + '</p>'
        + '<div class="hl"><b>이 순간의 핵심 —</b> ' + esc(t.highlight[s.id]) + '</div>'
        + '<div class="sitaxes">';
      t.axisOrder.forEach(function (k) {
        var meta = t.axes[k], a = sc.axes[k], side = S.side[k] || (a.pct >= 50 ? 'high' : 'low');
        var sideTxt = side === 'high' ? '↑ 높음' : '↓ 낮음';
        var defaultNote = a.level === 'mid' ? ' · 보통 구간(' + a.pct + ') → ' + (side === 'high' ? '높은 쪽' : '낮은 쪽') : '';
        html += '<div class="tax" data-axis="' + k + '" data-sid="' + s.id + '">'
          + '<div class="taxh"><div class="taxn"><i style="background:' + meta.color + '"></i>' + esc(meta.name) + ' <span style="font-weight:700;color:var(--mute);font-size:11px">' + k + ' · 내 점수 ' + a.pct + ' ' + LV_TXT[a.level] + defaultNote + '</span></div>'
          + '<div class="seg"><button type="button" data-axis="' + k + '" data-side="high" class="' + (side === 'high' ? 'on' : '') + '">높음 ↑</button><button type="button" data-axis="' + k + '" data-side="low" class="' + (side === 'low' ? 'on' : '') + '">낮음 ↓</button></div></div>'
          + '<div class="taxbody" data-side="' + side + '">' + taxBodyHtml(s.id, k, side) + '</div>'
          + '</div>';
      });
      html += '</div></div>';
    });
    $('sitHost').innerHTML = html;
  }

  /* ---------------- Firebase 전송 ---------------- */
  function updateSubState() {
    var el = $('subState'); if (!el) return;
    if (S.submitting) { el.className = 'substate'; el.textContent = '강사 화면으로 전송 중…'; return; }
    if (!S.share) { el.className = 'substate'; el.textContent = '강사 화면 공유 꺼짐 · 내 기기에만 저장'; return; }
    if (S.sub && S.sub.ok) { el.className = 'substate ok'; el.textContent = '강사 화면에 전달됨 ✓'; return; }
    if (S.sub && !S.sub.ok) { el.className = 'substate err'; el.textContent = '전달 안 됨 · 아래 다시 보내기'; return; }
    el.className = 'substate'; el.textContent = '대기 중';
  }
  function buildPayload() {
    var sc = S.scores, t = window.TP, pct = {}, levels = {};
    t.axisOrder.forEach(function (k) { pct[k] = sc.axes[k].pct; levels[k] = sc.axes[k].level; });
    return {
      v: 1, app: 'tci-pro', nick: S.nick || '익명', group: S.group || '', session: S.session,
      ts: Date.now(), isDemo: false,
      tci: {
        pct: pct, levels: levels, primary: sc.primary, secondary: sc.secondary,
        profileTitle: sc.profileTitle, patterns: sc.matched.slice(),
        temperRank: t.temperKeys.slice().sort(function (x, y) { return pct[y] - pct[x]; })
      }
    };
  }
  function submitResult(silent) {
    if (!S.share) { updateSubState(); return; }
    if (!S.respId) S.respId = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    if (S.submitting) return;
    S.submitting = true; updateSubState();
    var url = FB + '/tci_pro_sessions/' + encodeURIComponent(S.session) + '/responses/' + encodeURIComponent(S.respId) + '.json';
    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var to = setTimeout(function () { if (ctrl) ctrl.abort(); }, 12000);
    fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(buildPayload()), signal: ctrl ? ctrl.signal : undefined })
      .then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); })
      .then(function () { clearTimeout(to); S.submitting = false; S.sub = { ok: true, ts: Date.now(), session: S.session }; updateSubState(); if (!silent) toast('강사 화면에 전달됐어요 ✓'); })
      .catch(function () { clearTimeout(to); S.submitting = false; S.sub = { ok: false, ts: Date.now() }; updateSubState(); if (!silent) toast('전달 실패 — 결과는 이 기기에 그대로 있어요'); });
  }
  function resend() {
    if (S.submitting) return;
    if (!S.share) { S.share = true; $('shareChk').checked = true; readForm(); }
    submitResult();
  }
  function restart() {
    showModal('새로 검사할까요?', '지금 결과 화면을 닫고 시작 화면으로 돌아가요. 저장된 지난 결과는 지워져요.', [
      { label: '새로 검사하기', cls: 'primary', fn: function () {
          lsDel('progress'); lsDel('last');
          S.ans = new Array(TOTAL).fill(0); S.page = 0; S.scores = null; S.sub = null; S.respId = ''; S.started = false;
          showScreen('start'); renderStartState();
        } },
      { label: '취소', cls: 'ghost', fn: function () {} }
    ]);
  }

  /* ---------------- PNG 리포트 카드 (1080×1920) ---------------- */
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function wrapLines(ctx, text, maxWidth) {
    var lines = [], line = '';
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (ch === '\n') { lines.push(line); line = ''; continue; }
      var test = line + ch;
      if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = ch; } else line = test;
    }
    if (line) lines.push(line);
    return lines;
  }
  function drawWrapped(ctx, text, x, y, maxWidth, lineH, maxLines, align) {
    var lines = wrapLines(ctx, text, maxWidth);
    if (maxLines && lines.length > maxLines) {
      lines = lines.slice(0, maxLines);
      var last = lines[maxLines - 1];
      while (last.length > 1 && ctx.measureText(last + '…').width > maxWidth) last = last.slice(0, -1);
      lines[maxLines - 1] = last + '…';
    }
    ctx.textAlign = align || 'left';
    for (var i = 0; i < lines.length; i++) ctx.fillText(lines[i], x, y + i * lineH);
    ctx.textAlign = 'left';
    return y + lines.length * lineH;
  }
  var FONT_STACK = '"Liberation Sans","Pretendard","Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR","Noto Sans CJK KR",sans-serif';

  function drawCard() {
    var cv = $('cardCanvas'), ctx = cv.getContext('2d'), W = 1080, H = 1920;
    var sc = S.scores, t = window.TP, prim = sc.axes[sc.primary];
    ctx.clearRect(0, 0, W, H); ctx.fillStyle = '#F8F7F4'; ctx.fillRect(0, 0, W, H);

    // 헤더 0~400
    ctx.fillStyle = '#0F5C5C'; ctx.fillRect(0, 0, W, 400);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#FBD38D'; ctx.font = '800 26px ' + FONT_STACK; ctx.fillText('HI lab · TCI 기질·성격 7축 진단', 68, 64);
    ctx.fillStyle = '#FFFFFF'; ctx.font = '900 54px ' + FONT_STACK;
    var titleLines = wrapLines(ctx, sc.profileTitle, 940);
    var ty = 148;
    for (var i = 0; i < titleLines.length && i < 2; i++) { ctx.fillText(titleLines[i], 64, ty); ty += 62; }
    ctx.fillStyle = '#D9EEEA'; ctx.font = '600 26px ' + FONT_STACK;
    drawWrapped(ctx, '주 기질 ' + prim.name + ' ' + prim.pct + '점(' + LV_TXT[prim.level] + ') · 기질 4축 = 타고난 반응 엔진, 성격 3축 = 조절 핸들', 66, ty + 4, 948, 34, 2);
    ctx.fillStyle = '#9FD2CB'; ctx.font = '700 22px ' + FONT_STACK;
    ctx.fillText(S.nick + (S.group ? ' · ' + S.group : '') + ' · 56문항', 66, 384);

    // 7축 카드 416~1006
    var y0 = 416;
    ctx.fillStyle = '#FFFFFF'; roundRect(ctx, 48, y0, 984, 590, 30); ctx.fill();
    ctx.fillStyle = '#1A202C'; ctx.font = '900 34px ' + FONT_STACK; ctx.fillText('7축 프로필', 80, y0 + 46);
    ctx.fillStyle = '#718096'; ctx.font = '600 21px ' + FONT_STACK; ctx.textAlign = 'right'; ctx.fillText('높음 67↑ · 보통 · 낮음 33↓', 1000, y0 + 44); ctx.textAlign = 'left';
    for (var r = 0; r < t.axisOrder.length; r++) {
      var k = t.axisOrder[r], a = sc.axes[k], yy = y0 + 84 + r * 76;
      var col = a.kind === 'temper' ? '#D97706' : '#6D28D9';
      ctx.fillStyle = '#1A202C'; ctx.font = '800 24px ' + FONT_STACK; ctx.fillText(a.name + ' ' + k, 80, yy + 4);
      ctx.fillStyle = '#E9EEF4'; roundRect(ctx, 300, yy - 16, 520, 22, 11); ctx.fill();
      ctx.fillStyle = col; roundRect(ctx, 300, yy - 16, Math.max(8, Math.round(520 * a.pct / 100)), 22, 11); ctx.fill();
      ctx.fillStyle = '#1A202C'; ctx.font = '900 24px ' + FONT_STACK; ctx.fillText(String(a.pct), 836, yy + 4);
      ctx.fillStyle = a.level === 'high' ? '#A95505' : (a.level === 'low' ? '#40536B' : '#0F5C5C'); ctx.font = '800 21px ' + FONT_STACK; ctx.fillText(LV_TXT[a.level], 906, yy + 3);
    }

    // 패턴 카드 1022~1322
    var y1 = 1022;
    ctx.fillStyle = '#FFFFFF'; roundRect(ctx, 48, y1, 984, 300, 30); ctx.fill();
    ctx.fillStyle = '#D97706'; ctx.font = '900 26px ' + FONT_STACK; ctx.fillText('나의 조합 주의 패턴', 80, y1 + 44);
    var shown = t.patterns.filter(function (p) { return sc.matched.indexOf(p.id) >= 0; });
    if (!shown.length) {
      ctx.fillStyle = '#4A5568'; ctx.font = '600 23px ' + FONT_STACK;
      drawWrapped(ctx, '두드러진 주의 패턴은 없어요. 7축이 비교적 고르게 발달한 편이에요.', 80, y1 + 92, 920, 34, 2);
    } else {
      var py = y1 + 84;
      shown.slice(0, 2).forEach(function (p) {
        ctx.fillStyle = '#A95505'; ctx.font = '900 24px ' + FONT_STACK; ctx.fillText(p.title + ' — ' + p.headline, 80, py);
        ctx.fillStyle = '#4A5568'; ctx.font = '600 21px ' + FONT_STACK;
        drawWrapped(ctx, '처방 ' + p.rx, 80, py + 30, 920, 27, 2);
        py += 128;
      });
    }

    // 상황 카드 1338~1848
    var y2 = 1338;
    ctx.fillStyle = '#FFFFFF'; roundRect(ctx, 48, y2, 984, 510, 30); ctx.fill();
    ctx.fillStyle = '#0F5C5C'; ctx.font = '900 26px ' + FONT_STACK; ctx.fillText('어르신 갈등 3상황 — ' + prim.name + ' ' + LV_TXT[prim.level] + '의 한 줄', 80, y2 + 44);
    var side = sc.axes[sc.primary].pct >= 50 ? 'high' : 'low';
    var sy = y2 + 88;
    t.situations.forEach(function (st) {
      var r = t.resp[st.id][sc.primary][side];
      ctx.fillStyle = '#E4F1EF'; roundRect(ctx, 76, sy - 26, 928, 112, 18); ctx.fill();
      ctx.fillStyle = '#0F5C5C'; ctx.font = '900 22px ' + FONT_STACK; ctx.fillText(st.badge + ' ' + st.title, 96, sy);
      ctx.fillStyle = '#1A202C'; ctx.font = '700 21px ' + FONT_STACK;
      drawWrapped(ctx, '속마음 “' + r.think + '”', 96, sy + 30, 888, 27, 1);
      ctx.fillStyle = '#4A5568'; ctx.font = '600 20px ' + FONT_STACK;
      drawWrapped(ctx, '조절 ' + r.tip, 96, sy + 58, 888, 26, 1);
      sy += 132;
    });

    ctx.fillStyle = '#718096'; ctx.font = '600 21px ' + FONT_STACK; ctx.textAlign = 'center';
    ctx.fillText('HI lab · 에이치아이랩 · 공개 이론 기반 자체 심화 진단(교육·코칭용)', W / 2, 1892); ctx.textAlign = 'left';

    cv.toBlob(function (blob) {
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a'); a.href = url; a.download = 'TCI_기질결과_' + sc.primary + '.png';
      document.body.appendChild(a); a.click();
      toast('결과 카드를 PNG로 저장했어요');
      setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1500);
    }, 'image/png');
  }

  /* ---------------- 초기화 ---------------- */
  function init() {
    initSession(); S.ans = new Array(TOTAL).fill(0);
    $('copyNote1').textContent = window.TP.copyrightNote;
    var prof = lsGet('profile');
    if (prof) {
      S.nick = prof.nick || ''; S.group = prof.group || ''; S.share = prof.share !== false;
      $('nick').value = S.nick; $('grp').value = S.group; $('shareChk').checked = S.share;
    }
    renderStartState();
  }
  init();
})();
