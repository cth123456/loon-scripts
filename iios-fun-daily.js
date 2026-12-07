// iios.fun daily check-in for Loon 3.5.4 (1023).
// Reimplements the daily-only legacy protocol documented by fqw000/tools.
// No password, ads, remote execution, or third-party service.
(function () {
  "use strict";
  const site = "https://www.iios.fun";
  const slot = "local.iios.fun.daily.auth.v1";
  const stampSlot = slot + ".checkedAt";
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const spki = "MIGeMA0GCSqGSIb3DQEBAQUAA4GMADCBiAKBgE8/mRyYJwyMjSGNL9ClZzkly2+SoSXiPcyH6t2sfmgpgJEn9uuQRG+VeBIaAurtfkGxwb+gzY2dEJED1KhZtj/H5koPhZq5MnJuAEDE6YlL61ELJY5PPRWPl2MO5aWsaX32dfXlrdDsKx+UlLbwDjagMVo0Z/GiODO6yGbYp8wZAgMBAAE=";
  const authPattern = /^(?:Basic|Bearer) [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/i;
  const bytes = s => Uint8Array.from(s, c => c.charCodeAt(0));
  function from64(s) {
    s = s.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
    if (s.length % 4 === 1 || !/^[A-Za-z0-9+/]*$/.test(s)) throw new Error("format");
    let carry = 0, bits = 0;
    const out = [];
    for (const c of s) {
      carry = (carry << 6) | abc.indexOf(c);
      bits += 6;
      if (bits >= 8) { bits -= 8; out.push((carry >>> bits) & 255); }
    }
    return Uint8Array.from(out);
  }
  function to64(data) {
    let out = "";
    for (let i = 0; i < data.length; i += 3) {
      const n = (data[i] << 16) | ((data[i+1] || 0) << 8) | (data[i+2] || 0);
      out += abc[n >>> 18] + abc[(n >>> 12) & 63] +
        (i+1 < data.length ? abc[(n >>> 6) & 63] : "=") + (i+2 < data.length ? abc[n & 63] : "=");
    }
    return out;
  }
  const toInt = data => data.reduce((n, v) => (n << 8n) | BigInt(v), 0n);
  function rng(auth) {
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
      return len => crypto.getRandomValues(new Uint8Array(len));
    }
    // Loon's JavaScriptCore need not expose Web Crypto. Use a fresh nonce with
    // AES-CTR keyed by the secret authentication-token MAC (min. 128 bits).
    // Math.random supplies nonce diversification only, not the secret.
    const mac = from64(auth.split(".")[2]);
    if (mac.length < 16) throw new Error("entropy");
    const key = mac.slice(0, 16);
    const iv = new Uint8Array(16);
    const view = new DataView(iv.buffer);
    const ms = Date.now();
    view.setUint32(0, Math.floor(ms / 0x100000000));
    view.setUint32(4, ms >>> 0);
    view.setUint32(8, Math.floor(Math.random() * 0x100000000));
    let offset = 0;
    return len => {
      const nonce = iv.slice();
      new DataView(nonce.buffer).setUint32(12, offset);
      offset += Math.ceil(len / 16);
      return $crypto.aes.encrypt(new Uint8Array(len), { mode:"ctr", key, iv:nonce }).ciphertext;
    };
  }
  function rsaWrap(key, rand) {
    const der = from64(spki);
    const marker = [];
    for (let i=0; i<der.length-130; i++) if (der[i]===2 && der[i+1]===129 && der[i+2]===128) marker.push(i+3);
    if (marker.length !== 1) throw new Error("public key");
    const n = toInt(der.slice(marker[0], marker[0]+128));
    const block = new Uint8Array(128);
    block[1] = 2;
    let pos = 2;
    const delimiter = block.length - key.length - 1;
    while (pos < delimiter) for (const b of rand(128)) if (pos < delimiter && b) block[pos++] = b;
    block.set(key, delimiter+1);
    let m = toInt(block), e = 65537n, enc = 1n;
    while (e > 0n) {
      if (e & 1n) enc = enc*m % n;
      m = m*m % n;
      e >>= 1n;
    }
    for (let i=block.length-1; i>=0; i--, enc >>= 8n) block[i] = Number(enc & 255n);
    return to64(block);
  }
  let ended = false;
  function done(msg, silent) {
    if (ended) return;
    ended = true;
    if (msg) {
      console.log("[iios.fun] " + msg);
      if (!silent && typeof $notification !== "undefined") $notification.post("iios.fun 签到", msg, "");
    }
    $done({});
  }
  if (typeof $request !== "undefined" && $request) {
    if (/^https:\/\/www\.iios\.fun\/api\/(?:base|user\/info)(?:\?[^#]*)?$/.test($request.url || "") &&
        ($request.method || "").toUpperCase() === "GET") {
      const headers = $request.headers || {};
      const name = Object.keys(headers).find(k => k.toLowerCase() === "authorization");
      const val = name && typeof headers[name] === "string" ? headers[name].trim() : "";
      if (val.length <= 4096 && authPattern.test(val)) {
        const existing = val === $persistentStore.read(slot);
        if (!existing && !$persistentStore.write(val, slot)) return done("令牌未能保存");
        $persistentStore.write(String(Date.now()), stampSlot);
        return done(existing ? "已重新读到登录令牌" : "登录令牌已储存在 Loon", existing);
      }
      return done(val ? "检测到登录头，但格式与旧版不同" : "请求未带 Authorization，请确认网页已登录", true);
    }
    return done("");
  }
  const mode = typeof $argument !== "undefined" ? $argument : "";
  const manual = mode === "manual";
  const auth = $persistentStore.read(slot) || "";
  const hasAuth = authPattern.test(auth) && auth.length <= 4096;
  if (mode === "status") {
    if (!hasAuth) return done("没有已保存的令牌；请在开启 Loon 的同一设备登录 www.iios.fun");
    const when = Number($persistentStore.read(stampSlot));
    const seen = when > 0 && Number.isFinite(when) ? "；本机最后读到时间 " + new Date(when).toLocaleString() : "；这是旧版保存的令牌，暂无读取时间";
    return done("已保存令牌（尚未验证有效）" + seen);
  }
  if (!hasAuth) return done("未保存登录令牌，请在同一设备打开并登录 iios.fun", !manual);
  try {
    if (typeof $crypto === "undefined" || !$crypto.aes) return done("当前 Loon 不支持所需的 AES 功能");
    const rand = rng(auth);
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    const key = Uint8Array.from(rand(16), x => alphabet.charCodeAt(x % 62));
    const aes = { mode:"ecb", padding:"pkcs7", key };
    const body = to64($crypto.aes.encrypt(bytes('{"type":2,"webapp":true}'), aes).ciphertext);
    $httpClient.post({
      url: site + "/api/task", timeout:12000, "auto-redirect":false, "auto-cookie":false, insecure:false,
      headers: { "Content-Type":"text/plain", "Sign":rsaWrap(key,rand), "Authorization":auth }, body
    }, (err,res,data) => {
      if (err) return done("网络或证书错误，未确认签到");
      const code = Number(res && (res.status || res.statusCode));
      if (code===401 || code===403) {
        const h = res.headers || {};
        const get = key => String(h[Object.keys(h).find(n => n.toLowerCase() === key)] || "").toLowerCase();
        const head = typeof data === "string" ? data.slice(0,8192) : "";
        const challenge = get("cf-mitigated") === "challenge" ||
          /(?:challenges\.cloudflare\.com|\/cdn-cgi\/challenge-platform|window\._cf_chl_opt)/i.test(head);
        const kind = challenge ? "Cloudflare 验证页" :
          /text\/html/i.test(get("content-type")) || /^\s*(?:<!doctype html|<html)/i.test(head) ? "网页拒绝响应" :
          /json/i.test(get("content-type")) || /^\s*[\[{]/.test(head) ? "接口拒绝响应（JSON）" : "服务拒绝请求";
        return done(kind + "（HTTP " + code + "），未确认签到");
      }
      if (!(code>=200 && code<300)) return done("接口异常（HTTP "+(code||"未知")+"），未确认签到");
      try {
        if (typeof data !== "string" || data.length > 65536) throw new Error("body");
        const raw = $crypto.aes.decrypt(from64(data.trim()), aes);
        const obj = JSON.parse(decodeURIComponent(Array.from(raw, n => "%"+n.toString(16).padStart(2,"0")).join("")));
        if (obj.success === true) return done(Number.isFinite(obj.result?.points) ? "签到成功，积分："+obj.result.points : "签到成功");
        if (typeof obj.message === "string" && /已(?:经|完成)?签到|签到已完成/.test(obj.message) && !/未|没有|失败/.test(obj.message)) return done("今日已签到");
        return done("站点未确认签到，请在积分页核对");
      } catch (_) { return done("响应格式或加密协议已变化，未确认签到"); }
    });
  } catch (_) {
    return done("当前 Loon 无法生成兼容请求，未发出签到");
  }
})();
