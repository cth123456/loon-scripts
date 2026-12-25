const COOKIE_KEY = "linuxdo.cookie";
// Local compatibility patch of MyUI0/pic/scripts/linuxdo-cookie.js; 2026-12-25.
const SESSION_KEY = "linuxdo.browserContext";
const TOKEN_KEY = "linuxdo.token";
const PAIR_KEY = "linuxdo.needsPair";
const args = typeof $argument === "object" && $argument ? $argument : {};
const notifyEnabled = String(args.captureNotify === undefined ? "true" : args.captureNotify).toLowerCase() !== "false";

function notify(title, subtitle, body) {
  if (notifyEnabled) $notification.post(title, subtitle || "", body || "");
}

function headerValues(headers, target) {
  if (!headers) return [];
  const values = [];
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() !== target) continue;
    const value = headers[key];
    if (Array.isArray(value)) {
      value.forEach((item) => values.push(String(item || "")));
    } else if (value !== undefined && value !== null) {
      values.push(String(value));
    }
  }
  return values;
}

function setCookie(cookie, name, value) {
  const parts = String(cookie || "").split(";").map((part) => part.trim()).filter(Boolean);
  const result = [];
  let replaced = false;
  for (const part of parts) {
    const index = part.indexOf("=");
    const key = index >= 0 ? part.slice(0, index).trim() : part;
    if (key === name) {
      if (value !== null && !replaced) result.push(`${name}=${value}`);
      replaced = true;
    } else {
      result.push(part);
    }
  }
  if (value !== null && !replaced) result.push(`${name}=${value}`);
  return result.join("; ");
}

function mergeSetCookie(cookie, headerValue) {
  let merged = cookie || "";
  for (const raw of String(headerValue || "").split(/\r?\n/)) {
    const segments = raw.split(/,\s*(?=[!#$%&'*+\-.^_`|~0-9A-Za-z]+=)/);
    for (const segment of segments) {
      const first = segment.split(";")[0].trim();
      const index = first.indexOf("=");
      if (index <= 0) continue;
      const name = first.slice(0, index).trim();
      const value = first.slice(index + 1).trim();
      if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(name)) continue;
      const expired = /(?:^|;)\s*max-age\s*=\s*0(?:$|;)/i.test(segment)
        || /(?:^|;)\s*expires\s*=\s*thu,\s*01\s+jan\s+1970/i.test(segment);
      merged = setCookie(merged, name, expired ? null : value);
    }
  }
  return merged;
}

function readSession() {
  try {
    const session = JSON.parse($persistentStore.read(SESSION_KEY) || "null");
    return session && typeof session === "object" ? session : null;
  } catch (_) {
    return null;
  }
}

function tokenOf(cookie) {
  const match = String(cookie || "").match(/(?:^|;\s*)_t=([^;]+)/);
  return match && match[1] ? match[1] : "";
}

// Discourse 登录接口是 POST /session（含 2FA 等子路径）；普通浏览请求不是登录。
function isLoginRequest(request) {
  const method = String((request && request.method) || "GET").toUpperCase();
  if (method !== "POST") return false;
  const url = String((request && request.url) || "");
  const match = url.match(/^https?:\/\/[^/]+(\/[^?#]*)/i);
  const path = match ? match[1] : "/";
  return path === "/session" || path.indexOf("/session/") === 0;
}

try {
  const requestHeaders = typeof $request !== "undefined" && $request && $request.headers
    ? $request.headers
    : {};
  const responseHeaders = typeof $response !== "undefined" && $response && $response.headers
    ? $response.headers
    : {};
  const session = readSession();
  const storedToken = tokenOf(session && session.cookie);
  const requestCookie = headerValues(requestHeaders, "cookie").join("; ");
  const userAgent = headerValues(requestHeaders, "user-agent").join(" ")
    || (session && session.userAgent)
    || "";
  const hasRequest = typeof $request !== "undefined" && $request;
  // 重新登录时以本次登录请求的 Cookie 为基准，避免把旧会话的 Cookie 混进新会话。
  let cookie = hasRequest ? requestCookie : ((session && session.cookie) || "");
  const setCookies = headerValues(responseHeaders, "set-cookie");
  setCookies.forEach((value) => { cookie = mergeSetCookie(cookie, value); });

  const requestToken = tokenOf(requestCookie);
  const finalToken = tokenOf(cookie);
  const loginPost = isLoginRequest(typeof $request !== "undefined" ? $request : null);
  const needsPair = String($persistentStore.read(PAIR_KEY) || "") === "true";
  const fromDedicatedSession = !!storedToken && requestToken === storedToken;
  // 首次配对或重新登录时接收新会话；已有专用会话后只接受该会话自己的请求，
  // 避免主 Safari 的普通浏览把脚本已经轮换的新令牌覆盖回旧令牌。
  const accept = !storedToken
    || fromDedicatedSession
    || (loginPost && !!finalToken && finalToken !== requestToken)
    || (needsPair && !!requestToken);

  // Keep Cookie and User-Agent from the same authenticated browser request.
  if (!finalToken || !userAgent || !accept) {
    $done({});
  } else {
    const payload = JSON.stringify({ cookie, userAgent });
    const changed = ($persistentStore.read(SESSION_KEY) || "") !== payload;
    if (!$persistentStore.write(payload, SESSION_KEY)) throw new Error("保存浏览器会话失败");
    $persistentStore.write(cookie, COOKIE_KEY);
    $persistentStore.write(finalToken, TOKEN_KEY);
    $persistentStore.write("false", PAIR_KEY);

    if (changed) {
      notify(
        "Linux.do",
        fromDedicatedSession ? "专用会话已更新" : "专用会话已保存",
        "后续由定时保活自动续期；主 Safari 可继续使用自己的登录。"
      );
    }
    $done({});
  }
} catch (error) {
  notify("Linux.do", "专用会话抓取失败", String(error));
  $done({});
}
