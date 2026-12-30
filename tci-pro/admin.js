/* ============================================================================
   TCI 기질·성격 7축 · 강사용 대시보드
   - Firebase Realtime Database: tci_pro_sessions/{세션}/responses
   - 강사 4자리 잠금(SHA-256 해시 검증, 화면·소스에 평문 비밀번호 없음)
   - 7축 평균 · 고득점자 분포 · 주 기질 분포 · 패턴 분포 · 개인 카드 · CSV · QR · 샘플 6명
   ========================================================================== */
(function () {
  'use strict';
  var FB = 'https://hi-lab-34a5e-default-rtdb.asia-southeast1.firebasedatabase.app';
  var LOCK_SALT = 'hilab.tci.v1|';
  var LOCK_HASH = '58167a3b74723571fd5925331b5011c6426e834d593e9b97a8c65850cfc9c5b1';
  var UNLOCK_KEY = 'hilab.tci.unlocked';
  var SESS_KEY = 'hilab.tci.admin.session.v1';

  var S = { session: '', rows: {}, es: null, poll: null, lastFetch: 0 };
  var AX = ['NS', 'HA', 'RD', 'P', 'SD', 'CO', 'ST'];
  var LV_TXT = { high: '높음', mid: '보통', low: '낮음' };
  var TCOL = { NS: '#D97706', HA: '#0F5C5C', RD: '#C2410C', P: '#1D4ED8', SD: '#0F5C5C', CO: '#B45309', ST: '#6D28D9' };

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function toast(msg) { var t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove('show'); }, 2400); }
  var confirmCb = null;
  function ask(title, text, okLabel, cb) {
    $('cTitle').textContent = title; $('cText').innerHTML = text; $('cOk').textContent = okLabel || '확인';
    confirmCb = cb; $('confirmModal').classList.add('show');
  }
  $('cCancel').addEventListener('click', function () { $('confirmModal').classList.remove('show'); confirmCb = null; });
  $('cOk').addEventListener('click', function () { $('confirmModal').classList.remove('show'); var cb = confirmCb; confirmCb = null; if (cb) cb(); });

  /* ---------------- 잠금 ---------------- */
  function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  function sha256(str) { if (!(window.crypto && crypto.subtle)) return Promise.reject(new Error('no-subtle')); return crypto.subtle.digest('SHA-256', new TextEncoder().encode(str)).then(hex); }
  function unlocked() { try { return sessionStorage.getItem(UNLOCK_KEY) === '1'; } catch (e) { return false; } }
  $('lockForm').addEventListener('submit', function (e) {
    e.preventDefault(); var pw = $('pw').value || ''; $('lockErr').textContent = '';
    if (pw.length < 4) { $('lockErr').textContent = '4자리를 입력해 주세요.'; return; }
    sha256(LOCK_SALT + pw).then(function (h) {
      if (h === LOCK_HASH) {
        try { sessionStorage.setItem(UNLOCK_KEY, '1'); } catch (err) {}
        $('lock').classList.add('hide'); start();
      } else {
        $('lock').classList.add('shake'); setTimeout(function () { $('lock').classList.remove('shake'); }, 450);
        $('lockErr').textContent = '비밀번호가 맞지 않아요.'; $('pw').value = '';
      }
    }).catch(function () { $('lockErr').textContent = '이 브라우저에서는 잠금 확인이 어려워요. https 주소로 열어 주세요.'; });
  });

  /* ---------------- 세션 ---------------- */
  function pad2(n) { return ('0' + n).slice(-2); }
  function todayCode(letter) { var d = new Date(); return pad2(d.getMonth() + 1) + pad2(d.getDate()) + '-' + (letter || 'A'); }
  function loadSession() {
    var s = ''; try { s = localStorage.getItem(SESS_KEY) || ''; } catch (e) {}
    try { var qs = new URLSearchParams(location.search).get('s'); if (qs && /^[A-Za-z0-9_-]{2,32}$/.test(qs)) s = qs; } catch (e) {}
    if (!/^[A-Za-z0-9_-]{2,32}$/.test(s)) s = todayCode('A');
    S.session = s;
  }
  function saveSession() { try { localStorage.setItem(SESS_KEY, S.session); } catch (e) {} }
  function nodeUrl(suffix) { return FB + '/tci_pro_sessions/' + encodeURIComponent(S.session) + '/' + (suffix || ''); }
  function participantUrl() { var base = location.origin + location.pathname.replace(/admin\.html?$/i, ''); return base + '?s=' + encodeURIComponent(S.session); }

  /* ---------------- Firebase ---------------- */
  function fetchRows(silent) {
    S.lastFetch = Date.now();
    return fetch(nodeUrl('responses.json'), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (data) { S.rows = data || {}; setLive('실시간 연결됨', 'ok'); renderAll(); })
      .catch(function (e) { if (!silent) toast('불러오지 못했어요: ' + e.message); setLive('연결 확인 중…', 'warn'); });
  }
  function putRow(id, obj) {
    return fetch(nodeUrl('responses/' + encodeURIComponent(id) + '.json'), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(obj) })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return true; });
  }
  function del(path) { return fetch(nodeUrl(path + '.json'), { method: 'DELETE' }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return true; }); }
  function setLive(text, cls) { var el = $('live'); el.className = 'live ' + (cls || ''); el.querySelector('span').textContent = text; }
  function stopLive() { if (S.es) { try { S.es.close(); } catch (e) {} S.es = null; } if (S.poll) { clearInterval(S.poll); S.poll = null; } }
  function connect() {
    stopLive(); setLive('연결 중…', '');
    if (window.EventSource) {
      try {
        S.es = new EventSource(nodeUrl('responses.json'));
        S.es.addEventListener('put', onEvent); S.es.addEventListener('patch', onEvent);
        S.es.addEventListener('open', function () { setLive('실시간 연결됨', 'ok'); });
        S.es.addEventListener('error', function () { setLive('재연결 중… (자동 새로고침 유지)', 'warn'); });
      } catch (e) { S.es = null; }
    }
    S.poll = setInterval(function () { if (Date.now() - S.lastFetch > 7000) fetchRows(true); }, 4000);
    fetchRows();
  }
  function onEvent(ev) {
    try {
      var d = JSON.parse(ev.data); if (!d || typeof d.path !== 'string') return;
      if (d.path === '/') S.rows = d.data || {};
      else { var key = d.path.replace(/^\//, ''); if (d.data === null) delete S.rows[key]; else S.rows[key] = d.data; }
      renderAll();
    } catch (e) { fetchRows(true); }
  }

  /* ---------------- 행 정리 ---------------- */
  function rows() {
    return Object.keys(S.rows).map(function (k) {
      var r = S.rows[k];
      if (!r || typeof r !== 'object' || !r.tci || !r.tci.pct) return null;
      var pct = {}, levels = {};
      AX.forEach(function (a) { var v = Number(r.tci.pct[a]); pct[a] = isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : 50; levels[a] = r.tci.levels && r.tci.levels[a] ? r.tci.levels[a] : (pct[a] >= 67 ? 'high' : (pct[a] <= 33 ? 'low' : 'mid')); });
      var t4 = ['NS', 'HA', 'RD', 'P'].slice().sort(function (x, y) { return pct[y] - pct[x]; });
      var primary = r.tci.primary || t4[0], secondary = r.tci.secondary || t4[1];
      var pats = Array.isArray(r.tci.patterns) ? r.tci.patterns : [];
      return { _id: k, rec: r, nick: r.nick || '익명', group: r.group || '', ts: r.ts || 0, isDemo: !!r.isDemo,
        pct: pct, levels: levels, primary: primary, secondary: secondary, patterns: pats,
        profileTitle: r.tci.profileTitle || (window.TP.axes[primary].name + ' 주도형') };
    }).filter(Boolean).sort(function (a, b) { return (a.ts || 0) - (b.ts || 0); });
  }

  /* ---------------- 렌더 ---------------- */
  function renderAll() {
    var rs = rows(), demoN = rs.filter(function (r) { return r.isDemo; }).length;
    $('totalNum').textContent = rs.length;
    $('statMeta').textContent = '응답 ' + rs.length + '명' + (demoN ? ' (샘플 ' + demoN + '명 포함)' : '');
    $('distMeta').textContent = rs.length ? '응답 ' + rs.length + '명 기준' : '';
    renderDist(rs); syncFilters(rs); renderCards(rs);
    $('participantUrlText').textContent = participantUrl();
    $('sessionCode').value = S.session;
  }

  function renderDist(rs) {
    var n = rs.length;
    if (!n) {
      $('axisAvg').innerHTML = '<p style="font-size:13px;color:#718096">응답이 오면 자동으로 채워집니다.</p>';
      $('highDist').innerHTML = ''; $('primDist').innerHTML = ''; $('patDist').innerHTML = ''; return;
    }
    $('axisAvg').innerHTML = AX.map(function (a) {
      var sum = 0, hc = 0; rs.forEach(function (r) { sum += r.pct[a]; if (r.levels[a] === 'high') hc++; });
      var avg = Math.round(sum / n), meta = window.TP.axes[a];
      return '<div class="axisblock"><div class="axlab"><span>' + meta.name + ' <b>' + a + '</b> <small style="color:#718096;font-weight:700">' + (a === 'NS' || a === 'HA' || a === 'RD' || a === 'P' ? '기질' : '성격') + '</small></span><span><b>' + avg + '</b>점</span></div>'
        + '<div class="axisbar"><i style="width:' + avg + '%;background:' + TCOL[a] + '"></i></div></div>';
    }).join('');
    $('highDist').innerHTML = AX.map(function (a) {
      var hc = rs.filter(function (r) { return r.levels[a] === 'high'; }).length, p = Math.round(hc / n * 100);
      return '<div class="brow" style="--c:' + TCOL[a] + ';grid-template-columns:7.6em minmax(0,1fr) 4.6em"><span>' + window.TP.axes[a].name + ' ' + a + '</span>'
        + '<span class="tr"><i style="width:' + p + '%;background:var(--c)"></i></span><span class="vv">' + hc + '명 · ' + p + '%</span></div>';
    }).join('');
    var pc = { NS: 0, HA: 0, RD: 0, P: 0 }; rs.forEach(function (r) { pc[r.primary] = (pc[r.primary] || 0) + 1; });
    $('primDist').innerHTML = ['NS', 'HA', 'RD', 'P'].map(function (a) {
      var p = Math.round(pc[a] / n * 100);
      return '<div class="brow" style="--c:' + TCOL[a] + ';grid-template-columns:7.6em minmax(0,1fr) 4.6em"><span>' + window.TP.axes[a].name + ' ' + a + '</span>'
        + '<span class="tr"><i style="width:' + p + '%;background:var(--c)"></i></span><span class="vv">' + pc[a] + '명 · ' + p + '%</span></div>';
    }).join('');
    $('patDist').innerHTML = window.TP.patterns.map(function (p) {
      var c = rs.filter(function (r) { return r.patterns.indexOf(p.id) >= 0; }).length, pct = Math.round(c / n * 100);
      return '<div class="brow" style="--c:#D97706;grid-template-columns:7.6em minmax(0,1fr) 4.6em"><span>' + p.title + '</span><span class="tr"><i style="width:' + pct + '%;background:var(--c)"></i></span><span class="vv">' + c + '명</span></div>';
    }).join('');
  }

  function syncFilters(rs) {
    var sel = $('fGroup'), cur = sel.value, seen = {}, vals = [];
    rs.forEach(function (r) { if (r.group && !seen[r.group]) { seen[r.group] = 1; vals.push(r.group); } });
    vals.sort();
    sel.innerHTML = ['<option value="">전체 조</option>'].concat(vals.map(function (v) { return '<option value="' + esc(v) + '">' + esc(v) + '</option>'; })).join('');
    if (vals.indexOf(cur) >= 0) sel.value = cur;
  }

  function cardHTML(r) {
    var mini = AX.map(function (a) {
      var cls = r.levels[a] === 'high' ? 'hi' : (r.levels[a] === 'low' ? 'lo' : 'mi');
      return '<div><b>' + a + '</b><span class="' + cls + '">' + r.pct[a] + '</span></div>';
    }).join('');
    var pats = r.patterns.length ? r.patterns.map(function (id) { var p = window.TP.patterns.filter(function (x) { return x.id === id; })[0]; return '<span>' + (p ? p.title : esc(id)) + '</span>'; }).join('') : '<span class="none">해당 주의 패턴 없음</span>';
    var meta = window.TP.axes[r.primary];
    return '<button type="button" class="pcard" data-id="' + esc(r._id) + '">'
      + '<div class="ptop"><span class="who">' + esc(r.nick) + (r.group ? '<em>' + esc(r.group) + '</em>' : '') + (r.isDemo ? '<em class="demo">샘플</em>' : '') + '</span><span style="font-size:10.5px;color:' + TCOL[r.primary] + ';font-weight:900;white-space:nowrap">주 · ' + meta.name + ' ' + r.pct[r.primary] + '</span></div>'
      + '<div class="code" style="color:' + TCOL[r.primary] + ';font-size:19px">' + esc(r.profileTitle) + '</div>'
      + '<div class="mini7">' + mini + '</div>'
      + '<div class="pats">' + pats + '</div></button>';
  }

  function renderCards(rs) {
    var q = ($('fSearch').value || '').trim().toLowerCase(), fg = $('fGroup').value, fp = $('fPrim').value, fh = $('fHigh').value, fpat = $('fPat').value;
    var list = rs.filter(function (r) {
      if (q && r.nick.toLowerCase().indexOf(q) < 0) return false;
      if (fg && r.group !== fg) return false;
      if (fp && r.primary !== fp) return false;
      if (fh && r.levels[fh] !== 'high') return false;
      if (fpat && r.patterns.indexOf(fpat) < 0) return false;
      return true;
    });
    $('cards').innerHTML = list.map(cardHTML).join('');
    $('filterCount').textContent = '표시 ' + list.length + ' / 전체 ' + rs.length;
    var em = $('cardsEmpty'); em.classList.toggle('hide', list.length > 0);
    if (!list.length) em.innerHTML = rs.length ? '조건에 맞는 응답이 없어요. 필터를 바꿔 보세요.' : '아직 응답이 없어요. 참여자가 QR로 검사를 마치면 카드가 자동으로 나타납니다.<br><b>샘플 6명</b>을 넣어 화면을 미리 점검해 볼 수 있어요.';
    Array.prototype.forEach.call($('cards').querySelectorAll('.pcard'), function (el) { el.addEventListener('click', function () { showDetail(el.getAttribute('data-id')); }); });
  }

  function showDetail(id) {
    var r = rows().filter(function (x) { return x._id === id; })[0]; if (!r) return;
    var axesHtml = AX.map(function (a) {
      var meta = window.TP.axes[a], lv = r.levels[a];
      return '<div class="dax"><span style="color:' + TCOL[a] + '">' + meta.name + ' ' + a + '</span><span class="tr"><i style="width:' + r.pct[a] + '%;background:' + TCOL[a] + '"></i></span><span><em class="' + (lv === 'high' ? 'hi' : lv === 'low' ? 'lo' : 'mi') + '">' + r.pct[a] + ' · ' + LV_TXT[lv] + '</em></span></div>';
    }).join('');
    var patsHtml = r.patterns.length ? r.patterns.map(function (pid) {
      var p = window.TP.patterns.filter(function (x) { return x.id === pid; })[0]; if (!p) return '';
      return '<div class="detail-sit"><b>' + esc(p.title) + ' — ' + esc(p.headline) + '</b><p>' + p.symptoms.map(esc).join(' ') + '</p><p><span>현장 신호</span>' + esc(p.signal) + '</p><p><span>처방</span>' + esc(p.rx) + '</p></div>';
    }).join('') : '<p style="font-size:12.8px;color:var(--sub)">현재 두드러진 주의 패턴은 없어요.</p>';
    $('detailBody').innerHTML = '<div class="detail-top"><div><div style="font-weight:900;font-size:15px">' + esc(r.nick) + (r.group ? ' · ' + esc(r.group) : '') + (r.isDemo ? ' · 샘플' : '') + '</div><div class="dcode" style="font-size:24px;color:' + TCOL[r.primary] + '">' + esc(r.profileTitle) + '</div><div class="dtname">주 기질 ' + window.TP.axes[r.primary].name + ' ' + r.pct[r.primary] + ' · 보조 기질 ' + window.TP.axes[r.secondary].name + ' ' + r.pct[r.secondary] + '</div></div></div>'
      + '<div class="detail-sec"><h4>7축 프로필</h4><div class="detail-axes">' + axesHtml + '</div></div>'
      + '<div class="detail-sec"><h4>해당 조합 주의 패턴</h4>' + patsHtml + '</div>';
    $('detailModal').classList.add('show');
  }
  $('detailClose').addEventListener('click', function () { $('detailModal').classList.remove('show'); });
  $('detailModal').addEventListener('click', function (e) { if (e.target === $('detailModal')) $('detailModal').classList.remove('show'); });

  /* ---------------- CSV ---------------- */
  function csvCell(v) { var s = String(v == null ? '' : v); if (/[",\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"'; return s; }
  function downloadCSV() {
    var rs = rows(); if (!rs.length) { toast('내려받을 응답이 없어요'); return; }
    var head = ['번호', '별명', '조', '세션', '시각', '프로필', '주 기질', '보조 기질'];
    AX.forEach(function (a) { head.push(a + ' 점수', a + ' 수준'); });
    head.push('해당 패턴', '샘플여부');
    var lines = [head.map(csvCell).join(',')];
    rs.forEach(function (r, i) {
      var d = new Date(r.ts || Date.now()), ts = d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
      var row = [i + 1, r.nick, r.group, S.session, ts, r.profileTitle, r.primary, r.secondary];
      AX.forEach(function (a) { row.push(r.pct[a], LV_TXT[r.levels[a]]); });
      row.push(r.patterns.join(' / '), r.isDemo ? '샘플' : '');
      lines.push(row.map(csvCell).join(','));
    });
    var blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'TCI_기질진단_' + S.session + '.csv';
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1200);
    toast('CSV로 저장했어요 (엑셀에서 바로 열림)');
  }

  /* ---------------- 샘플 6명 ---------------- */
  var DEMOS = [
    { nick: '행복한고래', group: '1조', pct: { NS: 59, HA: 72, RD: 81, P: 41, SD: 50, CO: 75, ST: 63 } },
    { nick: '3번', group: '1조', pct: { NS: 34, HA: 28, RD: 38, P: 81, SD: 31, CO: 66, ST: 40 } },
    { nick: '새벽별', group: '2조', pct: { NS: 81, HA: 38, RD: 60, P: 30, SD: 52, CO: 55, ST: 62 } },
    { nick: '튼튼이', group: '2조', pct: { NS: 77, HA: 70, RD: 45, P: 50, SD: 50, CO: 48, ST: 44 } },
    { nick: '웃음꽃', group: '3조', pct: { NS: 55, HA: 45, RD: 88, P: 70, SD: 66, CO: 85, ST: 78 } },
    { nick: '조용한바다', group: '3조', pct: { NS: 42, HA: 76, RD: 72, P: 62, SD: 44, CO: 58, ST: 70 } }
  ];
  function demoPayload(d, i) {
    var levels = {}, t4 = ['NS', 'HA', 'RD', 'P'].slice().sort(function (x, y) { return d.pct[y] - d.pct[x]; });
    AX.forEach(function (a) { levels[a] = d.pct[a] >= 67 ? 'high' : (d.pct[a] <= 33 ? 'low' : 'mid'); });
    var patterns = [];
    window.TP.patterns.forEach(function (p) {
      var c = p.cond, ok = true;
      for (var k = 0; k < c.length; k += 3) { if (c[k + 1] === '>=' ? !(d.pct[c[k]] >= c[k + 2]) : !(d.pct[c[k]] <= c[k + 2])) ok = false; }
      if (ok) patterns.push(p.id);
    });
    var primary = t4[0], secondary = t4[1], close = (d.pct[primary] - d.pct[secondary]) < 8;
    return { v: 1, app: 'tci-pro', nick: d.nick, group: d.group, session: S.session, ts: Date.now() - (6 - i) * 1000, isDemo: true,
      tci: { pct: d.pct, levels: levels, primary: primary, secondary: secondary, patterns: patterns,
        profileTitle: window.TP.axes[primary].name + (close ? ' · ' + window.TP.axes[secondary].name : '') + ' 주도형', temperRank: t4 } };
  }
  function addDemos() { return Promise.all(DEMOS.map(function (d, i) { return putRow('demo-tci-' + (i + 1), demoPayload(d, i)); })); }
  function removeDemos() {
    var keys = Object.keys(S.rows).filter(function (k) { return S.rows[k] && S.rows[k].isDemo; });
    if (!keys.length) { toast('지울 샘플이 없어요'); return Promise.resolve(); }
    return Promise.all(keys.map(function (k) { return del('responses/' + encodeURIComponent(k)); })).then(function () { toast('샘플 ' + keys.length + '명을 지웠어요'); fetchRows(true); });
  }

  /* ---------------- QR ---------------- */
  function drawQR(text, size) {
    var box = $('qrBox'); box.innerHTML = '';
    var q = qrcode(0, 'M'); q.addData(text); q.make();
    var n = q.getModuleCount(), margin = 4, total = n + margin * 2, cell = Math.floor(size / total), px = cell * total;
    var cv = document.createElement('canvas'); cv.width = px; cv.height = px;
    var ctx = cv.getContext('2d'); ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, px, px); ctx.fillStyle = '#0F5C5C';
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (q.isDark(r, c)) ctx.fillRect((c + margin) * cell, (r + margin) * cell, cell, cell);
    box.appendChild(cv); $('qrUrl').textContent = text; $('qrSes').textContent = S.session;
  }
  $('qrBtn').addEventListener('click', function () { drawQR(participantUrl(), 300); $('qrModal').classList.add('show'); });
  $('qrClose').addEventListener('click', function () { $('qrModal').classList.remove('show'); });
  $('qrModal').addEventListener('click', function (e) { if (e.target === $('qrModal')) $('qrModal').classList.remove('show'); });
  $('qrCopy').addEventListener('click', function () {
    var url = participantUrl();
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(function () { toast('주소를 복사했어요'); }, function () { toast(url); });
    else toast(url);
  });

  /* ---------------- 세션 전환 ---------------- */
  $('applySession').addEventListener('click', function () {
    var v = ($('sessionCode').value || '').trim();
    if (!/^[A-Za-z0-9_-]{2,32}$/.test(v)) { toast('세션 코드는 영문·숫자·-·_ 2~32자로 입력해 주세요'); return; }
    S.session = v; saveSession(); S.rows = {}; connect(); renderAll(); toast('세션 ' + v + ' 로 연결했어요');
  });
  $('sessionCode').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('applySession').click(); });
  $('newSession').addEventListener('click', function () {
    fetch(FB + '/tci_pro_sessions.json?shallow=true').then(function (r) { return r.json(); }).then(function (data) {
      var keys = data ? Object.keys(data) : [], d = new Date(), prefix = pad2(d.getMonth() + 1) + pad2(d.getDate()) + '-', next = '';
      for (var i = 0; i < 26; i++) { var cand = prefix + String.fromCharCode(65 + i); if (keys.indexOf(cand) < 0 && cand !== S.session) { next = cand; break; } }
      if (!next) next = prefix + 'Z';
      ask('새 세션을 열까요?', '새 세션 코드: <b>' + esc(next) + '</b><br>지금 세션(<b>' + esc(S.session) + '</b>)의 응답은 그대로 남고, 화면만 새 세션으로 바뀝니다.', '새 세션 열기', function () {
        S.session = next; saveSession(); S.rows = {}; connect(); renderAll(); toast('새 세션 ' + next + ' 시작');
      });
    }).catch(function () { toast('세션 목록을 불러오지 못했어요'); });
  });

  /* ---------------- 이벤트 ---------------- */
  $('refreshBtn').addEventListener('click', function () { fetchRows().then(function () { toast('새로고침했어요'); }); });
  ['fSearch', 'fGroup', 'fPrim', 'fHigh', 'fPat'].forEach(function (id) { $(id).addEventListener('input', function () { renderCards(rows()); }); $(id).addEventListener('change', function () { renderCards(rows()); }); });
  $('clearFilter').addEventListener('click', function () { $('fSearch').value = ''; $('fGroup').value = ''; $('fPrim').value = ''; $('fHigh').value = ''; $('fPat').value = ''; renderCards(rows()); });
  $('csvBtn').addEventListener('click', downloadCSV);
  $('demoBtn').addEventListener('click', function () { ask('샘플 6명을 넣을까요?', '대시보드 화면을 미리 점검하기 위한 <b>가짜 응답</b>입니다. 실제 참가자와 구분되도록 “샘플” 표시가 붙습니다.<br>세션: <b>' + esc(S.session) + '</b>', '넣기', function () { addDemos().then(function () { toast('샘플 6명을 넣었어요'); fetchRows(true); }).catch(function (e) { toast('넣지 못했어요: ' + e.message); }); }); });
  $('demoDelBtn').addEventListener('click', function () { ask('샘플만 지울까요?', '이 세션의 <b>샘플 응답</b>만 골라 삭제합니다. 실제 참가자 응답은 그대로 남습니다.', '샘플 삭제', function () { removeDemos().catch(function (e) { toast('지우지 못했어요: ' + e.message); }); }); });
  $('delAllBtn').addEventListener('click', function () { ask('이 세션 응답을 모두 지울까요?', '세션 <b>' + esc(S.session) + '</b>의 응답 <b>' + rows().length + '건</b>이 삭제됩니다. 되돌릴 수 없어요.', '전체 삭제', function () { del('responses').then(function () { S.rows = {}; renderAll(); toast('세션 응답을 모두 지웠어요'); }).catch(function (e) { toast('지우지 못했어요: ' + e.message); }); }); });
  window.addEventListener('beforeunload', stopLive);

  /* ---------------- 시작 ---------------- */
  function start() { $('app').classList.remove('hide'); loadSession(); $('sessionCode').value = S.session; renderAll(); connect(); }
  if (unlocked()) { $('lock').classList.add('hide'); start(); } else setTimeout(function () { var p = $('pw'); if (p) p.focus(); }, 200);
})();
