{
const $ = id => document.getElementById(id), C = Core, esc = C.esc, KEY = 'faktury_v1';
const blank = () => ({ me: { days: 14 }, customers: {}, services: [], invoices: [], images: {}, eet: { unit: '', pos: 'iPhone1' }, draft: null });
let db = blank(), current = null, armed = 0;
try { db = { ...blank(), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { }
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); return true; }
  catch { toast('تعذّر الحفظ على التليفون. احفظ نسخة احتياطية.'); return false; }
}
let tt; function toast(s) { $('toast').textContent = s; $('toast').hidden = false; clearTimeout(tt); tt = setTimeout(() => $('toast').hidden = true, 3500); }
function say(id, s, bad) { $(id).textContent = s; $(id).classList.toggle('bad', !!bad); }

const TITLES = { new: 'فاتورة جديدة', list: 'الفواتير', show: 'الفاتورة', me: 'بياناتي' };
function go(v) {
  for (const k in TITLES) $('v-' + k).hidden = k !== v;
  $('title').textContent = TITLES[v];
  document.querySelectorAll('nav button').forEach(b => b.dataset.v === (v === 'show' ? 'list' : v) ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  if (v === 'list') drawList(); if (v === 'me') drawMe(); if (v === 'new') drawNew();
  scrollTo(0, 0);
}
document.querySelector('nav').onclick = e => e.target.dataset.v && go(e.target.dataset.v);

/* ---------- new invoice ---------- */
const FIELDS = ['c-ico', 'c-name', 'c-street', 'c-city', 'c-dic', 'c-email', 'number', 'issued', 'delivered', 'due', 'pay', 'account', 'note'];
let items = [];
function fresh() {
  const t = C.isoLocal(new Date());
  return { 'c-ico': '', 'c-name': '', 'c-street': '', 'c-city': '', 'c-dic': '', 'c-email': '', number: '', issued: t, delivered: t, due: C.addDays(t, +db.me.days || 14), pay: 'transfer', account: db.me.account || '', note: '', items: [{ name: '', qty: '1', price: '' }] };
}
function load(d) { FIELDS.forEach(k => $(k).value = d[k] ?? (k === 'account' ? db.me.account || '' : '')); items = d.items.map(i => ({ ...i })); say('c-msg', ''); $('err').textContent = ''; drawItems(); sync(); }
function keep() { db.draft = { ...Object.fromEntries(FIELDS.map(k => [k, $(k).value])), items, day: C.isoLocal(new Date()) }; save(); }
function drawNew() {
  $('setup').hidden = !!db.me.name;
  const cs = Object.entries(db.customers);
  $('c-chips').innerHTML = $('c-ico').value ? '' : cs.slice(-6).reverse().map(([k, c]) => `<button type="button" data-c="${esc(k)}">${esc(c.name)}</button>`).join('');
  $('s-chips').innerHTML = db.services.map((s, i) => `<button type="button" data-s="${i}">${esc(s.name)}</button>`).join('');
}
function drawItems() {
  $('items').innerHTML = items.map((it, i) => `<div class="item"><label for="i-n${i}">وصف الخدمة بالتشيكية <bdi>Popis</bdi></label><textarea id="i-n${i}" data-i="${i}" data-k="name" rows="2">${esc(it.name)}</textarea>
  <div class="row"><div><label for="i-q${i}">الكمية</label><input id="i-q${i}" data-i="${i}" data-k="qty" inputmode="decimal" value="${esc(it.qty)}"></div><div><label for="i-p${i}">السعر <bdi>Kč</bdi></label><input id="i-p${i}" data-i="${i}" data-k="price" inputmode="decimal" value="${esc(it.price)}"></div></div>
  ${items.length > 1 ? `<button type="button" class="quiet bad" data-rm="${i}">حذف هذه الخدمة</button>` : ''}</div>`).join('');
}
const parsed = () => items.map(i => ({ name: i.name.trim(), qty: C.parseNum(i.qty), price: C.parseNum(i.price) }));
function sync() {
  const n = $('number').value.trim(), vs = C.varSymbol(n);
  $('vs').value = vs;
  const last = db.invoices[db.invoices.length - 1];
  if (vs.length > 10) say('n-msg', 'رمز الدفع أقصاه 10 أرقام. اختر رقم فاتورة أقصر.', true);
  else if (n && db.invoices.some(i => i.number === n)) say('n-msg', 'هذا الرقم مستخدم في فاتورة سابقة.', true);
  else say('n-msg', last ? 'آخر رقم استخدمته: ' + last.number : '');
  const cash = $('pay').value === 'cash', acc = $('account').value.trim();
  $('eet').hidden = !cash; $('acc-box').hidden = cash;
  if (!acc) say('acc-msg', 'اكتبه مرة واحدة ويُحفظ مع بياناتك.');
  else if (!C.toIban(acc)) say('acc-msg', 'رقم الحساب غير صحيح.', true);
  else say('acc-msg', (acc === db.me.account ? 'محفوظ.' : 'سيُحفظ هذا الرقم للفواتير القادمة.') + ' رمز QR للدفع سيظهر على الفاتورة.');
  $('sum').textContent = C.money(parsed().reduce((s, i) => s + (C.lineTotal(i) || 0), 0));
}
function fillCustomer(c) { for (const k of ['name', 'street', 'city', 'dic', 'email']) $('c-' + k).value = c[k] || ''; }
let seq = 0;
async function lookup(ico, msg, apply) {
  const my = ++seq;
  say(msg, 'جارٍ البحث في سجل ARES…');
  try {
    const a = await C.ares(ico);
    if (my !== seq) return;
    if (!a) return say(msg, 'لا توجد شركة بهذا الرقم في ARES.', true);
    apply(a);
  } catch { if (my === seq) say(msg, 'تعذّر الوصول إلى ARES. اكتب البيانات بنفسك أو أعد المحاولة.', true); }
}
$('c-ico').oninput = () => {
  const d = C.digits($('c-ico').value); seq++;
  drawNew();
  if (d.length < 8) return say('c-msg', '');
  if (!C.validIco(d)) return say('c-msg', 'رقم IČO غير صحيح.', true);
  const known = db.customers[d];
  fillCustomer(known || {});
  lookup(d, 'c-msg', a => {
    fillCustomer({ ...a, email: $('c-email').value });
    say('c-msg', a.ended ? 'تنبيه: الشركة مشطوبة من السجل بتاريخ ' + C.date(a.ended) : 'تم جلب البيانات من ARES.', !!a.ended);
    keep();
  });
};
$('c-chips').onclick = e => { const k = e.target.dataset.c; if (!k) return; const c = db.customers[k]; $('c-ico').value = c.ico || ''; fillCustomer(c); drawNew(); keep(); if (c.ico) $('c-ico').oninput(); };
$('s-chips').onclick = e => {
  const s = db.services[e.target.dataset.s]; if (!s) return;
  const it = { name: s.name, qty: '1', price: s.price };
  const i = items.findIndex(x => !x.name.trim());
  if (i >= 0) items[i] = it; else items.push(it);
  drawItems(); sync(); keep();
};
$('add').onclick = () => { items.push({ name: '', qty: '1', price: '' }); drawItems(); keep(); };
$('items').onclick = e => { if (e.target.dataset.rm) { items.splice(+e.target.dataset.rm, 1); drawItems(); sync(); keep(); } };
$('f').oninput = e => {
  const { i, k } = e.target.dataset; if (k) items[i][k] = e.target.value;
  if (e.target.id === 'issued' && $('issued').value) $('due').value = C.addDays($('issued').value, +db.me.days || 14);
  sync(); keep();
};
$('f').onsubmit = e => {
  e.preventDefault();
  const v = Object.fromEntries(FIELDS.map(k => [k, $(k).value.trim()])), its = parsed(), vs = C.varSymbol(v.number);
  const text = [v['c-name'], v['c-street'], v['c-city'], v['c-dic'], v.number, v.note, ...its.map(i => i.name)].join('\n');
  const err = !db.me.name ? 'أدخل بياناتك أولًا من صفحة «بياناتي».'
    : v['c-ico'] && !C.validIco(v['c-ico']) ? 'رقم IČO للزبون غير صحيح.'
    : !v['c-name'] || !v['c-city'] ? 'اكتب اسم الزبون وعنوانه.'
    : v['c-email'] && !/^\S+@\S+\.\S+$/.test(v['c-email']) ? 'إيميل الزبون غير صحيح.'
    : !v.number ? 'اكتب رقم الفاتورة.'
    : !vs ? 'رقم الفاتورة لازم يحتوي على أرقام.'
    : vs.length > 10 ? 'رمز الدفع أقصاه 10 أرقام.'
    : db.invoices.some(i => i.number === v.number) ? 'رقم الفاتورة مستخدم من قبل.'
    : !v.issued || !v.delivered || !v.due ? 'أكمل التواريخ.'
    : v.due < v.issued ? 'تاريخ الاستحقاق قبل تاريخ الإصدار.'
    : its.some(i => !i.name) ? 'اكتب وصف الخدمة.'
    : its.some(i => !(i.qty > 0) || !(i.price > 0)) ? 'راجع الكمية والسعر.'
    : v.pay === 'transfer' && !C.toIban(v.account) ? 'اكتب رقم حساب بنكي صحيح.'
    : C.unprintable(text) ? 'الفاتورة بالتشيكية: استخدم حروفًا لاتينية فقط.' : '';
  $('err').textContent = err; if (err) return;
  const ico = v['c-ico'] ? C.normIco(v['c-ico']) : '';
  const customer = { ico, name: v['c-name'], street: v['c-street'], city: v['c-city'], dic: v['c-dic'], email: v['c-email'] };
  if (v.pay === 'transfer') db.me.account = v.account; // a changed account becomes the default; old invoices keep their own copy
  const inv = { id: Date.now().toString(36), number: v.number, vs, issued: v.issued, delivered: v.delivered, due: v.due, pay: v.pay, note: v.note, items: its, customer, me: { ...db.me }, paid: false };
  db.invoices.push(inv);
  const ck = ico || customer.name; delete db.customers[ck]; db.customers[ck] = customer;
  for (const i of its) {
    const price = String(i.price).replace('.', ','), s = db.services.find(s => s.name === i.name);
    if (s) s.price = price; else db.services.push({ name: i.name, price });
  }
  db.draft = null;
  if (!save()) { db.invoices.pop(); return; }
  load(fresh()); show(inv.id);
};

/* ---------- one invoice ---------- */
function show(id) {
  current = db.invoices.find(i => i.id === id); armed = 0;
  $('sheet').innerHTML = C.svg(full(current));
  $('to').textContent = current.customer.email || '—'; $('copy').hidden = $('how').hidden = !current.customer.email;
  $('paid').textContent = current.paid ? 'إلغاء علامة مدفوعة' : 'تم الدفع'; $('del').textContent = 'حذف';
  go('show'); drawEet(true);
}
const pdfFile = () => new File([C.pdf(full(current))], 'Faktura_' + current.number.replace(/[^\w-]+/g, '-') + '.pdf', { type: 'application/pdf' });
function download(f) { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
async function share(data) {
  if (navigator.canShare?.(data)) { try { await navigator.share(data); return true; } catch (e) { if (e.name === 'AbortError') return true; } }
  return false;
}
function copyMail() { return navigator.clipboard?.writeText(current.customer.email).then(() => toast('تم نسخ الإيميل')).catch(() => { }); }
$('copy').onclick = copyMail;
$('send').onclick = async () => {
  const m = C.mail(current), f = pdfFile();
  if (current.customer.email) copyMail(); // not awaited: share() must stay inside this tap
  if (await share({ files: [f], title: m.subject, text: m.body })) return;
  download(f);
  location.href = `mailto:${encodeURIComponent(current.customer.email)}?subject=${encodeURIComponent(m.subject)}&body=${encodeURIComponent(m.body)}`;
  toast('تم تنزيل الفاتورة. أرفقها بالرسالة قبل الإرسال.');
};
$('save').onclick = async () => { const f = pdfFile(); if (!await share({ files: [f] })) download(f); };
$('paid').onclick = () => {
  current.paid = !current.paid; save(); show(current.id);
  if (current.paid && current.pay === 'cash' && C.isoLocal(new Date()) >= Eet.START && !lastEet(current)) toast('لا تنسَ تسجيل الكاش في EET');
};
$('del').onclick = () => {
  if ((current.eet || []).some(r => !r.test)) return toast('الفاتورة مسجلة في EET ولا يمكن حذفها. استخدم إلغاء التسجيل.');
  if (!armed) { armed = 1; $('del').textContent = 'اضغط مرة ثانية للحذف النهائي'; return; }
  db.invoices = db.invoices.filter(i => i !== current); save(); go('list');
};
$('dup').onclick = () => {
  const c = current.customer, d = fresh();
  load({ ...d, 'c-ico': c.ico, 'c-name': c.name, 'c-street': c.street, 'c-city': c.city, 'c-dic': c.dic, 'c-email': c.email, pay: current.pay, note: current.note,
    items: current.items.map(i => ({ name: i.name, qty: String(i.qty).replace('.', ','), price: String(i.price).replace('.', ',') })) });
  keep(); go('new');
};

/* ---------- list ---------- */
function drawList() {
  const y = String(new Date().getFullYear()), q = $('q').value.trim().toLowerCase();
  const sum = db.invoices.filter(i => i.issued.startsWith(y)).reduce((s, i) => s + C.total(i), 0);
  $('year').innerHTML = `إجمالي فواتير ${y}: <bdi dir="ltr">${C.money(sum)}</bdi>`;
  const rows = db.invoices.filter(i => (i.number + ' ' + i.customer.name).toLowerCase().includes(q)).reverse();
  const today = C.isoLocal(new Date());
  $('list').innerHTML = rows.map(i => `<button class="inv" data-id="${esc(i.id)}"><b dir="auto">${esc(i.customer.name)}</b><b dir="ltr">${C.money(C.total(i))}</b><span dir="ltr" style="text-align:right">${esc(i.number)}, ${C.date(i.issued)}</span><span class="${!i.paid && i.due < today ? 'bad' : ''}">${i.paid ? 'مدفوعة' : i.due < today ? 'متأخرة' : 'لم تُدفع'}${['pending', 'rejected'].includes(lastEet(i)?.status) ? '، <b class="bad">EET لم يكتمل</b>' : ''}</span></button>`).join('') || '<p class="msg">لا توجد فواتير.</p>';
}
$('q').oninput = drawList;
$('list').onclick = e => { const b = e.target.closest('[data-id]'); if (b) show(b.dataset.id); };

/* ---------- my details ---------- */
const MINE = ['ico', 'name', 'street', 'city', 'registry', 'account', 'issuer', 'phone', 'email', 'days'];
function drawMe() {
  MINE.forEach(k => $('m-' + k).value = db.me[k] ?? ''); say('m-msg', ''); $('m-err').textContent = ''; acct(); clearPad(); drawMarks(); drawLink();
  $('svcs').innerHTML = db.services.map((s, i) => `<div class="svc"><span>${esc(s.name)}, ${esc(s.price)} Kč</span><button class="quiet bad" data-d="${i}">حذف</button></div>`).join('') || '<p class="msg">تُحفظ الخدمات تلقائيًا مع أول فاتورة.</p>';
}
function acct() { const a = $('m-account').value.trim(); say('a-msg', a && !C.toIban(a) ? 'رقم الحساب غير صحيح.' : a ? 'صحيح. سيظهر رمز QR Platba على الفاتورة.' : '', a && !C.toIban(a)); }
$('m-account').oninput = acct;
$('m-ico').oninput = () => {
  const d = C.digits($('m-ico').value); seq++;
  if (d.length < 8) return say('m-msg', '');
  if (!C.validIco(d)) return say('m-msg', 'رقم IČO غير صحيح.', true);
  lookup(d, 'm-msg', a => {
    for (const k of ['name', 'street', 'city', 'registry']) $('m-' + k).value = a[k];
    say('m-msg', a.vat ? 'تنبيه: هذا الرقم مسجل في ضريبة DPH حسب ARES. هذا التطبيق لغير المسجلين فقط.' : 'تم جلب البيانات من ARES.', a.vat);
  });
};
$('m').onsubmit = e => {
  e.preventDefault();
  const m = Object.fromEntries(MINE.map(k => [k, $('m-' + k).value.trim()]));
  const err = !C.validIco(m.ico) ? 'رقم IČO غير صحيح.' : !m.name || !m.city ? 'اكتب الاسم والعنوان.' : m.account && !C.toIban(m.account) ? 'رقم الحساب غير صحيح.'
    : C.unprintable(MINE.map(k => m[k]).join('\n')) ? 'استخدم حروفًا لاتينية فقط.' : !/^\d{1,3}$/.test(m.days) ? 'اكتب مدة السداد بالأيام.' : '';
  $('m-err').textContent = err; if (err) return;
  db.me = { ...m, ico: C.normIco(m.ico), sign: db.me.sign, stamp: db.me.stamp };
  if (save()) { if (!db.draft) load(fresh()); else { $('account').value = db.me.account; sync(); keep(); } toast('تم الحفظ'); go('new'); }
};
$('svcs').onclick = e => { const i = e.target.dataset.d; if (i !== undefined) { db.services.splice(+i, 1); save(); drawMe(); } };
$('bak').onclick = async () => { const f = new File([JSON.stringify(db)], `faktury-zaloha-${C.isoLocal(new Date())}.json`, { type: 'application/json' }); if (!await share({ files: [f] })) download(f); };
$('res').onclick = () => $('file').click();
$('file').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (!Array.isArray(d.invoices) || !Array.isArray(d.services) || !d.me) throw 0;
    // merge: never lose invoices already on this phone
    const have = new Set(db.invoices.map(i => i.id)), add = d.invoices.filter(i => !have.has(i.id));
    db.invoices = [...db.invoices, ...add].sort((a, b) => a.issued < b.issued ? -1 : a.issued > b.issued ? 1 : 0);
    db.customers = { ...d.customers, ...db.customers };
    db.services = [...db.services, ...d.services.filter(s => !db.services.some(x => x.name === s.name))];
    db.images = { ...d.images, ...db.images };
    if (!db.me.name) db.me = d.me;
    save(); drawMe(); toast(`تم استرجاع ${add.length} فاتورة`);
  } catch { toast('الملف ليس نسخة احتياطية صحيحة'); }
};

