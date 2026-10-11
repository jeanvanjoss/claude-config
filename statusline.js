#!/usr/bin/env node
// Claude Code status line
// Reads JSON on stdin, prints one short status line.
// Must never throw and must be fast.

let raw = "";

process.stdin.on("data", (chunk) => {
  raw += chunk;
});

process.stdin.on("end", () => {
  try {
    printStatusLine(raw);
  } catch (e) {
    process.stdout.write("Claude Code");
  }
});

// Safety net in case stdin never ends (shouldn't happen, but keep it fast/safe)
setTimeout(() => {
  try {
    printStatusLine(raw);
  } catch (e) {
    process.stdout.write("Claude Code");
  }
  process.exit(0);
}, 1500).unref();

function printStatusLine(raw) {
  let data = {};
  try {
    data = JSON.parse(raw || "{}");
  } catch (e) {
    data = {};
  }

  const parts = [];
  let qtdAlterados = 0; // arquivos alterados sem commit (usado no lembrete do Clawd)
  const direita = []; // limites do plano, alinhados à direita

  // 1. current folder name
  try {
    const cwd = (data.workspace && data.workspace.current_dir) || data.cwd || "";
    if (cwd) {
      const norm = String(cwd).replace(/[\\/]+$/, "");
      const base = norm.split(/[\\/]/).pop() || norm;
      parts.push(`📁 ${base}`);
    }
  } catch (e) {}

  // 2. git: branch + quantos arquivos alterados ainda não commitados (1 comando só)
  try {
    const cwd = (data.workspace && data.workspace.current_dir) || data.cwd;
    if (cwd) {
      // a barra roda a cada 1s (animação do Clawd): guarda o resultado do git por 5s pra não pesar
      const fs = require("fs");
      const cache = require("os").tmpdir() + "/claude-statusline-git.json";
      let saida = null;
      try {
        const c = JSON.parse(fs.readFileSync(cache, "utf8"));
        if (c.cwd === cwd && Date.now() - c.t < 5000) saida = c.saida;
      } catch (e) {}
      if (saida === null) {
        const { execSync } = require("child_process");
        saida = execSync(`git -C "${cwd}" status --porcelain=v1 -b`, {
          stdio: ["ignore", "pipe", "ignore"],
          timeout: 600,
        }).toString();
        try { fs.writeFileSync(cache, JSON.stringify({ cwd, t: Date.now(), saida })); } catch (e) {}
      }
      const linhas = saida.split(/\r?\n/).filter(Boolean);
      const cab = (linhas[0] || "").replace(/^## /, "");
      const branch = cab.startsWith("No commits yet on ") ? cab.slice(18) : cab.split("...")[0];
      if (branch && !branch.startsWith("HEAD")) parts.push(`🌿 ${branch}`);
      const alterados = linhas.length - 1;
      qtdAlterados = alterados;
      if (alterados > 0) parts.push(`[33m✏️ ${alterados} alterado${alterados > 1 ? "s" : ""}[0m`);
    }
  } catch (e) {
    // não é repositório git, git ausente ou demorou demais: omite
  }

  // 3. context window used percentage, only if provided
  try {
    const used =
      data.context_window && typeof data.context_window.used_percentage === "number"
        ? data.context_window.used_percentage
        : null;
    if (used !== null) {
      parts.push(`🧠 ${Math.round(used)}%`);
    }
  } catch (e) {}

  // 4. model display name
  try {
    const modelName = data.model && data.model.display_name;
    if (modelName) {
      parts.push(`🤖 ${modelName}`);
    }
  } catch (e) {}

  // 4b. esforço configurado (effort.level vem do Claude Code; muda com /effort)
  try {
    const nivel = data.effort && data.effort.level;
    if (nivel) {
      const NOMES = { low: "baixo", medium: "médio", high: "alto", xhigh: "muito alto", max: "máximo" };
      parts.push(`⚡ ${NOMES[nivel] || nivel}`);
    }
  } catch (e) {}

  // 5. limites do plano (5 horas e semana), só pra assinantes Pro/Max
  try {
    const rl = data.rate_limits || {};
    const janela = (w, rotulo, formatoReset) => {
      if (!w || typeof w.used_percentage !== "number") return;
      const pct = Math.max(0, Math.min(100, Math.round(w.used_percentage)));
      const cheios = Math.round(pct / 10);
      const barra = "▰".repeat(cheios) + "▱".repeat(10 - cheios);
      // laranja Claude; vira vermelho a partir de 80% pra avisar que está acabando
      const cor = pct >= 80 ? "\x1b[31m" : "\x1b[38;2;217;119;87m";
      let reset = "";
      if (typeof w.resets_at === "number") reset = ` (zera ${formatoReset(new Date(w.resets_at * 1000))})`;
      parts.push(`${rotulo} ${cor}${barra} ${pct}%\x1b[0m${reset}`);
    };
    const hora = (d) => d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    const dia = (d) => d.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "") + " " + hora(d);
    const antes = parts.length;
    janela(rl.five_hour, "⏱️ 5h    ", hora);
    janela(rl.seven_day, "📅 semana", dia);
    direita.push(...parts.splice(antes));
    // avisos sonoros desligados em 09/10 (Jean usa um plugin que já notifica); pra religar, tire o // das 2 linhas
    // alertaLimite(rl.five_hour, "5 horas");
    checaRenovacao(rl.five_hour);
    // alertaLimite(rl.seven_day, "semana");
  } catch (e) {}

  // Layout: linha 1 = info à esquerda + limite de 5h à direita
  //         linha 2 = progresso da tarefa à esquerda + limite semanal à direita, embaixo do de 5h
  const esquerda = parts.length ? parts.join("  ·  ") : "Claude Code";
  const prog = linhaProgresso();
  const cols = parseInt(process.env.COLUMNS, 10) || 0; // largura do terminal, vem do Claude Code
  const larguraDir = Math.max(0, ...direita.map(larguraVisivel));
  const monta = (esq, dir) => {
    if (!dir) return esq;
    // o Claude Code apaga espaços no começo da linha: um caractere invisível (braille vazio) segura o recuo
    if (!esq) esq = String.fromCharCode(0x2800);
    // os blocos da direita começam na mesma coluna, pra ficarem alinhados um embaixo do outro
    const dirPad = dir + " ".repeat(larguraDir - larguraVisivel(dir));
    const espaco = cols - 6 - larguraVisivel(esq) - larguraDir;
    if (espaco >= 3) return esq + " ".repeat(espaco) + dirPad;
    return esq ? esq + "  ·  " + dir : dir;
  };
  // Monta uma linha com 3 zonas: esquerda (esq), centro (meio) e direita (dir, alinhada com a de cima/baixo)
  const tresZonas = (esq, meio, dir) => {
    const W = cols - 6;
    const dirPad = dir ? dir + " ".repeat(larguraDir - larguraVisivel(dir)) : "";
    const wEsq = esq ? larguraVisivel(esq) : 1;
    const wMeio = larguraVisivel(meio);
    let inicio = Math.floor((W - wMeio) / 2);
    if (inicio < wEsq + 3) inicio = wEsq + 3; // não encosta no que está à esquerda
    const depois = W - inicio - wMeio - larguraVisivel(dirPad);
    if (!cols || depois < 3) return monta([esq, meio].filter(Boolean).join("  ·  "), dir); // sem espaço
    // o Claude Code apaga espaços no começo da linha: um caractere invisível (braille vazio) segura o recuo
    const inicioTxt = esq || String.fromCharCode(0x2800);
    return inicioTxt + " ".repeat(inicio - wEsq) + meio + " ".repeat(depois) + dirPad;
  };

  // tempo desta conversa (cost.total_duration_ms vem do Claude Code)
  let tempo = "";
  try {
    const ms = data.cost && data.cost.total_duration_ms;
    if (typeof ms === "number" && ms > 0) {
      const min = Math.floor(ms / 60000);
      tempo = "⏳ " + (min < 60 ? min + " min" : Math.floor(min / 60) + "h" + String(min % 60).padStart(2, "0")) + " de conversa";
    }
  } catch (e) {}

  // linha 1: tempo de conversa à esquerda, pasta/branch/contexto/modelo no centro, limite de 5h à direita
  // linha 2: progresso da tarefa à esquerda, limite semanal à direita
  // linha 3 (só enquanto o Claude trabalha): o Clawd andando no espaço vazio entre o centro e a direita
  const clawd = cols ? desenhaClawd() : null;
  let linhas;
  if (!clawd) {
    linhas = [tresZonas(tempo, esquerda, direita[0])];
    if (prog || direita[1]) linhas.push(tresZonas(prog, "", direita[1]));
  } else {
    const W = cols - 6;
    const colDir = W - larguraDir;
    const wMeio = larguraVisivel(esquerda);
    let colMeio = Math.floor((W - wMeio) / 2);
    if (colMeio < larguraVisivel(tempo) + 3) colMeio = larguraVisivel(tempo) + 3;
    const ini = colMeio + wMeio + 3; // onde o Clawd pode começar
    // MASCOTE: "zero" (Mega Man X3) ou "clawd" (o oficial do Claude Code)
    const MASCOTE = "clawd";
    const largura = MASCOTE === "zero" ? ZERO_BASE[0].length : 9;
    const fim = colDir - 3 - largura; // onde ele tem que parar
    const faixa = Math.max(0, fim - ini);
    const t = Math.floor(Date.now() / 1000);
    const passo = faixa ? t % (2 * faixa) : 0;
    const meio = ini + Math.floor(faixa / 2);
    let col;
    if (clawd.modo === "esperando" || clawd.modo === "festa" || clawd.modo === "bomdia" || clawd.modo === "renovado") col = meio; // no meio, pulando
    else if (clawd.modo === "parado" && clawd.fase === "explorando") col = ini + (passo < faixa ? passo : 2 * faixa - passo);
    else if (clawd.modo === "parado" && clawd.fase === "dancando") col = meio + (t % 4 < 2 ? -1 : 1); // passinho
    else if (clawd.modo === "parado") col = Math.max(ini, Math.min(ini + faixa, meio + clawd.posRoteiro(t))); // segue o roteiro
    else col = meio; // trabalhando: fica quieto no lugar (Jean não quer ele andando durante comandos)
    const [c1, c2, c3] = MASCOTE === "zero" ? desenhaZero(t, passo < faixa) : clawd(t, passo < faixa, demo("contexto", data.context_window && data.context_window.used_percentage), demo("alterados", qtdAlterados));
    linhas = [
      montaSegs([{ col: 0, txt: tempo }, { col: colMeio, txt: esquerda }, { col, txt: c1 }, { col: colDir, txt: direita[0] }]),
      montaSegs([{ col: 0, txt: prog }, { col, txt: c2 }, { col: colDir, txt: direita[1] }]),
      montaSegs([{ col: 0, txt: placarDoDia() }, { col, txt: c3 }]),
    ];
  }
  process.stdout.write(linhas.join(String.fromCharCode(10)));
}

