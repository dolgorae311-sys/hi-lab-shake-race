/* ============================================================================
   HI lab 흔들흔들 레이스 · config.js
   ----------------------------------------------------------------------------
   이 파일 하나에 (1) Firebase 주소 설정값, (2) 두 화면(index.html / play.html)이
   함께 쓰는 통신·도우미 함수가 들어 있습니다.

   ▶ 가장 쉬운 방법
     1) 아래 databaseURL 에 Realtime Database 주소를 붙여넣고 저장합니다.
        예) "https://hi-lab-race-default-rtdb.asia-southeast1.firebasedatabase.app"
     2) 그대로 배포하면 끝. (진행 화면 설정 창에서 붙여넣어도 똑같이 동작합니다.)

   ▶ 주소를 비워 두어도 괜찮습니다.
     - '데모로 먼저 해보기' 는 Firebase 없이 바로 동작합니다.
     - 라이브로 열 때 진행 화면의 [Firebase 연결 설정] 창에서 붙여넣으면
       이 브라우저(localStorage)에 저장되고, QR 링크에도 주소가 함께 담겨
       참가자 휴대폰이 자동으로 연결됩니다.
   ========================================================================== */
window.SHAKE_RACE_CONFIG = {
  /* 예: "https://hi-lab-race-default-rtdb.asia-southeast1.firebasedatabase.app" */
  databaseURL: "https://hi-lab-34a5e-default-rtdb.asia-southeast1.firebasedatabase.app",

  /* 방 코드를 고정하고 싶을 때 (비워 두면 매번 새 4자리 코드를 만듭니다) */
  roomCode: "",

  /* 화면에 표시될 이름 */
  title: "HI lab 흔들흔들 레이스",
  brand: "HI lab"
};

/* ==========================================================================
   이 아래는 고칠 필요가 없습니다. (통신 도우미)
   ========================================================================== */
