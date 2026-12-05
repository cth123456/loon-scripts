/**
 * Monta HD 每日签到 — Loon 原生脚本（公开版，不含任何凭证）
 *
 * 站点：https://montahd.com/#/portal
 *
 * 实际接口（来自页面前端 UserPortal / index 模块）：
 *   POST /api/auth/login                     {username,password} -> accessToken
 *   GET  /api/auth/me/checkin?year=Y&month=M  查询签到状态
 *   GET  /api/auth/me/checkin/captcha         获取算术验证码 question/token
 *   POST /api/auth/me/checkin                 {captchaToken,captchaAnswer}
 *
 * 说明：
 * - 网页按钮强制走验证码，但题目是简单算术（如 "4 + 2 = ?"），脚本自动解算。
 * - 登录令牌缓存在 Loon 本地，接口返回 401 时自动重新登录一次。
 * - 默认 DIRECT；如站点要求走节点，可在插件里填「指定节点或策略组」。
 * - 凭据只保存在 Loon 本地，不写入仓库、Vault 或日志。
 */

var BASE = "https://montahd.com";
var SCRIPT_VERSION = "1.0.1";
var UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

var FIELD_USER = "单账号[用户名或邮箱]";
var FIELD_PASS = "单账号[密码]";
var FIELD_HOURS = "签到时间点[可留空]";
var FIELD_NODE = "指定节点或策略组[可留空]";
var TOKEN_KEY = "montahd_token";

// ---------------- 配置与时间 ----------------
function readRawField(key) {
  try {
    if (typeof $persistentStore === "undefined") return "";
    var v = $persistentStore.read(key);
    return v != null ? String(v) : "";
  } catch (e) { return ""; }
}

function readField(key) { return readRawField(key).trim(); }

function writeField(key, value) {
  try { if (typeof $persistentStore !== "undefined") $persistentStore.write(value, key); } catch (e) {}
}

function getArgument() {
  try { return (typeof $argument !== "undefined" && $argument) ? String($argument).trim() : ""; } catch (e) { return ""; }
}

// "9,15,21" / "9-11" / 跨午夜 "22-2"；非法片段忽略；空数组表示不限制小时。
function parseRunHours(raw) {
  var found = [], parts = String(raw == null ? "" : raw).split(",");
  for (var i = 0; i < parts.length; i++) {
    var p = parts[i].trim();
    if (!p) continue;
    var m = p.match(/^(\d{1,2})\s*-\s*(\d{1,2})$/);
    if (m) {
      var a = parseInt(m[1], 10), b = parseInt(m[2], 10);
      if (a > 23 || b > 23) continue;
      if (a <= b) { for (var h = a; h <= b; h++) found.push(h); }
      else {
        for (var h2 = a; h2 <= 23; h2++) found.push(h2);
        for (var h3 = 0; h3 <= b; h3++) found.push(h3);
      }
      continue;
    }
    if (/^\d{1,2}$/.test(p)) {
      var v = parseInt(p, 10);
      if (v >= 0 && v <= 23) found.push(v);
    }
  }
  var out = [];
  for (var j = 0; j < found.length; j++) if (out.indexOf(found[j]) < 0) out.push(found[j]);
  return out;
}

// 自动解算术验证码：4 + 2 = ? / 9-3 / 6×7 / 8÷2
function solveCaptcha(question) {
  var s = String(question == null ? "" : question)
    .replace(/[？?]/g, "")
    .replace(/[×✕⋅]/g, "*")
    .replace(/[÷]/g, "/")
    .replace(/[＋]/g, "+")
    .replace(/[－—–]/g, "-")
    .replace(/[=＝]/g, "");
  var m = s.match(/(-?\d+(?:\.\d+)?)\s*([+\-*/])\s*(-?\d+(?:\.\d+)?)/);
  if (!m) return "";
  var a = parseFloat(m[1]), b = parseFloat(m[3]), op = m[2], v;
  if (op === "+") v = a + b;
  else if (op === "-") v = a - b;
  else if (op === "*") v = a * b;
  else if (op === "/") { if (b === 0) return ""; v = a / b; }
  else return "";
  if (!isFinite(v)) return "";
  return String(Math.round(v * 1000) / 1000);
}

// ---------------- HTTP ----------------
function http(method, path, body, token, cb) {
  var opt = {
    url: BASE + path,
    timeout: 20000,
    "auto-cookie": false,
    headers: {
      "Origin": BASE,
      "Referer": BASE + "/#/portal",
      "User-Agent": UA,
      "Accept": "application/json, text/plain, */*"
    }
  };
  var node = readField(FIELD_NODE) || "DIRECT";
  opt.node = node;
  if (token) opt.headers["X-Admin-Token"] = token;
  if (body != null) {
    opt.body = JSON.stringify(body);
    opt.headers["Content-Type"] = "application/json";
  }
  var fn = method === "GET" ? $httpClient.get : $httpClient.post;
  fn(opt, function (err, resp, data) {
    if (err) return cb(err);
    cb(null, { status: (resp && resp.status) || 0, body: data != null ? data : ((resp && resp.body) || "") });
  });
}