// Largura na tela: ignora cores ANSI, emoji ocupa 2 colunas
function larguraVisivel(txt) {
  let w = 0;
  for (const ch of String(txt).replace(/[[0-9;]*m/g, "")) {
    const c = ch.codePointAt(0);
    if (c === 0xfe0f || c === 0x200d) continue;
    w += c >= 0x1f000 || (c >= 0x2300 && c <= 0x23ff) || (c >= 0x2600 && c <= 0x27bf) ? 2 : 1;
  }
  return w;
}

// Aviso do Windows (uma vez por janela de limite) quando o uso passa de 80%
function alertaLimite(w, nome) {
  try {
    if (!w || typeof w.used_percentage !== "number" || w.used_percentage < 80) return;
    const fs = require("fs");
    const arq = require("os").homedir() + "/.claude/.alerta-limite.json";
    let estado = {};
    try { estado = JSON.parse(fs.readFileSync(arq, "utf8")); } catch (e) {}
    const chave = nome + ":" + (w.resets_at || "");
    if (estado[chave]) return;
    estado[chave] = Date.now();
    fs.writeFileSync(arq, JSON.stringify(estado));
    const { spawn } = require("child_process");
    const msg = "Limite de " + nome + " em " + Math.round(w.used_percentage) + "% - vai com calma";
    spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
      require("os").homedir() + "/.claude/hooks/notify.ps1", "-Msg", msg, "-Som", "Alarm02.wav"],
      { detached: true, stdio: "ignore", windowsHide: true }).unref();
  } catch (e) {}
}

