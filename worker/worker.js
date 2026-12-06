/**
 * بوابة الحفظ لموقع هندسة قرى المنزلة
 * Cloudflare Worker — يقف بين المتصفح وGitHub.
 *
 * الفكرة: مفيش رمز GitHub على أي جهاز. الرمز الوحيد مخزّن هنا كسر (Secret).
 * المهندس بيدخل بكود هندسته مرة واحدة، والمتصفح بيبعت الكود مع كل حفظ،
 * والـWorker هو اللي بيتأكد ويكتب في الريبو.
 *
 * المسارات:
 *   GET  /ping              فحص إن الخدمة شغالة
 *   GET  /check?code=...    يتأكد إن الكود صح ويرجّع اسم المهندس {ok, who}
 *   GET  /file?path=...     يرجّع {sha, b64} للملف (أو {missing:true})
 *   POST /save              {path, content(base64), sha?, message?, code}
 *                           يرجّع {ok, sha, commit} أو {conflict:true}
 *   POST /del               {path, sha, message?, code} — حذف ملف
 *
 * المتغيرات المطلوبة (Settings > Variables and Secrets):
 *   GH_TOKEN   سر — رمز GitHub بصلاحية Contents: Read and write على الريبو ده فقط
 *   CODES      سر — JSON: {"<sha256 للكود>":"اسم المهندس"} مثال: {"9f2c…":"حسن"}
 *   EXTRA_PATHS اختياري — مسارات إضافية مسموحة مفصولة بفاصلة
 */

const REPO = 'ndc-transformers/ndc-transformers.github.io';
const BR = 'main';
const GH = 'https://api.github.com/repos/' + REPO + '/contents/';
const ALLOWED_ORIGINS = ['https://ndc-transformers.github.io'];

const BASE_PATHS = [
  'index.html', 'themes.txt',
  'data.txt', 'm.txt', 'dn.txt',
  'prog.txt', 'prog_idx.txt', 'prog_state.txt', 'wrap.txt'
];

const enc = new TextEncoder();

const cors = o => ({
  'Access-Control-Allow-Origin': o,
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
  'Vary': 'Origin'
});
const json = (obj, status = 200, h = {}) => new Response(JSON.stringify(obj), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...h }
});

async function sha256hex(s) {
  const d = await crypto.subtle.digest('SHA-256', enc.encode(s));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function pathAllowed(p, env) {
  if (typeof p !== 'string' || !p || p.length > 200) return false;
  if (p.includes('..') || p.startsWith('/') || p.includes('\\')) return false;
  const extra = String(env.EXTRA_PATHS || '').split(',').map(x => x.trim()).filter(Boolean);
  if ([...BASE_PATHS, ...extra].includes(p)) return true;
  if (/^app\/[A-Za-z0-9_-]+\.html$/.test(p)) return true;   // صفحات الموقع
  if (/^p[A-Za-z0-9_-]{1,64}\.(bin|txt)$/.test(p)) return true;    // صور مشفّرة
  return false;
}

// حد بسيط لكل IP ولكل كود — حماية من الإساءة، مش دقة كاملة (كل نسخة Worker ليها ذاكرتها)
const hits = new Map();
function limited(key, limit, winMs) {
  const now = Date.now();
  const a = (hits.get(key) || []).filter(t => now - t < winMs);
  a.push(now);
  hits.set(key, a);
  return a.length > limit;
}

function ghHeaders(env) {
  return {
    Authorization: 'Bearer ' + env.GH_TOKEN,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'ndc-worker'
  };
}

async function whois(code, env) {
  if (!code || typeof code !== 'string' || code.length < 4 || code.length > 120) return null;
  let map;
  try { map = JSON.parse(env.CODES || '{}'); } catch { return null; }
  const h = await sha256hex(code.trim());
  return Object.prototype.hasOwnProperty.call(map, h) ? String(map[h]) : null;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const origin = req.headers.get('Origin') || '';
    const allowed = ALLOWED_ORIGINS.includes(origin);
    const h = allowed ? cors(origin) : {};

    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    if (url.pathname === '/ping') return json({ ok: true, repo: REPO }, 200, h);
    if (!allowed) return json({ error: 'origin_not_allowed' }, 403, h);

    const ip = req.headers.get('CF-Connecting-IP') || '0.0.0.0';
    if (limited('ip:' + ip, 150, 3600e3)) return json({ error: 'rate' }, 429, h);

    if (req.method === 'GET' && url.pathname === '/check') {
      const who = await whois(url.searchParams.get('code'), env);
      if (!who) return json({ error: 'bad_code' }, 401, h);
      return json({ ok: true, who }, 200, h);
    }

    if (req.method === 'GET' && url.pathname === '/file') {
      const p = url.searchParams.get('path') || '';
      if (!pathAllowed(p, env)) return json({ error: 'path' }, 400, h);
      const r = await fetch(GH + encodeURI(p) + '?ref=' + BR, { headers: ghHeaders(env) });
      if (r.status === 404) return json({ missing: true }, 200, h);
      if (!r.ok) return json({ error: 'read_failed', status: r.status }, 502, h);
      const j = await r.json();
      return json({ sha: j.sha, b64: String(j.content || '').replace(/\n/g, '') }, 200, h);
    }

    if (req.method === 'POST' && url.pathname === '/save') {
      let b;
      try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, h); }
      const { path, content, sha, message, code } = b || {};
      if (!pathAllowed(path, env)) return json({ error: 'path' }, 400, h);
      if (typeof content !== 'string' || content.length > 12 * 1024 * 1024) return json({ error: 'size' }, 400, h);
      if (!/^[A-Za-z0-9+/=\s]+$/.test(content)) return json({ error: 'encoding' }, 400, h);

      const who = await whois(code, env);
      if (!who) return json({ error: 'bad_code' }, 401, h);
      if (limited('code:' + who, 80, 3600e3)) return json({ error: 'rate' }, 429, h);

      const body = {
        message: (message || 'تعديل من الموقع') + ' — ' + who,
        content: content.replace(/\s+/g, ''),
        branch: BR
      };
      if (sha) body.sha = sha;

      const r = await fetch(GH + encodeURI(path), {
        method: 'PUT',
        headers: { ...ghHeaders(env), 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (r.status === 409 || r.status === 422) return json({ conflict: true }, 409, h);
      if (!r.ok) return json({ error: 'write_failed', status: r.status }, 502, h);
      const j = await r.json();
      return json({ ok: true, sha: j.content && j.content.sha, commit: j.commit && j.commit.sha, who }, 200, h);
    }

    if (req.method === 'POST' && url.pathname === '/del') {
      let b;
      try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, h); }
      const { path, sha, message, code } = b || {};
      if (!pathAllowed(path, env)) return json({ error: 'path' }, 400, h);
      if (!sha) return json({ error: 'no_sha' }, 400, h);

      const who = await whois(code, env);
      if (!who) return json({ error: 'bad_code' }, 401, h);
      if (limited('code:' + who, 80, 3600e3)) return json({ error: 'rate' }, 429, h);

      const r = await fetch(GH + encodeURI(path), {
        method: 'DELETE',
        headers: { ...ghHeaders(env), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: (message || 'حذف من الموقع') + ' — ' + who,
          sha,
          branch: BR
        })
      });
      if (r.status === 409 || r.status === 422) return json({ conflict: true }, 409, h);
      if (!r.ok) return json({ error: 'delete_failed', status: r.status }, 502, h);
      const j = await r.json();
      return json({ ok: true, commit: j.commit && j.commit.sha, who }, 200, h);
    }

    return json({ error: 'not_found' }, 404, h);
  }
};
