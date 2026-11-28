const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const source = fs.readFileSync(
  path.join(__dirname, "../assets/js/qa.js"), "utf8"
);

async function run(origin, code) {
  const question = {value: "Tem estoque?"};
  const honey = {value: ""};
  const button = {disabled: true};
  const status = {textContent: ""};
  const calls = [];
  let submit;

  const form = {
    dataset: {adId: "produto-teste"},
    elements: {
      namedItem: n => n === "texto" ? question : honey
    },
    querySelector: s => s === ".qa-status" ? status : button,
    addEventListener: (name, fn) => { submit = fn; }
  };

  const ctx = {
    window: {location: {origin}},
    document: {
      readyState: "complete",
      querySelectorAll: () => [form]
    },
    fetch: async (url, options) => {
      calls.push({url, options});
      return {status: code};
    }
  };

  vm.runInNewContext(source, ctx);

  let prevented = false;
  await submit({
    preventDefault: () => { prevented = true; }
  });

  assert(prevented);

  if (origin.includes("127.0.0.1")) {
    assert(button.disabled);
    assert.strictEqual(calls.length, 0);
    return;
  }

  assert.strictEqual(calls.length, 1);
  assert.strictEqual(
    calls[0].url,
    "https://api.vitrinedevenda.com.br/qa"
  );

  const payload = JSON.parse(calls[0].options.body);

  assert.deepStrictEqual(payload, {
    ad_id: "produto-teste",
    texto: "Tem estoque?",
    website: ""
  });

  assert.strictEqual(calls[0].options.credentials, "omit");

  if (code === 204) {
    assert.strictEqual(question.value, "");
  } else {
    assert.strictEqual(question.value, "Tem estoque?");
  }

  assert.strictEqual(button.disabled, false);
}

(async () => {
  await run("https://vitrinedevenda.com.br", 204);
  await run("https://vitrinedevenda.com.br", 400);
  await run("https://vitrinedevenda.com.br", 404);
  await run("https://vitrinedevenda.com.br", 429);
  await run("https://vitrinedevenda.com.br", 500);
  await run("http://127.0.0.1:8765", 204);

  console.log("QA_WEB: 6 cenarios aprovados");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