// 2a linha: progresso aproximado da tarefa, que o Claude grava em ~/.claude/.progresso.json
function linhaProgresso() {
  try {
    const fs = require("fs");
    const arq = require("os").homedir() + "/.claude/.progresso.json";
    const st = fs.statSync(arq);
    if (Date.now() - st.mtimeMs > 30 * 60 * 1000) return ""; // velho demais: ignora
    const p = JSON.parse(fs.readFileSync(arq, "utf8"));
    const total = Math.max(1, Number(p.total) || 1);
    const etapa = Math.min(total, Math.max(1, Number(p.etapa) || 1));
    const pct = typeof p.pct === "number" ? Math.round(p.pct) : Math.round(((etapa - 1) / total) * 100 + 100 / total / 2);
    // efeito de carregamento: um brilho varre a parte cheia e a pontinha vazia pulsa
    const cheios = Math.max(1, Math.round(Math.min(100, pct) / 5));
    const tb = Math.floor(Date.now() / 1000);
    const laranja = "[38;2;217;119;87m";
    const claro = "[38;2;255;200;165m";
    let barra = "";
    for (let i = 0; i < cheios; i++) barra += i === tb % cheios ? claro + "█" + laranja : "█";
    if (cheios < 20) barra += (tb % 2 ? "▒" : "░") + "░".repeat(19 - cheios);
    const texto = p.texto ? " · " + String(p.texto).slice(0, 60) : "";
    return laranja + "🚧 " + barra + " ~" + pct + "%\x1b[0m  Etapa " + etapa + " de " + total + texto;
  } catch (e) {
    return "";
  }
}

