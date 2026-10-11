#!/usr/bin/env node
// Roda no PC "de origem": copia a configuração atual do Claude Code pra esta pasta,
// já limpa do que só existe naquela máquina. Depois é só commit + push.
const fs = require("fs");
const os = require("os");
const path = require("path");

const origem = path.join(os.homedir(), ".claude");
const aqui = __dirname;

// 1. arquivos que vão inteiros
fs.copyFileSync(path.join(origem, "statusline.js"), path.join(aqui, "statusline.js"));
fs.mkdirSync(path.join(aqui, "output-styles"), { recursive: true });
fs.copyFileSync(path.join(origem, "output-styles", "foco-tdah.md"), path.join(aqui, "output-styles", "foco-tdah.md"));

// 2. settings.json sem o que é só desta máquina
const s = JSON.parse(fs.readFileSync(path.join(origem, "settings.json"), "utf8"));

delete s.permissions; // permissões são decididas em cada PC
delete s.autoMode; // descrição do ambiente desta máquina

// programas à parte (bichinho de mesa e Habblaud): sem eles instalados os ganchos dariam erro
const SO_DESTA_MAQUINA = /clawd-on-desk|127\.0\.0\.1:23333|habblaud/i;
for (const evento of Object.keys(s.hooks || {})) {
  s.hooks[evento] = s.hooks[evento].filter((g) => !SO_DESTA_MAQUINA.test(JSON.stringify(g)));
  if (!s.hooks[evento].length) delete s.hooks[evento];
}
for (const mapa of [s.enabledPlugins, s.extraKnownMarketplaces]) {
  for (const k of Object.keys(mapa || {})) if (SO_DESTA_MAQUINA.test(k)) delete mapa[k];
}

// o instalador troca {{HOME}} pela pasta do usuário do outro PC
if (s.statusLine) s.statusLine.command = 'node "{{HOME}}/.claude/statusline.js"';

const texto = JSON.stringify(s, null, 2) + "\n";
const sobrou = texto.match(/C:[\\/]+Users[\\/]+[^\\/"]+/i);
if (sobrou) {
  console.error("PAREI: ainda tem caminho fixo desta máquina no settings: " + sobrou[0]);
  process.exit(1);
}
fs.writeFileSync(path.join(aqui, "settings.base.json"), texto);
console.log("Exportado. Ganchos mantidos: " + Object.keys(s.hooks || {}).join(", "));
