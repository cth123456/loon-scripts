const COOKIE_KEY = "linuxdo.cookie";
// Local compatibility patch of MyUI0/pic/scripts/linuxdo-cookie.js; 2026-12-08.
const SESSION_KEY = "linuxdo.browserContext";
const args = typeof $argument === "object" && $argument ? $argument : {};
const notifyEnabled = String(args.captureNotify === undefined ? "true" : args.captureNotify).toLowerCase() !== "false";

function notify(title, subtitle, body) {
  if (notifyEnabled) $notification.post(title, subtitle || "", body || "");
}

function getHeader(headers, name) {
  if (!headers) return "";
  const target = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === target) return headers[key];
  }
  return "";
}

try {
  const cookie = getHeader($request.headers, "Cookie");
  const userAgent = getHeader($request.headers, "User-Agent");
  const match = cookie.match(/(?:^|;\s*)_t=([^;]+)/);
  // Keep Cookie and User-Agent from the same authenticated browser request.
  if (!match || !userAgent) {
    $done({});
  } else {
    const session = JSON.stringify({ cookie, userAgent });
    const changed = ($persistentStore.read(SESSION_KEY) || "") !== session;
    if (!$persistentStore.write(session, SESSION_KEY)) throw new Error("保存浏览器会话失败");
    $persistentStore.write(cookie, COOKIE_KEY);

    $persistentStore.write(match[1], "linuxdo.token");

    if (changed) {
      notify("Linux.do", "Safari 会话已保存", "Cookie 与浏览器标识已配对保存。请运行“Linux.do 手动保活（兼容版）”测试。");
    }
    $done({});
  }
} catch (error) {
  notify("Linux.do", "Cookie 抓取失败", String(error));
  $done({});
}