// Junta pedaços de texto em colunas fixas numa linha só
function montaSegs(segs) {
  let out = "";
  let cur = 0;
  for (const s of segs.filter((x) => x.txt).sort((a, b) => a.col - b.col)) {
    const col = Math.max(s.col, cur ? cur + 2 : 0);
    out += " ".repeat(col - cur) + s.txt;
    cur = col + larguraVisivel(s.txt);
  }
  // o Claude Code apaga espaços no começo da linha: braille vazio segura o recuo
  if (!out || out.startsWith(" ")) out = String.fromCharCode(0x2800) + out.slice(1);
  return out;
}

// Clawd, o mascote oficial do Claude Code, em laranja. Fica sempre na barra, com um humor pra cada situação:
// parado (olha em volta, pisca, dá tchau), trabalhando (anda), esperando você (pula com "?"),
// erro (fica vermelho). Hooks criam os arquivos-sinal em ~/.claude/ (.trabalhando, .terminou, .esperando, .erro)
function desenhaClawd() {
  const fs = require("fs");
  const dir = require("os").homedir() + "/.claude/";
  let modo = null;
  // "preciso de você": o hook de Notification cria ~/.claude/.esperando; some quando você responde
  try {
    if (Date.now() - fs.statSync(dir + ".esperando").mtimeMs < 30 * 60 * 1000) modo = "esperando";
  } catch (e) {}
  // git push deu certo nos últimos 8s (hook PostToolUse cria ~/.claude/.push) => comemora
  if (!modo) try {
    if (Date.now() - fs.statSync(dir + ".push").mtimeMs < 8000) modo = "festa";
  } catch (e) {}
  // limite de 5h acabou de zerar (a barra cria ~/.claude/.renovado) => comemora 10s
  if (!modo) try {
    if (Date.now() - fs.statSync(dir + ".renovado").mtimeMs < 10000) modo = "renovado";
  } catch (e) {}
  // primeira abertura do dia (hook SessionStart cria ~/.claude/.bomdia-agora) => acena e cumprimenta por 20s
  if (!modo) try {
    if (Date.now() - fs.statSync(dir + ".bomdia-agora").mtimeMs < 20000) modo = "bomdia";
  } catch (e) {}
  if (!modo) try {
    const st = fs.statSync(dir + ".trabalhando");
    if (Date.now() - st.mtimeMs < 60 * 60 * 1000) modo = "andando"; // mais de 1h: esquecido ligado, ignora
  } catch (e) {}
  let fase = "deboa";
  if (!modo) {
    modo = "parado"; // CMD aberto e nada acontecendo: fica de bobeira interagindo
    let parado = 0;
    try { parado = (Date.now() - fs.statSync(dir + ".terminou").mtimeMs) / 1000; } catch (e) {}
    fase = parado < 300 ? "deboa" : parado < 480 ? "explorando" : parado < 600 ? "dancando" : "deboa"; // sem cochilo: sempre fazendo algo
  }
  // Desenho OFICIAL do Clawd, copiado do Claude Code (tela de abertura), com as mesmas 4 poses.
  // O olho é o "buraco" do caractere pintado com o fundo escuro.
  const POSES = {
    default: { r1L: " ▐", r1E: "▛███▛█", r1R: " ", r2L: "▝▜", r2R: "█▀" },
    "look-left": { r1L: " ▐", r1E: "▟███▟█", r1R: " ", r2L: "▝▜", r2R: "█▀" },
    "look-right": { r1L: " ▐", r1E: "█▟███▟", r1R: " ", r2L: "▝▜", r2R: "█▀" },
    "arms-up": { r1L: "▗▟", r1E: "▛███▛█", r1R: "▄", r2L: " ▜", r2R: "█▘" },
    piscando: { r1L: " ▐", r1E: "██████", r1R: " ", r2L: "▝▜", r2R: "█▀" }, // olhos fechados
  };
  // erro: um comando falhou nos últimos 5s (hook PostToolUseFailure cria ~/.claude/.erro) => corpo vermelho
  let erro = false;
  try {
    erro = Date.now() - fs.statSync(dir + ".erro").mtimeMs < 5000;
  } catch (e) {}
  const corpo = erro ? "\x1b[38;2;230;50;50m" : "\x1b[38;2;215;119;87m";
  const fundo = "\x1b[48;2;0;0;0m";
  const fim = "\x1b[0m";
  // roteiro do "parado", repete a cada 30s: olha pros lados, pisca e às vezes dá tchau
  // Roteiro do "de boa" (60s, repete): cada item = [pose, passos pro lado, efeito]
  const R = (pose, dx, efeito) => [pose, dx || 0, efeito || ""];
  const ROTEIRO = [
    // passeia pra direita
    R("look-right", 1), R("look-right", 1), R("look-right", 1), R("look-right", 1), R("default"),
    // pisca e olha em volta
    R("piscando"), R("default"), R("look-left"), R("look-left"), R("look-right"),
    // dá tchau
    R("arms-up"), R("default"), R("arms-up"), R("default"), R("default"),
    // volta pra esquerda
    R("look-left", -1), R("look-left", -1), R("look-left", -1), R("look-left", -1), R("look-left", -1),
    R("look-left", -1), R("look-left", -1), R("look-left", -1), R("default"), R("piscando"),
    // dancinha
    R("arms-up", 0, "♪"), R("default", 1, "♪"), R("arms-up", 0, "♪"), R("default", -1, "♪"), R("arms-up", 0, "♪"), R("default", 0, "♪"),
    // espia pros lados
    R("look-right"), R("default"), R("look-left"), R("default"), R("piscando"),
    // pulinho de alegria
    R("arms-up"), R("default"), R("arms-up"), R("default"),
    // anda de volta pro meio
    R("look-right", 1), R("look-right", 1), R("look-right", 1), R("look-right", 1), R("default"),
    // olha pra você e pisca
    R("default"), R("piscando"), R("default"), R("look-left"), R("look-right"),
    R("default"), R("arms-up"), R("default"), R("piscando"), R("default"), R("default"),
  ];
  // posição no roteiro = soma dos passos até agora (o roteiro fecha a volta em 0)
  const POS_ROTEIRO = [];
  ROTEIRO.reduce((acc, p) => (POS_ROTEIRO.push(acc + p[1]), acc + p[1]), 0);
  const desenha = (t, praDireita, contexto, alterados) => {
    // andando: olha pro lado que vai; comemorando: alterna bracinhos pra cima e pose normal;
    // esperando você: pula no lugar (bracinhos pra cima / normal) com um "?" piscando do lado
    let nome;
    if (modo === "festa" || modo === "esperando" || modo === "bomdia" || modo === "renovado") nome = t % 2 ? "arms-up" : "default";
    else if (modo === "parado" && fase === "explorando") nome = praDireita ? "look-right" : "look-left";
    else if (modo === "parado" && fase === "dancando") nome = t % 2 ? "arms-up" : "default";
    else if (modo === "parado") nome = ROTEIRO[t % ROTEIRO.length][0];
    else nome = t % 5 === 4 ? "piscando" : "default"; // trabalhando: parado, só piscando de vez em quando
    const p = POSES[nome];
    const pergunta = modo === "esperando" ? (t % 2 ? corpo + " ?" + fim : "  ") : "";
    const passoR = ROTEIRO[t % ROTEIRO.length];
    // bom dia / boa tarde / boa noite do lado dele; ou plaquinha [!] quando o contexto passa de 80% (hora de /handoff)
    const h = new Date().getHours();
    const saudacao = h < 12 ? "bom dia!" : h < 18 ? "boa tarde!" : "boa noite!";
    let extra = "";
    if (modo === "bomdia") extra = corpo + " " + saudacao + fim;
    else if (modo === "renovado") extra = "[38;2;80;200;120m limite renovado!" + fim;
    // mais de 10 arquivos alterados sem commit: plaquinha "commit?" piscando
    else if (modo !== "esperando" && alterados > 10) extra = t % 2 ? "[1;38;2;255;200;60m [commit?]" + fim : "          ";
    else if (modo !== "esperando" && typeof contexto === "number" && contexto >= 80) extra = t % 2 ? "[1;38;2;255;200;60m [!]" + fim : "    ";
    const dancaRoteiro = modo === "parado" && fase === "deboa" && passoR[2] === "♪";
    const notas = (modo === "parado" && fase === "dancando") || dancaRoteiro ? corpo + (t % 2 ? " ♪" : " ♫") + fim : "";
    return [
      corpo + p.r1L + fundo + p.r1E + fim + corpo + p.r1R + fim + pergunta + notas + extra,
      corpo + p.r2L + fundo + "█████" + fim + corpo + p.r2R + fim,
      corpo + " ▝▝   ▝▝ " + fim,
    ];
  };
  desenha.modo = modo;
  desenha.fase = fase;
  desenha.posRoteiro = (t) => POS_ROTEIRO[t % POS_ROTEIRO.length];
  return desenha;
}

