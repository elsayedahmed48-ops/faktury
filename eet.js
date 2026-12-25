// EET 2.0 (interface v4.1): signs a sale on the phone and sends it straight to the tax office.
// Spec: https://eet.gov.cz/cs/pro-vyvojare/dokumenty-ke-stazeni (EET_popis_rozhrani)
const Eet = (() => {
  const URLS = { prod: 'https://trzbyeet.gov.cz/eet/services/EETServiceSOAP/v4', test: 'https://pg.trzbyeet.gov.cz/eet/services/EETServiceSOAP/v4' };
  const START = '2027-01-01';
  const NS = 'http://fs.gov.cz/eet/schema/v4', WSS = 'http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-';
  const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const bytes = s => Uint8Array.from(s, c => c.charCodeAt(0));

  // The private key lives in IndexedDB as a non-extractable CryptoKey: never in localStorage or in backups.
  const idb = (mode, fn) => new Promise((ok, no) => {
    const o = indexedDB.open('faktury_eet', 1);
    o.onupgradeneeded = () => o.result.createObjectStore('cert');
    o.onerror = () => no(o.error);
    o.onsuccess = () => {
      const t = o.result.transaction('cert', mode), r = fn(t.objectStore('cert'));
      t.oncomplete = () => { o.result.close(); ok(r.result); }; t.onerror = t.onabort = () => { o.result.close(); no(t.error); };
    };
  });
  const getCert = () => idb('readonly', s => s.get('cur')).catch(() => null);
  const dropCert = () => idb('readwrite', s => s.delete('cur'));

  function loadForge() {
    return window.forge ? Promise.resolve() : new Promise((ok, no) => {
      const s = document.createElement('script'); s.src = 'forge.min.js'; s.onload = ok; s.onerror = () => no(new Error('forge')); document.head.append(s);
    });
  }
  async function importP12(buffer, password) {
    await loadForge();
    let p12;
    try { p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(forge.util.createBuffer(buffer)), password); }
    catch (e) { throw new Error(/password|MAC/i.test(e.message) ? 'password' : 'file'); }
    const bags = t => Object.values(p12.getBags({ bagType: t })).flat().filter(Boolean);
    const keyBag = [...bags(forge.pki.oids.pkcs8ShroudedKeyBag), ...bags(forge.pki.oids.keyBag)][0];
    if (!keyBag) throw new Error('file');
    const cert = bags(forge.pki.oids.certBag).map(b => b.cert).find(c => c && c.publicKey.n && c.publicKey.n.equals(keyBag.key.n));
    if (!cert) throw new Error('file');
    const cn = o => (o.getField('CN') || {}).value || '', eic = cn(cert.subject), issuer = cn(cert.issuer);
    if (!/^CZ\d{8,10}$/.test(eic) || !/EETv2/.test(issuer)) throw new Error('notEet');
    if (cert.validity.notAfter < new Date()) throw new Error('expired');
    const pkcs8 = forge.asn1.toDer(forge.pki.wrapRsaPrivateKey(forge.pki.privateKeyToAsn1(keyBag.key))).getBytes();
    const key = await crypto.subtle.importKey('pkcs8', bytes(pkcs8), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
    const rec = { key, der: btoa(forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes()), eic, until: cert.validity.notAfter.toISOString(), test: /playground/i.test(issuer) };
    await idb('readwrite', s => s.put(rec, 'cur'));
    return rec;
  }

  function stamp(d) { // local time with offset, as the schema requires
    const p = n => String(n).padStart(2, '0'), o = -d.getTimezoneOffset(), a = Math.abs(o);
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${o < 0 ? '-' : '+'}${p(Math.floor(a / 60))}:${p(a % 60)}`;
  }
  const amount = h => (h / 100).toFixed(2);

  // Signed parts are written directly in exclusive canonical form (sorted attributes, no self-closing tags),
  // so the bytes hashed here are exactly the bytes the server canonicalizes.
  async function envelope(rec, cert, check) {
    const uuid = crypto.randomUUID(), id = uuid.replace(/-/g, '');
    const head = `dat_odesl="${stamp(new Date())}"${check ? ' overeni="true"' : ''} prvni_zaslani="${rec.tried ? 'false' : 'true'}" uuid_zpravy="${uuid}"`;
    const data = `celk_trzba="${amount(rec.sum)}" dat_trzby="${rec.at}" eic_popl="${rec.eic}" id_jednotky="${rec.unit}" id_pokl="${rec.pos}" porad_cis="${rec.num}"`;
    const body = `<soapenv:Body xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:wsu="${WSS}wssecurity-utility-1.0.xsd" wsu:Id="id-${id}"><v4:Trzba xmlns:v4="${NS}"><v4:Hlavicka ${head}></v4:Hlavicka><v4:Data ${data}></v4:Data></v4:Trzba></soapenv:Body>`;
    const enc = new TextEncoder(), EXC = 'http://www.w3.org/2001/10/xml-exc-c14n#';
    const digest = b64(await crypto.subtle.digest('SHA-256', enc.encode(body)));
    const info = `<ds:SignedInfo xmlns:ds="http://www.w3.org/2000/09/xmldsig#"><ds:CanonicalizationMethod Algorithm="${EXC}"></ds:CanonicalizationMethod><ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"></ds:SignatureMethod><ds:Reference URI="#id-${id}"><ds:Transforms><ds:Transform Algorithm="${EXC}"></ds:Transform></ds:Transforms><ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"></ds:DigestMethod><ds:DigestValue>${digest}</ds:DigestValue></ds:Reference></ds:SignedInfo>`;
    const sig = b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', cert.key, enc.encode(info)));
    const X509 = WSS + 'x509-token-profile-1.0#X509v3';
    const xml = `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"><soapenv:Header><wsse:Security xmlns:wsse="${WSS}wssecurity-secext-1.0.xsd" xmlns:wsu="${WSS}wssecurity-utility-1.0.xsd"><wsse:BinarySecurityToken EncodingType="${WSS}soap-message-security-1.0#Base64Binary" ValueType="${X509}" wsu:Id="X509-${id}">${cert.der}</wsse:BinarySecurityToken><ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#" Id="SIG-${id}">${info}<ds:SignatureValue>${sig}</ds:SignatureValue><ds:KeyInfo Id="KI-${id}"><wsse:SecurityTokenReference wsu:Id="STR-${id}"><wsse:Reference URI="#X509-${id}" ValueType="${X509}"></wsse:Reference></wsse:SecurityTokenReference></ds:KeyInfo></ds:Signature></wsse:Security></soapenv:Header>${body}</soapenv:Envelope>`;
    return { uuid, xml };
  }

  function parse(text, uuid) {
    const x = new DOMParser().parseFromString(text, 'text/xml'), all = n => [...x.getElementsByTagNameNS(NS, n)];
    const [h] = all('Hlavicka'), [ok] = all('Potvrzeni'), [bad] = all('Chyba');
    const warn = all('Varovani').map(w => w.getAttribute('kod_varov') + ': ' + w.textContent.trim()).join('; ');
    if (h && h.getAttribute('uuid_zpravy') && h.getAttribute('uuid_zpravy').toLowerCase() !== uuid) return { status: 'pending', err: 'uuid' };
    if (ok) return { status: 'ok', pok: ok.getAttribute('pok'), got: h.getAttribute('dat_prij'), warn };
    if (bad) {
      const code = +bad.getAttribute('kod');
      return { status: code === 0 ? 'checked' : code < 0 || code === 8 ? 'pending' : 'rejected', err: code + ': ' + bad.textContent.trim(), warn };
    }
    return { status: 'pending', err: 'answer' };
  }
  // status: ok | checked (test mode passed) | rejected (fix something) | pending (unknown or temporary: send again)
  async function send(rec, cert, check) {
    const { uuid, xml } = await envelope(rec, cert, check), stop = new AbortController(), t = setTimeout(() => stop.abort(), 20000);
    try {
      const r = await fetch(URLS[cert.test ? 'test' : 'prod'], { method: 'POST', body: xml, signal: stop.signal, headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: 'http://fs.gov.cz/eet/OdeslaniTrzby' } });
      return parse(await r.text(), uuid);
    } catch { return { status: 'pending', err: 'network' }; }
    finally { clearTimeout(t); }
  }
  const okUnit = s => /^[1-9]\d{0,7}[1-4]$/.test(s), okPos = s => /^[0-9a-zA-Z.,:;/#\-_ ]{1,20}$/.test(s);
  const saleNumber = inv => /^[0-9a-zA-Z.,:;/#\-_ ]{1,25}$/.test(inv.number) ? inv.number : inv.vs;
  return { START, getCert, dropCert, importP12, stamp, send, envelope, okUnit, okPos, saleNumber };
})();
window.Eet = Eet;
