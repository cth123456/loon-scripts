/**
 * 星驰API（xingchiapi.com）每日签到 — Loon 原生脚本（不含任何凭证）
 *
 * 接口（sub2api 二开站，2026-12-24 核实）：
 *   GET  /api/v1/user/checkin?timezone=Asia/Shanghai  查询签到状态
 *   POST /api/v1/user/checkin                         执行签到，返回 amount
 *   POST /api/v1/auth/refresh  {refresh_token}        换 access_token（轮换 refresh_token）
 *   GET  /api/v1/auth/me                              账户信息（balance 为额度余额）
 *
 * 鉴权是 Authorization: Bearer <access_token>，不是 Cookie。站点登录有
 * Turnstile，脚本不做账号密码登录，靠配对拿登录态：
 *   1. Safari 无痕窗口用邮箱密码登录一次，插件抓登录响应里的 refresh_token
 *      保存到 Loon 本地，之后每天自动刷新 + 签到，轮换的新令牌自动回存；
 *   2. 用 Linux.do 登录的，打开 dashboard 时插件会抓请求头里的短期
 *      access_token，浏览器刷新令牌时也会抓到 refresh_token 补上长期配对；
 *   3. 实在配对不上，可在插件里手动填 refresh_token（浏览器 localStorage
 *      的 refresh_token）。
 * 令牌只保存在 Loon 本地，只发送到 xingchiapi.com，不写入仓库和日志。
 */

const SITE = "https://xingchiapi.com";
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const SESSION_KEY = "xingchi.daily.session";
const LOCK_KEY = "xingchi.daily.lock";
const NOTICE_KEY = "xingchi.daily.notice";
const FIELD_NODE = "指定节点或策略组[可留空]";
const FIELD_REFRESH = "refresh_token[可留空，配对失败时填]";
// 插件结构统一为两个脚本：一个负责抓登录态，一个负责定时运行。
// 运行脚本不另设手动入口，需要手动时点进定时脚本右上角运行，
// 靠 cron 表达式判断这次是定时触发还是手动运行。
const ARGUMENT = typeof $argument !== "undefined" ? $argument : null;
const PARAMS = ARGUMENT && typeof ARGUMENT === "object" ? ARGUMENT : {};
const NOTIFY = PARAMS.notify !== false;

function isScheduledRun() {
  const fields = String(PARAMS.cronExpression || "").trim().split(/\s+/);
  if (fields.length !== 5) return false;
  const now = new Date();
  function matches(field, value) {
    return field.split(",").some((part) => {
      if (part === "*") return true;
      const step = part.match(/^\*\/(\d+)$/);
      if (step) return value % Number(step[1]) === 0;
      const range = part.match(/^(\d+)-(\d+)$/);
      if (range) return value >= Number(range[1]) && value <= Number(range[2]);
      return Number(part) === value;
    });
  }
  return matches(fields[0], now.getMinutes()) && matches(fields[1], now.getHours());
}

const MANUAL = !isScheduledRun();
let lockKey = "";

function read(key) {
  try {
    return ($persistentStore.read(key) || "").trim();
  } catch (e) {
    return "";
  }
}

function save(key, value) {
  if (!$persistentStore.write(value, key)) throw new Error("无法写入 Loon 本地存储");
}

