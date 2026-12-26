/* Vitrine de Atacado — render client-side sobre data/products.json (estático).
 * Sem framework, sem backend, sem coleta de dados. Todo CTA vira deep link do
 * Telegram (BANCO → WEB — este site nunca escreve em lugar nenhum).
 *
 * Páginas: body[data-page="home"] (index.html), body[data-page="produto"],
 * body[data-page="explorar"] (explorar/index.html), body[data-page="favoritos"]
 * (favoritos/index.html) e páginas institucionais (data-page="institucional"
 * — só deep links).
 */
(function () {
  "use strict";

  var FRESH_DAYS = 7; // aviso de frescura a partir de 7 dias (decisão 31/08)
  var DEFAULT_BOT = "vitrine_vendasbot";
  // R5 (VDV-20260923-01) — snapshot de navegação compartilhado pela Home,
  // /explorar/ e /favoritos/: quem navega para um produto (ou para a outra
  // página) guarda filtros/rolagem; quem volta consome uma única vez.
  var HOME_STATE_KEY = "vdv:home-state";
  // VDV-20261021-02 — úwnico cap que sobrevive das faixas editoriais da
  // R4: as bandas não têm cap no front (o exportador decide a distribuição;
  // novidades/explorar viram bandas).
  var VITRINES_CAP = 4;      // teto de chips em "Vitrines do VDV"
  var AVAILABILITY_LABELS = {
    pronta_entrega: "Pronta entrega",
    em_producao: "Em produção",
    sob_pedido: "Sob pedido",
  };
  var pageAttr = document.body.getAttribute("data-page") || "";
  var prefix = (pageAttr === "produto" || pageAttr === "explorar" ||
    pageAttr === "favoritos") ? "../" : "";

  function track(eventName, params) {
    if (typeof window.gtag !== "function") return;
    window.gtag("event", eventName, params || {});
  }

  // Fatia 30 (VDV-20260909-05) — telemetria própria da vitrine, SEMPRE
  // consent-gated (mesma gate do GA): o wrapper abaixo intercepta a MESMA
  // função que liga o GA (TermsFeed, nível "tracking"; callbacks_force
  // re-dispara a cada visita com consentimento já dado). Antes do aceite,
  // nenhum byte sai — a coleta é opcional como o GA.
  //
  // Deploy dark encerrado (Alison liberou a ponte em 11/09/2026): a coleta
  // aponta para a rota própria do VDV no túnel Cloudflare
  // (api.vitrinedevenda.com.br). Continua SEMPRE consent-gated — sem aceite,
  // nenhum byte sai (mesma gate do GA).
  var TELEMETRIA_URL = 'https://api.vitrinedevenda.com.br/eventos';
  var consentimentoTelemetria = false;
  (function () {
    var original = window.vdvGrantAnalyticsAndTrackPage;
    window.vdvGrantAnalyticsAndTrackPage = function () {
      consentimentoTelemetria = true;
      if (typeof original === "function") original();
    };
  })();

  // sid: id aleatório de SESSÃO (sem valor próprio — o servidor persiste só
  // o hash efêmero sha256(sid + salt diário); o salt nunca sai do servidor).
  // Escopo de aba (sessionStorage); modo privado → id descartável.
  var vdvSid = (function () {
    try {
      var key = "vdv:sid";
      var v = sessionStorage.getItem(key);
      if (!v) {
        v = (Math.random().toString(36) + Date.now().toString(36) +
          Math.random().toString(36)).slice(0, 24);
        sessionStorage.setItem(key, v);
      }
      return v;
    } catch (e) {
      return (Math.random().toString(36) + Date.now().toString(36)).slice(0, 24);
    }
  })();

  // VDV-20260921-01 (Bloco 3) — origem de compartilhamento rastreável: a URL
  // compartilhada carrega ``?o=<canal>`` e o visitante que chega por ela
  // tem a origem preservada na navegação da sessão (sessionStorage — escopo
  // de aba, sem valor próprio além de "veio de um compartilhamento").
  // Allowlist fechada, espelhada na allowlist do servidor (migração 0026):
  // ``web`` (navegação direta), ``compartilhamento`` (share nativo, alvo
  // desconhecido), ``compartilhamento_whatsapp/facebook/google`` e
  // ``seller_share`` (compartilhamento do próprio vendedor). Falha ou
  // valor fora da lista = "web" (nunca inventar origem).
  var ORIGEM_PARAMS = {
    whatsapp: "compartilhamento_whatsapp",
    facebook: "compartilhamento_facebook",
    google: "compartilhamento_google",
    seller_share: "seller_share",
    compartilhamento: "compartilhamento"
  };
  var vdvOrigem = (function () {
    try {
      var p = new URL(window.location.href).searchParams.get("o");
      if (p && ORIGEM_PARAMS[p]) {
        sessionStorage.setItem("vdv:origem", ORIGEM_PARAMS[p]);
        return ORIGEM_PARAMS[p];
      }
      var v = sessionStorage.getItem("vdv:origem");
      if (v) return v;
    } catch (e) { /* silêncio */ }
    return "web";
  })();

  // Evento da vitrine (plano 08 §3): POST one-way via sendBeacon (text/plain
  // = requisição simples, sem preflight). Campos fechados; refs opcionais.
  // Falha = silêncio — telemetria nunca atrapalha nem atrasa a vitrine.
  function telemetria(tipo, refs) {
    if (!TELEMETRIA_URL || !consentimentoTelemetria) return;
    var payload = { type: tipo, sid: vdvSid, origin: vdvOrigem };
    if (refs) {
      if (refs.product) payload.product = refs.product;
      if (refs.supplier) payload.supplier = refs.supplier;
      if (refs.category) payload.category = refs.category;
      if (refs.channel) payload.channel = refs.channel;
    }
    try {
      navigator.sendBeacon(TELEMETRIA_URL, JSON.stringify(payload));
    } catch (e) { /* silêncio */ }
  }

  // VDV-20260912-01 — sinal OPERACIONAL (medição operacional mínima, decisão
  // de 12/09): sinais agregados de direção do produto que valem MESMO quando
  // o visitante recusa cookies. Diferenças da telemetria() consentida:
  // SEM gate de consentimento, SEM sid (nenhum identificador — nada é
  // hasheado nem persistido além de tipo/refs/canal), sem cookie, sem
  // localStorage de rastreamento, sem fingerprint. Campos fechados:
  // {type, origin, product?, category?, channel?} — supplier e tipos
  // da stream consentida não existem aqui. Tipos: page_view/like/share/
  // contact_click. Falha = silêncio (nunca atrapalha a vitrine).
  var SINAL_URL = 'https://api.vitrinedevenda.com.br/sinal';
  function sinal(tipo, refs) {
    if (!SINAL_URL) return;
    var payload = { type: tipo, origin: vdvOrigem };
    if (refs) {
      if (refs.product) payload.product = refs.product;
      if (refs.category) payload.category = refs.category;
      if (refs.channel) payload.channel = refs.channel;
    }
    try {
      navigator.sendBeacon(SINAL_URL, JSON.stringify(payload));
    } catch (e) { /* silêncio */ }
  }

  // Fase 0 do "gostei" (VDV-20260905-01): favoritos locais — a lista de
  // compras do comprador, salva no NAVEGADOR (localStorage), sem backend e
  // sem cadastro. O clique no coração "v❤️" envia o evento ``like`` pela
  // ponte de telemetria (consent-gated, igual aos outros) — APENAS ao
  // favoritar (desfavoritar não manda evento, para não inflar o sinal).
  // VDV-20260912-01: o like TAMBÉM vai pelo sinal operacional (sem
  // identificador, vale sem aceite) — desfavoritar segue sem evento.
  var favoritos = (function () {
    try {
      var v = JSON.parse(localStorage.getItem("vdv:favoritos") || "[]");
      return Array.isArray(v) ? v.filter(function (x) { return typeof x === "string"; }) : [];
    } catch (e) { return []; }
  })();

  var FAVORITE_SVG = "<svg class=\"vdv-fav-mark\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\" width=\"22\" height=\"22\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" focusable=\"false\"><path d=\"m9 2 3 4 3-4\"/><path class=\"vdv-fav-heart\" d=\"M12 22C8 18 3 15 3 11a4.5 4.5 0 0 1 9-1 4.5 4.5 0 0 1 9 1c0 4-5 7-9 11Z\"/></svg>";

  function ehFavorito(id) { return favoritos.indexOf(id) !== -1; }

  // Atualiza todos os corações do produto (card + página) após um toggle.
  function sincronizarCores(productoId) {
    var liked = ehFavorito(productoId);
    Array.prototype.forEach.call(
      document.querySelectorAll('.card-like[data-id="' + productoId + '"]'),
      function (btn) {
        btn.classList.toggle("is-liked", liked);
        btn.setAttribute("aria-pressed", String(liked));
      }
    );
    var likeBtn = document.getElementById("like-btn");
    if (likeBtn && likeBtn.getAttribute("data-id") === productoId) {
      likeBtn.classList.toggle("is-liked", liked);
      likeBtn.setAttribute("aria-pressed", String(liked));
    }
  }

  function alternarFavorito(id) {
    var i = favoritos.indexOf(id);
    var agoraFavorito = i === -1;
    if (agoraFavorito) {
      favoritos.push(id);
      telemetria("like", { product: id });
      sinal("like", { product: id });
    } else {
      favoritos.splice(i, 1);
    }
    try { localStorage.setItem("vdv:favoritos", JSON.stringify(favoritos)); } catch (e) { /* silêncio */ }
    sincronizarCores(id);
    renderFavoritos();
    return agoraFavorito;
  }

  function botaoLike(productoId) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "card-like" + (ehFavorito(productoId) ? " is-liked" : "");
    btn.setAttribute("data-id", productoId);
    btn.setAttribute("aria-label", "Gostei deste produto");
    btn.setAttribute("aria-pressed", String(ehFavorito(productoId)));
    btn.innerHTML = FAVORITE_SVG;
    btn.addEventListener("click", function (ev) {
      // O coração fica sobre o card (que é um link): o clique no coração
      // NÃO abre o produto.
      ev.preventDefault();
      ev.stopPropagation();
      alternarFavorito(productoId);
    });
    return btn;
  }

  // Favoritos: na Home, a seção some quando a lista fica vazia. Na página
  // /favoritos/ (R5 — VDV-20260923-01), ela nunca some: re-renderiza sobre o
  // catálogo a cada toggle e alterna com o estado vazio (CTA para /explorar/).
  function renderFavoritos() {
    var section = $("section-favoritos");
    if (!section) return; // páginas sem a seção (produto, institucionais)
    var grid = $("grid-favoritos");
    if (!grid) return;
    var presentes = (window.__vdvCatalogProducts || [])
      .filter(function (p) { return ehFavorito(p.id); });
    grid.innerHTML = "";
    presentes
      .slice()
      .reverse()
      .forEach(function (p) { grid.appendChild(cardEl(p)); });
    if (document.body.getAttribute("data-page") === "favoritos") {
      section.hidden = presentes.length === 0;
      var vazio = $("favoritos-vazio");
      if (vazio) vazio.hidden = presentes.length > 0;
      var count = $("favoritos-count");
      if (count) {
        count.textContent = presentes.length
          ? presentes.length + " produto" + (presentes.length > 1 ? "s" : "") +
            " salvo" + (presentes.length > 1 ? "s" : "")
          : "";
      }
      return;
    }
    section.hidden = presentes.length === 0;
  }

  function $(id) { return document.getElementById(id); }

  function esc(text) {
    return String(text == null ? "" : text).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  // Preço monetário pt-BR com milhar (VDV-20260903-01): "17000.00" -> "17.000,00".
  function fmtMoney(value) {
    var n = Number(value);
    if (!isFinite(n)) n = 0;
    var parts = n.toFixed(2).split(".");
    var inteira = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    return inteira + "," + parts[1];
  }

  // VDV-20260906-01: campo renomeado de sale_type para offer_type no
  // exportador. Fallback legacy enquanto o JSON publicado anterior existir.
  function offerType(p) {
    return p.offer_type || p.sale_type || "atacado";
  }

  // VDV-20260911-01k: rótulos públicos do tipo de oferta (mesmos do bot) —
  // "atacado" deixou de ser regra global; páginas de produto apresentam o
  // tipo do anúncio.
  var OFFER_TYPE_LABELS = {
    atacado: "atacado",
    peca_unica: "peça única",
    varejo: "varejo",
    lote: "lote fechado",
    sob_encomenda: "sob encomenda",
    servico: "serviço"
  };

  // VDV-20261006-01 — frente "Saldos e ponta de estoque": nota de condição
  // (defeito/enquadramento) obrigatória nos subtipos exigentes, exibida na
  // vitrine (transparência: nunca assumir qualidade). Fora do ramo, o campo
  // `condition` não existe no products.json (exportador conservador).
  var CONDITION_SALDOS = {
    saldo_sem_defeitos: 1,
    saldo_com_defeitos: 1,
    ponta_de_estoque: 1,
    outra_oportunidade: 1
  };
  var CONDITION_NOTE_LABELS = {
    saldo_com_defeitos: "Defeito declarado",
    outra_oportunidade: "Enquadramento"
  };
  var CONDITION_NOTE_ICON = {
    saldo_com_defeitos: "⚠️",
    outra_oportunidade: "ℹ️"
  };

  function conditionOf(p) {
    var c = p.condition;
    if (!c || !c.note || !CONDITION_SALDOS[c.subtype]) return null;
    return c;
  }

  // Fatia 26 (VDV-20260907-03): publicação assistida — o dono da oferta é o
  // vendedor exibido e quem recebe a negociação. Fallback legacy p/ JSON antigo.
  function publicationMode(p) {
    return p.publication_mode || "own_offer";
  }

  function isAssisted(p) {
    return publicationMode(p) === "assisted_for_third_party";
  }

  // VDV-20260906-02: o tipo de oferta define a leitura do preço (a categoria
  // descreve o QUE é anunciado; o tipo descreve COMO é oferecido). html=true
  // usa <small> nos cards; texto puro para o compartilhamento do WhatsApp.
  // VDV-20261020-03: unidade de venda (kg/dz/…) — espelho de SALE_UNIT_LABELS
  // do domínio (drift fechado pelos testes). Canônicas → sigla; "Outra" →
  // texto como gravado. Sem valor → "" (JSON legado intocado).
  var SALE_UNIT_LABELS = {
    unidade: "un",
    duzia: "dz",
    quilo: "kg",
    litro: "L",
    caixa: "cx",
  };
  function saleUnitSufixo(p) {
    var raw = (p.sale_unit || "").trim();
    if (!raw) return "";
    return Object.prototype.hasOwnProperty.call(SALE_UNIT_LABELS, raw)
      ? SALE_UNIT_LABELS[raw]
      : raw;
  }

  function priceLine(p, html, includeMinimum) {
    var t = offerType(p);
    var temPreco = p.price != null && p.price !== "" && isFinite(Number(p.price));
    var preco = temPreco ? "R$ " + fmtMoney(p.price) : "";
    function nota(s) {
      return html ? " <small>· " + s + "</small>" : " (" + s + ")";
    }
    // Unidade substitui a nota do tipo (mesma decisão do detalhe no bot).
    var sufixo = temPreco ? saleUnitSufixo(p) : "";
    if (sufixo) {
      var linha = preco + " / " + sufixo;
      if (includeMinimum !== false && p.minimum_order > 1)
        linha += nota("Mínimo: " + p.minimum_order + " " + sufixo);
      return linha;
    }
    if (t === "sob_encomenda") {
      return temPreco ? preco + nota("Sob encomenda") : "Sob encomenda";
    }
    if (t === "servico") {
      return temPreco ? preco + nota("Consultar condições") : "Consultar condições";
    }
    if (t === "peca_unica") return preco + nota("Item único");
    if (t === "varejo") return preco + nota("Varejo");
    if (t === "lote") return preco + nota("Lote fechado");
    // atacado (default): preço por peça + pedido mínimo (só quando > 1).
    if (!temPreco) return "Preço sob consulta";
    var linha = preco + " / peça";
    if (includeMinimum !== false && p.minimum_order > 1) linha += nota("Mínimo: " + p.minimum_order + " peças");
    return linha;
  }

  function fmtPrice(p) {
    return priceLine(p, true);
  }

  function availabilityBadge(p) {
    if (!AVAILABILITY_LABELS[p.availability]) return "";
    var isReady = p.availability === "pronta_entrega";
    return '<span class="badge' + (isReady ? " badge-ok" : "") + '">' +
      esc(AVAILABILITY_LABELS[p.availability]) + "</span> ";
  }

  function saleBadge(p) {
    return offerType(p) === "peca_unica"
      ? '<span class="badge badge-sale">🏷️ PEÇA ÚNICA</span>'
      : "";
  }

  function freshText(p) {
    var d = p.days_since_confirmation;
    if (d == null) return "📅 Disponibilidade a confirmar";
    if (d >= FRESH_DAYS) {
      return "⚠️ Disponibilidade não confirmada há " + d +
        " dias — confirme com o fornecedor";
    }
    if (d === 0) return "✅ Disponibilidade confirmada hoje pelo fornecedor";
    return "✅ Disponibilidade confirmada há " + d + " dia" + (d > 1 ? "s" : "") +
      " pelo fornecedor";
  }

  function deepLink(kind, product) {
    var bot = window.__VDV_BOT__ || DEFAULT_BOT;
    // VDV-20260905-03: kind "denuncia" — com produto vira payload
    // denuncia_<uuid> (botão na página do produto), sem produto vira
    // "denuncia" (link do rodapé).
    // Fatia 29 (VDV-20260908-03): kind "comentario" — payload
    // comentario_<uuid> (o visitante comenta pelo bot; moderação no /admin).
    // R9 (VDV-20260923-01): kind "vitrine" — CTA "Começar a anunciar" da
    // /anunciar.html abre o fluxo de anúncio direto (?start=vitrine, Fatia 28).
    var map = {
      procura: "procura", vender: "vender", vitrine: "vitrine", home: "",
      denuncia: "denuncia", comentario: "comentario"
    };
    var param;
    if (product) {
      var payloadPrefix = { denuncia: "denuncia_", comentario: "comentario_" }[kind];
      param = (payloadPrefix || "produto_") + product.id;
    } else {
      param = map[kind] || "";
    }
    return "https://t.me/" + bot + (param ? "?start=" + param : "");
  }

  /* URL pública de compartilhamento do produto (página estática com OG
   * resolvido no export — VDV-20260901-04). É a URL que vai na mensagem
   * compartilhada, para o card de preview sair com foto/título do produto.
   * Bloco 3 (VDV-20260921-01): ``?o=<origem>`` na URL compartilhada —
   * wa.me explícito = "whatsapp"; share nativo do sistema (alvo à escolha
   * da pessoa) = "compartilhamento" (sem alegar canal que não se sabe). */

  function qaSection(product) {
    var pairs = Array.isArray(product.qa_questions)
      ? product.qa_questions : [];

    var history = pairs.filter(function (q) {
      return q && q.question && q.answer;
    }).map(function (q) {
      return '<article class="qa-pair"><p><strong>' +
        esc(q.question) + '</strong></p>' +
        '<p class="qa-answer"><strong>Fornecedor:</strong> ' +
        esc(q.answer) + '</p></article>';
    }).join("");

    if (!history) {
      history = '<p class="qa-empty">Nenhuma pergunta respondida ainda.</p>';
    }

    var form = product.qa_available === true
      ? '<form class="qa-form" data-ad-id="' + esc(product.id) + '">' +
        '<label for="qa-question">Faça sua pergunta</label>' +
        '<textarea id="qa-question" name="texto" required maxlength="500" rows="3" ' +
        'placeholder="Escreva sua dúvida sobre este produto..."></textarea>' +
        '<div hidden aria-hidden="true"><input name="website" tabindex="-1" autocomplete="off"></div>' +
        '<p class="qa-help">Não inclua dados pessoais. A pergunta e a resposta serão públicas após a resposta do fornecedor.</p>' +
        '<button type="submit" class="btn btn-primary" disabled>Enviar pergunta</button>' +
        '<p class="qa-status" role="status" aria-live="polite"></p></form>'
      : '<p class="qa-help">O envio de perguntas está indisponível neste momento.</p>';

    return '<section class="prod-qa" id="perguntas">' +
      '<h2>Perguntas ao fornecedor</h2>' +
      history + form + '</section>';
  }

  function shareUrl(product, origem) {
    var url = new URL(prefix + "produto/" + product.id + "/", window.location.href);
    if (origem) url.searchParams.set("o", origem);
    return url.href;
  }

  // (VDV-20261008-08 9ª) whatsappShareUrl removido — o Divulgar nunca mais
  // aponta a wa.me; o wa.me fica só nos canais de CONTATO (outro caminho).

  /* Logos oficiais dos canais (VDV-20260905-05) — SVG inline (24x24,
   * preenchimento currentColor; cores da marca ficam no CSS). Paths do
   * simple-icons.org (licença CC0), inline para não depender de rede/CDN. */
  var ICON_TELEGRAM =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"/></svg>';
  var ICON_WHATSAPP =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>';
  /* VDV-20261008-08 — ícones utilitários da divulgação compacta e das setas
   * da galeria (mesmo molde dos logos: viewBox 24, currentColor). */
  var ICON_SHARE =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92s2.92-1.31 2.92-2.92-1.31-2.92-2.92-2.92z"/></svg>';
  var ICON_LINK =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4c2.76 0 5-2.24 5-5s-2.24-5-5-5z"/></svg>';
  var ICON_ARROW_PREV =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.41 7.41 14 6l-6 6 6 6 1.41-1.41L10.83 12z"/></svg>';
  var ICON_ARROW_NEXT =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.59 16.59 10 18l6-6-6-6-1.41 1.41L13.17 12z"/></svg>';

  function fmtPriceText(p) {
    return priceLine(p, false);
  }

  // VDV-20261011-01 (pedido do Alison): linha "Fornecedor:" na legenda de
  // compartilhamento — assistido → dono da oferta (offer_owner_name, que só
  // existe com a autorização confirmada no banco; NUNCA o operador que
  // digitou); demais anúncios → seller_name. Sem nome público → "" (a linha
  // é omitida, nada inventado). Espelho de _share_supplier_name (exportador;
  // drift fechado pelos testes dos dois lados).
  function shareSupplierName(p) {
    if (p.publication_mode === "assisted_for_third_party") {
      var dono = (p.offer_owner_name || "").trim();
      if (dono) return dono;
    }
    return (p.seller_name || "").trim();
  }

  // Molde da legenda (mockup do Alison): título / Preço / Fornecedor em
  // linhas separadas — o script anexa "\n\nVeja mais fotos e fale com o
  // fornecedor:\n\n" + URL (?o=compartilhamento), igual na estática.
  function shareLegend(p) {
    var linha = p.title + "\n\nPreço: " + fmtPriceText(p);
    var nome = shareSupplierName(p);
    if (nome) linha += "\n\nFornecedor: " + nome;
    return linha;
  }

  function renderStaticLinks(bot) {
    window.__VDV_BOT__ = bot;
    Array.prototype.forEach.call(document.querySelectorAll("[data-deep-link]"), function (el) {
      el.setAttribute("href", deepLink(el.getAttribute("data-deep-link")));
      el.addEventListener("click", function () {
        track("clique_telegram", {
          origem: el.getAttribute("data-ga-origin") || el.getAttribute("data-deep-link") || "nao_identificada",
          event_category: "telegram",
          event_label: el.getAttribute("data-ga-origin") || el.getAttribute("data-deep-link") || "nao_identificada",
          transport_type: "beacon"
        });
        // Fatia 30: deep link de procura → procura_click; de vender/anunciar
        // (vender ou vitrine) → advertise_click. Outros deep links não viram
        // evento.
        var kind = el.getAttribute("data-deep-link");
        if (kind === "procura") telemetria("procura_click");
        else if (kind === "vender" || kind === "vitrine") telemetria("advertise_click");
      });
    });
  }

  // R2 (VDV-20260923-01, mestre item 12): contêiner de imagem 4:5 fixo.
  // cover é o padrão (moda = cena/modelo); Impressão 3D usa contain (produto
  // isolado — cortar confunde a leitura). Heurística pelo grupo da categoria.
  // Placeholder neutro quando a foto não existe ou falha o download (decisão
  // do Alison 23/09: falha de apresentação não desclassifica o anúncio).
  function isImpressao3d(p) {
    var g = p.category && p.category.group && p.category.group.slug;
    return g === "impressao_3d" || (p.category && p.category.slug === "impressao_3d");
  }

  // Fatia 49 (mestre §23) — destaque editorial de vitrine: regra REAL de
  // seleção = rodízio diário igualitário entre fornecedores (seed derivada
  // da data — estável no dia, muda de dia a dia; todos os fornecedores
  // passam pelo destaque ao longo dos dias — igualdade, não ranking).
  // Inline no app.js: não justifica request extra de script (CWV).
  function dailySeed() {
    var d = new Date();
    return ((d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate()) * 7) >>> 0;
  }
  function pickDestaqueDiario(products) {
    var by = {};
    products.forEach(function (p) {
      if (!p.supplier_slug || !p.image) return;
      var g = (by[p.supplier_slug] = by[p.supplier_slug] || {
        name: p.seller_name || p.supplier_slug,
        slug: p.supplier_slug,
        city: p.city || "",
        thumb: "",
        imgs: [],
        n: 0
      });
      g.n += 1;
      if (p.image_thumb && g.imgs.length < 3) {
        g.thumb = g.thumb || p.image_thumb;
        if (g.imgs.indexOf(p.image_thumb) === -1) g.imgs.push(p.image_thumb);
      }
    });
    var keys = Object.keys(by).filter(function (k) { return by[k].n >= 1; });
    if (!keys.length) return null;
    var seed = dailySeed() || 1;
    // LCG determinístico (Numerical Recipes): mesma ordem no dia inteiro.
    var rng = function () {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (var i = keys.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var t = keys[i]; keys[i] = keys[j]; keys[j] = t;
    }
    return by[keys[0]];
  }

  // Fatia 50 (VDV-20261003-06, mestre §15) — sugestões durante a digitação:
  // casamento client-side sobre o products.json já carregado — produtos
  // (título) + categorias (nome e nome do grupo). Combobox leve e teclável
  // (setas/Enter/Esc), sem lib externa. onEscolha(sugestao) decide a
  // navegação de cada página. Sem telemetria nova: a escolha de produto
  // cai no product_view / track de clique já existentes, e a categoria
  // cai na telemetria de search da própria página.
  var SG_CAP = 6;        // itens totais na lista aberta
  var SG_PROD_CAP = 4;   // teto de produtos (deixa espaço para categorias)
  function wireSugestoes(input, listEl, products, onEscolha) {
    if (!input || !listEl) return;
    var itens = [];
    var ativo = -1;
    function fechar() {
      itens = [];
      ativo = -1;
      listEl.hidden = true;
      listEl.innerHTML = "";
      input.setAttribute("aria-expanded", "false");
      input.removeAttribute("aria-activedescendant");
    }
    function escolher(i) {
      var s = itens[i];
      fechar();
      if (s) onEscolha(s);
    }
    function setAtivo(i) {
      if (!itens.length) return;
      ativo = (i + itens.length) % itens.length;
      Array.prototype.forEach.call(listEl.children, function (li, k) {
        li.classList.toggle("sg-ativo", k === ativo);
        li.setAttribute("aria-selected", String(k === ativo));
      });

      var opcaoAtiva = listEl.children[ativo];

      input.setAttribute(
        "aria-activedescendant",
        opcaoAtiva.id
      );

      // Mantem a opcao ativa visivel.
      // Rola somente a lista, nao a pagina.

      var caixaLista = listEl.getBoundingClientRect();
      var caixaOpcao = opcaoAtiva.getBoundingClientRect();

      var topoLista = caixaLista.top + listEl.clientTop;
      var baseLista = topoLista + listEl.clientHeight;

      if (caixaOpcao.height > listEl.clientHeight ||
          caixaOpcao.top < topoLista) {

        listEl.scrollTop += caixaOpcao.top - topoLista;

      } else if (caixaOpcao.bottom > baseLista) {

        listEl.scrollTop += caixaOpcao.bottom - baseLista;
      }
    }
    function render() {
      var termo = input.value.trim().toLowerCase();
      if (!termo) { fechar(); return; }
      itens = [];
      var vistos = {};
      products.forEach(function (p) {
        var c = p.category || {};
        var g = c.group || {};
        if (g.slug && g.name &&
            g.name.toLowerCase().indexOf(termo) !== -1 &&
            !vistos["g:" + g.slug]) {
          vistos["g:" + g.slug] = true;
          itens.push({ kind: "grupo", label: g.name, slug: g.slug, meta: "categoria" });
        }
        if (c.slug && c.name && c.slug !== "outro" &&
            c.name.toLowerCase().indexOf(termo) !== -1 &&
            !vistos["c:" + c.slug]) {
          vistos["c:" + c.slug] = true;
          itens.push({
            kind: "categoria",
            label: c.name,
            slug: c.slug,
            group: g.slug || "",
            meta: g.name ? "em " + g.name : "categoria"
          });
        }
      });
      var nProd = 0;
      products.forEach(function (p) {
        if (itens.length >= SG_CAP || nProd >= SG_PROD_CAP) return;
        if ((p.title || "").toLowerCase().indexOf(termo) !== -1) {
          itens.push({ kind: "produto", p: p });
          nProd += 1;
        }
      });
      itens = itens.slice(0, SG_CAP);
      if (!itens.length) { fechar(); return; }
      listEl.innerHTML = "";
      itens.forEach(function (s, i) {
        var li = document.createElement("li");
        li.setAttribute("role", "option");
        li.id = input.id + "-sg-" + i;
        li.setAttribute("aria-selected", "false");
        if (s.kind === "produto") {
          li.className = "sg-item sg-produto";
          li.innerHTML =
            '<span class="sg-titulo">' + esc(s.p.title) + "</span>" +
            '<span class="sg-meta">' + esc(s.p.seller_name || "") +
            (s.p.price ? " · " + fmtPriceText(s.p) : "") + "</span>";
        } else {
          li.className = "sg-item sg-categoria";
          li.innerHTML =
            '<span class="sg-titulo">' + esc(s.label) + "</span>" +
            '<span class="sg-meta">' + esc(s.meta) + "</span>";
        }
        li.addEventListener("mousedown", function (ev) {
          ev.preventDefault(); // a escolha acontece antes do blur fechar a lista
          escolher(i);
        });
        listEl.appendChild(li);
      });

      ativo = -1;
      input.removeAttribute("aria-activedescendant");
      listEl.hidden = false;
      listEl.scrollTop = 0;
      input.setAttribute("aria-expanded", "true");
    }
    input.addEventListener("input", render);
    input.addEventListener("blur", fechar);
    input.addEventListener("keydown", function (ev) {
      if (!itens.length) return;
      if (ev.key === "ArrowDown") { ev.preventDefault(); setAtivo(ativo + 1); }
      else if (ev.key === "ArrowUp") { ev.preventDefault(); setAtivo(ativo < 0 ? itens.length - 1 : ativo - 1); }
      else if (ev.key === "Enter") { if (ativo >= 0) { ev.preventDefault(); escolher(ativo); } }
      else if (ev.key === "Escape") {
        if (!listEl.hidden) ev.preventDefault();
        fechar();
      }
    });
  }

  function cardImgPlaceholder() {
    var ph = document.createElement("div");
    ph.className = "card-imgph";
    ph.setAttribute("role", "img");
    ph.setAttribute("aria-label", "Sem foto");
    ph.textContent = "Sem foto";
    return ph;
  }

  /* VDV-LAB-V12-MULTIFOTOS
   * Enquadramento adaptativo dos cards comerciais.
   * Mantem o quadro 4:5 e a regra especial de 3D.
   */
  function cardEnquadrar(img) {
    function ajustar() {
      if (!img.naturalWidth || !img.naturalHeight) return;
      img.classList.toggle(
        "card-adaptive-contain",
        Math.abs(img.naturalWidth / img.naturalHeight - 0.8)
          > VD_CONTAIN_TOL
      );
    }
    img.addEventListener("load", ajustar);
    if (img.complete && img.naturalWidth) ajustar();
  }

  function cardMedia(p, opts) {
    opts = opts || {};
    if (!p.image) return cardImgPlaceholder();
    var img = document.createElement("img");
    // W6 (VDV-20261107): o card LCP (1º da 1ª banda da home) nasce SEM lazy
    // e com fetchpriority=high; os demais continuam lazy (fora da dobra).
    if (opts.lcp) img.setAttribute("fetchpriority", "high");
    else img.loading = "lazy";
    img.src = prefix + p.image;
    img.alt = p.title;
    // R3 (VDV-20260923-01, mestre itens 12/41): card pequeno usa a thumbnail
    // WebP (400w) gerada pelo exportador; a original fica de fallback (e para
    // navegadores sem srcset). Se a thumb falhar, tenta a original antes de
    // aceitar o placeholder — falha de download não apaga o produto.
    if (p.image_thumb) {
      img.setAttribute("srcset", prefix + p.image_thumb + " 400w");
      img.setAttribute("sizes", "(max-width: 767px) 46vw, 276px");
      img.setAttribute("data-fallback-src", prefix + p.image);
    }
    if (isImpressao3d(p)) img.className = "card-img-contain";
    else cardEnquadrar(img);
    img.addEventListener("error", function () {
      var fb = img.getAttribute("data-fallback-src");
      if (fb) {
        img.removeAttribute("data-fallback-src");
        img.removeAttribute("srcset");
        img.src = fb;
        return;
      }
      img.replaceWith(cardImgPlaceholder());
    });
    return img;
  }

  /* Fatia 52 (plano 16, mestre §15/§18/§19) — UM só sinal forte de
   * disponibilidade por card: PEÇA ÚNICA fala do tipo da oferta, os rótulos
   * de disponibilidade do restante — nunca os dois juntos, nem o aviso de
   * "confirmar" (que fica na página do produto, freshText). */
  function cardSignal(p) {
    if (offerType(p) === "peca_unica") return saleBadge(p);
    return availabilityBadge(p);
  }

  /* Fatia 52 (plano 16, mestre §12/§13/§15) — o card vira peça editorial:
   * sem caixa (a separação vem da foto, do espaço e do alinhamento) e a
   * hierarquia visual é IMAGEM → PREÇO → NOME → FORNECEDOR. A linha "Ver
   * detalhes" saiu — o card inteiro já é o link. Cidade/categoria ficam
   * para a página do produto (menos texto, §49). */
  function cardEl(p, opts) {
    // Fase 0 do "gostei": o card vira um wrapper (card-wrap) com o link
    // inteiro de sempre + o coração (botão FORA do <a> — button dentro de
    // link é HTML inválido e o clique dispararia a navegação).
    var wrap = document.createElement("div");
    wrap.className = "card-wrap";
    var a = document.createElement("a");
    a.className = "card";
    a.href = prefix + "produto/index.html?id=" + encodeURIComponent(p.id);
    a.addEventListener("click", function () {
      track("abrir_produto", {
        produto_id: p.id,
        categoria: p.category.slug,
        seller_name: p.seller_name
      });
    });
    a.appendChild(cardGallery(p, opts));
    // VDV-20261021-02 (espec 63, decisão 4) — selo NOVO: só as bandas da
    // home passam opts.novo; a janela é do exportador (is_new, 7 dias).
    if (opts && opts.novo && p.is_new) {
      a.insertAdjacentHTML("beforeend", '<span class="badge-novo">NOVO</span>');
    }
    var body = document.createElement("div");
    body.className = "card-body";
    body.innerHTML =
      '<p class="card-price">' + fmtPrice(p) + "</p>" +
      '<p class="card-title">' + esc(p.title) + "</p>" +
      // VDV-20261008-07 (Etapa 5) — fornecedor E cidade quando disponíveis:
      // a cidade é a informação "perto de mim" da vitrine regional (nunca
      // inventada: só entra com produto que a tem; o clique nela cai no link
      // do card, o do nome segue indo à vitrine do fornecedor).
      ((p.seller_name || p.city) ? '<p class="card-meta">' +
        (p.seller_name
          ? '<span class="card-seller"' +
            (p.supplier_slug
              ? ' data-seller-href="' + esc(prefix + "fornecedor/" + p.supplier_slug + "/") + '"'
              : "") +
            ">" +
            esc(p.seller_name) + "</span>"
          : "") +
        (p.city
          ? '<span class="card-city">' + (p.seller_name ? "· " : "") + esc(p.city) + "</span>"
          : "") +
        "</p>"
        : "") +
      '<p class="card-flags">' + cardSignal(p) + "</p>";
    a.appendChild(body);
    // R2: fornecedor navegável no card — clique no nome não navega para o
    // produto, vai para a vitrine (mesmo padrão do coração: fora do fluxo do <a>).
    var sellerEl = body.querySelector(".card-seller");
    if (sellerEl && sellerEl.getAttribute("data-seller-href")) {
      sellerEl.addEventListener("click", function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        track("abrir_vitrine", { seller_name: p.seller_name });
        location.href = sellerEl.getAttribute("data-seller-href");
      });
    }
    wrap.appendChild(a);
    wrap.appendChild(botaoLike(p.id));
    return wrap;
  }

  function fill(grid, list) {
    grid.innerHTML = "";
    list.forEach(function (p) { grid.appendChild(cardEl(p)); });
  }

  /* VDV-20261019-02 — rotação do destaque: pick UNIFORME ALEATÓRIO por
   * carregamento de página (espec 57 §4). Decisão ANTES do render — a foto
   * não troca durante a mesma leitura; Math.random local, sem storage e
   * sem rede (nada de consentimento). Sem image_thumbs/divergência → null
   * (rotação desligada, card fica como hoje: destaque = photos[0]). */
  function destaquePara(p) {
    var photos = Array.isArray(p.images) ? p.images : [];
    var thumbs = Array.isArray(p.image_thumbs) ? p.image_thumbs : [];
    if (photos.length < 2 || thumbs.length !== photos.length) return null;
    var k = Math.floor(Math.random() * photos.length);
    return { k: k, image: photos[k], image_thumb: thumbs[k] };
  }

  /* VDV-20261019-03 — enquadramento adaptativo do quadro 4:5 (espec 58 §2):
   * foto longe do alvo (|r − alvo| > VD_CONTAIN_TOL) vira contain — produto
   * INTEIRO, sem deformar —; dentro da tolerância segue cover editorial.
   * Medição no listener load (o destaque usa loading=lazy: o evento é
   * obrigatório, o append no DOM não basta). Alvo por quadro: 0.8 no
   * protagonista (4:5), 1 nas thumbs (1:1). */
  var VD_CONTAIN_TOL = 0.15;
  function vdContain(img, alvo) {
    if (!img.naturalWidth || !img.naturalHeight) return;
    if (Math.abs(img.naturalWidth / img.naturalHeight - alvo) > VD_CONTAIN_TOL) {
      img.classList.add("vd-contain");
    }
  }
  /* minor do revisor (ciclo -03): foto já completa na hora do attach (cache) não
   * dispara load nunca mais — mede na hora; senão, aguarda o load. */
  function vdAoCarregar(img, alvo) {
    if (img.complete && img.naturalWidth) vdContain(img, alvo);
    else img.addEventListener("load", function () { vdContain(img, alvo); });
  }

  /* VDV-20261010-01 — galeria universal nos cards: com >1 foto, o card monta
   * o MESMO mecanismo da página do produto (scroll-snap nativo — swipe,
   * teclado e tap-vs-swipe funcionam até sem JS, porque é o navegador quem
   * rola). Extras nascem com data-img, sem <img> até a interação (hidratação
   * sob demanda); dots aria-hidden, não interativos. 1 foto → imagem de
   * sempre (cardMedia), zero controles. */
  function cardGallery(p, opts) {
    if (!p.image) return cardImgPlaceholder();
    var photos = Array.isArray(p.images) ? p.images : [];
    if (photos.length <= 1) return cardMedia(p, opts);
    var dest = destaquePara(p);
    var ordem = dest ? photos.slice(dest.k).concat(photos.slice(0, dest.k)) : photos;
    var gal = document.createElement("div");
    gal.className = "card-gal";
    var track = document.createElement("div");
    track.className = "card-gal-track";
    track.tabIndex = 0;
    if (isImpressao3d(p)) track.dataset.contain = "1"; // extras também em "contain"
    track.setAttribute("role", "group");
    track.setAttribute("aria-label", "Fotos do produto — deslize");
    var principal = dest
      ? Object.assign({}, p, { image: dest.image, image_thumb: dest.image_thumb })
      : Object.assign({}, p, { image: photos[0] });
    var slide0 = document.createElement("div");
    slide0.className = "card-gal-slide";
    slide0.appendChild(cardMedia(principal, opts));
    track.appendChild(slide0);
    Array.prototype.forEach.call(ordem.slice(1), function (src) {
      var slide = document.createElement("div");
      slide.className = "card-gal-slide";
      slide.setAttribute("data-img", prefix + src);
      track.appendChild(slide);
    });
    var dots = document.createElement("div");
    dots.className = "card-gal-dots";
    dots.setAttribute("aria-hidden", "true");
    for (var k = 0; k < ordem.length; k++) dots.appendChild(document.createElement("i"));
    dots.firstChild.classList.add("is-on");
    // VDV-20261010-03 — setas da galeria nos cards (desktop): MESMA galeria
    // universal (navegam o mesmo track scroll-snap, sem segunda lógica).
    // span role=button — nunca elemento interativo HTML aninhado ao link do
    // card (o clique na seta NÃO abre o anúncio: delegação capture com
    // stopPropagation+preventDefault). Só existem no markup com >1 foto.
    for (var dir = -1; dir <= 1; dir += 2) {
      var s = document.createElement("span");
      s.className = "card-gal-arrow " + (dir < 0 ? "card-gal-prev" : "card-gal-next");
      s.setAttribute("role", "button");
      s.setAttribute("tabindex", "0");
      s.setAttribute("aria-label", dir < 0 ? "Foto anterior" : "Próxima foto");
      s.textContent = dir < 0 ? "‹" : "›";
      gal.appendChild(s);
    }
    gal.appendChild(track);
    gal.appendChild(dots);
    return gal;
  }

  /* Delegação ÚNICA (capture no document) da galeria dos cards — nenhum
   * listener por card: hidratação sob demanda das extras (data-img → src na
   * primeira interação com o track, prefetch do slide seguinte p/ swipe
   * fluido) e sincronia dos dots com o scroll. Erro de foto extra → o slide
   * fica com o fundo neutro do track (não apaga o produto — espírito R3). */
  function cardGalIndice(track) {
    return Math.max(0, Math.min(track.children.length - 1,
      Math.round(track.scrollLeft / Math.max(1, track.clientWidth))));
  }
  function cardGalHidratarAte(track, fim) {
    var slides = track.children;
    var limite = Math.min(slides.length - 1, Math.max(1, fim));
    for (var k = 1; k <= limite; k++) {
      var slide = slides[k];
      if (slide.classList.contains("is-ready")) continue;
      slide.classList.add("is-ready");
      var src = slide.getAttribute("data-img");
      var img = document.createElement("img");
      img.loading = "lazy";
      img.decoding = "async";
      img.alt = ""; // decorativa: o alt do produto está no slide principal
      if (src) img.src = src;
      if (track.dataset.contain) img.className = "card-img-contain";
      else cardEnquadrar(img);
      slide.appendChild(img);
    }
  }
  function cardGalPintarDots(track) {
    var box = track.parentElement &&
      track.parentElement.querySelector(".card-gal-dots");
    if (!box) return;
    var idx = cardGalIndice(track);
    Array.prototype.forEach.call(box.children, function (dot, k) {
      dot.classList.toggle("is-on", k === idx);
    });
  }
  document.addEventListener("pointerdown", function (ev) {
    var t = ev.target;
    if (!(t instanceof Element)) return;
    var track = t.closest(".card-gal-track");
    if (track) cardGalHidratarAte(track, cardGalIndice(track) + 1);
  }, true);
  document.addEventListener("mouseover", function (ev) {
    var t = ev.target;
    if (!(t instanceof Element)) return;
    var track = t.closest(".card-gal-track");
    if (track) cardGalHidratarAte(track, 1);
  }, true);
  document.addEventListener("scroll", function (ev) {
    var t = ev.target;
    if (t instanceof Element && t.classList.contains("card-gal-track")) {
      cardGalHidratarAte(t, cardGalIndice(t) + 1);
      cardGalPintarDots(t);
    }
  }, { capture: true, passive: true });

  /* Setas da galeria dos cards (VDV-20261010-03) — navegam o MESMO track
   * (scroll-snap): rola 1 slide, hidrata até o próximo e os dots se
   * recolocam pelo handler de scroll acima. Delegação capture no document
   * (mesmo padrão das outras; stopPropagation impede o <a> do card de
   * abrir o anúncio; preventDefault para o <a href="#"> do card vazio). */
  function cardGalRolar(track, dir) {
    if (!track || !track.children.length) return;
    var largura = Math.max(1, track.clientWidth);
    var alvo = Math.max(0, Math.min(
      (track.children.length - 1) * largura,
      track.scrollLeft + dir * largura
    ));
    cardGalHidratarAte(track, Math.max(1, Math.round(alvo / largura) + (dir > 0 ? 1 : 0)));
    track.scrollBy({ left: alvo - track.scrollLeft, behavior: "smooth" });
    cardGalPintarDots(track);
  }
  document.addEventListener("click", function (ev) {
    var t = ev.target;
    if (!(t instanceof Element)) return;
    var s = t.closest(".card-gal-arrow");
    if (!s) return;
    ev.stopPropagation();
    ev.preventDefault();
    var track = t.closest(".card-gal-track");
    if (!track) track = s.parentElement.querySelector(".card-gal-track");
    cardGalRolar(track, s.classList.contains("card-gal-prev") ? -1 : 1);
  }, true);
  document.addEventListener("keydown", function (ev) {
    if (ev.key !== "Enter" && ev.key !== " ") return;
    var t = ev.target;
    if (!(t instanceof Element)) return;
    var s = t.closest(".card-gal-arrow");
    if (!s) return;
    ev.stopPropagation();
    ev.preventDefault();
    var track = s.parentElement.querySelector(".card-gal-track");
    cardGalRolar(track, s.classList.contains("card-gal-prev") ? -1 : 1);
  }, true);

  // ------------------------------------------------------------------ home
  function initHome(catalog) {
    var products = catalog.products || [];
    var status = $("status");
    var sectionBandas = $("section-bandas");
    var sectionEmpty = $("section-empty");
    var results = $("results");
    var atalhos = $("atalhos-categorias");

    status.textContent = "";

    // R5 (VDV-20260923-01) — o catálogo segue acessível ao módulo de
    // favoritos (a página /favoritos/ re-renderiza sobre ele a cada toggle).
    window.__vdvCatalogProducts = products;

    // VDV-20261021-02 (espec 63) — home por INTENÇÃO: busca + chips-atalho no
    // topo e bandas empilhadas por categoria. Toda a regra (ordem fixa do
    // banco, rodízio entre anunciantes, janela do selo NOVO) mora NO
    // EXPORTADOR (build_bands); aqui é renderer burro sobre catalog.bands.
    var bands = catalog.bands || [];
    var id2p = {};
    products.forEach(function (p) { id2p[p.id] = p; });

    // Fatia 49 (mestre §23) / Fatia 56 — destaque editorial: seleção diária
    // LCG intocada. Decisão 8 (espec 63): NÃO corta produto — o anunciante
    // destacado também aparece na banda do grupo dele (fim do dedup).
    var sectionDestaque = $("section-destaque");
    var destaque = sectionDestaque ? pickDestaqueDiario(products) : null;
    // W1 (anti-CLS): o placeholder do destaque nasce visível — sem rodízio
    // hoje, a seção volta a ficar escondida (nada de skeleton órfão).
    if (sectionDestaque && !destaque) sectionDestaque.hidden = true;

    // Faixa de atalhos + bandas: só quando o catálogo sustenta (>= 1 banda).
    function renderBandas(cat) {
      var chipsEl = $("chips-atalhos");
      var bandasEl = $("bandas");
      if (!chipsEl || !bandasEl) return;
      chipsEl.innerHTML = "";

      var blocoFornecedores = $("vdv-v14-fornecedores");

      if (blocoFornecedores &&
          bandasEl.contains(blocoFornecedores)) {
        sectionBandas.before(blocoFornecedores);
      }

      bandasEl.innerHTML = "";
      // W9 — chip "Todas" ativo: leva ao /explorar/ (todo o catálogo, real).
      var todas = document.createElement("a");
      todas.className = "chip chip-todas is-active";
      todas.href = "explorar/";
      todas.textContent = "Todas";
      chipsEl.appendChild(todas);
      var lcpUsado = false; // W6 (VDV-20261107): 1º card da 1ª banda = LCP

      var composicao = cat.home_composition;
      var homePreviews = Object.create(null);

      if (composicao && composicao.version === 1) {
        (composicao.category_previews || []).forEach(
          function (b) {
            homePreviews[b.slug] = b.products || [];
          }
        );
      }

      var list = cat.bands || [];
      list.forEach(function (b) {
        var atalho = document.createElement("a");
        atalho.className = "chip";
        // W9 — chip de categoria leva à página REAL da categoria (explorar
        // filtrado; decisões 6 — página existe: banda >= 1 => grupo >= 1).
        atalho.href = "categoria/" + encodeURIComponent(b.slug) + "/";
        atalho.textContent = b.name + " · " + b.total;
        atalho.addEventListener("click", function () {
          track("abrir_categoria", { categoria_slug: b.slug, event_category: "navegacao" });
        });
        chipsEl.appendChild(atalho);
      });

      // A ordem vem do exportador. Intercalar categorias sem repetir ofertas.
      var compacta = products.length <= 12 && list.length > 0;
      var secoes = list;
      if (compacta) {
        var filas = list.map(function (b) {
          return Array.from(new Set((homePreviews[b.slug] || []).concat(b.products || [])));
        });
        var ordem = new Set();
        for (var pos = 0; pos < products.length; pos++) {
          filas.forEach(function (fila) {
            if (id2p[fila[pos]]) ordem.add(fila[pos]);
          });
        }
        products.forEach(function (p) { ordem.add(p.id); });
        secoes = [{name: "Produtos disponíveis", slug: "catalogo", total: ordem.size,
                   products: Array.from(ordem)}];
      }
      secoes.forEach(function (b) {
        var sec = document.createElement("div");
        sec.className = "banda";
        sec.id = "banda-" + b.slug;
        var h2 = document.createElement("h3");
        h2.textContent = b.name;
        sec.appendChild(h2);
        var meta = document.createElement("p");
        meta.className = "card-meta";
        meta.textContent = b.total + (b.total === 1 ? " anúncio" : " anúncios");
        if (compacta || b.slug !== "sem_categoria") {
          // "ver tudo" reusa a página estática da categoria (decisão 6 —
          // página existe: banda >= 1 => grupo >= 1 => category_pages inclui).
          var verTudo = document.createElement("a");
          verTudo.href = compacta ? "explorar/" : "categoria/" + encodeURIComponent(b.slug) + "/";
          verTudo.textContent = "Ver tudo";
          verTudo.setAttribute(
            "aria-label", "Ver tudo em " + b.name
          );
          meta.appendChild(verTudo);
        }
        sec.appendChild(meta);
        var grid = document.createElement("div");
        grid.className = "grid";
        // W6: só o 1º card da 1ª banda é o LCP da home (fetchpriority=high).
        var homeIds = compacta ? b.products :
          Object.prototype.hasOwnProperty.call(
            homePreviews, b.slug
          )
            ? homePreviews[b.slug]
            : (b.products || []);

        homeIds.forEach(function (pid) {
          var p = id2p[pid];
          if (p) grid.appendChild(cardEl(p, { novo: true, lcp: !lcpUsado }));
          lcpUsado = true;
        });
        if (grid.childElementCount < 4) grid.classList.add("grade-curta");
        sec.appendChild(grid);
        bandasEl.appendChild(sec);
      });

      var tem = list.length > 0;

      if (tem && blocoFornecedores &&
          bandasEl.firstElementChild) {
        bandasEl.firstElementChild.after(blocoFornecedores);
      }

      sectionBandas.hidden = !tem;
      atalhos.hidden = !tem;

      configurarCategorias(list.length);
    }

    var categoriasMobile = window.matchMedia(
      "(max-width: 719px)"
    );

    var categoriasAbertas = false;
    var toggleCategorias = $("vdv-c-toggle");

    function sincronizarCategorias() {
      var chips = $("chips-atalhos");

      if (!toggleCategorias || !chips) return;

      var mobile = categoriasMobile.matches;
      var aberto = !mobile || categoriasAbertas;
      var foco = document.activeElement;

      toggleCategorias.hidden = !mobile;

      if (mobile && !aberto && chips.contains(foco)) {
        toggleCategorias.focus();
      }

      chips.hidden = !aberto;

      toggleCategorias.setAttribute(
        "aria-expanded", String(aberto)
      );

      var icone = toggleCategorias.querySelector(
        ".vdv-c-icon"
      );

      if (icone) {
        icone.textContent = aberto ? "-" : "+";
      }

      if (!mobile && foco === toggleCategorias) {
        var primeiro = chips.querySelector("a");
        if (primeiro) primeiro.focus();
      }
    }

    function configurarCategorias(total) {
      var label = $("vdv-c-label");

      if (label) {
        label.textContent =
          "Todas as categorias (" + total + ")";
      }

      sincronizarCategorias();
    }

    if (toggleCategorias) {

      toggleCategorias.addEventListener("click", function () {
        categoriasAbertas = !categoriasAbertas;
        sincronizarCategorias();
      });

      categoriasMobile.addEventListener(
        "change", sincronizarCategorias
      );
    }

    renderBandas(catalog);

    // VDV-20261102-01 (Onda 1 — frente A, aprovado 02/11): a mesma seção, a
    // MESMA seleção (dedupe "primeiro display vence" + CAP), apresentação em
    // CARTÃO compacto: visual real (thumb do primeiro anúncio; error →
    // iniciais, nunca imagem quebrada), nome, cidade, contagem "N anúncio(s)"
    // e 1–3 rótulos de especialidade derivados APENAS das categorias dos
    // anúncios (nunca "Sem categoria"). Nenhum campo novo do JSON.
    var sectionVitrines = $("section-vitrines");
    var seenSuppliers = {};
    var suppliers = [];
    products.forEach(function (p) {
      var slug = p.supplier_slug;
      if (!slug) return;
      var entry = seenSuppliers[slug];
      if (entry) {
        entry.n += 1;
      } else {
        entry = {
          slug: slug,
          name: p.offer_owner_name || p.seller_name,
          city: p.city,
          state: p.state,
          n: 1,
          cat: [],
          first: p,
        };
        seenSuppliers[slug] = entry;
        suppliers.push(entry);
      }
      var esp = (p.category && (p.category.display_name || p.category.name)) || "";
      if (esp && entry.cat.indexOf(esp) === -1 && entry.cat.length < 3) {
        entry.cat.push(esp);
      }
    });
    sectionVitrines.hidden = suppliers.length === 0;
    if (suppliers.length) {
      var grade = $("chips-vitrines");
      grade.innerHTML = "";
      suppliers.slice(0, VITRINES_CAP).forEach(function (s) {
        var a = document.createElement("a");
        a.className = "card-vitrine";
        a.href = "fornecedor/" + encodeURIComponent(s.slug) + "/";
        var visual = document.createElement("span");
        visual.className = "card-vitrine-visual";
        var iniciais = document.createElement("span");
        iniciais.className = "card-vitrine-initials";
        var pedacos = (s.name || "").trim().split(/\s+/);
        iniciais.textContent = pedacos
          .slice(0, 2)
          .map(function (t) {
            return t.charAt(0).toUpperCase();
          })
          .join("");
        var p0 = s.first;
        var fotoRel = p0.image_thumb || p0.image || "";
        if (fotoRel) {
          var img = document.createElement("img");
          img.className = "card-vitrine-logo";
          img.src = fotoRel;
          img.alt = "";
          img.addEventListener("error", function () {
            if (img.parentNode === visual) {
              visual.replaceChild(iniciais, img);
            }
          });
          visual.appendChild(img);
        } else {
          visual.appendChild(iniciais);
        }
        var txt = document.createElement("span");
        txt.className = "card-vitrine-text";
        var nomeEl = document.createElement("strong");
        nomeEl.textContent = s.name;
        txt.appendChild(nomeEl);
        var meta = document.createElement("span");
        meta.className = "card-vitrine-meta";
        var partes = [];
        var local = [s.city, s.state].filter(Boolean).join("/");
        if (local) partes.push(local);
        // W9 — contagem real "no ar" (mandato: "N anúncios no ar") + convite
        // explícito ao link (o card inteiro já é o link).
        partes.push(s.n === 1 ? "1 anúncio no ar" : s.n + " anúncios no ar");
        partes.push("ver vitrine");
        meta.textContent = partes.join(" · ");
        txt.appendChild(meta);
        if (s.cat.length) {
          var spec = document.createElement("span");
          spec.className = "card-vitrine-spec";
          spec.textContent = s.cat.join(" · ");
          txt.appendChild(spec);
        }
        a.appendChild(visual);
        a.appendChild(txt);
        a.addEventListener("click", function () {
          track("abrir_vitrine", { fornecedor_slug: s.slug, event_category: "navegacao" });
          telemetria("supplier_view", { supplier: s.slug });
        });
        grade.appendChild(a);
      });
    }

    // Fatia 49 (mestre §23) — bloco editorial "Conheça esta vitrine" que quebra
    // a monotonia do catálogo e valoriza o anunciante: real por definição
    // (vitrine com produtos e foto no ar). Fatia 56: a seleção (LCG diário)
    // aconteceu acima — aqui fica só a composição do momento editorial.
    if (destaque) {
      var dEl = $("vitrine-destaque");
      dEl.innerHTML = "";
      function vitrineDestaqueTrack() {
        track("abrir_vitrine", { fornecedor_slug: destaque.slug, event_category: "navegacao" });
        telemetria("supplier_view", { supplier: destaque.slug });
      }
      // Fatia 54 (plano 16, mestre §25/§26) — MOMENTO EDITORIAL: foto
      // protagonista 4:5, nome forte, local + contagem, até 2 produtos
      // auxiliares reais (thumbs da própria vitrine) e CTA textual. Rodízio
      // diário igualitário intacto (§18) — só a composição muda.
      var dFoto = destaque.imgs[0] || destaque.thumb;
      if (dFoto) {
        var dLink = document.createElement("a");
        dLink.className = "vd-photo";
        dLink.href = "fornecedor/" + encodeURIComponent(destaque.slug) + "/";
        var dImg = document.createElement("img");
        dImg.src = prefix + dFoto;
        dImg.alt = destaque.name + " — produtos no VDV";
        dImg.loading = "lazy";
        vdAoCarregar(dImg, 0.8);
        dImg.addEventListener("click", vitrineDestaqueTrack);
        dLink.appendChild(dImg);
        dEl.appendChild(dLink);
      }
      var dBody = document.createElement("div");
      dBody.className = "vd-body";
      var dName = document.createElement("a");
      dName.className = "vd-name";
      dName.href = "fornecedor/" + encodeURIComponent(destaque.slug) + "/";
      dName.textContent = destaque.name;
      var dMeta = document.createElement("p");
      dMeta.className = "vd-meta";
      dMeta.textContent = "Monte Sião e região · " + destaque.n +
        (destaque.n > 1 ? " produtos" : " produto");
      dBody.appendChild(dName);
      dBody.appendChild(dMeta);
      if (destaque.imgs.length > 1) {
        var dThumbs = document.createElement("div");
        dThumbs.className = "vd-thumbs";
        destaque.imgs.slice(1, 3).forEach(function (src) {
          var tLink = document.createElement("a");
          tLink.className = "vd-thumb";
          tLink.href = "fornecedor/" + encodeURIComponent(destaque.slug) + "/";
          var tImg = document.createElement("img");
          tImg.src = prefix + src;
          tImg.alt = "";
          tImg.loading = "lazy";
          vdAoCarregar(tImg, 1);
          tLink.addEventListener("click", vitrineDestaqueTrack);
          tLink.appendChild(tImg);
          dThumbs.appendChild(tLink);
        });
        dBody.appendChild(dThumbs);
      }
      var dCta = document.createElement("a");
      dCta.className = "vd-cta";
      dCta.href = "fornecedor/" + encodeURIComponent(destaque.slug) + "/";
      dCta.textContent = "Ver vitrine completa →";
      dCta.addEventListener("click", vitrineDestaqueTrack);
      dBody.appendChild(dCta);
      dEl.appendChild(dBody);
      sectionDestaque.hidden = false;
    }

    // R14 (VDV-20260925-01) — demandas publicadas no bot. Fatia 55 (plano 16,
    // mestre §32): a Procura é DEMANDA REAL — lista editorial textual: dito do
    // comprador como citação + contexto em linha. Fetch SEPARADO e best-effort
    // — 404/erro deixa a seção oculta e NUNCA interfere na renderização dos
    // produtos (independência do feed novo).
    fetch(prefix + "data/procuras.json")
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (procurasCatalog) {
        var procuras = procurasCatalog.procuras || [];
        var sectionProcuras = $("procuras");
        var gridProcuras = $("grid-procuras");
        if (!sectionProcuras || !gridProcuras) return;
        sectionProcuras.hidden = procuras.length === 0;
        // W5 (VDV-20261107) — estado vazio honesto: sem Procuras ativas, o
        // cartão #procura-vazia explica o momento com CTA para criar a
        // demanda (deep link preservado). Com Procuras, fica oculto.
        var procuraVazio = $("procura-vazia");
        if (procuraVazio) procuraVazio.hidden = procuras.length !== 0;
        // VDV-20261016-04 (Parte A): chegou a home com #procura (ex.: voltando
        // de uma página interna)? A seção só decide visível/oculta AQUI (após
        // o fetch) — é o momento de rolar para o destino correto.
        // VDV-20261018-01: deep link #procuras (link direto à seção) idem.
        if (isProcuraHash(location.hash)) goProcura();
        if (!procuras.length) return;
        gridProcuras.innerHTML = "";
        procuras.slice(0, 6).forEach(function (pr) {
          var a = document.createElement("a");
          a.className = "procura-line";
          a.href = "procura/" + encodeURIComponent(pr.id) + "/";
          var desc = String(pr.description || "");
          if (desc.length > 90) desc = desc.slice(0, 89) + "…";
          // VDV-20261016-04 — orçamento é opcional (entrada 0 no bot): sem
          // price_max o segmento de preço some da linha; com preço, exibição
          // atual preservada (nunca preço fictício de valor zero).
          var preco = "";
          if (pr.price_max) {
            preco = pr.price_min
              ? "R$ " + pr.price_min.replace(".", ",") + " – R$ " + pr.price_max.replace(".", ",")
              : "até R$ " + pr.price_max.replace(".", ",");
          }
          var locTexto = pr.category && pr.category.name ? esc(pr.category.name) : "";
          // Mandato A.1 (§2, VDV-20261102): cada segmento leva o SEU separador
          // (condicional) — sem quantidade (serviço / registro antigo) o
          // segmento SOME e nada de "· " órfão fica da categoria; unidade
          // REAL do vocabulário 0034 quando informada; "un" só como fallback
          // do registro sem unidade; nunca unidade fictícia.
          if (pr.quantity != null) {
            locTexto += (locTexto ? " · " : "") + esc(String(pr.quantity)) +
              " " + (pr.quantity_unit ? esc(pr.quantity_unit) : "un");
          }
          if (preco) locTexto += (locTexto ? " · " : "") + preco;
          // VDV-20261016-02 — miniatura de referência ao lado da citação:
          // thumb WebP priorizada e original como fallback (mesmo padrão de
          // cardMedia); sem foto → lista editorial textual da Fatia 55 intacta.
          var pic = null;
          if (pr.image_thumb || pr.image) {
            pic = document.createElement("span");
            pic.className = "procura-thumb";
            var img = document.createElement("img");
            img.loading = "lazy";
            img.alt = "Foto de referência da procura";
            img.src = prefix + (pr.image_thumb || pr.image);
            if (pr.image && pr.image_thumb && pr.image !== pr.image_thumb) {
              img.setAttribute("data-fallback-src", prefix + pr.image);
            }
            img.addEventListener("error", function () {
              var fb = img.getAttribute("data-fallback-src");
              if (fb) {
                img.removeAttribute("data-fallback-src");
                img.removeAttribute("srcset");
                img.src = fb;
                return;
              }
              pic.remove(); // nem thumb nem original: linha volta a ser textual
            });
            pic.appendChild(img);
          }
          var locHTML =
            '<span class="procura-loc">' + esc(locTexto) + "</span>";
          // Mandato A.1 (§2): tipo da demanda no selo quando informado
          // (serviço/aluguel distinguidos na lista); compra e registro
          // legado mantêm o selo atual ("Procura").
          var tagLabel =
            pr.need_type === "aluguel" ? "Aluguel"
            : pr.need_type === "servico" ? "Serviço"
            : "Procura";
          if (pic) {
            a.classList.add("procura-line--media");
            var body = document.createElement("span");
            body.className = "procura-body";
            body.innerHTML =
              '<span class="procura-tag">' + esc(tagLabel) + "</span>" +
              '<span class="procura-quote">“' + esc(desc) + "”</span>" +
              locHTML;
            a.appendChild(pic);
            a.appendChild(body);
          } else {
            a.innerHTML =
              '<span class="procura-tag">' + esc(tagLabel) + "</span>" +
              '<span class="procura-quote">“' + esc(desc) + "”</span>" +
              locHTML;
          }
          a.addEventListener("click", function () {
            track("abrir_procura", { procura_id: pr.id, event_category: "navegacao" });
          });
          gridProcuras.appendChild(a);
        });
      })
      .catch(function () { /* best-effort: seção de procuras fica oculta */ });

    var input = $("search");
    var clearBtn = $("clear-search");

    // Fatia 49 (mestre §13) — termos rápidos: atalhos derivados do catálogo
    // real (subcategorias com >= 2 anúncios; "outro" sai da lista). Atalho =
    // termo na busca textual (a navegação por categoria são os chips-atalho
    // das bandas; aqui é entrada de busca).
    var qt = $("quick-terms");
    if (qt) {
      var termos = {};
      products.forEach(function (p) {
        var c = p.category || {};
        if (c.slug && c.slug !== "outro") {
          var t = (termos[c.slug] = termos[c.slug] || { name: c.name || c.slug, n: 0 });
          t.n += 1;
        }
      });
      var listaTermos = Object.keys(termos)
        .map(function (k) { return termos[k]; })
        .filter(function (t) { return t.n >= 2; })
        .sort(function (a, b) { return b.n - a.n; })
        .slice(0, 4)
        .map(function (t) { return t.name; });
      if (listaTermos.length) {
        var lab = document.createElement("span");
        lab.className = "qt-label";
        lab.textContent = "Sugestões:";
        qt.appendChild(lab);
        listaTermos.forEach(function (nome) {
          var b = document.createElement("button");
          b.type = "button";
          b.className = "qt-term";
          b.textContent = nome;
          b.addEventListener("click", function () {
            input.value = nome.toLowerCase();
            renderSearch();
          });
          qt.appendChild(b);
        });
        qt.hidden = false;
      }
    }

    // Fatia 50 — sugestões na busca da Home: produto navega (com snapshot de
    // retorno). VDV-20261021-02: sugestão de categoria/grupo APONTA o
    // universo — rola até a banda do grupo (o filtro mora no /explorar/,
    // decisão 7; nunca filtro órfão na home).
    wireSugestoes(input, $("search-sg"), products, function (s) {
      if (s.kind === "produto") {
        saveHomeState();
        window.location.href = "produto/index.html?id=" + encodeURIComponent(s.p.id);
        return;
      }
      var slugAlvo = s.kind === "grupo" ? s.slug : (s.group || "");
      if (slugAlvo && document.getElementById("banda-" + slugAlvo)) {
        saveHomeState();
        window.location.hash = "banda-" + slugAlvo;
      }
    });

    function setBrowseVisibility(searching) {
      // VDV-20261021-02 — durante a busca as faixas de entrada (atalhos e
      // bandas) cedem o palco para os resultados; sem catálogo, vazio.
      sectionBandas.hidden = searching || !bands.length;


      var blocoFornecedores = $("vdv-v14-fornecedores");

      if (blocoFornecedores) {
        blocoFornecedores.hidden = searching;
      }

      atalhos.hidden = searching || !bands.length;
      sectionEmpty.hidden = searching || products.length > 0;
    }

    // Fatia 30: busca é evento de intenção — 1 evento por assinatura
    // (termo único — filtros de 2 níveis moram no /explorar/).
    var ultimaBuscaEnviada = "";
    function renderSearch() {
      var q = input.value.replace(/\s+/g, " ").trim().toLowerCase();
      var searching = q !== "";
      results.hidden = !searching;
      clearBtn.hidden = !searching;
      setBrowseVisibility(searching);
      if (!searching) return;
      var found = products.filter(function (p) {
        var hay = (p.title + " " + p.description + " " + p.category.name + " " +
          p.city + " " + p.seller_name).toLowerCase();
        return q.split(" ").every(function (term) { return hay.indexOf(term) !== -1; });
      });
      var contagem = found.length
        ? found.length + " oferta" + (found.length > 1 ? "s" : "") + " encontrada" + (found.length > 1 ? "s" : "")
        : "Nada encontrado — tente outro termo";
      $("results-title").textContent = contagem;
      fill($("results-grid"), found);
      // Bloco 5 (VDV-20260921-01) — CTA de Procura contextual, só quando a
      // busca não acha nada (link já emite procura_click no deep link).
      $("results-procura").hidden = found.length > 0;
      if (q !== ultimaBuscaEnviada) {
        ultimaBuscaEnviada = q;
        telemetria("search", { category: null });
        if (!found.length) telemetria("search_zero_result", { category: null });
      }
    }

    input.addEventListener("input", renderSearch);
    clearBtn.addEventListener("click", function () {
      input.value = "";
      results.hidden = true;
      clearBtn.hidden = true;
      setBrowseVisibility(false);
    });

    if (products.length === 0) {
      sectionBandas.hidden = true;
      atalhos.hidden = true;
      sectionEmpty.hidden = false;
    }

    // VDV-20260909-01 — retorno ao feed com estado. Ao abrir um produto (ou
    // navegar para /explorar/ e /favoritos/), a Home guarda rolagem e termo
    // de busca em sessionStorage (escopo de aba). Ao voltar, o estado volta
    // e o snapshot é limpo — restaura uma única vez. VDV-20261021-02: sem
    // estado de filtro na home (filtros moram no /explorar/).
    function saveHomeState() {
      try {
        sessionStorage.setItem(HOME_STATE_KEY, JSON.stringify({
          scrollY: window.scrollY,
          q: input.value
        }));
      } catch (e) { /* modo privado: sem snapshot, a Home abre do zero */ }
    }
    document.addEventListener("click", function (ev) {
      if (ev.defaultPrevented || ev.button !== 0 ||
          ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return;
      var t = ev.target;
      var a = t && t.closest ? t.closest(
        'a[href*="produto/index.html?id="], a[href$="explorar/"], a[href$="favoritos/"]'
      ) : null;
      if (a) saveHomeState();
    });

    try {
      var raw = sessionStorage.getItem(HOME_STATE_KEY);
      if (raw) {
        sessionStorage.removeItem(HOME_STATE_KEY);
        var snap = JSON.parse(raw);
        if (snap && typeof snap === "object") {
          input.value = typeof snap.q === "string" ? snap.q : "";
          renderSearch();
          if (snap.scrollY) {
            requestAnimationFrame(function () { window.scrollTo(0, snap.scrollY); });
          }
        }
      }
    } catch (e) { /* snapshot inválido: segue com estado limpo */ }
  }

  // --------------------------------------------------------------- produto
  // VDV-20260916-04 — "Continue explorando": candidatos 100% client-side de
  // products.json (BANCO → WEB: nada novo no JSON). Primeiro o mesmo
  // anunciante, depois o mesmo grupo de categoria; produto atual excluído;
  // cap 8. A seção inteira some com menos de 2 itens (nunca título vazio).
  function relatedProducts(catalog, product) {
    var out = [];
    var seen = {};
    seen[product.id] = true;
    var pool = catalog.products || [];
    function addFrom(pred) {
      for (var i = 0; i < pool.length && out.length < 8; i++) {
        if (seen[pool[i].id] || !pred(pool[i])) continue;
        seen[pool[i].id] = true;
        out.push(pool[i]);
      }
    }
    var group = product.category && product.category.group;
    if (product.supplier_slug) {
      addFrom(function (p) { return p.supplier_slug === product.supplier_slug; });
    }
    if (group) {
      addFrom(function (p) {
        return !!(p.category && p.category.group &&
          p.category.group.slug === group.slug);
      });
    }
    return out;
  }

  function initProduto(catalog) {
    var main = $("produto-main");
    var status = $("status");
    var productId = new URLSearchParams(window.location.search).get("id") || "";
    var product = null;
    for (var i = 0; i < (catalog.products || []).length; i++) {
      if (catalog.products[i].id === productId) { product = catalog.products[i]; break; }
    }

    if (!product) {
      // W4 (VDV-20261107) — produto indisponível em CARTÃO (padrão .x-estado
      // da W3): mensagem honesta + CTA Procura (deep link real) + os caminhos
      // já existentes (Ver ofertas / Explorar). Nada de selo ou escassez.
      status.hidden = true;
      var box = document.createElement("section");
      box.className = "x-estado";
      box.setAttribute("aria-label", "Produto indisponível");
      box.innerHTML =
        '<span class="x-estado-ico" aria-hidden="true">🔎</span>' +
        "<h2>Produto não encontrado</h2>" +
        "<p>Pode ter sido pausado, expirado ou vendido. A reativação acontece no bot. " +
        "Diga o que você procura e a procura chega até quem vende.</p>" +
        '<div class="empty-actions">' +
        '<a class="btn btn-primary" data-deep-link="procura" href="' +
        esc(deepLink("procura")) + '">Criar uma Procura</a>' +
        '<a class="btn btn-ghost" href="' + prefix + 'index.html">Ver ofertas</a>' +
        '<a class="btn btn-ghost" href="' + prefix + 'explorar/">Veja outros produtos desta vitrine</a>' +
        "</div>";
      main.appendChild(box);
      document.title = "Produto não encontrado — VDV, Vitrine de Vendas";
      return;
    }

    status.hidden = true;
    document.title = product.title + " — VDV, Vitrine de Vendas";
    // Fatia 30: visualização do produto (consent-gated; sem consentimento
    // nem TELEMETRIA_URL, é no-op). VDV-20260912-01: a abertura da página
    // de produto TAMBÉM é sinal operacional (sem identificador, vale sem
    // aceite) — o indicador de visitas é abertura de página.
    telemetria("product_view", { product: product.id });
    sinal("page_view", { product: product.id });
    var isPecaUnica = offerType(product) === "peca_unica";
    // Fatia 32: página do grupo existe? (decidido no export pelo gate — o
    // front só confere a lista das páginas publicadas).
    var prodGroup = product.category && product.category.group;
    var temPaginaGrupo = !!(prodGroup && (catalog.category_pages || []).some(
      function (cp) { return cp.slug === prodGroup.slug; }
    ));
    var ownerSuffix = (isAssisted(product) && product.offer_owner_name)
      ? " · oferta de " + product.offer_owner_name
      : "";
    // VDV-20260911-01k: o "atacado" não é regra global (pós-0015) — o OG
    // apresenta o tipo do anúncio (varejo, lote fechado, sob encomenda...).
    var typeLabel = OFFER_TYPE_LABELS[offerType(product)] || "atacado";
    setOg("og:title", product.title + " — " + typeLabel + " em " + product.city +
      "/" + product.state + ownerSuffix);
    setOg("og:description", product.description.slice(0, 160));
    var ogImg = document.querySelector('meta[property="og:image"]');
    if (!ogImg) {
      ogImg = document.createElement("meta");
      ogImg.setAttribute("property", "og:image");
      document.head.appendChild(ogImg);
    }
    ogImg.setAttribute("content", new URL(product.image, window.location.href).href);

    var qty = product.quantity ? " · " + product.quantity + " un em estoque" : "";
    // Idem: tipos de mínimo fixo (varejo/lote/sob encomenda/serviço) nascem
    // com minimum_order=1 — "Pedido mínimo: 1 unidades" é ruído; mesma regra
    // dos cards (só mostra mínimo quando > 1).
    var moLi = isPecaUnica
      ? "<li>🏷️ Peça única — valor da unidade</li>"
      : (product.minimum_order > 1
        ? "<li>🧾 Pedido mínimo: " + product.minimum_order + " unidades</li>"
        : "");
    // Galeria completa (VDV-20260903-03): principal + extras; sem `images`
    // (JSON antigo em cache), degrada para a foto única de sempre.
    var photos = (product.images && product.images.length > 0)
      ? product.images
      : [product.image];
    // VDV-20260911-07 — foto escolhida na galeria vira a foto compartilhada
    // (Web Share API Level 2; o preview do link em si não muda — ele é gerado
    // pelo servidor do WhatsApp a partir da og:image fixa do export).
    var fotoSelecionada = 0;
    var arquivoPronto = null; // File da foto atual, preparado em fundo (5ª corr.)
    // VDV-20261008-08 — navegação por gestos (mesmo modelo da página estática):
    // track com scroll-snap (swipe = rolagem nativa, gestos verticais intactos),
    // contador discreto, setas no desktop, teclado, miniaturas sincronizadas.
    // Principal eager (carregada primeiro), extras lazy (requisito 11). 1 foto
    // → só a imagem de sempre (requisito 8). Slides têm só imagens — nada no
    // gesto abre link/contato por engano (requisito 9).
    var galeriaHtml;
    if (photos.length > 1) {
      galeriaHtml =
        '<div class="prod-gallery" id="prod-gallery">' +
        '<div class="gallery-stage">' +
        '<div class="gallery-track" tabindex="0" role="group" aria-label="Fotos do produto — deslize ou use as setas">' +
        Array.prototype.map.call(photos, function (src, i) {
          return '<div class="gallery-slide"><img class="prod-photo"' +
            (i === 0 ? ' id="prod-photo-main"' : "") +
            ' width="640" height="640"' +
            (i === 0 ? ' fetchpriority="high" decoding="async"' : ' loading="lazy" decoding="async"') +
            // W6 (VDV-20261107): foto principal no celular usa a thumb WebP
            // (400w ≥ 92vw até 430px); desktop permanece com a original.
            (i === 0 && product.image_thumb
              ? ' srcset="' + esc(prefix + product.image_thumb) + ' 400w"' +
                ' sizes="(max-width: 767px) 92vw, 640px"'
              : "") +
            ' src="' + esc(prefix + src) + '" alt="' +
            esc(product.title) + '"></div>';
        }).join("") +
        "</div>" +
        '<span class="gallery-count" aria-hidden="true">1/' + photos.length + "</span>" +
        // W4 (VDV-20261107) — dots legíveis (padrão W2: anel de contraste +
        // ativo #fff), não-interativos; o gesto/botões continuam no track.
        '<div class="gallery-dots" aria-hidden="true">' +
        Array.prototype.map.call(photos, function (src, i) {
          return "<i" + (i === 0 ? ' class="is-on"' : "") + "></i>";
        }).join("") + "</div>" +
        '<button type="button" class="gallery-arrow gallery-arrow-prev" data-dir="prev" aria-label="Foto anterior">' +
        ICON_ARROW_PREV + "</button>" +
        '<button type="button" class="gallery-arrow gallery-arrow-next" data-dir="next" aria-label="Próxima foto">' +
        ICON_ARROW_NEXT + "</button>" +
        "</div>" +
        '<div class="prod-thumbs" role="group" aria-label="Fotos do produto">' +
        Array.prototype.map.call(photos, function (src, i) {
          return '<button type="button" class="prod-thumb' + (i === 0 ? " is-active" : "") +
            '" aria-label="Ver foto ' + (i + 1) + '">' +
            '<img loading="lazy" src="' + esc(prefix + src) + '" alt=""></button>';
        }).join("") +
        "</div></div>";
    } else {
      galeriaHtml =
        '<img class="prod-photo" id="prod-photo-main" width="640" height="640"' +
        ' fetchpriority="high" decoding="async"' +
        // W6 (VDV-20261107): srcset thumb também na foto única (fallback = original).
        (product.image_thumb
          ? ' srcset="' + esc(prefix + product.image_thumb) + ' 400w"' +
            ' sizes="(max-width: 767px) 92vw, 640px"'
          : "") +
        ' src="' + esc(prefix + photos[0]) +
        '" alt="' + esc(product.title) + '">';
    }
    // Fatia 26: modo assistido com contato comercial do dono → canais do
    // dono (href pronto no export, valor cru só dentro do href). Nunca
    // mostra canal do publicador como se fosse do dono.
    // VDV-20261128-P1 (mandato CTR-021): prioridade — (1) Telegram DIRETO
    // do fornecedor (username autorizado ou pelo número comercial
    // autorizado, tg://resolve); (2) WhatsApp autorizado — MESMO
    // responsável comercial; (3) bot do VDV como ÚNICO fallback,
    // explicitamente identificado como plataforma (nunca contato direto).
    var assisted = isAssisted(product);
    var cc = (assisted && product.commercial_contact && product.commercial_contact.link)
      ? product.commercial_contact
      : null;
    var ownerLabel = (cc && cc.nome) || "o responsável pela oferta";
    var tgLink = null, tgDireto = false;
    if (cc && cc.tipo === "telegram") {
      tgLink = cc.link; tgDireto = true;
    } else if (!assisted && product.telegram_contact && product.telegram_contact.link) {
      tgLink = product.telegram_contact.link; tgDireto = true;
    }
    var waLink = null, waNome = "";
    if (cc && cc.tipo === "whatsapp") {
      waLink = cc.link; waNome = ownerLabel;
    } else if (!assisted && product.whatsapp && product.whatsapp.link) {
      waLink = product.whatsapp.link; waNome = product.whatsapp.nome || "o anunciante";
    }
    // Telegram pelo número comercial autorizado (mesmo wa.me): os dígitos
    // só existem dentro do href (minimização LGPD igual à do wa.me).
    var waDigits = null, m = null;
    if (waLink && (m = /^https?:\/\/wa\.me\/(\d{10,13})(?:[?\/#].*)?$/.exec(waLink))) {
      waDigits = m[1];
    }
    var tgPhoneLink = (!tgLink && waDigits) ? "tg://resolve?phone=" + waDigits : null;
    var canaisNome = (
      tgLink && !assisted && product.telegram_contact
        ? product.telegram_contact.nome
        : ""
    ) || waNome || ownerLabel;
    var channelsHtml = "";
    if (tgLink) {
      channelsHtml +=
        '<a class="btn-channel tg" href="' + esc(tgLink) +
        '" data-ga-origin="produto_telegram_direto">' +
        ICON_TELEGRAM + "<span>Falar com " + esc(canaisNome) + " no Telegram</span></a>";
    } else if (tgPhoneLink) {
      channelsHtml +=
        '<a class="btn-channel tg" target="_blank" rel="noopener" href="' + esc(tgPhoneLink) +
        '" data-ga-origin="produto_telegram_numero">' +
        ICON_TELEGRAM + "<span>Falar com " + esc(canaisNome) + " no Telegram</span></a>";
    }
    if (waLink) {
      channelsHtml +=
        '<a class="btn-channel wa" target="_blank" rel="noopener" href="' +
        esc(waLink) + '" data-wa-contact>' +
        ICON_WHATSAPP + "<span>Falar com " + esc(waNome) + " no WhatsApp</span></a>";
    }
    // Fallback: bot do VDV, explicitamente identificado (nunca contato
    // direto) — só quando NENHUM canal direto do responsável existe.
    if (!tgLink && !tgPhoneLink && !waLink) {
      channelsHtml +=
        '<a class="btn-channel tg" href="' + esc(deepLink("interesse", product)) +
        '" data-ga-origin="produto_bot_vdv">' +
        ICON_TELEGRAM + "<span>Contato pelo bot do VDV (Telegram)</span></a>";
    }
    // VDV-20260916-04 — bloco do vendedor: quem vende em evidência, entre a
    // decisão (título/preço) e o contato. Iniciais em círculo (sem foto nova,
    // sem dado novo); link para a vitrine do fornecedor quando existe.
    var sellerName = (assisted && product.offer_owner_name) || product.seller_name;
    var initials = (sellerName || "?").trim().split(/\s+/)
      .map(function (w) { return w.charAt(0); }).slice(0, 2).join("").toUpperCase();
    var sellerCardHtml =
      '<div class="seller-card">' +
      '<span class="seller-avatar" aria-hidden="true">' + esc(initials) + "</span>" +
      '<div class="seller-info">' +
      '<p class="seller-name">' + esc(sellerName) + "</p>" +
      '<p class="seller-loc">' + esc(product.city) + "/" + esc(product.state) +
      (assisted ? " · 🤝 cadastro assistido no VDV" : "") + "</p>" +
      (product.supplier_slug
        ? '<a href="' + prefix + 'fornecedor/' + esc(product.supplier_slug) +
          '/">Ver todos os produtos de ' + esc(sellerName) + " &rarr;</a>"
        : "") +
      "</div></div>";

    main.innerHTML =
      // VDV-20261010-02 (F2) — back-link no main (padrão universal); o shell
      // estático traz o mesmo elemento para o estado sem JS (pré-hidratação).
      '<a class="back-link" href="' + prefix + '." data-ga-origin="produto_voltar">' +
      "&larr; Voltar para a vitrine</a>" +
      '<div class="vdv-lab-product-layout">' +
      '<div class="vdv-lab-product-media">' +
      galeriaHtml +
      "</div>" +
      '<div class="vdv-lab-product-info">' +
      '<h1 class="prod-title">' + esc(product.title) + "</h1>" +
      '<p class="prod-price">' + fmtPrice(product) + "</p>" +
      // W4 (VDV-20261107) — tipo de oferta logo após o preço (ordem de
      // decisão: nome → preço → tipo → fornecedor/localização). Usa o
      // W5 (VDV-20261107): o tipo só vira chip quando o priceLine não o mostra
      // junto ao preço (varejo/lote/item único já viram nota inline) — evita
      // “· Varejo” duplicado. Atacado (default) só aparece no chip.
      (offerType(product) === "atacado"
        ? '<p class="prod-offer">' + esc(typeLabel) + "</p>"
        : "") +
      // VDV-20261008-08 (correção Alison) — divulgação COMPACTA logo após o
      // preço (perto = a pessoa acha sem rolar): 2.6rem, Compartilhar
      // P1: compartilhar por button, sem navegacao implicita.
      // GA compartilhar_produto e a separação COMPARTILHAR ≠ CONTATO
      // (share vs contact_click R12) intactos.
      '<span class="action-label">Divulgar</span>' +
      '<div class="share-compact">' +
      '<button type="button" class="btn-share share-web" id="share-wa">' +
      ICON_SHARE + "<span>Compartilhar</span></button>" +
      '<button type="button" class="btn-share share-copy" id="copy-link-btn">' +
      ICON_LINK + '<span data-copy-label="Copiar link">Copiar link</span></button>' +
      "</div>" +
      // Fase 0 do "gostei": favoritar pela página do produto (o estado vive
      // no localStorage junto com os corações dos cards — sincronizados).
      '<button type="button" class="prod-like' + (ehFavorito(product.id) ? " is-liked" : "") +
      '" id="like-btn" data-id="' + esc(product.id) + '" aria-label="Gostei deste produto" aria-pressed="' + String(ehFavorito(product.id)) + '">' +
      FAVORITE_SVG + '<span>Gostei deste produto</span></button>' +
      // R6 (VDV-20260923-01, mestre item 19) — ordem de decisão: DISPONIBILIDADE
      // vem logo depois do preço; as CONDIÇÕES DA OFERTA (pedido mínimo etc.)
      // descem para depois da descrição.
      '<ul class="prod-facts prod-disp">' +
      "<li>📦 " + esc(AVAILABILITY_LABELS[product.availability] || "Disponível") + qty + "</li>" +
      "<li>🗓️ " + esc(freshText(product)) + "</li>" +
      "</ul>" +
      sellerCardHtml +
      // Canais de contato (VDV-20260905-05): os dois no MESMO tamanho padrão,
      // lado a lado, com as cores/logos oficiais dos canais — identifica pelo
      // ícone antes de ler. Telegram: chat DIRETO do anunciante (t.me gerado no
      // export, username só dentro do href — VDV-20260905-06); sem username,
      // cai para o deep link do bot. WhatsApp = link wa.me gerado no export.
      '<div class="contact-channels">' + channelsHtml + "</div>" +
      '<span class="wa-note">Escolha o canal para falar sobre este anúncio — o contato é direto com ' +
      (assisted ? "o responsável pela oferta." : "o anunciante.") + "</span>" +
      // VDV-20260916-04 — modelo de confiança explícito no momento da decisão
      // de contato: o VDV não fica no meio do pagamento.
      '<p class="trust-pill">O VDV não recebe o pagamento — a negociação é direta entre vocês</p>' +
      '<p class="prod-desc">' + esc(product.description) + "</p>" +
      // VDV-20261006-01 — nota de condição (defeito/enquadramento) do ramo de
      // saldos, logo após a descrição. "Categoria:" nas condições já exibe o
      // subtipo — o bloco só acrescenta a nota exigida.
      (function () {
        var cond = conditionOf(product);
        if (!cond) return "";
        var label = CONDITION_NOTE_LABELS[cond.subtype] || "Nota de condição";
        var icon = CONDITION_NOTE_ICON[cond.subtype] || "ℹ️";
        return '<p class="prod-note">' + icon + " <strong>" + esc(label) + ":</strong> " +
          esc(cond.note) + "</p>";
      })() +
      // R6 — CONDIÇÕES DA OFERTA depois da descrição (mestre item 19): a
      // decisão (nome/preço/disp/vendedor/contato) vem primeiro. Sem campo
      // estruturado de condição de pagamento — quando o anunciante escreve,
      // já está na descrição.
      '<ul class="prod-facts prod-cond">' +
      moLi +
      (product.category && product.category.name
        ? "<li>Categoria: " + esc(product.category.name) + "</li>"
        : "") +
      "</ul>" +
      "</div></div>" +
      '<p class="prod-seller">A negociação acontece direto no bot, sem cadastro neste site.</p>' +
      // Fatia 29 (VDV-20260908-03) — comentários de visitantes: seção com os
      // comentários APROVADOS (vêm do export, só name/text/date) + CTA para
      // comentar pelo bot (payload comentario_<uuid>; moderação no /admin).
      (product.comments && product.comments.length > 0
        ? '<section class="prod-comments" aria-label="Comentários sobre este produto">' +
          '<h2>💬 Comentários (' + product.comments.length + ')</h2>' +
          '<ul class="comment-list">' +
          Array.prototype.map.call(product.comments, function (c) {
            var name = c.name || "Anônimo";
            var date = c.date ? ' <span class="comment-date">' + esc(c.date) + "</span>" : "";
            return '<li class="comment"><p class="comment-text">' + esc(c.text || "") +
              '</p><p class="comment-meta">— ' + esc(name) + date + "</p></li>";
          }).join("") +
          "</ul></section>"
        : "") +
      qaSection(product) +
      // Fatia 32 (VDV-20260916-01) — "Mais em <grupo> →" espelhando a página
      // estática. SÓ quando o grupo ganhou página (gate no export). R6: no
      // bloco de navegação pós-decisão (mestre item 19 — MAIS DESTA VITRINE).
      (temPaginaGrupo
        ? '<p class="prod-more"><a href="' + prefix + 'categoria/' +
          esc(product.category.group.slug) + '/">Mais em ' +
          esc(product.category.group.name || product.category.group.slug) +
          " &rarr;</a></p>"
        : "") +
      // VDV-20260916-04 — "Continue explorando": exploração depois da decisão
      // (mesmo anunciante → mesmo grupo; cap 8; some com < 2 itens).
      '<section class="prod-related" aria-label="Continue explorando">' +
      "<h2>Continue explorando</h2>" +
      '<div class="grid" id="prod-related-grid"></div>' +
      "</section>" +
      // VDV-20260905-03 — canal de denúncia (payload denuncia_<uuid> no bot).
      '<p class="prod-report"><a href="#" id="report-link">🚩 Denunciar este anúncio</a></p>';

    // VDV-203.4.18: barra comercial mobile.
    // Preserva os canais autorizados e a telemetria existente.
    var stickyEl = $("prod-sticky");

    if (stickyEl) {

      var stickyLinks = [];

      // VDV-20261128-P1: mesma prioridade do bloco in-page (derivação
      // local à superfície — igual ao exportador: bloco e barra computam
      // a MESMA regra a partir dos mesmos inputs autorizados).
      var stickyTG = null;
      var stickyWA = null;
      if (assisted && cc && cc.link) {
        if (cc.tipo === "telegram") {
          stickyTG = cc.link;
        } else if (cc.tipo === "whatsapp") {
          stickyWA = cc.link;
        }
      } else if (!assisted) {
        if (product.telegram_contact && product.telegram_contact.link) {
          stickyTG = product.telegram_contact.link;
        }
        if (product.whatsapp && product.whatsapp.link) {
          stickyWA = product.whatsapp.link;
        }
      }
      var stickyTGPhone = null;
      if (!stickyTG && stickyWA) {
        var waMatch = /^https?:\/\/wa\.me\/(\d{10,13})(?:[?\/#].*)?$/.exec(stickyWA);
        if (waMatch) stickyTGPhone = "tg://resolve?phone=" + waMatch[1];
      }
      var stickyLinks = [];
      if (stickyTG) {
        stickyLinks.push({ channel: "tg", link: stickyTG, label: "Telegram" });
      }
      if (stickyTGPhone) {
        stickyLinks.push({ channel: "tg", link: stickyTGPhone, label: "Telegram" });
      }
      if (stickyWA) {
        stickyLinks.push({ channel: "wa", link: stickyWA, label: "WhatsApp" });
      }
      if (!stickyLinks.length) {
        // Fallback: bot do VDV, explicitamente identificado.
        stickyLinks.push({
          channel: "tg",
          link: deepLink("interesse", product),
          label: "Bot do VDV"
        });
      }

      var stickyMinimum = "";

      if (!isPecaUnica && product.minimum_order > 1) {
        stickyMinimum =
          '<span class="vdv-sticky-min">Pedido mín.: ' +
          esc(String(product.minimum_order)) + " " +
          esc(saleUnitSufixo(product) || "un") +
          "</span>";
      }

      stickyEl.classList.add("vdv-sticky-dual");

      stickyEl.innerHTML =
        '<span class="sticky-price">' +
        priceLine(product, true, false) + "</span>" +
        stickyMinimum +
        stickyLinks.map(function (item) {

          var wa = item.channel === "wa";

          return '<a class="btn-channel ' +
            item.channel +
            ' sticky-cta" target="_blank" rel="noopener" href="' +
            esc(item.link) + '">' +
            (wa ? ICON_WHATSAPP : ICON_TELEGRAM) +
            "<span>" +
            esc(item.label || (wa ? "WhatsApp" : "Telegram")) +
            "</span></a>";

        }).join("");

      stickyEl.hidden = false;

      Array.prototype.forEach.call(
        stickyEl.querySelectorAll(".sticky-cta"),
        function (stickyCta) {

          var stickyChannel =
            stickyCta.classList.contains("wa")
              ? "whatsapp" : "telegram";

          stickyCta.addEventListener("click", function () {

            telemetria("contact_click", {
              product: product.id,
              channel: stickyChannel
            });

            telemetria(stickyChannel + "_click", {
              product: product.id
            });

          });
        }
      );
    }

    // VDV-20260916-04: preenche "Continue explorando" (reusa cardEl/fill).
    var relatedGrid = main.querySelector("#prod-related-grid");
    if (relatedGrid) {
      var related = relatedProducts(catalog, product);
      if (related.length >= 2) {
        fill(relatedGrid, related);
      } else {
        relatedGrid.closest(".prod-related").hidden = true;
      }
    }

    // Fatia 27/30: link para a vitrine do fornecedor. Páginas estáticas
    // `fornecedor/` são zero-JS — o supplier_view é medido no CLIQUE no link
    // (aqui e nos chips "Vitrines do VDV" da Home), nunca na página estática.
    var supplierLink = main.querySelector('a[href*="fornecedor/"]');
    if (supplierLink && product.supplier_slug) {
      supplierLink.addEventListener("click", function () {
        telemetria("supplier_view", { supplier: product.supplier_slug });
      });
    }

    // Fatia 32: idem para o link "Mais em <grupo>" — página estática zero-JS,
    // o clique é medido aqui (só GA — sem novo tipo na ponte de telemetria,
    // que exigiria mudar o servidor).
    var catLink = main.querySelector('a[href*="categoria/"]');
    if (catLink && prodGroup) {
      catLink.addEventListener("click", function () {
        track("abrir_categoria", { categoria_slug: prodGroup.slug, event_category: "navegacao" });
      });
    }

    // Troca da foto principal ao tocar a miniatura (galeria — VDV-20260903-03).
    var likeBtn = main.querySelector("#like-btn");
    if (likeBtn) {
      likeBtn.addEventListener("click", function () {
        alternarFavorito(product.id);
      });
    }

    // Troca da foto principal ao tocar a miniatura — VDV-20260903-03, agora
    // via track com scroll-snap (VDV-20261008-08): navegação por gestos,
    // contador, setas e teclado; miniaturas e foto principal sincronizadas.
    var prepararFoto;
    var galleryTrack = main.querySelector(".gallery-track");
    if (galleryTrack && photos.length > 1) {
      var total = photos.length;
      var counter = main.querySelector(".gallery-count");
      var reduz = window.matchMedia &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      var rafNav = null;
      function pintar(i) {
        fotoSelecionada = i; // VDV-20260911-07: exibida = candidata ao share
        prepararFoto(); // foto do slide em fundo — clique abre o menu na hora
        if (counter) counter.textContent = (i + 1) + "/" + total;
        // W4 — dots acompanham o slide (mesma sincronia das miniaturas).
        Array.prototype.forEach.call(main.querySelectorAll(".gallery-dots i"), function (d, k) {
          d.classList[i === k ? "add" : "remove"]("is-on");
        });
        Array.prototype.forEach.call(main.querySelectorAll(".prod-thumb"), function (b, k) {
          b.classList[i === k ? "add" : "remove"]("is-active");
        });
      }
      function animar(destino) {
        // Transição programática de 250 ms (mestre: 200–300 ms); movimento
        // reduzido → posicionamento imediato. O swipe em si é rolagem
        // nativa do track (gesture do dedo) — não passa por aqui.
        if (rafNav) cancelAnimationFrame(rafNav);
        if (reduz) { galleryTrack.scrollLeft = destino; return; }
        var ini = galleryTrack.scrollLeft, t0 = performance.now(), dur = 250;
        function passo(t) {
          var p = Math.min(1, (t - t0) / dur);
          p = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
          galleryTrack.scrollLeft = ini + (destino - ini) * p;
          if (p < 1) rafNav = requestAnimationFrame(passo);
        }
        rafNav = requestAnimationFrame(passo);
      }
      function ir(i) {
        i = Math.max(0, Math.min(total - 1, i));
        animar(i * galleryTrack.clientWidth);
        pintar(i);
      }
      var esperaSync = null;
      galleryTrack.addEventListener("scroll", function () {
        if (esperaSync) clearTimeout(esperaSync);
        esperaSync = setTimeout(function () {
          var i = Math.round(galleryTrack.scrollLeft / Math.max(1, galleryTrack.clientWidth));
          i = Math.max(0, Math.min(total - 1, i));
          if (i !== fotoSelecionada) pintar(i);
        }, 80);
      }, { passive: true });
      galleryTrack.addEventListener("keydown", function (e) {
        if (e.key === "ArrowLeft") { e.preventDefault(); ir(fotoSelecionada - 1); }
        else if (e.key === "ArrowRight") { e.preventDefault(); ir(fotoSelecionada + 1); }
      });
      Array.prototype.forEach.call(main.querySelectorAll(".gallery-arrow"), function (b) {
        b.addEventListener("click", function () {
          ir(fotoSelecionada + (b.getAttribute("data-dir") === "prev" ? -1 : 1));
        });
      });
      Array.prototype.forEach.call(main.querySelectorAll(".prod-thumb"), function (btn, k) {
        btn.addEventListener("click", function () { ir(k); });
      });
    }

    var cta = main.querySelector('.btn-channel.tg');
    if (cta) {
      cta.addEventListener("click", function () {
        track("clique_telegram", {
          origem: cta.getAttribute("data-ga-origin") || "produto_tenho_interesse",
          event_category: "telegram",
          event_label: product.id,
          transport_type: "beacon"
        });
        telemetria("contact_click", { product: product.id, channel: "telegram" });
        // R12 (VDV-20260924-01, mestre item 45): idem whatsapp_click.
        telemetria("telegram_click", { product: product.id });
        sinal("contact_click", { product: product.id, channel: "telegram" });
      });
    }

    var share = main.querySelector("#share-wa");
    if (share) {
      // VDV-20261008-08 (8ª, spec do Alison): cada degrau da cadeia DIZ o que
      // aconteceu — nota curta ao anexar, ao não conseguir, ou ao baixar.
      function nota(msg) {
        var bloco = share.parentNode; // .share-compact (VDV-20261008-08)
        if (!bloco || !bloco.parentNode) return;
        var el = document.createElement("span");
        el.className = "copied-note";
        el.textContent = msg;
        bloco.parentNode.insertBefore(el, bloco.nextSibling);
        setTimeout(function () { el.remove(); }, 10000);
      }
      // VDV-20261008-08 (9ª, spec do Alison / prompt mestre W3C-MDN-web.dev):
      // navegador sem suporte a compartilhar arquivos → nota + download da
      // foto em exibição (nunca abrir por link, nunca wa.me automático).
      function nomeArquivo() {
        return "vdv-" + product.id +
          (fotoSelecionada > 0 ? "-" + (fotoSelecionada + 1) : "") + ".jpg";
      }
      function baixarFoto() {
        var src = prefix + (photos[fotoSelecionada] || photos[0]);
        var a = document.createElement("a");
        a.href = src;
        a.download = nomeArquivo();
        document.body.appendChild(a);
        a.click();
        a.parentNode.removeChild(a);
      }

      // VDV-20261008-08 (9ª, prompt mestre W3C/MDN/web.dev): a foto PREPARA em
      // fundo — na abertura e em cada troca de slide (pintar) — para o
      // navigator.share abrir na MESMA hora do toque (fetch dentro do clique
      // expira a ativação do gesto). Com proteção de CORRIDA (troca rápida de
      // slides: preparo antigo não sobrescreve a seleção nova) e CACHE por
      // src (nada de reconverter a mesma foto). Integridade: rejeita blob
      // vazio.
      var seqPreparo = 0; // nº do preparo em curso — descarta resultado velho
      var srcDe = null; // src do arquivoPronto em cache (anti-reconversão)
      prepararFoto = function prepararFoto() {
        var src = prefix + (photos[fotoSelecionada] || photos[0]);
        if (!src) { arquivoPronto = null; srcDe = null; return; }
        if (!src) {
          ++seqPreparo;
          arquivoPronto = null;
          srcDe = null;
          return;
        }
        if (srcDe === src) return; // já em cache (anti-reconversão)
        arquivoPronto = null;
        srcDe = null;
        var pedido = ++seqPreparo;
        fetch(src)
          .then(function (r) {
            if (!r.ok) throw new Error("HTTP " + r.status);
            return r.blob();
          })
          .then(function (blob) {
            if (pedido !== seqPreparo) return; // corrida: seleção já mudou
            if (!blob || !blob.size) throw new Error("vazio");
            arquivoPronto = new File([blob], nomeArquivo().slice(0, -4) +
            (blob.type === "image/webp" ? ".webp" :
             blob.type === "image/png" ? ".png" : ".jpg"),
              { type: blob.type || "image/jpeg" });
            srcDe = src;
          })
          .catch(function () {
            if (pedido === seqPreparo) { arquivoPronto = null; srcDe = null; }
          }); // o toque seguinte refaz a tentativa
      };
      prepararFoto(); // página aberta: foto principal já preparada

      share.addEventListener("click", function (ev) {
        ev.preventDefault(); // Divulgar nunca navega: ou menu, ou nota/baixar
        track("compartilhar_produto", {
          produto_id: product.id,
          event_category: "compartilhamento",
          event_label: product.id,
          transport_type: "beacon"
        });
        telemetria("share", { product: product.id });
        sinal("share", { product: product.id });
        // VDV-20261008-08 (9ª, spec do Alison / prompt mestre W3C-MDN-web.dev):
        // Divulgar compartilha a FOTO em exibição como ARQUIVO com CAMINHO DE
        // RETORNO — o link direto do anúncio vai DENTRO do text (4ª: url+files
        // quebra no Chrome Android):
        //   canShare(payload) → menu nativo com a foto anexada + legenda com
        //     título, preço e link;
        //   share existe MAS arquivos não permitidos → menu nativo com
        //     texto+link (a foto fica à mão: toque longo nela para salvar);
        //   sem share nenhum (navegador interno de apps) → nota + baixar a
        //     foto (o Copiar link ao lado cobre o envio manual);
        //   foto ainda preparando → nota "toque de novo" (nada navega);
        //   AbortError (fechou o menu) → nada acontece.
        // Limitação da spec (W3C): o app de DESTINO pode descartar a legenda —
        // a entrega real é confirmada no celular (matriz de teste do Alison).
        // VDV-20261011-01 (pedido do Alison): legenda em linhas — título,
        // Preço: e linha "Fornecedor:" (dono da oferta em assistido; nunca o
        // operador). shareLegend é o mesmo molde do data-share-text estático.
        var dados = {
          title: product.title,
          text: shareLegend(product),
          url: shareUrl(product, "compartilhamento")
        };
        if (!navigator.share) {
          nota("Este navegador não tem o menu de compartilhar — " +
            "baixei a foto embaixo (ou use Copiar link ao lado).");
          baixarFoto();
          return;
        }
        if (!arquivoPronto) {
          prepararFoto(); // fica pronto para o próximo toque
          nota("A foto ainda está preparando — toque de novo em um instante.");
          return;
        }
        var comFoto = {
          files: [arquivoPronto],
          title: product.title,
          text: shareLegend(product) +
            "\n\nVeja mais fotos e fale com o fornecedor:\n\n" +
            shareUrl(product, "compartilhamento")
            // link de retorno DENTRO do text (4ª) — sem campo url com foto
        };
        if (!navigator.canShare ||
            !navigator.canShare({ files: [arquivoPronto] }) ||
            !navigator.canShare(comFoto)) {
          // Cenário C: sem anexo, o menu nativo segue com texto+link; a foto
          // fica à mão (toque longo nela para salvar).
          nota("Este navegador não permite anexar fotos — o menu abre com " +
            "o texto e o link; toque longo na foto para salvá-la.");
          return navigator.share(dados).catch(function (err) {
            if (err && err.name === "AbortError") return; // fechou o menu
            nota("O navegador recusou o menu (" +
              ((err && err.name) || "erro") + ") — toque de novo.");
          });
        }
        return navigator.share(comFoto).catch(function (err) {
          if (err && err.name === "AbortError") return; // fechou o menu
          nota("Compartilhar não funcionou (" +
            ((err && err.name) || "erro") + ") — toque de novo.");
        });
      });
    }

    var copiarLink = main.querySelector("#copy-link-btn");
    if (copiarLink) {
      copiarLink.addEventListener("click", function () {
        var url = shareUrl(product, "compartilhamento");
        var rotulo = copiarLink.querySelector("[data-copy-label]");
        function pronto() {
          copiarLink.classList.add("is-copied");
          if (rotulo) rotulo.textContent = "Link copiado ✓";
          setTimeout(function () {
            copiarLink.classList.remove("is-copied");
            if (rotulo) rotulo.textContent = "Copiar link";
          }, 2500);
          // VDV-INTEL-004 (17/12): copiar link é ação de compartilhar —
          // emissor compartilhado: consentida (com aceite) + operacional
          // (sempre). Registra SOMENTE após cópia bem-sucedida.
          telemetria("share", { product: product.id });
          sinal("share", { product: product.id });
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(url).then(pronto);
        } else {
          var t = document.createElement("textarea");
          t.value = url;
          document.body.appendChild(t);
          t.select();
          try { document.execCommand("copy"); pronto(); } catch (e) {}
          t.parentNode.removeChild(t);
        }
        track("copiar_link_produto", {
          produto_id: product.id,
          event_category: "compartilhamento",
          event_label: product.id,
          transport_type: "beacon"
        });
      });
    }

    // Fatia 24 (VDV-20260904-01): CTA do WhatsApp comercial do anunciante.
    var waContact = main.querySelector("[data-wa-contact]");
    if (waContact) {
      waContact.addEventListener("click", function () {
        track("contato_whatsapp", {
          produto_id: product.id,
          event_category: "contato",
          event_label: product.id,
          transport_type: "beacon"
        });
        telemetria("contact_click", { product: product.id, channel: "whatsapp" });
        // R12 (VDV-20260924-01, mestre item 45): especificidade do canal —
        // contact_click continua (dashboards); whatsapp_click isola o canal
        // para o funil de conversão (maior CTA da página de produto).
        telemetria("whatsapp_click", { product: product.id });
        sinal("contact_click", { product: product.id, channel: "whatsapp" });
      });
    }

    // VDV-20260905-03: link de denúncia do anúncio — binding manual (o
    // renderStaticLinks roda antes do innerHTML dinâmico).
    var report = main.querySelector("#report-link");
    if (report) {
      report.href = deepLink("denuncia", product);
      report.addEventListener("click", function () {
        track("produto_denuncia", {
          produto_id: product.id,
          event_category: "moderacao",
          event_label: product.id,
          transport_type: "beacon"
        });
      });
    }

    if (window.VDVQA) {
      window.VDVQA.bind(main);
    }
  }

  function setOg(prop, value) {
    var el = document.querySelector('meta[property="' + prop + '"]');
    if (el) el.setAttribute("content", value);
  }

  // ----------------------------------------------------------- explorar (R5)
  // R5 (VDV-20260923-01, mestre item 16) — página /explorar/ substitui a grade
  // completa "Explore a vitrine" da Home. Busca textual + filtros (categoria
  // em 2 níveis, disponibilidade e tipo de oferta — só os que têm dados no
  // catálogo; sem filtro de preço/cidade com catálogo pequeno), ordenação
  // (recentes/preço), contagem, chips de filtros ativos removíveis e
  // zero-result com caminhos. Sem login: favoritos ficam no localStorage.
  // Filtros preservados ao voltar: reusa o HOME_STATE_KEY da Home.
  function initExplorar(catalog) {
    var products = catalog.products || [];
    var status = $("status");
    if (status) status.textContent = "";
    window.__vdvCatalogProducts = products;

    var input = $("search");
    var clearBtn = $("clear-search");
    var selGrupo = $("x-grupo");
    var selSub = $("x-sub");
    var selTipo = $("x-tipo");
    var selOrdem = $("x-ordem");
    var availBtn = $("x-avail");
    var countEl = $("x-count");
    var chipsEl = $("x-chips");
    var gridEl = $("x-grid");
    var zeroEl = $("x-zero");
    var catsEl = $("x-cats");

    var AVAIL_FILTER = { value: "pronta_entrega", label: "⚡ Pronta entrega" };
    var q = "", grp = "", sub = "", tipo = "", avail = "";
    var ordem = "recentes";
    var ultimaBuscaEnviada = "";

    // Taxonomia em 2 níveis derivada dos produtos (mesma fonte da Home).
    var groups = {};
    products.forEach(function (p) {
      var c = p.category || {};
      var g = c.group || {};
      if (!g.slug) return;
      var gr = groups[g.slug] ||
        (groups[g.slug] = { slug: g.slug, name: g.name || g.slug, n: 0, subs: {} });
      gr.n += 1;
      var subG = gr.subs[c.slug] ||
        (gr.subs[c.slug] = { slug: c.slug, name: c.name || c.slug, n: 0 });
      subG.n += 1;
    });

    // Filtros só com dados no catálogo (nunca botão que não faz nada).
    var hasPronta = products.some(function (p) {
      return p.availability === "pronta_entrega";
    });
    if (availBtn) availBtn.hidden = !hasPronta;

    var tipos = {};
    products.forEach(function (p) { tipos[offerType(p)] = true; });
    Object.keys(tipos).sort().forEach(function (t) {
      var opt = document.createElement("option");
      opt.value = t;
      opt.textContent = OFFER_TYPE_LABELS[t] || t;
      selTipo.appendChild(opt);
    });

    function fillGrupoOptions() {
      selGrupo.innerHTML = "";
      var optAll = document.createElement("option");
      optAll.value = "";
      optAll.textContent = "Todas as categorias";
      selGrupo.appendChild(optAll);
      Object.keys(groups)
        .map(function (k) { return groups[k]; })
        .sort(function (a, b) { return b.n - a.n; })
        .forEach(function (gr) {
          var opt = document.createElement("option");
          opt.value = gr.slug;
          opt.textContent = gr.name + " (" + gr.n + ")";
          selGrupo.appendChild(opt);
        });
    }
    function fillSubOptions() {
      selSub.innerHTML = "";
      var optAll = document.createElement("option");
      optAll.value = "";
      optAll.textContent = "Todas as subcategorias";
      selSub.appendChild(optAll);
      var current = grp ? groups[grp] : null;
      selSub.disabled = !current;
      if (!current) return;
      Object.keys(current.subs)
        .map(function (k) { return current.subs[k]; })
        .filter(function (s) { return s.slug !== current.slug; })
        .sort(function (a, b) { return b.n - a.n; })
        .forEach(function (s) {
          var opt = document.createElement("option");
          opt.value = s.slug;
          opt.textContent = s.name + " (" + s.n + ")";
          selSub.appendChild(opt);
        });
    }
    fillGrupoOptions();
    fillSubOptions();

    // W3 (VDV-20261107) — chips de categoria: os grupos do catálogo viram
    // atalhos selecionáveis logo abaixo da busca (faixa rolável no mobile).
    // Montados UMA vez; depois só o aria-pressed acompanha o estado (o foco
    // do teclado não se perde a cada tecla da busca). O select de categoria
    // segue como filtro de 2 níveis — o chip é o atalho do nível 1.
    function renderCats() {
      if (!catsEl) return;
      if (!catsEl.__vdvMontado) {
        catsEl.__vdvMontado = true;
        var mk = function (slug, label) {
          var b = document.createElement("button");
          b.type = "button";
          b.className = "chip";
          b.setAttribute("data-grp", slug);
          b.textContent = label;
          b.addEventListener("click", function () {
            grp = slug;
            sub = "";
            syncControles();
            aplicar();
          });
          catsEl.appendChild(b);
        };
        mk("", "Todas");
        Object.keys(groups)
          .map(function (k) { return groups[k]; })
          .sort(function (a, b) { return b.n - a.n; })
          .forEach(function (gr) { mk(gr.slug, gr.name + " (" + gr.n + ")"); });
      }
      var bs = catsEl.querySelectorAll("button[data-grp]");
      for (var i = 0; i < bs.length; i++) {
        bs[i].setAttribute("aria-pressed",
          String(bs[i].getAttribute("data-grp") === grp));
      }
    }

    // Chips de filtros ativos, removíveis (um por filtro aplicado).
    function activeChips() {
      var out = [];
      if (grp) {
        out.push({
          label: groups[grp] ? groups[grp].name : grp,
          clear: function () { grp = ""; sub = ""; }
        });
      }
      if (sub) {
        var g = groups[grp];
        var nome = g && g.subs[sub] ? g.subs[sub].name : sub;
        out.push({
          label: nome,
          clear: function () { sub = ""; }
        });
      }
      if (avail) {
        out.push({
          label: AVAIL_FILTER.label,
          clear: function () { avail = ""; }
        });
      }
      if (tipo) {
        out.push({
          label: OFFER_TYPE_LABELS[tipo] || tipo,
          clear: function () { tipo = ""; }
        });
      }
      if (q) {
        out.push({
          label: "“" + q + "”",
          clear: function () { q = ""; input.value = ""; }
        });
      }
      return out;
    }

    function aplicar() {
      var searching = q !== "" || grp !== "" || sub !== "" ||
        tipo !== "" || avail !== "";
      var found = products.filter(function (p) {
        if (avail && p.availability !== "pronta_entrega") return false;
        if (sub && p.category.slug !== sub) return false;
        if (grp && (!p.category.group || p.category.group.slug !== grp)) return false;
        if (tipo && offerType(p) !== tipo) return false;
        if (!q) return true;
        var hay = (p.title + " " + p.description + " " + p.category.name + " " +
          p.city + " " + p.seller_name).toLowerCase();
        return q.split(" ").every(function (term) {
          return hay.indexOf(term) !== -1;
        });
      });
      if (ordem === "preco") {
        found = found.slice().sort(function (a, b) {
          return Number(a.price) - Number(b.price);
        });
      }

      var ctx = [];
      if (grp) ctx.push(groups[grp] ? groups[grp].name : grp);
      if (sub) {
        var g = groups[grp];
        ctx.push(g && g.subs[sub] ? g.subs[sub].name : sub);
      }
      countEl.textContent = found.length
        ? found.length + " oferta" + (found.length > 1 ? "s" : "") +
          (q ? " para “" + input.value.trim() + "”" : "") +
          (ctx.length ? " · " + ctx.join(" › ") : "")
        : "";

      chipsEl.innerHTML = "";
      activeChips().forEach(function (chip) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "chip chip-x";
        b.setAttribute("aria-label", "Remover filtro " + chip.label);
        b.innerHTML = esc(chip.label) + ' <span aria-hidden="true">×</span>';
        b.addEventListener("click", function () {
          chip.clear();
          syncControles();
          aplicar();
        });
        chipsEl.appendChild(b);
      });

      var skelWraps = gridEl.__vdvSkeletonWraps;
      if (skelWraps && !gridEl.__vdvCheio) {
        // CWV (R12 follow, 02/10 — CLS do /explorar/): 1º preenchimento reusa
        // os wraps dos skeletons 1:1 (replace in-place) e depois anexa o
        // resto — UM reflow, sem o frame de grade vazia que fazia o rodapé
        // pular duas vezes. Preenchimentos seguintes (filtros) refazem limpo.
        gridEl.__vdvCheio = true;
        var n = Math.min(skelWraps.length, found.length);
        for (var i = 0; i < n; i++) {
          var wrap = skelWraps[i];
          if (wrap && wrap.parentNode === gridEl) {
            wrap.replaceChild(cardEl(found[i]), wrap.firstChild);
          }
        }
        for (var j = n; j < skelWraps.length; j++) {
          if (skelWraps[j] && skelWraps[j].parentNode === gridEl) {
            gridEl.removeChild(skelWraps[j]);
          }
        }
        var resto = document.createDocumentFragment();
        for (var k = n; k < found.length; k++) resto.appendChild(cardEl(found[k]));
        gridEl.appendChild(resto);
      } else {
        gridEl.innerHTML = "";
        found.forEach(function (p) { gridEl.appendChild(cardEl(p)); });
      }
      gridEl.hidden = found.length === 0;
      zeroEl.hidden = !(searching && found.length === 0);
      if (clearBtn) clearBtn.hidden = !searching;
      renderCats();

      // Fatia 30 — busca é evento de intenção: 1 evento por assinatura mudada.
      var assinatura = q + "|" + sub + "|" + grp + "|" + tipo + "|" + avail;
      if (assinatura !== ultimaBuscaEnviada) {
        ultimaBuscaEnviada = assinatura;
        telemetria("search", { category: sub || grp || null });
        if (searching && !found.length) {
          telemetria("search_zero_result", { category: sub || grp || null });
        }
      }
    }

    // Controles seguem o estado (restore, chips removíveis e botão limpar).
    function syncControles() {
      input.value = q;
      selGrupo.value = grp;
      fillSubOptions();
      selSub.value = sub;
      selTipo.value = tipo;
      selOrdem.value = ordem;
      if (availBtn) {
        availBtn.setAttribute("aria-pressed", String(avail === AVAIL_FILTER.value));
      }
    }

    input.addEventListener("input", function () {
      q = input.value.replace(/\s+/g, " ").trim().toLowerCase();
      aplicar();
    });
    function limparTudo() {
      q = ""; grp = ""; sub = ""; tipo = ""; avail = "";
      syncControles();
      aplicar();
      input.focus({ preventScroll: true });
    }
    clearBtn.addEventListener("click", limparTudo);
    var zeroLimpar = $("x-limpar");
    if (zeroLimpar) zeroLimpar.addEventListener("click", limparTudo);
    selGrupo.addEventListener("change", function () {
      grp = selGrupo.value;
      sub = "";
      fillSubOptions();
      aplicar();
    });
    selSub.addEventListener("change", function () {
      sub = selSub.value;
      aplicar();
    });
    selTipo.addEventListener("change", function () {
      tipo = selTipo.value;
      aplicar();
    });
    selOrdem.addEventListener("change", function () {
      ordem = selOrdem.value;
      aplicar();
    });
    if (availBtn) {
      availBtn.addEventListener("click", function () {
        avail = avail === AVAIL_FILTER.value ? "" : AVAIL_FILTER.value;
        syncControles();
        aplicar();
      });
    }

    // Fatia 50 — sugestões na busca do /explorar/: produto navega (snapshot
    // de retorno), categoria/grupo preenchem os selects equivalentes.
    wireSugestoes(input, $("x-sg"), products, function (s) {
      if (s.kind === "produto") {
        saveExplorarState();
        window.location.href = "../produto/index.html?id=" + encodeURIComponent(s.p.id);
        return;
      }
      if (s.kind === "grupo") {
        if (!groups[s.slug]) return;
        grp = s.slug;
        sub = "";
      } else {
        var gSg = groups[s.group];
        if (!gSg || !gSg.subs[s.slug]) return;
        grp = s.group;
        sub = s.slug;
      }
      syncControles();
      aplicar();
    });

    // Filtros preservados ao voltar (reuso do snapshot da Home/Vitrine).
    function saveExplorarState() {
      try {
        sessionStorage.setItem(HOME_STATE_KEY, JSON.stringify({
          scrollY: window.scrollY,
          q: input.value,
          cat: sub,
          grp: grp,
          avail: avail,
          tipo: tipo,
          ordem: ordem
        }));
      } catch (e) { /* modo privado: sem snapshot */ }
    }
    document.addEventListener("click", function (ev) {
      if (ev.defaultPrevented || ev.button !== 0 ||
          ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return;
      var t = ev.target;
      var a = t && t.closest ? t.closest(
        'a[href*="produto/index.html?id="], a[href="../"]'
      ) : null;
      if (a) saveExplorarState();
    });

    // VDV-20261010-02 (F4) — busca compartilhável: o form GET do /explorar/ e
    // o searchform do header (individuais, desktop) chegam aqui com ?q= — e,
    // se o link compartilhado carregar filtro, grp/sub. A URL explícita
    // prefere ao snapshot interno (quem compartilhou ditou o contexto — sem
    // restauração de scroll, que pularia o usuário para o meio da lista);
    // ?o= não colide (whitelist separada, ORIGEM_PARAMS, app.js:88).
    var urlDriven = false;
    try {
      var params = new URLSearchParams(window.location.search);
      var urlQ = params.get("q");
      var urlGrp = params.get("grp");
      var urlSub = params.get("sub");
      if (typeof urlQ === "string" && urlQ.trim()) {
        q = urlQ.replace(/\s+/g, " ").trim().toLowerCase();
        urlDriven = true;
      }
      if (urlGrp && groups[urlGrp]) {
        grp = urlGrp;
        sub = "";
        urlDriven = true;
      }
      if (urlSub) {
        // Slugs inválidos (não existentes no catálogo) são ignorados —
        // nunca mostrar "0 ofertas" com filtro que já não existe.
        var gOwner = "";
        if (urlGrp && groups[urlGrp] && groups[urlGrp].subs[urlSub]) {
          gOwner = urlGrp;
        } else if (!urlGrp) {
          Object.keys(groups).some(function (gk) {
            if (groups[gk].subs[urlSub]) { gOwner = gk; return true; }
            return false;
          });
        }
        if (gOwner) { grp = gOwner; sub = urlSub; urlDriven = true; }
      }
    } catch (e) { /* sem URLSearchParams: segue com estado limpo */ }

    if (!urlDriven) {
      try {
        var raw = sessionStorage.getItem(HOME_STATE_KEY);
        if (raw) {
          sessionStorage.removeItem(HOME_STATE_KEY);
          var snap = JSON.parse(raw);
          if (snap && typeof snap === "object") {
            q = typeof snap.q === "string" ? snap.q.toLowerCase() : "";
            grp = typeof snap.grp === "string" ? snap.grp : "";
            sub = typeof snap.cat === "string" ? snap.cat : "";
            avail = snap.avail === AVAIL_FILTER.value ? snap.avail : "";
            tipo = Object.prototype.hasOwnProperty.call(tipos, snap.tipo)
              ? snap.tipo : "";
            ordem = snap.ordem === "preco" ? "preco" : "recentes";
            if (grp && !groups[grp]) { grp = ""; sub = ""; }
            if (sub) {
              var gs = groups[grp];
              if (!gs || !gs.subs[sub] || sub === grp) sub = "";
            }
            syncControles();
            aplicar();
            if (snap.scrollY) {
              requestAnimationFrame(function () { window.scrollTo(0, snap.scrollY); });
            }
          }
        }
      } catch (e) { /* snapshot inválido: segue com estado limpo */ }
    }

    if (urlDriven) {
      syncControles();
      aplicar();
    }

    // (F4) Primeira aplicação — chegada direta sem snapshot (searchform das
    // individuais, topnav de outra página, URL limpa) também preenche a
    // grade; antes, o grid só preenchia quando um snapshot interno (Home →
    // explorar) disparava o aplicar(). Direto: grade completa com o catálogo.
    if (!urlDriven) {
      try {
        var raw2 = sessionStorage.getItem(HOME_STATE_KEY);
        if (!raw2) aplicar();
      } catch (e) { aplicar(); }
    }
  }

  // ---------------------------------------------------------- favoritos (R5)
  // Página /favoritos/ — a lista de compras do comprador vira página própria
  // (antes: seção da Home). Sem login: corações salvos no localStorage; só
  // produtos ainda presentes no catálogo aparecem. Estado vazio com CTA para
  // /explorar/ (plano R5, mestre item 17).
  function initFavoritos(catalog) {
    var status = $("status");
    if (status) status.textContent = "";
    window.__vdvCatalogProducts = catalog.products || [];
    renderFavoritos();
  }

  // ------------------------------------------------- navegação Procura (VDV-20261016-04)
  // Parte A: o botão "Procura" (topnav e bottombar) leva a "O que estão
  // buscando" (#procuras) quando há demandas publicadas; sem Procuras, ao
  // bloco de criação (#procura, no final). Funciona por clique (home),
  // hashchange (volto de páginas internas) e ao fim do fetch de
  // procuras.json — quando a seção decide visível/oculta de verdade. A âncora
  // nativa não serve: a seção começa hidden e o fetch é assíncrono.
  // VDV-20261018-01: deep links para os DOIS hashes — quem abrir um link com
  // #procuras (link direto à seção) também pousa na seção quando ela fica
  // visível; a âncora nativa não rola (seção hidden no load, fetch async).
  var PROCURA_HASHES = "#procura|#procuras";
  function isProcuraHash(hash) {
    return hash === "#procura" || hash === "#procuras";
  }
  function procuraNavTarget() {
    var section = $("procuras");
    if (section && !section.hidden) return section;
    return $("procura");
  }
  function goProcura() {
    var target = procuraNavTarget();
    if (!target) return false;
    var reduceMotion = window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" });
    return true;
  }
  function initProcuraNav() {
    if (document.body.getAttribute("data-page") !== "home") return;
    document.addEventListener("click", function (ev) {
      var link = ev.target &&
        ev.target.closest && ev.target.closest('a[href$="#procura"], a[href$="#procuras"]');
      if (!link) return;
      var href = link.getAttribute("href") || "";
      // Só âncora LOCAL da home (#procura/#procuras). Links `{rel}#procura`
      // vindo de páginas internas navegam de verdade e são cobertos pelo
      // hashchange / pelo re-check ao fim do fetch.
      if (href !== "#procura" && href !== "#procuras") return;
      ev.preventDefault();
      if (goProcura() && history.replaceState) {
        history.replaceState(null, "", href);
      }
    });
    window.addEventListener("hashchange", function () {
      if (isProcuraHash(location.hash)) goProcura();
    });
  }

  // ------------------------------------------------- bottom bar (VDV-20260916-04)
  // VDV-20260916-04 — navegação mobile fixa. R5 (VDV-20260923-01): Explorar e
  // Favoritos viram páginas próprias — links de navegação (href sem "#")
  // navegam de verdade; só âncoras locais são interceptadas para rolar suave.
  // Procura rola ao topo e foca o campo de busca (a página /explorar/ também
  // tem input#search — o atalho funciona nas duas). Zero telemetria nova.
  function initBottombar() {
    var bar = document.querySelector(".bottombar");
    if (!bar) return;
    var reduceMotion = window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var scrollOpt = { behavior: reduceMotion ? "auto" : "smooth" };
    var links = bar.querySelectorAll("a");

    function markCurrent(link) {
      for (var i = 0; i < links.length; i++) {
        links[i].removeAttribute("aria-current");
      }
      if (link) link.setAttribute("aria-current", "page");
    }

    bar.addEventListener("click", function (ev) {
      var link = ev.target.closest("a");
      if (!link) return;
      var hash = link.getAttribute("href") || "";
      if (hash.charAt(0) !== "#") return; // navegação entre páginas: deixa passar
      ev.preventDefault();
      markCurrent(link);
      // R8 (VDV-20260923-01): Procura não tem caso especial — o item leva ao
      // bloco único (#procura) que explica ANTES de sair da página; o deep
      // link para o bot só existe no CTA do bloco (com telemetria própria).
      // VDV-20261016-04 (Parte A): #procura na home roteia pelo DESTINO
      // dinâmico (seção "O que estão buscando" ⇢ fallback bloco de criação).
      // VDV-20261018-01: os dois hashes da procura roteiam pelo destino.
      if (isProcuraHash(hash)) {
        goProcura();
        return;
      }
      var target = $(hash.slice(1));
      if (!target || target.hidden) return;
      target.scrollIntoView(scrollOpt);
    });
  }

  // ------------------------------------------------------------ skeletons
  // R12 (VDV-20260924-01, mestre item 39): skeleton com o mesmo encaixe do
  // card real (card-wrap > .card com mídia 4/5 + corpo) — ocupa a grade
  // durante o fetch de products.json para evitar layout shift; nada de
  // spinner. Removido assim que o catálogo chega (ou falha).
  function renderSkeletons(page) {
    // W1 (VDV-20261102) — a Home revela TODAS as seções dinâmicas com
    // placeholders (renderHomeSkeletons); explorar/favoritos seguem o fluxo
    // original de cards.
    if (page === "home") { renderHomeSkeletons(); return; }
    var targets = [];
    if (page === "explorar") {
      targets.push({ grid: "x-grid", n: 8 });
    } else if (page === "favoritos") {
      targets.push({ grid: "grid-favoritos", section: "section-favoritos", n: 8 });
    }
    targets.forEach(function (t) {
      var grid = $(t.grid);
      if (!grid) return;
      var frag = document.createDocumentFragment();
      for (var i = 0; i < t.n; i++) {
        var wrap = document.createElement("div");
        wrap.className = "card-wrap";
        var sk = document.createElement("div");
        sk.className = "card card-skeleton";
        sk.setAttribute("aria-hidden", "true");
        sk.innerHTML =
          '<div class="sk-media"></div>' +
          '<div class="card-body">' +
          '<div class="sk-line sk-line-price"></div>' +
          '<div class="sk-line sk-line-title"></div>' +
          '<div class="sk-line sk-line-short"></div>' +
          "</div>";
        wrap.appendChild(sk);
        frag.appendChild(wrap);
      }
      grid.appendChild(frag);
      // CWV (R12 follow, 02/10 — CLS do /explorar/): memoriza os wraps dos
      // skeletons — o PRIMEIRO preenchimento da grade os consome 1:1
      // (aplicar()), em vez de remover tudo e recriar; assim o rodapé não
      // pula duas vezes (down→up→down) em um reflow único ao chegar o JSON.
      if (t.grid === "x-grid") {
        grid.__vdvSkeletonWraps = Array.prototype.slice.call(grid.children);
      }
      var sec = t.section && $(t.section);
      if (sec) sec.hidden = false; // ocupa o lugar do conteúdo durante o load
    });
  }

  function clearSkeletons() {
    var nodes = document.querySelectorAll(".card-skeleton");
    for (var i = 0; i < nodes.length; i++) {
      var wrap = nodes[i].parentNode;
      if (wrap && wrap.parentNode) wrap.parentNode.removeChild(wrap);
    }
  }

  // ------------------------------------------------------------------ boot
  document.addEventListener("DOMContentLoaded", function () {
    initBottombar();
    initProcuraNav();
    var page = document.body.getAttribute("data-page");
    renderSkeletons(page);
    // W6 (VDV-20261107) — explorar: reserva a altura dos chips de categoria
    // ANTES do fetch (o render pós-fetch não desloca a filter-bar: CLS 0).
    // Menor ajuste possível; sem fetch o espaço reserva é ~1 chip de altura.
    if (page === "explorar") {
      var xcats = $("x-cats");
      // display:flex vence o .x-cats:empty{display:none} (declared later wins)
      if (xcats) xcats.style.cssText = "display:flex;min-height:2.75rem";
    }
    fetch(prefix + "data/products.json")
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (catalog) {
        // CWV (R12 follow, 02/10 — CLS do /explorar/): aqui os skeletons do
        // /explorar/ NÃO são limpos antes — o initExplorar os consome 1:1 no
        // primeiro aplicar() e o clearSkeletons de baixo só limpa sobras.
        renderStaticLinks(catalog.bot_username || DEFAULT_BOT);
        if (page === "produto") { clearSkeletons(); initProduto(catalog); }
        else if (page === "explorar") { initExplorar(catalog); clearSkeletons(); }
        else if (page === "favoritos") { clearSkeletons(); initFavoritos(catalog); }
        else if (page === "home") {
          initHome(catalog);
          // VDV-20260912-01: abertura da HOME é sinal operacional sem
          // referência — o denominador do funil (chegou → interagiu).
          sinal("page_view");
        }
      })
      .catch(function () {
        clearSkeletons();
        // W1 (anti-CLS): no erro, as seções com placeholders voltam ao
        // estado inicial (escondidas) — nada de seção fantasma no ar.
        hidePlaceholderSections();
        var s = $("status");
        if (page === "explorar") {
          // W3 (VDV-20261107) — falha do fetch com caminho de saída: cartão
          // de erro com retry + CTA Procura; a lista estática do explorar
          // continua visível como fallback (sem mensagem duplicada no status).
          var xe = $("x-erro");
          if (xe) {
            xe.hidden = false;
            if (s) s.textContent = "";
            var rt = $("x-retry");
            if (rt) {
              rt.addEventListener("click", function () { location.reload(); });
            }
          }
        }
        if (page === "produto") {
          // W4 (VDV-20261107) — erro de fetch do produto em cartão: retry +
          // CTA Procura (deep link real), back-link preservado no topo.
          var pm = $("produto-main");
          if (pm) {
            pm.innerHTML =
              '<a class="back-link" href="' + prefix + '." data-ga-origin="produto_voltar">' +
              "&larr; Voltar para a vitrine</a>" +
              '<section class="x-estado" aria-label="Erro ao carregar o produto">' +
              '<span class="x-estado-ico" aria-hidden="true">📡</span>' +
              "<h2>Não foi possível carregar este produto</h2>" +
              "<p>Verifique sua conexão e tente de novo em alguns instantes — ou diga " +
              "o que você procura e a procura chega até quem vende.</p>" +
              '<div class="empty-actions">' +
              '<button type="button" class="btn btn-ghost" id="prod-retry">Tentar novamente</button>' +
              '<a class="btn btn-primary" data-deep-link="procura" href="' +
              esc(deepLink("procura")) + '">Criar uma Procura</a>' +
              "</div></section>";
            var pr = $("prod-retry");
            if (pr) pr.addEventListener("click", function () { location.reload(); });
          }
        }
        if (page === "favoritos") {
          // W5 (VDV-20261107) — erro de fetch em cartão, no padrão W3/W4:
          // retry + CTA Explorar (a lista já vem do localStorage + catálogo,
          // então o erro é do fetch — mensagem honesta e caminho de saída).
          var fm = document.querySelector("main");
          if (fm) {
            fm.innerHTML =
              '<h1>Meus favoritos</h1>' +
              '<section class="x-estado" aria-label="Erro ao carregar os favoritos">' +
              '<span class="x-estado-ico" aria-hidden="true">📡</span>' +
              "<h2>Não foi possível carregar os favoritos</h2>" +
              "<p>Seus salvos continuam neste navegador. Verifique a conexão e tente de novo.</p>" +
              '<div class="empty-actions">' +
              '<button type="button" class="btn btn-ghost" id="fav-retry">Tentar novamente</button>' +
              '<a class="btn btn-primary" href="' + prefix + 'explorar/">Explorar a vitrine</a>' +
              "</div></section>";
            var fr = $("fav-retry");
            if (fr) fr.addEventListener("click", function () { location.reload(); });
            var fs = $("status");
            if (fs) fs.textContent = "";
          }
        }
        if (s && !(page === "explorar" && xe && !xe.hidden) && page !== "favoritos") {
          s.textContent =
            "Não foi possível carregar o catálogo agora. Recarregue a página em alguns instantes.";
        }
        ["section-novidades", "home-novidades"].forEach(function (id) {
          var el = $(id);
          if (el) el.hidden = true;
        });
      });
  });

  // ------------------------------------------------------------ anti-CLS W1
  // W1 (VDV-20261102) — anti-CLS da Home: as seções dinâmicas (atalhos,
  // bandas, destaque, vitrines) eram reveladas só quando o products.json
  // chegava; o conteúdo inteiro abaixo do herói pulava no reflow pós-fetch.
  // Agora elas nascem visíveis com placeholders do MESMO encaixe (sk-*) que
  // são substituídos no primeiro render (os renderers zeram o innerHTML) —
  // e a seção vazia continua escondida pelas regras de render já existentes
  // (renderBandas / sectionVitrines.hidden / null-destaque). No erro do
  // fetch, hidePlaceholderSections devolve ao estado inicial (nada vaza).
  // (Bloco posicionado APÓS o registro do boot: as suítes que fatiam o
  // corpo do initBottombar até o DOMContentLoaded continuam enxergando só
  // o initBottombar; o DOMContentLoaded dispara depois de toda a avaliação.)
  var HOME_SECTIONS = [
    "atalhos-categorias", "section-bandas", "section-destaque", "section-vitrines"
  ];
  function hidePlaceholderSections() {
    HOME_SECTIONS.forEach(function (id) {
      var el = $(id);
      if (el) el.hidden = true;
    });
  }
  function renderHomeSkeletons() {
    var atalhosSec = $("atalhos-categorias");
    if (atalhosSec) {
      atalhosSec.hidden = false;
      var chipsSk = $("chips-atalhos");
      if (chipsSk) {
        chipsSk.innerHTML = "";
        var fragC = document.createDocumentFragment();
        for (var c = 0; c < 4; c++) {
          var ch = document.createElement("span");
          ch.className = "chip chip-skel";
          ch.setAttribute("aria-hidden", "true");
          fragC.appendChild(ch);
        }
        chipsSk.appendChild(fragC);
      }
    }
    var dSec = $("section-destaque");
    if (dSec) {
      dSec.hidden = false;
      var dSk = $("vitrine-destaque");
      if (dSk) {
        dSk.innerHTML = "";
        var ph = document.createElement("div");
        ph.className = "vd-photo sk-vd-photo";
        ph.setAttribute("aria-hidden", "true");
        ph.innerHTML =
          '<span class="sk-vd-media"></span>' +
          '<span class="sk-line sk-line-price"></span>' +
          '<span class="sk-line sk-line-short"></span>';
        dSk.appendChild(ph);
      }
    }
    var vSec = $("section-vitrines");
    if (vSec) {
      vSec.hidden = false;
      var gridSk = $("chips-vitrines");
      if (gridSk) {
        gridSk.innerHTML = "";
        var fragV = document.createDocumentFragment();
        for (var v = 0; v < 3; v++) {
          var vs = document.createElement("span");
          vs.className = "card-vitrine card-vitrine-skel";
          vs.setAttribute("aria-hidden", "true");
          vs.innerHTML =
            '<span class="card-vitrine-visual"></span>' +
            '<span class="card-vitrine-text">' +
            '<span class="sk-line sk-line-title"></span>' +
            '<span class="sk-line sk-line-short"></span>' +
            "</span>";
          fragV.appendChild(vs);
        }
        gridSk.appendChild(fragV);
      }
    }
    // Bandas — skeleton 1:1 (W2, VDV-20261102): o placeholder imita a anatomia
    // real do renderBandas (div.banda com h2 + p.card-meta + .grid de cards).
    // Antes eram 8 card-wraps soltos direto em #bandas: o h2/meta reais
    // apareceriam "do nada" quando o fetch chegasse (shift vertical). São 2
    // bandas × 4 cards = os mesmos 8 cards de antes.
    var bSec = $("section-bandas");
    var bandasGrid = $("bandas");
    if (bSec) bSec.hidden = false;
    if (bandasGrid) {
      var frag = document.createDocumentFragment();
      for (var bi = 0; bi < 2; bi++) {
        var bSec2 = document.createElement("div");
        bSec2.className = "banda banda-skel";
        bSec2.setAttribute("aria-hidden", "true");
        var hb = document.createElement("h2");
        hb.appendChild(document.createElement("span"));
        hb.firstChild.className = "sk-line banda-skel-h";
        bSec2.appendChild(hb);
        var metaSk = document.createElement("p");
        metaSk.className = "card-meta";
        var mSpan = document.createElement("span");
        mSpan.className = "sk-line sk-line-short";
        mSpan.style.width = "6.5rem";
        metaSk.appendChild(mSpan);
        metaSk.style.marginBottom = ".4rem";
        var grid = document.createElement("div");
        grid.className = "grid";
        for (var i = 0; i < 4; i++) {
          var wrap = document.createElement("div");
          wrap.className = "card-wrap";
          var sk = document.createElement("div");
          sk.className = "card card-skeleton";
          sk.setAttribute("aria-hidden", "true");
          sk.innerHTML =
            '<div class="sk-media"></div>' +
            '<div class="card-body">' +
            '<div class="sk-line sk-line-price"></div>' +
            '<div class="sk-line sk-line-title"></div>' +
            '<div class="sk-line sk-line-short"></div>' +
            "</div>";
          wrap.appendChild(sk);
          grid.appendChild(wrap);
        }
        bSec2.appendChild(metaSk);
        bSec2.appendChild(grid);
        frag.appendChild(bSec2);
      }
      bandasGrid.appendChild(frag);
    }
  }
})();
