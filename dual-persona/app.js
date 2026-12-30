/* ============================================================================
   dual-persona · 참가자 앱
   - 시작 → 모드 선택(80/180) → PART 1 성향 → 브릿지(중간 결과 미리보기)
     → PART 2 기질·성격 → 4탭 결과(성향 / 기질·성격 / 통합 캐릭터 / 상황별 적용)
   - localStorage 중간 저장(모드별 분리), Firebase dual_sessions 노드로 결과 전송
   ========================================================================== */
(function () {
  'use strict';

  var FB = 'https://hi-lab-34a5e-default-rtdb.asia-southeast1.firebasedatabase.app';
  var LSP = 'hilab.dual.v1.';
  var F_SERIF = '"Noto Serif KR","Noto Serif CJK KR","Nanum Myeongjo","AppleMyungjo","Batang",Georgia,serif';
  var F_SANS = '"Pretendard","Apple SD Gothic Neo","Noto Sans CJK KR","Noto Sans KR","Malgun Gothic",sans-serif';

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
  }
  function lsGet(k) { try { var v = localStorage.getItem(LSP + k); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(LSP + k, JSON.stringify(v)); } catch (e) {} }
  function lsDel(k) { try { localStorage.removeItem(LSP + k); } catch (e) {} }
  var toastTimer = null;
  function toast(msg) {
    var t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }
  function pad2(n) { return ('0' + n).slice(-2); }
  function todayCode() { var d = new Date(); return pad2(d.getMonth() + 1) + pad2(d.getDate()) + '-A'; }
  function fmtDate(ts) { var d = new Date(ts); return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }

  /* ---------------- 상태 ---------------- */
  var S = {
    session: '', nick: '', group: '', share: true,
    mode: 'quick', qs: [], ans: [], page: 0,
    n1: 40, n2: 40, total: 80,
    traits: null, tempPct: null, ipip: null, resolved: null,
    promise: '', respId: '', sub: null, submitting: false,
    tab: 1, domain: 'care'
  };

  /* ---------------- 모달 ---------------- */
  var modalCb = null;
  function showModal(title, text, buttons) {
    $('mTitle').textContent = title;
    $('mText').textContent = text || '';
    var row = $('mRow'); row.innerHTML = '';
    (buttons || []).forEach(function (b) {
      var el = document.createElement('button');
      el.type = 'button';
      el.className = 'btn ' + (b.cls || 'ghost');
      el.textContent = b.label;
      el.addEventListener('click', function () { closeModal(); if (b.fn) b.fn(); });
      row.appendChild(el);
    });
    $('modal').classList.add('show');
    var first = row.querySelector('button');
    if (first) first.focus();
  }
  function closeModal() { $('modal').classList.remove('show'); }
  $('modal').addEventListener('click', function (e) { if (e.target === $('modal')) closeModal(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && $('modal').classList.contains('show')) closeModal(); });

  /* ---------------- 화면 전환 ---------------- */
  function scrollTopNow() {
    var de = document.documentElement;
    var prev = de.style.scrollBehavior;
    de.style.scrollBehavior = 'auto';
    window.scrollTo(0, 0);
    de.style.scrollBehavior = prev;
  }
  function setTopH() {
    var bar = document.querySelector('.top');
    if (!bar) return;
    document.documentElement.style.setProperty('--topH', bar.offsetHeight + 'px');
  }
  function showScreen(name) {
    ['scStart', 'scTest', 'scBridge', 'scLoad', 'scResult'].forEach(function (id) {
      $(id).classList.toggle('hide', id !== 'sc' + name.charAt(0).toUpperCase() + name.slice(1));
    });
    setTopH();
    scrollTopNow();
    if (window.requestAnimationFrame) requestAnimationFrame(scrollTopNow);
    setTimeout(scrollTopNow, 90);
  }

  /* ---------------- 프로필 / 세션 ---------------- */
  function readForm() {
    S.nick = ($('nick').value || '').trim();
    S.group = ($('grp').value || '').trim();
    S.share = !!$('shareChk').checked;
    lsSet('profile', { nick: S.nick, group: S.group, share: S.share });
  }
  function saveProfile() { lsSet('profile', { nick: S.nick, group: S.group, share: S.share }); }
  ['nick', 'grp', 'shareChk'].forEach(function (id) {
    $(id).addEventListener('change', function () { readForm(); });
  });
  $('nick').addEventListener('input', function () { S.nick = ($('nick').value || '').trim(); saveProfile(); });

  function initSession() {
    var q = new URLSearchParams(location.search);
    var s = q.get('s') || '';
    if (!/^[A-Za-z0-9_-]{2,32}$/.test(s)) s = todayCode();
    S.session = s;
    $('sesCode').textContent = s;
  }

  /* ---------------- 시작 화면 상태 ---------------- */
  function countAns(ans) { var c = 0; if (ans) for (var i = 0; i < ans.length; i++) if (ans[i]) c++; return c; }

  function renderStartState() {
    var pq = lsGet('progress.quick'), pd = lsGet('progress.deep');
    var box = $('resumeBox');
    var best = null;
    if (pq && pq.answered > 0) best = { mode: 'quick', p: pq, label: '빠른 현장형 (80문항)' };
    if (pd && pd.answered > 0 && (!best || (pd.ts || 0) > (best.p.ts || 0))) best = { mode: 'deep', p: pd, label: '심층 정밀형 (180문항)' };
    if (best) {
      box.classList.remove('hide');
      $('resumeTitle').textContent = best.label + ' · 이어서 할 검사가 있어요';
      $('resumeDesc').textContent = best.p.answered + ' / ' + (best.mode === 'deep' ? 180 : 80) + '문항 완료 · 마지막 저장 ' + fmtDate(best.p.ts || Date.now()) + (best.p.nick ? ' · ' + best.p.nick : '');
      $('resumeBtn').dataset.mode = best.mode;
    } else box.classList.add('hide');

    var last = lsGet('last');
    var lb = $('lastBox');
    if (last && last.ans) {
      var info = '';
      try {
        DP.buildQuestions(last.mode);
        var n1 = last.mode === 'deep' ? 60 : 40;
        var t = DP.scoreTraits(last.ans.slice(0, n1));
        if (t) {
          var r = DP.resolve(t, { NS: 50, HA: 50, RD: 50, P: 50, SD: 50, C: 50, ST: 50 }, null);
          info = last.mode === 'deep' ? '심층 정밀형 180문항' : '빠른 현장형 80문항';
          if (t && r && r.type) info += ' · ' + t.code + ' ' + r.type.name;
        }
      } catch (e) {}
      lb.classList.remove('hide');
      $('lastTitle').textContent = '지난 결과가 있어요 · ' + fmtDate(last.ts || Date.now());
      $('lastDesc').textContent = (last.nick ? last.nick + ' 님 · ' : '') + info;
    } else lb.classList.add('hide');
  }

  /* ---------------- 모드 시작 ---------------- */
  function chooseMode(mode) {
    readForm();
    if (!S.nick) { toast('별명(또는 번호)을 먼저 적어 주세요'); $('nick').focus(); $('nick').scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    var saved = lsGet('progress.' + mode);
    if (saved && saved.answered > 0) {
      showModal('이어서 할까요?', '이 모드에서 푼 문항이 ' + saved.answered + '개 있어요. 이어서 하거나 처음부터 새로 시작할 수 있어요.',
        [
          { label: '이어서 하기 →', cls: 'primary', fn: function () { startMode(mode, false); } },
          { label: '처음부터 새로 시작', cls: 'ghost', fn: function () { startMode(mode, true); } },
          { label: '취소', cls: 'ghost', fn: function () {} }
        ]);
      return;
    }
    startMode(mode, true);
  }
  $('modeQuick').addEventListener('click', function () { chooseMode('quick'); });
  $('modeDeep').addEventListener('click', function () { chooseMode('deep'); });

  function startMode(mode, fresh) {
    S.mode = mode;
    S.qs = DP.buildQuestions(mode);
    S.n1 = mode === 'deep' ? 60 : 40;
    S.n2 = mode === 'deep' ? 120 : 40;
    S.total = S.n1 + S.n2;
    S.traits = null; S.tempPct = null; S.ipip = null; S.resolved = null;
    S.sub = null; S.submitting = false; S.respId = '';
    if (fresh) {
      S.ans = new Array(S.total).fill(null);
      S.page = 0;
    } else {
      var p = lsGet('progress.' + mode) || {};
      var saved = Array.isArray(p.ans) ? p.ans : [];
      S.ans = new Array(S.total).fill(null);
      for (var i = 0; i < S.total; i++) if (saved[i] >= 1 && saved[i] <= 5) S.ans[i] = saved[i];
      S.page = Math.min(Math.floor(S.total / 10) - 1, Math.max(0, p.page || 0));
    }
    saveProgress();
    showScreen('test');
    renderPage();
  }

  function saveProgress() {
    lsSet('progress.' + S.mode, { ans: S.ans, page: S.page, answered: countAns(S.ans), ts: Date.now(), nick: S.nick, group: S.group, share: S.share });
  }

  /* ---------------- 검사 페이지 ---------------- */
  function partHeadText(part) {
    if (part === 1) return { kick: 'PART 1 · 성향 (MBTI형 5축)', title: '나의 성향 5축 — 평소의 나는?' };
    if (S.mode === 'deep') return { kick: 'PART 2 · 심층 기질 (IPIP-NEO-120)', title: '심층 기질·성격 — Big Five 30세부지표' };
    return { kick: 'PART 2 · 기질·성격 (7축)', title: '나의 기질 4축 · 성격 3축' };
  }

  function updateProgressHeader() {
    var answered = countAns(S.ans);
    $('progText').textContent = answered + ' / ' + S.total;
    $('progFill').style.width = (answered / S.total * 100).toFixed(1) + '%';
  }

  function renderPage() {
    var start = S.page * 10, end = Math.min(S.total, start + 10);
    var items = S.qs.slice(start, end);
    var head = partHeadText(items[0].part);
    $('partKick').textContent = head.kick;
    $('partTitle').textContent = head.title;
    updateProgressHeader();

    var html = '';
    items.forEach(function (q, k) {
      var qi = start + k, v = S.ans[qi];
      html += '<div class="q' + (v ? ' ok' : '') + '" id="q' + qi + '" data-qi="' + qi + '">'
        + '<div class="qh"><span class="qn">' + (qi + 1) + '</span><p class="qt">' + esc(q.text) + '</p></div>'
        + '<div class="scale" role="group" aria-label="문항 ' + (qi + 1) + '">';
      var sLabels = ['전혀', '아니', '보통', '그럼', '매우'];
      for (var s = 1; s <= 5; s++) {
        html += '<button type="button" data-qi="' + qi + '" data-v="' + s + '" class="' + (v === s ? 'on' : '') + '" aria-pressed="' + (v === s ? 'true' : 'false') + '" aria-label="' + s + ' ' + sLabels[s - 1] + '"><b>' + s + '</b><small>' + sLabels[s - 1] + '</small></button>';
      }
      html += '</div></div>';
    });
    $('qlist').innerHTML = html;

    $('btnPrev').disabled = (S.page === 0);
    var nextLabel = '다음 →';
    if (end >= S.total) nextLabel = '통합 결과 보기 ✨';
    else if (end === S.n1) nextLabel = '성향 결과 보기 →';
    $('btnNext').textContent = nextLabel;
  }

  $('qlist').addEventListener('click', function (e) {
    var b = e.target.closest('.scale button');
    if (!b) return;
    var qi = Number(b.dataset.qi), v = Number(b.dataset.v);
    S.ans[qi] = v;
    var box = $('q' + qi);
    box.classList.remove('miss'); box.classList.add('ok');
    var btns = box.querySelectorAll('.scale button');
    for (var i = 0; i < btns.length; i++) {
      var on = Number(btns[i].dataset.v) === v;
      btns[i].classList.toggle('on', on);
      btns[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    saveProgress();
    updateProgressHeader();
    /* 다음 미응답 문항으로 부드럽게 이동 */
    var pageEnd = Math.min(S.total, (S.page + 1) * 10);
    var nextQi = -1;
    for (var j = qi + 1; j < pageEnd; j++) { if (!S.ans[j]) { nextQi = j; break; } }
    if (nextQi >= 0) {
      setTimeout(function () {
        var el = $('q' + nextQi);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 160);
    }
  });

  $('btnPrev').addEventListener('click', function () {
    if (S.page === 0) return;
    if (S.page === S.n1 / 10) { showBridge(); return; }
    S.page--;
    saveProgress();
    renderPage();
    scrollTopNow();
  });

  $('btnNext').addEventListener('click', function () {
    var start = S.page * 10, end = Math.min(S.total, start + 10);
    var missing = [];
    for (var i = start; i < end; i++) if (!S.ans[i]) missing.push(i);
    if (missing.length) {
      missing.forEach(function (qi) { var el = $('q' + qi); if (el) el.classList.add('miss'); });
      var first = $('q' + missing[0]);
      if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
      toast('아직 답하지 않은 문항이 ' + missing.length + '개 있어요');
      return;
    }
    if (end === S.n1) { showBridge(); return; }
    if (end >= S.total) { finish(); return; }
    S.page++;
    saveProgress();
    renderPage();
    scrollTopNow();
  });

  /* ---------------- 브릿지 (PART 1 중간 결과 미리보기) ---------------- */
  function showBridge() {
    var t = DP.scoreTraits(S.ans.slice(0, S.n1));
    if (!t) { toast('성향 문항을 다시 확인해 주세요'); return; }
    S.traits = t;
    var html = '';
    var baseAxes = ['EI', 'SN', 'TF', 'JP'];
    for (var i = 0; i < 4; i++) {
      var ax = DP.traits.axes[baseAxes[i]];
      var color = ax.color;
      html += '<span class="on" style="background:' + color + '">' + t.axes[baseAxes[i]].pick + '</span>';
    }
    html += '<span class="on" style="background:' + DP.traits.axes.AT.color + '">' + t.at + '</span>';
    $('bridgeCode').innerHTML = html;

    var type = DP.mbti16[t.base], at = DP.atInfo[t.at];
    $('bridgeType').innerHTML = esc(t.code) + ' · ' + esc(type ? type.name : '') + ' · ' + esc(at.name)
      + '<small>' + esc(type ? type.desc : '') + '</small>';

    var axesHtml = '';
    t.detail.forEach(function (a) {
      var meta = DP.traits.axes[a.key];
      var winL = a.pick === a.left;
      axesHtml += '<div class="mini-ax">'
        + '<b class="' + (winL ? 'pick' : '') + '">' + a.left + '</b>'
        + '<div class="bar"><i style="width:' + a.leftPct + '%;background:' + meta.color + '"></i></div>'
        + '<b class="' + (!winL ? 'pick' : '') + '">' + a.right + '</b>'
        + '</div>';
    });
    $('bridgeAxes').innerHTML = axesHtml;
    $('btnPart2').textContent = S.mode === 'deep' ? 'PART 2 · 심층 기질 120문항 시작 →' : 'PART 2 · 기질·성격 40문항 시작 →';
    showScreen('bridge');
  }
  $('btnPart2').addEventListener('click', function () {
    S.page = S.n1 / 10;
    saveProgress();
    showScreen('test');
    renderPage();
  });
  $('btnBackP1').addEventListener('click', function () {
    S.page = S.n1 / 10 - 1;
    saveProgress();
    showScreen('test');
    renderPage();
  });

  /* ---------------- 완료 & 채점 ---------------- */
  function finish() {
    var p1 = S.ans.slice(0, S.n1), p2 = S.ans.slice(S.n1);
    if (countAns(S.ans) < S.total) {
      var miss = -1;
      for (var i = 0; i < S.total; i++) if (!S.ans[i]) { miss = i; break; }
      if (miss >= 0) { S.page = Math.floor(miss / 10); renderPage(); var el = $('q' + miss); if (el) el.classList.add('miss'); }
      toast('아직 답하지 않은 문항이 있어요');
      return;
    }
    var t = DP.scoreTraits(p1);
    if (!t) { toast('성향 답을 확인해 주세요'); return; }
    var ipip = null, tempPct = null;
    if (S.mode === 'deep') {
      ipip = DP.scoreIPIP(p2);
      if (!ipip) { toast('기질 답을 확인해 주세요'); return; }
      tempPct = DP.tempFromIPIP(ipip);
    } else {
      tempPct = DP.scoreTempQuick(p2);
      if (!tempPct) { toast('기질 답을 확인해 주세요'); return; }
    }
    S.traits = t; S.ipip = ipip; S.tempPct = tempPct;
    S.resolved = DP.resolve(t, tempPct, ipip);
    var lastP = lsGet('promise');
    S.promise = typeof lastP === 'string' ? lastP : '';
    S.respId = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    S.sub = null; S.submitting = false;
    lsDel('progress.' + S.mode);
    lsSet('last', { mode: S.mode, ts: Date.now(), nick: S.nick, group: S.group, ans: S.ans, promise: S.promise, respId: S.respId, session: S.session });

    showScreen('load');
    setTimeout(function () {
      S.tab = 1; S.domain = 'care';
      renderResult();
      showScreen('result');
      if (S.share) submitResult(); else updateSubState();
    }, 950);
  }

  /* ---------------- 결과 렌더 ---------------- */
  function switchTab(n) {
    S.tab = n;
    var tabs = document.querySelectorAll('.tabs button');
    for (var i = 0; i < tabs.length; i++) tabs[i].classList.toggle('on', Number(tabs[i].dataset.tab) === n);
    for (var p = 1; p <= 4; p++) $('panel' + p).classList.toggle('hide', p !== n);
    scrollTopNow();
  }
  document.querySelector('.tabs').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-tab]'); if (!b) return;
    switchTab(Number(b.dataset.tab));
  });

  function renderResult() {
    var t = S.traits, r = S.resolved;
    $('resWho').innerHTML = '<b>' + esc(S.nick || '익명') + '</b> 님의 통합 결과'
      + (S.group ? ' · ' + esc(S.group) : '') + ' · ' + (S.mode === 'deep' ? '심층 정밀형 180문항' : '빠른 현장형 80문항');
    renderTab1(); renderTab2(); renderTab3(); renderTab4();
    switchTab(S.tab);
    updateSubState();
  }

  /* 탭 1 · 성향 */
  function renderTab1() {
    var t = S.traits, r = S.resolved, type = r.type, at = r.at;
    var baseAxes = ['EI', 'SN', 'TF', 'JP'];
    var codeHtml = '';
    for (var i = 0; i < 4; i++) {
      codeHtml += '<span style="color:' + DP.traits.axes[baseAxes[i]].color + '">' + t.base.charAt(i) + '</span>';
    }
    codeHtml += '<span class="at">-' + t.at + '</span>';

    var html = '<div class="card">'
      + '<div class="sec-kick"><i></i>탭 1 · 성향 (MBTI형 5축)</div>'
      + '<div class="typehero" style="margin-top:12px">'
      + '<div class="code">' + codeHtml + '</div>'
      + '<div class="tinfo"><div class="tname">' + esc(type.name) + '<small>' + esc(at.name) + '</small></div>'
      + '<p class="tdesc">' + esc(type.desc) + '</p></div></div>';

    html += '<div class="axis-list">';
    t.detail.forEach(function (a) {
      var meta = DP.traits.axes[a.key];
      var winL = a.pick === a.left;
      html += '<div class="axis">'
        + '<div class="ar"><div class="an"><b>' + meta.leftShort + ' ↔ ' + meta.rightShort + '</b></div>'
        + '<span class="clarity ' + a.clarityInfo.key + '">선명도 ' + a.clarity + ' · ' + a.clarityInfo.label + '</span></div>'
        + '<div class="duel">'
        + '<div class="side' + (winL ? ' win' : '') + '"><b>' + a.left + ' ' + a.leftPct + '%</b><span>' + a.leftName + '</span></div>'
        + '<div class="mid">' + a.clarityInfo.desc + '</div>'
        + '<div class="side r' + (!winL ? ' win' : '') + '"><b>' + a.rightPct + '% ' + a.right + '</b><span>' + a.rightName + '</span></div>'
        + '</div>'
        + '<div class="bidbar"><i class="l" style="width:' + a.leftPct + '%;background:' + meta.color + '"></i><i class="r" style="width:' + a.rightPct + '%"></i></div>'
        + '<p class="pdesc"><b>' + esc(a.pickName) + '</b> — ' + esc(a.pickDesc) + '</p>'
        + '</div>';
    });
    html += '</div>';

    html += '<div class="two-col">'
      + '<div class="box strength"><h4>💪 강점</h4><ul>'
      + type.strengths.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('')
      + '</ul></div>'
      + '<div class="box stress"><h4>🌧️ 스트레스 시 주의</h4><p style="font-size:14px;line-height:1.6;color:var(--sub);font-weight:600">' + esc(type.stress) + '</p></div>'
      + '</div>';

    html += '<div class="atbox"><span class="at-badge">' + at.code + '</span>'
      + '<div><b>' + esc(at.name) + '</b><small>' + esc(at.tag) + '</small><p>' + esc(at.desc) + '</p></div></div>';
    html += '</div>';
    $('panel1').innerHTML = html;
  }

  /* 탭 2 · 기질·성격 */
  var LV_TXT = { high: '높음', mid: '중간', low: '낮음' };
  function trowHtml(k) {
    var meta = DP.temp.axes[k], v = S.tempPct[k], lv = DP.lvl(v);
    return '<div class="trow">'
      + '<div class="th"><div class="tl"><span class="ti" style="background:' + meta.color + '1c;color:' + meta.color + '">' + meta.icon + '</span>'
      + '<div><b>' + meta.name + ' <span style="font-weight:700;color:var(--sub);font-size:12.5px">' + meta.short + '</span></b><small>' + meta.en + ' · ' + meta.tag + '</small></div></div>'
      + '<div class="tr"><span class="pct">' + v + '</span><span class="lv ' + lv + '">' + LV_TXT[lv] + '</span></div></div>'
      + '<div class="tbar-line"><i style="width:' + v + '%;background:' + meta.color + '"></i><em style="left:33%"></em><em style="left:67%"></em></div>'
      + '<p>' + esc(meta[lv]) + '</p></div>';
  }

  function renderTab2() {
    var r = S.resolved;
    var html = '<div class="card">'
      + '<div class="sec-kick"><i></i>탭 2 · 기질·성격 (7축)</div>'
      + '<div class="temp-hero" style="margin-top:12px">'
      + '<span class="badge">' + DP.temp.axes[r.temper.primary].icon + ' 주축 · ' + esc(DP.temp.axes[r.temper.primary].name) + ' ' + DP.temp.axes[r.temper.primary].short + '</span>'
      + '<span class="chip">' + (S.mode === 'deep' ? 'IPIP-NEO-120 30세부지표 → 7축 매핑' : '자체 설계 40문항 · 7축') + '</span>'
      + '</div>'
      + '<p class="sec-sub" style="margin-top:10px">기질 4축은 타고난 본능, 성격 3축은 자라나는 힘이에요. 0~100점 기준으로 <b>높음(67↑) · 중간 · 낮음(33↓)</b>으로 읽어요.</p>';

    html += '<div class="temp-group-title">기질 4축 <small>타고난 본능 — 탐험 · 조심 · 정서 · 끈기</small></div>';
    html += '<div class="tbar">' + DP.temp.temperKeys.map(trowHtml).join('') + '</div>';
    html += '<div class="temp-group-title">성격 3축 <small>자라나는 힘 — 나를 이끌고, 잇고, 넓히는</small></div>';
    html += '<div class="tbar">' + DP.temp.charKeys.map(trowHtml).join('') + '</div>';
    html += '</div>';

    if (S.mode === 'deep' && S.ipip && window.CARE) {
      var B5 = window.CARE;
      var bf = '<div class="card">'
        + '<div class="sec-kick"><i></i>심층 · Big Five 5요인 × 30세부지표</div>'
        + '<h2 class="sec-title">IPIP-NEO-120 전체 펼쳐 보기</h2>'
        + '<p class="sec-sub">국제 공개 표준 IPIP-NEO-120(Johnson, 2014 · Public Domain) 120문항 결과예요. 요인을 눌러 6개 세부지표를 펼쳐 보세요.</p>'
        + '<div class="bf-wrap">';
      B5.ipipDomainOrder.forEach(function (d) {
        var dm = B5.ipipDomains[d], dp = S.ipip.domainPct[d], lv = DP.lvl(dp);
        bf += '<details class="bf-domain"><summary>'
          + '<div class="dname"><b>' + dm.name + ' <span style="font-weight:600;color:var(--mute);font-size:11.5px">' + dm.en + '</span></b>'
          + '<small>' + dm.tag + ' · ' + dm.desc + '</small></div>'
          + '<div class="dbar"><div class="tbar-line" style="margin:0"><i style="width:' + dp + '%;background:' + dm.color + '"></i></div></div>'
          + '<span class="pct" style="font-size:17px">' + dp + '</span>'
          + '<span class="chev">▾</span></summary><div class="bf-facets">';
        B5.ipipFacetOrder.forEach(function (fk) {
          var f = B5.ipipFacets[fk];
          if (f.domain !== d) return;
          var fp = S.ipip.facetPct[fk], fl = DP.lvl(fp);
          var txt = fl === 'high' ? f.hi : (fl === 'low' ? f.lo : f.mid);
          bf += '<div class="facet"><div class="fh"><b>' + f.name + '<small>' + f.en + '</small></b><span>' + fp + ' · ' + LV_TXT[fl] + '</span></div>'
            + '<div class="fbar"><i style="width:' + fp + '%;background:' + dm.color + '"></i></div>'
            + '<p>' + esc(txt) + '</p></div>';
        });
        bf += '</div></details>';
      });
      bf += '<p class="bf-note">7축 점수 안내 — 자극추구(NS)=모험추구·다양성·신중함(역), 위험회피(HA)=불안·자의식·취약성·주장성(역), 사회적 민감성(RD)=이타심·공감·친근감·감정민감, 인내력(P)=성취노력·자기통제·의무감, 자율성(SD)=자기효능·우울감(역)·취약성(역)·자기통제, 연대감(C)=진실성·협력·공감·신뢰, 자기초월(ST)=예술감수·감정민감·상상력 조합으로 계산했어요.</p></div></div>';
      html += bf;
    } else if (S.mode !== 'deep') {
      html += '<div class="card flat" style="margin-top:14px;padding:15px 16px"><p class="sec-sub" style="margin:0">🔬 더 정밀한 <b>Big Five 5요인 × 30세부지표</b>는 <b>심층 정밀형(180문항 · IPIP-NEO-120)</b>에서 펼쳐 볼 수 있어요.</p></div>';
    }
    $('panel2').innerHTML = html;
  }

  /* 탭 3 · 통합 캐릭터 */
  function renderTab3() {
    var r = S.resolved, ch = r.char, t = S.traits;
    var ei = t.axes.EI.pick === 'E' ? '외향 E' : '내향 I';
    var chips = '<span class="chip sage">' + DP.temp.axes[r.temper.primary].icon + ' 기질 주축 · ' + esc(r.temperName) + '</span>'
      + '<span class="chip terra">' + esc(r.groupMeta.name) + '</span>'
      + '<span class="chip">' + ei + '</span>'
      + '<span class="chip">' + (t.at === 'A' ? '안정 A' : '민감 T') + '</span>';
    if (r.temper.close && r.temper.secondary !== r.temper.primary) {
      chips += '<span class="chip">보조 기질 · ' + esc(r.secondaryName) + ' ' + S.tempPct[r.temper.secondary] + '</span>';
    }

    var html = '<div class="char-card">'
      + '<div class="char-art"><img id="charImg" src="' + ch.img + '" alt="' + esc(ch.name) + '">'
      + '<div class="ribbon"><span>' + esc(r.temperName) + '</span><span>' + esc(r.groupMeta.name) + '</span></div></div>'
      + '<div class="char-body">'
      + '<div class="char-kicker">MY INTEGRATED CHARACTER · ' + t.code + '</div>'
      + '<h2 class="char-name">' + esc(ch.name) + '</h2>'
      + '<p class="char-slogan">' + esc(ch.slogan) + '</p>'
      + '<p class="char-oneliner">' + esc(ch.oneLiner) + '</p>'
      + '<p class="char-desc">' + esc(ch.desc) + '</p>'
      + '<div class="chips">' + chips + '</div>';

    html += '<div class="char-block"><h4><i></i>SUPERPOWER · 나의 슈퍼파워 3</h4><div class="powers">'
      + ch.powers.map(function (p, i) { return '<div class="power"><span class="num">' + (i + 1) + '</span><p>' + esc(p) + '</p></div>'; }).join('')
      + '</div></div>';

    html += '<div class="char-block"><h4><i></i>ENERGY &amp; MINE · 충전과 지뢰</h4>'
      + '<div class="tipcard" style="margin-bottom:8px"><span class="emo">🔋</span><div><b>에너지 충전법</b><p>' + esc(ch.recharge) + '</p></div></div>'
      + '<div class="tipcard mine"><span class="emo">💣</span><div><b>지뢰 버튼 · 스트레스 트리거</b><p>' + esc(ch.mine) + '</p></div></div>'
      + '</div>';

    html += '<div class="char-block"><h4><i></i>케미 · 함께하면 좋은 / 노력이 필요한</h4><div class="match-grid">';
    ch.best.forEach(function (k) {
      var c = DP.chars[k]; if (!c) return;
      html += '<div class="match good"><img src="' + c.img + '" alt="" loading="lazy"><div><b>찰떡 조합</b><span>' + esc(c.name) + '</span></div></div>';
    });
    ch.care.forEach(function (k) {
      var c = DP.chars[k]; if (!c) return;
      html += '<div class="match care"><img src="' + c.img + '" alt="" loading="lazy"><div><b>노력이 필요한 조합</b><span>' + esc(c.name) + '</span></div></div>';
    });
    html += '</div></div>';

    html += '<div class="char-block"><h4><i></i>MY PROMISE · 나의 한마디 약속</h4>'
      + '<div class="promise-box"><label for="promiseIn">이 캐릭터로 오늘부터 지킬 한마디 — 저장하면 카드에 새겨져요</label>'
      + '<textarea id="promiseIn" maxlength="80" placeholder="예: 화가 나면 세 번 숨 쉬고, 한 문장으로 말한다.">' + esc(S.promise || '') + '</textarea>'
      + '<div class="row"><span class="cnt" id="promiseCnt">' + (S.promise || '').length + ' / 80</span>'
      + '<button class="btn soft small" id="promiseSave" type="button">약속 저장</button></div></div></div>';

    html += '<div class="save-row"><button class="btn terra block" id="btnPng" type="button">📸 내 캐릭터 카드 저장 (PNG)</button></div>';
    html += '</div></div>';
    $('panel3').innerHTML = html;
  }

  $('panel3').addEventListener('input', function (e) {
    if (e.target && e.target.id === 'promiseIn') {
      S.promise = e.target.value.slice(0, 80);
      var cnt = $('promiseCnt'); if (cnt) cnt.textContent = S.promise.length + ' / 80';
    }
  });
  $('panel3').addEventListener('click', function (e) {
    var t = e.target.closest('button'); if (!t) return;
    if (t.id === 'promiseSave') { savePromise(); }
    else if (t.id === 'btnPng') { drawCard(); }
  });

  function savePromise() {
    var el = $('promiseIn');
    if (el) S.promise = el.value.slice(0, 80);
    lsSet('promise', S.promise);
    var last = lsGet('last');
    if (last) { last.promise = S.promise; lsSet('last', last); }
    if (S.share && S.sub && S.sub.ok) { submitResult(true); }
    toast('약속을 저장했어요 ✓');
  }

  /* 탭 4 · 상황별 적용 */
  function renderTab4() {
    var dom = S.domain;
    var list = dom === 'care' ? DP.sitCare : DP.sitWork;
    var chKey = S.resolved.charKey;
    var chName = S.resolved.char.name;
    var html = '<div class="card">'
      + '<div class="sec-kick"><i></i>탭 4 · 상황별 적용 &amp; 대사</div>'
      + '<h2 class="sec-title">내 캐릭터로 이 순간을 만나면</h2>'
      + '<p class="sec-sub">자동으로 튀어나오기 쉬운 반응과, 바로 꺼내 쓸 수 있는 추천 대사를 상황마다 정리했어요. 추천 대사는 복사해서 그대로 써도 좋아요.</p>'
      + '<div class="seg" role="tablist" aria-label="상황 영역">'
      + '<button type="button" data-dom="care" class="' + (dom === 'care' ? 'on' : '') + '">🏥 복지관·돌봄 현장</button>'
      + '<button type="button" data-dom="work" class="' + (dom === 'work' ? 'on' : '') + '">🏢 직장·조직 일반</button>'
      + '</div>';
    list.forEach(function (s, i) {
      var b = s.by[chKey] || s.by['rd-nf'];
      html += '<div class="sit">'
        + '<div class="sh"><span class="se">' + s.emoji + '</span><div><b>' + (i + 1) + '. ' + esc(s.title) + '</b><small>' + esc(s.sub) + '</small></div></div>'
        + '<div class="blk warn"><h5>⚠ 자동 반응 (주의)</h5><p>' + esc(b.r) + '</p></div>'
        + '<div class="blk say"><h5>💬 추천 대사</h5><p>' + esc(b.l) + '</p><button class="copy" type="button" data-copy="' + esc(b.l) + '">복사</button></div>'
        + '<div class="blk colleague"><h5>🤝 다른 유형 동료 팁</h5><p>' + esc(b.t) + '</p></div>'
        + '</div>';
    });
    html += '</div>';
    $('panel4').innerHTML = html;
  }
  $('panel4').addEventListener('click', function (e) {
    var seg = e.target.closest('.seg button');
    if (seg) { S.domain = seg.dataset.dom; renderTab4(); return; }
    var cp = e.target.closest('.copy');
    if (cp) {
      var text = cp.getAttribute('data-copy') || '';
      copyText(text).then(function () {
        cp.classList.add('done'); cp.textContent = '복사됨 ✓';
        toast('추천 대사를 복사했어요');
        setTimeout(function () { cp.classList.remove('done'); cp.textContent = '복사'; }, 1800);
      }, function () { toast('복사가 안 되면 길게 눌러 선택해 주세요'); });
    }
  });
  function legacyCopy(text) {
    return new Promise(function (resolve, reject) {
      try {
        var ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.top = '-1000px'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.focus(); ta.select();
        var ok = document.execCommand('copy'); ta.remove();
        ok ? resolve() : reject(new Error('copy fail'));
      } catch (e) { reject(e); }
    });
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(function () { return legacyCopy(text); });
    }
    return legacyCopy(text);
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
    var payload = DP.toPayload({
      mode: S.mode, nick: S.nick, group: S.group, session: S.session,
      promise: S.promise, traits: S.traits, tempPct: S.tempPct, resolved: S.resolved
    });
    payload.id = S.respId;
    return payload;
  }

  function submitResult(silent) {
    if (!S.share) { updateSubState(); return; }
    if (!S.respId) S.respId = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    if (S.submitting) return;
    S.submitting = true; updateSubState();
    var url = FB + '/dual_sessions/' + encodeURIComponent(S.session) + '/responses/' + encodeURIComponent(S.respId) + '.json';
    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var to = setTimeout(function () { if (ctrl) ctrl.abort(); }, 12000);
    fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(buildPayload()), signal: ctrl ? ctrl.signal : undefined })
      .then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); })
      .then(function () {
        clearTimeout(to); S.submitting = false; S.sub = { ok: true, ts: Date.now(), session: S.session };
        updateSubState(); if (!silent) toast('강사 화면에 전달됐어요 ✓');
      })
      .catch(function () {
        clearTimeout(to); S.submitting = false;
        S.sub = { ok: false, ts: Date.now(), msg: '지금은 전달되지 않았어요(인터넷·서버 상태). 결과는 내 폰에 그대로 있고, 잠시 후 “다시 보내기”를 눌러 주세요.' };
        updateSubState(); if (!silent) toast('전달 실패 — 결과는 이 기기에 그대로 있어요');
      });
  }

  $('btnResend').addEventListener('click', function () {
    if (S.submitting) return;
    if (!S.share) { S.share = true; $('shareChk').checked = true; saveProfile(); }
    if (S.sub && S.sub.ok) { submitResult(); return; }
    submitResult();
  });

  $('btnRestart').addEventListener('click', function () {
    showModal('새로 검사할까요?', '지금 결과 화면을 닫고 시작 화면으로 돌아가요. 저장된 지난 결과는 지워져요.',
      [
        { label: '새로 검사하기', cls: 'primary', fn: function () {
            lsDel('progress.' + S.mode); lsDel('last');
            S.traits = null; S.tempPct = null; S.ipip = null; S.resolved = null; S.ans = []; S.page = 0;
            showScreen('start'); renderStartState();
          } },
        { label: '취소', cls: 'ghost', fn: function () {} }
      ]);
  });

  /* ---------------- 캐릭터 카드 PNG (1080 × 1500) ---------------- */
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function wrapLines(ctx, text, maxWidth) {
    var lines = [], cur = '';
    var chars = String(text || '').split('');
    for (var i = 0; i < chars.length; i++) {
      var ch = chars[i];
      if (ch === '\n') { lines.push(cur); cur = ''; continue; }
      var test = cur + ch;
      if (ctx.measureText(test).width > maxWidth && cur.length > 1) {
        /* 공백 직전에서 끊기 (한국어는 글자 단위 허용) */
        var sp = cur.lastIndexOf(' ');
        if (sp > cur.length * 0.55) { lines.push(cur.slice(0, sp)); cur = cur.slice(sp + 1) + ch; }
        else { lines.push(cur); cur = ch; }
      } else cur = test;
    }
    if (cur.length) lines.push(cur);
    return lines;
  }
  function drawWrapped(ctx, text, x, y, maxWidth, lineH, maxLines, align) {
    var lines = wrapLines(ctx, text, maxWidth);
    if (maxLines && lines.length > maxLines) {
      lines = lines.slice(0, maxLines);
      lines[maxLines - 1] = lines[maxLines - 1].replace(/.$/, '…');
    }
    ctx.textAlign = align || 'left';
    for (var i = 0; i < lines.length; i++) ctx.fillText(lines[i], x, y + i * lineH);
    ctx.textAlign = 'left';
    return y + lines.length * lineH;
  }

  function drawCard() {
    var r = S.resolved, ch = r.char, t = S.traits;
    var cv = $('cardCanvas'), ctx = cv.getContext('2d');
    var W = 1080, H = 1500;
    var img = new Image();
    img.onload = function () { paintCard(ctx, W, H, img, ch, t, r); };
    img.onerror = function () { paintCard(ctx, W, H, null, ch, t, r); };
    img.src = ch.img;
  }

  function paintCard(ctx, W, H, img, ch, t, r) {
    var CREAM = '#FAF8F3', PAPER = '#FFFDF9', SAGE = '#2E6F62', SAGE_D = '#245A50', TERRA = '#D97757', TERRA_D = '#C4623F', INK = '#1F2E2B', SUB = '#5C6C66', MUTE = '#8A948F', LINE = '#E6DDCE', SAND = '#F3EDE2';

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = CREAM; ctx.fillRect(0, 0, W, H);
    /* paper card */
    roundRect(ctx, 40, 40, W - 80, H - 80, 40); ctx.fillStyle = PAPER; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = LINE; ctx.stroke();

    var X = 90, CW = W - 180;

    /* kicker */
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = TERRA_D; ctx.font = '800 23px ' + F_SANS;
    ctx.fillText('HI lab  ·  성향 × 기질 통합 캐릭터', X, 112);
    ctx.textAlign = 'right'; ctx.fillStyle = MUTE; ctx.font = '700 21px ' + F_SANS;
    ctx.fillText(S.mode === 'deep' ? '심층 정밀형 180문항' : '빠른 현장형 80문항', W - X, 112);
    ctx.textAlign = 'left';
    ctx.strokeStyle = LINE; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(X, 132); ctx.lineTo(W - X, 132); ctx.stroke();

    /* MBTI code */
    var letters = t.base.split('');
    var bcols = [DP.traits.axes.EI.color, DP.traits.axes.SN.color, DP.traits.axes.TF.color, DP.traits.axes.JP.color];
    ctx.font = '900 104px ' + F_SERIF;
    ctx.fillStyle = INK;
    var cx = X;
    for (var i = 0; i < 4; i++) {
      var lw = ctx.measureText(letters[i]).width;
      ctx.fillStyle = bcols[i];
      ctx.fillText(letters[i], cx, 240);
      cx += lw + 2;
    }
    ctx.fillStyle = DP.traits.axes.AT.color;
    ctx.font = '900 58px ' + F_SERIF;
    ctx.fillText('-' + t.at, cx + 8, 240);

    /* type name */
    var type = r.type, at = r.at;
    ctx.fillStyle = INK; ctx.font = '800 34px ' + F_SANS;
    ctx.textAlign = 'right';
    ctx.fillText(type.name + ' · ' + at.name, W - X, 232);
    ctx.textAlign = 'left';

    /* image frame */
    var fr = { x: X, y: 282, w: CW, h: 470, r: 30 };
    ctx.save(); roundRect(ctx, fr.x, fr.y, fr.w, fr.h, fr.r); ctx.clip();
    ctx.fillStyle = '#FBF7EE'; ctx.fillRect(fr.x, fr.y, fr.w, fr.h);
    if (img) {
      var ir = img.width / img.height, tr = fr.w / fr.h;
      var sw, sh, sx, sy;
      if (ir > tr) { sh = img.height; sw = sh * tr; sx = (img.width - sw) / 2; sy = 0; }
      else { sw = img.width; sh = sw / tr; sx = 0; sy = (img.height - sh) * 0.34; }
      ctx.drawImage(img, sx, sy, sw, sh, fr.x, fr.y, fr.w, fr.h);
    }
    ctx.restore();
    roundRect(ctx, fr.x, fr.y, fr.w, fr.h, fr.r); ctx.lineWidth = 2; ctx.strokeStyle = LINE; ctx.stroke();

    /* character name + slogan */
    var y = fr.y + fr.h + 66;
    ctx.fillStyle = TERRA_D; ctx.font = '800 22px ' + F_SANS;
    ctx.fillText('MY CHARACTER  ·  ' + r.temperName + ' × ' + r.groupMeta.name, X, y);
    y += 56;
    ctx.fillStyle = INK; ctx.font = '900 52px ' + F_SERIF;
    ctx.fillText(ch.name, X, y);
    y += 46;
    ctx.fillStyle = SAGE_D; ctx.font = '700 29px ' + F_SERIF;
    y = drawWrapped(ctx, ch.slogan, X, y, CW, 40, 1) + 36;

    /* temperament bars 4 + character mini 3 */
    ctx.fillStyle = SUB; ctx.font = '800 21px ' + F_SANS;
    ctx.fillText('TEMPERAMENT  ·  기질 4축', X, y);
    y += 18;
    var t4 = ['NS', 'HA', 'RD', 'P'];
    var colW = (CW - 36) / 2;
    for (var k = 0; k < 4; k++) {
      var key = t4[k], meta = DP.temp.axes[key], v = S.tempPct[key];
      var col = k % 2, row = Math.floor(k / 2);
      var bx = X + col * (colW + 36), by = y + row * 58;
      ctx.fillStyle = meta.color; ctx.beginPath(); ctx.arc(bx + 9, by + 20, 7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = INK; ctx.font = '800 23px ' + F_SANS; ctx.fillText(meta.name, bx + 26, by + 28);
      var nw = ctx.measureText(meta.name).width;
      ctx.fillStyle = SUB; ctx.font = '700 19px ' + F_SANS; ctx.fillText(meta.short, bx + 26 + nw + 10, by + 28);
      ctx.textAlign = 'right'; ctx.fillStyle = meta.color; ctx.font = '900 25px ' + F_SERIF; ctx.fillText(String(v), bx + colW, by + 28); ctx.textAlign = 'left';
      roundRect(ctx, bx, by + 38, colW, 10, 5); ctx.fillStyle = SAND; ctx.fill();
      roundRect(ctx, bx, by + 38, Math.max(10, colW * v / 100), 10, 5); ctx.fillStyle = meta.color; ctx.fill();
    }
    y += 58 * 2 + 12;

    var c3 = ['SD', 'C', 'ST'];
    var c3w = CW / 3;
    for (var m = 0; m < 3; m++) {
      var ck = c3[m], cm = DP.temp.axes[ck], cv2 = S.tempPct[ck];
      var ccx = X + m * c3w;
      ctx.fillStyle = SUB; ctx.font = '700 19px ' + F_SANS;
      ctx.fillText(cm.name, ccx, y + 4);
      var nw2 = ctx.measureText(cm.name).width;
      ctx.fillStyle = cm.color; ctx.font = '900 25px ' + F_SERIF;
      ctx.fillText(String(cv2), ccx + nw2 + 10, y + 4);
      roundRect(ctx, ccx, y + 14, c3w - 26, 8, 4); ctx.fillStyle = SAND; ctx.fill();
      roundRect(ctx, ccx, y + 14, Math.max(8, (c3w - 26) * cv2 / 100), 8, 4); ctx.fillStyle = cm.color; ctx.fill();
    }
    y += 52;

    /* promise box */
    var py = Math.max(y + 12, 1188);
    var ph = 132;
    roundRect(ctx, X, py, CW, ph, 24); ctx.fillStyle = SAND; ctx.fill();
    ctx.strokeStyle = '#E2D6C4'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = TERRA_D; ctx.font = '800 20px ' + F_SANS;
    ctx.fillText('나의 한마디 약속', X + 28, py + 40);
    var pr = S.promise && S.promise.trim() ? ('“' + S.promise.trim() + '”') : '“이 캐릭터의 슈퍼파워를 오늘 한 번 써 보겠습니다.”';
    ctx.fillStyle = INK; ctx.font = '700 29px ' + F_SANS;
    drawWrapped(ctx, pr, X + 28, py + 86, CW - 56, 40, 2);

    /* footer */
    ctx.fillStyle = MUTE; ctx.font = '600 19px ' + F_SANS;
    ctx.textAlign = 'center';
    ctx.fillText('IPIP-NEO-120 (Big Five) · 5축 성향 · 7축 기질 모형 기반  ·  HI lab 에이치아이랩', W / 2, H - 76);
    ctx.textAlign = 'left';

    ctx.canvas.toBlob(function (blob) {
      if (!blob) { toast('이미지를 만들지 못했어요'); return; }
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = '성향기질_통합캐릭터_' + ch.name.replace(/\s+/g, '') + '_' + t.code + '.png';
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1600);
      toast('캐릭터 카드 PNG를 저장했어요 (사진첩·다운로드 확인)');
    }, 'image/png');
  }

  /* ---------------- 지난 결과 다시 보기 ---------------- */
  function restoreLast() {
    var last = lsGet('last');
    if (!last || !last.ans) return;
    var mode = last.mode === 'deep' ? 'deep' : 'quick';
    S.mode = mode; S.qs = DP.buildQuestions(mode);
    S.n1 = mode === 'deep' ? 60 : 40; S.n2 = mode === 'deep' ? 120 : 40; S.total = S.n1 + S.n2;
    S.ans = last.ans.slice(0, S.total);
    S.nick = last.nick || S.nick; S.group = last.group || ''; S.promise = last.promise || '';
    S.respId = last.respId || ('r' + Date.now().toString(36));
    var p1 = S.ans.slice(0, S.n1), p2 = S.ans.slice(S.n1);
    var t = DP.scoreTraits(p1);
    var ipip = null, tempPct = null;
    if (mode === 'deep') { ipip = DP.scoreIPIP(p2); tempPct = ipip ? DP.tempFromIPIP(ipip) : null; }
    else tempPct = DP.scoreTempQuick(p2);
    if (!t || !tempPct) { toast('지난 결과를 불러오지 못했어요'); return; }
    S.traits = t; S.tempPct = tempPct; S.ipip = ipip; S.resolved = DP.resolve(t, tempPct, ipip);
    /* 같은 respId로 다시 보내면 같은 노드에 덮어쓰므로 중복 집계되지 않아요 */
    var prof = lsGet('profile');
    S.share = !(prof && prof.share === false);
    $('shareChk').checked = S.share;
    S.sub = null; S.submitting = false;
    S.tab = 1; S.domain = 'care';
    renderResult(); showScreen('result');
  }

  /* ---------------- 초기화 ---------------- */
  function init() {
    initSession();
    setTopH();
    window.addEventListener('resize', setTopH);
    var prof = lsGet('profile');
    if (prof && typeof prof === 'object') {
      S.nick = prof.nick || ''; S.group = prof.group || '';
      S.share = prof.share !== false;
      $('nick').value = S.nick; $('grp').value = S.group; $('shareChk').checked = S.share;
    }
    $('resumeBtn').addEventListener('click', function () {
      var mode = this.dataset.mode === 'deep' ? 'deep' : 'quick';
      readForm();
      if (!S.nick) { toast('별명(또는 번호)을 먼저 적어 주세요'); $('nick').focus(); return; }
      startMode(mode, false);
    });
    $('discardBtn').addEventListener('click', function () {
      var pq = lsGet('progress.quick'), pd = lsGet('progress.deep');
      var m = (pd && (!pq || (pd.ts || 0) > (pq.ts || 0))) ? 'deep' : 'quick';
      lsDel('progress.' + m); renderStartState(); toast('저장된 답을 지웠어요');
    });
    $('lastBtn').addEventListener('click', function () { restoreLast(); });
    renderStartState();
    showScreen('start');
  }
  init();
})();
