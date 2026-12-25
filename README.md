# Faktury

Installable web app (PWA) for issuing Czech invoices as a non-VAT payer (neplátce DPH).
Company details come from ARES. Invoices are stored only on the device; nothing is uploaded here.

Static files, no build step: serve the folder over HTTPS. Bump `CACHE` in `sw.js` when the file list changes.

Third-party: jsPDF (MIT), qrcode-generator (MIT), Liberation Sans subset in `fonts.js` (SIL OFL 1.1).