// Converte uma grade de pixels (X = pixel laranja) em 3 linhas de texto com meio-blocos
function pixelsParaTexto(px) {
  const cor = "\x1b[38;2;217;119;87m";
  const fim = "\x1b[0m";
  const linhas = [];
  for (let y = 0; y < px.length; y += 2) {
    let s = "";
    for (let x = 0; x < px[y].length; x++) {
      const a = px[y][x] === "X";
      const b = (px[y + 1] || "")[x] === "X";
      s += a && b ? "█" : a ? "▀" : b ? "▄" : " ";
    }
    linhas.push(cor + s + fim);
  }
  return linhas;
}

// ===== Mascote: Zero (Mega Man X3), pixel art feita à mão, uso pessoal =====
// Cada letra é um pixel: R vermelho, Y loiro, S pele, B azul (cristal/olho), W branco, . vazio
// 2 pixels por linha de texto (meio-bloco ▀ com cor de cima e cor de baixo) => 6 pixels de altura em 3 linhas
const ZERO_CORES = { R: [216, 40, 47], Y: [242, 193, 78], S: [245, 200, 160], B: [58, 160, 255], W: [238, 238, 238], D: [120, 20, 25] };
const ZERO_BASE = [
  ".RRRW..",
  "YRRRRR.",
  "YYSSB..",
  "YRRRRW.",
  "Y.DRR..",
];
const ZERO_PERNAS = [".R...R.", "..R.R.."]; // 2 passos alternando

