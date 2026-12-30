/* ============================================================================
   MBTI 심화 5축 진단 — 참가자 앱 (캐릭터 없음 · 타이포그래피 리포트)
   - 60문항(5축 × 12) 5점 리커트 · 10문항 × 6쪽 · localStorage 자동 저장
   - 결과: 유형 코드(+A/-T) · 5축 스펙트럼 · 유형 상세 · 어르신 갈등 3상황 반응 · PNG 카드
   - Firebase: mbti_pro_sessions/{세션}/responses/{respId}  (요약 점수만, 원응답 미전송)
   ========================================================================== */
(function () {
  'use strict';
  var FB = 'https://hi-lab-34a5e-default-rtdb.asia-southeast1.firebasedatabase.app';
  var LSP = 'hilab.mbti.v1.';
  var TOTAL = 60, PER_PAGE = 10, NPAGES = 6;

  var S = {
    ans: [], page: 0, nick: '', group: '', share: true, session: '',
    respId: '', sub: null, submitting: false, scores: null, selType: null, started: false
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
  function pad2(n) { return ('0' + n).slice(-2); }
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

  /* ---------------- 화면 전환 ---------------- */
  function showScreen(name) {
    var map = { start: 'scStart', test: 'scTest', load: 'scLoad', result: 'scResult' };
    ['scStart', 'scTest', 'scLoad', 'scResult'].forEach(function (id) { $(id).classList.toggle('hide', id !== map[name]); });
    scrollTopNow();
  }

  /* ---------------- 문항 구성 ---------------- */
  var Q = [];
  (function buildQuestions() {
    var m = window.MP;
    for (var k = 0; k < 12; k++) {
      for (var i = 0; i < m.axisOrder.length; i++) {
        var a = m.axisOrder[i];
        Q.push({ axis: a, idx: k, key: (k % 2 === 0) ? 'L' : 'R', text: m.items[a][k] });
      }
    }
  })();
  function countAns() { var c = 0; for (var i = 0; i < Q.length; i++) if (S.ans[i]) c++; return c; }

  /* ---------------- 시작 상태 ---------------- */
  function initSession() {
    var s = '';
    try { s = new URLSearchParams(location.search).get('s') || ''; } catch (e) {}
    if (!/^[A-Za-z0-9_-]{2,32}$/.test(s)) s = todayCode();
    S.session = s;
    $('sesCode').textContent = s;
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
    if (prog && prog.ans && prog.ans.length === TOTAL) {
      for (var i = 0; i < TOTAL; i++) if (prog.ans[i]) n++;
    }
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
        $('lastTitle').textContent = '지난 결과가 있어요 — ' + sc.code + ' · ' + window.MP.types[sc.base].name;
        $('lastDesc').textContent = fmtDate(last.ts) + ' 검사 결과를 다시 볼 수 있어요.';
      } else $('lastBox').classList.add('hide');
    } else $('lastBox').classList.add('hide');
  }

  $('startBtn').addEventListener('click', function () {
    readForm();
    if (!S.nick) { $('startErr').textContent = '별명(번호)을 입력해 주세요. 결과 카드에 이 이름이 표시돼요.'; $('nick').focus(); return; }
    $('startErr').textContent = '';
    var prog = lsGet('progress');
    var n = 0; if (prog && prog.ans) for (var i = 0; i < TOTAL; i++) if (prog.ans[i]) n++;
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
    S.selType = null;
    S.scores = score(S.ans);
    renderResult();
    showScreen('result');
    updateSubState();
  });

  function startFresh() {
    S.ans = new Array(TOTAL).fill(0); S.page = 0; S.respId = ''; S.sub = null; S.started = true;
    lsDel('progress'); lsDel('last');
    saveProgress();
    showScreen('test'); renderPage();
  }
  function resumeProgress(p) {
    S.ans = (p.ans || []).slice(0, TOTAL); while (S.ans.length < TOTAL) S.ans.push(0);
    S.page = Math.min(NPAGES - 1, Math.max(0, p.page || 0));
    S.respId = p.respId || ''; S.sub = null; S.started = true;
    saveProgress();
    showScreen('test'); renderPage();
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
    var start = S.page * PER_PAGE;
    var html = '';
    for (var j = 0; j < PER_PAGE; j++) {
      var i = start + j, q = Q[i];
      if (!q) break;
      var v = S.ans[i] || 0;
      var btns = '';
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
    var card = b.closest('.qcard');
    card.classList.remove('need');
    var bs = card.querySelectorAll('.likert button');
    for (var k = 0; k < bs.length; k++) bs[k].classList.toggle('on', Number(bs[k].getAttribute('data-v')) === v);
    saveProgress(); updateProgress();
    // 다음 미응답 문항으로 부드럽게 안내
    var nx = -1;
    for (var n = i + 1; n < S.page * PER_PAGE + PER_PAGE && n < TOTAL; n++) { if (!S.ans[n]) { nx = n; break; } }
    if (nx >= 0) {
      setTimeout(function () { var el = $('q' + nx); if (el && el.getBoundingClientRect().top > window.innerHeight - 220) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 140);
    }
  });
  $('btnPrev').addEventListener('click', function () {
    if (S.page <= 0) return;
    S.page--; saveProgress(); renderPage(); scrollTopNow();
  });
  $('btnNext').addEventListener('click', function () {
    var start = S.page * PER_PAGE, missing = [];
    for (var j = 0; j < PER_PAGE; j++) { var i = start + j; if (i < TOTAL && !S.ans[i]) missing.push(i); }
    if (missing.length) {
      missing.forEach(function (i) { var el = $('q' + i); if (el) el.classList.add('need'); });
      var first = $('q' + missing[0]); if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
      toast('아직 답하지 않은 문항이 ' + missing.length + '개 있어요');
      return;
    }
    if (S.page < NPAGES - 1) { S.page++; saveProgress(); renderPage(); scrollTopNow(); }
    else finishTest();
  });

  /* ---------------- 채점 ---------------- */
  function clarityKey(c) { return c >= 60 ? 'very' : (c >= 30 ? 'clear' : 'balanced'); }
  function score(ans) {
    var m = window.MP, out = { axes: {}, detail: [] };
    for (var i = 0; i < Q.length; i++) { var vv = Number(ans[i]); if (!(vv >= 1 && vv <= 5)) return null; }
    for (var a = 0; a < m.axisOrder.length; a++) {
      var key = m.axisOrder[a], meta = m.axes[key], sumLeft = 0, n = 0;
      for (var qi = 0; qi < Q.length; qi++) {
        var q = Q[qi]; if (q.axis !== key) continue;
        var v = Number(ans[qi]); sumLeft += (q.key === 'L') ? v : (6 - v); n++;
      }
      var leftPct = clamp(Math.round((sumLeft - n) / (4 * n) * 100), 0, 100);
      var rightPct = 100 - leftPct;
      var pick = leftPct >= 50 ? meta.left : meta.right;
      var clarity = Math.round(Math.abs(leftPct - 50) * 2);
      var ck = clarityKey(clarity);
      var o = {
        key: key, left: meta.left, right: meta.right, leftName: meta.leftName, rightName: meta.rightName,
        leftShort: meta.leftShort, rightShort: meta.rightShort, leftPct: leftPct, rightPct: rightPct,
        pick: pick, pickName: pick === meta.left ? meta.leftName : meta.rightName,
        pickDesc: pick === meta.left ? meta.leftDesc : meta.rightDesc,
        pickLong: pick === meta.left ? meta.leftLong : meta.rightLong,
        conflict: pick === meta.left ? meta.conflictLeft : meta.conflictRight,
        clarity: clarity, clarityKey: ck, clarityLabel: m.clarity[ck].label, clarityDesc: m.clarity[ck].desc, n: n
      };
      out.axes[key] = o; out.detail.push(o);
    }
    out.base = out.axes.EI.pick + out.axes.SN.pick + out.axes.TF.pick + out.axes.JP.pick;
    out.at = out.axes.AT.pick;
    out.code = out.base + '-' + out.at;
    return out;
  }

  function finishTest() {
    S.scores = score(S.ans);
    if (!S.scores) { toast('채점에 실패했어요. 답을 다시 확인해 주세요.'); return; }
    if (!S.respId) S.respId = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    S.selType = S.scores.base;
    S.sub = null;
    lsSet('last', { ans: S.ans.slice(), ts: Date.now(), nick: S.nick, group: S.group, respId: S.respId });
    lsDel('progress'); S.started = false;
    showScreen('load');
    setTimeout(function () {
      S.scores = score(S.ans);
      renderResult(); showScreen('result');
      updateSubState();
      if (S.share) submitResult();
    }, 850);
  }

  /* ---------------- 결과 렌더 ---------------- */
  function renderResult() {
    var sc = S.scores, m = window.MP, type = m.types[sc.base], at = m.atSummary[sc.at];
    $('resWho').innerHTML = '<b>' + esc(S.nick || '익명') + '</b> 님의 MBTI 심화 결과' + (S.group ? ' · ' + esc(S.group) : '') + ' · 60문항';
    var html = '';

    /* ① 내 유형 */
    var codeHtml = '';
    for (var i = 0; i < 4; i++) codeHtml += sc.base.charAt(i);
    codeHtml += '<span class="at">-' + sc.at + '</span>';
    html += '<section class="rsec" id="secType">'
      + '<span class="rlabel">① 내 유형</span>'
      + '<div class="typehero">'
      + '<div class="th-top"><span class="th-kick">MY MBTI DEEP TYPE</span><span class="th-grp">' + esc(m.groups[type.group].name) + ' · ' + esc(m.groups[type.group].tagline) + '</span></div>'
      + '<div class="bigcode">' + codeHtml + '</div>'
      + '<div class="typename">' + esc(type.name) + '</div>'
      + '<p class="typeone">' + esc(type.oneLiner) + '</p>'
      + '<div class="typechips"><span><b>' + sc.axes.EI.pick + '</b> ' + sc.axes.EI.leftPct + '%</span><span><b>' + sc.axes.SN.pick + '</b> ' + (sc.axes.SN.pick === sc.axes.SN.left ? sc.axes.SN.leftPct : sc.axes.SN.rightPct) + '%</span><span><b>' + sc.axes.TF.pick + '</b> ' + (sc.axes.TF.pick === sc.axes.TF.left ? sc.axes.TF.leftPct : sc.axes.TF.rightPct) + '%</span><span><b>' + sc.axes.JP.pick + '</b> ' + (sc.axes.JP.pick === sc.axes.JP.left ? sc.axes.JP.leftPct : sc.axes.JP.rightPct) + '%</span><span><b>' + sc.at + '</b> ' + (sc.at === 'A' ? '자기확신' : '민감성') + '</span></div>'
      + '</div></section>';

    /* ② 5축 스펙트럼 */
    html += '<section class="rsec" id="secAxes"><span class="rlabel">② 5축 스펙트럼</span>'
      + '<p class="sec-sub" style="margin-top:8px">각 축은 양쪽 성향이 <b>0~100%</b>로 어떻게 나뉘는지 보여 줘요. <b>선명도</b>가 높을수록 한쪽 성향이 또렷하고, 50% 가까이는 상황에 따라 양쪽을 오가는 균형형이에요.</p>';
    sc.detail.forEach(function (a) {
      var meta = m.axes[a.key], winL = a.pick === a.left, seenPct = a.clarity;
      html += '<div class="axis-card">'
        + '<div class="ah"><div class="an">' + a.leftShort + ' ↔ ' + a.rightShort + '<small>' + meta.left + ' / ' + meta.right + '</small></div>'
        + '<span class="clarity ' + a.clarityKey + '">선명도 ' + seenPct + ' · ' + a.clarityLabel + '</span></div>'
        + '<div class="duel">'
        + '<div class="side' + (winL ? ' win' : '') + '"><b>' + a.left + ' ' + a.leftPct + '%</b>' + a.leftName + ' · ' + esc(meta.leftTag) + '</div>'
        + '<div class="mid">' + esc(a.clarityDesc) + '</div>'
        + '<div class="side r' + (!winL ? ' win' : '') + '"><b>' + a.rightPct + '% ' + a.right + '</b>' + a.rightName + ' · ' + esc(meta.rightTag) + '</div>'
        + '</div>'
        + '<div class="bidbar"><i class="l" style="width:' + a.leftPct + '%"></i><i class="r" style="width:' + a.rightPct + '%"></i></div>'
        + '<p class="pdesc"><b>' + a.pick + ' ' + esc(a.pickName) + '</b> — ' + esc(a.pickLong) + '</p>'
        + '<div class="pconflict"><b>갈등 순간 이 축은?</b> ' + esc(a.conflict) + '</div>'
        + '</div>';
    });
    html += '</section>';

    /* ③ 유형 상세 */
    html += '<section class="rsec" id="secDetail"><span class="rlabel">③ 내 유형 상세</span>'
      + '<div class="two-col">'
      + '<div class="box strength"><h4>💪 나의 강점 3</h4><ul>' + type.strengths.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ul></div>'
      + '<div class="box stress"><h4>🌧️ 스트레스 받을 때</h4><p>' + esc(type.stress) + '</p></div>'
      + '<div class="box misread"><h4>🙄 흔한 오해</h4><p>' + esc(type.misread) + '</p></div>'
      + '<div class="box recharge"><h4>🔋 에너지 충전법</h4><p>' + esc(type.recharge) + '</p></div>'
      + '</div>'
      + '<div class="atbox"><div class="ath"><span class="at-badge">' + sc.at + '</span><b>-A / -T 결합 해석 — ' + esc(at.name) + '</b><small>' + (sc.at === 'A' ? '자기확신형 · 여유와 회복력' : '민감형 · 예민한 성장 엔진') + '</small></div>'
      + '<div class="atpair">'
      + '<div class="atcard' + (sc.at === 'A' ? ' on' : '') + '"><div class="ab">' + sc.base + '-A · 자기확신형' + (sc.at === 'A' ? ' (나)' : '') + '</div><p>' + esc(type.atA) + '</p></div>'
      + '<div class="atcard' + (sc.at === 'T' ? ' on' : '') + '"><div class="ab">' + sc.base + '-T · 민감형' + (sc.at === 'T' ? ' (나)' : '') + '</div><p>' + esc(type.atT) + '</p></div>'
      + '</div></div>'
      + '<div class="box" style="margin-top:10px"><h4>📝 유형 이야기</h4><p>' + esc(type.desc) + '</p></div>'
      + '</section>';

    /* ④ 갈등 3상황 */
    var opts = '';
    [['E 외향 8유형', m.eOrder], ['I 내향 8유형', m.iOrder]].forEach(function (g) {
      opts += '<optgroup label="' + g[0] + '">';
      g[1].forEach(function (c) { opts += '<option value="' + c + '">' + c + ' · ' + esc(m.types[c].name) + (c === sc.base ? ' (내 유형)' : '') + '</option>'; });
      opts += '</optgroup>';
    });
    html += '<section class="rsec" id="secSit"><span class="rlabel">④ 어르신 갈등 3상황 × 내 유형</span>'
      + '<p class="sec-sub" style="margin-top:8px">교안과 <b>똑같은 3개 상황</b>이에요. 내 유형의 속마음·반응·주의점과 바로 쓸 수 있는 추천 멘트를 확인하세요. 다른 유형도 골라서 비교해 볼 수 있어요.</p>'
      + '<div class="sit-head"><div class="selwrap"><label for="sitType">유형 골라 보기</label><select id="sitType">' + opts + '</select></div></div>'
      + '<div id="sitHost"></div>'
      + '</section>';

    /* ⑤ 저장 */
    html += '<section class="rsec" id="secSave"><div class="savecard"><h3>결과 카드 저장 &amp; 다시 보내기</h3>'
      + '<p>캐릭터 그림 없이 유형·5축 스펙트럼·강점·3상황 한 줄이 담긴 깔끔한 리포트 카드(PNG)로 저장해요.</p>'
      + '<div class="save-row"><button class="btn coral" id="btnPng" type="button">📸 결과 카드 저장 (PNG)</button>'
      + '<button class="btn soft" id="btnResend" type="button">📤 다시 보내기</button>'
      + '<button class="btn ghost" id="btnRestart" type="button">↺ 새로 검사</button></div>'
      + '</div></section>';

    $('resBody').innerHTML = html;
    $('sitType').value = S.selType || sc.base;
    renderSituations(S.selType || sc.base);
    $('sitType').addEventListener('change', function () { S.selType = this.value; renderSituations(S.selType); });
  }

  function renderSituations(code) {
    var m = window.MP, sc = S.scores;
    var isOwn = code === sc.base;
    var html = '';
    if (!isOwn) {
      html += '<div class="notown"><span>지금 <b>' + code + '</b> 유형을 보고 있어요. (내 유형: ' + sc.base + ')</span><button type="button" id="backOwn">내 유형으로 돌아가기</button></div>';
    }
    m.situations.forEach(function (s) {
      var r = m.resp[s.id][code];
      html += '<div class="sit">'
        + '<div class="sh"><span class="se">' + esc(s.badge) + '</span><b>' + esc(s.title) + '</b><span class="clarity clear">' + code + ' · ' + esc(m.types[code].name) + '</span></div>'
        + '<div class="quote">“' + esc(s.quote) + '”</div>'
        + '<p class="scene">' + esc(s.scene) + '</p>'
        + '<div class="sblk think"><h5>💭 속마음 (머릿속 첫 생각)</h5><p>“' + esc(r.think) + '”</p></div>'
        + '<div class="sblk react"><h5>🗣️ 반응 · 말투</h5><p>' + esc(r.react) + '</p></div>'
        + '<div class="sblk watch"><h5>⚠️ 주의 1줄</h5><p>' + esc(r.watch) + '</p></div>'
        + '<div class="sblk say"><div style="flex:1"><h5>💬 추천 멘트</h5><p>' + esc(r.say) + '</p></div><button class="copybtn" type="button" data-copy="' + esc(r.say) + '">복사</button></div>'
        + '</div>';
    });
    $('sitHost').innerHTML = html;
    var back = $('backOwn'); if (back) back.addEventListener('click', function () { S.selType = sc.base; $('sitType').value = sc.base; renderSituations(sc.base); });
    Array.prototype.forEach.call($('sitHost').querySelectorAll('.copybtn'), function (b) {
      b.addEventListener('click', function () {
        copyText(b.getAttribute('data-copy') || '').then(function () {
          b.classList.add('done'); b.textContent = '복사됨 ✓'; toast('추천 멘트를 복사했어요');
          setTimeout(function () { b.classList.remove('done'); b.textContent = '복사'; }, 1800);
        }, function () { toast('복사가 안 되면 길게 눌러 선택해 주세요'); });
      });
    });
  }

  $('resBody').addEventListener('click', function (e) {
    var t = e.target.closest('button'); if (!t) return;
    if (t.id === 'btnPng') drawCard();
    else if (t.id === 'btnResend') resend();
    else if (t.id === 'btnRestart') restart();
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
    var sc = S.scores, m = window.MP, type = m.types[sc.base];
    var axes = {};
    m.axisOrder.forEach(function (k) { axes[k] = sc.axes[k].leftPct; });
    return {
      v: 1, app: 'mbti-pro', nick: S.nick || '익명', group: S.group || '', session: S.session,
      ts: Date.now(), isDemo: false,
      mbti: { code: sc.code, base: sc.base, at: sc.at, axes: axes, typeName: type.name, group: type.group }
    };
  }
  function submitResult(silent) {
    if (!S.share) { updateSubState(); return; }
    if (!S.respId) S.respId = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    if (S.submitting) return;
    S.submitting = true; updateSubState();
    var url = FB + '/mbti_pro_sessions/' + encodeURIComponent(S.session) + '/responses/' + encodeURIComponent(S.respId) + '.json';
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
        S.sub = { ok: false, ts: Date.now() };
        updateSubState(); if (!silent) toast('전달 실패 — 결과는 이 기기에 그대로 있어요');
      });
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

  /* ---------------- PNG 리포트 카드 (1080×1920, 타이포그래피) ---------------- */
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
    var sc = S.scores, m = window.MP, type = m.types[sc.base], base = sc.base;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#F8F7F4'; ctx.fillRect(0, 0, W, H);

    // ---- 헤더 (딥네이비, 0~400) ----
    ctx.fillStyle = '#1E3A5F'; ctx.fillRect(0, 0, W, 400);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#FFB49D'; ctx.font = '800 26px ' + FONT_STACK; ctx.fillText('HI lab · MBTI 심화 5축 진단', 68, 64);
    ctx.fillStyle = '#FFFFFF'; ctx.font = '900 138px ' + FONT_STACK; ctx.fillText(base, 60, 202);
    var codeW = ctx.measureText(base).width;
    ctx.fillStyle = '#FFB49D'; ctx.font = '900 88px ' + FONT_STACK; ctx.fillText('-' + sc.at, 60 + codeW + 8, 202);
    ctx.fillStyle = '#FFFFFF'; ctx.font = '900 46px ' + FONT_STACK; ctx.fillText(type.name, 66, 268);
    ctx.fillStyle = '#DCE7F2'; ctx.font = '600 27px ' + FONT_STACK;
    drawWrapped(ctx, type.oneLiner, 66, 318, 948, 36, 2);
    ctx.fillStyle = '#9AB6D2'; ctx.font = '700 22px ' + FONT_STACK;
    ctx.fillText('공개 이론 기반 자체 심화 진단 · ' + sc.code + ' · 5축 60문항', 66, 384);

    // ---- 5축 스펙트럼 카드 (416~992) ----
    var y0 = 416;
    ctx.fillStyle = '#FFFFFF'; roundRect(ctx, 48, y0, 984, 576, 30); ctx.fill();
    ctx.fillStyle = '#1A202C'; ctx.font = '900 34px ' + FONT_STACK; ctx.fillText('5축 스펙트럼', 80, y0 + 48);
    ctx.fillStyle = '#718096'; ctx.font = '600 21px ' + FONT_STACK; ctx.textAlign = 'right'; ctx.fillText('선명도 0~100 · 50%는 균형', 1000, y0 + 46); ctx.textAlign = 'left';
    var rows = sc.detail;
    for (var i = 0; i < rows.length; i++) {
      var a = rows[i], yy = y0 + 80 + i * 94;
      ctx.fillStyle = '#1A202C'; ctx.font = '800 24px ' + FONT_STACK; ctx.textAlign = 'left';
      ctx.fillText(a.left + ' ' + a.leftName, 80, yy + 2);
      ctx.textAlign = 'right'; ctx.fillText(a.rightName + ' ' + a.right, 1000, yy + 2); ctx.textAlign = 'left';
      ctx.fillStyle = '#E9EEF4'; roundRect(ctx, 80, yy + 14, 920, 24, 12); ctx.fill();
      var lw = Math.max(8, Math.min(912, Math.round(920 * a.leftPct / 100)));
      ctx.fillStyle = '#1E3A5F'; roundRect(ctx, 80, yy + 14, lw, 24, 12); ctx.fill();
      ctx.fillStyle = '#D95D39'; roundRect(ctx, 80 + lw, yy + 14, Math.max(8, 920 - lw), 24, 12); ctx.fill();
      ctx.fillStyle = '#1E3A5F'; ctx.font = '900 23px ' + FONT_STACK; ctx.fillText(a.leftPct + '%', 80, yy + 68);
      ctx.textAlign = 'right'; ctx.fillStyle = '#B8431F'; ctx.fillText(a.rightPct + '%', 1000, yy + 68);
      ctx.textAlign = 'center'; ctx.fillStyle = '#4A5568'; ctx.font = '700 20px ' + FONT_STACK;
      ctx.fillText(a.pick + ' ' + a.pickName + ' · 선명도 ' + a.clarity + ' ' + a.clarityLabel, 540, yy + 67);
      ctx.textAlign = 'left';
    }

    // ---- 강점 카드 (1008~1226) ----
    var y1 = 1008;
    ctx.fillStyle = '#FFFFFF'; roundRect(ctx, 48, y1, 984, 218, 30); ctx.fill();
    ctx.fillStyle = '#D95D39'; ctx.font = '900 25px ' + FONT_STACK; ctx.fillText('나의 강점 3', 80, y1 + 42);
    for (var s = 0; s < type.strengths.length; s++) {
      var ly = y1 + 82 + s * 42;
      ctx.fillStyle = '#D95D39'; ctx.beginPath(); ctx.arc(92, ly - 8, 5.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#1A202C'; ctx.font = '700 25px ' + FONT_STACK; ctx.fillText(type.strengths[s], 112, ly);
    }

    // ---- 상황 3개 카드 (1242~1854) ----
    var y2 = 1242;
    ctx.fillStyle = '#FFFFFF'; roundRect(ctx, 48, y2, 984, 612, 30); ctx.fill();
    ctx.fillStyle = '#1E3A5F'; ctx.font = '900 26px ' + FONT_STACK; ctx.fillText('어르신 갈등 3상황 — ' + base + '의 머릿속', 80, y2 + 42);
    var sy = y2 + 88;
    for (var k = 0; k < m.situations.length; k++) {
      var st = m.situations[k], r = m.resp[st.id][base];
      ctx.fillStyle = '#FBEAE3'; roundRect(ctx, 76, sy - 28, 928, 164, 18); ctx.fill();
      ctx.fillStyle = '#B8431F'; ctx.font = '900 22px ' + FONT_STACK; ctx.fillText(st.badge + ' ' + st.title, 96, sy);
      ctx.fillStyle = '#7A2E16'; ctx.font = '800 22px ' + FONT_STACK;
      var ny = drawWrapped(ctx, '속마음 “' + r.think + '”', 96, sy + 30, 888, 27, 2);
      ctx.fillStyle = '#4A5568'; ctx.font = '600 21px ' + FONT_STACK;
      drawWrapped(ctx, '반응 ' + r.react, 96, ny + 2, 888, 26, 2);
      sy += 170;
    }

    // ---- 푸터 ----
    ctx.fillStyle = '#718096'; ctx.font = '600 21px ' + FONT_STACK; ctx.textAlign = 'center';
    ctx.fillText('HI lab · 에이치아이랩 · 공개 이론 기반 자체 심화 진단(교육·코칭용)', W / 2, 1892); ctx.textAlign = 'left';

    cv.toBlob(function (blob) {
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a'); a.href = url; a.download = 'MBTI_심화_결과_' + sc.code + '.png';
      document.body.appendChild(a); a.click();
      toast('결과 카드를 PNG로 저장했어요');
      setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1500);
    }, 'image/png');
  }

  /* ---------------- 초기화 ---------------- */
  function init() {
    initSession();
    S.ans = new Array(TOTAL).fill(0);
    $('copyNote1').textContent = window.MP.copyrightNote;
    var prof = lsGet('profile');
    if (prof) {
      S.nick = prof.nick || ''; S.group = prof.group || ''; S.share = prof.share !== false;
      $('nick').value = S.nick; $('grp').value = S.group; $('shareChk').checked = S.share;
    }
    renderStartState();
  }
  init();
})();
