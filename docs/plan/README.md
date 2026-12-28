# Plano — Stemma v2

> O plano da reescrita (F0–F6) terminou. O que vem depois segue por issues (`docs/issues.md`) ou por uma fase nova neste arquivo, quando o trabalho for grande (a F7, UI Impresso, é a primeira).

Reescrita do `music-analyzer` sem o inspetor de bateria ([ADR 0001](../decisions/0001-repo-novo-e-escopo.md)). Cada fase (ou subfase) é executada numa **sessão nova** do Claude Code usando o [prompt padrão](../SESSION_PROMPT.md).

## Status

| Fase | Arquivo | Depende de | Status |
|---|---|---|---|
| F-1 Design | [docs/design](../design/README.md) | — | ✅ concluída (mixer no celular decidido na F4a: 1f → 1e, 1g em paisagem) |
| F0 Fundação | [F0-fundacao.md](F0-fundacao.md) | — | ✅ concluída — release v1.0.0 (teste no celular via Tailscale feito na F3) |
| F1 Backend core | [F1-backend-core.md](F1-backend-core.md) | F0 | ✅ concluída — PR #5 (mergeado) |
| F2a Fila e eventos | [F2a-fila-e-eventos.md](F2a-fila-e-eventos.md) | F1 | ✅ concluída — PR #7 (mergeado) |
| F2b Pipeline de áudio | [F2b-pipeline-audio.md](F2b-pipeline-audio.md) | F2a | ✅ concluída — PR #8 (mergeado), release v1.1.0 |
| F3 Frontend: Descobrir, Processamento, Biblioteca | [F3-frontend-fluxos.md](F3-frontend-fluxos.md) | F0 (+ contrato da F1) | ✅ concluída — PR #10 (mergeado) |
| F4a Protótipo do AudioEngine | [F4a-audio-engine.md](F4a-audio-engine.md) | F2b, F3 | ✅ concluída — PR #12 (mergeado); medição no Android passou para a F4b |
| F4b Mixer e Export | [F4b-mixer-export.md](F4b-mixer-export.md) | F4a | ✅ concluída — PR #14 (mergeado) |
| F5 Runtime, PWA e update | [F5-runtime-pwa.md](F5-runtime-pwa.md) | F4b | ✅ concluída — PR #16 (mergeado), release v1.3.0; ensaio real do critério passou para a F5b |
| F5b Instalador | [F5b-instalador.md](F5b-instalador.md) | F5 | ✅ concluída — PRs #21 e #24 (mergeados), releases v1.4.0 e v1.4.1; rollback pelo `.exe` validado no ensaio da F5c (modo silencioso) |
| F5c Atualizar pelo app | [F5c-atualizar-pelo-app.md](F5c-atualizar-pelo-app.md) | F5b | ✅ concluída — PR #29 (mergeado); critério com releases reais confirmado (atualizações pelo app até a v1.10.x) |
| F6 Corte | [F6-corte.md](F6-corte.md) | F5c | ✅ concluída — v2 em uso diário desde a v1.4.x; desligar e arquivar a v1 são ações do usuário fora do repo (passos no Handoff) |
| F7 UI Impresso | [F7-impresso.md](F7-impresso.md) | F6 | ✅ concluída — lançada na v1.11.0 (PR #89); o ensaio virou a #124, resolvida nas releases 1.12 a 1.17 (a última parte, a #138 e a #139, no PR #158) |
| Treino (épico #211) | issues #212–#215 | F7 | ✅ 4/4 — #212 velocidade em BPM, PR #217; #213 subir aos poucos no loop, PR #219 ([ADR 0033](../decisions/0033-velocidade-de-treino.md)); #214 clique nas batidas + faixa na Mixagem, PR #222; #215 janelinha do Treino, faixa Clique e atalhos no PC, PR #223 ([ADR 0034](../decisions/0034-clique-e-batidas.md)); #224 esticador Signalsmith para a bateria lenta, PR #226 ([ADR 0035](../decisions/0035-esticador-signalsmith.md)); #228 ajuste manual do Tempo 1 no clique, PR #234 (adendo do [ADR 0034](../decisions/0034-clique-e-batidas.md)); #229 puxador do Treino acessível em todas as telas da música no celular, PR #237 (adendo do [ADR 0034](../decisions/0034-clique-e-batidas.md)); #249 gaveta do Treino em teclas, puxador de 56 px arrastável e popover do PC, PR #254 (adendos dos ADRs [0024](../decisions/0024-movimento.md), [0033](../decisions/0033-velocidade-de-treino.md) e [0034](../decisions/0034-clique-e-batidas.md)) |
| Prática (épico #288) | issues #289–#298 | Treino | ✅ 10/10 — #289 ADRs da navegação em abas ([0038](../decisions/0038-abas-musicas-partituras-pratica.md)) e da engine de prática ([0039](../decisions/0039-engine-de-pratica.md)), PR #299; #290 os 40 rudimentos como dado, pela folha da PAS, e `GET /api/practice/rudiments`, PR #300; #291 abas Músicas, Partituras e Prática no pé do celular e na topbar do PC, com os ícones de emblema (e a #287, ícones do Sobre e do sino), PR #301 (adendo da [0038](../decisions/0038-abas-musicas-partituras-pratica.md)); #292 a lista dos rudimentos (Seu treino, busca, filtros, emblema da família) e a tela de praticar sem rolagem com os Ajustes (entrada e duração), PR #302 (adendo da [0039](../decisions/0039-engine-de-pratica.md)); #293 tocar um rudimento (motor da tentativa com contagem, clique, som do rudimento e duração, e a tela Tocando com a folha subindo), PR #303 (adendo da [0039](../decisions/0039-engine-de-pratica.md)); #294 entrada MIDI da TD-07 (Web MIDI e Bluetooth direto, relógio do áudio, mapa de notas e calibração do atraso nos Ajustes), PR #304 (adendo da [0039](../decisions/0039-engine-de-pratica.md)); #295 análise da tentativa no PC (grade esperada, alinhamento com enfeites, quatro níveis, limpa e fatos para os selos e o motivo), tabela `practice_attempts` e as rotas das tentativas, com o BPM limpo na lista, PR #305 (adendo da [0039](../decisions/0039-engine-de-pratica.md)); #296 a tela de resultado (veredito, motivo, critério e as quatro análises por ícone, sem rolar nas três telas do celular), PR #306 (adendo da [0039](../decisions/0039-engine-de-pratica.md)); #297 o histórico do rudimento (BPM limpo em degraus, tendências das 3 primeiras contra as 3 últimas, tentativas por dia) e a página Seu treino, com `GET /api/practice/attempts` e `GET /api/practice/summary` e o painel da lista com os dados de verdade, PR #307 (adendo da [0039](../decisions/0039-engine-de-pratica.md)); #298 a entrada pelo microfone para o pad (detecção da página de teste, atraso medido no clique da contagem, filtro do clique e do som do rudimento pelo perfil da calibração, força estimada pelo volume e a calibração nos Ajustes), PR #308 (adendo da [0039](../decisions/0039-engine-de-pratica.md)) (os dez mergeados em `epic/pratica`; falta o teste no celular, com a TD-07 e com o microfone no pad). O épico anda no branch `epic/pratica`, e cada issue entra nele por PR; a `main` só recebe o épico inteiro. Depois do teste no celular: a tela no tempo do som e o rudimento no preparo, PR #310; o som saindo pelo Bluetooth (saída do som detectada pelo atraso declarado em cada calibração, com correção nos Ajustes da bateria, tempo medido em volta do atraso calculado pelas batidas, folha com o atraso e aviso de troca de saída), PR #312; o encaixe pelos acentos quando as batidas chegam mais de meia casa fora do previsto, PR #314 (adendos da [0039](../decisions/0039-engine-de-pratica.md)); #321 o código da Prática todo em inglês, sem mudar comportamento, com as tentativas (migration `0022`) e as calibrações guardadas convertidas, PR #323 (adendo e glossário na [0039](../decisions/0039-engine-de-pratica.md)) |
| Prática por MIDI (épico #335) | issues #325–#334 | Prática (épico #288) | ✅ 10/10 — #325 ADR dos contratos e módulos ([0040](../decisions/0040-contratos-da-pratica.md)) e adendo da [0039](../decisions/0039-engine-de-pratica.md), PR #336; #326 o perfil da bateria no PC (`DrumProfile`), com a TD-07 como primeiro, PR #337; #327 a sequência da tentativa montada no PC (`SequenceBuilder`, `POST /api/practice/plans` e a tabela `practice_plans`), com uma conta só da grade, PR #338; #328 a tentativa com o bruto guardado (`practice_attempt_raws`) e o horário corrigido no PC (`ClockSync`), nos dois formatos, PR #339; #329 a avaliação (`PerformanceEvaluator`) sem correção de atraso, com a `analysis_version` 2, PR #340; #330 a calibração calculada no PC (`POST /api/practice/calibrations` e a tabela `practice_calibrations`), com a constante usada na tentativa, PR #341; #331 o preparo da bateria (`POST /api/practice/drums/setup` e a tabela `practice_drum_setups`): o kit 50 com os sons da Prática e a volta ao kit de antes, PR #342; #332 a conexão MIDI padrão no celular (`MidiConnection`, nos dois sentidos e só pelo Bluetooth), as batidas cruas (`HitRecorder`) e o preparo ao entrar e sair da Prática (`DrumSetup`), PR #343; #333 o som da tentativa (`SoundScheduler`), pela bateria (`DrumMidiOutput`) ou pelo alto-falante (`SpeakerOutput`), com o plano do PC e o bruto de volta; saem o áudio pelo Bluetooth e o formato antigo da tentativa, PR #344; #334 as telas do preparo da bateria (com Preparar de novo) e da calibração pela rodada do PC, uma por bateria e a do microfone, citada em cada tentativa; sem ela a bateria não toca, e saem a calibração antiga e a duração dos Ajustes, PR #345 (os dez mergeados em `epic/pratica-contratos`). O teste com a TD-07 (#346) parou na calibração, e dele saíram três bugs, na mesma branch: ✅ #349 a bateria calibra batendo junto com o clique, e a rodada que varia mais de 25 ms é recusada nas duas entradas, PR #352; ✅ #350 o clique (808 Rim) e as forças aprovados de ouvido na TD-07, no perfil dela, PR #353; ✅ #351 o tempo 1 do clique com som próprio (909 Rim, no sino da condução), ainda por ouvir na bateria, PR #354. O teste continuou em 28/12 e ainda não passa: ✅ #359 o acento é comparado com as outras notas da tentativa (1,7 vez a mediana), e a limpa aceita 10% de acentos fracos e 10% de fortes fora do lugar, PR #364; ✅ #362 o clique com o som do metrônomo do app (808 Claves, com o Pitch de cada tempo) e o rudimento mais curto (Decay), escritos depois do timbre, PR #365; faltam #360 (tempo) e #361 (calibração). O épico anda no branch `epic/pratica-contratos`, e cada issue entra nele por PR; a `main` só recebe o épico inteiro, depois do teste no celular |

Legenda: ⬜ não iniciada · 🟡 em andamento · ✅ concluída · ⛔ bloqueada

## Paralelismo

```
F0 ──► F1 ──► F2a ──► F2b ──┐
  └──────────► F3 ──────────┴──► F4a ──► F4b ──► F5 ──► F5b ──► F5c ──► F6 ──► F7
```

Após a F1, a **F3 pode rodar em paralelo** com F2a/F2b em sessões separadas, cada uma no seu git worktree. O contrato entre elas é o OpenAPI (tipos gerados commitados; CI acusa drift). Na F3, estados de processamento podem ser simulados com o endpoint de dev da F2a ou com mocks do client.

## Convenções de todas as fases

- Toda fase termina com: checklist marcado, critério de pronto verificado, PR mergeado com CI verde, **Handoff** preenchido e esta tabela atualizada.
- Item fora do escopo descoberto durante a fase → anotar em "Pendências descobertas" do Handoff (ou no arquivo da fase futura correta), não implementar.
- Fase grande demais para uma sessão → parar num ponto estável, fazer Handoff parcial e continuar em sessão nova.

## Riscos acompanhados

| Risco | Onde é tratado |
|---|---|
| torch cu118 em Python 3.13 | F0 ([ADR 0008](../decisions/0008-python-e-deps.md)) |
| yt-dlp exigindo runtime JS e cookies | F2b + `/health` |
| yt-dlp velho (o YouTube muda) | atualização diária e pelo app ([ADR 0016](../decisions/0016-atualizar-yt-dlp.md)) |
| Sincronia de 4 streams no celular | F4a ([ADR 0006](../decisions/0006-audio-no-celular.md)) |
| SQLite com worker em thread | F2a (WAL + busy_timeout) |
| CUDA num serviço com conta do sistema (LocalSystem) | F5b (verificar antes de tudo) |
| Instalador sem assinatura (aviso do SmartScreen) | F5b (aceito; documentado) |