function desenhaZero(t, praDireita) {
  let px = ZERO_BASE.concat([ZERO_PERNAS[t % 2]]);
  if (!praDireita) px = px.map((l) => l.split("").reverse().join(""));
  const fg = (c) => "\x1b[38;2;" + c.join(";") + "m";
  const bg = (c) => "\x1b[48;2;" + c.join(";") + "m";
  const linhas = [];
  for (let y = 0; y < px.length; y += 2) {
    let s = "";
    for (let x = 0; x < px[y].length; x++) {
      const a = ZERO_CORES[px[y][x]];
      const b = ZERO_CORES[(px[y + 1] || "")[x]];
      if (!a && !b) s += " ";
      else if (a && !b) s += fg(a) + "▀\x1b[0m";
      else if (!a && b) s += fg(b) + "▄\x1b[0m";
      else s += fg(a) + bg(b) + "▀\x1b[0m";
    }
    linhas.push(s);
  }
  return linhas;
}

// Placar do dia: commits do Jean desde meia-noite nos projetos (cache de 60s pra não pesar)
function placarDoDia() {
  try {
    const fs = require("fs");
    const os = require("os");
    const cache = os.tmpdir() + "/claude-statusline-placar.json";
    const hoje = new Date().toDateString();
    try {
      const c = JSON.parse(fs.readFileSync(cache, "utf8"));
      if (c.hoje === hoje && Date.now() - c.t < 60000) return formataPlacar(c.n);
    } catch (e) {}
    const { execSync } = require("child_process");
    const repos = ["InteliWizard", "RSCRM_REFACTOR/frontend", "RSCRM_REFACTOR/backend"];
    const hashes = new Set();
    for (const r of repos) {
      try {
        const saida = execSync('git -C "' + os.homedir() + "/" + r + '" log --all --since=midnight --author=jeanv.anjoss@gmail.com --format=%H', {
          stdio: ["ignore", "pipe", "ignore"], timeout: 800,
        }).toString();
        saida.split(/\r?\n/).filter(Boolean).forEach((h) => hashes.add(h));
      } catch (e) {}
    }
    fs.writeFileSync(cache, JSON.stringify({ hoje, t: Date.now(), n: hashes.size }));
    return formataPlacar(hashes.size);
  } catch (e) {
    return "";
  }
}
function formataPlacar(n) {
  if (!n) return "";
  return "\x1b[38;2;255;200;60m🏆 " + n + " commit" + (n > 1 ? "s" : "") + " hoje\x1b[0m";
}

