/* R6 (VDV-20260923-01, mestre itens 19-20) — página de produto: ordem de
 * decisão + sticky PREÇO + WHATSAPP no mobile.
 * Teste estático (node puro, por regex — padrão das suítes do front) sobre
 * app.js, produto/index.html e vdv.css:
 *   1. ordem de decisão no innerHTML do initProduto: galeria → título →
 *      preço → disponibilidade (prod-disp) → seller-card → contato →
 *      descrição → condições (prod-cond);
 *   2. pedido mínimo nas CONDIÇÕES (depois da descrição), não junto do preço;
 *   3. sticky PREÇO + WHATSAPP: container na shell interativa, preenchido
 *      pelo app.js com o canal autorizado (WhatsApp do anunciante/dono
 *      assistido; fallback deep link "Falar com o vendedor");
 *   4. sticky zero-JS também nas páginas estáticas (template do exportador
 *      — validado pela suíte Python; aqui só o contrato de classes);
 *   5. mobile-only: display none no desktop, fixed + safe-area-inset-bottom,
 *      main com padding para a barra não cobrir conteúdo.
 * Rodar: node tests/produto.test.js */
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const js = fs.readFileSync(
  path.join(__dirname, "..", "assets", "js", "app.js"),
  "utf8"
);
const css = fs.readFileSync(
  path.join(__dirname, "..", "assets", "css", "vdv.css"),
  "utf8"
);
const shell = fs.readFileSync(
  path.join(__dirname, "..", "produto", "index.html"),
  "utf8"
);

