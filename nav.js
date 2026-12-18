/* ============================================================================
   HI lab 레크레이션 게임 20종 · 공용 게임 전환 바 (nav.js)
   ----------------------------------------------------------------------------
   사용법
     <script src="nav.js"></script>                     → 아래쪽 작은 독(dock) 형태
     <script src="../nav.js" data-style="bar"></script>  → 위쪽 2줄 컴팩트 바 형태

   진행자(노트북) 화면에만 넣습니다. 참가자 휴대폰 화면에는 넣지 않습니다.
   · 20종이 1280×720 · 1366×768 에서 가로 스크롤·잘림 없이 모두 보이도록
     위쪽 바는 '10칸 × 2줄' 컴팩트 배치를 씁니다. (세로 높이 약 40px)
     (마우스를 올리면 전체 이름이 title 로 보입니다)
   · 화면이 더 좁으면 라벨을 숨기고 아이콘만 2줄로 보여 줍니다.
   · 경기가 진행 중(body[data-phase="play"] 등)이면 자동으로 숩니다.
   ========================================================================== */
(function () {
  "use strict";

  var script = document.currentScript;
  var base = "";
  try {
    var src = (script && script.src) || "";
    base = src.replace(/[^\/]*$/, "");           // nav.js 가 있는 폴더 = 사이트 루트
  } catch (e) {}
  if (!base) {
    base = /\/stopwatch\/|\/tug-of-war\/|\/balloon\/|\/territory\/|\/pinata\/|\/dart\/|\/telepathy\/|\/minority\/|\/quiz\/|\/bomb\/|\/rocket-shout\/|\/candles\/|\/tray\/|\/mugunghwa\/|\/dalgona\/|\/nunchi\/|\/synchro\/|\/quiz-derby\/|\/yut\//.test(location.pathname) ? "../" : "";
  }

  var style = (script && script.getAttribute("data-style")) || "dock";
  var path = location.pathname.replace(/index\.html$/, "");

  var items = [
    { key: "race", ico: "🏁", label: "흔들레이스", full: "흔들흔들 레이스", href: base, match: /\/hi-lab-shake-race\/$/ },
    { key: "stop", ico: "⏱️", label: "눈감고10초", full: "눈감고 10초", href: base + "stopwatch/", match: /\/stopwatch\/$/ },
    { key: "tug", ico: "🪢", label: "줄다리기", full: "조별 줄다리기", href: base + "tug-of-war/", match: /\/tug-of-war\/$/ },
    { key: "balloon", ico: "🎈", label: "풍선팡팡", full: "조별 풍선 팡팡", href: base + "balloon/", match: /\/balloon\/$/ },
    { key: "territory", ico: "🎨", label: "땅따먹기", full: "조별 땅따먹기", href: base + "territory/", match: /\/territory\/$/ },
    { key: "pinata", ico: "🎊", label: "박터뜨리기", full: "추억의 박 터뜨리기", href: base + "pinata/", match: /\/pinata\/$/ },
    { key: "dart", ico: "🎯", label: "풍선다트", full: "유원지 풍선 다트", href: base + "dart/", match: /\/dart\/$/ },
    { key: "telepathy", ico: "🧠", label: "텔레파시", full: "이심전심 텔레파시", href: base + "telepathy/", match: /\/telepathy\/$/ },
    { key: "minority", ico: "🤫", label: "마이너리티", full: "마이너리티 눈치 게임", href: base + "minority/", match: /\/minority\/$/ },
    { key: "quiz", ico: "⚡", label: "스피드퀴즈", full: "초성·상식 스피드 퀴즈", href: base + "quiz/", match: /\/quiz\/$/ },
    { key: "bomb", ico: "💣", label: "시한폭탄", full: "시한폭탄 릴레이", href: base + "bomb/", match: /\/bomb\/$/ },
    { key: "rocket-shout", ico: "🚀", label: "로켓발사", full: "함성 로켓 발사 (시즌2)", href: base + "rocket-shout/", match: /\/rocket-shout\/$/ },
    { key: "candles", ico: "🕯️", label: "촛불끄기", full: "후~ 촛불 끄기 (시즌2)", href: base + "candles/", match: /\/candles\/$/ },
    { key: "tray", ico: "🍽️", label: "쟁반배달", full: "쟁반 배달 레이스 (시즌2)", href: base + "tray/", match: /\/tray\/$/ },
    { key: "mugunghwa", ico: "🌺", label: "무궁화", full: "무궁화 꽃이 피었습니다 (시즌2)", href: base + "mugunghwa/", match: /\/mugunghwa\/$/ },
    { key: "dalgona", ico: "🍭", label: "달고나", full: "달고나 뽑기 (시즌2)", href: base + "dalgona/", match: /\/dalgona\/$/ },
    { key: "nunchi", ico: "🫣", label: "눈치게임", full: "디지털 눈치게임 (시즌2)", href: base + "nunchi/", match: /\/nunchi\/$/ },
    { key: "synchro", ico: "⚡", label: "싱크로탭", full: "싱크로 탭 (시즌2)", href: base + "synchro/", match: /\/synchro\/$/ },
    { key: "quiz-derby", ico: "🏇", label: "퀴즈경마", full: "퀴즈 경마 (시즌2)", href: base + "quiz-derby/", match: /\/quiz-derby\/$/ },
    { key: "yut", ico: "🎲", label: "윷놀이", full: "폰 윷놀이 (시즌2)", href: base + "yut/", match: /\/yut\/$/ }
  ];

  var current = "race";
  for (var i = 0; i < items.length; i++) {
    if (items[i].match.test(path)) { current = items[i].key; break; }
  }

  function build() {
    if (document.getElementById("sr-nav")) return;
    var wrap = document.createElement("nav");
    wrap.id = "sr-nav";
    wrap.className = "sr-nav sr-nav-" + style;
    wrap.setAttribute("aria-label", "게임 전환");

    var inner = "";
    for (var j = 0; j < items.length; j++) {
      var it = items[j];
      inner += '<a class="sr-nav-item' + (it.key === current ? " on" : "") + '" href="' + it.href + '"' +
        (it.key === current ? ' aria-current="page"' : "") + ' title="' + it.full + '">' +
        '<span class="sr-nav-ico">' + it.ico + '</span>' +
        '<span class="sr-nav-label">' + it.label + '</span></a>';
    }
    wrap.innerHTML = inner;

    var css = document.createElement("style");
    css.textContent = [
      ".sr-nav{position:fixed;z-index:99990;display:flex;align-items:center;gap:1px;",
      "padding:3px 5px;border-radius:999px;border:1px solid rgba(255,255,255,.09);",
      "background:rgba(13,11,18,.82);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);",
      "box-shadow:0 10px 32px -12px rgba(0,0,0,.9),inset 0 1px 0 rgba(255,255,255,.06);",
      "font-family:-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo',Pretendard,'Malgun Gothic','Noto Sans KR',sans-serif;",
      "letter-spacing:-.03em;user-select:none;",
      "max-width:calc(100vw - 10px);overflow-x:auto;overflow-y:hidden;",
      "scrollbar-width:none;-ms-overflow-style:none;overscroll-behavior-x:contain;flex-wrap:nowrap}",
      ".sr-nav::-webkit-scrollbar{display:none}",
      /* 위쪽 바: 10칸 × 2줄 컴팩트 (높이 약 40px, 1280px 에서 잘림·스크롤 없음) */
      ".sr-nav-bar{top:5px;left:50%;transform:translateX(-50%);display:grid;",
      "grid-template-columns:repeat(10,minmax(0,1fr));gap:1px 2px;width:min(1264px,calc(100vw - 12px));",
      "max-width:none;padding:2px 5px;border-radius:14px;overflow:hidden;flex-wrap:nowrap;align-items:stretch}",
      ".sr-nav-bar .sr-nav-item{display:inline-flex;align-items:center;justify-content:center;gap:.2em;text-decoration:none;",
      "min-width:0;padding:1px 2px;border-radius:999px;font-size:9.5px;font-weight:750;line-height:1.2;color:#b6aac4;",
      "white-space:nowrap;overflow:hidden;transition:background .16s ease,color .16s ease}",
      ".sr-nav-bar .sr-nav-item:hover{background:rgba(255,255,255,.09);color:#f4eee8}",
      ".sr-nav-bar .sr-nav-item.on{background:linear-gradient(180deg,#ff8b45,#f0641c);color:#241005;",
      "font-weight:850;box-shadow:0 3px 10px -4px rgba(255,122,48,.75),inset 0 1px 0 rgba(255,255,255,.42)}",
      ".sr-nav-bar .sr-nav-ico{font-size:10.5px;line-height:1;flex:0 0 auto}",
      ".sr-nav-bar .sr-nav-label{overflow:hidden;text-overflow:ellipsis;min-width:0}",
      /* 아래쪽 독(dock): 아이콘만 한 줄, 마우스 올리면 라벨 */
      ".sr-nav-dock{top:9px;left:50%;transform:translateX(-50%);opacity:.55;transition:opacity .25s ease}",
      ".sr-nav-dock:hover,.sr-nav-dock:focus-within{opacity:1}",
      ".sr-nav-dock .sr-nav-item{display:inline-flex;align-items:center;gap:.22em;text-decoration:none;flex:0 0 auto;",
      "padding:7px 8px;border-radius:999px;font-size:14px;font-weight:750;color:#b6aac4;white-space:nowrap;",
      "transition:background .16s ease,color .16s ease}",
      ".sr-nav-dock .sr-nav-item:hover{background:rgba(255,255,255,.09);color:#f4eee8}",
      ".sr-nav-dock .sr-nav-item.on{background:linear-gradient(180deg,#ff8b45,#f0641c);color:#241005;font-weight:850;",
      "box-shadow:0 4px 14px -4px rgba(255,122,48,.75),inset 0 1px 0 rgba(255,255,255,.42)}",
      ".sr-nav-dock .sr-nav-label{display:none}",
      ".sr-nav-dock:hover .sr-nav-label,.sr-nav-dock:focus-within .sr-nav-label{display:inline;font-size:11.5px}",
      "body[data-phase=countdown] .sr-nav,body[data-phase=racing] .sr-nav,body[data-phase=finishing] .sr-nav,",
      "body[data-phase=match] .sr-nav,body[data-phase=play] .sr-nav,body[data-phase=run] .sr-nav{opacity:0;pointer-events:none}",
      "@media (max-width:1180px){.sr-nav-bar .sr-nav-item{font-size:9px;gap:.12em}",
      ".sr-nav-bar .sr-nav-ico{font-size:10px}}",
      "@media (max-width:1080px){.sr-nav-bar .sr-nav-label{display:none}",
      ".sr-nav-bar .sr-nav-item{padding:2px 1px}.sr-nav-bar .sr-nav-ico{font-size:12px}}"
    ].join("");
    document.head.appendChild(css);
    document.body.appendChild(wrap);
  }

  if (document.body) build();
  else document.addEventListener("DOMContentLoaded", build);
})();
