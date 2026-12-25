// Invoice logic: validation, ARES parsing, QR Platba, page layout, PDF. No DOM access except jsPDF/qrcode globals.
const Core = (() => {
  const digits = s => String(s || '').replace(/\D/g, '');
  const normIco = s => digits(s).padStart(8, '0');
  function validIco(s) {
    const d = digits(s);
    if (!d || d.length > 8) return false;
    const c = normIco(d);
    if (c === '00000000') return false;
    let sum = 0;
    for (let i = 0; i < 7; i++) sum += +c[i] * (8 - i);
    return (11 - sum % 11) % 10 === +c[7];
  }
  // Czech account "prefix-number/bank" (or a CZ IBAN) -> IBAN, or null when invalid
  const mod97 = s => { let r = 0; for (const ch of s) r = (r * 10 + +ch) % 97; return r; };
  function toIban(acc) {
    const a = String(acc || '').replace(/\s/g, '').toUpperCase();
    if (/^CZ\d{22}$/.test(a)) return mod97(a.slice(4) + '1235' + a.slice(2, 4)) === 1 ? a : null;
    const m = a.match(/^(?:(\d{1,6})-)?(\d{2,10})\/(\d{4})$/);
    if (!m) return null;
    const pre = (m[1] || '').padStart(6, '0'), num = m[2].padStart(10, '0');
    const w = [6, 3, 7, 9, 10, 5, 8, 4, 2, 1];
    const ok = (s, ws) => [...s].reduce((t, c, i) => t + c * ws[i], 0) % 11 === 0;
    if (!ok(num, w) || !ok(pre, w.slice(4))) return null;
    const bban = m[3] + pre + num;
    return 'CZ' + String(98 - mod97(bban + '123500')).padStart(2, '0') + bban;
  }
  const varSymbol = number => digits(number);

  const COURTS = { MSPH: 'Městským soudem v Praze', KSBR: 'Krajským soudem v Brně', KSOS: 'Krajským soudem v Ostravě',
    KSPL: 'Krajským soudem v Plzni', KSCB: 'Krajským soudem v Českých Budějovicích',
    KSHK: 'Krajským soudem v Hradci Králové', KSUL: 'Krajským soudem v Ústí nad Labem' };
  function parseAres(j) {
    const t = (j.sidlo && j.sidlo.textovaAdresa) || '';
    const cut = t.lastIndexOf(', ');
    const street = cut > 0 ? t.slice(0, cut) : '';
    const city = (cut > 0 ? t.slice(cut + 2) : t).replace(/^(\d{3})(\d{2}) /, '$1 $2 ');
    const reg = j.seznamRegistraci || {};
    const vr = (j.dalsiUdaje || []).find(d => d.spisovaZnacka);
    let registry = '';
    if (vr) {
      const [mark, court] = vr.spisovaZnacka.split('/');
      registry = `Zapsáno ve veřejném rejstříku vedeném ${COURTS[court] || court || 'soudem'}, sp. zn. ${mark}`;
    } else if (reg.stavZdrojeRzp === 'AKTIVNI') registry = 'Fyzická osoba zapsaná v živnostenském rejstříku.';
    return { ico: j.ico, name: j.obchodniJmeno || '', street, city, dic: j.dic || '', registry,
      vat: reg.stavZdrojeDph === 'AKTIVNI', ended: j.datumZaniku || '' };
  }
  async function ares(ico) {
    const r = await fetch('https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty/' + normIco(ico));
    if (r.status === 404) return null;
    if (!r.ok) throw new Error('ARES ' + r.status);
    return parseAres(await r.json());
  }

  function parseNum(s) {
    const c = String(s ?? '').replace(/[\s\u00a0\u202f]/g, '').replace(',', '.');
    return /^\d+(\.\d+)?$/.test(c) ? +c : NaN;
  }
  // amounts are integer hellers
  const lineTotal = it => Math.round(it.qty * it.price * 100 + 1e-6);
  const total = inv => inv.items.reduce((s, it) => s + lineTotal(it), 0);
  const money = h => {
    const [a, b] = (h / 100).toFixed(2).split('.');
    return a.replace(/\B(?=(\d{3})+$)/g, '\u00a0') + ',' + b + '\u00a0Kč';
  };
  const date = iso => { const [y, m, d] = iso.split('-'); return `${+d}. ${+m}. ${y}`; };
  const isoLocal = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  function addDays(iso, n) { const [y, m, d] = iso.split('-').map(Number); return isoLocal(new Date(y, m - 1, d + n)); }

  const ascii = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '').replace(/[*%]/g, ' ').trim();
  function spayd(inv) {
    const iban = toIban(inv.me.account);
    if (!iban || inv.pay !== 'transfer') return null;
    const p = ['SPD*1.0', 'ACC:' + iban, 'AM:' + (total(inv) / 100).toFixed(2), 'CC:CZK', 'DT:' + inv.due.replace(/-/g, '')];
    if (inv.vs) p.push('X-VS:' + inv.vs);
    p.push('MSG:' + ascii('Faktura ' + inv.number).slice(0, 60));
    return p.join('*');
  }
  // characters the embedded font cannot print (e.g. Arabic)
  const unprintable = s => /[^\x20-\x7e\u00a0-\u017f\u2010-\u2015\u2018-\u201e\u2022\u2026\u202f\u20ac\n]/.test(s || '');

  // One layout drawn on two back ends (PDF and SVG preview). Units: mm on A4.
  function layout(inv, g) {
    const L = 18, R = 192, INK = '#16202b', MUTE = '#5d6873', ACC = '#0b5d4e', LINE = '#c9d0d6';
    let page = 1;
    const T = (s, x, y, o = {}) => g.text(String(s), x, y, { size: 10, color: INK, ...o });
    const wrap = (s, w, size, bold) => g.wrap(String(s), w, size, bold);
    T('Faktura', L, 27, { size: 25, bold: true, color: ACC });
    T('č. ' + inv.number, R, 26, { size: 15, bold: true, align: 'right' });
    g.line(L, 33, R, 33, ACC, 0.7);
    const party = (label, p, x, extra) => {
      let y = 42;
      T(label, x, y, { size: 9, color: MUTE }); y += 6.5;
      for (const l of wrap(p.name, 80, 12, true)) { T(l, x, y, { size: 12, bold: true }); y += 5.4; }
      for (const s of [p.street, p.city]) if (s) for (const l of wrap(s, 80, 10)) { T(l, x, y); y += 4.9; }
      y += 1.6;
      if (p.ico) { T('IČO: ' + p.ico, x, y); y += 4.9; }
      if (p.dic) { T('DIČ: ' + p.dic, x, y); y += 4.9; }
      for (const s of extra) if (s[0]) for (const l of wrap(s[0], 80, s[1] || 9, s[2])) { T(l, x, y, { size: s[1] || 9, bold: s[2], color: s[2] ? INK : MUTE }); y += 4.6; }
      return y;
    };
    const me = inv.me;
    const y1 = party('Dodavatel', { ...me, dic: '' }, L, [['Nejsem plátce DPH', 10, true], [me.registry, 8.5], [[me.phone, me.email].filter(Boolean).join('   '), 9]]);
    const y2 = party('Odběratel', inv.customer, 110, []);
    let y = Math.max(y1, y2) + 5;
    // dates and payment block
    const left = [['Datum vystavení', date(inv.issued)], ['Datum dodání', date(inv.delivered)], ['Datum splatnosti', date(inv.due), true]];
    const right = inv.pay === 'transfer'
      ? [['Způsob úhrady', 'Bankovním převodem'], ['Číslo účtu', me.account, true], ['Variabilní symbol', inv.vs, true]]
      : [['Způsob úhrady', 'V hotovosti'], ['Variabilní symbol', inv.vs]];
    g.rect(L, y, R - L, 23, '#eef4f2');
    left.forEach((r, i) => { T(r[0], L + 4, y + 7 + i * 5.8, { color: MUTE }); T(r[1], L + 40, y + 7 + i * 5.8, { bold: r[2] }); });
    right.forEach((r, i) => { T(r[0], 110, y + 7 + i * 5.8, { color: MUTE }); T(r[1], 145, y + 7 + i * 5.8, { bold: r[2], size: String(r[1]).length > 24 ? 8.5 : 10 }); });
    y += 33;
    // items
    const head = () => {
      T('Popis služby', L, y, { size: 9, color: MUTE });
      T('Množství', 128, y, { size: 9, color: MUTE, align: 'right' });
      T('Cena za jednotku', 160, y, { size: 9, color: MUTE, align: 'right' });
      T('Celkem', R, y, { size: 9, color: MUTE, align: 'right' });
      g.line(L, y + 2.5, R, y + 2.5, INK, 0.3); y += 8.5;
    };
    const room = h => { if (y + h > 280) { g.page(); page++; y = 22; return true; } return false; };
    head();
    for (const it of inv.items) {
      const ls = wrap(it.name, 90, 10);
      if (room(ls.length * 4.9 + 4)) head();
      T(String(it.qty).replace('.', ','), 128, y, { align: 'right' });
      T(money(Math.round(it.price * 100)), 160, y, { align: 'right' });
      T(money(lineTotal(it)), R, y, { align: 'right' });
      for (const l of ls) { T(l, L, y); y += 4.9; }
      g.line(L, y - 1.2, R, y - 1.2, LINE, 0.2); y += 4.4;
    }
    const code = spayd(inv), marks = [me.sign, me.stamp].filter(m => m && m.d);
    room(marks.length ? 64 : code ? 58 : 38);
    y += 5;
    T('Celkem k úhradě', 110, y + 2, { size: 11, color: MUTE });
    T(money(total(inv)), R, y + 3, { size: 18, bold: true, color: ACC, align: 'right' });
    if (code) {
      const q = qrcode(0, 'M'); q.addData(code); q.make();
      const n = q.getModuleCount(), s = 36 / n;
      for (let r = 0; r < n; r++) for (let c = 0; c < n;) {
        if (!q.isDark(r, c)) { c++; continue; }
        let e = c; while (e < n && q.isDark(r, e)) e++;
        g.rect(L + c * s, y - 4 + r * s, (e - c) * s, s + 0.02, '#000000'); c = e;
      }
      T('QR Platba', L, y + 37, { size: 9, color: MUTE });
    }
    T('Vystavil: ' + (me.issuer || me.name), 110, y + 24, { size: 9, color: MUTE });
    // signature and stamp side by side under the issuer's name
    marks.forEach((m, i) => {
      const k = Math.min(40 / m.w, 26 / m.h), w = m.w * k, h = m.h * k;
      g.image(m.d, 110 + i * 42 + (marks.length > 1 ? (40 - w) / 2 : 0), y + 27 + (26 - h) / 2, w, h);
    });
    y += marks.length ? 60 : code ? 44 : 32;
    if (inv.note) for (const l of wrap(inv.note, R - L, 9.5)) { room(6); T(l, L, y, { size: 9.5 }); y += 4.8; }
    return page;
  }

  function newDoc() {
    const d = new jspdf.jsPDF({ unit: 'mm', format: 'a4', compress: true });
    d.addFileToVFS('r.ttf', FONT_REG); d.addFont('r.ttf', 'F', 'normal');
    d.addFileToVFS('b.ttf', FONT_BOLD); d.addFont('b.ttf', 'F', 'bold');
    return d;
  }
  const wrapper = d => (s, w, size, bold) => { d.setFont('F', bold ? 'bold' : 'normal'); d.setFontSize(size); return d.splitTextToSize(s, w); };
  function pdf(inv) {
    const d = newDoc();
    d.setProperties({ title: 'Faktura ' + inv.number, author: inv.me.name });
    layout(inv, {
      wrap: wrapper(d), page: () => d.addPage(),
      text(s, x, y, o) { d.setFont('F', o.bold ? 'bold' : 'normal'); d.setFontSize(o.size); d.setTextColor(o.color); d.text(s, x, y, { align: o.align || 'left' }); },
      line(a, b, c, e, col, w) { d.setDrawColor(col); d.setLineWidth(w); d.line(a, b, c, e); },
      rect(x, y, w, h, col) { d.setFillColor(col); d.rect(x, y, w, h, 'F'); },
      image(src, x, y, w, h) { d.addImage(src, 'PNG', x, y, w, h, undefined, 'FAST'); }
    });
    return d.output('blob');
  }
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  function svg(inv) {
    const pages = [[]], put = s => pages[pages.length - 1].push(s);
    layout(inv, {
      wrap: wrapper(newDoc()), page: () => pages.push([]),
      text(s, x, y, o) { put(`<text x="${x}" y="${y}" font-size="${o.size * 0.3528}" fill="${o.color}"${o.bold ? ' font-weight="700"' : ''}${o.align ? ' text-anchor="end"' : ''}>${esc(s)}</text>`); },
      line(a, b, c, e, col, w) { put(`<line x1="${a}" y1="${b}" x2="${c}" y2="${e}" stroke="${col}" stroke-width="${w}"/>`); },
      rect(x, y, w, h, col) { put(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${col}"/>`); },
      image(src, x, y, w, h) { put(`<image href="${esc(src)}" x="${x}" y="${y}" width="${w}" height="${h}"/>`); }
    });
    return pages.map(p => `<svg class="sheet" viewBox="0 0 210 297" direction="ltr" font-family="Arial,Helvetica,'Liberation Sans',sans-serif" role="img" aria-label="Faktura">${p.join('')}</svg>`).join('');
  }
  const mail = inv => ({
    subject: `Faktura č. ${inv.number}`,
    body: `Dobrý den,\n\nv příloze Vám zasílám fakturu č. ${inv.number} na částku ${money(total(inv))} se splatností ${date(inv.due)}.\n\nDěkuji a přeji hezký den\n${inv.me.issuer || inv.me.name}`
  });
  return { digits, normIco, validIco, toIban, varSymbol, parseAres, ares, parseNum, lineTotal, total, money, date, isoLocal, addDays, spayd, unprintable, pdf, svg, mail, esc };
})();
if (typeof window !== 'undefined') window.Core = Core;