function parse(str) { try { return JSON.parse(str); } catch (e) { return null; } }
function log(msg) { console.log("[MontaHD] " + msg); }

function finish(title, subtitle, body, silent) {
  log(title + (subtitle ? " | " + subtitle : "") + (body ? " | " + body : ""));
  if (!silent) {
    try { $notification.post("MontaHD 签到 · " + title, subtitle || "", body || ""); } catch (e) {}
  }
  $done();
}

// ---------------- 登录 ----------------
function login(cb) {
  var user = readField(FIELD_USER), pass = readRawField(FIELD_PASS);
  if (!user || !pass.trim()) return cb("未配置账号：请在插件里填写「单账号[用户名或邮箱]」和「单账号[密码]」");
  http("POST", "/api/auth/login", { username: user, password: pass }, null, function (err, resp) {
    if (err) return cb("登录请求失败：" + err);
    var out = parse(resp.body);
    if (out && out.pendingApproval) return cb("账号需要登录审批，请先在网页完成一次登录后再试");
    if (out && out.mfaRequired) return cb("账号需要二次验证，请先在网页完成验证后再试");
    if (out && out.accessToken) {
      writeField(TOKEN_KEY, out.accessToken);
      log("登录成功，已缓存令牌");
      return cb(null, out.accessToken);
    }
    var message = out && out.message || ("HTTP " + resp.status);
    if (/username or password is invalid/i.test(message)) {
      return cb("MontaHD 拒绝了插件中填写的账号/密码。请确认这里填的是 MontaHD 新站账号，而不是旧 EOOS 凭据；密码现已按原样发送，首尾空格会保留。不要把密码发到聊天里。");
    }
    cb("登录失败：" + message);
  });
}

// ---------------- 签到 ----------------
function currentCheckinPath() {
  var d = new Date();
  return "/api/auth/me/checkin?year=" + d.getFullYear() + "&month=" + (d.getMonth() + 1);
}

function solveCap(token, cb) {
  http("GET", "/api/auth/me/checkin/captcha", null, token, function (err, resp) {
    if (err) return cb("验证码请求失败：" + err);
    var data = parse(resp.body);
    if (!data || !data.token || !data.question) return cb("验证码返回异常：" + resp.body);
    var answer = solveCaptcha(data.question);
    log("验证码题目：" + data.question + " → 自动解答 " + answer);
    if (!answer) return cb("无法自动解答验证码题目：" + data.question);
    cb(null, { token: data.token, answer: answer });
  });
}

function run(token, retried, cb) {
  http("GET", currentCheckinPath(), null, token, function (err, resp) {
    if (err) return cb("查询失败：" + err);
    if (resp.status === 401) {
      if (retried) return cb("登录已失效，且自动重新登录失败");
      log("令牌失效，自动重新登录");
      return login(function (lerr, fresh) {
        if (lerr) return cb(lerr);
        run(fresh, true, cb);
      });
    }
    var st = parse(resp.body);
    if (!st || typeof st.checkedInToday !== "boolean") return cb("状态返回异常：" + resp.body);
    if (st.enabled === false) return cb(null, "签到未开启", "站点当前未启用签到功能");
    if (st.checkedInToday) {
      return cb(null, "今日已签到", "本次获得 " + (st.todayReward || 0) + " 积分");
    }

    solveCap(token, function (capErr, cap) {
      if (capErr) return cb(capErr);
      http("POST", "/api/auth/me/checkin", {
        captchaToken: cap.token,
        captchaAnswer: cap.answer
      }, token, function (e2, r2) {
        if (e2) return cb("签到请求失败：" + e2);
        var out = parse(r2.body);
        if (out && out.checkedIn) {
          return cb(null, "签到成功", "获得 " + (out.reward || st.todayReward || 0) + " 积分");
        }
        if (r2.status === 400 && out && out.message && /已签|already/i.test(out.message)) {
          return cb(null, "今日已签到", out.message);
        }
        cb("签到失败：HTTP " + r2.status + " " + ((out && out.message) || r2.body));
      });
    });
  });
}

// ---------------- 入口 ----------------
(function main() {
  log("启动 v" + SCRIPT_VERSION);

  var manual = getArgument() === "manual";
  var hours = parseRunHours(readField(FIELD_HOURS));
  if (!manual && hours.length) {
    var hour = new Date().getHours();
    if (hours.indexOf(hour) < 0) {
      return finish("跳过", "当前 " + hour + " 点不在签到时间点 " + hours.join(","), "", true);
    }
  }
  log(manual ? "手动入口：绕过小时过滤" : "定时入口：小时过滤 " + (hours.length ? hours.join(",") : "未设置（每小时）"));

  var cached = readField(TOKEN_KEY);
  function start(token) {
    run(token, false, function (err, title, detail) {
      if (err) return finish("执行失败", err, "");
      finish(title, detail, "");
    });
  }
  if (cached) return start(cached);
  login(function (err, token) {
    if (err) return finish("未就绪", err, "");
    start(token);
  });
})();
