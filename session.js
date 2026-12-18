/* ============================================================================
   HI lab 레크레이션 게임 20종 · 통합 세션 (session.js)
   ----------------------------------------------------------------------------
   QR을 게임마다 다시 찍지 않아도 되게 만드는 공용 스크립트입니다.

   ▶ 진행자(노트북) 화면
     · 오늘 하루 하나의 "방 코드"를 20개 게임이 함께 씁니다.
       (오늘 처음 연 게임이 코드를 만들고, 그다음 게임들은 같은 코드를 그대로 씁니다)
     · 라이브 방을 열 때 Firebase `sessions/{방코드}` 에
       { activeGame, roomCode, dbUrl, updatedAt } 을 적어 둡니다.
     · QR 옆에 "같은 방 코드 XXXX 유지 중" 안내와 [🔄 새 방 코드] 단추가 붙습니다.
     · `?try=1` 1인 체험 모드에서는 아무것도 하지 않습니다(독립 동작).

   ▶ 참가자(휴대폰) 화면
     · 처음 한 번만 닉네임·조를 정하면 이 브라우저에 기억합니다.
     · `sessions/{방코드}/activeGame` 이 바뀌면 다음 게임 화면으로 자동으로 넘어가고,
       넘어간 화면에서 저장된 닉네임·조로 자동 입장합니다.
     · 입장 화면 오른쪽 아래 [✏️ 이름·조 바꾸기] 로 다시 고를 수 있습니다.

   사용법
     <script src="config.js"></script>
     <script src="session.js" data-game="race"></script>          (예: 흔들흔들 레이스)
     <script src="../session.js" data-game="pinata"></script>     (예: 박 터뜨리기)

   ※ config.js 다음, 각 게임의 본문 스크립트보다 먼저 불러와야 합니다.
   ========================================================================== */
