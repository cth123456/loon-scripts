const COOKIE_KEY = "linuxdo.cookie";
// Local compatibility patch of MyUI0/pic/scripts/linuxdo-cookie.js; 2026-12-08.
const SESSION_KEY = "linuxdo.browserContext";
const TOKEN_KEY = "linuxdo.token";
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

try {
  const requestHeaders = typeof $request !== "undefined" && $request && $request.headers
    ? $request.headers
    : {};
  const responseHeaders = typeof $response !== "undefined" && $response && $response.headers
    ? $response.headers
    : {};
  const session = readSession();
  const requestCookie = headerValues(requestHeaders, "cookie").join("; ");
  const userAgent = headerValues(requestHeaders, "user-agent").join(" ")
    || (session && session.userAgent)
    || "";
  let cookie = requestCookie || (session && session.cookie) || "";
  const setCookies = headerValues(responseHeaders, "set-cookie");
  setCookies.forEach((value) => { cookie = mergeSetCookie(cookie, value); });

  const match = cookie.match(/(?:^|;\s*)_t=([^;]+)/);
  // Keep Cookie and User-Agent from the same authenticated browser request.
  if (!match || !match[1] || !userAgent) {
    $done({});
  } else {
    const payload = JSON.stringify({ cookie, userAgent });
    const changed = ($persistentStore.read(SESSION_KEY) || "") !== payload;
    if (!$persistentStore.write(payload, SESSION_KEY)) throw new Error("保存浏览器会话失败");
    $persistentStore.write(cookie, COOKIE_KEY);
    $persistentStore.write(match[1], TOKEN_KEY);

    if (changed) {
      notify("Linux.do", "Safari 会话已保存", "Cookie 与浏览器标识已配对保存；后续保活会自动续期，无需每天打开网页。");
    }
    $done({});
  }
} catch (error) {
  notify("Linux.do", "Cookie 抓取失败", String(error));
  $done({});
}
