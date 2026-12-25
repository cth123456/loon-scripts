const BASE_URL = "https://linux.do";
// Local compatibility patch of MyUI0/pic/scripts/linuxdo-checkin.js; 2026-12-08.
const SCRIPT_VERSION = "runner-v2";
const SESSION_KEY = "linuxdo.browserContext";
const COOKIE_KEY = "linuxdo.cookie";
const TOKEN_KEY = "linuxdo.token";
const PAIR_KEY = "linuxdo.needsPair";
const DEFAULT_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
let browserUserAgent = "";
let currentCookie = "";

const args = typeof $argument === "object" && $argument ? $argument : {};
const topicCount = clamp(parseInt(args.topicCount || "3", 10), 1, 10);
const readSeconds = clamp(parseInt(args.readSeconds || "15", 10), 5, 120);
const notifyEnabled = String(args.notify === undefined ? "true" : args.notify).toLowerCase() !== "false";
const proxyNode = String(args.proxyNode || "").trim();
console.log(`[Linux.do] 保活脚本已启动（${SCRIPT_VERSION}）`);

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
}

function notify(subtitle, body) {
  if (notifyEnabled) {
    $notification.post("Linux.do 每日保活", subtitle || "", body || "", "https://linux.do/");
  }
}

function isTlsError(error) {
  return /certificate verify failed|TLSError|SSL handshake|errSSL/i.test(String((error && (error.message || error)) || ""));
}

function isHttpRejection(error) {
  return /^(?:Cloudflare 验证拦截|网站拒绝本次请求)/.test(String((error && (error.message || error)) || ""));
}

function briefError(error) {
  const text = String((error && (error.message || error)) || "未知错误");
  if (/certificate verify failed|SSL handshake|errSSL/i.test(text)) return "证书校验失败";
  return text.length > 120 ? `${text.slice(0, 120)}…` : text;
}

// 把策略组（可能嵌套了时延优选等子组）解析为当前实际选中的节点。
// $httpClient 的 node 参数在部分 Loon 版本里对嵌套策略组支持不稳定，直接给叶子节点更稳。
function resolveRequestNode(name) {
  let current = String(name || "").trim();
  const seen = [];
  for (let depth = 0; depth < 6 && current && seen.indexOf(current) < 0; depth += 1) {
    seen.push(current);
    try {
      if (typeof $config === "undefined" || !$config || typeof $config.getSelectedPolicy !== "function") break;
      const next = $config.getSelectedPolicy(current);
      if (!next || typeof next !== "string" || next === current) break;
      current = next;
    } catch (_) {
      break;
    }
  }
  return current;
}

function requestOnce(method, options) {
  return new Promise((resolve, reject) => {
    const client = $httpClient[method.toLowerCase()];
    client(options, (error, response, data) => {
      if (error) {
        reject(new Error(String(error)));
        return;
      }
      const status = Number((response && (response.status || response.statusCode)) || 0);
      persistResponseCookies(response, options.url);
      if (status === 403) {
        const headers = (response && response.headers) || {};
        const key = Object.keys(headers).find((name) => name.toLowerCase() === "cf-mitigated");
        const challenged = String(headers[key] || "").toLowerCase() === "challenge"
          || /\/cdn-cgi\/challenge-platform\/|<title>\s*Just a moment/i.test(data || "");
        reject(new Error(challenged
          ? "Cloudflare 验证拦截（HTTP 403）：请保持当前节点，用 Safari 完成验证并刷新首页后再运行；Safari 正常但脚本仍被拦截时，原生脚本客户端可能不兼容"
          : "网站拒绝本次请求（HTTP 403），尚不能判定 Cookie 已失效"));
        return;
      }
      resolve({ status, headers: (response && response.headers) || {}, data: data || "" });
    });
  });
}

// Loon 的 $httpClient 默认直连，直连 linux.do 会被拦证书或被 Cloudflare 挑战。
// 依次尝试：解析出的实际节点 → 策略组 → 默认路由；证书校验失败时再带 insecure 重试同一条路线。
const preferredRoute = proxyNode || "兜底后备策略";
const preferredNode = resolveRequestNode(preferredRoute);
const REQUEST_MODES = [];
(function buildRequestModes() {
  const seen = [];
  function add(label, options) {
    const key = JSON.stringify(options);
    if (seen.indexOf(key) >= 0) return;
    seen.push(key);
    REQUEST_MODES.push({ label, options });
  }
  add(`节点 ${preferredNode}`, { node: preferredNode });
  if (preferredRoute !== preferredNode) add(`策略组 ${preferredRoute}`, { node: preferredRoute });
  add(`策略 ${preferredRoute}`, { policy: preferredRoute });
  add(`节点 ${preferredNode}（跳过证书校验）`, { node: preferredNode, insecure: true, "skip-cert-verify": true });
  if (preferredRoute !== preferredNode) add(`策略组 ${preferredRoute}（跳过证书校验）`, { node: preferredRoute, insecure: true, "skip-cert-verify": true });
  add("默认路由（跳过证书校验）", { insecure: true, "skip-cert-verify": true });
})();
let requestModeIndex = 0;