(function () {
  "use strict";

  var script = document.currentScript;
  var SR = window.SR;
  if (!SR || !script) return;

  /* ------------------------------------------------------------------ 게임 목록 */
  var GAMES = {
    "race":      { name: "흔들흔들 레이스",  href: "play.html" },
    "stopwatch": { name: "눈감고 10초",     href: "stopwatch/play.html" },
    "tug-of-war": { name: "조별 줄다리기",   href: "tug-of-war/play.html" },
    "balloon":   { name: "풍선 팡팡",       href: "balloon/play.html" },
    "territory": { name: "땅따먹기",        href: "territory/play.html" },
    "pinata":    { name: "박 터뜨리기",      href: "pinata/play.html" },
    "dart":      { name: "유원지 풍선 다트",  href: "dart/play.html" },
    "telepathy": { name: "이심전심 텔레파시", href: "telepathy/play.html" },
    "minority":  { name: "마이너리티 눈치 게임", href: "minority/play.html" },
    "quiz":      { name: "초성·상식 스피드 퀴즈", href: "quiz/play.html" },
    "bomb":      { name: "시한폭탄 릴레이",   href: "bomb/play.html" },
    "rocket-shout": { name: "함성 로켓 발사", href: "rocket-shout/play.html" },
    "candles":   { name: "후~ 촛불 끄기",     href: "candles/play.html" },
    "tray":      { name: "쟁반 배달 레이스", href: "tray/play.html" },
    "mugunghwa": { name: "무궁화 꽃이 피었습니다", href: "mugunghwa/play.html" },
    "dalgona":   { name: "달고나 뽑기",     href: "dalgona/play.html" },
    "nunchi":    { name: "디지털 눈치게임",   href: "nunchi/play.html" },
    "synchro":   { name: "싱크로 탭",       href: "synchro/play.html" },
    "quiz-derby": { name: "퀴즈 경마",      href: "quiz-derby/play.html" },
    "yut":       { name: "폰 윷놀이",       href: "yut/play.html" }
  };
  var ORDER = ["race", "stopwatch", "tug-of-war", "balloon", "territory", "pinata", "dart",
               "telepathy", "minority", "quiz", "bomb", "rocket-shout", "candles", "tray",
               "mugunghwa", "dalgona", "nunchi", "synchro", "quiz-derby", "yut"];

  function detectGame() {
    var g = (script.getAttribute("data-game") || "").trim();
    if (GAMES[g]) return g;
    var p = location.pathname;
    for (var i = 0; i < ORDER.length; i++) {
      var k = ORDER[i];
      if (k !== "race" && p.indexOf("/" + k + "/") >= 0) return k;
    }
    return "race";
  }

  var GAME = detectGame();
  var ROOT = "";
  try { ROOT = String(script.src || "").replace(/[^\/]*$/, ""); } catch (e) {}
  if (!ROOT) ROOT = location.origin + "/";

  var IS_PLAY = /play\.html$/i.test(location.pathname);
  var qs = new URLSearchParams(location.search);
  var TRY = qs.get("try") === "1";
  var HUB = "sessions/";

  var KEY_DAY = "hilab.session.day";        // { d: "YYYY-MM-DD", code, at }
  var KEY_PROF = "hilab.session.profile";   // { code, nick, team, pid, at }
  var KEY_EDIT = "hilab.session.edit";      // sessionStorage (한 번만)

  /* ------------------------------------------------------------------ 도우미 */
  function $(s) { return document.querySelector(s); }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function todayKey() {
    var d = new Date();
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }
  function whenReady(fn) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fn);
    else fn();
  }
  function cleanCode(s) {
    return String(s == null ? "" : s).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  }
  function playUrl(game, code, auto) {
    var u = ROOT + (GAMES[game] || GAMES.race).href + "?room=" + encodeURIComponent(code);
    if (auto) u += "&auto=1";
    var db = SR.getDbUrl();
    if (db) u += "&db=" + encodeURIComponent(db);
    return u;
  }

  /* --------------------------------------------------- 방 경로에 게임 이름 붙이기
     방 코드를 20개 게임이 함께 쓰기 때문에, 데이터가 섞이지 않도록
       rooms/{방코드}  →  rooms/{방코드}__{게임}
     으로 저장합니다. (화면에 보이는 방 코드는 그대로입니다)
  ------------------------------------------------------------------------ */
  if (!TRY) {
    var origRoomPath = SR.roomPath;
    SR.roomPath = function (room, sub) {
      var key = cleanCode(room);
      if (!key || key === "DEMO" || key === "SOLO") return origRoomPath(room, sub);
      return "rooms/" + key + "__" + GAME + (sub ? "/" + sub : "");
    };
  }

  /* ======================================================================
     진행자 화면
     ====================================================================== */
  var reopenFn = null;
  var pillFreshAt = 0;

  function storedDay() {
    var o = SR.ls.json(KEY_DAY, null);
    if (o && o.d === todayKey() && o.code) return o;
    return null;
  }

  /* 오늘의 방 코드를 돌려주고, Firebase 에 "지금 이 게임" 을 적습니다. */
  function hostRoom(game) {
    game = GAMES[game] ? game : GAME;
    if (TRY) return SR.roomCode(4);

    var day = storedDay();
    var code = day ? cleanCode(day.code) : "";
    if (!code) {
      var fixed = cleanCode(SR.cfg.roomCode || "");
      code = fixed || SR.roomCode(4);
      SR.ls.setJson(KEY_DAY, { d: todayKey(), code: code, at: Date.now() });
    }
    announce(game, code);
    return code;
  }

  /* `sessions/{방코드}` — 참가자들이 보고 다음 게임으로 넘어갑니다. */
  function announce(game, code) {
    if (TRY) return;
    var doc = {
      activeGame: game,
      gameName: (GAMES[game] || {}).name || game,
      roomCode: code,
      dbUrl: SR.getDbUrl() || "",
      day: todayKey(),
      updatedAt: Date.now()
    };
    try {
      SR.dbPut(HUB + code, doc).catch(function () {});
    } catch (e) {}
  }

  /* 다른 참가자 무리를 위해 새 방 코드를 만듭니다. */
  function freshHostCode() {
    var code = SR.roomCode(4);
    SR.ls.setJson(KEY_DAY, { d: todayKey(), code: code, at: Date.now() });
    return code;
  }

  function tickHost() {
    var qr = document.getElementById("qr");
    if (!qr) return;
    var card = qr.parentNode;
    if (!card) return;
    var day = storedDay();
    var pill = document.getElementById("hilab-sess");
    var live = !!day && !!qr.offsetParent;
    if (!live) { if (pill) pill.style.display = "none"; return; }

    if (!pill) pill = buildPill(card);
    pill.style.display = "";
    var codeEl = pill.querySelector("[data-hl-code]");
    if (codeEl && codeEl.textContent !== day.code) codeEl.textContent = day.code;
    var sub = pill.querySelector("[data-hl-sub]");
    if (sub) {
      if (pillFreshAt && Date.now() - pillFreshAt < 9000) {
        sub.textContent = "새 방 코드로 열었어요 · 참가자는 새 QR을 찍어 주세요";
        sub.style.color = "#ffd166";
      } else {
        sub.textContent = "게임을 바꿔도 참가자는 자동으로 따라와요";
        sub.style.color = "";
      }
    }
  }

  function buildPill(card) {
    var pill = document.createElement("div");
    pill.id = "hilab-sess";
    pill.innerHTML =
      '<div class="hl-line"><b>같은 방 코드 <span data-hl-code>----</span> 유지 중</b>' +
      '<span data-hl-sub>게임을 바꿔도 참가자는 자동으로 따라와요</span></div>' +
      '<button type="button" class="hl-new" title="다른 참가자 무리를 받을 때">🔄 새 방 코드 (새 청중)</button>';
    card.appendChild(pill);

    var btn = pill.querySelector(".hl-new");
    btn.addEventListener("click", function () {
      freshHostCode();
      pillFreshAt = Date.now();
      tickHost();
      if (reopenFn) {
        try { reopenFn(); } catch (e) {}
      } else {
        location.reload();
      }
      setTimeout(tickHost, 400);
    });
    return pill;
  }

  /* ======================================================================
     참가자 화면
     ====================================================================== */
  var CUR = "";
  var editUpdate = null;
  var redirecting = false;
  var startedWork = false;
  var lastTeam = -1;

  function playCode() {
    var code = cleanCode(qs.get("room") || "");
    if (!code) code = cleanCode(SR.ls.get(SR.LS.room, "") || "");
    return code;
  }

  function profile() { return SR.ls.json(KEY_PROF, null); }

  function inEdit() {
    try { return sessionStorage.getItem(KEY_EDIT) === "1"; } catch (e) { return false; }
  }
  function clearEdit() {
    try { sessionStorage.removeItem(KEY_EDIT); } catch (e) {}
  }

  function nickInput() {
    return document.getElementById("nick") || document.getElementById("inp-name");
  }
  function joinButton() { return document.getElementById("btn-join"); }

  function teamBox() {
    return document.getElementById("teams") || document.getElementById("team-picks");
  }
  function teamButtons() {
    var box = teamBox();
    if (!box) return [];
    return Array.prototype.slice.call(box.querySelectorAll(".team-btn"));
  }
  function teamFieldVisible() {
    var f = document.getElementById("field-team") || document.getElementById("team-field");
    return !!(f && f.offsetParent !== null);
  }
  function onJoinScreen() {
    var b = joinButton();
    return !!(b && b.offsetParent !== null);
  }

  function saveProfile(code) {
    var nick = nickInput();
    var teams = teamButtons();
    var prev = profile();
    var team = null;
    for (var i = 0; i < teams.length; i++) {
      if (teams[i].classList.contains("on")) { team = i; break; }
    }
    if (team === null && teams.length && lastTeam >= 0 && lastTeam < teams.length) team = lastTeam;
    /* 조를 고르지 않는 게임(개인전)에서는 지난번에 고른 조를 지우지 않습니다 */
    if (team === null && prev && prev.code === code && prev.team !== null && prev.team !== undefined) team = prev.team;
    var pid = SR.ls.get(SR.LS.pid + code, "") || SR.ls.get("dart.pid." + code, "") || "";
    if (editUpdate) setTimeout(editUpdate, 60);
    SR.ls.setJson(KEY_PROF, {
      code: code,
      nick: String((nick && nick.value) || "").trim().slice(0, 10),
      team: team,
      pid: pid,
      at: Date.now()
    });
  }

  /* 참가자가 직접 눌러도, 자동으로 눌러도 입장이 되면 기억해 둡니다. */
  function watchJoinClicks(code) {
    document.addEventListener("click", function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest("#btn-join")) {
        setTimeout(function () {
          if (!onJoinScreen()) saveProfile(code);
        }, 1500);
      }
      var tb = t.closest(".team-btn");
      if (tb) {
        var list = teamButtons();
        var idx = list.indexOf(tb);
        if (idx >= 0) lastTeam = idx;
      }
    }, true);
  }

  /* 저장된 닉네임·조로 알아서 입장 */
  function autoJoin(code) {
    var p = profile();
    if (!p || p.code !== code || !p.nick) return;
    if (inEdit()) return;

    var tries = 0;
    var timer = setInterval(function () {
      tries++;
      var btn = joinButton();
      if (!btn) { if (tries > 100) clearInterval(timer); return; }
      if (btn.disabled || btn.offsetParent === null) {
        if (tries > 100) clearInterval(timer);
        return;
      }
      var teams = teamButtons();
      /* 6개 게임 모두 "방 정보를 읽고 → 조 목록을 그리고 → 참여하기를 여는" 순서라
         참여하기가 열렸는데 조 단추가 없으면 개인전으로 봅니다 */
      var teamsReady = teams.length > 0 || (tries > 8 && !teamFieldVisible());
      if (!teamsReady) { if (tries > 100) clearInterval(timer); return; }

      clearInterval(timer);
      var nick = nickInput();
      if (nick && !String(nick.value || "").trim()) nick.value = p.nick;

      if (teams.length) {
        if (p.team === null || p.team === undefined) {
          note("우리 조를 골라 주세요. (이 게임은 " + teams.length + "개 조)");
          return;
        }
        if (p.team >= teams.length) {
          note("이 게임은 조가 " + teams.length + "개예요. 우리 조를 다시 골라 주세요.");
          return;
        }
        teams[p.team].click();
      }
      setTimeout(function () {
        var b = joinButton();
        if (b && !b.disabled && b.offsetParent !== null) {
          b.click();
          setTimeout(function () { if (!onJoinScreen()) saveProfile(code); }, 1500);
        }
      }, 80);
    }, 160);
  }

  function note(text) {
    var btn = joinButton();
    if (!btn || !btn.parentNode) return;
    var el = document.getElementById("hilab-note");
    if (!el) {
      el = document.createElement("div");
      el.id = "hilab-note";
      el.style.cssText = "margin:.1rem 0;padding:.6rem .75rem;border-radius:.75rem;" +
        "font-size:.8rem;font-weight:750;line-height:1.45;color:#ffd166;" +
        "background:rgba(255,209,102,.12);border:1px solid rgba(255,209,102,.42)";
      btn.parentNode.insertBefore(el, btn);
    }
    el.textContent = text;
  }

  /* ---------------------------------------------------------------- 이동 안내 */
  function go(game, gameName) {
    if (redirecting) return;
    redirecting = true;
    var url = playUrl(game, CUR, true);
    var overlay = document.createElement("div");
    overlay.id = "hilab-move";
    overlay.innerHTML =
      '<div class="hl-move-card">' +
        '<div class="hl-move-ico">🎮</div>' +
        '<b>다음 게임으로 이동 중…</b>' +
        '<span>' + ((gameName || (GAMES[game] || {}).name || "")) + '</span>' +
        '<a class="hl-move-go" href="' + url + '">바로 이동</a>' +
      '</div>';
    (document.body || document.documentElement).appendChild(overlay);
    if (document.hidden) location.replace(url);           // 화면이 꺼져 있으면 바로 넘어갑니다
    else setTimeout(function () { location.replace(url); }, 1250);
  }

  /* ------------------------------------------------------------- 세션 지켜보기 */
  function watchSession(code) {
    var check = function () {
      if (redirecting) return;
      return SR.dbGet(HUB + code).then(function (doc) {
        if (redirecting) return false;
        if (doc && doc.activeGame && doc.activeGame !== GAME && GAMES[doc.activeGame]) {
          go(doc.activeGame, doc.gameName);
          return true;
        }
        return false;
      });
    };
    var loop = function () {
      if (redirecting) return;
      if (document.hidden) { setTimeout(loop, 3000); return; }
      check().then(function (moved) {
        if (!moved && !redirecting) setTimeout(loop, 1600);
      }).catch(function () {
        if (!redirecting) setTimeout(loop, 3000);
      });
    };
    setTimeout(loop, 1800);
    /* 화면을 다시 켰을 때(수업 중 화면 꺼짐·탭 전환) 바로 확인합니다 */
    var wake = function () { if (!document.hidden) check().catch(function () {}); };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);
    window.addEventListener("pageshow", wake);
  }

  /* ------------------------------------------------------- 이름·조 바꾸기 단추 */
  function injectEditButton(code) {
    whenReady(function () {
      if (document.getElementById("hilab-edit")) return;
      var btn = document.createElement("button");
      btn.id = "hilab-edit";
      btn.type = "button";
      btn.textContent = "✏️ 이름·조 바꾸기";
      btn.style.cssText = "position:fixed;right:10px;bottom:calc(env(safe-area-inset-bottom) + 10px);" +
        "z-index:99970;padding:.5rem .7rem;border-radius:99px;border:1px solid rgba(255,255,255,.16);" +
        "background:rgba(16,12,20,.82);color:#cdbfd0;font:inherit;font-size:.72rem;font-weight:750;" +
        "letter-spacing:-.01em;opacity:.55;display:none;-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)";
      document.body.appendChild(btn);

      var card = document.createElement("div");
      card.id = "hilab-edit-card";
      card.style.cssText = "position:fixed;left:12px;right:12px;bottom:calc(env(safe-area-inset-bottom) + 10px);" +
        "z-index:99975;display:none;padding:.9rem;border-radius:1rem;border:1px solid rgba(255,255,255,.16);" +
        "background:rgba(18,14,24,.97);color:#f6f0ea;font-size:.84rem;line-height:1.5;" +
        "box-shadow:0 24px 60px -20px rgba(0,0,0,.9);max-width:26rem;margin:0 auto";
      card.innerHTML =
        '<b style="display:block;font-size:.92rem;margin-bottom:.25rem">이름·조를 다시 고를까요?</b>' +
        '<div style="color:#b3a5bd">잠깐 방에서 나갔다가 입장 화면으로 돌아갑니다.</div>' +
        '<div style="display:flex;gap:.45rem;margin-top:.7rem">' +
          '<button type="button" data-hl-go style="flex:1;padding:.7rem;border-radius:.7rem;border:0;' +
            'background:linear-gradient(180deg,#ff9a58,#ef6a1d);color:#2a1000;font-weight:850;font-size:.86rem">다시 고르기</button>' +
          '<button type="button" data-hl-cancel style="flex:1;padding:.7rem;border-radius:.7rem;' +
            'border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06);color:#e6dce9;' +
            'font-weight:800;font-size:.86rem">그냥 두기</button>' +
        '</div>';
      document.body.appendChild(card);

      btn.addEventListener("click", function () {
        btn.style.display = "none";
        card.style.display = "";
      });
      card.querySelector("[data-hl-cancel]").addEventListener("click", function () {
        card.style.display = "none";
      });
      card.querySelector("[data-hl-go]").addEventListener("click", function () {
        try { sessionStorage.setItem(KEY_EDIT, "1"); } catch (e) {}
        location.replace(playUrl(GAME, code, false));
      });

      var update = function () {
        if (redirecting) { btn.style.display = "none"; return; }
        var show = !onJoinScreen();
        if (card.style.display === "") show = false;
        btn.style.display = show ? "" : "none";
      };
      editUpdate = update;
      document.addEventListener("visibilitychange", update);
      setInterval(update, 800);
      update();
    });
  }

  /* --------------------------------------------------------------- 시작 */
  function startWork(code) {
    if (startedWork) return;
    startedWork = true;
    injectEditButton(code);
    watchJoinClicks(code);
    watchSession(code);
    autoJoin(code);
    if (inEdit()) setTimeout(clearEdit, 6000);
  }

  function playBoot() {
    CUR = playCode();
    if (!CUR) return;
    var settled = false;
    var start = function () { if (settled) return; settled = true; startWork(CUR); };
    SR.dbGet(HUB + CUR).then(function (doc) {
      if (settled || redirecting) return;
      if (doc && doc.activeGame && doc.activeGame !== GAME && GAMES[doc.activeGame]) {
        settled = true;
        go(doc.activeGame, doc.gameName);
        return;
      }
      start();
    }).catch(function () { start(); });
    setTimeout(start, 4000);   // Firebase 응답이 늦어도 게임 진행은 막지 않습니다
  }

  /* --------------------------------------------------------------- 스타일 */
  function injectCss() {
    if (document.getElementById("hilab-sess-css")) return;
    var css = document.createElement("style");
    css.id = "hilab-sess-css";
    css.textContent = [
      "#hilab-sess{width:100%;max-width:100%;flex:0 1 auto;box-sizing:border-box;display:flex;flex-direction:column;gap:.4rem;align-items:center;",
      "text-align:center;padding:.5rem .55rem .55rem;border-radius:.85rem;",
      "border:1px dashed rgba(255,139,69,.38);background:rgba(255,122,48,.07)}",
      "#hilab-sess .hl-line{display:flex;flex-direction:column;gap:.12rem;line-height:1.35}",
      "#hilab-sess .hl-line b{font-size:.78rem;font-weight:850;color:#ffcfae;letter-spacing:-.01em}",
      "#hilab-sess .hl-line b span{color:#fff;letter-spacing:.12em;font-weight:900}",
      "#hilab-sess .hl-line span{font-size:.68rem;font-weight:700;color:#b9a8b4}",
      "#hilab-sess .hl-new{-webkit-appearance:none;appearance:none;border:1px solid rgba(255,255,255,.16);",
      "background:rgba(255,255,255,.06);color:#e7dde8;font:inherit;font-size:.7rem;font-weight:800;",
      "padding:.34rem .62rem;border-radius:99px;cursor:pointer;transition:background .15s ease}",
      "#hilab-sess .hl-new:hover{background:rgba(255,255,255,.13)}",
      "#hilab-move{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;",
      "background:rgba(7,5,10,.92);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);",
      "padding:20px;font-family:-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo',Pretendard,",
      "'Malgun Gothic','Noto Sans KR',system-ui,sans-serif;color:#f6f0ea;letter-spacing:-.02em}",
      "#hilab-move .hl-move-card{display:flex;flex-direction:column;align-items:center;gap:.5rem;",
      "max-width:22rem;text-align:center;animation:hilabMoveIn .4s cubic-bezier(.2,.9,.25,1) both}",
      "@keyframes hilabMoveIn{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}",
      "#hilab-move .hl-move-ico{font-size:2.4rem;animation:hilabBob 1s ease-in-out infinite}",
      "@keyframes hilabBob{50%{transform:translateY(-6px)}}",
      "#hilab-move b{font-size:1.05rem;font-weight:900}",
      "#hilab-move span{font-size:.92rem;color:#ff9a58;font-weight:850}",
      "#hilab-move .hl-move-go{margin-top:.4rem;font-size:.8rem;font-weight:800;color:#c9bacd;",
      "text-decoration:underline;padding:.4rem .8rem}"
    ].join("");
    (document.head || document.documentElement).appendChild(css);
  }

  /* --------------------------------------------------------------- 공개 */
  window.HILAB_SESSION = {
    game: GAME,
    games: GAMES,
    root: ROOT,
    tryMode: TRY,
    hostRoom: hostRoom,
    announce: announce,
    newCode: freshHostCode,
    hasCode: function () { return !!storedDay(); },
    currentCode: function () { return storedDay() ? storedDay().code : ""; },
    setReopen: function (fn) { reopenFn = fn; },
    playUrl: playUrl,
    profile: profile,
    inEdit: inEdit,
    code: function () { return CUR; }
  };

  if (TRY) return;
  injectCss();

  if (IS_PLAY) {
    whenReady(function () { playBoot(); });
  } else {
    whenReady(function () {
      setInterval(tickHost, 700);
      tickHost();
    });
  }
})();