function json(raw) {
  try {
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

function chinaDay() {
  return new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function report(message, notify) {
  console.log("[星驰API 签到] " + message);
  if (notify && NOTIFY) {
    try {
      $notification.post("星驰API 每日签到", "", message, SITE + "/dashboard");
    } catch (e) {}
  }
}

function validToken(value) {
  return typeof value === "string" && value.length > 20 && /^\S+$/.test(value);
}

function loadSession() {
  const session = json(read(SESSION_KEY));
  return session && typeof session === "object" ? session : {};
}

function storeSession(patch) {
  const next = Object.assign({}, loadSession(), patch);
  save(SESSION_KEY, JSON.stringify(next));
  return next;
}

// ---------------- 配对抓取 ----------------

function captureLoginResponse() {
  try {
    if (!$request || $request.method !== "POST" ||
        !/^https:\/\/xingchiapi\.com\/api\/v1\/auth\/(login|login\/2fa|refresh)$/.test($request.url) ||
        !$response || $response.status !== 200) return;
    const result = json($response.body);
    const data = result && result.data;
    if (!result || result.code !== 0 || !data ||
        !validToken(data.access_token) || !validToken(data.refresh_token)) return;
    const before = loadSession();
    storeSession({
      refreshToken: data.refresh_token,
      accessToken: data.access_token,
      expiresAt: Date.now() + (Number(data.expires_in) || 0) * 1000,
      accessCapturedAt: Date.now()
    });
    if (before.refreshToken !== data.refresh_token) {
      report("已保存网页登录会话，点进「星驰API 每日签到」脚本右上角运行即可签到", true);
    }
  } catch (e) {
    report("保存网页登录会话失败，请检查 Loon 本地存储", true);
  } finally {
    $done({});
  }
}

function captureAccessToken() {
  try {
    const headers = ($request && $request.headers) || {};
    let authorization = "";
    Object.keys(headers).forEach((key) => {
      if (key.toLowerCase() === "authorization") authorization = String(headers[key] || "");
    });
    const match = authorization.match(/^Bearer\s+(\S+)$/i);
    if (!match || !validToken(match[1])) return;
    const before = loadSession();
    if (before.accessToken === match[1]) return;
    storeSession({ accessToken: match[1], accessCapturedAt: Date.now() });
    if (!before.refreshToken && read(NOTICE_KEY) !== chinaDay()) {
      save(NOTICE_KEY, chinaDay());
      report("已抓到短期登录态，今天可以签到；长期自动签到建议在 Safari 无痕窗口用邮箱密码登录一次完成配对", true);
    }
  } catch (e) {
    // 抓取失败不影响正常请求
  } finally {
    $done({});
  }
}

// ---------------- 请求 ----------------

function request(method, path, accessToken, payload) {
  const options = {
    url: SITE + path,
    timeout: 20000,
    "auto-redirect": false,
    "auto-cookie": false,
    headers: {
      Accept: "application/json, text/plain, */*",
      "Accept-Language": "zh-CN,zh;q=0.9",
      "User-Agent": UA,
      Origin: SITE,
      Referer: SITE + "/dashboard"
    }
  };
  const node = String(PARAMS.proxyNode || "").trim() || read(FIELD_NODE);
  if (node) options.node = node;
  if (accessToken) options.headers.Authorization = "Bearer " + accessToken;
  if (payload) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(payload);
  }
  return new Promise((resolve, reject) => {
    try {
      $httpClient[method](options, (error, response, raw) => {
        if (error || !response || !Number.isInteger(response.status)) {
          return reject(new Error("连接星驰API失败" + (error ? "：" + error : "")));
        }
        resolve({ status: response.status, data: json(raw), raw: String(raw || "") });
      });
    } catch (e) {
      reject(new Error("连接星驰API失败：" + e));
    }
  });
}

function isUnauthorized(response) {
  return response.status === 401 ||
    (response.data && response.data.code === "UNAUTHORIZED");
}

async function refreshWith(refreshToken) {
  const response = await request("post", "/api/v1/auth/refresh", "", {
    refresh_token: refreshToken
  });
  const data = response.data && response.data.data;
  if (!response.data || response.data.code !== 0 || !data || !validToken(data.access_token)) {
    const message = (response.data && (response.data.message || response.data.code)) ||
      ("HTTP " + response.status);
    const error = new Error("刷新登录态失败：" + message);
    error.isAuth = isUnauthorized(response) || response.status === 400;
    throw error;
  }
  storeSession({
    refreshToken: validToken(data.refresh_token) ? data.refresh_token : refreshToken,
    accessToken: data.access_token,
    expiresAt: Date.now() + (Number(data.expires_in) || 0) * 1000,
    accessCapturedAt: Date.now()
  });
  return data.access_token;
}

async function obtainAccessToken() {
  const session = loadSession();
  const manualRefresh = String(PARAMS.refreshToken || "").trim() || read(FIELD_REFRESH);
  const candidates = [];
  if (validToken(session.refreshToken)) candidates.push(session.refreshToken);
  if (validToken(manualRefresh) && manualRefresh !== session.refreshToken) {
    candidates.push(manualRefresh);
  }
  let lastError = null;
  for (const refreshToken of candidates) {
    try {
      return await refreshWith(refreshToken);
    } catch (e) {
      lastError = e;
      if (!e.isAuth) break;
    }
  }
  // 刷新走不通时，退回抓到的短期 access_token（20 小时内抓的才试）
  if (validToken(session.accessToken) &&
      Date.now() - (Number(session.accessCapturedAt) || 0) < 20 * 60 * 60 * 1000) {
    return session.accessToken;
  }
  if (lastError) throw lastError;
  throw new Error("还没配对：请保持 Loon 运行，在 Safari 无痕窗口用邮箱密码登录星驰API一次，或在插件里填 refresh_token");
}

function quotaText(value) {
  const number = Number(value);
  return Number.isFinite(number) ? String(Math.round(number * 100) / 100) + " 额度" : "未知额度";
}

async function fetchBalance(accessToken) {
  try {
    const response = await request("get", "/api/v1/auth/me", accessToken);
    if (response.data && response.data.code === 0 && response.data.data &&
        response.data.data.balance !== undefined) {
      return quotaText(response.data.data.balance);
    }
  } catch (e) {}
  return "";
}

async function run() {
  const day = chinaDay();
  if (!MANUAL && loadSession().claimedDay === day) {
    return report("今日已签到，定时检查跳过", false);
  }

  const now = Date.now();
  const previous = read(LOCK_KEY);
  if (Number(previous.split(":")[0]) > now) return report("已有一次签到正在运行", MANUAL);
  lockKey = now + 90000 + ":" + Math.random();
  save(LOCK_KEY, lockKey);
  if (read(LOCK_KEY) !== lockKey) return report("另一次签到已开始，本次跳过", MANUAL);

  let accessToken = await obtainAccessToken();
  let statusResponse = await request(
    "get", "/api/v1/user/checkin?timezone=Asia%2FShanghai", accessToken);
  if (isUnauthorized(statusResponse) && validToken(loadSession().refreshToken)) {
    accessToken = await refreshWith(loadSession().refreshToken);
    statusResponse = await request(
      "get", "/api/v1/user/checkin?timezone=Asia%2FShanghai", accessToken);
  }
  if (isUnauthorized(statusResponse)) {
    throw new Error("登录态已失效：请在 Safari 无痕窗口重新登录星驰API一次完成配对");
  }
  if (!statusResponse.data || statusResponse.data.code !== 0 || !statusResponse.data.data) {
    const message = (statusResponse.data &&
      (statusResponse.data.message || statusResponse.data.code)) ||
      ("HTTP " + statusResponse.status);
    throw new Error("查询签到状态失败：" + message);
  }

  const status = statusResponse.data.data;
  if (status.enabled !== true) {
    return report("站方签到功能未开启（enabled=false）", true);
  }
  if (status.claimed_today === true) {
    storeSession({ claimedDay: day });
    const balance = await fetchBalance(accessToken);
    return report("今日已签到" +
      (status.amount !== undefined && status.amount !== null
        ? "，今日奖励 " + quotaText(status.amount) : "") +
      (balance ? "，当前余额 " + balance : ""), true);
  }

  const claimResponse = await request("post", "/api/v1/user/checkin", accessToken, {
    timezone: "Asia/Shanghai"
  });
  const claim = claimResponse.data;
  if (claim && claim.code === 0 && claim.data) {
    storeSession({ claimedDay: day });
    const balance = await fetchBalance(accessToken);
    return report("签到成功，获得 " + quotaText(claim.data.amount) +
      (balance ? "，当前余额 " + balance : ""), true);
  }
  if (claim && (claim.code === "CHECKIN_ALREADY_CLAIMED" ||
      /already|已签到|重复/i.test(String(claim.message || "")))) {
    storeSession({ claimedDay: day });
    return report("今日已签到", true);
  }
  if (isUnauthorized(claimResponse)) {
    throw new Error("登录态已失效：请在 Safari 无痕窗口重新登录星驰API一次完成配对");
  }
  const message = (claim && (claim.message || claim.code)) || ("HTTP " + claimResponse.status);
  throw new Error("签到失败：" + message);
}

if (ARGUMENT === "capture") {
  // 抓取脚本一个入口两件事：登录/刷新响应里抓 refresh_token，
  // 普通接口请求头里抓短期 access_token。
  if (/\/api\/v1\/auth\/(login|login\/2fa|refresh)$/.test(($request && $request.url) || "")) {
    captureLoginResponse();
  } else {
    captureAccessToken();
  }
} else {
  run()
    .catch((e) => report(String(e && e.message ? e.message : e), true))
    .then(() => $done());
}
