// Contrato de catálogo vazio (incidente 13/12/2026 — VDV-RECUP).
//
// Regras:
//  1. products.json com total > 0 NUNCA pode carregar catalog_state.
//  2. products.json com 0 produto(s) DEVE carregar catalog_state com
//     state ∈ {vazio_verificado, vazio_suspenso_foto, expulsao_suspeita},
//     checked_at ISO e evidence de contagens do banco.
//  3. Somente "vazio_verificado" é publicável: o guard do sync e este
//     contrato recusam qualquer outro estado/ausência de estado.
//  4. Com "vazio_verificado" a vitrine pode ficar SEM páginas geradas
//     (prune de órfãs é legítimo) — a home continuará no ar com estado vazio.

var fs = require("fs");
var path = require("path");
var assert = require("assert");

var R = process.env.VITRINE_ROOT || __dirname + "/..";
var pj = JSON.parse(fs.readFileSync(path.join(R, "data", "products.json"), "utf8"));

var VALIDOS = ["vazio_verificado", "vazio_suspenso_foto", "expulsao_suspeita"];

if (pj.total > 0) {
  assert(!pj.catalog_state, "products.json com produtos NÃO deve carregar catalog_state");
  assert(pj.products.length === pj.total, "total coerente com products");
  console.log("contrato_catalogo_vazio: OK (catálogo com " + pj.total + " produto(s), sem catalog_state)");
} else {
  var s = pj.catalog_state;
  assert(s, "catálogo 0 produto(s) exige catalog_state (assinatura do exportador)");
  assert(VALIDOS.indexOf(s.state) !== -1, "catalog_state.state válido em " + JSON.stringify(s));
  assert(s.checked_at, "catalog_state.checked_at presente (ISO)");
  if (s.state === "vazio_verificado") {
    assert(s.evidence && typeof s.evidence.ads_total === "number",
      "vazio_verificado exige evidências de contagem do banco");
    assert(s.evidence.ads_publicados_ativos === 0,
      "vazio_verificado exige NENHUM anúncio ativo publicado no banco");
  }
  // Páginas geradas podem estar vazias APENAS no vazio_verificado.
  var geradas = 0;
  ["produto", "fornecedor", "categoria"].forEach(function (dir) {
    var base = path.join(R, dir);
    if (!fs.existsSync(base)) return;
    fs.readdirSync(base, { withFileTypes: true }).forEach(function (d) {
      if (d.isDirectory()) geradas += 1;
    });
  });
  if (s.state !== "vazio_verificado") {
    assert(geradas === 0, "estado " + s.state + " não alcança o Pages (guard do sync bloqueia antes)");
  }
  console.log("contrato_catalogo_vazio: OK (vazio " + s.state + ")");
}
