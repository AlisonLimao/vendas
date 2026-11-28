
(function () {
  "use strict";

  var button = document.getElementById("x-filter-toggle");
  var panel = document.getElementById("x-filter-panel");

  if (!button || !panel) return;

  var mobile = window.matchMedia("(max-width: 719px)");
  var expanded = false;

  function render() {
    button.hidden = !mobile.matches;

    var visible = !mobile.matches || expanded;

    panel.hidden = !visible;
    button.setAttribute("aria-expanded", String(visible));
  }

  button.addEventListener("click", function () {
    expanded = !expanded;
    render();
  });

  if (mobile.addEventListener) {
    mobile.addEventListener("change", render);
  } else {
    mobile.addListener(render);
  }

  render();
})();
