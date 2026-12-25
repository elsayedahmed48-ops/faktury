{
const $ = id => document.getElementById(id), C = Core, esc = C.esc, KEY = 'faktury_v1';
const blank = () => ({ me: { days: 14 }, customers: {}, services: [], invoices: [], draft: null });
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
  $('sheet').innerHTML = C.svg(current);
  $('to').textContent = current.customer.email || '—'; $('copy').hidden = $('how').hidden = !current.customer.email;
  $('paid').textContent = current.paid ? 'إلغاء علامة مدفوعة' : 'تم الدفع'; $('del').textContent = 'حذف';
  go('show');
}
const pdfFile = () => new File([C.pdf(current)], 'Faktura_' + current.number.replace(/[^\w-]+/g, '-') + '.pdf', { type: 'application/pdf' });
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
$('paid').onclick = () => { current.paid = !current.paid; save(); show(current.id); };
$('del').onclick = () => {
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
  $('list').innerHTML = rows.map(i => `<button class="inv" data-id="${esc(i.id)}"><b dir="auto">${esc(i.customer.name)}</b><b dir="ltr">${C.money(C.total(i))}</b><span dir="ltr" style="text-align:right">${esc(i.number)}, ${C.date(i.issued)}</span><span class="${!i.paid && i.due < today ? 'bad' : ''}">${i.paid ? 'مدفوعة' : i.due < today ? 'متأخرة' : 'لم تُدفع'}</span></button>`).join('') || '<p class="msg">لا توجد فواتير.</p>';
}
$('q').oninput = drawList;
$('list').onclick = e => { const b = e.target.closest('[data-id]'); if (b) show(b.dataset.id); };

/* ---------- my details ---------- */
const MINE = ['ico', 'name', 'street', 'city', 'registry', 'account', 'issuer', 'phone', 'email', 'days'];
function drawMe() {
  MINE.forEach(k => $('m-' + k).value = db.me[k] ?? ''); say('m-msg', ''); $('m-err').textContent = ''; acct();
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
  db.me = { ...m, ico: C.normIco(m.ico) };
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
    if (!db.me.name) db.me = d.me;
    save(); drawMe(); toast(`تم استرجاع ${add.length} فاتورة`);
  } catch { toast('الملف ليس نسخة احتياطية صحيحة'); }
};

const today = C.isoLocal(new Date());
load(db.draft ? (db.draft.day === today ? db.draft : { ...db.draft, issued: today, due: C.addDays(today, +db.me.days || 14) }) : fresh());
go(db.me.name ? 'new' : 'me');
navigator.storage?.persist?.();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
}
