/* ============================================================================
   HI lab 레크레이션 게임 11종 · 팀/참가 설정 공용 도우미 (team-config.js)
   ----------------------------------------------------------------------------
   11개 게임 진행 화면이 모두 이 파일을 불러 씁니다. (참가자 play.html 에는 필요 없음)

   ▶ 하는 일
     1) 팀전 / 개인전 선택
     2) 팀 수 1 ~ 10조 (게임마다 다른 조 개수 제한 없이 모두 1~10)
     3) 팀 이름 직접 입력 (기본 1조, 2조, ...)
     4) 같은 날이면 게임을 바꿔도 팀 수·팀 이름이 그대로 이어짐
        localStorage["hilab_teams_2026-12-15"] = { date, count, names }
     5) 팀 색 10가지, 대진표(토너먼트/리그) 순서 계산 같은 공용 계산

   ▶ 쓰는 법 (진행 화면 스크립트에서)
     <div id="team-setup"></div>
     var tc = HILAB.mount(document.getElementById("team-setup"), {
       mode: S.playMode, count: S.teamCount, names: S.teamNames,
       note: "팀마다 1인당 평균으로 겨루기 때문에 인원이 달라도 공평합니다.",
       onChange: function (v) {            // v = { mode, count, names }
         S.playMode = v.mode; S.teamCount = v.count; S.teamNames = v.names;
         renderSetup();                    // 게임 화면 다시 그리기
       }
     });
     tc.set({ count: 6 });                 // 밖에서 바꿀 때
   ========================================================================== */
