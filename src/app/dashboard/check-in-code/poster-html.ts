const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const icon = {
  phone: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2.5" width="12" height="19" rx="3"/><path d="M10.5 18.5h3"/></svg>`,
  scanIn: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5"/><path d="M3 12h11"/><path d="m10 8 4 4-4 4"/></svg>`,
  scanOut: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h5"/><path d="M21 12H10"/><path d="m17 8 4 4-4 4"/></svg>`,
};

/**
 * The A4 check-in poster a library prints and sticks up. `qrSvg` is the rendered QR
 * (react-qr-code's <svg>), `origin` the site root for the logo. Prints in colour on one page.
 */
export function posterHtml(libraryName: string, qrSvg: string, origin: string): string {
  const name = esc(libraryName);
  return `<!doctype html><html><head><meta charset="utf-8"><title>Check-in QR · ${name}</title>
<style>
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html, body { margin: 0; }
  body { font-family: "Inter", "Segoe UI", system-ui, -apple-system, Roboto, sans-serif; color: #0F172A; background: #E9EEF5; }
  .page { width: 210mm; height: 297mm; margin: 0 auto; background: #FFFFFF; position: relative; overflow: hidden; display: flex; flex-direction: column; }
  .glow { position: absolute; inset: 0; background:
      radial-gradient(120mm 90mm at 100% 0%, rgba(39,129,202,.16), transparent 70%),
      radial-gradient(110mm 80mm at 0% 100%, rgba(39,129,202,.10), transparent 70%); pointer-events: none; }
  header { position: relative; display: flex; align-items: center; justify-content: space-between; padding: 14mm 16mm 0; }
  .brand { display: flex; align-items: center; gap: 3mm; font-weight: 800; font-size: 17pt; letter-spacing: -.02em; }
  .brand img { width: 11mm; height: 11mm; }
  .pill { font-size: 9.5pt; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: #2781CA; background: #EAF3FB; border: 1px solid #CFE3F4; padding: 2mm 4mm; border-radius: 99mm; }
  main { position: relative; flex: 1; display: flex; flex-direction: column; align-items: center; text-align: center; padding: 10mm 16mm 0; }
  .eyebrow { font-size: 11pt; font-weight: 700; letter-spacing: .14em; text-transform: uppercase; color: #64748B; margin: 0 0 3mm; }
  .library { font-size: 30pt; line-height: 1.1; font-weight: 800; letter-spacing: -.025em; margin: 0; max-width: 170mm; }
  .headline { font-size: 15pt; font-weight: 500; color: #475569; margin: 4mm 0 0; }
  .headline b { color: #2781CA; font-weight: 700; }
  .frame { position: relative; margin-top: 9mm; width: 124mm; height: 124mm; padding: 9mm; background: #FFFFFF; border-radius: 9mm;
    box-shadow: 0 1.5mm 6mm rgba(15,23,42,.08), 0 0 0 .35mm #E2E8F0; }
  .frame svg { display: block; width: 100%; height: 100%; }
  .corner { position: absolute; width: 15mm; height: 15mm; border: 1.6mm solid #2781CA; }
  .tl { top: -3.5mm; left: -3.5mm; border-right: 0; border-bottom: 0; border-top-left-radius: 10mm; }
  .tr { top: -3.5mm; right: -3.5mm; border-left: 0; border-bottom: 0; border-top-right-radius: 10mm; }
  .bl { bottom: -3.5mm; left: -3.5mm; border-right: 0; border-top: 0; border-bottom-left-radius: 10mm; }
  .br { bottom: -3.5mm; right: -3.5mm; border-left: 0; border-top: 0; border-bottom-right-radius: 10mm; }
  .hint { margin: 6mm 0 0; font-size: 10.5pt; color: #64748B; }
  .steps { display: grid; grid-template-columns: repeat(3, 1fr); gap: 5mm; width: 100%; margin-top: 10mm; }
  .step { background: #F8FAFC; border: .3mm solid #E2E8F0; border-radius: 5mm; padding: 5mm 4mm; display: flex; flex-direction: column; align-items: center; gap: 2mm; }
  .step .ic { width: 12mm; height: 12mm; border-radius: 99mm; background: #2781CA; color: #FFFFFF; display: flex; align-items: center; justify-content: center; }
  .step .ic svg { width: 6.5mm; height: 6.5mm; }
  .step .n { font-size: 8.5pt; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; color: #2781CA; }
  .step .t { font-size: 11.5pt; font-weight: 700; }
  .step .d { font-size: 9.5pt; color: #64748B; line-height: 1.35; }
  footer { position: relative; margin-top: auto; background: #0F172A; color: #E2E8F0; padding: 6mm 16mm; display: flex; align-items: center; justify-content: space-between; gap: 6mm; }
  footer .l { font-size: 10pt; line-height: 1.45; text-align: left; }
  footer .l b { color: #FFFFFF; }
  footer .r { font-size: 10pt; font-weight: 700; color: #FFFFFF; white-space: nowrap; }
  @media screen { body { padding: 8mm 0; } .page { box-shadow: 0 4mm 14mm rgba(15,23,42,.18); } }
  @media print { body { background: #FFFFFF; } }
</style></head><body><div class="page"><div class="glow"></div>
  <header>
    <div class="brand"><img src="${esc(origin)}/final-logo.svg" alt="">FocusX</div>
    <div class="pill">Self check-in</div>
  </header>
  <main>
    <p class="eyebrow">Welcome to</p>
    <h1 class="library">${name}</h1>
    <p class="headline">Scan to <b>check in</b> when you arrive, and again to <b>check out</b> when you leave.</p>
    <div class="frame">
      <span class="corner tl"></span><span class="corner tr"></span><span class="corner bl"></span><span class="corner br"></span>
      ${qrSvg}
    </div>
    <p class="hint">Scan with the FocusX app: tap <b>Check in with code</b>.</p>
    <div class="steps">
      <div class="step"><div class="ic">${icon.phone}</div><div class="n">Step 1</div><div class="t">Open FocusX</div><div class="d">Tap “Check in with code” and point at this QR</div></div>
      <div class="step"><div class="ic">${icon.scanIn}</div><div class="n">Step 2</div><div class="t">Arriving</div><div class="d">Scan once to start your session</div></div>
      <div class="step"><div class="ic">${icon.scanOut}</div><div class="n">Step 3</div><div class="t">Leaving</div><div class="d">Scan again to check out</div></div>
    </div>
  </main>
  <footer>
    <div class="l"><b>New to FocusX?</b> Scan with your phone camera to get the app.<br>Only members with an active plan can check in. Need help? Ask at the desk.</div>
    <div class="r">focusx.in</div>
  </footer>
</div><script>window.onload = function () { setTimeout(function () { window.focus(); window.print(); }, 250); };</script></body></html>`;
}
