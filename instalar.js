#!/usr/bin/env node
// Roda no PC "de destino": instala a configuração do Claude Code desta pasta.
//   node instalar.js            -> instala barra de status, estilo e settings
//   node instalar.js --skills   -> além disso, instala as skills e plugins de terceiros
//   node instalar.js --destino <pasta>  -> instala em outra pasta (pra testar)
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execSync } = require("child_process");

const args = process.argv.slice(2);
const iDestino = args.indexOf("--destino");
const destino = iDestino >= 0 ? path.resolve(args[iDestino + 1]) : path.join(os.homedir(), ".claude");
const aqui = __dirname;
const carimbo = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);

const ok = (t) => console.log("  [ok] " + t);
const aviso = (t) => console.log("  [atenção] " + t);

console.log("Instalando em " + destino);
fs.mkdirSync(path.join(destino, "output-styles"), { recursive: true });

// guarda uma cópia do que já existia antes de trocar
const guarda = (arq) => {
  if (!fs.existsSync(arq)) return;
  fs.copyFileSync(arq, arq + ".antes-" + carimbo);
  ok("cópia de segurança: " + path.basename(arq) + ".antes-" + carimbo);
};

// 1. barra de status e estilo de resposta
guarda(path.join(destino, "statusline.js"));
fs.copyFileSync(path.join(aqui, "statusline.js"), path.join(destino, "statusline.js"));
ok("barra de status");
fs.copyFileSync(path.join(aqui, "output-styles", "foco-tdah.md"), path.join(destino, "output-styles", "foco-tdah.md"));
ok("estilo Foco TDAH");

// 2. settings.json: mantém o que já existe lá e coloca o nosso por cima
const arqSettings = path.join(destino, "settings.json");
const casa = destino.replace(/[\\/]\.claude$/, "").replace(/\\/g, "/");
const base = JSON.parse(fs.readFileSync(path.join(aqui, "settings.base.json"), "utf8").split("{{HOME}}").join(casa));
let atual = {};
if (fs.existsSync(arqSettings)) {
  try {
    atual = JSON.parse(fs.readFileSync(arqSettings, "utf8"));
  } catch (e) {
    console.error("PAREI: o settings.json de lá está quebrado (" + e.message + "). Nada foi alterado nele.");
    process.exit(1);
  }
  guarda(arqSettings);
}
for (const [chave, valor] of Object.entries(base)) {
  if (chave === "hooks") {
    // ganchos: soma os nossos aos que já existem, sem duplicar se rodar de novo
    atual.hooks = atual.hooks || {};
    for (const [evento, nossos] of Object.entries(valor)) {
      const assinaturas = new Set(nossos.map((g) => JSON.stringify(g)));
      const deLa = (atual.hooks[evento] || []).filter((g) => !assinaturas.has(JSON.stringify(g)));
      atual.hooks[evento] = deLa.concat(nossos);
    }
  } else if (chave === "enabledPlugins" || chave === "extraKnownMarketplaces") {
    atual[chave] = Object.assign({}, atual[chave], valor);
  } else {
    atual[chave] = valor;
  }
}
fs.writeFileSync(arqSettings, JSON.stringify(atual, null, 2) + "\n");
ok("settings.json (ganchos, tema, frases, dicas)");

// 3. confere o que a configuração precisa pra funcionar
const tem = (cmd) => {
  try { execSync(cmd, { stdio: "ignore" }); return true; } catch (e) { return false; }
};
if (parseInt(process.versions.node, 10) < 18) aviso("Node muito antigo (" + process.versions.node + "): atualize pra barra funcionar");
if (!tem("bash --version")) aviso("Git Bash não encontrado: instale o Git for Windows, senão os ganchos (humor do Clawd) não rodam");

// 4. skills e plugins de terceiros (opcional)
const COMANDOS = [
  "npx -y skills add supabase/agent-skills -g -y -a claude-code --skill supabase --skill supabase-postgres-best-practices",
  "npx -y skills add vercel-labs/agent-skills -g -y -a claude-code --skill vercel-react-best-practices --skill web-design-guidelines",
  "npx -y skills add remotion-dev/skills -g -y -a claude-code --skill remotion-best-practices",
  "npx -y skills add mattpocock/skills -g -y -a claude-code --skill grill-me --skill grilling --skill handoff",
  "npx -y skills add anthropics/skills -g -y -a claude-code --skill webapp-testing --skill theme-factory --skill frontend-design",
  "claude plugin install superpowers@claude-plugins-official",
  "claude plugin marketplace add upstash/context7",
  "claude plugin install context7@context7-marketplace",
];
if (args.includes("--skills")) {
  console.log("Instalando skills e plugins (demora um pouco)...");
  for (const c of COMANDOS) {
    try { execSync(c, { stdio: "inherit" }); ok(c); } catch (e) { aviso("falhou: " + c); }
  }
} else {
  console.log("\nSkills e plugins NÃO foram instalados. Pra instalar: node instalar.js --skills");
}

console.log("\nPronto. Feche e abra o Claude Code pra ver a barra nova.");