/* ---------- EET ---------- */
let cert = null, busy = false, eetArmed = false, eetNow = '';
// Records made with a test certificate stop counting once a real one is installed.
const lastEet = inv => (inv.eet || []).filter(r => !cert || r.test === cert.test).pop();
const when = iso => { const [d, t] = iso.split('T'); return C.date(d) + ' ' + t.slice(0, 5); };
const localInput = d => Eet.stamp(d).slice(0, 16);
const WHY = { network: 'لا يوجد اتصال بالخادم.', answer: 'رد غير مفهوم من الخادم.', uuid: 'رد غير مطابق من الخادم.' };
function drawEet(open) {
  const r = lastEet(current), cash = current.pay === 'cash';
  if (open) { eetNow = localInput(new Date()); $('e-at').value = eetNow; const h = C.total(current); $('e-sum').value = String((cash ? Math.round(h / 100) * 100 : h) / 100).replace('.', ','); $('e-err').textContent = ''; $('e-box').hidden = !cash && !r; }
  $('e-open').hidden = !$('e-box').hidden;
  eetArmed = false;
  const test = r?.test ? ' (تجريبي، غير رسمي)' : '', sum = r && `<bdi dir="ltr">${C.money(r.sum)}</bdi>`;
  $('e-state').innerHTML = !cert ? 'اربط شهادة EET أولًا من صفحة «بياناتي».'
    : !r ? 'لم تُسجل بعد. سجّلها لحظة استلام المبلغ.'
    : r.status === 'ok' ? `${r.sum < 0 ? 'تم إلغاء التسجيل' : 'مسجلة'}${test}: ${sum}، ${when(r.at)}<br>كود التأكيد <bdi>POK</bdi>: <bdi dir="ltr" style="overflow-wrap:anywhere">${esc(r.pok)}</bdi>${r.warn ? `<br><span class="bad">تنبيه من EET: <bdi dir="ltr">${esc(r.warn)}</bdi></span>` : ''}`
    : `<span class="bad">${r.sum < 0 ? 'الإلغاء' : 'التسجيل'} لم يكتمل${test}: ${sum}، ${when(r.at)}. ${WHY[r.err] || `<bdi dir="ltr">${esc(r.err || '')}</bdi>`}</span> المهلة القانونية 48 ساعة من استلام المبلغ.`;
  const fresh = !r || (r.status === 'ok' && r.sum < 0);
  $('e-form').hidden = !cert || !fresh;
  $('e-send').hidden = !cert; $('e-send').disabled = busy;
  $('e-send').className = r && r.status === 'ok' && r.sum > 0 ? 'bad' : 'main';
  $('e-send').textContent = busy ? 'جارٍ الإرسال…' : fresh ? 'تسجيل في EET' : r.status === 'ok' ? 'إلغاء التسجيل (storno)' : 'إعادة الإرسال';
}
async function push(inv, r) {
  if (busy) return; busy = true;
  if (current === inv) drawEet();
  try {
    const first = !r.tried, sending = { ...r };
    r.tried = true;
    if (first && !save()) { inv.eet.pop(); return; } // must be on disk before it leaves the phone
    const a = await Eet.send(sending, cert);
    Object.assign(r, { status: a.status, pok: a.pok, got: a.got, err: a.err, warn: a.warn });
    if (r.status === 'ok') inv.paid = r.sum > 0;
    save();
  } finally { busy = false; if (current === inv) { $('paid').textContent = inv.paid ? 'إلغاء علامة مدفوعة' : 'تم الدفع'; drawEet(); } }
}
$('e-open').onclick = () => { $('e-box').hidden = false; drawEet(); };
$('e-at').oninput = $('e-sum').oninput = () => { if (eetArmed) drawEet(); };
$('e-send').onclick = () => {
  const inv = current, r = lastEet(inv);
  $('e-err').textContent = '';
  if (r && r.status !== 'ok') return push(inv, r);
  let sum, at;
  if (r && r.sum > 0) { sum = -r.sum; at = Eet.stamp(new Date()); }
  else {
    const n = C.parseNum($('e-sum').value), v = $('e-at').value, d = v === eetNow ? new Date() : new Date(v);
    sum = Math.round(n * 100); at = v && Eet.stamp(d);
    const err = !Eet.okUnit(db.eet.unit) || !Eet.okPos(db.eet.pos) ? 'أكمل بيانات ربط EET في صفحة «بياناتي».'
      : !(sum > 0) || sum >= 1e10 ? 'راجع المبلغ.' : !v ? 'اكتب وقت استلام المبلغ.' : d > new Date() ? 'وقت الاستلام في المستقبل.'
      : !cert.test && at.slice(0, 10) < Eet.START ? 'التسجيل في EET يبدأ من 1. 1. 2027.' : new Date(cert.until) < new Date() ? 'انتهت صلاحية الشهادة. ركّب شهادة جديدة.' : '';
    if (err) { $('e-err').textContent = err; return; }
  }
  if (!eetArmed) { eetArmed = true; $('e-send').textContent = `اضغط للتأكيد: ${sum < 0 ? 'إلغاء' : 'إرسال'} ${C.money(Math.abs(sum))} ${cert.test ? 'لخادم الاختبار' : 'لمصلحة الضرائب'}`; return; }
  const rec = { at, sum, eic: cert.eic, unit: r ? r.unit : db.eet.unit, pos: r ? r.pos : db.eet.pos, num: Eet.saleNumber(inv), test: cert.test, status: 'pending', err: 'network' };
  inv.eet = [...(inv.eet || []), rec];
  push(inv, rec);
};
async function resend() { // finish what the user already confirmed but the network interrupted
  if (!cert || !navigator.onLine) return;
  for (const inv of db.invoices) { const r = lastEet(inv); if (r?.status === 'pending' && r.test === cert.test) await push(inv, r); }
}
addEventListener('online', resend);
function drawLink() {
  $('ec-unit').value = db.eet.unit; $('ec-pos').value = db.eet.pos; $('ec-pass').value = ''; $('ec-file').value = ''; $('ec-err').textContent = '';
  $('ec-test').hidden = $('ec-del').hidden = !cert; $('ec-del').textContent = 'حذف الشهادة من التليفون';
  if (!cert) return say('ec-state', 'غير مربوط. تحتاج شهادة ورقم وحدة تسجيل من بوابة MOJE daně (DIS+). الشهادة تبقى على هذا التليفون ولا تدخل في النسخة الاحتياطية.');
  const left = Math.floor((new Date(cert.until) - new Date()) / 864e5);
  say('ec-state', `${cert.test ? 'شهادة تجريبية' : 'مربوط'}: ${cert.eic}، صالحة حتى ${C.date(cert.until.slice(0, 10))}.${left < 30 ? ' جددها الآن من بوابة MOJE daně.' : ''}`, left < 30);
}
$('ec-save').onclick = async () => {
  const f = $('ec-file').files[0], pass = $('ec-pass').value.trim(), unit = $('ec-unit').value.trim(), pos = $('ec-pos').value.trim();
  const err = !Eet.okUnit(unit) ? 'رقم وحدة التسجيل غير صحيح. انسخه من بوابة MOJE daně (آخر رقم فيه 1 أو 2 أو 3 أو 4).' : !Eet.okPos(pos) ? 'اسم الجهاز بحروف لاتينية وأرقام فقط.'
    : !f && !cert ? 'اختر ملف الشهادة.' : f && !pass ? 'اكتب كلمة سر الشهادة.' : '';
  $('ec-err').textContent = err; if (err) return;
  if (f) {
    try { cert = await Eet.importP12(await f.arrayBuffer(), pass); }
    catch (e) { $('ec-err').textContent = { password: 'كلمة سر الشهادة غير صحيحة.', notEet: 'هذه ليست شهادة EET 2.0.', expired: 'الشهادة منتهية.', file: 'الملف ليس شهادة صحيحة.' }[e.message] || 'تعذّر حفظ الشهادة على التليفون.'; return; }
  }
  db.eet = { unit, pos }; save(); drawLink(); toast('تم حفظ الربط');
};
$('ec-test').onclick = async () => {
  if (!Eet.okUnit(db.eet.unit) || !Eet.okPos(db.eet.pos)) { $('ec-err').textContent = 'احفظ الربط أولًا.'; return; }
  $('ec-err').textContent = ''; $('ec-test').disabled = true;
  const a = await Eet.send({ at: Eet.stamp(new Date()), sum: 100, eic: cert.eic, unit: db.eet.unit, pos: db.eet.pos, num: 'TEST' }, cert, true);
  $('ec-test').disabled = false;
  if (a.status === 'checked') say('ec-state', 'الاتصال سليم. لم تُسجل أي عملية.' + (a.warn ? ' تنبيه: ' + a.warn : ''));
  else $('ec-err').textContent = 'فشل الاختبار. ' + (WHY[a.err] || a.err || '');
};
$('ec-del').onclick = async () => {
  if (!$('ec-del').textContent.includes('مرة ثانية')) { $('ec-del').textContent = 'اضغط مرة ثانية لحذف الشهادة'; return; }
  await Eet.dropCert(); cert = null; drawLink(); toast('تم حذف الشهادة');
};
Eet.getCert().then(c => { cert = c || null; if (!$('v-me').hidden) drawLink(); if (current) drawEet(); return resend(); });