(function () {
  "use strict";

  var CFG = window.SHAKE_RACE_CONFIG || {};
  var LS = {
    db: "shakerace.dbUrl",
    sound: "shakerace.sound",
    room: "shakerace.room",
    nick: "shakerace.nick",
    team: "shakerace.team",
    settings: "shakerace.settings",
    pid: "shakerace.pid."
  };

  var ls = {
    get: function (k, d) {
      try {
        var v = window.localStorage.getItem(k);
        return v === null || v === undefined ? (d === undefined ? null : d) : v;
      } catch (e) {
        return d === undefined ? null : d;
      }
    },
    set: function (k, v) {
      try { window.localStorage.setItem(k, String(v)); } catch (e) {}
    },
    del: function (k) {
      try { window.localStorage.removeItem(k); } catch (e) {}
    },
    json: function (k, d) {
      var raw = ls.get(k, null);
      if (!raw) return d;
      try { return JSON.parse(raw); } catch (e) { return d; }
    },
    setJson: function (k, v) {
      try { ls.set(k, JSON.stringify(v)); } catch (e) {}
    }
  };

  /* --- Firebase 주소 정리 -------------------------------------------------
     붙여넣는 형태가 제각각이어도 받아 줍니다.
       https://xxx.firebaseio.com
       https://xxx-default-rtdb.asia-southeast1.firebasedatabase.app/
       https://xxx.firebaseio.com/rooms.json?auth=...
       { "apiKey": "...", "databaseURL": "https://xxx..." }   (firebaseConfig 전체)
     → "https://xxx..." (끝 슬래시 / .json 제거)
  ------------------------------------------------------------------------ */
  function extractDbUrl(raw) {
    if (!raw) return "";
    var s = String(raw).trim();
    if (!s) return "";

    // firebaseConfig 전체를 붙여넣은 경우
    if (s.charAt(0) === "{") {
      try {
        var o = JSON.parse(s);
        if (o && o.databaseURL) return extractDbUrl(o.databaseURL);
      } catch (e) {}
      var m = s.match(/"databaseURL"\s*:\s*"([^"]+)"/);
      if (m) return extractDbUrl(m[1]);
    }
    // databaseURL: "..." 한 줄만 붙여넣은 경우
    var m2 = s.match(/databaseURL\s*[:=]\s*['"]?([^'"\s,}]+)/i);
    if (m2) return extractDbUrl(m2[1]);

    s = s.replace(/^["'<\s]+|["'>\s]+$/g, "");
    if (!/^https?:\/\//i.test(s)) {
      // 프로젝트 id 만 넣은 경우도 구제
      if (/^[a-z0-9-]+$/i.test(s) && s.length > 3) {
        return "https://" + s + "-default-rtdb.firebaseio.com";
      }
      return "";
    }
    s = s.replace(/\/+$/, "");
    s = s.replace(/\.json$/i, "");
    s = s.replace(/\?.*$/, "");
    return s;
  }

  function getDbUrl() {
    var q = new URLSearchParams(window.location.search).get("db");
    if (q) {
      var fromQuery = extractDbUrl(q);
      if (fromQuery) {
        ls.set(LS.db, fromQuery);   // QR 로 들어온 휴대폰은 주소를 기억합니다
        return fromQuery;
      }
    }
    var saved = extractDbUrl(ls.get(LS.db, ""));
    if (saved) return saved;
    return extractDbUrl(CFG.databaseURL || "");
  }

  function dbSource() {
    var q = new URLSearchParams(window.location.search).get("db");
    if (q && extractDbUrl(q)) return "link";
    if (extractDbUrl(ls.get(LS.db, ""))) return "saved";
    if (extractDbUrl(CFG.databaseURL || "")) return "config";
    return "";
  }

  function setDbUrl(raw) {
    var url = extractDbUrl(raw);
    if (url) ls.set(LS.db, url);
    else ls.del(LS.db);
    return url;
  }

  /* --- REST 통신 ---------------------------------------------------------- */
  function apiUrl(path) {
    var base = getDbUrl();
    if (!base) return "";
    return base + "/" + String(path).replace(/^\/+/, "") + ".json";
  }

  function DbError(msg, kind, status) {
    this.name = "DbError";
    this.message = msg;
    this.kind = kind || "unknown";
    this.status = status || 0;
  }
  DbError.prototype = Object.create(Error.prototype);

  function friendly(status, body) {
    var txt = "";
    try { txt = typeof body === "string" ? body : JSON.stringify(body || ""); } catch (e) {}
    if (status === 401 || status === 403 || /permission\|Permission denied/.test(txt)) {
      return new DbError(
        "Firebase 권한이 막혀 있어요. Realtime Database 의 [규칙]에 아래를 붙여넣어 주세요.\n" +
        '{ "rules": { "rooms": { "$room": { ".read": true, ".write": true } } } }',
        "permission", status);
    }
    if (status === 404) return new DbError("주소가 맞지 않아요. Realtime Database 주소(…firebasedatabase.app)인지 확인해 주세요.", "notfound", status);
    if (status === 413) return new DbError("보낸 데이터가 너무 커요.", "payload", status);
    if (status >= 500) return new DbError("Firebase 쪽에 일시적인 문제가 있어요. 잠시 뒤 다시 시도해 주세요.", "server", status);
    return new DbError("Firebase 요청이 실패했어요 (오류 " + status + ")", "http", status);
  }

  function request(method, path, data, opt) {
    opt = opt || {};
    var url = apiUrl(path);
    if (!url) {
      return Promise.reject(new DbError("Firebase 주소가 설정되지 않았어요.", "nodb", 0));
    }
    if (method === "GET" || method === "PUT" || method === "PATCH" || method === "DELETE") {
      if (method !== "GET") url += "?print=silent";
    }
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = 0;
    if (ctrl) {
      timer = setTimeout(function () { ctrl.abort(); }, opt.timeout || 12000);
    }
    var init = {
      method: method,
      cache: "no-store",
      headers: { "Content-Type": "application/json" }
    };
    if (ctrl) init.signal = ctrl.signal;
    if (data !== undefined && method !== "GET" && method !== "DELETE") {
      init.body = JSON.stringify(data);
    }
    return fetch(url, init).then(function (res) {
      if (timer) clearTimeout(timer);
      return res.text().then(function (t) {
        if (!res.ok) throw friendly(res.status, t);
        if (!t) return null;
        try { return JSON.parse(t); } catch (e) { return null; }
      });
    }).catch(function (err) {
      if (timer) clearTimeout(timer);
      if (err && err.kind) throw err;
      if (err && err.name === "AbortError") {
        throw new DbError("서버 응답이 너무 늦어요. 인터넷 연결을 확인해 주세요.", "timeout", 0);
      }
      throw new DbError("Firebase 에 연결하지 못했어요. 주소와 인터넷 연결을 확인해 주세요.", "network", 0);
    });
  }

  /* --- 작은 도우미들 ------------------------------------------------------ */
  var CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 헷갈리는 I·O·0·1 제외

  function roomCode(n) {
    n = n || 4;
    var out = "";
    try {
      var buf = new Uint32Array(n);
      (window.crypto || window.msCrypto).getRandomValues(buf);
      for (var i = 0; i < n; i++) out += CODE_CHARS.charAt(buf[i] % CODE_CHARS.length);
    } catch (e) {
      for (var j = 0; j < n; j++) out += CODE_CHARS.charAt(Math.floor(Math.random() * CODE_CHARS.length));
    }
    return out;
  }

  function uid(len) {
    len = len || 10;
    var s = "";
    var chars = "abcdefghijklmnopqrstuvwxyz0123456789";
    for (var i = 0; i < len; i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
    return s + Date.now().toString(36).slice(-4);
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  function fmtNum(n) {
    n = Math.round(Number(n) || 0);
    return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  /* 팀 이름 프리셋 */
  var PRESETS = {
    jo: ["1조", "2조", "3조", "4조", "5조", "6조", "7조", "8조"],
    disc: ["D 형", "I 형", "S 형", "C 형"],
    color: ["레드", "블루", "그린", "옐로", "퍼플", "오렌지", "스카이", "핑크"]
  };

  window.SR = {
    cfg: CFG,
    ls: ls,
    LS: LS,
    extractDbUrl: extractDbUrl,
    getDbUrl: getDbUrl,
    dbSource: dbSource,
    setDbUrl: setDbUrl,
    apiUrl: apiUrl,
    request: request,
    dbGet: function (path, opt) { return request("GET", path, undefined, opt); },
    dbPut: function (path, data, opt) { return request("PUT", path, data, opt); },
    dbPatch: function (path, data, opt) { return request("PATCH", path, data, opt); },
    dbDelete: function (path, opt) { return request("DELETE", undefined, undefined, opt); },
    roomPath: function (room, sub) { return "rooms/" + room + (sub ? "/" + sub : ""); },
    roomCode: roomCode,
    uid: uid,
    esc: esc,
    clamp: clamp,
    lerp: lerp,
    fmtNum: fmtNum,
    PRESETS: PRESETS,
    DbError: DbError,
    errorText: function (err) {
      if (!err) return "알 수 없는 오류";
      if (err.kind === "nodb") {
        return "Firebase 주소가 아직 없어요. [Firebase 연결 설정]에서 Realtime Database 주소를 넣어 주세요.";
      }
      return err.message || String(err);
    },
    hasDb: function () { return !!getDbUrl(); }
  };
})();
