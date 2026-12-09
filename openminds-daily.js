const SITE = "https://openminds.one";
const CLAIM_PATH = "/claim/api/";
const SESSION_KEY = "openminds.daily.session";
const SCHEDULE_KEY = "领取时间[北京时间，如 00:05,08:05,20:05]";
const LOCK_KEY = "openminds.daily.lock";
const NOTICE_KEY = "openminds.daily.notice";
const ARGUMENT = typeof $argument !== "undefined" ? String($argument) : "";
const MANUAL = ARGUMENT === "manual" || ARGUMENT === "";
const LOGIN_RESPONSE = ARGUMENT === "" && typeof $request !== "undefined" && $request &&
  typeof $response !== "undefined" && $response && typeof $request.url === "string" &&
  /^https:\/\/openminds\.one\/api\/v1\/auth\/login(?:\/2fa)?$/.test($request.url);
let stored = "";
let lockKey = "";

function chinaDay() {
  return new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function beijingMinute() {
  const shifted = new Date(Date.now() + 8 * 60 * 60 * 1000);
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
}

function isScheduledMinute() {
  const configured = read(SCHEDULE_KEY);
  const defaults = [5, 485, 1205];
  const targets = configured
    ? configured.split(",").map((part) => {
        const match = part.trim().match(/^(\d{1,2}):(\d{2})$/);
        if (!match) return -1;
        const hour = Number(match[1]);
        const minute = Number(match[2]);
        return hour < 24 && minute < 60 ? hour * 60 + minute : -1;
      }).filter((minute) => minute >= 0)
    : defaults;
  return (targets.length ? targets : defaults).indexOf(beijingMinute()) >= 0;
}

function report(message, notify = MANUAL) {
  console.log("[OpenMinds 每日领取] " + message);
  if (notify) {
    try {
      $notification.post("OpenMinds 每日领取", "", message, SITE + "/claim/");
    } catch {}
  }
}

function finish(message) {
  report(message, true);
}

function save(key, value) {
  if (!$persistentStore.write(value, key)) throw new Error("无法写入 Loon 本地存储");
}

function read(key) {
  try {
    return ($persistentStore.read(key) || "").trim();
  } catch {
    return "";
  }
}

function json(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function captureLogin() {
  try {
    if ($request.method !== "POST" ||
        !/^https:\/\/openminds\.one\/api\/v1\/auth\/login(?:\/2fa)?$/.test($request.url) ||
        $response.status !== 200) return;
    const result = json($response.body);
    const credentials = result?.data;
    if (result?.code !== 0 || !credentials ||
        typeof credentials.access_token !== "string" || !/^\S+$/.test(credentials.access_token) ||
        typeof credentials.refresh_token !== "string" || !/^\S+$/.test(credentials.refresh_token)) return;
    save(SESSION_KEY, JSON.stringify({
      refreshToken: credentials.refresh_token,
      accessToken: credentials.access_token,
      expiresAt: Date.now() + (Number(credentials.expires_in) || 0) * 1000
    }));
    report("已保存网页登录会话，可以运行「OpenMinds 每日领取」", true);
  } catch {
    report("保存网页登录会话失败，请检查 Loon 本地存储", true);
  } finally {
    $done({});
  }
}

function request(method, path, accessToken, payload) {
  const options = {
    url: SITE + path,
    timeout: 12000,
    "auto-redirect": false,
    "auto-cookie": false,
    headers: { Accept: "application/json" }
  };
  if (accessToken) options.headers.Authorization = "Bearer " + accessToken;
  if (payload) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(payload);
  }
  return new Promise((resolve, reject) => {
    const connectionError = new Error("连接 OpenMinds 失败，定时任务会再检查");
    try {
      $httpClient[method](options, (error, response, raw) => {
        if (error || !response || !Number.isInteger(response.status)) return reject(connectionError);
        resolve({ status: response.status, data: json(raw) });
      });
    } catch {
      reject(connectionError);
    }
  });
}

function requireSuccess(response, label) {
  if (response.status === 429) throw new Error("站方暂时限流，定时任务会再检查");
  if (response.status < 200 || response.status >= 300 || !response.data) {
    throw new Error(`${label}失败（HTTP ${response.status}）`);
  }
  return response.data;
}

function money(value) {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return NaN;
  return Number(value);
}

function claimStatus(response) {
  const result = requireSuccess(response, "查询每日额度");
  if (result.enabled === false) return result;
  const balance = money(result.balance);
  const target = money(result.target_usd);
  const available = money(result.available);
  if (result.enabled !== true || typeof result.claimed_today !== "boolean" ||
      ![balance, target, available].every(Number.isFinite) || target <= 0 || available < 0) {
    throw new Error("站方返回的额度状态无法识别");
  }
  return { ...result, balance, target, available };
}

function storeSession(next, current) {
  if (read(SESSION_KEY) !== current || (lockKey && read(LOCK_KEY) !== lockKey)) throw new Error("配对信息已更新，请重新运行");
  const updated = JSON.stringify(next);
  save(SESSION_KEY, updated);
  stored = updated;
  return next;
}

async function run() {
  if (!MANUAL && ARGUMENT !== "scheduled" && ARGUMENT !== "") return finish("请从插件中的定时或手动入口运行");
  const day = chinaDay();
  stored = read(SESSION_KEY);
  if (!stored) return finish("等待配对。请保持 Loon 运行，在 Safari 无痕窗口登录 OpenMinds 一次");

  let session = stored.startsWith("{") ? json(stored) : { refreshToken: stored };
  if (!session || typeof session.refreshToken !== "string" || !/^\S+$/.test(session.refreshToken)) {
    throw new Error("配对数据无效，请在 Safari 无痕窗口重新登录 OpenMinds");
  }
  if (!MANUAL && session.claimedDay === day) return;
  if (!MANUAL && !isScheduledMinute()) return;

  const now = Date.now();
  const previous = read(LOCK_KEY);
  if (Number(previous.split(":")[0]) > now) return finish("已有一次领取正在运行");
  const lock = `${now + 90000}:${Math.random()}`;
  save(LOCK_KEY, lock);
  if (read(LOCK_KEY) !== lock) return finish("另一次领取已开始，本次跳过");

  lockKey = lock;

  async function refreshSession() {
    const response = await request("post", "/api/v1/auth/refresh", null, { refresh_token: session.refreshToken });
    if (response.status === 401 || response.status === 400 || response.status === 403) {
      throw new Error("网页登录已失效，请在 Safari 无痕窗口重新登录 OpenMinds");
    }
    const result = requireSuccess(response, "续期登录");
    const credentials = result.data;
    if (result.code !== 0 || !credentials || typeof credentials.access_token !== "string" ||
        !credentials.access_token || typeof credentials.refresh_token !== "string" || !credentials.refresh_token) {
      throw new Error("续期响应无法识别，请检查专用登录");
    }
    session = storeSession({
      ...session,
      refreshToken: credentials.refresh_token,
      accessToken: credentials.access_token,
      expiresAt: Date.now() + (Number(credentials.expires_in) || 0) * 1000
    }, stored);
  }

  try {
    const readStatus = () => request("get", CLAIM_PATH + "status", session.accessToken);
    let refreshed = false;
    if (!session.accessToken || session.expiresAt <= Date.now() + 30000) {
      await refreshSession();
      refreshed = true;
    }
    let response = await readStatus();
    if ((response.status === 401 || response.status === 403) && !refreshed) {
      await refreshSession();
      response = await readStatus();
    }
    if (response.status === 401 || response.status === 403) throw new Error("每日领取拒绝了当前登录，请在 Safari 无痕窗口重新登录 OpenMinds");
    const status = claimStatus(response);
    if (!status.enabled) return finish("站方暂停了每日领取");
    const summary = (details) => `当前账户余额 $${details.balance.toFixed(2)}，今日额度 $${details.target.toFixed(2)}`;
    if (status.claimed_today) {
      if (chinaDay() === day) {
        session.claimedDay = day;
        storeSession(session, stored);
      }
      return finish(`今天已领取。${summary(status)}`);
    }
    if (status.available < 0.01) return finish(`当前没有可领额度。${summary(status)}`);
    if (chinaDay() !== day) return finish("站点刚跨日，等待下一次检查");

    const receipt = requireSuccess(await request("post", CLAIM_PATH + "daily", session.accessToken), "提交每日领取");
    const amount = money(receipt.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw new Error("未收到有效的到账金额，稍后会重新检查状态");
    const confirmed = claimStatus(await readStatus());
    if (!confirmed.claimed_today) throw new Error("站方尚未确认今日领取，稍后会重新检查状态");

    if (chinaDay() === day) {
      session.claimedDay = day;
      storeSession(session, stored);
    }
    finish(`已到账 $${amount.toFixed(2)}。${summary(confirmed)}`);
  } finally {
    if (read(LOCK_KEY) === lock) $persistentStore.write("", LOCK_KEY);
  }
}

if (LOGIN_RESPONSE) captureLogin();
else run().catch((error) => {
  const day = chinaDay();
  const firstNotice = $persistentStore.read(NOTICE_KEY) !== day;
  if (firstNotice) $persistentStore.write(day, NOTICE_KEY);
  finish(error.message);
}).finally(() => $done());