/* ---------- signature and stamp ---------- */
// Images live once in db.images; invoices only keep the id, so old invoices stay as issued and storage stays small.
const full = inv => ({ ...inv, me: { ...inv.me, sign: db.images[inv.me.sign], stamp: db.images[inv.me.stamp] } });
const MARKS = { sign: 'الإمضاء', stamp: 'الختم' };
function setMark(kind, img) {
  const old = db.me[kind], id = img && Date.now().toString(36);
  if (img) db.images[id] = img;
  db.me[kind] = id || undefined;
  const dropped = old && !db.invoices.some(i => i.me[kind] === old) ? db.images[old] : null;
  if (dropped) delete db.images[old];
  if (!save()) { if (img) delete db.images[id]; if (dropped) db.images[old] = dropped; db.me[kind] = old; return; }
  drawMarks(); toast(img ? `تم حفظ ${MARKS[kind]}` : `تم حذف ${MARKS[kind]}`);
}
function drawMarks() {
  $('marks').innerHTML = Object.keys(MARKS).filter(k => db.images[db.me[k]]).map(k => `<div class="mark"><b>${MARKS[k]}</b><button class="quiet bad" data-x="${k}">حذف</button><img alt="" src="${esc(db.images[db.me[k]].d)}"></div>`).join('');
}
$('marks').onclick = e => { if (e.target.dataset.x) setMark(e.target.dataset.x, null); };
// crop to the visible ink and shrink; null when there is none
function crop(cv) {
  const { width: W, height: H } = cv, px = cv.getContext('2d').getImageData(0, 0, W, H).data;
  let a = W, b = H, c = -1, d = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (px[(y * W + x) * 4 + 3] > 90) { if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > d) d = y; }
  if (c - a < 8 || d - b < 3) return null;
  a = Math.max(0, a - 3); b = Math.max(0, b - 3); c = Math.min(W - 1, c + 3); d = Math.min(H - 1, d + 3);
  const w = c - a + 1, h = d - b + 1, k = Math.min(1, 480 / Math.max(w, h)), o = document.createElement('canvas');
  o.width = Math.max(1, Math.round(w * k)); o.height = Math.max(1, Math.round(h * k));
  o.getContext('2d').drawImage(cv, a, b, w, h, 0, 0, o.width, o.height);
  return { d: o.toDataURL('image/png'), w: o.width, h: o.height };
}
// photo -> ink on transparent: compare each pixel with the paper brightness around it, so shadows vanish
async function clean(file) {
  const im = new Image(); im.src = URL.createObjectURL(file);
  try { await im.decode(); } finally { URL.revokeObjectURL(im.src); }
  const k = Math.min(1, 900 / Math.max(im.naturalWidth, im.naturalHeight)), cv = document.createElement('canvas');
  const W = cv.width = Math.round(im.naturalWidth * k), H = cv.height = Math.round(im.naturalHeight * k), x2 = cv.getContext('2d');
  x2.fillStyle = '#fff'; x2.fillRect(0, 0, W, H); x2.drawImage(im, 0, 0, W, H);
  const id = x2.getImageData(0, 0, W, H), p = id.data, N = 10, grid = [];
  const low = i => Math.min(p[i], p[i + 1], p[i + 2]);
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const v = [];
    for (let y = Math.floor(r * H / N); y < (r + 1) * H / N; y += 3) for (let x = Math.floor(c * W / N); x < (c + 1) * W / N; x += 3) v.push(low((Math.min(y, H - 1) * W + Math.min(x, W - 1)) * 4));
    v.sort((a, b) => a - b); grid.push(v[Math.floor(v.length * .85)]);
  }
  const at = (r, c) => grid[Math.min(N - 1, Math.max(0, r)) * N + Math.min(N - 1, Math.max(0, c))];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const gy = (y + .5) * N / H - .5, gx = (x + .5) * N / W - .5, r = Math.floor(gy), c = Math.floor(gx), fy = gy - r, fx = gx - c;
    const bg = Math.max(40, (at(r, c) * (1 - fx) + at(r, c + 1) * fx) * (1 - fy) + (at(r + 1, c) * (1 - fx) + at(r + 1, c + 1) * fx) * fy);
    const i = (y * W + x) * 4;
    p[i + 3] = 255 * Math.min(1, Math.max(0, (.84 - low(i) / bg) / .22));
    for (let j = 0; j < 3; j++) p[i + j] = Math.min(255, p[i + j] * 235 / bg);
  }
  x2.putImageData(id, 0, 0);
  return crop(cv);
}
let pick = '';
document.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => { pick = b.dataset.pick; $('img').click(); });
$('img').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { const m = await clean(f); m ? setMark(pick, m) : toast('لم أجد شيئًا واضحًا في الصورة. صوّره على ورقة بيضاء.'); }
  catch { toast('تعذّر فتح الصورة'); }
};
const pad = $('pad'), ink = pad.getContext('2d'); let pt = null;
function clearPad() {
  const r = devicePixelRatio || 1; pad.width = pad.clientWidth * r; pad.height = pad.clientHeight * r;
  ink.scale(r, r); ink.lineWidth = 2.6; ink.lineCap = ink.lineJoin = 'round'; ink.strokeStyle = '#1b2f73';
}
const pos = e => { const r = pad.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
pad.onpointerdown = e => { e.preventDefault(); pad.setPointerCapture(e.pointerId); const p = pos(e); pt = { p, m: p }; };
pad.onpointermove = e => {
  if (!pt) return;
  const p = pos(e), m = [(pt.p[0] + p[0]) / 2, (pt.p[1] + p[1]) / 2];
  ink.beginPath(); ink.moveTo(...pt.m); ink.quadraticCurveTo(...pt.p, ...m); ink.stroke(); pt = { p, m };
};
pad.onpointerup = pad.onpointercancel = () => pt = null;
$('pad-no').onclick = clearPad;
$('pad-ok').onclick = () => { const m = crop(pad); if (!m) return toast('ارسم إمضاءك أولًا'); setMark('sign', m); clearPad(); };

const today = C.isoLocal(new Date());
load(db.draft ? (db.draft.day === today ? db.draft : { ...db.draft, issued: today, due: C.addDays(today, +db.me.days || 14) }) : fresh());
go(db.me.name ? 'new' : 'me');
navigator.storage?.persist?.();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
}