// Extrai o innerHTML do initProduto (bloco entre 'main.innerHTML =' e o
// final do template, marcado pelo prod-report) para testar a ORDEM.
const m = js.match(/main\.innerHTML =\s*([\s\S]*?)'<p class="prod-report">/);
assert(m, "bloco main.innerHTML do initProduto encontrado");
const tpl = m[1];

// 1. Ordem de decisão (mestre item 19).
const ordem = [
  // VDV-20261008-08: a galeria (track+gestos) é montada em `galeriaHtml` e
  // entra como primeiro elemento do innerHTML — o marcador é a própria var.
  ["galeriaHtml", /galeriaHtml/],
  ["prod-title", /prod-title/],
  ["prod-price", /prod-price/],
  ["prod-disp", /prod-facts prod-disp/],
  ["seller-card", /sellerCardHtml/],
  ["contact-channels", /contact-channels/],
  ["prod-desc", /prod-desc/],
  ["prod-cond", /prod-facts prod-cond/],
];
const idx = ordem.map(function (par) {
  const r = tpl.search(par[1]);
  assert(r >= 0, "1. marcador presente no template: " + par[0]);
  return r;
});
assert(
  idx.every(function (v, i) { return i === 0 || v >= idx[i - 1]; }),
  "1. ordem de decisão: galeria→título→preço→disp→vendedor→contato→descrição→condições"
);

// 2. Pedido mínimo nas condições (moLi entra no bloco prod-cond).
assert(
  /prod-facts prod-cond[\s\S]{0,120}moLi/.test(tpl) &&
    !/prod-facts prod-disp[\s\S]{0,200}moLi/.test(tpl),
  "2. pedido mínimo no bloco de condições"
);

// 3. Sticky PREÇO + WHATSAPP (container na shell + preenchimento no JS).
assert(
  /id="prod-sticky"[^>]*hidden/.test(shell) &&
    /class="prod-sticky"/.test(shell),
  "3. container do sticky na shell interativa"
);
assert(
  /var stickyEl = \$\("prod-sticky"\);/.test(js) &&
    /sticky-price/.test(js) &&
    /cc\.tipo === "whatsapp"/.test(js) &&
    /product\.whatsapp && product\.whatsapp\.link/.test(js),
  "3. app.js preenche o sticky com o canal autorizado"
);
// VDV-203.4.26.3: comportamento verificado abaixo.
// O rotulo visual aprovado passou a ser Telegram.
assert(
  /deepLink\("interesse", product\)/.test(js),
  "3. mecanismo de encaminhamento presente"
);
assert(/stickyEl\.hidden = false;/.test(js), "3. sticky revelado após preencher");

// 4. Contrato de classes usado pelo template estático (zero-JS) do
//    exportador — as duas superfícies compartilham o mesmo CSS.
// VDV-203.4.26.3: executar o renderer real da barra
// com dependencias simuladas e sem comunicacao externa.
const vm = require("node:vm");

const stickyStart = 'var stickyEl = $("prod-sticky");';
const stickyEnd = '// VDV-20260916-04: preenche';

assert.strictEqual(js.split(stickyStart).length, 2);

const start = js.indexOf(stickyStart);
const end = js.indexOf(stickyEnd, start);

assert(end > start, "delimitacao do renderer sticky");

const stickyScript = new vm.Script(
  js.slice(start, end),
  { filename: "sticky-renderer-real.js" }
);

const bot = "https://example.invalid/bot/interesse_lab";
const tg = "https://example.invalid/telegram";
const wa = "https://example.invalid/whatsapp";
const donoTg = "https://example.invalid/dono-telegram";
const donoWa = "https://example.invalid/dono-whatsapp";

const proprio = {
  id: "lab",
  minimum_order: 6,
  telegram_contact: { link: tg },
  whatsapp: { link: wa }
};

const casosSticky = [
  {
    nome: "proprio-duplo",
    product: proprio,
    assisted: false,
    cc: null,
    esperado: [["tg", tg], ["wa", wa]]
  },
  {
    nome: "proprio-telegram",
    product: {
      id: "lab",
      telegram_contact: { link: tg }
    },
    assisted: false,
    cc: null,
    esperado: [["tg", tg]]
  },
  {
    nome: "proprio-whatsapp",
    product: {
      id: "lab",
      whatsapp: { link: wa }
    },
    assisted: false,
    cc: null,
    esperado: [["tg", bot], ["wa", wa]]
  },
  {
    nome: "proprio-sem-contato",
    product: { id: "lab" },
    assisted: false,
    cc: null,
    esperado: [["tg", bot]]
  },
  {
    nome: "assistido-whatsapp",
    product: proprio,
    assisted: true,
    cc: { tipo: "whatsapp", link: donoWa },
    // VDV-203.5 (mandato de modernizacao 2026-11-28): WhatsApp autorizado do
    // responsavel + Telegram pela plataforma (deep link do bot conduz ao
    // MESMO responsavel). Teste atualizado conforme novo contrato; a
    // superacao do contrato "so-whatsapp" esta registrada no diario @vdv.md.
    esperado: [["wa", donoWa], ["tg", bot]]
  },
  {
    nome: "assistido-telegram",
    product: proprio,
    assisted: true,
    cc: { tipo: "telegram", link: donoTg },
    esperado: [["tg", donoTg]]
  },
  {
    nome: "assistido-sem-contato",
    product: proprio,
    assisted: true,
    cc: null,
    esperado: [["tg", bot]]
  },
  {
    nome: "assistido-canal-incompativel",
    product: proprio,
    assisted: true,
    cc: {
      tipo: "facebook",
      link: "https://example.invalid/contato"
    },
    esperado: [["tg", bot]]
  }
];

for (const caso of casosSticky) {
  const eventos = [];
  const classes = [];
  const botoes = [];
  let fallbackCalls = 0;

  const elemento = {
    hidden: true,
    innerHTML: "",
    classList: {
      add: function (classe) {
        classes.push(classe);
      }
    },
    querySelectorAll: function (seletor) {
      assert.strictEqual(seletor, ".sticky-cta");

      const links = Array.from(
        this.innerHTML.matchAll(
          /<a class="btn-channel (wa|tg) sticky-cta"[^>]*href="([^"]+)"[^>]*>[\s\S]*?<span>([^<]+)<\/span><\/a>/g
        )
      );

      for (const link of links) {
        const botao = {
          canal: link[1],
          href: link[2],
          rotulo: link[3],
          click: null,
          classList: {
            contains: function (classe) {
              return classe === link[1];
            }
          },
          addEventListener: function (evento, fn) {
            assert.strictEqual(evento, "click");
            this.click = fn;
          }
        };

        botoes.push(botao);
      }

      return botoes;
    }
  };

  const contexto = {
    $: function (id) {
      assert.strictEqual(id, "prod-sticky");
      return elemento;
    },
    product: caso.product,
    assisted: caso.assisted,
    cc: caso.cc,
    isPecaUnica: false,

    deepLink: function (acao, produto) {
      assert.strictEqual(acao, "interesse");
      assert.strictEqual(produto.id, caso.product.id);
      fallbackCalls++;
      return bot;
    },

    esc: String,

    saleUnitSufixo: function () {
      return "un";
    },

    priceLine: function (produto, html, minimum) {
      assert.strictEqual(produto.id, caso.product.id);
      assert.strictEqual(html, true);
      assert.strictEqual(minimum, false);
      return "R$ 85,90";
    },

    ICON_WHATSAPP: "",
    ICON_TELEGRAM: "",

    telemetria: function (nome, payload) {
      eventos.push([
        nome,
        payload.product,
        payload.channel
      ]);
    }
  };

  stickyScript.runInNewContext(
    contexto,
    { timeout: 1000 }
  );

  assert.strictEqual(elemento.hidden, false);
  assert(classes.includes("vdv-sticky-dual"));
  assert(elemento.innerHTML.includes("sticky-price"));

  const obtido = botoes.map(function (b) {
    return [b.canal, b.href];
  });

  assert.deepStrictEqual(
    obtido,
    caso.esperado,
    caso.nome + ": canais e destinos"
  );

  assert.strictEqual(
    (elemento.innerHTML.match(/<a\b/g) || []).length,
    caso.esperado.length
  );

  assert.strictEqual(
    fallbackCalls,
    caso.esperado.filter(function (b) {
      return b[1] === bot;
    }).length
  );

  assert.strictEqual(
    elemento.innerHTML.includes("vdv-sticky-min"),
    caso.product.minimum_order > 1
  );

  const eventosEsperados = [];

  for (const botao of botoes) {
    const canal = botao.canal === "wa"
      ? "whatsapp" : "telegram";

    assert.strictEqual(
      botao.rotulo,
      canal === "whatsapp" ? "WhatsApp" : "Telegram"
    );

    assert.strictEqual(typeof botao.click, "function");

    botao.click();

    eventosEsperados.push(
      ["contact_click", caso.product.id, canal],
      [canal + "_click", caso.product.id, undefined]
    );
  }

  assert.deepStrictEqual(eventos, eventosEsperados);

  console.log("STICKY_COMPORTAMENTO_OK:", caso.nome);
}

console.log(
  "CENARIOS_STICKY_APROVADOS:", casosSticky.length
);

// 5. Mobile-only: desktop esconde; mobile fixed com safe-area e padding no
//    main (a barra não cobre conteúdo).
assert(
  /\.prod-sticky\s*\{\s*display:\s*none;\s*\}/.test(css),
  "5. sticky escondida fora do mobile"
);
assert(
  /@media \(max-width: 767px\)\s*\{[\s\S]*?\.prod-sticky\s*\{[\s\S]*?position:\s*fixed[\s\S]*?safe-area-inset-bottom/.test(css),
  "5. sticky fixed no mobile com safe-area-inset-bottom"
);
assert(
  /body\[data-page="produto"\] main\s*\{[\s\S]*?padding-bottom:\s*calc\(\s*4\.4rem \+ env\(safe-area-inset-bottom/.test(css),
  "5. main com padding-bottom no mobile"
);

console.log("produto: OK (ordem de decisão + sticky PREÇO+WHATSAPP — VDV-20260923-01 R6)");