// Percebe quando o limite de 5h zerou: a janela antiga venceu e chegou uma nova => cria ~/.claude/.renovado
function checaRenovacao(w) {
  try {
    if (!w || typeof w.resets_at !== "number") return;
    const fs = require("fs");
    const arq = require("os").homedir() + "/.claude/.limite-estado.json";
    let ant = null;
    try { ant = JSON.parse(fs.readFileSync(arq, "utf8")).resets_at; } catch (e) {}
    if (ant === w.resets_at) return;
    fs.writeFileSync(arq, JSON.stringify({ resets_at: w.resets_at }));
    if (ant && w.resets_at > ant && Date.now() / 1000 >= ant) {
      fs.writeFileSync(require("os").homedir() + "/.claude/.renovado", "");
    }
  } catch (e) {}
}

// Modo demonstração: ~/.claude/.demo (JSON, vale 60s) sobrescreve valores pra mostrar as plaquinhas
function demo(chave, valor) {
  try {
    const fs = require("fs");
    const arq = require("os").homedir() + "/.claude/.demo";
    if (Date.now() - fs.statSync(arq).mtimeMs > 60000) return valor;
    const d = JSON.parse(fs.readFileSync(arq, "utf8"));
    return chave in d ? d[chave] : valor;
  } catch (e) {
    return valor;
  }
}
