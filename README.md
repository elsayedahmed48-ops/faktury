# Faktury

Installable web app (PWA) for issuing Czech invoices as a non-VAT payer (neplátce DPH).
Company details come from ARES. Invoices are stored only on the device; nothing is uploaded here.
Cash sales can be registered in EET 2.0 directly from the phone (`eet.js`); the certificate key stays in the browser as a non-extractable key.
A playground certificate automatically switches sending to the official test server.

Static files, no build step: serve the folder over HTTPS. Bump `CACHE` in `sw.js` when the file list changes.

Third-party: jsPDF (MIT), qrcode-generator (MIT), node-forge (BSD-3-Clause), Liberation Sans subset in `fonts.js` (SIL OFL 1.1).
