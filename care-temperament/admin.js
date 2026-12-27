/* ============================================================================
   강사용 대시보드 · 돌봄소통 통합 기질검사 (HI lab)
   - Firebase Realtime Database (care_sessions/{세션}/responses) 실시간 수신
   - 개인정보: 별명(번호)·조·요약 점수만. 실명·연락처 수집 없음.
   ========================================================================== */
(function () {
  'use strict';
  var FB = 'https://hi-lab-34a5e-default-rtdb.asia-southeast1.firebasedatabase.app';
  var LOCK_SALT = 'hilab.care.v1|';
  var LOCK_HASH = '4bab3e2cbef9029843cbdb408e07f9fcb5cf38cf83f9074c7e3c2955f15d47e8';
  var UNLOCK_KEY = 'hilab.care.unlocked';
  var SESS_KEY = 'care.admin.session.v1';

  var S = { session: '', rows: {}, es: null, poll: null, lastFetch: 0, teams: null, mode: 'balance', dirty: false };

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
    /* 폴링 보조: 스트림이 끊겨도 8초마다 확인 */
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

  function rows() {
    return Object.keys(S.rows).map(function (k) {
      var r = S.rows[k];
      if (!r || !r.tci || !r.mbti || !r.disc) return null;
      r._id = k;
      return r;
    }).filter(Boolean).sort(function (a, b) {
      var ga = String(a.group || ''), gb = String(b.group || '');
      if (ga !== gb) return ga < gb ? -1 : 1;
      return (a.ts || 0) - (b.ts || 0);
    });
  }

  /* ---------------- 렌더 ---------------- */
  function renderAll() {
    var rs = rows();
    $('statMeta').textContent = '응답 ' + rs.length + '명' + (rs.filter(function (r) { return r.isDemo; }).length ? ' (샘플 ' + rs.filter(function (r) { return r.isDemo; }).length + '명 포함)' : '');
    renderStats(rs);
    syncFilters(rs);
    renderCards(rs);
    if (S.teams) renderTeams();
    $('participantUrlText').textContent = participantUrl();
    $('sessionCode').value = S.session;
  }

  var COLORS = { NS: '#C79A28', HA: '#3C6D8C', RD: '#D97757', P: '#2E6F62', SD: '#5A8B7D', C: '#A9703F', ST: '#7C6A9E' };

  function renderStats(rs) {
    var n = rs.length;
    /* TCI 평균 */
    if (!n) {
      $('tciAvg').innerHTML = '<p style="font-size:13.5px;color:#5C6C66">응답이 오면 자동으로 채워집니다.</p>';
    } else {
      var keys = ['NS', 'HA', 'RD', 'P', 'SD', 'C', 'ST'];
      $('tciAvg').innerHTML = keys.map(function (k) {
        var avg = CARE.avgOf(rs, function (r) { return r.tci.pct[k]; });
        return '<div class="brow" style="--c:' + COLORS[k] + '"><span class="nm">' + CARE.tciTraits[k].name + '<small>' + CARE.tciTraits[k].tag + '</small></span>' +
          '<span class="tr"><i style="width:' + avg + '%"></i></span><span class="vv">' + avg + '</span></div>';
      }).join('');
    }
    /* MBTI 6축 */
    if (!n) {
      $('mbtiDist').innerHTML = '<p style="font-size:13.5px;color:#5C6C66">응답이 오면 자동으로 채워집니다.</p>';
    } else {
      $('mbtiDist').innerHTML = CARE.mbtiAxes.map(function (a, i) {
        var left = 0;
        rs.forEach(function (r) {
          var code = r.mbti.code6 || '';
          if (code.charAt(i) === a.left) left++;
        });
        var pct = Math.round(left / n * 100);
        return '<div class="axis"><span>' + a.left + ' ' + a.leftName + '</span>' +
          '<span class="tr"><i style="width:' + pct + '%;background:#D97757"></i><i style="width:' + (100 - pct) + '%;background:#2E6F62"></i></span>' +
          '<span>' + a.rightName + ' ' + a.right + '</span></div>' +
          '<div style="text-align:center;font-size:11px;color:#5C6C66;margin:-3px 0 4px">' + a.left + ' ' + pct + '% · ' + a.right + ' ' + (100 - pct) + '%</div>';
      }).join('');
    }
    /* DiSC */
    if (!n) {
      $('discDist').innerHTML = '<p style="font-size:13.5px;color:#5C6C66">응답이 오면 자동으로 채워집니다.</p>';
    } else {
      $('discDist').innerHTML = CARE.discOrder.map(function (k) {
        var c = rs.filter(function (r) { return r.disc.primary === k; }).length;
        var pct = Math.round(c / n * 100);
        return '<div class="brow" style="--c:' + CARE.discTypes[k].color + '"><span class="nm">' + k + ' ' + CARE.discTypes[k].name + '<small>' + CARE.discTypes[k].word + '</small></span>' +
          '<span class="tr"><i style="width:' + pct + '%"></i></span><span class="vv">' + c + '명</span></div>';
      }).join('');
    }
    /* 배지 분포 */
    var badgeCount = {};
    rs.forEach(function (r) { (r.badges || []).forEach(function (b) { badgeCount[b] = (badgeCount[b] || 0) + 1; }); });
    var bk = Object.keys(badgeCount).sort(function (a, b) { return badgeCount[b] - badgeCount[a]; });
    $('badgeDist').innerHTML = bk.length ? bk.slice(0, 4).map(function (b) {
      return '<span class="chip ' + (b === '안정형' ? 'sage' : 'warn') + '">' + esc(b) + ' ' + badgeCount[b] + '</span>';
    }).join('') : '';
    /* 인사이트 */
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
    fill($('fTci'), uniq(rs.map(function (r) { return (CARE.tciEngines[r.tci.primary] || CARE.tciEngines.BAL).name; })), 'TCI 전체');
    fill($('fDisc'), uniq(rs.map(function (r) { return r.disc.primary ? r.disc.primary + ' ' + CARE.discTypes[r.disc.primary].name : ''; })), 'DiSC 전체');
    var badges = [];
    rs.forEach(function (r) { (r.badges || []).forEach(function (b) { badges.push(b); }); });
    fill($('fBadge'), uniq(badges), '배지 전체');
  }

  function cardHTML(r) {
    var d = CARE.describeRow(r);
    if (!d) return '';
    var discColor = CARE.discTypes[r.disc.primary] ? CARE.discTypes[r.disc.primary].color : '#2E6F62';
    var h = '<article class="pcard" data-id="' + esc(r._id) + '">';
    h += '<div class="top"><span class="who">' + esc(r.nick || '익명') + (r.group ? '<em>' + esc(r.group) + '</em>' : '') +
      (r.isDemo ? '<em style="background:#FBEDE6;color:#A4553A">샘플</em>' : '') + '</span>' +
      '<span class="badges">' + d.badges.map(function (b) {
        return '<span class="chip ' + (b.name === '안정형' ? 'sage' : 'warn') + '">' + esc(b.name) + '</span>';
      }).join('') + '</span></div>';
    h += '<div class="codes"><span class="t" style="background:' + discColor + ';border-color:' + discColor + '">' + esc(d.engineName) + '</span>' +
      '<span>' + esc(d.mbtiCode6) + '</span><span>DiSC ' + esc(d.discPrimary) + '·' + esc(d.discSecondary) + '</span>' +
      '<span>' + esc(d.nickname) + '</span></div>';
    h += '<div class="block"><h4>🎯 쉽게 말해, 넌 어떤 사람이야?</h4>' +
      d.identity.map(function (x, i) { return '<p' + (i ? ' style="margin-top:4px"' : '') + '>' + esc(x) + '</p>'; }).join('') + '</div>';
    h += '<div class="block"><h4>💡 그래서 어떻게 해야 해? (강사 코칭)</h4><ul class="coach">' +
      '<li><b>말 거는 법</b>' + esc(d.coach.open) + '</li>' +
      '<li><b>칭찬 1줄</b><span class="line">' + esc(d.coach.praise) + '</span></li>' +
      '<li><b>조 편성</b>' + esc(d.coach.teamTip) + '</li>' +
      '<li><b>어르신 돌봄</b>' + esc(d.elderStrength) + ' <span style="color:#5C6C66">/ ' + esc(d.elderSignal.replace('지침 신호: ', '')) + '</span></li>' +
      '<li class="q"><b>던질 질문</b><span class="line" style="background:#FBEDE6;color:#8C4A31">' + esc(d.coach.question) + '</span></li>' +
      '</ul></div>';
    if (r.promise) h += '<div class="promise">✍️ 오늘의 약속 — ' + esc(r.promise) + '</div>';
    h += '</article>';
    return h;
  }

  function renderCards(rs) {
    var q = ($('fSearch').value || '').trim().toLowerCase();
    var fg = $('fGroup').value, ft = $('fTci').value, fd = $('fDisc').value, fb = $('fBadge').value;
    var list = rs.filter(function (r) {
      var d = CARE.describeRow(r);
      if (!d) return false;
      if (q && String(r.nick || '').toLowerCase().indexOf(q) < 0) return false;
      if (fg && String(r.group || '') !== fg) return false;
      if (ft && d.engineName !== ft) return false;
      if (fd && (r.disc.primary + ' ' + CARE.discTypes[r.disc.primary].name) !== fd) return false;
      if (fb && (r.badges || []).indexOf(fb) < 0) return false;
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
    var sorted = rs.slice();
    var buckets = [];
    for (var i = 0; i < cnt; i++) buckets.push([]);
    if (S.mode === 'similar') {
      sorted.sort(function (a, b) {
        var ka = a.tci.primary + a.disc.primary, kb = b.tci.primary + b.disc.primary;
        return ka < kb ? -1 : (ka > kb ? 1 : 0);
      });
      var cap = Math.ceil(sorted.length / cnt), t = 0;
      sorted.forEach(function (r) { if (buckets[t].length >= cap && t < cnt - 1) t++; buckets[t].push(r); });
    } else {
      var groups = {}, order = [], guard = 0;
      sorted.forEach(function (r) { (groups[r.disc.primary] = groups[r.disc.primary] || []).push(r); });
      while (order.length < sorted.length && guard < 5000) {
        var added = false;
        CARE.discOrder.forEach(function (k) { if (groups[k] && groups[k].length) { order.push(groups[k].shift()); added = true; } });
        if (!added) break; guard++;
      }
      order.forEach(function (r) {
        var best = 0, bestScore = 1e9;
        buckets.forEach(function (t, ti) {
          var same = 0;
          t.forEach(function (x) {
            if (x.disc.primary === r.disc.primary) same += 1.0;
            if (x.tci.primary === r.tci.primary) same += 0.5;
          });
          var sc = t.length * 1.6 + same;
          if (sc < bestScore) { bestScore = sc; best = ti; }
        });
        buckets[best].push(r);
      });
    }
    $('teamMeta').textContent = '응답 ' + rs.length + '명 → ' + cnt + '조 (' + (S.mode === 'similar' ? '유사형' : '균형형') + ')';
    $('teamsOut').innerHTML = buckets.map(function (b, i) {
      var body = b.length ? b.map(function (r) {
        var d = CARE.describeRow(r);
        var col = CARE.discTypes[r.disc.primary] ? CARE.discTypes[r.disc.primary].color : '#2E6F62';
        return '<li><b>' + esc(r.nick || '익명') + '</b>' + (r.group ? ' <span style="color:#5C6C66;font-size:11.5px">원 ' + esc(r.group) + '</span>' : '') +
          '<em style="--c:' + col + '">' + esc(d.discPrimary) + '</em></li>';
      }).join('') : '<li style="color:#8D958F">빈 조</li>';
      return '<div class="team"><h4>' + (i + 1) + '조 <span>' + b.length + '명</span></h4><ul>' + body + '</ul></div>';
    }).join('');
  }

  /* ---------------- CSV ---------------- */
  function downloadCSV() {
    var rs = rows();
    if (!rs.length) { toast('내려받을 응답이 없어요'); return; }
    var full = rs.map(function (r) {
      var x = CARE.rehydrate(r);
      x.nick = r.nick; x.group = r.group; x.ts = r.ts; x.isDemo = r.isDemo;
      return x;
    });
    var csv = CARE.toCSV(full);
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '돌봄소통_기질검사_' + S.session + '.csv';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1200);
    toast('CSV로 저장했어요 (엑셀에서 바로 열림)');
  }

  /* ---------------- 샘플 6명 ---------------- */
  function tciAns(primary, charKey, level) {
    return CARE.tciQuestions.map(function (q) {
      var target = (q.t === primary || q.t === charKey) ? level : 3;
      return q.rev ? (6 - target) : target;
    });
  }
  function mbtiAns(l4, at, cs) {
    return CARE.mbtiQuestions.map(function (q) {
      var want = null;
      if (q.axis === 'EI') want = l4[0];
      if (q.axis === 'SN') want = l4[1];
      if (q.axis === 'TF') want = l4[2];
      if (q.axis === 'JP') want = l4[3];
      if (q.axis === 'AT') want = at;
      if (q.axis === 'CS') want = cs;
      return q.dir === want ? 5 : 1;
    });
  }
  function discAns(primary) {
    var i0 = CARE.discOrder.indexOf(primary);
    var order = [primary, CARE.discOrder[(i0 + 1) % 4], CARE.discOrder[(i0 + 2) % 4], CARE.discOrder[(i0 + 3) % 4]];
    var w = [5, 3, 2, 2], out = [];
    order.forEach(function (k, i) { for (var j = 0; j < w[i]; j++) out.push(k); });
    return out;
  }
  var DEMOS = [
    { nick: '행복한고래', group: '1조', tci: 'RD', ch: 'C', m: 'ENFJ', at: 'T', cs: 'C', disc: 'S', promise: '어르신께 묻기 전에 3초 기다리기' },
    { nick: '3번', group: '1조', tci: 'P', ch: 'SD', m: 'ISTJ', at: 'A', cs: 'S', disc: 'C', promise: '인수인계는 세 줄로 적기' },
    { nick: '새벽별', group: '2조', tci: 'NS', ch: 'ST', m: 'ENFP', at: 'A', cs: 'C', disc: 'i', promise: '새 활동은 한 번에 하나만 제안하기' },
    { nick: '튼튼이', group: '2조', tci: 'HA', ch: 'C', m: 'ISFJ', at: 'T', cs: 'C', disc: 'S', promise: '지적은 사람이 아니라 일로 말하기' },
    { nick: '웃음꽃', group: '3조', tci: 'RD', ch: 'SD', m: 'ESFJ', at: 'A', cs: 'C', disc: 'i', promise: '하루 한 번은 내 얘기 하기' },
    { nick: '조용한바다', group: '3조', tci: 'HA', ch: 'SD', m: 'INTJ', at: 'T', cs: 'S', disc: 'D', promise: '오늘 한 가지는 동료에게 맡기기' }
  ];
  function addDemos() {
    var jobs = DEMOS.map(function (d, i) {
      var tci = CARE.scoreTCI(tciAns(d.tci, d.ch, 5));
      var mbti = CARE.scoreMBTI(mbtiAns(d.m, d.at, d.cs));
      var disc = CARE.scoreDiSC(discAns(d.disc));
      var payload = CARE.toPayload({ tci: tci, mbti: mbti, disc: disc }, { nick: d.nick, group: d.group, promise: d.promise, isDemo: true });
      return putRow('demo-' + (i + 1), payload);
    });
    return Promise.all(jobs);
  }
  function removeDemos() {
    var keys = rows().filter(function (r) { return r.isDemo; }).map(function (r) { return r._id; });
    if (!keys.length) { toast('지울 샘플이 없어요'); return Promise.resolve(); }
    return Promise.all(keys.map(function (k) { return del('responses/' + encodeURIComponent(k)); }))
      .then(function () { toast('샘플 ' + keys.length + '명을 지웠어요'); fetchRows(true); });
  }

  /* ---------------- QR ---------------- */
  function drawQR(text, size) {
    var box = $('qrBox');
    box.innerHTML = '';
    /* 화면용 QR은 ECC M (내장 생성기의 H 자동버전 처리에 버그가 있어 M 사용, 실사용 문제 없음) */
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
