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

## الحالة الحالية (اتنفّذ فعلًا)

- الخدمة شغالة على حساب Cloudflare بتاع حسن (الباقة المجانية) باسم `ndc-save`:
  `https://ndc-save.hassaneltamimy41.workers.dev`
- السرّان المضبوطان: `GH_TOKEN` و`CODES`. `EXTRA_PATHS` اختياري ومش مضبوط.
- صفحة لوحة التحكم الجديدة: `app/dash2.html` (نسخة تجريبية). الصفحة القديمة `app/dash.html` زي ما هي.
- المسارات: `GET /ping`, `GET /check?code=`, `GET /file?path=`, `POST /save`, `POST /del`.

### النشر بعد أي تعديل في `worker.js`

محتاج رمز Cloudflare API بصلاحية Workers Edit (محفوظ في الـvault باسم «Cloudflare token ndc worker deploy»، بينتهي ٦ ديسمبر ٢٠٢٧):

```bash
curl -X PUT "https://api.cloudflare.com/client/v4/accounts/<ACCOUNT_ID>/workers/scripts/ndc-save" \
  -H "Authorization: Bearer <CF_TOKEN>" \
  -F 'metadata={"main_module":"worker.js","compatibility_date":"2026-01-01"};type=application/json' \
  -F 'worker.js=@worker/worker.js;type=application/javascript+module'
```

### الصلاحيات وتواريخ التجديد

- رمز GitHub (fine-grained) على ريبو `ndc-transformers.github.io` بس، صلاحية Contents: Read and write.
  مملوك لتنظيم `ndc-transformers`، وبينتهي **٧ ديسمبر ٢٠٢٧** (التنظيم بيحدد ٣٦٦ يوم كحد أقصى). لازم يتجدد قبل التاريخ ده وإلا الحفظ بيقف.
- كود المهندس بيتغير بتغيير بصمته في `CODES` بس.

### توليد بصمة الكود

```bash
printf '%s' 'كود-المهندس' | sha256sum | cut -d' ' -f1
```

حط الناتج مكان `<بصمة الكود>` في `CODES`. تغيير كود مهندس = تغيير بصمته في `CODES` بس (من غير ما نلمس أي جهاز).

## اختبار سريع

```bash
# التأكد من كود
curl -H 'Origin: https://ndc-transformers.github.io' "https://ndc-save.hassaneltamimy41.workers.dev/check?code=<الكود>"

# قراءة ملف
curl -H 'Origin: https://ndc-transformers.github.io' "https://ndc-save.hassaneltamimy41.workers.dev/file?path=themes.txt"

# حفظ (content لازم base64)
curl -X POST "https://ndc-save.hassaneltamimy41.workers.dev/save" \
  -H 'Content-Type: application/json' \
  -H 'Origin: https://ndc-transformers.github.io' \
  -d '{"path":"themes.txt","content":"'$(printf 'تجربة' | base64)'","code":"كود-المهندس","message":"تجربة"}'

# حذف ملف (محتاج sha الحالي)
curl -X POST "https://ndc-save.hassaneltamimy41.workers.dev/del" \
  -H 'Content-Type: application/json' \
  -H 'Origin: https://ndc-transformers.github.io' \
  -d '{"path":"p12-123-0.txt","sha":"<SHA>","code":"كود-المهندس","message":"حذف صورة"}'
```

## تعديل صفحة لوحة التحكم

النسخة التجريبية `app/dash2.html` هي `app/dash.html` بعد استبدال قسم GitHub بالكامل بقسم «الخدمة (Worker)»:

```js
/* ---------- الخدمة (Worker) ---------- */
const W='https://ndc-save.hassaneltamimy41.workers.dev';
async function wpost(route,body){
 const r=await fetch(W+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,code:CODE()})});
 if(r.status===401)throw new Error('الكود غلط أو مش متسجل على الجهاز');
 if(r.status===429)throw new Error('محاولات كتير في وقت قصير، استنى شوية وحاول تاني');
 if(r.status===409)throw new Error('CONFLICT');
 if(!r.ok)throw new Error('الخدمة مش قادرة تحفظ ('+r.status+')');
 return r.json()}
async function getFile(path){
 const r=await fetch(W+'/file?path='+encodeURIComponent(path),{cache:'no-store'});
 if(r.status===400)throw new Error('مسار غير مسموح: '+path);
 if(!r.ok)throw new Error('تعذر القراءة ('+r.status+')');
 const j=await r.json();if(j.missing)return null;return{sha:j.sha,text:atob(j.b64)}}
async function putFile(path,text,sha,msg){
 const j=await wpost('/save',{path,content:btoa(text),sha:sha||undefined,message:msg});
 return j.sha}
async function delFile(path,msg){
 path=path.replace('.bin','.txt');const f=await getFile(path);if(!f)return;
 await wpost('/del',{path,sha:f.sha,message:msg})}
```

ملاحظة: `putFile` بياخد النص كما هو (نص ثنائي من `u2b()` أو JSON) وبيعمل `btoa` عليه، زي القديم بالظبط — مش `TextEncoder`.

في الواجهة: خانة «رمز GitHub» بقت «كود المهندس»، بتتحفظ في `localStorage.tf_eng_code` بدل `tf_gh_token`، والتحقق منها بـ`/check`. وفي الـCSP لازم يتضاف عنوان الخدمة في `connect-src`.

## الرجوع للطريقة القديمة

- نسخة تجريبية بس: امسح `app/dash2.html` — مفيش أي حاجة تانية بتتغير.
- إيقاف الحفظ بالكامل: امسح السر `CODES` من الخدمة (أو امسح الخدمة نفسها). الموقع نفسه مش بيتأثر.
- سحب الصلاحيات: امسح رمز GitHub من GitHub، ورمز Cloudflare API من لوحة Cloudflare.
- الرجوع للوحة القديمة: `app/dash.html` ما اتلمستش، فهي شغالة بطريقة رمز GitHub زي ما كانت.

## ملاحظات أمان

- الخدمة بتقبل الطلبات من `https://ndc-transformers.github.io` بس (Origin allowlist).
- حدود: ١٥٠ طلب في الساعة لكل IP، و٨٠ حفظ في الساعة لكل كود.
- المسارات المسموحة محددة (بيانات البرنامج والصور والصفحات)، ومفيش كتابة على أي ملف تاني.
- الرمز مش بيطلع للمتصفح أبدًا، وتغييره بيتم في مكان واحد.
- الكود نفسه مش بيتخزن — بصمته بس.
