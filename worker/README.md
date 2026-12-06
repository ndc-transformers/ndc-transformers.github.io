# بوابة الحفظ — Cloudflare Worker

الهدف: **مفيش رمز GitHub على جهاز أي مهند**. الرمز الوحيد مخزّن جوه الخدمة، والمهندس بيدخل بكود هندسته بس.

```
المتصفح  →  بوابة الحفظ (Worker)  →  GitHub
             الرمز هنا فقط
```

## إيه اللي بيتغير للمهندس

- دلوقتي: يفتح لوحة التحكم، يدخل باسم المستخدم وكلمة المرور، وبعدها لازم يضيف رمز GitHub على جهازه قبل ما يقدر يحفظ.
- بعد كده: يفتح لوحة التحكم، يدخل باسم المستخدم وكلمة المرور، ويحفظ على طول. مفيش رمز ولا حساب GitHub.

اسم المستخدم وكلمة المرور وكلمة فك التشفير (`data.txt`) **مش بيتغيروا** — التشفير شغال زي ما هو. اللي بيتغير بس: مين اللي بيكتب في الريبو.

## الملفات

- `worker/worker.js` — كود الخدمة (ملف واحد، مفيش مكتبات).
- `worker/README.md` — الملف ده.

## المطلوب قبل التنفيذ

1. **حساب Cloudflare** (الباقة المجانية تكفي) — الحساب لازم يكون باسم حسن/الشركة، وإيميله هو اللي يتفعّل.
2. **رمز GitHub** (Fine-grained) على ريبو `ndc-transformers.github.io` فقط، صلاحية **Contents: Read and write**. الرمز ده بيتحط في الخدمة كسر ومحدش بيشوفه.
3. **أكواد المهندسين** — كود لكل مهندس (أو كود واحد لكل هندسة)، وأنا بحوّله لبصمة SHA-256 قبل ما يتخزن، يعني الكود نفسه مش بيتخزن.

## خطوات النشر (من لوحة Cloudflare — ٥ دقايق)

1. Workers & Pages → **Create** → **Worker** → سمّيه `ndc-save-gate`.
2. **Edit code** → امسح اللي موجود → الصق محتوى `worker/worker.js` → **Deploy**.
3. Settings → **Variables and Secrets** → أضف:
   - `GH_TOKEN` (Secret) = رمز GitHub.
   - `CODES` (Secret) = JSON زي `{"<بصمة الكود>":"حسن"}`.
   - `EXTRA_PATHS` (اختياري) = مسارات إضافية مفصولة بفاصلة.
4. الرابط بيطلع شكله: `https://ndc-save-gate.<account>.workers.dev`.
5. جرّب: `https://ndc-save-gate.<account>.workers.dev/ping` لازم يرجّع `{"ok":true,...}`.

### توليد بصمة الكود

```bash
printf '%s' 'كود-المهندس' | sha256sum | cut -d' ' -f1
```

حط الناتج مكان `<بصمة الكود>` في `CODES`. تغيير كود مهندس = تغيير بصمته في `CODES` بس (من غير ما نلمس أي جهاز).

## اختبار سريع

```bash
# قراءة ملف
curl "https://ndc-save-gate.<account>.workers.dev/file?path=themes.txt"

# حفظ (content لازم base64)
curl -X POST "https://ndc-save-gate.<account>.workers.dev/save" \
  -H 'Content-Type: application/json' \
  -H 'Origin: https://ndc-transformers.github.io' \
  -d '{"path":"themes.txt","content":"'$(printf 'تجربة' | base64)'","code":"كود-المهندس","message":"تجربة"}'
```

## تعديل صفحة لوحة التحكم (`app/dash.html`)

كل القراءة والكتابة في الصفحة بتعدي على دالة واحدة `gh(path,opt)`. التعديل بيستبدلها بالكامل:

```js
/* ---------- بوابة الحفظ ---------- */
const WORKER='https://ndc-save-gate.<account>.workers.dev';
const CODE=()=>localStorage.getItem('tf_code')||'';
const b64of=txt=>{const u=new TextEncoder().encode(txt);let s='';const C=0x8000;
  for(let i=0;i<u.length;i+=C)s+=String.fromCharCode.apply(null,u.subarray(i,i+C));return btoa(s)};

async function getFile(path){
  const r=await fetch(WORKER+'/file?path='+encodeURIComponent(path)+'&t='+Date.now());
  if(!r.ok)throw new Error('تعذر القراءة ('+r.status+')');
  const j=await r.json();
  if(j.missing)return null;
  return {sha:j.sha,text:new TextDecoder().decode(Uint8Array.from(atob(j.b64),c=>c.charCodeAt(0)))};
}
async function putFile(path,text,sha,msg){
  const r=await fetch(WORKER+'/save',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({path,content:b64of(text),sha:sha||'',message:msg,code:CODE()})});
  if(r.status===409)throw new Error('CONFLICT');
  if(r.status===401)throw new Error('BADCODE');
  if(!r.ok)throw new Error('تعذر الحفظ ('+r.status+')');
  return await r.json();
}
```

وفي واجهة الدخول: خانة «رمز GitHub» تتحول لخانة **«كود الهندسة»**، وبتتحفظ في `localStorage.tf_code` بدل `tf_gh_token`. كل رسائل «ضيف رمز GitHub» تتشال.

## الرجوع للطريقة القديمة

الملفات القديمة محفوظة في تاريخ الريبو. أي وقت: `git revert` على الكوميت بتاع التبديل، أو استرجاع نسخة `app/dash.html` السابقة. الطريقة القديمة (رمز GitHub على كل جهاز) هتفضل شغالة زي ما هي لحد ما تتشال.

## ملاحظات أمان

- الخدمة بتقبل الطلبات من `https://ndc-transformers.github.io` بس (Origin allowlist).
- حدود: ١٥٠ طلب في الساعة لكل IP، و٨٠ حفظ في الساعة لكل كود.
- المسارات المسموحة محددة (بيانات البرنامج والصور والصفحات)، ومفيش كتابة على أي ملف تاني.
- الرمز مش بيطلع للمتصفح أبدًا، وتغييره بيتم في مكان واحد.
- الكود نفسه مش بيتخزن — بصمته بس.
