// VDV-DESIGN-002: identidade e contratos responsivos das paginas comerciais.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = p => fs.readFileSync(path.resolve(__dirname, '..', p), 'utf8');
const css = read('assets/css/vdv.css');
const min = read('assets/css/vdv.min.css');
for(const s of [css,min]) {
  assert(!/vdv-lab-sticky-dual|vdv-lab-dual-contact|:root:root|#1e3a8a/i.test(s));
  for(const token of ['grade-curta','vdv-sticky-dual','x-filter-panel','card-gal-track','--vdv-primary','prefers-color-scheme']) assert(s.includes(token),token);
}
assert(/--vdv-primary:\s*#164B45/i.test(css));
assert(/--vdv-cta:\s*#E9A528/i.test(css));
assert(/--vdv-accent:\s*#0F766E/i.test(css));
assert(/\.card\s*\{[^}]*background:\s*transparent;[^}]*border:\s*0/.test(css));
assert(!/\.card\s*\{[^}]*box-shadow/.test(css));
assert(/@media \(min-width: 320px\) and \(max-width: 719px\)\s*\{\s*\.grid\s*\{[^}]*repeat\(2, minmax\(0, 1fr\)\)[^}]*gap: \.75rem/.test(css));
const exporter=read(process.env.VDV_EXPORTER || '../projeto_telegram/scripts/export_catalogo_web.py');
const version=exporter.match(/CSS_VERSION = "([^"]+)"/)[1];
assert(exporter.includes('name="theme-color" content="#164B45"'));
for(const file of 'index.html explorar/index.html favoritos/index.html produto/index.html anunciar.html como-funciona.html privacidade.html termos.html 404.html'.split(' ')){
  const page=read(file);
  assert(!page.includes('vdv-layout.css'),file);
  assert(page.includes('name="theme-color" content="#164B45"'),file);
  assert(page.includes('vdv.min.css?v='+version),file);
}
console.log('VDV DESIGN 002 OK');
