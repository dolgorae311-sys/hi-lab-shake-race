/* ============================================================================
   심층 기질 · 소통 진단 (IPIP-NEO-120) · 참가자 화면 로직
   - 120문항(10문항 × 12쪽) · 5점 리커트 · 자동 중간 저장(localStorage)
   - 결과 3탭: ① Big Five 30지표 ② 기질·유형 연계 ③ 소통 설명서 & 대사
   - 공유 동의(기본 ON) 시 완료 즉시 요약 결과를 Firebase로 전송
   ========================================================================== */
(function () {
  'use strict';

  var FB = 'https://hi-lab-34a5e-default-rtdb.asia-southeast1.firebasedatabase.app';
  var LS = {
    ans: 'care.ipip120.answers.v2',
    nick: 'care.ipip120.nick.v2',
    session: 'care.ipip120.session.v2',
    share: 'care.ipip120.share.v2',
    promise: 'care.ipip120.promise.v2',
    resp: 'care.ipip120.resp.v2',
    sub: 'care.ipip120.sub.v2',
    page: 'care.ipip120.page.v2'
  };
  var PAGE = 10, PAGES = 12, TOTAL = 120;
  var SCALE = ['전혀 아니다', '대체로 아니다', '보통이다', '대체로 그렇다', '매우 그렇다'];
  var SCALE_SHORT = ['전혀<br>아니다', '대체로<br>아니다', '보통<br>이다', '대체로<br>그렇다', '매우<br>그렇다'];
  var LEVEL = { high: '높음', mid: '중간', low: '낮음' };
  var TCI_COLORS = { NS: '#C79A28', HA: '#3C6D8C', RD: '#D97757', P: '#2E6F62', SD: '#5A8B7D', C: '#A9703F', ST: '#7C6A9E' };

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function todayCode() {
    var d = new Date();
    return ('0' + (d.getMonth() + 1)).slice(-2) + ('0' + d.getDate()).slice(-2) + '-A';
  }
  function cleanSession(v) {
    var s = String(v || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
    return s.length >= 2 ? s : '';
  }

  var qs = new URLSearchParams(location.search);
  var S = {
    ans: [], nick: '', session: '', share: true, promise: '', respId: '', sub: null, page: 0, tab: 1,
    ip: null, desc: null, view: 'start', submitting: false
  };

  function load() {
    try {
      var a = JSON.parse(lsGet(LS.ans) || '[]');
      if (Array.isArray(a)) S.ans = a.slice(0, TOTAL).map(function (v) { return (v >= 1 && v <= 5) ? Number(v) : null; });
    } catch (e) { S.ans = []; }
    while (S.ans.length < TOTAL) S.ans.push(null);
    S.nick = lsGet(LS.nick) || '';
    S.promise = lsGet(LS.promise) || '';
    S.share = lsGet(LS.share) !== '0';
    var s = cleanSession(qs.get('s')) || cleanSession(lsGet(LS.session)) || todayCode();
    S.session = s;
    lsSet(LS.session, s);
    S.respId = lsGet(LS.resp) || '';
    if (!S.respId) {
      S.respId = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      lsSet(LS.resp, S.respId);
    }
    try { S.sub = JSON.parse(lsGet(LS.sub) || 'null'); } catch (e) { S.sub = null; }
    S.page = Math.max(0, Math.min(PAGES - 1, parseInt(lsGet(LS.page) || '0', 10) || 0));
  }
  function saveAns() { lsSet(LS.ans, JSON.stringify(S.ans)); }
  function answeredCount() {
    var c = 0;
    for (var i = 0; i < TOTAL; i++) if (S.ans[i] >= 1) c++;
    return c;
  }
  function firstUnansweredFrom(start) {
    for (var i = Math.max(0, start || 0); i < TOTAL; i++) if (!(S.ans[i] >= 1)) return i;
    return -1;
  }
  function allAnswered() { return answeredCount() === TOTAL; }

  function toast(msg) {
    var t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove('show'); }, 2600);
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

  /* ---------------- 화면 전환 ---------------- */
  function show(v) {
    S.view = v;
    ['start', 'quiz', 'result'].forEach(function (k) {
      var el = document.getElementById('v-' + k);
      if (el) el.classList.toggle('hide', k !== v);
    });
    document.getElementById('topbar').classList.toggle('hide', v === 'quiz');
    document.getElementById('resultTabs').classList.toggle('hide', v !== 'result');
    window.scrollTo(0, 0);
    if (v === 'start') renderStart();
    if (v === 'result') renderResult();
  }

  /* ---------------- 시작 화면 ---------------- */
  function renderStart() {
    document.getElementById('academicStart').innerHTML =
      '<b>학술 안내</b> ' + esc(CARE.txt.academicNote);
    var ni = document.getElementById('nickInput');
    ni.value = S.nick;
    document.getElementById('sessionInput').value = S.session;
    document.getElementById('shareChk').checked = !!S.share;
    var n = answeredCount();
    var box = document.getElementById('resumeBox');
    if (n > 0) {
      box.classList.remove('hide');
      var btn = document.getElementById('resumeBtn');
      if (n === TOTAL) {
        document.getElementById('resumeText').textContent = '120문항을 모두 마쳤어요. 저장된 심층 리포트를 다시 보거나 처음부터 다시 할 수 있어요.';
        btn.textContent = '이전 결과 보기 (120/120)';
      } else {
        document.getElementById('resumeText').textContent = '이전 진행(' + n + '/120)이 저장되어 있어요. 이어서 하거나 처음부터 다시 할 수 있어요.';
        btn.textContent = '이전 진행 (' + n + '/120) 이어하기';
      }
    } else {
      box.classList.add('hide');
    }
  }

  /* ---------------- 진행 화면 ---------------- */
  function pageOf(i) { return Math.floor(i / PAGE); }

  function updateProgress() {
    var n = answeredCount();
    var pct = Math.round(n / TOTAL * 100);
    document.getElementById('qSection').textContent = '섹션 ' + (S.page + 1) + ' / ' + PAGES;
    document.getElementById('qCount').textContent = String(n);
    document.getElementById('qPct').textContent = pct + '%';
    document.getElementById('qBar').style.width = pct + '%';
    var nb = document.getElementById('nextBtn');
    nb.textContent = (S.page === PAGES - 1) ? '심층 리포트 생성하기' : '다음 →';
    nb.classList.toggle('finish', S.page === PAGES - 1);
  }

  function cardHTML(i, q) {
    var v = S.ans[i];
    var btns = '';
    for (var k = 0; k < 5; k++) {
      var val = k + 1;
      btns += '<button type="button" role="radio" aria-checked="' + (v === val ? 'true' : 'false') +
        '" aria-label="' + val + ' ' + SCALE[k] + '" title="' + val + ' ' + SCALE[k] + '" data-v="' + val + '"' +
        (v === val ? ' class="on"' : '') + '><b>' + val + '</b><span>' + SCALE_SHORT[k] + '</span></button>';
    }
    return '<article class="qcard' + (v ? ' answered' : '') + '" data-i="' + i + '" id="qc-' + i + '">' +
      '<div class="qt"><span class="no">Q' + (i + 1) + '</span><p class="tx">' + esc(q.q) + '</p></div>' +
      '<div class="likert" role="radiogroup" aria-label="문항 ' + (i + 1) + '">' + btns + '</div>' +
      '</article>';
  }

  function renderQuizPage() {
    var host = document.getElementById('pageHost');
    var start = S.page * PAGE;
    var html = '';
    for (var i = start; i < start + PAGE; i++) html += cardHTML(i, CARE.ipipQuestions[i]);
    host.innerHTML = html;
    updateProgress();
    var miss = [];
    for (var j = start; j < start + PAGE; j++) if (!(S.ans[j] >= 1)) miss.push(j);
    if (miss.length) markFocus(miss[0], false);
    else host.querySelectorAll('.qcard').forEach(function (c) { c.classList.remove('focus'); });
  }

  function markFocus(i, scroll) {
    var host = document.getElementById('pageHost');
    host.querySelectorAll('.qcard').forEach(function (c) { c.classList.remove('focus'); });
    var card = document.getElementById('qc-' + i);
    if (!card) return;
    card.classList.add('focus');
    if (scroll) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function showQuiz(pg) {
    S.page = Math.max(0, Math.min(PAGES - 1, pg || 0));
    lsSet(LS.page, String(S.page));
    show('quiz');
    renderQuizPage();
  }

  function onOptionClick(e) {
    var btn = e.target.closest('.likert button');
    if (!btn) return;
    var card = btn.closest('.qcard');
    var i = Number(card.getAttribute('data-i'));
    var v = Number(btn.getAttribute('data-v'));
    var wasAnswered = S.ans[i] >= 1;
    S.ans[i] = v;
    saveAns();
    card.querySelectorAll('.likert button').forEach(function (x) {
      var on = x === btn;
      x.classList.toggle('on', on);
      x.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    card.classList.add('answered');
    card.classList.remove('need');
    updateProgress();
    if (wasAnswered) return;
    /* 미세 자동 스크롤: 이 쪽에서 내 뒤의 다음 미응답 문항으로 */
    var nextInPage = -1;
    var pageEnd = Math.min(TOTAL, (S.page + 1) * PAGE);
    for (var j = i + 1; j < pageEnd; j++) { if (!(S.ans[j] >= 1)) { nextInPage = j; break; } }
    if (nextInPage >= 0) {
      setTimeout(function () { markFocus(nextInPage, true); }, 170);
    } else {
      /* 이 쪽을 다 채웠으면 '다음' 버튼으로 살짝 안내 */
      var nb = document.getElementById('nextBtn');
      if (nb && allAnsweredInPage(S.page)) {
        setTimeout(function () { nb.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 230);
      }
    }
  }
  function allAnsweredInPage(pg) {
    var s = pg * PAGE, e = Math.min(TOTAL, s + PAGE);
    for (var i = s; i < e; i++) if (!(S.ans[i] >= 1)) return false;
    return true;
  }

  function onNext() {
    var s = S.page * PAGE, e = Math.min(TOTAL, s + PAGE);
    var miss = [];
    for (var i = s; i < e; i++) if (!(S.ans[i] >= 1)) miss.push(i);
    if (miss.length) {
      miss.forEach(function (i) {
        var c = document.getElementById('qc-' + i);
        if (c) c.classList.add('need');
      });
      markFocus(miss[0], true);
      toast('아직 ' + miss.length + '문항 남았어요 — 표시된 문항을 확인해 주세요');
      return;
    }
    if (S.page < PAGES - 1) { showQuiz(S.page + 1); window.scrollTo(0, 0); return; }
    if (!allAnswered()) {
      var f = firstUnansweredFrom(0);
      showQuiz(pageOf(f));
      toast('아직 응답하지 않은 문항이 있어요');
      return;
    }
    finish();
  }

  function finish() {
    S.ip = CARE.scoreIPIP(S.ans);
    if (!S.ip) { toast('응답을 다시 확인해 주세요'); return; }
    S.desc = CARE.describe(S.ip);
    S.tab = 1;
    show('result');
    window.scrollTo(0, 0);
    toast('심층 리포트가 완성됐어요!');
    if (S.share) submitResult(true);
    else {
      S.sub = null;
      updateSubState();
    }
  }

  /* ---------------- 결과 렌더 ---------------- */
  function bigFiveHTML(ip) {
    var html = '<div class="box"><h3>Big Five 5요인 <small>0 ~ 100 · 표준 평균 50</small></h3>';
    CARE.ipipDomainOrder.forEach(function (k) {
      var dm = CARE.ipipDomains[k], pct = ip.domainPct[k], lv = ip.domainLevel[k];
      html += '<div class="domrow" style="--c:' + dm.color + '">' +
        '<div class="top"><b><i>' + k + '</i>' + esc(dm.name) + '</b><small>' + esc(dm.en) + ' · ' + esc(dm.tag) + '</small>' +
          '<span class="sc">' + pct + '<em>' + LEVEL[lv] + '</em></span></div>' +
        '<div class="tr"><i style="width:' + pct + '%"></i></div>' +
        '<p>' + esc(pct >= 50 ? dm.hi : dm.lo) + '</p>' +
        '</div>';
    });
    html += '<p class="hint">높음(67↑) · 중간(34~66) · 낮음(33↓)은 좋고 나쁨이 아니라 <b>자주 쓰는 힘과 아껴 쓰는 힘</b>의 차이예요.</p></div>';
    return html;
  }

  function rankHTML(d) {
    var h = '<div class="box"><h3>강점 TOP 5 <small>30개 세부 지표 중</small></h3><div class="ranklist">';
    d.strengths.forEach(function (x, i) {
      h += '<div class="rankitem"><span class="rk">' + (i + 1) + '</span>' +
        '<b>' + esc(x.name) + '<small>' + x.key + (x.facetName && x.facetName !== x.name ? ' ' + esc(x.facetName) + ' 낮음' : '') + ' · ' + esc(x.tag) + '</small></b>' +
        '<span class="pv">' + x.pct + '</span>' +
        '<p>' + esc(x.text) + '</p></div>';
    });
    h += '</div><h3 style="margin-top:16px">지칠 때 먼저 살펴볼 취약 TOP 3 <small>가장 낮은 소통 자원</small></h3><div class="ranklist">';
    d.cautions.forEach(function (x, i) {
      h += '<div class="rankitem warn"><span class="rk">' + (i + 1) + '</span>' +
        '<b>' + esc(x.name) + '<small>' + x.key + (x.facetName && x.facetName !== x.name ? ' ' + esc(x.facetName) : '') + ' · ' + esc(x.tag) + '</small></b>' +
        '<span class="pv">' + x.pct + '</span>' +
        '<p>' + esc(x.text) + '</p></div>';
    });
    h += '</div><p class="hint">순위는 N(정서 민감성) 요인을 역방향(낮을수록 안정)으로 환산한 <b>소통 자원 점수</b> 기준이며, 옆 숫자는 해당 세부 지표의 원점수(0~100)예요.</p></div>';
    return h;
  }

  function facetsHTML(ip, d) {
    var topSet = {}, lowSet = {};
    d.strengths.forEach(function (x) { topSet[x.key] = 1; });
    d.cautions.forEach(function (x) { lowSet[x.key] = 1; });
    var openKey = d.strengths[0] ? d.strengths[0].key.slice(0, 1) : '';
    var h = '<div class="box"><h3>30개 세부 지표 <small>요인별 6개 · 눌러서 펼치기</small></h3>' +
      '<div class="acctools"><button type="button" id="accAllBtn">모두 펼치기</button></div>';
    CARE.ipipDomainOrder.forEach(function (dk) {
      var dm = CARE.ipipDomains[dk];
      var open = (openKey === dk) ? ' open' : '';
      h += '<details class="acc" data-dk="' + dk + '" style="--c:' + dm.color + '"' + open + '>' +
        '<summary><b>' + dk + ' ' + esc(dm.name) + '</b>' +
        '<span class="sc">' + ip.domainPct[dk] + '<em>' + LEVEL[ip.domainLevel[dk]] + '</em></span>' +
        '<span class="caret">▼</span></summary><div class="accbody">';
      for (var f = 1; f <= 6; f++) {
        var k = dk + f, fm = CARE.ipipFacets[k], pct = ip.facetPct[k], lv = ip.facetLevel[k];
        var bd = topSet[k] ? '<span class="badge">강점 TOP</span>' : (lowSet[k] ? '<span class="badge c">주의</span>' : '');
        h += '<div class="frow" style="--c:' + dm.color + '">' +
          '<div class="fh"><b>' + k + ' ' + esc(fm.name) + '</b><span class="kd">' + k + '</span><span class="tg">' + esc(fm.tag) + '</span>' + bd +
          '<span class="fp">' + pct + '<em>' + LEVEL[lv] + '</em></span></div>' +
          '<div class="fb"><i style="width:' + pct + '%"></i></div>' +
          '<p class="fd">' + esc(lv === 'high' ? fm.hi : (lv === 'low' ? fm.lo : fm.mid)) + '</p></div>';
      }
      h += '</div></details>';
    });
    h += '<p class="hint">각 세부 지표는 4문항(4~20점)을 0~100으로 환산했어요. 표준 평균 50을 기준으로 한 상대 경향입니다.</p></div>';
    return h;
  }

  function renderTab1() {
    var ip = S.ip, d = S.desc;
    document.getElementById('tab-1').innerHTML = bigFiveHTML(ip) + rankHTML(d) + facetsHTML(ip, d) +
      '<div class="actions"><button class="btn-terra" data-goto-tab="2">다음: ② 기질 · 유형 연계 보기 →</button></div>';
    var btn = document.getElementById('accAllBtn');
    if (btn) btn.addEventListener('click', function () {
      var list = document.querySelectorAll('#tab-1 details.acc');
      var anyClosed = false;
      list.forEach(function (dt) { if (!dt.open) anyClosed = true; });
      list.forEach(function (dt) { dt.open = anyClosed; });
      btn.textContent = anyClosed ? '모두 접기' : '모두 펼치기';
    });
  }

  function axisRow(key, name, sub, pct, color) {
    return '<div class="axrow" style="--c:' + color + '">' +
      '<span class="nm">' + esc(name) + '<small>' + esc(sub) + '</small></span>' +
      '<span class="tr"><i style="width:' + pct + '%"></i></span>' +
      '<span class="vv">' + pct + '<small>' + LEVEL[CARE.lvl(pct)] + '</small></span></div>';
  }

  function tciHTML(L) {
    var t = L.tci, T = CARE.txt;
    var t4 = ['NS', 'HA', 'RD', 'P'].map(function (k) {
      var tr = CARE.tciTraits[k];
      return axisRow(k, k + ' ' + tr.name, T.tciFormula[k], t.pct[k], TCI_COLORS[k]);
    }).join('');
    var c3 = ['SD', 'C', 'ST'].map(function (k) {
      var tr = CARE.tciTraits[k];
      return axisRow(k, k + ' ' + tr.name, T.tciFormula[k], t.pct[k], TCI_COLORS[k]);
    }).join('');
    return '<div class="box"><h3>TCI 기질 · 성격 7축 <small>30개 세부 지표 조합 · 0~100</small></h3>' +
      '<p><span class="tag">기질 주축 · ' + esc(t.engine.name) + '</span><span class="tag terra">성격 주축 · ' + esc(t.char.name) + ' ' + t.pct[t.charKey] + '점</span></p>' +
      '<div class="axttl">타고난 기질 4축</div>' + t4 +
      '<div class="axttl">키우는 성격 3축</div>' + c3 +
      '<p class="hint">' + esc(t.engine.line) + '</p></div>';
  }

  function polesHTML(m) {
    return m.detail.map(function (a) {
      var lp = a.leftPct, rp = a.rightPct;
      var leftWin = a.pick === a.left;
      var lc = leftWin ? '#D97757' : '#D8E4DF';
      var rc = leftWin ? '#D8E4DF' : '#2E6F62';
      return '<div class="pole">' +
        '<div class="top"><span class="' + (leftWin ? 'win' : '') + '">' + a.left + ' ' + esc(a.leftName) + '</span>' +
        '<span class="cl">선명도 ' + a.clarity + '%</span>' +
        '<span class="' + (!leftWin ? 'win' : '') + '">' + esc(a.rightName) + ' ' + a.right + '</span></div>' +
        '<div class="tr"><i style="width:' + lp + '%;background:' + lc + '"></i><i style="width:' + rp + '%;background:' + rc + '"></i></div>' +
        '<div class="cap"><span>' + lp + '%</span><span>' + rp + '%</span></div>' +
        '<p class="sub">' + esc(a.pickDesc) + '</p>' +
        '</div>';
    }).join('');
  }

  function mbtiHTML(L) {
    var m = L.mbti, t = m.type16 || { title: '', summary: '', body: '', peer: '', elder: '' };
    return '<div class="box"><h3>MBTI 6축 · 64형 <small>Big Five에서 산출한 통합 해석</small></h3>' +
      '<p style="font-size:26px;font-weight:900;color:var(--sage);letter-spacing:.02em">' + esc(m.code6) + '</p>' +
      '<p><span class="tag">' + esc(t.title) + '</span> ' + esc(t.summary) + '</p>' +
      '<div class="poles">' + polesHTML(m) + '</div>' +
      '<p class="hint"><b>' + esc(m.at) + '축 · ' + esc(m.atInfo.name) + '</b> — ' + esc(m.atInfo.line) + '</p>' +
      '<p class="hint"><b>' + esc(m.cs) + '축 · ' + esc(m.csInfo.name) + '</b> — ' + esc(m.csInfo.line) + '</p></div>';
  }

  function donutSVG(disc) {
    var r = 52, c = 2 * Math.PI * r, off = 0, segs = '';
    ['D', 'i', 'S', 'C'].forEach(function (k) {
      var len = c * disc.share[k] / 100;
      if (len > 0) {
        segs += '<circle cx="75" cy="75" r="' + r + '" fill="none" stroke="' + CARE.discTypes[k].color +
          '" stroke-width="24" stroke-dasharray="' + (len - 1.5) + ' ' + (c - len + 1.5) + '" stroke-dashoffset="' + (-off) + '" transform="rotate(-90 75 75)"></circle>';
      }
      off += len;
    });
    return '<svg class="donut" viewBox="0 0 150 150" role="img" aria-label="DiSC 4색 비율 도넛">' +
      '<circle cx="75" cy="75" r="52" fill="none" stroke="#F2ECE1" stroke-width="24"></circle>' + segs +
      '<text x="75" y="72" text-anchor="middle" font-size="30" font-weight="900" fill="#1F2E2B">' + disc.primary + '</text>' +
      '<text x="75" y="94" text-anchor="middle" font-size="12" font-weight="700" fill="#5C6C66">주 스타일</text></svg>';
  }

  function discHTML(L) {
    var d = L.disc, P = d.primaryInfo, S2 = d.secondaryInfo;
    return '<div class="box"><h3>DiSC 행동 스타일 4색 <small>30개 세부 지표 정규화</small></h3>' +
      '<div class="discwrap">' + donutSVG(d) +
      '<div class="discbars">' + ['D', 'i', 'S', 'C'].map(function (k) {
        var x = CARE.discTypes[k];
        return '<div class="db" style="--c:' + x.color + '"><span>' + k + ' ' + esc(x.name) + '</span>' +
          '<span class="tr"><i style="width:' + d.score[k] + '%"></i></span>' +
          '<span class="vv">' + d.score[k] + ' · ' + d.share[k] + '%</span></div>';
      }).join('') + '</div></div>' +
      '<p style="margin-top:10px"><span class="tag">주 스타일 ' + d.primary + ' ' + esc(P.name) + '</span>' +
      '<span class="tag terra">보조 ' + d.secondary + ' ' + esc(S2.name) + '</span>' + (d.tie ? '<span class="tag gold">복합형</span>' : '') + '</p>' +
      '<p style="margin-top:8px">' + esc(P.line) + '</p>' +
      '<p class="hint"><b>강점</b> — ' + esc(P.strength) + '</p>' +
      '<p class="hint"><b>조심할 점</b> — ' + esc(P.oops) + '</p>' +
      '<p class="hint"><b>지칠 때</b> — ' + esc(P.drain) + '</p></div>';
  }

  function bridgeHTML(d) {
    var e = d.lensExplanation;
    return '<div class="box"><h3>한 사람 안에서 이렇게 연결됩니다</h3>' +
      '<p class="muted" style="font-size:14.5px">' + esc(e.lead) + '</p>' +
      '<p style="margin-top:10px"><b>① TCI</b> — ' + esc(e.tciHead) + '</p>' +
      '<p style="margin-top:6px"><b>② MBTI 6축</b> — ' + esc(e.mbtiHead) + '</p>' +
      '<p style="margin-top:6px"><b>③ DiSC</b> — ' + esc(e.discHead) + '</p>' +
      '<div class="react" style="margin-top:10px"><b>그래서 나는</b><br>' + esc(e.bridge) + '</div>' +
      '<details class="acc" style="--c:#7C6A9E;margin-top:10px"><summary><b>산출 공식 자세히 보기</b><span class="caret">▼</span></summary><div class="accbody">' +
      '<p class="hint"><b>TCI</b> — ' + esc(e.tciFormula || '') + '</p>' +
      '<p class="hint"><b>MBTI</b> — ' + esc(e.mbtiNote) + '</p>' +
      '<p class="hint"><b>DiSC</b> — ' + esc(e.discNote) + '</p>' +
      '<p class="hint">' + esc(CARE.txt.confidenceNote) + '</p></div></details></div>';
  }

  function renderTab2() {
    var L = S.desc.lens;
    document.getElementById('tab-2').innerHTML = tciHTML(L) + mbtiHTML(L) + discHTML(L) + bridgeHTML(S.desc) +
      '<div class="actions"><button class="btn-terra" data-goto-tab="3">다음: ③ 소통 설명서 &amp; 실전 대사 →</button>' +
      '<button class="btn-line" data-goto-tab="1">← ① Big Five 30지표</button></div>';
  }

  function scriptCards(list) {
    return list.map(function (s) {
      return '<div class="sc"><h4>' + esc(s.title) + '</h4>' +
        (s.react ? '<div class="react"><b>당신의 기질은 이 순간 이렇게 반응하기 쉬워요</b><br>' + esc(s.react) + '</div>' : '') +
        '<div class="say bad"><span class="mk">✕</span><span><b>이렇게 말하면 부딪혀요</b><br>' + esc(s.bad) + '</span></div>' +
        '<div class="say good"><span class="mk">✓</span><span><b>' + (s.react ? '한 박자 바꿔 이렇게' : '이렇게 말해 보세요') + '</b><br>' + esc(s.good) + '</span></div></div>';
    }).join('');
  }

  function renderTab3() {
    var d = S.desc;
    var h = '';
    h += '<div class="box"><h3>나의 소통 원칙</h3>' +
      d.principles.map(function (p) {
        return '<div class="prin"><b>' + esc(p.label) + '</b><p>' + esc(p.text) + '</p></div>';
      }).join('') + '</div>';
    h += '<div class="box"><h3>에너지 · 지치는 신호 · 10분 회복법</h3>' +
      '<div class="twocol">' +
      '<div class="mini"><b>에너지가 오르는 때</b><p>' + esc(d.energy.gain) + '</p></div>' +
      '<div class="mini"><b>지치는 신호</b><p>' + esc(d.energy.drain) + '</p></div>' +
      '</div>' +
      '<div class="prin" style="margin-top:10px"><b>10분 회복법</b><p>' + esc(d.energy.recharge) + '</p></div>' +
      '<p class="hint"><b>' + esc(d.elderSignal) + '</b></p></div>';
    h += '<div class="box"><h3>강사가 전해 주는 한마디 <small>칭찬 1줄 · 코칭 1줄</small></h3>' +
      '<div class="coachline"><b>칭찬</b><p>' + esc(d.coach.praise) + '</p></div>' +
      '<div class="coachline fb"><b>코칭</b><p>' + esc(d.coach.feedback) + '</p></div>' +
      '<div class="badges" style="margin-top:11px">' + d.badges.map(function (b) {
        return '<span class="badgechip' + (b.name === '안정형' ? ' sage' : '') + '">' + esc(b.name) + '</span>';
      }).join('') + '</div>' +
      '<p class="badgehint">' + d.badges.map(function (b) { return esc(b.hint); }).join(' ') + '</p></div>';
    h += '<div class="box"><h3>🤝 동료 편 실전 대사 <small>상황별 ❌ → ✅</small></h3>' + scriptCards(d.peerScripts) + '</div>';
    h += '<div class="box"><h3>🤍 어르신 편 실전 대사 <small>상황별 ❌ → ✅</small></h3>' + scriptCards(d.elderScripts) + '</div>';
    h += '<div class="box"><h3>💬 상대 유형별 전환 멘트 <small>나와 다른 상대를 만났을 때</small></h3>' +
      d.switchLines.map(function (s) {
        return '<div class="switchcard"><div class="who">' + esc(s.who) + '</div><div class="pr">' + esc(s.principle) + '</div>' +
          '<div class="line">' + esc(s.line) + '</div></div>';
      }).join('') + '</div>';
    h += '<div class="box"><h3>동료에게 이렇게 말해 주면 좋아요 <small>3가지</small></h3><ul class="inline">' +
      d.peerAsk.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>';
    h += '<div class="box"><h3>✍️ 오늘 나의 한마디 약속</h3>' +
      '<p class="muted" style="font-size:14.5px">오늘 돌아가서 딱 한 번 해 볼 말이나 행동을 적어 두세요. 저장 이미지에도 함께 담깁니다.</p>' +
      '<textarea class="promise" id="promiseInput" maxlength="120" placeholder="예: 어르신께 묻기 전에 3초 기다리기">' + esc(S.promise) + '</textarea>' +
      '<p class="hint" id="promiseState">' + (S.promise ? '저장됐어요 ✓' : '') + '</p></div>';
    h += '<div class="actions">' +
      '<button class="btn-primary" id="copyBtn">📋 결과 텍스트 복사하기</button>' +
      '<button class="btn-terra" id="imgBtn">🖼️ PNG 리포트 카드 저장</button>' +
      '<button class="btn-line" id="resetBtn">↺ 처음부터 다시 진단하기</button></div>';
    h += '<div class="submitbox" id="submitBox"><h3>📤 강사 화면으로 전송 · 세션 코드</h3>' +
      '<div class="sessrow"><label for="resSessionInput">세션 코드</label>' +
      '<input type="text" id="resSessionInput" maxlength="32" autocomplete="off" spellcheck="false" value="' + esc(S.session) + '">' +
      '<button type="button" id="resSessionApply">적용</button></div>' +
      '<div class="substat" id="subState">' + esc(subStateText()) + '</div>' +
      '<div class="actions"><button class="btn-line" id="resendBtn">📤 강사 화면으로 다시 보내기</button></div>' +
      '<p class="hint">전송되는 정보는 <b>별명(또는 번호)과 요약 결과(5요인·30세부지표·유형 코드·코칭 요약)</b>뿐이에요. 실명·연락처는 전송되지 않습니다.</p></div>';
    document.getElementById('tab-3').innerHTML = h;

    var inp = document.getElementById('promiseInput');
    var ps = document.getElementById('promiseState');
    inp.addEventListener('input', function () {
      S.promise = inp.value.slice(0, 120);
      lsSet(LS.promise, S.promise);
      ps.textContent = S.promise ? '저장됐어요 ✓' : '';
    });
    document.getElementById('copyBtn').addEventListener('click', copyGuide);
    document.getElementById('imgBtn').addEventListener('click', saveImage);
    document.getElementById('resetBtn').addEventListener('click', function () {
      ask('처음부터 다시 진단할까요?', '이 폰에 저장된 120문항 응답과 약속이 모두 지워집니다. (강사 화면에 이미 보낸 결과는 그대로 남아요)', '지우고 다시', resetAll);
    });
    document.getElementById('resendBtn').addEventListener('click', onResend);
    document.getElementById('resSessionApply').addEventListener('click', onApplyResultSession);
    updateSubState();
  }

  function onApplyResultSession() {
    var v = cleanSession(document.getElementById('resSessionInput').value);
    if (!v) { toast('세션 코드는 영문·숫자·-·_ 2~32자로 입력해 주세요'); return; }
    S.session = v; lsSet(LS.session, S.session);
    document.getElementById('resSessionInput').value = v;
    S.sub = null; lsDel(LS.sub);
    updateSubState();
    toast('세션 코드를 ' + v + ' 로 바꿨어요');
  }

  function subStateText() {
    if (S.submitting) return '보내는 중이에요…';
    if (S.sub && S.sub.ok) {
      return '✓ 강사 화면에 안전하게 전달됐어요. (세션 ' + S.session + ' · ' + new Date(S.sub.ts).toLocaleTimeString('ko-KR') +
        ') 다시 보내면 같은 사람으로 수정됩니다.';
    }
    if (S.sub && !S.sub.ok) return S.sub.msg || '지금은 전달되지 않았어요. 결과는 내 폰에 그대로 있어요.';
    if (!S.share) return '공유가 꺼져 있어 이 폰에만 저장됐어요. 보내려면 아래 "다시 보내기"를 눌러 주세요.';
    return '아직 보내지 않았어요.';
  }
  function updateSubState() {
    var el = document.getElementById('subState');
    if (!el) return;
    el.textContent = subStateText();
    el.className = 'substat' + (S.sub && S.sub.ok ? ' ok' : (S.sub && !S.sub.ok ? ' err' : ''));
  }

  function renderResult() {
    if (!S.ip) {
      if (!allAnswered()) { show('start'); return; }
      S.ip = CARE.scoreIPIP(S.ans);
      S.desc = CARE.describe(S.ip);
    }
    var d = S.desc, ip = S.ip;
    document.getElementById('academicResult').innerHTML = '<b>학술 안내</b> ' + esc(CARE.txt.academicNote);
    var chips = d.bigFiveChips.map(function (c) {
      return '<div class="bfchip"><b>' + c.key + '</b><small>' + esc(c.name) + '</small><em>' + c.pct + '</em></div>';
    }).join('');
    document.getElementById('resultHero').innerHTML =
      '<div class="rhero">' +
      '<div class="k">종합 소통 프로필</div>' +
      (S.nick ? '<div class="who">' + esc(S.nick) + ' 님의 심층 리포트</div>' : '<div class="who">120문항 · 30세부지표 심층 리포트</div>') +
      '<h2>「' + esc(d.archetype.name) + '」</h2>' +
      '<div class="one">' + esc(d.coreLine) + '</div>' +
      '<div class="codes"><span>' + esc(d.codes.mbti) + '</span><span>DiSC ' + esc(d.codes.disc) + '</span><span>' + esc(d.codes.tciTop) + '</span></div>' +
      '<div class="bfchips">' + chips + '</div></div>';
    renderTab1(); renderTab2(); renderTab3();
    setTab(S.tab || 1);
  }

  function setTab(n) {
    n = Number(n) || 1;
    S.tab = n;
    Array.prototype.forEach.call(document.querySelectorAll('#resultTabs .tab'), function (b) {
      var on = b.getAttribute('data-tab') === String(n);
      b.classList.toggle('on', on);
      b.setAttribute('aria-current', on ? 'true' : 'false');
    });
    [1, 2, 3].forEach(function (k) {
      var el = document.getElementById('tab-' + k);
      if (el) el.classList.toggle('hide', k !== n);
    });
    window.scrollTo(0, 0);
  }

  /* ---------------- 복사 ---------------- */
  function guideText() {
    var d = S.desc, ip = S.ip, L = d.lens;
    var Ls = [];
    Ls.push('🌿 심층 기질 · 소통 진단 리포트' + (S.nick ? ' — ' + S.nick : ''));
    Ls.push('「' + d.archetype.name + '」 — ' + d.coreLine);
    Ls.push('MBTI ' + d.codes.mbti + ' · DiSC ' + d.codes.disc + ' · TCI ' + d.codes.tciTop);
    Ls.push('Big Five — ' + CARE.ipipDomainOrder.map(function (k) { return k + ' ' + CARE.ipipDomains[k].name + ' ' + ip.domainPct[k]; }).join(' / '));
    Ls.push('');
    Ls.push('1) 강점 TOP 5');
    d.strengths.forEach(function (x, i) { Ls.push(' ' + (i + 1) + '. ' + x.key + ' ' + x.name + ' ' + x.pct + ' — ' + x.text); });
    Ls.push('');
    Ls.push('2) 지칠 때 먼저 살펴볼 취약 TOP 3');
    d.cautions.forEach(function (x, i) { Ls.push(' ' + (i + 1) + '. ' + x.key + ' ' + x.name + ' ' + x.pct + ' — ' + x.text); });
    Ls.push('');
    Ls.push('3) TCI 기질·성격 7축 — ' + ['NS', 'HA', 'RD', 'P', 'SD', 'C', 'ST'].map(function (k) { return k + ' ' + L.tci.pct[k]; }).join(' / '));
    Ls.push('   기질 주축: ' + L.tci.engine.name + ' / 성격 주축: ' + L.tci.char.name);
    Ls.push('4) MBTI 6축(64형): ' + L.mbti.code6 + ' — ' + (L.mbti.type16 ? L.mbti.type16.title : ''));
    Ls.push('5) DiSC 행동 스타일: ' + L.disc.primary + ' ' + L.disc.primaryInfo.name + ' · 보조 ' + L.disc.secondary + ' ' + L.disc.secondaryInfo.name);
    Ls.push('');
    Ls.push('6) 나의 소통 원칙');
    d.principles.forEach(function (p) { Ls.push(' - ' + p.label + ': ' + p.text); });
    Ls.push(' - 지치는 신호: ' + d.energy.drain);
    Ls.push(' - 10분 회복법: ' + d.energy.recharge);
    Ls.push('');
    Ls.push('7) 강사 한마디');
    Ls.push(' - 칭찬: ' + d.coach.praise);
    Ls.push(' - 코칭: ' + d.coach.feedback);
    Ls.push('');
    Ls.push('8) 동료 편 실전 대사');
    d.peerScripts.forEach(function (s) {
      Ls.push(' [' + s.title + ']');
      Ls.push('   ✕ ' + s.bad.replace(/\s+/g, ' '));
      Ls.push('   ✓ ' + s.good.replace(/\s+/g, ' '));
    });
    Ls.push('');
    Ls.push('9) 어르신 편 실전 대사');
    d.elderScripts.forEach(function (s) {
      Ls.push(' [' + s.title + ']');
      Ls.push('   · 나의 반응: ' + s.react);
      Ls.push('   ✕ ' + s.bad.replace(/\s+/g, ' '));
      Ls.push('   ✓ ' + s.good.replace(/\s+/g, ' '));
    });
    Ls.push('');
    Ls.push('10) 상대 유형별 전환 멘트');
    d.switchLines.forEach(function (s) { Ls.push(' - ' + s.who + ': ' + s.line.replace(/\s+/g, ' ')); });
    Ls.push('');
    Ls.push('11) 오늘 나의 한마디 약속');
    Ls.push(' - ' + (S.promise || '(아직 적지 않음)'));
    Ls.push('');
    Ls.push('— ' + CARE.txt.academicNote);
    Ls.push('HI lab · 심층 기질 · 소통 진단');
    return Ls.join('\n');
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

  /* ---------------- PNG 리포트 카드 (Canvas 고해상도) ---------------- */
  function saveImage() {
    var d = S.desc, ip = S.ip, L = d.lens;
    var W = 1080, H = 1920;
    var cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    var ctx = cv.getContext('2d');
    var fam = '"Pretendard","Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR","Noto Sans CJK KR",sans-serif';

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

    function render(scale) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#FAF8F3'; ctx.fillRect(0, 0, W, H);
      var g = ctx.createLinearGradient(0, 0, W, 380);
      g.addColorStop(0, '#245A50'); g.addColorStop(1, '#3C8574');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, 380);
      ctx.fillStyle = '#F7D9B6';
      ctx.beginPath(); ctx.arc(W - 70, 40, 150, 0, Math.PI * 2); ctx.globalAlpha = .16; ctx.fill(); ctx.globalAlpha = 1;

      function font(sz, w) { return (w || 500) + ' ' + Math.round(sz * scale) + 'px ' + fam; }
      var x = 64, maxW = W - 128, y = 78;
      ctx.fillStyle = '#CFE2DB'; ctx.font = font(25, 700);
      ctx.fillText('심층 기질 · 소통 진단  |  IPIP-NEO-120', x, y); y += 58 * scale;
      ctx.fillStyle = '#FFFFFF'; ctx.font = font(54, 900);
      y = wrap(ctx, '「' + d.archetype.name + '」', x, y, maxW, 66 * scale) + 4 * scale;
      ctx.fillStyle = '#E6F0EC'; ctx.font = font(26, 500);
      y = wrap(ctx, d.coreLine, x, y, maxW, 38 * scale) + 8 * scale;
      ctx.fillStyle = '#F7D9B6'; ctx.font = font(27, 800);
      y = wrap(ctx, [d.codes.mbti, 'DiSC ' + d.codes.disc, 'TCI ' + d.codes.tciTop].join('  ·  ') + (S.nick ? '  ·  ' + S.nick : ''), x, y, maxW, 38 * scale) + 2 * scale;

      /* Big Five 5 chips */
      var cy = 278;
      var cw = (maxW - 4 * 10) / 5;
      CARE.ipipDomainOrder.forEach(function (k, i) {
        var bx = x + i * (cw + 10);
        ctx.fillStyle = 'rgba(255,255,255,.14)'; ctx.strokeStyle = 'rgba(255,255,255,.28)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(bx, cy, cw, 78 * scale, 14); else ctx.rect(bx, cy, cw, 78 * scale); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#F7D9B6'; ctx.font = font(19, 800); ctx.textAlign = 'center';
        ctx.fillText(k + ' ' + CARE.ipipDomains[k].name, bx + cw / 2, cy + 26 * scale);
        ctx.fillStyle = '#FFFFFF'; ctx.font = font(30, 900);
        ctx.fillText(String(ip.domainPct[k]), bx + cw / 2, cy + 62 * scale);
        ctx.textAlign = 'left';
      });

      var y0 = 380 + 34 * scale;
      y = y0;
      function section(title) {
        ctx.fillStyle = '#2E6F62'; ctx.font = font(30, 900);
        y = wrap(ctx, title, x, y, maxW, 40 * scale) + 2 * scale;
        ctx.fillStyle = '#E7DFD2'; ctx.fillRect(x, y - 12 * scale, maxW, 2 * scale); y += 18 * scale;
      }
      function para(txt, color, weight, sz) {
        ctx.fillStyle = color || '#3B4B46'; ctx.font = font(sz || 24, weight || 500);
        y = wrap(ctx, txt, x, y, maxW, (sz || 24) * 1.48 * scale) + 5 * scale;
      }
      section('1. 강점 TOP 5');
      d.strengths.forEach(function (f, i) {
        para((i + 1) + '. ' + f.key + ' ' + f.name + ' — ' + f.pct + '점', '#1F2E2B', 800, 25);
        para(f.text, '#5C6C66', 500, 22);
      });
      y += 6 * scale;
      section('2. 지칠 때 먼저 살펴볼 취약 TOP 3');
      d.cautions.forEach(function (f, i) {
        para((i + 1) + '. ' + f.key + ' ' + f.name + ' — ' + f.pct + '점', '#A4553A', 800, 25);
        para(f.text, '#5C6C66', 500, 22);
      });
      y += 6 * scale;
      section('3. 기질 · 유형 연계');
      para('TCI  ' + ['NS', 'HA', 'RD', 'P', 'SD', 'C', 'ST'].map(function (k) { return k + ' ' + L.tci.pct[k]; }).join('  ·  '), '#1F2E2B', 700, 23);
      para('기질 주축 ' + L.tci.engine.name + ' / 성격 주축 ' + L.tci.char.name, '#5C6C66', 500, 22);
      para('MBTI  ' + L.mbti.code6 + ' · ' + (L.mbti.type16 ? L.mbti.type16.title : ''), '#1F2E2B', 700, 23);
      para('DiSC  ' + L.disc.primary + ' ' + L.disc.primaryInfo.name + ' · 보조 ' + L.disc.secondary + ' ' + L.disc.secondaryInfo.name, '#1F2E2B', 700, 23);
      y += 6 * scale;
      section('4. 나의 소통 원칙');
      d.principles.forEach(function (p) { para('· ' + p.label + ': ' + p.text, '#3B4B46', 500, 22); });
      y += 6 * scale;
      section('5. 오늘 나의 한마디 약속');
      para(S.promise || '(앱에서 적어 보세요)', '#C4623F', 800, 26);

      ctx.fillStyle = '#8A918C'; ctx.font = font(18, 500);
      ctx.fillText('IPIP-NEO-120 (Johnson, 2014) 공개 문항 기반 · 임상·채용 선발 도구 아님 · HI lab', x, H - 40);
      return y;
    }
    var endY = render(1);
    if (endY > H - 80) { var sc = Math.max(0.62, (H - 80) / endY); render(sc); }

    cv.toBlob(function (blob) {
      if (!blob) { toast('이미지를 만들지 못했어요'); return; }
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = '심층기질_소통진단.png';
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      toast('PNG 리포트 카드로 저장했어요 (사진첩·다운로드 확인)');
    }, 'image/png');
  }

  /* ---------------- Firebase 제출 ---------------- */
  function submitResult(auto) {
    if (!S.ip || S.submitting) return;
    S.submitting = true;
    updateSubState();
    var payload = CARE.toPayload(S.ip, { nick: S.nick || '익명', group: '', promise: S.promise, isDemo: false });
    var url = FB + '/care_sessions/' + encodeURIComponent(S.session) + '/responses/' + encodeURIComponent(S.respId) + '.json';
    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var to = setTimeout(function () { if (ctrl) ctrl.abort(); }, 12000);
    fetch(url, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload), signal: ctrl ? ctrl.signal : undefined
    }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }).then(function () {
      clearTimeout(to);
      S.submitting = false;
      S.sub = { ok: true, ts: Date.now(), session: S.session };
      lsSet(LS.sub, JSON.stringify(S.sub));
      updateSubState();
      toast('강사 화면에 안전하게 전달됐어요 ✓');
    }).catch(function () {
      clearTimeout(to);
      S.submitting = false;
      S.sub = { ok: false, ts: Date.now(), msg: '지금은 전달되지 않았어요(인터넷·서버 상태). 결과는 내 폰에 그대로 있고, 잠시 후 "다시 보내기"를 눌러 주세요.' };
      lsSet(LS.sub, JSON.stringify(S.sub));
      updateSubState();
      toast('전달 실패 — 결과는 내 폰에 그대로 있어요');
    });
  }

  function onResend() {
    if (S.submitting) return;
    if (!S.share) {
      ask('강사 화면으로 결과를 보낼까요?', '별명(또는 번호)과 요약 결과만 전송돼요. 실명·연락처는 전송되지 않습니다.', '보내기', function () {
        S.share = true; lsSet(LS.share, '1');
        submitResult(false);
      });
      return;
    }
    submitResult(false);
  }

  /* ---------------- 초기화 ---------------- */
  function resetAll() {
    lsDel(LS.ans); lsDel(LS.promise); lsDel(LS.sub); lsDel(LS.page);
    S.ans = []; for (var i = 0; i < TOTAL; i++) S.ans.push(null);
    S.promise = ''; S.sub = null; S.page = 0; S.ip = null; S.desc = null;
    S.respId = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    lsSet(LS.resp, S.respId);
    show('start');
    toast('초기화했어요. 처음부터 다시 진단하면 됩니다');
  }

  /* ---------------- 이벤트 ---------------- */
  document.getElementById('startBtn').addEventListener('click', function () {
    S.nick = (document.getElementById('nickInput').value || '').trim().slice(0, 20);
    lsSet(LS.nick, S.nick);
    var sv = cleanSession(document.getElementById('sessionInput').value);
    if (sv) { S.session = sv; lsSet(LS.session, sv); }
    S.share = document.getElementById('shareChk').checked;
    lsSet(LS.share, S.share ? '1' : '0');
    if (allAnswered()) { S.ip = null; S.desc = null; show('result'); return; }
    var f = firstUnansweredFrom(0);
    showQuiz(f >= 0 ? pageOf(f) : 0);
  });
  document.getElementById('applySessionBtn').addEventListener('click', function () {
    var v = cleanSession(document.getElementById('sessionInput').value);
    if (!v) { toast('세션 코드는 영문·숫자·-·_ 2~32자로 입력해 주세요'); return; }
    S.session = v; lsSet(LS.session, v);
    document.getElementById('sessionInput').value = v;
    toast('세션 코드를 ' + v + ' 로 설정했어요');
  });
  document.getElementById('resumeBtn').addEventListener('click', function () {
    if (allAnswered()) { S.ip = null; S.desc = null; show('result'); return; }
    var f = firstUnansweredFrom(0);
    showQuiz(f >= 0 ? pageOf(f) : 0);
  });
  document.getElementById('restartBtn').addEventListener('click', function () {
    ask('처음부터 다시 할까요?', '지금까지 저장된 응답이 지워지고 1번 문항부터 시작합니다.', '지우고 시작', function () {
      lsDel(LS.ans); lsDel(LS.page); lsDel(LS.sub);
      S.ans = []; for (var i = 0; i < TOTAL; i++) S.ans.push(null);
      S.sub = null; S.page = 0;
      showQuiz(0);
    });
  });
  document.getElementById('pageHost').addEventListener('click', onOptionClick);
  document.getElementById('nextBtn').addEventListener('click', onNext);
  document.getElementById('prevBtn').addEventListener('click', function () {
    if (S.page === 0) { show('start'); return; }
    showQuiz(S.page - 1); window.scrollTo(0, 0);
  });
  document.addEventListener('click', function (e) {
    var gt = e.target.closest('[data-goto-tab]');
    if (gt) { setTab(gt.getAttribute('data-goto-tab')); }
  });
  Array.prototype.forEach.call(document.querySelectorAll('#resultTabs .tab'), function (b) {
    b.addEventListener('click', function () { setTab(b.getAttribute('data-tab')); });
  });

  load();
  show('start');
})();