async function request(method, options) {
  let lastError = null;
  const failures = [];
  for (let i = requestModeIndex; i < REQUEST_MODES.length; i += 1) {
    const mode = REQUEST_MODES[i];
    try {
      const result = await requestOnce(method, Object.assign({}, options, mode.options));
      if (i !== requestModeIndex) console.log(`[Linux.do] 请求已切换到备用方式：${mode.label}`);
      requestModeIndex = i;
      return result;
    } catch (error) {
      if (isHttpRejection(error)) throw error;
      lastError = error;
      const detail = briefError(error);
      failures.push(`${mode.label}：${detail}`);
      console.log(`[Linux.do] ${mode.label} 失败：${detail}`);
    }
  }
  throw new Error(`所有请求方式均失败：${failures.join("；") || briefError(lastError || "请求失败")}`);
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

function persistResponseCookies(response, requestUrl) {
  try {
    if (!/^https:\/\/linux\.do(?::\d+)?\//i.test(String(requestUrl || ""))) return;
    const values = headerValues(response && response.headers, "set-cookie");
    if (!values.length) return;
    let merged = currentCookie;
    values.forEach((value) => { merged = mergeSetCookie(merged, value); });
    const token = (merged.match(/(?:^|;\s*)_t=([^;]+)/) || [])[1];
    if (!token) return;
    currentCookie = merged;
    let session = null;
    try {
      session = JSON.parse($persistentStore.read(SESSION_KEY) || "null");
    } catch (_) {}
    if (!session || typeof session !== "object") session = {};
    session.cookie = merged;
    if (typeof session.userAgent !== "string" || !session.userAgent) {
      session.userAgent = browserUserAgent || DEFAULT_UA;
    }
    $persistentStore.write(JSON.stringify(session), SESSION_KEY);
    $persistentStore.write(merged, COOKIE_KEY);
    $persistentStore.write(token, TOKEN_KEY);
    browserUserAgent = session.userAgent;
  } catch (_) {}
}

function json(data, label) {
  try {
    return JSON.parse(data);
  } catch (_) {
    throw new Error(`${label}返回的不是有效 JSON`);
  }
}

function commonHeaders(cookie) {
  return {
    Accept: "application/json, text/javascript, */*; q=0.01",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
    Cookie: cookie,
    Referer: `${BASE_URL}/`,
    "User-Agent": browserUserAgent,
    "X-Requested-With": "XMLHttpRequest"
  };
}

function shuffle(items) {
  const result = items.slice();
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function decodeHtml(text) {
  return String(text || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

async function getCurrentUser() {
  const response = await request("get", {
    url: `${BASE_URL}/session/current.json`,
    timeout: 15000,
    headers: commonHeaders(currentCookie),
    "auto-cookie": false
  });
  if (response.status !== 200) {
    throw new Error(`登录检查失败（HTTP ${response.status || "未知"}）`);
  }
  const data = json(response.data, "登录检查");
  const user = data.current_user;
  if (!user || !user.username) {
    $persistentStore.write("true", PAIR_KEY);
    throw new Error("专用会话已失效，请用 Safari 无痕窗口重新登录 linux.do 并刷新一次首页，等待“专用会话已保存”通知");
  }
  return user;
}

async function getCsrf() {
  const response = await request("get", {
    url: `${BASE_URL}/session/csrf`,
    timeout: 15000,
    headers: commonHeaders(currentCookie),
    "auto-cookie": false
  });
  if (response.status !== 200) throw new Error(`获取 CSRF 失败（HTTP ${response.status}）`);
  const data = json(response.data, "CSRF 接口");
  if (!data.csrf) throw new Error("CSRF Token 为空");
  return data.csrf;
}

async function getLatestTopics() {
  const response = await request("get", {
    url: `${BASE_URL}/latest.json?order=default`,
    timeout: 20000,
    headers: commonHeaders(currentCookie),
    "auto-cookie": false
  });
  if (response.status !== 200) throw new Error(`获取主题列表失败（HTTP ${response.status}）`);
  const data = json(response.data, "主题列表");
  const topics = data.topic_list && data.topic_list.topics;
  if (!Array.isArray(topics) || topics.length === 0) throw new Error("主题列表为空");
  return topics.filter((topic) => topic && topic.id && !topic.archived);
}

async function visitTopic(csrf, topic) {
  const slug = topic.slug || "topic";
  const url = `${BASE_URL}/t/${encodeURIComponent(slug)}/${topic.id}.json?track_visit=true&forceLoad=true`;
  const response = await request("get", {
    url,
    timeout: 20000,
    headers: commonHeaders(currentCookie),
    "auto-cookie": false
  });
  if (response.status !== 200) throw new Error(`读取主题 ${topic.id} 失败（HTTP ${response.status}）`);

  const detail = json(response.data, `主题 ${topic.id}`);
  const posts = detail.post_stream && detail.post_stream.posts;
  const postNumbers = Array.isArray(posts)
    ? posts.map((post) => Number(post.post_number)).filter((number) => number > 0).slice(0, 8)
    : [1];
  const effectivePosts = postNumbers.length ? postNumbers : [1];
  const totalMs = readSeconds * 1000;
  const perPostMs = Math.max(1000, Math.floor(totalMs / effectivePosts.length));
  const timings = {};
  effectivePosts.forEach((number) => { timings[String(number)] = perPostMs; });

  const timingResponse = await request("post", {
    url: `${BASE_URL}/topics/timings`,
    timeout: 15000,
    headers: Object.assign(commonHeaders(currentCookie), {
      "Content-Type": "application/json; charset=UTF-8",
      Origin: BASE_URL,
      "X-CSRF-Token": csrf
    }),
    body: JSON.stringify({
      topic_id: Number(topic.id),
      topic_time: totalMs,
      timings
    }),
    "auto-cookie": false
  });
  if (timingResponse.status < 200 || timingResponse.status >= 300) {
    throw new Error(`主题 ${topic.id} 阅读计时上报失败（HTTP ${timingResponse.status}）`);
  }

  return decodeHtml(topic.title || detail.title || `主题 ${topic.id}`);
}

async function getConnectSummary() {
  try {
    const response = await request("get", {
      url: "https://connect.linux.do/",
      timeout: 15000,
      headers: {
        Accept: "text/html,application/xhtml+xml",
        Cookie: currentCookie,
        "User-Agent": browserUserAgent
      },
      "auto-cookie": false
    });
    if (response.status !== 200) return "";

    const rows = [];
    const rowPattern = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
    let rowMatch;
    while ((rowMatch = rowPattern.exec(response.data)) && rows.length < 4) {
      const cells = [];
      const cellPattern = /<td[^>]*>([\s\S]*?)<\/td>/gi;
      let cellMatch;
      while ((cellMatch = cellPattern.exec(rowMatch[1]))) cells.push(decodeHtml(cellMatch[1]));
      if (cells.length >= 3) rows.push(`${cells[0]} ${cells[1]}/${cells[2]}`);
    }
    return rows.join("；");
  } catch (_) {
    return "";
  }
}

async function main() {
  let session;
  try {
    session = JSON.parse($persistentStore.read(SESSION_KEY) || "null");
  } catch (_) {
    throw new Error("保存的浏览器会话无效，请在 Safari 刷新 linux.do 首页重新抓取");
  }
  if ((!session || typeof session.cookie !== "string" || typeof session.userAgent !== "string"
      || !/(?:^|;\s*)_t=[^;]+/.test(session.cookie) || !session.userAgent)
      && $persistentStore.read(COOKIE_KEY)) {
    session = { cookie: $persistentStore.read(COOKIE_KEY), userAgent: DEFAULT_UA };
  }
  if (!session || typeof session.cookie !== "string" || typeof session.userAgent !== "string"
      || !/(?:^|;\s*)_t=[^;]+/.test(session.cookie) || !session.userAgent) {
    throw new Error("尚未保存专用会话：请启用 MitM，用 Safari 无痕窗口登录 linux.do 并刷新首页，等待“专用会话已保存”通知");
  }
  currentCookie = session.cookie;
  browserUserAgent = session.userAgent;
  $persistentStore.write(JSON.stringify(session), SESSION_KEY);
  const initialCookie = currentCookie;

  const user = await getCurrentUser();
  $persistentStore.write("false", PAIR_KEY);
  const csrf = await getCsrf();
  const topics = shuffle(await getLatestTopics()).slice(0, topicCount);
  const successes = [];
  const failures = [];

  for (const topic of topics) {
    try {
      const title = await visitTopic(csrf, topic);
      successes.push(title);
    } catch (error) {
      failures.push(String(error.message || error));
    }
    await sleep(800 + Math.floor(Math.random() * 1200));
  }

  const connect = await getConnectSummary();
  const lines = [
    `账号：${user.username}`,
    `主题：成功 ${successes.length}/${topics.length}`
  ];
  if (currentCookie !== initialCookie) lines.push("会话：已自动续期");
  if (connect) lines.push(`Connect：${connect}`);
  if (failures.length) lines.push(`异常：${failures[0]}`);

  if (successes.length === 0) throw new Error(lines.join("\n"));
  notify(failures.length ? "部分完成" : "执行成功", lines.join("\n"));
  console.log(`[Linux.do] ${lines.join(" | ")}`);
}

main()
  .catch((error) => {
    const message = String(error && (error.message || error));
    console.log(`[Linux.do] ${message}`);
    notify("执行失败", message);
  })
  .finally(() => $done());
