/* ============================================================================
   dual-persona · 채점 · 문항 구성 · 통합 캐릭터 엔진
   - 참가자(index.html)와 강사 대시보드(admin.html)가 함께 사용
   - PART 1 성향(MBTI형 5축): 자체 설계 60문항 중 40(빠른)/60(심층)
   - PART 2 기질·성격: 빠른 현장형 = 자체 40문항(7축) / 심층 정밀형 = IPIP-NEO-120(120문항)
   - 심층 모드: 30세부지표 → 7축 매핑 (care-temperament와 동일한 공개 매핑식)
   ========================================================================== */
window.DP = window.DP || {};
(function () {
  'use strict';

  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
  function mean(arr) { var s = 0; for (var i = 0; i < arr.length; i++) s += arr[i]; return Math.round(s / arr.length); }
  function lvl(p) { return p >= 67 ? 'high' : (p <= 33 ? 'low' : 'mid'); }

  DP.lvl = lvl;
  DP.clamp = clamp;
  DP.mean = mean;

  /* ---------------- 문항 구성 ---------------- */
  DP.buildQuestions = function (mode) {
    var out = [];
    var deep = mode === 'deep';
    var tOrder = DP.traits.order;
    var nT = deep ? 12 : 8;
    var k, a, i;
    /* PART 1: 축을 번갈아 섞어 5문항마다 한 바퀴 */
    for (k = 0; k < nT; k++) {
      for (i = 0; i < tOrder.length; i++) {
        a = tOrder[i];
        out.push({
          part: 1, axis: a, idx: k,
          key: (k % 2 === 0) ? 'L' : 'R',
          text: DP.traits.items[a][k]
        });
      }
    }
    if (deep) {
      /* PART 2: IPIP-NEO-120 (복사본 data-ipip.js, window.CARE.ipipQuestions) */
      var Q = window.CARE && window.CARE.ipipQuestions ? window.CARE.ipipQuestions : [];
      for (i = 0; i < Q.length; i++) {
        out.push({
          part: 2, axis: Q[i].fk, idx: i,
          key: Q[i].k === 'plus' ? 'L' : 'R',
          text: Q[i].q, ipip: Q[i]
        });
      }
    } else {
      /* PART 2: 자체 7축 40문항 — 7축을 번갈아 섞기 */
      var t2 = DP.temp.order;
      var maxLen = 6;
      for (k = 0; k < maxLen; k++) {
        for (i = 0; i < t2.length; i++) {
          a = t2[i];
          if (k < DP.temp.items[a].length) {
            out.push({
              part: 2, axis: a, idx: k,
              key: (k % 2 === 0) ? 'L' : 'R',
              text: DP.temp.items[a][k]
            });
          }
        }
      }
    }
    DP._q1 = out.filter(function (x) { return x.part === 1; });
    DP._q2quick = out.filter(function (x) { return x.part === 2 && !x.ipip; });
    DP._q2ipip = out.filter(function (x) { return x.part === 2 && !!x.ipip; });
    return out;
  };

  /* ---------------- PART 1 채점 (5축) ---------------- */
  DP.scoreTraits = function (ans) {
    var order = DP.traits.order;
    var out = { axes: {}, detail: [] };
    var per = ans.length / order.length; // 8 or 12
    for (var i = 0; i < order.length; i++) {
      var key = order[i];
      var meta = DP.traits.axes[key];
      var sumLeft = 0, n = 0;
      for (var q = 0; q < ans.length; q++) {
        var qq = DP._q1[q];
        if (!qq || qq.axis !== key) continue;
        var v = Number(ans[q]);
        if (!(v >= 1 && v <= 5)) return null;
        sumLeft += (qq.key === 'L') ? v : (6 - v);
        n++;
      }
      var leftPct = clamp(Math.round((sumLeft - n) / (4 * n) * 100), 0, 100);
      var rightPct = 100 - leftPct;
      var pick = leftPct >= 50 ? meta.left : meta.right;
      var clarity = Math.round(Math.abs(leftPct - 50) * 2);
      var o = {
        key: key, left: meta.left, right: meta.right,
        leftName: meta.leftName, rightName: meta.rightName,
        leftShort: meta.leftShort, rightShort: meta.rightShort,
        leftPct: leftPct, rightPct: rightPct, pick: pick,
        pickName: pick === meta.left ? meta.leftName : meta.rightName,
        pickDesc: pick === meta.left ? meta.leftDesc : meta.rightDesc,
        clarity: clarity, clarityInfo: DP.clarityOf(clarity),
        n: n
      };
      out.axes[key] = o;
      out.detail.push(o);
    }
    out.base = out.axes.EI.pick + out.axes.SN.pick + out.axes.TF.pick + out.axes.JP.pick;
    out.at = out.axes.AT.pick;
    out.code = out.base + '-' + out.at;
    return out;
  };

  /* ---------------- PART 2 채점 ---------------- */
  DP.scoreTempQuick = function (ans) {
    var pct = {};
    var order = DP.temp.order;
    for (var i = 0; i < order.length; i++) {
      var key = order[i];
      var sum = 0, n = 0;
      for (var q = 0; q < ans.length; q++) {
        var qq = DP._q2quick[q];
        if (!qq || qq.axis !== key) continue;
        var v = Number(ans[q]);
        if (!(v >= 1 && v <= 5)) return null;
        sum += (qq.key === 'L') ? v : (6 - v);
        n++;
      }
      pct[key] = clamp(Math.round((sum - n) / (4 * n) * 100), 0, 100);
    }
    return pct;
  };

  DP.scoreIPIP = function (ans) {
    var Q = window.CARE.ipipQuestions;
    if (!ans || ans.length !== Q.length) return null;
    var fSum = {}, dSum = {};
    var i, k;
    for (i = 0; i < window.CARE.ipipFacetOrder.length; i++) fSum[window.CARE.ipipFacetOrder[i]] = 0;
    for (i = 0; i < window.CARE.ipipDomainOrder.length; i++) dSum[window.CARE.ipipDomainOrder[i]] = 0;
    for (i = 0; i < Q.length; i++) {
      var v = Number(ans[i]);
      if (!(v >= 1 && v <= 5)) return null;
      var eff = Q[i].k === 'plus' ? v : (6 - v);
      fSum[Q[i].fk] += eff;
      dSum[Q[i].d] += eff;
    }
    var facetPct = {}, domainPct = {};
    for (k in fSum) facetPct[k] = clamp(Math.round((fSum[k] - 4) / 16 * 100), 0, 100);
    for (k in dSum) domainPct[k] = clamp(Math.round((dSum[k] - 24) / 96 * 100), 0, 100);
    return { facetPct: facetPct, domainPct: domainPct };
  };

  /* 30세부지표 → 기질·성격 7축 (0~100) — care-temperament 공개 매핑과 동일 */
  DP.tempFromIPIP = function (ip) {
    var F = ip.facetPct;
    function rev(k) { return 100 - F[k]; }
    return {
      NS: mean([F.E5, F.O4, rev('C6')]),
      HA: mean([F.N1, F.N4, F.N6, rev('E3')]),
      RD: mean([F.A3, F.A6, F.E1, F.O3]),
      P: mean([F.C4, F.C5, F.C3]),
      SD: mean([F.C1, rev('N3'), rev('N6'), F.C5]),
      C: mean([F.A2, F.A4, F.A6, F.A1]),
      ST: mean([F.O2, F.O3, F.O1])
    };
  };

  /* ---------------- 통합 캐릭터 판정 ---------------- */
  DP.groupOf = function (base) {
    var n = base.charAt(1), tf = base.charAt(2);
    if (n === 'N' && tf === 'T') return 'NT';
    if (n === 'N' && tf === 'F') return 'NF';
    if (n === 'S' && base.charAt(3) === 'J') return 'SJ';
    return 'SP';
  };

  DP.temperPrimary = function (pct) {
    var t4 = ['NS', 'HA', 'RD', 'P'];
    var sorted = t4.slice().sort(function (a, b) { return pct[b] - pct[a]; });
    var primary = sorted[0];
    var secondary = sorted[1];
    var gap = pct[primary] - pct[secondary];
    return { primary: primary, secondary: secondary, gap: gap, close: gap < 8 };
  };

  DP.resolve = function (traits, tempPct, ipip) {
    var group = DP.groupOf(traits.base);
    var tp = DP.temperPrimary(tempPct);
    var ckey = tp.primary.toLowerCase() + '-' + group.toLowerCase();
    var ch = DP.chars[ckey];
    var type = DP.mbti16[traits.base] || null;
    var at = DP.atInfo[traits.at] || DP.atInfo.A;
    var secKey = (tp.secondary.toLowerCase() + '-' + group.toLowerCase());
    return {
      group: group, groupMeta: DP.groupMeta[group],
      temper: tp, charKey: ckey, char: ch,
      temperName: DP.temperNames[tp.primary],
      secondaryName: DP.temperNames[tp.secondary],
      secondaryChar: DP.chars[secKey] || null,
      type: type, at: at,
      tempLevels: (function () {
        var l = {};
        DP.temp.order.forEach(function (k) { l[k] = lvl(tempPct[k]); });
        return l;
      })(),
      ipip: ipip || null
    };
  };

  /* 저장/전송용 요약 페이로드 (개인정보: 별명·조만) */
  DP.toPayload = function (S) {
    var t = S.traits, r = S.resolved;
    var axesPct = {};
    DP.traits.order.forEach(function (k) { axesPct[k] = t.axes[k].leftPct; });
    var p = {
      v: 1, app: 'dual-persona',
      mode: S.mode === 'deep' ? 180 : 80,
      modeKey: S.mode,
      nick: S.nick || '익명',
      group: S.group || '',
      session: S.session || '',
      promise: (S.promise || '').slice(0, 120),
      ts: Date.now(),
      isDemo: false,
      mbti: { code: t.code, base: t.base, at: t.at, axes: axesPct },
      temper: S.tempPct,
      char: { key: r.charKey, name: r.char.name }
    };
    if (S.mode === 'deep' && r.ipip) {
      p.bigfive = { domain: r.ipip.domainPct, facet: r.ipip.facetPct };
    }
    return p;
  };

  /* 저장된 페이로드에서 행 요약 복원 (대시보드용) */
  DP.rowView = function (id, row) {
    if (!row || !row.mbti || !row.temper) return null;
    var group = DP.groupOf(row.mbti.base);
    var tp = DP.temperPrimary(row.temper);
    var ckey = tp.primary.toLowerCase() + '-' + group.toLowerCase();
    var ch = DP.chars[ckey] || null;
    var type = DP.mbti16[row.mbti.base] || null;
    return {
      id: id, row: row, mode: row.mode || 80, nick: row.nick || '익명', group: row.group || '',
      mbti: row.mbti, temper: row.temper, charKey: ckey, char: ch || { name: ckey },
      primary: tp.primary, type: type, promise: row.promise || '',
      isDemo: !!row.isDemo, ts: row.ts || 0
    };
  };
})();
