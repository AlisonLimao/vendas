(function () {
  "use strict";

  var endpoint = "https://api.vitrinedevenda.com.br/qa";

  function bind(root) {
    Array.prototype.forEach.call(
      root.querySelectorAll(".qa-form"),
      function (form) {
        if (form.dataset.qaBound) return;
        form.dataset.qaBound = "1";

        var question = form.elements.namedItem("texto");
        var honeypot = form.elements.namedItem("website");
        var button = form.querySelector('button[type="submit"]');
        var status = form.querySelector(".qa-status");

        var official = [
          "https://vitrinedevenda.com.br",
          "https://www.vitrinedevenda.com.br"
        ].indexOf(window.location.origin) !== -1;

        var sending = false;

        form.addEventListener("submit", async function (event) {
          event.preventDefault();

          if (!official || sending) return;

          var value = question.value.trim();
          if (!value || value.length > 500) {
            status.textContent = "Digite uma pergunta de até 500 caracteres.";
            return;
          }

          sending = true;
          button.disabled = true;
          status.textContent = "Enviando pergunta...";

          try {
            var response = await fetch(endpoint, {
              method: "POST",
              credentials: "omit",
              referrerPolicy: "no-referrer",
              headers: {"Content-Type": "text/plain;charset=UTF-8"},
              body: JSON.stringify({
                ad_id: form.dataset.adId,
                texto: value,
                website: honeypot.value
              })
            });

            if (response.status === 204) {
              question.value = "";
              status.textContent = "Pergunta registrada! A resposta aparecerá nesta página.";
            } else if (response.status === 404) {
              status.textContent = "O envio de perguntas está temporariamente indisponível.";
            } else if (response.status === 400 || response.status === 429) {
              status.textContent = "Pergunta não aceita. Verifique o texto ou tente mais tarde.";
            } else {
              status.textContent = "Não foi possível confirmar o envio. Tente mais tarde.";
            }
          } catch (error) {
            status.textContent = "Não foi possível confirmar o envio. Tente mais tarde.";
          } finally {
            sending = false;
            button.disabled = false;
          }
        });

        button.disabled = !official;

        if (!official) {
          status.textContent = "Homologação local: envio real desativado.";
        }
      }
    );
  }

  window.VDVQA = {bind: bind};

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      bind(document);
    });
  } else {
    bind(document);
  }
})();
