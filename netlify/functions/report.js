// 天宇视频 · 问题反馈收集（Netlify Function + Netlify Blobs）
// POST  JSON { img:"data:image/png;base64,..." | "base64", meta:{...} }  -> 存一条反馈，返回 id
// GET   ?k=<key>&list=1             -> 反馈 id 列表（新的在前）
// GET   ?k=<key>&meta=<id>          -> 该条反馈的文字信息
// GET   ?k=<key>&id=<id>            -> 该条反馈的截图（image/png）

const SECRET = process.env.REPORT_KEY || "ty-fb-8f3c2a91d4";
const STORE = "tianyu-reports";
const MAX_B64 = 4.2 * 1024 * 1024;

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,OPTIONS",
  "access-control-allow-headers": "content-type",
};

function resp(code, obj) {
  return {
    statusCode: code,
    headers: Object.assign({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }, CORS),
    body: JSON.stringify(obj),
  };
}

async function store() {
  const mod = await import("@netlify/blobs");
  return mod.getStore(STORE);
}

function newId() {
  const t = Date.now().toString(36).toUpperCase();
  const r = Math.random().toString(36).slice(2, 6).toUpperCase();
  return "R" + t + r;
}

exports.handler = async (event) => {
  const q = event.queryStringParameters || {};
  const method = (event.httpMethod || "GET").toUpperCase();

  if (method === "OPTIONS") return { statusCode: 204, headers: CORS, body: "" };

  try {
    if (method === "GET") {
      if (q.k !== SECRET) return resp(403, { ok: false, msg: "forbidden" });
      const st = await store();

      if (q.id) {
        const buf = await st.get(q.id + ".png", { type: "arrayBuffer" });
        if (!buf) return resp(404, { ok: false, msg: "截图不存在" });
        return {
          statusCode: 200,
          headers: Object.assign({ "content-type": "image/png", "cache-control": "no-store" }, CORS),
          body: Buffer.from(buf).toString("base64"),
          isBase64Encoded: true,
        };
      }
      if (q.meta) {
        const m = await st.get(q.meta, { type: "json" });
        if (!m) return resp(404, { ok: false, msg: "记录不存在" });
        return resp(200, Object.assign({ ok: true }, m));
      }
      const listed = await st.list({ prefix: "R" });
      const ids = Array.from(new Set((listed.blobs || []).filter((b) => b.key.endsWith(".json")).map((b) => b.key.slice(0, -5))));
      ids.sort().reverse();
      return resp(200, { ok: true, count: ids.length, ids: ids.slice(0, 200) });
    }

    if (method === "POST") {
      let body;
      try {
        body = JSON.parse(event.body || "{}");
      } catch (e) {
        return resp(400, { ok: false, msg: "body 不是 JSON" });
      }
      let img = String(body.img || "");
      if (img.indexOf("base64,") > 0) img = img.slice(img.indexOf("base64,") + 7);
      if (img.length < 100) return resp(400, { ok: false, msg: "没有截图" });
      if (img.length > MAX_B64) return resp(413, { ok: false, msg: "截图太大" });

      const meta = body.meta && typeof body.meta === "object" ? body.meta : {};
      const id = newId();
      const now = new Date();
      const rec = {
        id,
        at: now.toISOString(),
        atLocal: now.toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" }),
        ver: String(meta.ver || "").slice(0, 20),
        title: String(meta.title || "").slice(0, 200),
        state: String(meta.state || "").slice(0, 40),
        line: String(meta.line || "").slice(0, 60),
        note: String(meta.note || "").slice(0, 500),
        machine: String(meta.machine || "").slice(0, 120),
        log: String(meta.log || "").slice(-6000),
      };

      const st = await store();
      await st.set(id + ".png", Buffer.from(img, "base64"), { metadata: { contentType: "image/png" } });
      await st.setJSON(id + ".json", rec);
      return resp(200, { ok: true, id });
    }

    return resp(405, { ok: false, msg: "method not allowed" });
  } catch (e) {
    return resp(500, { ok: false, msg: String((e && e.message) || e) });
  }
};
