# Job Tracker

App local para organizar uma busca de emprego. Ele guarda candidaturas, pendências e entrevistas, e transforma o que as vagas pedem (e eu ainda não tenho) em um plano de estudos com meta e data.

![Tela Desenvolvimento: projetos de estudo criados a partir das lacunas das vagas](docs/img/01-desenvolvimento.png)

> Todos os prints usam **dados fictícios**.

## Problema

Numa busca de emprego, muita coisa se perde: prazo de teste técnico, follow-up, entrevista marcada, vaga que pediu uma ferramenta que eu não domino. Eu queria um lugar só que:

1. mostrasse o funil (em que etapa está cada candidatura);
2. lembrasse dos prazos no celular, sem eu precisar abrir o app;
3. transformasse as lacunas das vagas em metas de estudo;
4. deixasse claro onde eu quero chegar (vaga dos sonhos e empresas que admiro) e o caminho até lá.

## O que o app faz

| Tela | O que mostra |
|---|---|
| **Resumo** | Números do dia, pendências mais urgentes, candidaturas por dia, funil por etapa e taxa de entrevista por tipo de vaga |
| **Vagas do dia** | Vagas encontradas pelo agente, da maior para a menor compatibilidade com o currículo, com o motivo da nota |
| **Candidaturas** | Tabela com busca e filtros, página de cada vaga e de cada empresa. Sem resposta em 30 dias, a candidatura é encerrada sozinha |
| **Pendências** | Testes, entrevistas, mensagens e follow-ups, com prazo e prioridade |
| **Agenda** | Próximos 30 dias, com as mesmas cores do Google Calendar |
| **Entrevistas** | Anotações, perguntas e gravação de áudio (só no computador). Ao finalizar, a candidatura é atualizada |
| **Desenvolvimento** | Projetos de estudo (viram tarefas no Google Tasks) e planos em Markdown com checkboxes, como o plano da vaga dos sonhos |
| **Configurações** | Google, backup e a lista de murais de vagas das empresas favoritas, que o agente confere na busca diária |

<p>
  <img src="docs/img/02-resumo.png" alt="Tela Resumo com números, pendências, gráfico de candidaturas por dia e funil por etapa" width="49%">
  <img src="docs/img/03-candidaturas.png" alt="Tabela de candidaturas com empresa, cargo, tipo de vaga, índice de compatibilidade e etapa" width="49%">
</p>
<p>
  <img src="docs/img/04-agenda.png" alt="Agenda com entrevistas, follow-ups, prazos de testes e sessões de estudo" width="100%">
</p>
<p>
  <img src="docs/img/05-desenvolvimento-completo.png" alt="Os quatro projetos de estudo com suas tarefas e datas" width="100%">
</p>

## Objetivos: da vaga dos sonhos ao plano do dia

1. **Onde quero chegar:** escolho a vaga dos sonhos e as empresas que mais admiro. Os murais de vagas dessas empresas entram na lista que o agente confere todos os dias (tela Configurações).
2. **O que me falta:** o agente compara as vagas com o meu currículo e aponta as lacunas.
3. **O caminho:** um plano em Markdown com estudos, projetos de portfólio, ajustes no CV, LinkedIn e GitHub, networking e marcos. Cada item é um checkbox com data: `- [ ] tarefa (AAAA-MM-DD)`.
4. **Execução:** a tela Desenvolvimento lê o plano, marca o que foi feito e transforma um item em lembrete no Google Tasks com um clique ("virar lembrete").

## Como funciona

```
agente (Claude Code) ──► tools/db-cli.mjs ──┐
                                            ▼
navegador (public/) ◄──► server.js ◄──► SQLite (data/)
                                            │
                                            └──► fila de sincronização ──► Google Calendar e Google Tasks
```

- **Node.js 24 sem dependências npm:** `node:http` (servidor), `node:sqlite` (banco) e `node:test` (testes).
- **Front-end em JavaScript puro** (ES modules), com rotas por `#hash`.
- **SQLite local** com migrações versionadas.
- **Google Calendar e Google Tasks** via OAuth, com permissões mínimas (`calendar.app.created` e `tasks`). Uma fila guarda as mudanças quando não há internet e envia depois.
- **Linha de comando em JSON** (`tools/db-cli.mjs`) para um agente do Claude Code registrar vagas e candidaturas. O prompt do agente é pessoal e não faz parte deste repositório.
- **Backup diário** com `VACUUM INTO`, guardando os últimos 30.

## Como rodar

Precisa do Node.js 24 ou mais novo.

```
npm start
```

Abre em `http://127.0.0.1:5180`. Opcional:

1. Copiar `config.example.json` para `config.json` e ajustar os caminhos. O `config.json` fica fora do Git.
2. Conectar o Google: o passo a passo está na tela **Configurações**.
3. No Windows, `install-shortcuts.ps1` cria um atalho que abre o app numa janela própria.

Testes:

```
npm test
```

## Dados

Tudo fica no computador, na pasta `data/` (fora do Git). O app não guarda senha nem documento pessoal. Os prints deste README vêm de um banco de demonstração com empresas fictícias.

## O que aprendi

- Modelar um processo real (candidatura, etapa, pendência, entrevista) em tabelas SQLite e mudar o modelo com migrações.
- Integrar com APIs do Google usando OAuth, e fazer uma fila de sincronização que não perde nada sem internet.
- Escrever testes automatizados com `node:test`.
- Usar IA para aprender: a primeira versão foi construída com o Claude Code (IA da Anthropic). Depois eu vou construindo o código junto com ele, com cada vez menos ajuda.
