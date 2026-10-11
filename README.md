# Minha configuração do Claude Code

Deixa o Claude Code de qualquer PC igual ao do PC principal: barra de status com o Clawd,
barra de progresso, estilo de resposta "Foco TDAH", tema, frases e dicas em português.

## Instalar em outro PC

Precisa ter: Claude Code, Node, Git for Windows e o `gh` logado na conta dona deste repositório.

```
gh repo clone jeanvanjoss/claude-config
node claude-config/instalar.js
```

Depois feche e abra o Claude Code. Pra trazer também as skills e plugins de terceiros:

```
node claude-config/instalar.js --skills
```

O instalador guarda uma cópia do que existia antes (`settings.json.antes-<data>`) e mantém as
permissões e os ganchos que o outro PC já tinha.

## Atualizar depois de mexer na configuração

No PC principal:

```
node exportar.js
git add -A && git commit -m "atualiza config" && git push
```

No outro PC:

```
git -C claude-config pull
node claude-config/instalar.js
```

## O que vai e o que não vai

| Vai | Não vai |
| --- | --- |
| `statusline.js` (barra, Clawd, progresso, esforço) | login (`.credentials.json`) |
| `output-styles/foco-tdah.md` | anotações de memória |
| ganchos que mudam o humor do Clawd | permissões (cada PC decide as suas) |
| tema, frases do "pensando", dicas, modelo, esforço | bichinho de mesa (clawd-on-desk) e Habblaud |
| lista de skills e plugins de terceiros | skills próprias (Bruna, Intelipulse, vídeo) |

O placar "commits hoje" da barra procura os projetos em `~/InteliWizard` e `~/RSCRM_REFACTOR`;
se no outro PC eles ficam em outro lugar, o placar só não aparece.
