/* ============================================================================
   강사용 대시보드 · 심층 기질 · 소통 진단 (IPIP-NEO-120 · HI lab)
   - Firebase Realtime Database (care_sessions/{세션}/responses) 실시간 수신
   - v2_ipip120 레코드만 집계 (이전 v1 레코드는 안전하게 분리 표시)
   - 개인정보: 별명(번호)·조·요약 점수만. 실명·연락처 수집 없음.
   ========================================================================== */
(function () {
  'use strict';
  var FB = 'https://hi-lab-34a5e-default-rtdb.asia-southeast1.firebasedatabase.app';
  var LOCK_SALT = 'hilab.care.v1|';
  var LOCK_HASH = '4bab3e2cbef9029843cbdb408e07f9fcb5cf38cf83f9074c7e3c2955f15d47e8';
  var UNLOCK_KEY = 'hilab.care.unlocked';
  var SESS_KEY = 'care.admin.session.v1';

  var S = { session: '', rows: {}, es: null, poll: null, lastFetch: 0, teams: null, mode: 'balance' };

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function toast(msg) {
    var t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove('show'); }, 2400);
  }
  var confirmCb = null;
  function ask(title, text, okLabel, cb) {
    $('cTitle').textContent = title; $('cText').innerHTML = text; $('cOk').textContent = okLabel || '확인';
    confirmCb = cb; $('confirmModal').classList.add('show');
  }
  $('cCancel').addEventListener('click', function () { $('confirmModal').classList.remove('show'); confirmCb = null; });
  $('cOk').addEventListener('click', function () {
    $('confirmModal').classList.remove('show');
    var cb = confirmCb; confirmCb = null; if (cb) cb();
  });

  /* ---------------- 잠금 ---------------- */
  function hex(buf) {
    return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  function sha256(str) {
    if (!(window.crypto && crypto.subtle)) return Promise.reject(new Error('no-subtle'));
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(str)).then(hex);
  }
  function unlocked() {
    try { return sessionStorage.getItem(UNLOCK_KEY) === '1'; } catch (e) { return false; }
  }
  $('lockForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var pw = $('pw').value || '';
    $('lockErr').textContent = '';
    if (pw.length < 4) { $('lockErr').textContent = '4자리를 입력해 주세요.'; return; }
    sha256(LOCK_SALT + pw).then(function (h) {
      if (h === LOCK_HASH) {
        try { sessionStorage.setItem(UNLOCK_KEY, '1'); } catch (err) {}
        $('lock').classList.add('hide');
        start();
      } else {
        $('lock').classList.add('shake');
        setTimeout(function () { $('lock').classList.remove('shake'); }, 450);
        $('lockErr').textContent = '비밀번호가 맞지 않아요.';
        $('pw').value = '';
      }
    }).catch(function () {
      $('lockErr').textContent = '이 브라우저에서는 잠금 확인이 어려워요. https 주소로 열어 주세요.';
    });
  });

  /* ---------------- 세션 / URL ---------------- */
  function todayCode(letter) {
    var d = new Date();
    return ('0' + (d.getMonth() + 1)).slice(-2) + ('0' + d.getDate()).slice(-2) + '-' + (letter || 'A');
  }
  function loadSession() {
    var s = '';
    try { s = localStorage.getItem(SESS_KEY) || ''; } catch (e) {}
    if (!/^[A-Za-z0-9_-]{2,32}$/.test(s)) s = todayCode('A');
    S.session = s;
  }
  function saveSession() { try { localStorage.setItem(SESS_KEY, S.session); } catch (e) {} }
  function nodeUrl(suffix) {
    return FB + '/care_sessions/' + encodeURIComponent(S.session) + '/' + (suffix || '');
  }
  function participantUrl() {
    var base = location.origin + location.pathname.replace(/admin\.html?$/i, '');
    return base + '?s=' + encodeURIComponent(S.session);
  }

  /* ---------------- Firebase 읽기/쓰기 ---------------- */
  function fetchRows(silent) {
    S.lastFetch = Date.now();
    return fetch(nodeUrl('responses.json'), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (data) {
        S.rows = data || {};
        setLive('실시간 연결됨', 'ok');
        renderAll();
      })
      .catch(function (e) {
        if (!silent) toast('불러오지 못했어요: ' + e.message);
        setLive('연결 확인 중…', 'warn');
      });
  }
  function putRow(id, obj) {
    return fetch(nodeUrl('responses/' + encodeURIComponent(id) + '.json'), {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(obj)
    }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return true; });
  }
  function del(path) {
    return fetch(nodeUrl(path + '.json'), { method: 'DELETE' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status); return true;
    });
  }

  function setLive(text, cls) {
    var el = $('live');
    el.className = 'live ' + (cls || '');
    el.querySelector('span').textContent = text;
  }
  function stopLive() {
    if (S.es) { try { S.es.close(); } catch (e) {} S.es = null; }
    if (S.poll) { clearInterval(S.poll); S.poll = null; }
  }
  function connect() {
    stopLive();
    setLive('연결 중…', '');
    var url = nodeUrl('responses.json');
    if (window.EventSource) {
      try {
        S.es = new EventSource(url);
        S.es.addEventListener('put', onEvent);
        S.es.addEventListener('patch', onEvent);
        S.es.addEventListener('open', function () { setLive('실시간 연결됨', 'ok'); });
        S.es.addEventListener('error', function () { setLive('재연결 중… (자동 새로고침 유지)', 'warn'); });
      } catch (e) { S.es = null; }
    }
    S.poll = setInterval(function () { if (Date.now() - S.lastFetch > 7000) fetchRows(true); }, 4000);
    fetchRows();
  }
  function onEvent(ev) {
    try {
      var d = JSON.parse(ev.data);
      if (!d || typeof d.path !== 'string') return;
      if (d.path === '/') { S.rows = d.data || {}; }
      else {
        var key = d.path.replace(/^\//, '');
        if (d.data === null) delete S.rows[key];
        else S.rows[key] = d.data;
      }
      renderAll();
    } catch (e) { fetchRows(true); }
  }

  /* 행 정리: v2만 집계, v1은 legacy로 분리 */
  function rawList() {
    return Object.keys(S.rows).map(function (k) {
      var r = S.rows[k];
      if (!r || typeof r !== 'object') return null;
      r._id = k;
      return r;
    }).filter(Boolean);
  }
  function legacyRows() {
    return rawList().filter(function (r) { return !CARE.isV2Row(r); });
  }
  function rows() {
    return rawList().filter(CARE.isV2Row).map(function (r) {
      var ip = CARE.rehydrate(r);
      if (!ip) return null;
      return {
        _id: r._id, rec: r, ipip: ip,
        nick: r.nick, group: r.group, ts: r.ts, isDemo: r.isDemo, promise: r.promise,
        tci: r.tci, mbti: r.mbti, disc: r.disc
      };
    }).filter(Boolean).sort(function (a, b) {
      var ga = String(a.group || ''), gb = String(b.group || '');
      if (ga !== gb) return ga < gb ? -1 : 1;
      return (a.ts || 0) - (b.ts || 0);
    });
  }

  /* ---------------- 렌더 ---------------- */
  function renderAll() {
    var rs = rows();
    var lg = legacyRows();
    var demoN = rs.filter(function (r) { return r.isDemo; }).length;
    $('statMeta').textContent = '응답 ' + rs.length + '명' + (demoN ? ' (샘플 ' + demoN + '명 포함)' : '') + (lg.length ? ' · 이전 v1 ' + lg.length + '건 제외' : '');
    renderStats(rs);
    renderLegacy(lg);
    syncFilters(rs);
    renderCards(rs);
    if (S.teams) renderTeams();
    $('participantUrlText').textContent = participantUrl();
    $('sessionCode').value = S.session;
  }
  function renderLegacy(lg) {
    var box = $('legacyBox');
    if (!lg.length) { box.classList.add('hide'); return; }
    box.classList.remove('hide');
    box.innerHTML = '<b>이전 버전(v1) 응답 ' + lg.length + '건</b>이 이 세션에 남아 있어요. 새 v2 리포트(IPIP-NEO-120) 통계·카드·CSV에는 포함하지 않고 안전하게 건너뜁니다.';
  }

  var DCOLORS = { N: '#3C6D8C', E: '#D97757', O: '#7C6A9E', A: '#2E6F62', C: '#C79A28' };
  var TCI_COLORS = { NS: '#C79A28', HA: '#3C6D8C', RD: '#D97757', P: '#2E6F62', SD: '#5A8B7D', C: '#A9703F', ST: '#7C6A9E' };

  function renderStats(rs) {
    var n = rs.length;
    /* Big Five 5요인 평균 */
    if (!n) {
      $('bigFiveAvg').innerHTML = '<p style="font-size:13.5px;color:#5C6C66">응답이 오면 자동으로 채워집니다.</p>';
    } else {
      $('bigFiveAvg').innerHTML = CARE.ipipDomainOrder.map(function (k) {
        var dm = CARE.ipipDomains[k];
        var avg = CARE.avgOf(rs, function (r) { return r.ipip.domainPct[k]; });
        return '<div class="brow" style="--c:' + dm.color + '"><span class="nm">' + k + ' ' + esc(dm.name) + '<small>' + esc(dm.tag) + '</small></span>' +
          '<span class="tr"><i style="width:' + avg + '%"></i></span><span class="vv">' + avg + '</span></div>';
      }).join('');
    }
    /* 팀 최고 TOP5 / 주의 LOW5 세부 지표 */
    if (!n) {
      $('facetTop').innerHTML = '<p style="font-size:12.5px;color:#5C6C66">응답이 오면 채워집니다.</p>';
      $('facetLow').innerHTML = '';
    } else {
      var rank = CARE.facetRank(rs);
      $('facetTop').innerHTML = rank.top5.map(function (f) {
        return '<div class="frow2" style="--c:' + DCOLORS[f.domain] + '"><span>' + f.key + ' ' + esc(f.name) + '</span>' +
          '<span class="tr"><i style="width:' + f.avg + '%"></i></span><span class="vv">' + f.avg + '<small>원 ' + f.pctAvg + '</small></span></div>';
      }).join('');
      $('facetLow').innerHTML = rank.low5.map(function (f) {
        return '<div class="frow2" style="--c:' + DCOLORS[f.domain] + '"><span>' + f.key + ' ' + esc(f.name) + '</span>' +
          '<span class="tr"><i style="width:' + f.avg + '%"></i></span><span class="vv">' + f.avg + '<small>원 ' + f.pctAvg + '</small></span></div>';
      }).join('');
    }
    /* TCI 기질 분포 (주 기질) + 7축 평균 */
    if (!n) {
      $('tciDist').innerHTML = '<p style="font-size:13.5px;color:#5C6C66">응답이 오면 자동으로 채워집니다.</p>';
      $('tciAvg').innerHTML = '';
    } else {
      var pkeys = ['NS', 'HA', 'RD', 'P', 'BAL'];
      var cnt = {}; pkeys.forEach(function (k) { cnt[k] = 0; });
      rs.forEach(function (r) { var p = (r.tci && r.tci.primary) || 'BAL'; cnt[p] = (cnt[p] || 0) + 1; });
      $('tciDist').innerHTML = pkeys.map(function (k) {
        var name = k === 'BAL' ? '균형형' : CARE.tciTraits[k].name;
        var c = cnt[k]; var pct = Math.round(c / n * 100);
        return '<div class="brow" style="--c:' + (TCI_COLORS[k] || '#5A8B7D') + '"><span class="nm">' + k + ' ' + name + '</span>' +
          '<span class="tr"><i style="width:' + pct + '%"></i></span><span class="vv">' + c + '명</span></div>';
      }).join('');
      $('tciAvg').innerHTML = ['NS', 'HA', 'RD', 'P', 'SD', 'C', 'ST'].map(function (k) {
        var avg = CARE.avgOf(rs, function (r) { return r.tci && r.tci.pct ? r.tci.pct[k] : 0; });
        return '<div class="brow" style="--c:' + TCI_COLORS[k] + '"><span class="nm">' + k + ' ' + CARE.tciTraits[k].name + '</span>' +
          '<span class="tr"><i style="width:' + avg + '%"></i></span><span class="vv">' + avg + '</span></div>';
      }).join('');
    }
    /* MBTI 6축 분포 — 방향 정확히: left% 만큼 왼쪽 칸, right% 만큼 오른쪽 칸 */
    if (!n) {
      $('mbtiDist').innerHTML = '<p style="font-size:13.5px;color:#5C6C66">응답이 오면 자동으로 채워집니다.</p>';
    } else {
      $('mbtiDist').innerHTML = CARE.mbtiAxes.map(function (a) {
        var left = 0, bad = 0;
        rs.forEach(function (r) {
          var ax = r.mbti && r.mbti.axes ? r.mbti.axes[a.key] : null;
          var pick = ax ? ax.pick : (r.mbti && r.mbti.base ? r.mbti.base.charAt(CARE.mbtiAxes.indexOf(a)) : '');
          if (pick === a.left) left++; else if (pick === a.right) bad++;
        });
        var leftPct = Math.round(left / n * 100);
        var rightPct = 100 - leftPct;
        var bars = (leftPct > 0 ? '<i class="l" style="width:' + leftPct + '%;background:#D97757"></i>' : '') +
          (rightPct > 0 ? '<i class="r" style="width:' + rightPct + '%;background:#2E6F62"></i>' : '');
        return '<div class="axis" data-axis="' + a.key + '" data-left="' + leftPct + '" data-right="' + rightPct + '">' +
          '<span>' + a.left + ' ' + esc(a.leftName) + '</span>' +
          '<span class="tr">' + bars + '</span>' +
          '<span>' + esc(a.rightName) + ' ' + a.right + '</span></div>' +
          '<div class="axisnum">' + a.left + ' ' + leftPct + '% · ' + a.right + ' ' + rightPct + '%</div>';
      }).join('');
    }
    /* DiSC */
    if (!n) {
      $('discDist').innerHTML = '<p style="font-size:13.5px;color:#5C6C66">응답이 오면 자동으로 채워집니다.</p>';
    } else {
      $('discDist').innerHTML = ['D', 'i', 'S', 'C'].map(function (k) {
        var c = rs.filter(function (r) { return r.disc && r.disc.primary === k; }).length;
        var pct = Math.round(c / n * 100);
        return '<div class="brow" style="--c:' + CARE.discTypes[k].color + '"><span class="nm">' + k + ' ' + esc(CARE.discTypes[k].name) + '<small>' + esc(CARE.discTypes[k].word) + '</small></span>' +
          '<span class="tr"><i style="width:' + pct + '%"></i></span><span class="vv">' + c + '명</span></div>';
      }).join('');
    }
    var badgeCount = {};
    rs.forEach(function (r) { (r.rec.badges || []).forEach(function (b) { badgeCount[b] = (badgeCount[b] || 0) + 1; }); });
    var bk = Object.keys(badgeCount).sort(function (a, b) { return badgeCount[b] - badgeCount[a]; });
    $('badgeDist').innerHTML = bk.length ? bk.slice(0, 4).map(function (b) {
      return '<span class="chip ' + (b === '안정형' ? 'sage' : 'warn') + '">' + esc(b) + ' ' + badgeCount[b] + '</span>';
    }).join('') : '';
    $('insights').innerHTML = n ? CARE.insights(rs).map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('')
      : '<li>응답이 1명이라도 오면 우리 팀의 사각지대를 문장으로 정리해 드립니다.</li>';
  }

  function syncFilters(rs) {
    function fill(sel, values, label) {
      var cur = sel.value;
      var opts = ['<option value="">' + label + '</option>'];
      values.forEach(function (v) { if (v) opts.push('<option value="' + esc(v) + '">' + esc(v) + '</option>'); });
      sel.innerHTML = opts.join('');
      if (values.indexOf(cur) >= 0) sel.value = cur;
    }
    function uniq(arr) {
      var seen = {}, out = [];
      arr.forEach(function (v) { if (v && !seen[v]) { seen[v] = 1; out.push(v); } });
      return out.sort();
    }
    fill($('fGroup'), uniq(rs.map(function (r) { return r.group; })), '전체 조');
    fill($('fTci'), uniq(rs.map(function (r) {
      var p = r.tci && r.tci.primary;
      return p === 'BAL' ? '균형형' : (CARE.tciTraits[p] ? CARE.tciTraits[p].name : '');
    })), 'TCI 전체');
    fill($('fDisc'), uniq(rs.map(function (r) { return r.disc && r.disc.primary ? r.disc.primary + ' ' + CARE.discTypes[r.disc.primary].name : ''; })), 'DiSC 전체');
    var badges = [];
    rs.forEach(function (r) { (r.rec.badges || []).forEach(function (b) { badges.push(b); }); });
    fill($('fBadge'), uniq(badges), '배지 전체');
  }

  function tciLabel(r) {
    var p = r.tci && r.tci.primary;
    return p === 'BAL' || !p ? '균형형' : CARE.tciTraits[p].name;
  }

  function cardHTML(row) {
    var r = row.rec;
    var d = CARE.describe(row.ipip);
    if (!d) return '';
    var ip = row.ipip, L = d.lens;
    var discColor = CARE.discTypes[L.disc.primary] ? CARE.discTypes[L.disc.primary].color : '#2E6F62';
    var h = '<article class="pcard" data-id="' + esc(r._id) + '">';
    h += '<div class="top"><span class="who">' + esc(r.nick || '익명') + (r.group ? '<em>' + esc(r.group) + '</em>' : '') +
      (r.isDemo ? '<em style="background:#FBEDE6;color:#A4553A">샘플</em>' : '') + '</span>' +
      '<span class="badges">' + d.badges.map(function (b) {
        return '<span class="chip ' + (b.name === '안정형' ? 'sage' : 'warn') + '">' + esc(b.name) + '</span>';
      }).join('') + '</span></div>';
    h += '<div class="codes">' +
      '<span class="t" style="background:' + discColor + ';border-color:' + discColor + '">' + esc(d.archetype.name) + '</span>' +
      '<span>' + esc(d.codes.mbti) + '</span><span>DiSC ' + esc(d.codes.disc) + '</span>' +
      '<span>TCI ' + esc(tciLabel(r)) + '</span><span>' + esc(d.codes.tciTop) + '</span></div>';
    h += '<div class="bf5">' + CARE.ipipDomainOrder.map(function (k) {
      return '<div>' + k + ' ' + esc(CARE.ipipDomains[k].name.slice(0, 2)) + '<b>' + ip.domainPct[k] + '</b></div>';
    }).join('') + '</div>';
    h += '<div class="block"><h4>🎯 쉽게 말해, 넌 어떤 사람이야?</h4>' +
      d.identity.map(function (x, i) { return '<p' + (i ? ' style="margin-top:4px"' : '') + '>' + esc(x) + '</p>'; }).join('') + '</div>';
    h += '<div class="block"><h4>📊 30세부지표 근거 — 상위 3 · 취약 2</h4>' +
      '<div class="evid"><b>강점 3</b>' + d.coach.focusHigh.map(function (x) {
        return '<span class="ev">▲ ' + x.key + ' ' + esc(x.name) + ' ' + x.pct + '<small>' + LEVEL_LABEL(x.level) + '</small></span>';
      }).join('') + '</div>' +
      '<div class="evid"><b>취약 2</b>' + d.coach.focusLow.map(function (x) {
        return '<span class="ev down">▼ ' + x.key + ' ' + esc(x.name) + ' ' + x.pct + '<small>' + LEVEL_LABEL(x.level) + '</small></span>';
      }).join('') + '</div></div>';
    h += '<div class="block"><h4>💡 그래서 어떻게 해야 해? (강사 코칭)</h4><ul class="coach">' +
      '<li><b>말 거는 법</b>' + esc(d.coach.open) + '</li>' +
      '<li><b>칭찬 1줄</b><span class="line">' + esc(d.coach.praise) + '</span></li>' +
      '<li class="fb"><b>피드백 1줄</b><span class="line fb">' + esc(d.coach.feedback) + '</span></li>' +
      '<li><b>조 편성</b>' + esc(d.coach.teamTip) + '</li>' +
      '<li><b>어르신 돌봄</b>' + esc(d.elderStrength) + ' <span style="color:#5C6C66">/ ' + esc(d.elderSignal.replace('지침 신호: ', '')) + '</span></li>' +
      '<li class="q"><b>던질 질문</b><span class="line q">' + esc(d.coach.question) + '</span></li>' +
      '</ul></div>';
    if (r.promise) h += '<div class="promise">✍️ 오늘의 약속 — ' + esc(r.promise) + '</div>';
    h += '</article>';
    return h;
  }
  function LEVEL_LABEL(lv) { return lv === 'high' ? '높음' : (lv === 'low' ? '낮음' : '중간'); }

  function renderCards(rs) {
    var q = ($('fSearch').value || '').trim().toLowerCase();
    var fg = $('fGroup').value, ft = $('fTci').value, fd = $('fDisc').value, fb = $('fBadge').value;
    var list = rs.filter(function (r) {
      var d = CARE.describe(r.ipip);
      if (!d) return false;
      if (q && String(r.nick || '').toLowerCase().indexOf(q) < 0) return false;
      if (fg && String(r.group || '') !== fg) return false;
      if (ft && tciLabel(r) !== ft) return false;
      if (fd && (r.disc.primary + ' ' + CARE.discTypes[r.disc.primary].name) !== fd) return false;
      if (fb && (r.rec.badges || []).indexOf(fb) < 0) return false;
      return true;
    });
    $('cards').innerHTML = list.map(cardHTML).join('');
    $('filterCount').textContent = '표시 ' + list.length + ' / 전체 ' + rs.length;
    $('cardCount').textContent = rs.length ? '응답 ' + rs.length + '명' : '';
    $('cardsEmpty').classList.toggle('hide', list.length > 0);
    if (!list.length && rs.length) {
      $('cardsEmpty').textContent = '조건에 맞는 응답이 없어요. 필터를 바꿔 보세요.';
    }
  }

  /* ---------------- 조 편성 ---------------- */
  function renderTeams() {
    S.teams = true;
    var rs = rows();
    if (rs.length < 2) {
      $('teamsOut').innerHTML = ''; $('teamsEmpty').classList.remove('hide'); $('teamMeta').textContent = ''; return;
    }
    $('teamsEmpty').classList.add('hide');
    var cnt = parseInt($('teamCount').value, 10) || 4;
    var buckets = CARE.teamAssign(rs, cnt, S.mode);
    $('teamMeta').textContent = '응답 ' + rs.length + '명 → ' + cnt + '조 (' + (S.mode === 'similar' ? '유사형' : '균형형') + ')';
    $('teamsOut').innerHTML = buckets.map(function (b, i) {
      var body = b.length ? b.map(function (r) {
        var d = CARE.describe(r.ipip);
        var col = CARE.discTypes[r.disc.primary] ? CARE.discTypes[r.disc.primary].color : '#2E6F62';
        return '<li><b>' + esc(r.nick || '익명') + '</b>' + (r.group ? ' <span style="color:#5C6C66;font-size:11.5px">원 ' + esc(r.group) + '</span>' : '') +
          '<em style="--c:' + col + '">' + esc(d.codes.disc) + '</em></li>';
      }).join('') : '<li style="color:#8D958F">빈 조</li>';
      return '<div class="team"><h4>' + (i + 1) + '조 <span>' + b.length + '명</span></h4><ul>' + body + '</ul></div>';
    }).join('');
  }

  /* ---------------- CSV ---------------- */
  function downloadCSV() {
    var rs = rows();
    if (!rs.length) { toast('내려받을 응답이 없어요'); return; }
    var csv = CARE.toCSV(rs);
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '심층기질_소통진단_' + S.session + '.csv';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1200);
    toast('CSV로 저장했어요 (엑셀에서 바로 열림)');
  }

  /* ---------------- 샘플 6명 (v2 120문항 합성) ---------------- */
  function demoIP(map) {
    var ans = CARE.ipipQuestions.map(function (q) {
      var t = (map[q.fk] != null) ? map[q.fk] : 3;
      return q.k === 'plus' ? t : (6 - t);
    });
    return CARE.scoreIPIP(ans);
  }
  var DEMOS = [
    { nick: '행복한고래', group: '1조', promise: '어르신께 묻기 전에 3초 기다리기',
      map: { A3: 5, A6: 5, E1: 4, O3: 5, A4: 5, N2: 1, O4: 2, E3: 2, C4: 4, C5: 4, C3: 4 } },
    { nick: '3번', group: '1조', promise: '인수인계는 세 줄로 적기',
      map: { C4: 5, C5: 5, C3: 5, C2: 5, C6: 4, O5: 4, A4: 2, A6: 1, E3: 2, E1: 2, E2: 2, E6: 2, O3: 2, A3: 3 } },
    { nick: '새벽별', group: '2조', promise: '새 활동은 한 번에 하나만 제안하기',
      map: { E5: 5, O4: 5, C6: 2, E1: 4, E2: 5, E6: 5, O3: 4, A4: 2, E3: 4, E4: 4, N4: 2, C2: 3, C3: 3 } },
    { nick: '튼튼이', group: '2조', promise: '지적은 사람이 아니라 일로 말하기',
      map: { N1: 5, N4: 4, N6: 4, E3: 1, A4: 5, A6: 4, N2: 1, O4: 2, A3: 4, E1: 3, O3: 3, C4: 3, C5: 3, C3: 4, E5: 2 } },
    { nick: '웃음꽃', group: '3조', promise: '하루 한 번은 내 얘기 하기',
      map: { A3: 5, A6: 5, E1: 5, E2: 5, E6: 5, O3: 5, A4: 5, N2: 1, O4: 2, E3: 3, E4: 3, N4: 2 } },
    { nick: '조용한바다', group: '3조', promise: '오늘 한 가지는 동료에게 맡기기',
      map: { N1: 5, N6: 5, N4: 3, E3: 3, E4: 5, A4: 1, A6: 2, E1: 2, E2: 2, E6: 2, O3: 2, N2: 4, O4: 3, O5: 4, C2: 4, C6: 3, C3: 3, E5: 4, A3: 2 } }
  ];
  function addDemos() {
    var jobs = DEMOS.map(function (d, i) {
      var ip = demoIP(d.map);
      var payload = CARE.toPayload(ip, { nick: d.nick, group: d.group, promise: d.promise, isDemo: true });
      return putRow('demo-' + (i + 1), payload);
    });
    return Promise.all(jobs);
  }
  function removeDemos() {
    var keys = rows().filter(function (r) { return r.rec.isDemo; }).map(function (r) { return r._id; });
    if (!keys.length) { toast('지울 샘플이 없어요'); return Promise.resolve(); }
    return Promise.all(keys.map(function (k) { return del('responses/' + encodeURIComponent(k)); }))
      .then(function () { toast('샘플 ' + keys.length + '명을 지웠어요'); fetchRows(true); });
  }

  /* ---------------- QR ---------------- */
  function drawQR(text, size) {
    var box = $('qrBox');
    box.innerHTML = '';
    var q = qrcode(0, 'M');
    q.addData(text);
    q.make();
    var n = q.getModuleCount(), margin = 4, total = n + margin * 2;
    var cell = Math.floor(size / total), px = cell * total;
    var cv = document.createElement('canvas');
    cv.width = px; cv.height = px;
    var ctx = cv.getContext('2d');
    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, px, px);
    ctx.fillStyle = '#1F2E2B';
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) {
      if (q.isDark(r, c)) ctx.fillRect((c + margin) * cell, (r + margin) * cell, cell, cell);
    }
    box.appendChild(cv);
    $('qrUrl').textContent = text;
  }
  $('qrBtn').addEventListener('click', function () {
    drawQR(participantUrl(), Math.min(320, window.innerWidth - 120));
    $('qrModal').classList.add('show');
  });
  $('qrClose').addEventListener('click', function () { $('qrModal').classList.remove('show'); });
  $('qrCopy').addEventListener('click', function () {
    var url = participantUrl();
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () { toast('주소를 복사했어요'); }, function () { toast(url); });
    } else toast(url);
  });

  /* ---------------- 세션 전환 ---------------- */
  $('applySession').addEventListener('click', function () {
    var v = ($('sessionCode').value || '').trim();
    if (!/^[A-Za-z0-9_-]{2,32}$/.test(v)) { toast('세션 코드는 영문·숫자·-·_ 2~32자로 입력해 주세요'); return; }
    S.session = v; saveSession(); S.rows = {}; S.teams = null;
    connect(); renderAll(); toast('세션 ' + v + ' 로 연결했어요');
  });
  $('sessionCode').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('applySession').click(); });
  $('newSession').addEventListener('click', function () {
    fetch(FB + '/care_sessions.json?shallow=true').then(function (r) { return r.json(); }).then(function (data) {
      var keys = data ? Object.keys(data) : [];
      var d = new Date();
      var prefix = ('0' + (d.getMonth() + 1)).slice(-2) + ('0' + d.getDate()).slice(-2) + '-';
      var letter = 'A';
      for (var i = 0; i < 26; i++) {
        var cand = prefix + String.fromCharCode(65 + i);
        if (keys.indexOf(cand) < 0) { letter = String.fromCharCode(65 + i); break; }
      }
      var next = prefix + letter;
      ask('새 세션을 열까요?', '새 세션 코드: <b>' + esc(next) + '</b><br>지금 세션(<b>' + esc(S.session) + '</b>)의 응답은 그대로 남아 있고, 화면만 새 세션으로 바뀝니다.', '새 세션 열기', function () {
        S.session = next; saveSession(); S.rows = {}; S.teams = null;
        connect(); renderAll(); toast('새 세션 ' + next + ' 시작');
      });
    }).catch(function () {
      var next = todayCode('B');
      S.session = next; saveSession(); S.rows = {}; S.teams = null; connect(); renderAll();
      toast('새 세션 ' + next + ' 시작');
    });
  });

  /* ---------------- 이벤트 ---------------- */
  $('refreshBtn').addEventListener('click', function () { fetchRows().then(function () { toast('새로고침했어요'); }); });
  ['fSearch', 'fGroup', 'fTci', 'fDisc', 'fBadge'].forEach(function (id) {
    $(id).addEventListener('input', function () { renderCards(rows()); });
    $(id).addEventListener('change', function () { renderCards(rows()); });
  });
  $('clearFilter').addEventListener('click', function () {
    $('fSearch').value = ''; $('fGroup').value = ''; $('fTci').value = ''; $('fDisc').value = ''; $('fBadge').value = '';
    renderCards(rows());
  });
  Array.prototype.forEach.call(document.querySelectorAll('#teamMode button'), function (b) {
    b.addEventListener('click', function () {
      Array.prototype.forEach.call(document.querySelectorAll('#teamMode button'), function (x) { x.classList.remove('on'); });
      b.classList.add('on'); S.mode = b.getAttribute('data-mode'); renderTeams();
    });
  });
  $('teamCount').addEventListener('change', renderTeams);
  $('teamBtn').addEventListener('click', function () {
    if (rows().length < 2) { toast('응답이 2명 이상이어야 조 편성이 됩니다'); return; }
    renderTeams(); toast('조를 편성했어요');
  });
  $('csvBtn').addEventListener('click', downloadCSV);
  $('demoBtn').addEventListener('click', function () {
    ask('샘플 6명을 넣을까요?', '대시보드 화면을 미리 점검하기 위한 <b>가짜 응답</b>입니다. 실제 참가자와 구분되도록 "샘플" 표시가 붙습니다.<br>세션: <b>' + esc(S.session) + '</b>', '넣기', function () {
      addDemos().then(function () { toast('샘플 6명을 넣었어요'); fetchRows(true); })
        .catch(function (e) { toast('넣지 못했어요: ' + e.message); });
    });
  });
  $('demoDelBtn').addEventListener('click', function () {
    ask('샘플만 지울까요?', '이 세션의 <b>샘플 응답</b>만 골라 삭제합니다. 실제 참가자 응답은 그대로 남습니다.', '샘플 삭제', function () {
      removeDemos().catch(function (e) { toast('지우지 못했어요: ' + e.message); });
    });
  });
  $('delAllBtn').addEventListener('click', function () {
    ask('이 세션 응답을 모두 지울까요?', '세션 <b>' + esc(S.session) + '</b>의 응답 <b>' + rows().length + '건</b>이 삭제됩니다. 되돌릴 수 없어요.', '전체 삭제', function () {
      del('responses').then(function () {
        S.rows = {}; S.teams = null; renderAll(); toast('세션 응답을 모두 지웠어요');
      }).catch(function (e) { toast('지우지 못했어요: ' + e.message); });
    });
  });
  window.addEventListener('beforeunload', stopLive);

  /* ---------------- 시작 ---------------- */
  function start() {
    $('app').classList.remove('hide');
    loadSession();
    $('sessionCode').value = S.session;
    renderAll();
    connect();
  }
  if (unlocked()) {
    $('lock').classList.add('hide');
    start();
  } else {
    setTimeout(function () { var p = $('pw'); if (p) p.focus(); }, 200);
  }
})();