(function () {
  "use strict";

  var MAX = 10;
  var COLORS = [
    "#ff7a30", // 주황
    "#4bb8ff", // 파랑
    "#5fe3a1", // 초록
    "#c58cff", // 보라
    "#ffd166", // 노랑
    "#ff6f9c", // 분홍
    "#7ee0e8", // 하늘
    "#b6f06b", // 연두
    "#f2a2ff", // 라일락
    "#ffb27a"  // 살구
  ];

  /* 아바타/아이콘 (팀 배지에 씁니다) */
  var ICONS = ["🍊", "💧", "🍀", "🔮", "⭐", "🌸", "🐬", "🌱", "🍇", "🍑"];

  var PRESETS = {
    jo: function (n) { var a = []; for (var i = 0; i < n; i++) a.push((i + 1) + "조"); return a; },
    color: function (n) {
      var c = ["주황", "파랑", "초록", "보라", "노랑", "분홍", "하늘", "연두", "라일락", "살구"];
      return c.slice(0, n);
    },
    animal: function (n) {
      var a = ["호랑이", "독수리", "고래", "사자", "여우", "판다", "매", "늑대", "돌고래", "표범"];
      return a.slice(0, n);
    },
    disc: function (n) {
      var a = ["D 형", "I 형", "S 형", "C 형", "D+ 형", "I+ 형", "S+ 형", "C+ 형", "D- 형", "I- 형"];
      return a.slice(0, n);
    }
  };

  function pad(n) { return n < 10 ? "0" + n : String(n); }
  function today() {
    var d = new Date();
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }
  function key(day) { return "hilab_teams_" + (day || today()); }

  function clampCount(n) {
    n = Math.round(Number(n) || 0);
    if (!n) return 1;
    return n < 1 ? 1 : (n > MAX ? MAX : n);
  }
  function defaultNames(n) {
    var a = [];
    for (var i = 0; i < clampCount(n); i++) a.push((i + 1) + "조");
    return a;
  }
  function normalizeNames(names, n) {
    n = clampCount(n);
    var out = [];
    for (var i = 0; i < n; i++) {
      var v = names && names[i] != null ? String(names[i]).trim() : "";
      out.push((v || ((i + 1) + "조")).slice(0, 12));
    }
    while (out.length < MAX) out.push((out.length + 1) + "조");
    return out;
  }

  /* ---- 오늘의 팀 설정 읽기/저장 ---------------------------------------- */
  function load(day) {
    try {
      var raw = localStorage.getItem(key(day));
      if (!raw) return null;
      var o = JSON.parse(raw);
      if (!o) return null;
      var n = clampCount(o.count);
      return { date: o.date || day || today(), count: n, names: normalizeNames(o.names, n), mode: o.mode || "team" };
    } catch (e) { return null; }
  }
  function save(o) {
    try {
      var n = clampCount(o && o.count);
      var payload = {
        date: today(),
        count: n,
        names: normalizeNames(o && o.names, n).slice(0, n)
      };
      if (o && o.mode) payload.mode = o.mode;
      localStorage.setItem(key(), JSON.stringify(payload));
      return payload;
    } catch (e) { return null; }
  }

  /* ---- 대진표 계산 ------------------------------------------------------
     2조 → 단판, 3~10조 → 토너먼트(부전승 처리). 라운드마다 [a,b] 쌍 목록.
     ---------------------------------------------------------------- */
  function bracketRounds(n) {
    n = clampCount(n);
    if (n < 2) return [];
    var seeds = [];
    for (var i = 0; i < n; i++) seeds.push(i);
    var size = 1;
    while (size < n) size *= 2;
    while (seeds.length < size) seeds.push(-1);          // 부전승 자리
    var rounds = [], cur = seeds;
    while (cur.length > 1) {
      var pairs = [];
      for (var k = 0; k < cur.length; k += 2) pairs.push([cur[k], cur[k + 1]]);
      rounds.push(pairs);
      cur = [];
      for (var p = 0; p < pairs.length; p++) cur.push(null);
    }
    return rounds;
  }

  /* 리그(모두 한 번씩 맞붙기) 순서 — 조가 많고 시간이 짧을 때 씁니다 */
  function leagueMatches(n) {
    var list = [];
    for (var a = 0; a < n; a++) for (var b = a + 1; b < n; b++) list.push([a, b]);
    return list;
  }

  /* ---- 색/이름 --------------------------------------------------------- */
  function colorOf(i) { return COLORS[((i % COLORS.length) + COLORS.length) % COLORS.length]; }
  function iconOf(i) { return ICONS[((i % ICONS.length) + ICONS.length) % ICONS.length]; }

  /* ---- 설정 UI --------------------------------------------------------- */
  var CSS = [
    ".hbt{display:flex;flex-direction:column;gap:.62rem;font-family:inherit;letter-spacing:-.01em}",
    ".hbt-row{display:flex;align-items:center;gap:.34rem;flex-wrap:wrap}",
    ".hbt-lbl{font-size:.76rem;font-weight:800;color:var(--dim,#9a8fab);min-width:3.1rem}",
    ".hbt-btn{-webkit-appearance:none;appearance:none;cursor:pointer;border-radius:999px;padding:.5em .82em;",
    "font-size:.84rem;font-weight:800;font-family:inherit;letter-spacing:-.01em;line-height:1.15;",
    "border:1px solid var(--line2,rgba(255,255,255,.12));background:rgba(255,255,255,.045);color:var(--txt,#f3ece6);",
    "transition:transform .12s ease,background .16s ease,border-color .16s ease;touch-action:manipulation;white-space:nowrap}",
    ".hbt-btn:active{transform:scale(.96)}",
    ".hbt-btn.on{background:linear-gradient(180deg,#ff9a58,#ef6a1d);border-color:transparent;color:#2a1000;",
    "box-shadow:0 6px 18px -8px rgba(255,122,48,.85),inset 0 1px 0 rgba(255,255,255,.4)}",
    ".hbt-mode .hbt-btn{flex:1 1 0;min-width:6.4rem;padding:.62em .5em;font-size:.9rem}",
    ".hbt-count .hbt-btn{min-width:2.5rem;text-align:center;padding:.44em 0;font-variant-numeric:tabular-nums}",
    ".hbt-count .hbt-btn.one{min-width:3.6rem}",
    ".hbt-names{display:grid;grid-template-columns:repeat(auto-fill,minmax(6.2rem,1fr));gap:.36rem;margin-top:.1rem}",
    ".hbt-names input{width:100%;padding:.52em .6em;border-radius:.55rem;background:rgba(0,0,0,.3);",
    "border:1px solid var(--line2,rgba(255,255,255,.12));color:var(--txt,#f3ece6);font-size:.86rem;font-weight:750;",
    "font-family:inherit;letter-spacing:-.01em;text-align:center}",
    ".hbt-names input:focus{outline:2px solid var(--accent,#ff7a30);outline-offset:-1px;border-color:transparent}",
    ".hbt-names input::placeholder{color:#6f647d}",
    ".hbt-note{font-size:.75rem;line-height:1.55;color:var(--dim,#9a8fab);font-weight:650;margin:.1rem 0 0;word-break:keep-all}",
    ".hbt-note b{color:var(--accent-2,#ffd166)}",
    ".hbt-solo-only{display:none}",
    ".hbt.is-solo .hbt-team-only{display:none}",
    ".hbt.is-solo .hbt-solo-only{display:block}",
    ".hbt-badge{display:inline-flex;align-items:center;gap:.3em;font-size:.74rem;font-weight:850;padding:.24em .55em;",
    "border-radius:999px;background:rgba(255,255,255,.07);color:var(--dim,#9a8fab)}"
  ].join("");

  var cssAdded = false;
  function addCss() {
    if (cssAdded || typeof document === "undefined") return;
    cssAdded = true;
    var s = document.createElement("style");
    s.id = "hbt-style";
    s.textContent = CSS;
    (document.head || document.documentElement).appendChild(s);
  }

  function mount(el, opts) {
    opts = opts || {};
    addCss();
    if (!el) return { get: function () { return opts; }, set: function () {} };

    var st = {
      mode: opts.mode === "solo" ? "solo" : "team",
      count: clampCount(opts.count || 4),
      names: normalizeNames(opts.names, opts.count || 4)
    };
    var showMode = opts.showMode !== false;
    var showCount = opts.showCount !== false;
    var showNames = opts.showNames !== false;
    var note = opts.note || "";
    var soloNote = opts.soloNote || "개인전 — 참가자 각자가 자기 이름으로 겨룹니다. 팀을 고르지 않습니다.";

    el.classList.add("hbt");
    el.innerHTML =
      (showMode ?
        '<div class="hbt-row hbt-mode">' +
          '<button type="button" class="hbt-btn" data-mode="team">👥 팀전</button>' +
          '<button type="button" class="hbt-btn" data-mode="solo">🙋 개인전</button>' +
        '</div>' : "") +
      '<div class="hbt-team-only">' +
        (showCount ? '<div class="hbt-row hbt-count"><span class="hbt-lbl">팀 수</span><span class="hbt-chips" style="display:flex;gap:.28rem;flex-wrap:wrap"></span></div>' : "") +
        '<div class="hbt-row" style="margin-top:.36rem"><span class="hbt-lbl">이름 한 번에</span>' +
          '<button type="button" class="hbt-btn" data-preset="jo" style="font-size:.76rem;padding:.36em .6em">1조~</button>' +
          '<button type="button" class="hbt-btn" data-preset="color" style="font-size:.76rem;padding:.36em .6em">색깔</button>' +
          '<button type="button" class="hbt-btn" data-preset="animal" style="font-size:.76rem;padding:.36em .6em">동물</button>' +
        '</div>' +
        (showNames ? '<div class="hbt-names"></div>' : "") +
      '</div>' +
      '<p class="hbt-note hbt-team-only">' + note + '</p>' +
      '<p class="hbt-note hbt-solo-only">' + soloNote + '</p>';

    var chips = el.querySelector(".hbt-chips");
    if (chips) {
      var h = "";
      for (var i = 1; i <= MAX; i++) {
        h += '<button type="button" class="hbt-btn' + (i === 1 ? " one" : "") + '" data-count="' + i + '">' +
          (i === 1 ? "1팀" : i) + '</button>';
      }
      chips.innerHTML = h;
    }

    var namesBox = el.querySelector(".hbt-names");

    function fire() {
      if (typeof opts.onChange === "function") {
        opts.onChange({ mode: st.mode, count: st.count, names: st.names.slice(0, st.count) });
      }
    }
    function persist() {
      save({ count: st.count, names: st.names, mode: st.mode });
    }

    function paintNames() {
      if (!namesBox) return;
      namesBox.innerHTML = "";
      for (var i = 0; i < st.count; i++) {
        var inp = document.createElement("input");
        inp.type = "text";
        inp.maxLength = 12;
        inp.value = st.names[i] || ((i + 1) + "조");
        inp.placeholder = (i + 1) + "조";
        inp.setAttribute("data-i", i);
        inp.style.borderColor = colorOf(i) + "66";
        namesBox.appendChild(inp);
      }
    }
    function paint() {
      el.classList.toggle("is-solo", st.mode === "solo");
      Array.prototype.forEach.call(el.querySelectorAll("[data-mode]"), function (b) {
        b.classList.toggle("on", b.getAttribute("data-mode") === st.mode);
      });
      Array.prototype.forEach.call(el.querySelectorAll("[data-count]"), function (b) {
        b.classList.toggle("on", Number(b.getAttribute("data-count")) === st.count);
      });
      paintNames();
    }

    el.addEventListener("click", function (e) {
      var b = e.target.closest ? e.target.closest("button") : null;
      if (!b) return;
      var m = b.getAttribute("data-mode");
      if (m) { st.mode = m; paint(); persist(); fire(); return; }
      var c = b.getAttribute("data-count");
      if (c) {
        var n = clampCount(c);
        st.count = n;
        st.names = normalizeNames(st.names, MAX);
        paint(); persist(); fire(); return;
      }
      var p = b.getAttribute("data-preset");
      if (p && PRESETS[p]) {
        st.names = PRESETS[p](MAX);
        paint(); persist(); fire();
      }
    });

    el.addEventListener("input", function (e) {
      var inp = e.target;
      if (!inp || inp.tagName !== "INPUT") return;
      var i = Number(inp.getAttribute("data-i"));
      if (!isFinite(i)) return;
      st.names[i] = (inp.value || "").slice(0, 12);
      persist(); fire();
    });
    el.addEventListener("blur", function (e) {
      var inp = e.target;
      if (!inp || inp.tagName !== "INPUT") return;
      var i = Number(inp.getAttribute("data-i"));
      if (!isFinite(i)) return;
      if (!inp.value.trim()) {
        inp.value = (i + 1) + "조";
        st.names[i] = inp.value;
        persist(); fire();
      }
    }, true);

    paint();

    return {
      get: function () { return { mode: st.mode, count: st.count, names: st.names.slice(0, st.count) }; },
      set: function (v) {
        if (!v) return;
        if (v.mode) st.mode = v.mode === "solo" ? "solo" : "team";
        if (v.count != null) st.count = clampCount(v.count);
        if (v.names) st.names = normalizeNames(v.names, MAX);
        paint();
      },
      repaint: paint
    };
  }

  window.HILAB = {
    MAX: MAX,
    COLORS: COLORS,
    ICONS: ICONS,
    PRESETS: PRESETS,
    today: today,
    key: key,
    load: load,
    save: save,
    clampCount: clampCount,
    defaultNames: defaultNames,
    normalizeNames: normalizeNames,
    colorOf: colorOf,
    iconOf: iconOf,
    bracketRounds: bracketRounds,
    leagueMatches: leagueMatches,
    mount: mount
  };
})();
