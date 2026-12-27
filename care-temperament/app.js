/* ============================================================================
   돌봄소통 통합 기질검사 · 참가자 화면 로직
   - 모든 계산·저장은 이 기기(localStorage) 안에서
   - '강사님께 보내기'를 선택했을 때만 요약 결과를 Firebase로 전송
   ========================================================================== */
(function () {
  'use strict';
  var FB = 'https://hi-lab-34a5e-default-rtdb.asia-southeast1.firebasedatabase.app';
  var LS = {
    tci: 'care.tci.v1', mbti: 'care.mbti.v1', disc: 'care.disc.v1',
    promise: 'care.promise.v1', nick: 'care.nick.v1', group: 'care.group.v1',
    resp: 'care.resp.v1', sub: 'care.sub.v1'
  };
  var qs = new URLSearchParams(location.search);
  var SESSION = (qs.get('s') || 'today').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || 'today';

  var S = {
    tci: [], mbti: [], disc: [],
    promise: '', nick: '', group: '', respId: '', sub: null,
    idx: { tci: 0, mbti: 0, disc: 0 }
  };

  var LEVEL = { high: '높음', mid: '보통', low: '낮음' };
  var SCALE = ['전혀 아니다', '별로 아니다', '보통이다', '그렇다', '매우 그렇다'];
  var COLORS = { NS: '#C79A28', HA: '#3C6D8C', RD: '#D97757', P: '#2E6F62', SD: '#5A8B7D', C: '#A9703F', ST: '#7C6A9E' };

  /* ---------------- 저장 ---------------- */
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }
  function load() {
    try { var a = JSON.parse(lsGet(LS.tci) || '[]'); if (Array.isArray(a)) S.tci = a; } catch (e) {}
    try { var b = JSON.parse(lsGet(LS.mbti) || '[]'); if (Array.isArray(b)) S.mbti = b; } catch (e) {}
    try { var c = JSON.parse(lsGet(LS.disc) || '[]'); if (Array.isArray(c)) S.disc = c; } catch (e) {}
    S.promise = lsGet(LS.promise) || '';
    S.nick = lsGet(LS.nick) || '';
    S.group = lsGet(LS.group) || '';
    S.respId = lsGet(LS.resp) || '';
    try { S.sub = JSON.parse(lsGet(LS.sub) || 'null'); } catch (e) { S.sub = null; }
    if (!S.respId) { S.respId = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); lsSet(LS.resp, S.respId); }
  }
  function ensureLen(arr, n) {
    var out = arr.slice(0, n);
    while (out.length < n) out.push(null);
    return out;
  }
  function save(t) {
    if (t === 'tci') lsSet(LS.tci, JSON.stringify(S.tci));
    if (t === 'mbti') lsSet(LS.mbti, JSON.stringify(S.mbti));
    if (t === 'disc') lsSet(LS.disc, JSON.stringify(S.disc));
  }
  function answered(a, n) { return a && a.length === n && a.every(function (x) { return !!x; }); }

  var R = {};
  function recompute() {
    R.tci = CARE.scoreTCI(answered(S.tci, CARE.tciQuestions.length) ? S.tci : null);
    R.mbti = CARE.scoreMBTI(answered(S.mbti, CARE.mbtiQuestions.length) ? S.mbti : null);
    R.disc = CARE.scoreDiSC(answered(S.disc, CARE.discQuestions.length) ? S.disc : null);
    R.desc = CARE.describe({ tci: R.tci, mbti: R.mbti, disc: R.disc });
  }

  /* ---------------- 화면 이동 ---------------- */
  var VIEWS = ['start', 'tci', 'mbti', 'disc', 'guide'];
  var cur = 'start';
  function show(v) {
    cur = v;
    VIEWS.forEach(function (k) {
      var el = document.getElementById('v-' + k);
      if (el) el.classList.toggle('hide', k !== v);
    });
    var map = { tci: 'tci', mbti: 'mbti', disc: 'disc', guide: 'guide' };
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-tab') === map[v]);
      b.setAttribute('aria-current', b.getAttribute('data-tab') === map[v] ? 'true' : 'false');
    });
    window.scrollTo(0, 0);
    if (v === 'tci') renderTCI();
    if (v === 'mbti') renderMBTI();
    if (v === 'disc') renderDISC();
    if (v === 'guide') renderGuide();
    if (v === 'start') renderStart();
    tick();
  }

  function tick() {
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (b) {
      var k = b.getAttribute('data-tab');
      var done = (k === 'tci' && !!R.tci) || (k === 'mbti' && !!R.mbti) || (k === 'disc' && !!R.disc) ||
                 (k === 'guide' && !!(R.tci && R.mbti && R.disc));
      b.classList.toggle('done', done);
    });
  }

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function toast(msg) {
    var t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove('show'); }, 2400);
  }
  var modalCb = null;
  function ask(title, text, okLabel, cb) {
    document.getElementById('mtitle').textContent = title;
    document.getElementById('mtext').textContent = text;
    document.getElementById('mOk').textContent = okLabel || '확인';
    modalCb = cb;
    document.getElementById('modal').classList.add('show');
  }
  document.getElementById('mCancel').addEventListener('click', function () {
    document.getElementById('modal').classList.remove('show'); modalCb = null;
  });
  document.getElementById('mOk').addEventListener('click', function () {
    document.getElementById('modal').classList.remove('show');
    var cb = modalCb; modalCb = null; if (cb) cb();
  });

  /* ---------------- 시작 화면 ---------------- */
  function renderStart() {
    var items = [
      { k: 'tci', n: '①', t: 'TCI 기질·성격', s: '28문항 · 약 4~5분', done: !!R.tci },
      { k: 'mbti', n: '②', t: 'MBTI 64형', s: '18문항 · 약 2~3분', done: !!R.mbti },
      { k: 'disc', n: '③', t: 'DiSC 행동유형', s: '12문항 · 약 1~2분', done: !!R.disc },
      { k: 'guide', n: '④', t: '나의 소통 설명서', s: '3종 통합 · 실전 대사', done: !!(R.tci || R.mbti || R.disc) }
    ];
    document.getElementById('startCards').innerHTML = items.map(function (it) {
      return '<button class="scard' + (it.done ? ' done' : '') + '" data-go="' + it.k + '">' +
        '<span class="num">' + it.n + '</span>' +
        '<span class="tx"><b>' + it.t + '</b><small>' + it.s + '</small></span>' +
        '<span class="st">' + (it.done ? '완료 ✓' : '미완료') + '</span></button>';
    }).join('');
  }

  /* ---------------- 퀴즈 공통 ---------------- */
  function quizHTML(kind, n, total, qtext, qsub, bodyHTML) {
    var pct = Math.round((n + 1) / total * 100);
    return '<div class="qwrap">' +
      '<div class="qmeta"><span class="pill">' + kind + '</span><span class="cnt"><b>' + (n + 1) + '</b> / ' + total + '</span></div>' +
      '<div class="bar"><i style="width:' + pct + '%"></i></div>' +
      '<h2 class="qtext">' + qtext + '</h2>' +
      (qsub ? '<p class="qsub">' + qsub + '</p>' : '') +
      bodyHTML +
      (n > 0 ? '<button class="backbtn" data-back="1">← 이전 문항</button>' : '') +
      '</div>';
  }

  /* ================= ① TCI ================= */
  function renderTCI() {
    var qbox = document.getElementById('tciQuiz'), rbox = document.getElementById('tciResult');
    if (R.tci) { qbox.classList.add('hide'); rbox.classList.remove('hide'); rbox.innerHTML = tciResultHTML(); return; }
    qbox.classList.remove('hide'); rbox.classList.add('hide');
    S.tci = ensureLen(S.tci, CARE.tciQuestions.length);
    var i = Math.min(S.idx.tci, CARE.tciQuestions.length - 1);
    var q = CARE.tciQuestions[i];
    var opts = SCALE.map(function (lab, k) {
      var v = k + 1;
      return '<button data-v="' + v + '"' + (S.tci[i] === v ? ' class="on"' : '') + '><i>' + v + '</i>' + lab + '</button>';
    }).join('');
    qbox.innerHTML = quizHTML('기질 탐색', i, CARE.tciQuestions.length, esc(q.q), '지금의 나와 가장 가까운 쪽을 골라 주세요.',
      '<div class="opts">' + opts + '</div>');
    bindQuiz(qbox, 'tci', i);
  }

  function tciResultHTML() {
    var t = R.tci, d = R.desc;
    var engine = t.engine;
    var rows = CARE.tciTraitsOrder.map(function (k) {
      return axRow(k, CARE.tciTraits[k].name, CARE.tciTraits[k].tag, t.pct[k], t.level[k]);
    }).join('');
    var chars = CARE.tciCharOrder.map(function (k) {
      return axRow(k, CARE.tciChars[k].name, CARE.tciChars[k].line, t.pct[k], t.level[k]);
    }).join('');
    var h = '';
    h += '<div class="rhead"><div class="lab">① TCI 기질·성격 · 나의 핵심 엔진</div>' +
      '<div class="eng">' + esc(engine.name) + '</div>' +
      '<div class="nick">' + esc(engine.nick) + '</div>' +
      '<div class="sub">' + esc(engine.line) + '</div></div>';
    h += '<div class="rbody">';
    h += '<div class="box"><h3>7축 결과 <small>0 ~ 100점 환산</small></h3>' +
      '<div class="axes"><div class="axttl">타고난 엔진 · 기질 4축</div>' + rows +
      '<div class="axttl">키우는 운전 실력 · 성격 3축</div>' + chars + '</div>' +
      '<div class="legend">' + ['NS','HA','RD','P','SD','C','ST'].map(function (k) {
        return '<span style="--c:' + COLORS[k] + '"><i></i>' + CARE.tciTraits[k].name + '</span>';
      }).join('') + '</div>' +
      '<p class="hint" style="margin-top:10px">낮음·보통·높음은 <b>좋고 나쁨이 아니라 방향의 차이</b>예요. 높은 축은 그만큼 자주 쓰는 힘, 낮은 축은 아껴 쓰는 힘이라고 보면 됩니다.</p>' +
      '</div>';
    h += '<div class="box"><h3>엔진 × 운전 실력</h3>' +
      '<p><span class="tag">' + esc(engine.name) + '</span> <span class="tag terra">' + esc(t.char.name) + ' ' + t.pct[t.charKey] + '점</span></p>' +
      '<p style="margin-top:8px">' + esc(d.comboText) + '</p></div>';
    h += '<div class="box"><h3>🤝 동료와 일할 때</h3>' +
      '<p><b>강점</b> — ' + esc(engine.peerStrength) + ' ' + esc(engine.peerRole) + '</p>' +
      '<p style="margin-top:7px"><b>오해받기 쉬운 순간</b> — ' + esc(engine.oops) + '</p>' +
      '<div class="react" style="margin-top:9px"><b>먼저 건네는 한마디</b><br>' + esc(engine.colleagueLine) + '</div></div>';
    h += '<div class="box"><h3>🤍 어르신을 돌볼 때</h3>' +
      '<p><b>강점</b> — ' + esc(engine.strength) + '</p>' +
      '<p style="margin-top:7px"><b>감정 소모 포인트</b> — ' + esc(d.energy.drain) + '</p>' +
      '<p style="margin-top:7px"><b>마음을 지키는 조절 팁</b> — ' + esc(engine.recharge) + '</p></div>';
    h += '<div class="box"><h3>비슷한 어르신을 만났을 때 <small>2가지</small></h3>' +
      d.elderTips.map(function (x) {
        return '<div class="switchcard"><div class="who">' + esc(x.who) + '</div><div class="pr">' + esc(x.tip) + '</div><div class="line">' + esc(x.line) + '</div></div>';
      }).join('') + '</div>';
    h += '<div class="actions"><button class="btn-terra" data-go="mbti">다음: ② MBTI 64 검사하기 →</button>' +
      '<button class="btn-line" data-retest="tci">↺ 이 검사 다시 하기</button></div>';
    h += '</div>';
    return h;
  }

  function axRow(key, name, sub, pct, level) {
    return '<div class="axrow"><span class="nm">' + esc(name) + '<small>' + esc(sub) + '</small></span>' +
      '<span class="tr"><i style="--c:' + COLORS[key] + ';width:' + pct + '%"></i></span>' +
      '<span class="vv">' + pct + '<small>' + LEVEL[level] + '</small></span></div>';
  }

  /* ================= ② MBTI ================= */
  function renderMBTI() {
    var qbox = document.getElementById('mbtiQuiz'), rbox = document.getElementById('mbtiResult');
    if (R.mbti) { qbox.classList.add('hide'); rbox.classList.remove('hide'); rbox.innerHTML = mbtiResultHTML(); return; }
    qbox.classList.remove('hide'); rbox.classList.add('hide');
    S.mbti = ensureLen(S.mbti, CARE.mbtiQuestions.length);
    var i = Math.min(S.idx.mbti, CARE.mbtiQuestions.length - 1);
    var q = CARE.mbtiQuestions[i];
    var opts = SCALE.map(function (lab, k) {
      var v = k + 1;
      return '<button data-v="' + v + '"' + (S.mbti[i] === v ? ' class="on"' : '') + '><i>' + v + '</i>' + lab + '</button>';
    }).join('');
    qbox.innerHTML = quizHTML('성향 탐색', i, CARE.mbtiQuestions.length, q.q, '평소의 나와 얼마나 가까운지 골라 주세요.',
      '<div class="opts">' + opts + '</div>');
    bindQuiz(qbox, 'mbti', i);
  }

  function polesHTML(m) {
    return m.detail.map(function (a) {
      var lp = a.leftPct, rp = a.rightPct;
      var leftWin = a.pick === a.left;
      var lc = leftWin ? '#D97757' : '#D8E4DF';
      var rc = leftWin ? '#D8E4DF' : '#2E6F62';
      return '<div class="pole">' +
        '<div class="top"><span class="' + (leftWin ? 'win' : '') + '">' + a.left + ' ' + a.leftName + '</span>' +
        '<span class="' + (!leftWin ? 'win' : '') + '">' + a.rightName + ' ' + a.right + '</span></div>' +
        '<div class="tr"><i style="width:' + lp + '%;background:' + lc + '"></i><i style="width:' + rp + '%;background:' + rc + '"></i></div>' +
        '<div class="cap"><span>' + lp + '%</span><span>' + rp + '%</span></div>' +
        '</div>';
    }).join('');
  }

  function mbtiResultHTML() {
    var m = R.mbti, t = m.type16, tip = m.comboTip;
    var h = '';
    h += '<div class="rhead"><div class="lab">② MBTI 64형 · 6축 확장 탐색</div>' +
      '<div class="code">' + esc(m.code6) + '</div>' +
      '<div class="eng" style="font-size:clamp(22px,6vw,28px)">' + esc(t.title) + '</div>' +
      '<div class="sub">' + esc(t.summary) + '</div></div>';
    h += '<div class="rbody">';
    h += '<div class="box"><h3>6축 밸런스 <small>각 지표 %</small></h3><div class="poles">' + polesHTML(m) + '</div></div>';
    h += '<div class="box"><h3>' + esc(m.base) + ' 기본 해석</h3><p>' + esc(t.body) + '</p></div>';
    h += '<div class="box"><h3>스트레스 · 회복 방식 <small>' + esc(m.at) + '축</small></h3>' +
      '<p><span class="tag">' + esc(m.atInfo.name) + '</span></p>' +
      '<p style="margin-top:8px">' + esc(m.atInfo.line) + '</p>' +
      '<p style="margin-top:7px"><b>돌봄 현장에서는</b> — ' + esc(m.atInfo.care) + '</p>' +
      '<p style="margin-top:7px"><b>회복 팁</b> — ' + esc(m.atInfo.stress) + '</p></div>';
    h += '<div class="box"><h3>힘들 때 기대는 방식 <small>' + esc(m.cs) + '축</small></h3>' +
      '<p><span class="tag terra">' + esc(m.csInfo.name) + '</span></p>' +
      '<p style="margin-top:8px">' + esc(m.csInfo.line) + '</p>' +
      '<p style="margin-top:7px"><b>돌봄 현장에서는</b> — ' + esc(m.csInfo.care) + '</p>' +
      '<div class="react" style="margin-top:9px"><b>이렇게 말해 보세요</b><br>' + esc(m.csInfo.line2) + '</div></div>';
    h += '<div class="box"><h3>' + esc(tip.head) + ' — 실전 소통법</h3><p>' + esc(tip.tip) + '</p>' +
      '<p style="margin-top:8px"><b>동료에게</b> — ' + esc(tip.peer) + '</p>' +
      '<p style="margin-top:7px"><b>어르신에게</b> — ' + esc(tip.elder) + '</p>' +
      '<p style="margin-top:9px" class="muted"><b>' + esc(m.base) + ' 유형의 동료·어르신 팁</b><br>' + esc(t.peer) + '<br>' + esc(t.elder) + '</p></div>';
    h += '<div class="actions"><button class="btn-terra" data-go="disc">다음: ③ DiSC 검사하기 →</button>' +
      '<button class="btn-line" data-retest="mbti">↺ 이 검사 다시 하기</button></div></div>';
    return h;
  }

  /* ================= ③ DiSC ================= */
  function renderDISC() {
    var qbox = document.getElementById('discQuiz'), rbox = document.getElementById('discResult');
    if (R.disc) { qbox.classList.add('hide'); rbox.classList.remove('hide'); rbox.innerHTML = discResultHTML(); return; }
    qbox.classList.remove('hide'); rbox.classList.add('hide');
    S.disc = ensureLen(S.disc, CARE.discQuestions.length);
    var i = Math.min(S.idx.disc, CARE.discQuestions.length - 1);
    var q = CARE.discQuestions[i];
    var opts = q.opts.map(function (o, k) {
      return '<button data-t="' + o.t + '"' + (S.disc[i] === o.t ? ' class="on"' : '') + '><span class="k">' + (k + 1) + '</span><span>' + esc(o.text) + '</span></button>';
    }).join('');
    qbox.innerHTML = quizHTML('행동유형 탐색', i, CARE.discQuestions.length, esc(q.q), '가장 나다운 것 하나를 골라 주세요.',
      '<div class="dopts">' + opts + '</div>');
    bindQuiz(qbox, 'disc', i);
  }

  function donutSVG(d) {
    var r = 52, c = 2 * Math.PI * r, off = 0, segs = '';
    CARE.discOrder.forEach(function (k) {
      var len = c * d.counts[k] / 12;
      if (len > 0) {
        segs += '<circle cx="75" cy="75" r="' + r + '" fill="none" stroke="' + CARE.discTypes[k].color +
          '" stroke-width="24" stroke-dasharray="' + (len - 1.5) + ' ' + (c - len + 1.5) + '" stroke-dashoffset="' + (-off) + '" transform="rotate(-90 75 75)"></circle>';
      }
      off += len;
    });
    return '<svg class="donut" viewBox="0 0 150 150" role="img" aria-label="DiSC 비율 도넛">' +
      '<circle cx="75" cy="75" r="52" fill="none" stroke="#F2ECE1" stroke-width="24"></circle>' + segs +
      '<text x="75" y="72" text-anchor="middle" font-size="30" font-weight="900" fill="#1F2E2B">' + d.primary + '</text>' +
      '<text x="75" y="94" text-anchor="middle" font-size="12" font-weight="700" fill="#5C6C66">주 유형</text></svg>';
  }

  function discResultHTML() {
    var d = R.disc, P = d.primaryInfo, S2 = d.secondaryInfo;
    var h = '';
    h += '<div class="rhead"><div class="lab">③ DiSC 행동유형 · 현장 말투와 속도</div>' +
      '<div class="eng">' + esc(P.name) + ' (' + d.primary + ')</div>' +
      '<div class="nick">부 유형 · ' + esc(S2.name) + ' (' + d.secondary + ')</div>' +
      '<div class="sub">' + esc(P.line) + '</div></div>';
    h += '<div class="rbody">';
    h += '<div class="box"><h3>D · i · S · C 비율</h3><div class="discwrap">' + donutSVG(d) +
      '<div class="discbars">' + CARE.discOrder.map(function (k) {
        var x = CARE.discTypes[k];
        return '<div class="db" style="--c:' + x.color + '"><span>' + k + ' ' + x.name + '</span>' +
          '<span class="tr"><i style="width:' + (d.counts[k] / 12 * 100) + '%"></i></span>' +
          '<span class="vv">' + d.counts[k] + '/12</span></div>';
      }).join('') + '</div></div>' +
      (d.tie ? '<p class="hint">두 유형 점수가 같아 <b>복합형</b>으로 표시했어요. 두 유형의 설명을 함께 읽어 보세요.</p>' : '') +
      '</div>';
    h += '<div class="box"><h3>나의 주 유형 <small>' + esc(P.word) + '</small></h3>' +
      '<p><span class="tag">' + esc(P.name) + ' · ' + esc(P.word) + '</span></p>' +
      '<p style="margin-top:8px"><b>강점</b> — ' + esc(P.strength) + '</p>' +
      '<p style="margin-top:7px"><b>조심할 점</b> — ' + esc(P.oops) + '</p>' +
      '<p style="margin-top:7px"><b>말하는 방식</b> — ' + esc(P.talk) + '</p>' +
      '<p style="margin-top:7px"><b>지칠 때</b> — ' + esc(P.drain) + '</p>' +
      '<p style="margin-top:9px" class="muted"><b>부 유형 ' + esc(S2.name) + ' (' + d.secondary + ')</b> — ' + esc(S2.line) + '</p></div>';
    h += '<div class="box"><h3>통하는 말 vs 피해야 할 말 <small>D · i · S · C</small></h3>' +
      CARE.discOrder.map(function (k) {
        var x = CARE.discTypes[k], t = CARE.discSayTable[k];
        var mine = k === d.primary;
        return '<div class="saytype' + (mine ? ' mine' : '') + '" style="--c:' + x.color + '">' +
          '<div class="who">' + k + ' · ' + esc(x.name) + ' <span>' + esc(x.word) + '</span>' +
            (mine ? ' <em>내 주 유형</em>' : '') + '</div>' +
          '<div class="say good"><span class="mk">✓</span><span><b>동료에게 통하는 말</b><br>' + esc(t.goodPeer) + '</span></div>' +
          '<div class="say bad"><span class="mk">✕</span><span><b>동료에게 피해야 할 말</b><br>' + esc(t.badPeer) + '</span></div>' +
          '<div class="say good"><span class="mk">✓</span><span><b>어르신께 통하는 말</b><br>' + esc(t.goodElder) + '</span></div>' +
          '<div class="say bad"><span class="mk">✕</span><span><b>어르신께 피해야 할 말</b><br>' + esc(t.badElder) + '</span></div>' +
          '</div>';
      }).join('') + '</div>';
    h += '<div class="actions"><button class="btn-terra" data-go="guide">다음: ④ 나의 소통 설명서 보기 →</button>' +
      '<button class="btn-line" data-retest="disc">↺ 이 검사 다시 하기</button></div></div>';
    return h;
  }

  /* ---------------- 퀴즈 바인딩 ---------------- */
  function bindQuiz(box, kind, i) {
    var total = kind === 'tci' ? CARE.tciQuestions.length : (kind === 'mbti' ? CARE.mbtiQuestions.length : CARE.discQuestions.length);
    Array.prototype.forEach.call(box.querySelectorAll('[data-v],[data-t]'), function (b) {
      b.addEventListener('click', function () {
        var v = b.getAttribute('data-v');
        var val = v ? Number(v) : b.getAttribute('data-t');
        Array.prototype.forEach.call(box.querySelectorAll('.opts button,.dopts button'), function (x) { x.classList.remove('on'); });
        b.classList.add('on');
        S[kind][i] = val;
        save(kind);
        setTimeout(function () {
          if (i + 1 >= total) {
            recompute(); tick();
            if (kind === 'tci') renderTCI(); else if (kind === 'mbti') renderMBTI(); else renderDISC();
            window.scrollTo(0, 0);
            toast(kind === 'tci' ? '① TCI 결과가 나왔어요' : (kind === 'mbti' ? '② MBTI 64 결과가 나왔어요' : '③ DiSC 결과가 나왔어요'));
          } else {
            S.idx[kind] = i + 1;
            if (kind === 'tci') renderTCI(); else if (kind === 'mbti') renderMBTI(); else renderDISC();
          }
        }, 170);
      });
    });
    var back = box.querySelector('[data-back]');
    if (back) back.addEventListener('click', function () {
      S.idx[kind] = Math.max(0, i - 1);
      if (kind === 'tci') renderTCI(); else if (kind === 'mbti') renderMBTI(); else renderDISC();
    });
  }

  /* ================= ④ 소통 설명서 ================= */
  function renderGuide() {
    var d = R.desc, t = R.tci, m = R.mbti, ds = R.disc;
    var host = document.getElementById('guideBody');
    if (!t && !m && !ds) {
      host.innerHTML = '<div class="ghead"><div class="k">④ 나의 소통 설명서</div><h2>아직 검사 결과가 없어요</h2>' +
        '<div class="sub" style="color:#DCEAE4;font-size:14.5px;margin-top:8px">세 검사 중 하나만 끝내도 여기에 바로 채워집니다.</div></div>' +
        '<div class="actions"><button class="btn-terra" data-go="tci">① TCI 기질부터 하기 →</button>' +
        '<button class="btn-line" data-go="mbti">② MBTI 64 하기</button>' +
        '<button class="btn-line" data-go="disc">③ DiSC 하기</button></div>';
      return;
    }
    var missing = [];
    if (!t) missing.push({ k: 'tci', t: '① TCI 기질·성격 (28문항)' });
    if (!m) missing.push({ k: 'mbti', t: '② MBTI 64형 (18문항)' });
    if (!ds) missing.push({ k: 'disc', t: '③ DiSC (12문항)' });

    var h = '';
    h += '<div class="ghead"><div class="k">④ 나의 소통 설명서</div>' +
      '<h2>' + (d.nickname ? '「' + esc(d.nickname) + '」' : '나의 소통 설명서') + '</h2>' +
      '<div class="sum">' +
        '<span>' + (t ? esc(t.engine.name) : 'TCI 미완료') + '</span>' +
        '<span>' + (m ? esc(m.code6) : 'MBTI 미완료') + '</span>' +
        '<span>' + (ds ? 'DiSC ' + esc(ds.primary) + '·' + esc(ds.secondary) : 'DiSC 미완료') + '</span>' +
      '</div>' +
      (d.ok ? '<div class="done-badge">✓ 3종 모두 완성! 나의 소통 설명서가 완성됐어요</div>' : '') + '</div>';

    if (missing.length) {
      h += '<div class="box"><h3>아직 안 한 검사</h3><p class="muted">완료된 것부터 지금 보여 드려요. 아래를 마치면 더 정확해집니다.</p>' +
        '<div class="actions">' + missing.map(function (x) {
          return '<button class="btn-line" data-go="' + x.k + '">' + esc(x.t) + ' 바로 하러 가기 →</button>';
        }).join('') + '</div></div>';
    }

    h += '<div class="rbody">';
    /* 1 에너지 */
    h += '<div class="secblock"><h3><em>1</em>🔋 내가 에너지를 얻는 법 / 지치는 신호</h3><div class="txt">';
    if (t) {
      h += '<p><b>에너지가 올라오는 때</b><br>' + esc(d.energy.gain) + (d.energy.gainMore ? ' ' + esc(d.energy.gainMore) : '') + '</p>' +
        '<p style="margin-top:8px"><b>지치는 신호</b><br>' + esc(d.energy.drain) + '</p>' +
        '<p style="margin-top:8px"><b>충전법</b><br>' + esc(d.energy.recharge) + '</p>';
    }
    if (!t && ds) {
      h += '<p><b>충전법</b><br>' + esc(CARE.txt.rechargeDisc[ds.primary]) + '</p>' +
        '<p style="margin-top:8px"><b>지치는 신호</b><br>' + esc(ds.primaryInfo.drain) + '</p>';
    }
    h += '</div></div>';
    /* 2 동료 */
    h += '<div class="secblock"><h3><em>2</em>🤝 동료가 나에게 이렇게 말해 주면 좋아요</h3><div class="txt">';
    if (d.peerAsk) h += '<ul class="inline">' + d.peerAsk.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
    h += '</div>';
    if (d.peerScripts) {
      h += '<h3 style="margin-top:14px;font-size:16px"><em style="background:#D97757">✎</em>실전 대사 — 동료 편</h3>';
      h += d.peerScripts.map(function (s) {
        return '<div class="sc"><h4>' + esc(s.title) + '</h4>' +
          '<div class="say bad"><span class="mk">✕</span><span><b>이렇게 말하면 부딪혀요</b><br>' + esc(s.bad) + '</span></div>' +
          '<div class="say good"><span class="mk">✓</span><span><b>이렇게 말해 보세요</b><br>' + esc(s.good) + '</span></div></div>';
      }).join('');
    }
    h += '</div>';
    /* 3 어르신 */
    h += '<div class="secblock"><h3><em>3</em>🤍 어르신을 돌볼 때 나의 강점 & 지침 신호</h3><div class="txt">';
    if (t) {
      h += '<p><b>강점</b><br>' + esc(d.elderStrength) + '</p>' +
        '<p style="margin-top:8px"><b>조심할 순간</b><br>' + esc(d.elderOops) + '</p>' +
        '<p style="margin-top:8px"><b>' + esc(d.elderSignal) + '</b></p>';
    }
    if (m) h += '<p style="margin-top:8px"><b>' + esc(m.base) + ' 유형의 어르신 팁</b><br>' + esc(m.type16.elder) + '</p>';
    h += '</div>';
    if (d.elderScripts) {
      h += '<h3 style="margin-top:14px;font-size:16px"><em style="background:#2E6F62">✎</em>실전 대사 — 어르신 편</h3>';
      h += d.elderScripts.map(function (s) {
        return '<div class="sc"><h4>' + esc(s.title) + '</h4>' +
          '<div class="react"><b>당신의 기질은 이 순간 이렇게 반응하기 쉬워요</b><br>' + esc(s.react) + '</div>' +
          '<div class="say bad"><span class="mk">✕</span><span><b>이렇게 말하면 부딪혀요</b><br>' + esc(s.bad) + '</span></div>' +
          '<div class="say good"><span class="mk">✓</span><span><b>한 박자 바꿔 이렇게</b><br>' + esc(s.good) + '</span></div></div>';
      }).join('');
    }
    h += '</div>';
    /* 4 전환 한마디 */
    h += '<div class="secblock"><h3><em>4</em>💬 나와 다른 상대를 만났을 때 전환 한마디</h3>';
    if (d.switchLines) {
      h += d.switchLines.map(function (s) {
        return '<div class="switchcard"><div class="who">' + esc(s.who) + '</div><div class="pr">' + esc(s.principle) + '</div>' +
          '<div class="line">' + esc(s.line) + '</div></div>';
      }).join('');
    }
    h += '</div>';
    /* 5 약속 */
    h += '<div class="secblock"><h3><em>5</em>✍️ 오늘 나의 한마디 약속</h3>' +
      '<p class="txt muted" style="font-size:14.5px">오늘 돌아가서 딱 한 번 해 볼 말이나 행동을 적어 두세요. 저장 이미지에도 함께 담깁니다.</p>' +
      '<textarea class="promise" id="promiseInput" maxlength="120" placeholder="예: 어르신께 물어보기 전에 3초 기다리기">' + esc(S.promise) + '</textarea>' +
      '<p class="hint" id="promiseState"></p></div>';

    h += '<div class="actions">' +
      '<button class="btn-primary" id="copyBtn">📋 설명서 텍스트 복사하기</button>' +
      '<button class="btn-terra" id="imgBtn">🖼️ 설명서 이미지로 저장</button>' +
      '<button class="btn-line" id="resetBtn">↺ 전체 다시 검사하기</button></div>';

    /* 제출 */
    var allDone = !!(t && m && ds);
    h += '<div class="submitbox"><h3>📤 강사님께 종합 결과 보내기 (선택)</h3>' +
      '<p class="hint">세 검사를 모두 마치면 보낼 수 있어요. 보내지 않아도 결과는 이 폰에 그대로 남습니다.</p>' +
      '<div class="fld"><label for="nickInput">별명 또는 번호</label>' +
        '<input id="nickInput" maxlength="20" placeholder="예: 행복한고래 / 3번" value="' + esc(S.nick) + '"></div>' +
      '<div class="fld"><label for="groupInput">조 (선택)</label>' +
        '<input id="groupInput" maxlength="12" placeholder="예: 2조" value="' + esc(S.group) + '"></div>' +
      '<p class="hint">⚠️ 실명·전화번호·주민번호 등 <b>개인정보는 입력하지 마세요.</b></p>' +
      '<label class="consent"><input type="checkbox" id="consentChk">' +
        '<span>강사님의 현장 코칭·조 편성 참고용으로 <b>3종 요약 결과</b>를 전달하는 데 동의합니다. 원치 않으면 보내지 않고 내 폰에서만 볼 수 있어요.</span></label>' +
      '<div class="actions"><button class="' + (allDone ? 'btn-terra' : 'btn-line') + '" id="submitBtn">📤 강사님께 결과 제출하기</button></div>' +
      '<div class="substat' + (S.sub && S.sub.ok ? ' ok' : '') + '" id="subState">' + subStateText() + '</div>' +
      '</div>';
    h += '</div>';
    host.innerHTML = h;

    /* 이벤트 */
    var inp = document.getElementById('promiseInput');
    var ps = document.getElementById('promiseState');
    inp.addEventListener('input', function () {
      S.promise = inp.value.slice(0, 120);
      lsSet(LS.promise, S.promise);
      ps.textContent = S.promise ? '저장됐어요 ✓' : '';
    });
    document.getElementById('nickInput').addEventListener('input', function (e) {
      S.nick = e.target.value.slice(0, 20); lsSet(LS.nick, S.nick);
    });
    document.getElementById('groupInput').addEventListener('input', function (e) {
      S.group = e.target.value.slice(0, 12); lsSet(LS.group, S.group);
    });
    document.getElementById('copyBtn').addEventListener('click', copyGuide);
    document.getElementById('imgBtn').addEventListener('click', saveImage);
    document.getElementById('resetBtn').addEventListener('click', function () {
      ask('전체 다시 검사할까요?', '이 폰에 저장된 3종 결과와 약속이 모두 지워집니다. (강사님께 이미 보낸 결과는 그대로 남아요)', '지우고 다시', resetAll);
    });
    document.getElementById('submitBtn').addEventListener('click', submitResult);
  }

  function subStateText() {
    if (!S.sub) return '아직 보내지 않았어요. 보내지 않아도 내 폰에는 그대로 남습니다.';
    if (S.sub.ok) return '✓ 강사님 화면에 안전하게 전달됐어요. (보낸 시각 ' + new Date(S.sub.ts).toLocaleTimeString('ko-KR') + ') 다시 보내면 같은 사람으로 수정됩니다.';
    return S.sub.msg || '지금은 전달되지 않았어요. 결과는 내 폰에 그대로 있어요.';
  }

  /* ---------------- 복사 ---------------- */
  function guideText() {
    var d = R.desc, t = R.tci, m = R.mbti, ds = R.disc;
    var L = [];
    L.push('🌿 나의 소통 설명서' + (d.nickname ? ' — ' + d.nickname : ''));
    L.push([t ? t.engine.name : '', m ? m.code6 : '', ds ? 'DiSC ' + ds.primary + '/' + ds.secondary : ''].filter(Boolean).join(' · '));
    L.push('');
    L.push('1) 내가 에너지를 얻는 법 / 지치는 신호');
    if (t) {
      L.push('- 에너지: ' + d.energy.gain + ' ' + d.energy.gainMore);
      L.push('- 지치는 신호: ' + d.energy.drain);
      L.push('- 충전법: ' + d.energy.recharge);
    }
    L.push('');
    L.push('2) 동료가 나에게 이렇게 말해 주면 좋아요');
    if (d.peerAsk) d.peerAsk.forEach(function (x) { L.push('- ' + x); });
    if (d.peerScripts) {
      L.push('');
      L.push('※ 동료 편 실전 대사');
      d.peerScripts.forEach(function (s) {
        L.push('[' + s.title + ']');
        L.push('  ✕ ' + s.bad.replace(/\s+/g, ' '));
        L.push('  ✓ ' + s.good.replace(/\s+/g, ' '));
      });
    }
    L.push('');
    L.push('3) 어르신을 돌볼 때 나의 강점 & 지침 신호');
    if (t) {
      L.push('- 강점: ' + d.elderStrength);
      L.push('- 조심할 순간: ' + d.elderOops);
      L.push('- ' + d.elderSignal);
    }
    if (d.elderScripts) {
      L.push('');
      L.push('※ 어르신 편 실전 대사');
      d.elderScripts.forEach(function (s) {
        L.push('[' + s.title + ']');
        L.push('  · 나의 반응: ' + s.react);
        L.push('  ✕ ' + s.bad.replace(/\s+/g, ' '));
        L.push('  ✓ ' + s.good.replace(/\s+/g, ' '));
      });
    }
    L.push('');
    L.push('4) 나와 다른 상대를 만났을 때 전환 한마디');
    if (d.switchLines) d.switchLines.forEach(function (s) {
      L.push('- ' + s.who + ': ' + s.line.replace(/\s+/g, ' '));
    });
    L.push('');
    L.push('5) 오늘 나의 한마디 약속');
    L.push(S.promise ? '- ' + S.promise : '- (아직 적지 않음)');
    L.push('');
    L.push('— HI lab · 강서연 · 워크숍용 간이 탐색 (정식 심리검사가 아닙니다)');
    return L.join('\n');
  }

  function copyGuide() {
    var text = guideText();
    function done() { toast('복사됐어요. 카카오톡·메모장에 붙여 넣으세요'); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text, done); });
    } else fallbackCopy(text, done);
  }
  function fallbackCopy(text, done) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); done(); } catch (e) { toast('복사가 안 됐어요. 길게 눌러 선택해 주세요'); }
    document.body.removeChild(ta);
  }

  /* ---------------- 이미지 저장 ---------------- */
  function saveImage() {
    var d = R.desc, t = R.tci, m = R.mbti, ds = R.disc;
    var W = 1080, H = 1440;
    var cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    var ctx = cv.getContext('2d');

    function render(scale) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#FAF8F3'; ctx.fillRect(0, 0, W, H);
      var g = ctx.createLinearGradient(0, 0, W, 300);
      g.addColorStop(0, '#245A50'); g.addColorStop(1, '#3C8574');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, 300);
      ctx.fillStyle = '#F7D9B6';
      ctx.beginPath(); ctx.arc(W - 60, 40, 120, 0, Math.PI * 2); ctx.globalAlpha = .16; ctx.fill(); ctx.globalAlpha = 1;

      var fam = '"Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR","Pretendard",sans-serif';
      function font(sz, w) { return (w || 500) + ' ' + Math.round(sz * scale) + 'px ' + fam; }
      var x = 64, maxW = W - 128, y = 92;

      ctx.fillStyle = '#CFE2DB'; ctx.font = font(26, 700);
      ctx.fillText('나의 소통 설명서 · HI lab', x, y); y += 62 * scale;
      ctx.fillStyle = '#FFFFFF'; ctx.font = font(56, 900);
      y = wrap(ctx, (d.nickname ? '「' + d.nickname + '」' : '나의 소통 설명서'), x, y, maxW, 70 * scale) + 14 * scale;
      ctx.fillStyle = '#F7D9B6'; ctx.font = font(28, 700);
      var pill = [t ? t.engine.name : '', m ? m.code6 : '', ds ? 'DiSC ' + ds.primary + '/' + ds.secondary : ''].filter(Boolean).join('  ·  ');
      y = wrap(ctx, pill, x, y, maxW, 40 * scale) + 18 * scale;

      ctx.fillStyle = '#1F2E2B';
      var y0 = 300 + 40 * scale;
      y = y0;
      if (d.identity) {
        d.identity.slice(0, 2).forEach(function (line) {
          ctx.font = font(27, 500); ctx.fillStyle = '#1F2E2B';
          y = wrap(ctx, line, x, y, maxW, 41 * scale) + 8 * scale;
        });
        y += 10 * scale;
      }
      function section(title) {
        ctx.fillStyle = '#2E6F62'; ctx.font = font(30, 900);
        y = wrap(ctx, title, x, y, maxW, 42 * scale) + 6 * scale;
        ctx.fillStyle = '#E7DFD2'; ctx.fillRect(x, y - 14 * scale, maxW, 2 * scale); y += 14 * scale;
      }
      function para(txt, color, weight) {
        ctx.fillStyle = color || '#3B4B46'; ctx.font = font(25, weight || 500);
        y = wrap(ctx, txt, x, y, maxW, 38 * scale) + 8 * scale;
      }
      section('1. 에너지 · 지치는 신호');
      if (t) {
        para('얻는 법: ' + d.energy.gain + ' ' + d.energy.gainMore);
        para('지치는 신호: ' + d.energy.drain);
      }
      y += 6 * scale;
      section('2. 동료에게 해 주면 좋은 말');
      if (d.peerAsk) d.peerAsk.forEach(function (x) { para('· ' + x.replace(/"/g, '')); });
      y += 6 * scale;
      section('3. 어르신을 돌볼 때');
      if (t) {
        para('강점: ' + d.elderStrength);
        para(d.elderSignal.replace('지침 신호: ', '조심: '));
      }
      y += 6 * scale;
      section('4. 다른 상대를 만났을 때');
      if (d.switchLines) d.switchLines.slice(0, 2).forEach(function (s) { para(s.who + ' → ' + s.line.replace(/"/g, '')); });
      y += 10 * scale;
      if (S.promise) {
        ctx.fillStyle = '#FBEDE6'; ctx.fillRect(x, y - 6 * scale, maxW, 4 * scale);
      }
      section('5. 오늘 나의 한마디 약속');
      para(S.promise || '(앱에서 적어 보세요)', '#C4623F', 700);

      ctx.fillStyle = '#8A918C'; ctx.font = font(21, 500);
      ctx.fillText('HI lab · 강서연 · 워크숍용 자체 간이 탐색 (정식 심리검사 아님) · 자세한 실전 대사는 앱에서', x, H - 56);
      return y;
    }
    function wrap(c, text, px, py, mw, lh) {
      var words = String(text).split(' ');
      var line = '', yy = py;
      for (var i = 0; i < words.length; i++) {
        var test = line ? line + ' ' + words[i] : words[i];
        if (c.measureText(test).width > mw && line) {
          c.fillText(line, px, yy); yy += lh; line = words[i];
        } else line = test;
      }
      if (line) { c.fillText(line, px, yy); yy += lh; }
      return yy;
    }
    var endY = render(1);
    if (endY > H - 90) { var sc = Math.max(0.72, (H - 90) / endY); render(sc); }

    cv.toBlob(function (blob) {
      if (!blob) { toast('이미지를 만들지 못했어요'); return; }
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = '나의_소통_설명서.png';
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      toast('이미지로 저장했어요 (사진첩·다운로드 확인)');
    }, 'image/png');
  }

  /* ---------------- 제출 ---------------- */
  function submitResult() {
    var t = R.tci, m = R.mbti, ds = R.disc;
    var st = document.getElementById('subState');
    if (!(t && m && ds)) {
      toast('3종 검사를 모두 마쳐야 보낼 수 있어요');
      st.className = 'substat err';
      st.textContent = '아직 안 한 검사가 있어요. ①②③을 모두 마치면 보낼 수 있습니다.';
      return;
    }
    var consent = document.getElementById('consentChk');
    if (!consent.checked) {
      toast('동의 체크가 필요해요');
      st.className = 'substat err';
      st.textContent = '아래 동의에 체크해야 보낼 수 있어요. 보내지 않아도 결과는 내 폰에 남습니다.';
      return;
    }
    var nick = (document.getElementById('nickInput').value || '').trim() || '익명';
    var group = (document.getElementById('groupInput').value || '').trim();
    S.nick = nick; S.group = group; lsSet(LS.nick, nick); lsSet(LS.group, group);

    var payload = CARE.toPayload({ tci: t, mbti: m, disc: ds }, { nick: nick, group: group, promise: S.promise });
    var btn = document.getElementById('submitBtn');
    btn.disabled = true; btn.textContent = '보내는 중…';
    st.className = 'substat'; st.textContent = '보내는 중이에요…';
    var url = FB + '/care_sessions/' + encodeURIComponent(SESSION) + '/responses/' + encodeURIComponent(S.respId) + '.json';
    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var to = setTimeout(function () { if (ctrl) ctrl.abort(); }, 12000);
    fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: ctrl ? ctrl.signal : undefined })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function () {
        clearTimeout(to);
        S.sub = { ok: true, ts: Date.now() };
        lsSet(LS.sub, JSON.stringify(S.sub));
        st.className = 'substat ok';
        st.textContent = subStateText();
        btn.disabled = false; btn.textContent = '📤 다시 보내기 (수정)';
        toast('강사님 화면에 안전하게 전달됐어요 ✓');
      })
      .catch(function (e) {
        clearTimeout(to);
        S.sub = { ok: false, ts: Date.now(), msg: '지금은 전달되지 않았어요(인터넷·서버 상태). 결과는 내 폰에 그대로 있고, 잠시 후 다시 보낼 수 있어요.' };
        lsSet(LS.sub, JSON.stringify(S.sub));
        st.className = 'substat err';
        st.textContent = S.sub.msg;
        btn.disabled = false; btn.textContent = '📤 강사님께 결과 제출하기';
        toast('전달 실패 — 결과는 내 폰에 그대로 있어요');
      });
  }

  /* ---------------- 초기화 ---------------- */
  function resetAll() {
    ['tci', 'mbti', 'disc', 'promise', 'sub'].forEach(function (k) { lsDel(LS[k]); });
    lsDel(LS.resp);
    S.tci = []; S.mbti = []; S.disc = []; S.promise = ''; S.sub = null;
    S.respId = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); lsSet(LS.resp, S.respId);
    S.idx = { tci: 0, mbti: 0, disc: 0 };
    recompute(); show('start'); toast('초기화했어요. 처음부터 다시 하면 됩니다');
  }

  /* 이벤트 위임 */
  document.addEventListener('click', function (e) {
    var go = e.target.closest('[data-go]');
    if (go) {
      var k = go.getAttribute('data-go');
      if (k === 'tci' && R.tci) { /* 결과 유지, 다시 보기 */ }
      S.idx[k] = R[k] ? 0 : S.idx[k];
      show(k);
      return;
    }
    var rt = e.target.closest('[data-retest]');
    if (rt) {
      var kind = rt.getAttribute('data-retest');
      ask('이 검사만 다시 할까요?', '저장된 이 검사 결과가 지워지고 1번 문항부터 다시 시작합니다.', '다시 하기', function () {
        S[kind] = []; lsDel(LS[kind]); S.idx[kind] = 0; recompute(); tick();
        if (kind === 'tci') renderTCI(); else if (kind === 'mbti') renderMBTI(); else renderDISC();
        toast('1번 문항부터 다시 시작해요');
      });
      return;
    }
  });
  Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (b) {
    b.addEventListener('click', function () { show(b.getAttribute('data-tab')); });
  });
  document.getElementById('startBtn').addEventListener('click', function () {
    if (R.tci) show('mbti'); else show('tci');
  });

  load();
  recompute();
  show('start');
})();
