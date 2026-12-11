# 0035 — Esticador Signalsmith em modo ao vivo (bateria lenta sem o "picotado" do navegador)

- **Status:** aceita (2026-12-11) — #224 (PR #226), refina o [0033](0033-velocidade-de-treino.md) (a alternativa "stretcher em worklet" ali descartada volta, numa forma que não custa memória)

## Contexto

No teste de ouvido do Treino, a bateria em velocidade lenta (50–75%) saiu recortada: o `playbackRate` nativo com `preservesPitch` do navegador é um time-stretch simples e os ataques de caixa e bumbo picotam. Queremos o [Signalsmith Stretch](https://github.com/Signalsmith-Audio/signalsmith-stretch) (MIT) sem trair o [0006](0006-audio-no-celular.md): nada de PCM dos 4 stems na memória do celular.

## Decisão

**Modo "entrada ao vivo" + correção de tom.** Os 4 `<audio>` continuam em streaming (nada é decodificado). Com o esticador no caminho, cada `<audio>` toca **sem** preservar o tom (`preservesPitch = false`: varispeed puro, o tom sobe `12·log2(taxa)` semitons) e um `signalsmith-stretch` por stem, ligado depois do `MediaElementSource`, devolve o tom com `semitones = −12·log2(taxa)`. O efeito líquido é a velocidade mudada com o tom original; o algoritmo é o do Signalsmith (o deslocamento de tom é um esticamento mais reamostragem), e a expectativa é que os transientes da bateria saiam melhores que no nativo — **isso é o que o teste de ouvido do dono decide**. Medido no Chromium: 440 Hz sai em 440 Hz a 65% e a 135% (também ao ligar o esticador com a música tocando e ao reagendar o tom várias vezes), e o `latency()` do pacote é 120 ms **constante**, qualquer que seja o deslocamento.

**Por que não `addBuffers`.** O modo de buffers precisa do áudio inteiro decodificado dentro do worklet: ≈ 90 MB/min para 4 stems estéreo float32, 370–550 MB em músicas de 4–6 min. É exatamente o que o 0006 evitou. Transporte, loop A–B, seek e resync ficam como estavam.

**Quando entra.** Nada é carregado em 100%. Na primeira vez que a velocidade sai de 1,0 numa música, o engine faz `import()` dinâmico do pacote (chunk próprio de ≈ 99 kB, 44 kB gzip, carregado do próprio app) e cria 4 nós. Até isso terminar vale o caminho nativo de antes (`preservesPitch = true`). Então o grafo troca num passo síncrono: `source → dry → gain` ganha `source → stretch → gain`, o `dry` some em um fade de 15 ms e o `<audio>` passa a `preservesPitch = false`. Se a troca for **durante a reprodução** há um vazio de ≈ 120 ms, uma vez por música (o esticador ainda está enchendo); com o player pausado não se ouve nada.

**Fica até o fim.** Depois de engajado, o esticador permanece (com 0 semitons em 100%) até o `dispose`. Voltar ao caminho nativo em 100% mudaria o atraso em 120 ms a cada passagem pelo 100% (a rampa "subir aos poucos" atravessa o 100%) e faria o clique saltar. Custo aceito: CPU dos 4 WASM também em 100% depois da primeira vez, até trocar de música.

**Um só lugar escreve a taxa.** `AudioEngine.applyRate(ch, taxa)` grava `el.playbackRate` e agenda `semitones` do stem em `ctx.currentTime + atraso`. Os ajustes de deriva (±2%) e cada degrau da rampa passam por ele; sem isso um stem corrigido ficaria 35 centésimos desafinado e cada degrau borraria o tom pela janela do atraso.

**Compensação do atraso (tempo real fixo, sem depender da taxa).** O relógio mestre acompanha o `<audio>`; o que se ouve sai L depois. Logo:
- **Clique:** `quando = agora + (batida − posição)/taxa + D` (`ClickTrack.schedule(…, delay)`), para cair em cima da batida que se ouve. A janela de 0,5 s e o limite do loop (B) continuam em posição de música. **D = 0,09 s** (`STRETCH_ONSET_DELAY_S`), não os 120 ms do `latency()`: gravando a saída no Chromium (bateria só à esquerda, clique no centro, ataque por limiar), com D = 0,12 o clique caía ≈ 30 ms depois da bateria a 65% e a 135%; com 0,09 ficou entre −3 e +6 ms (e 0 ms no caminho nativo, em 100%). O `latency()` serve para agendar o tom (`output`).
- **Contagem de 1 compasso:** o timer que inicia a música dispara D mais cedo (`COUNT_IN_AUDIO_LEAD_S + D`).
- **Reset do clique:** com o esticador, o clique de uma batida que o relógio já cruzou ainda não saiu (espera D) e o áudio dela ainda toca; `ClickTrack.reset(posição, passou)` não o corta na volta do loop, no seek nem na troca de velocidade.
- **Loop A–B, seek e resync** seguem no relógio cru: o esticador atrasa tudo igual, então a emenda do loop sai contínua (a cauda de ≈ 100 ms antes do B ainda toca depois do salto ao A).
- **Playhead** mostra a posição do `<audio>`, ≈ 90–120 ms à frente do que se ouve; **ao marcar A/B** o ponto sai esse tanto adiante. Aceito (menor que a precisão do gesto).
- **Pausa/seek:** a cauda de ≈ 100 ms do esticador ainda toca depois de pausar ou buscar.

**Fallback.** `EngineOptions.createStretch` injeta a fábrica; a padrão devolve `null` sem `ctx.audioWorklet` (HTTP, navegador antigo, jsdom) e em qualquer exceção do import, do `addModule` ou do WASM. `null`/erro em qualquer dos 4 nós → solta os criados, marca `failed` (uma tentativa só) e o player segue exatamente como antes (0033). Um `dispose` durante o carregamento descarta os nós sem montar o grafo.

**Empacotamento.** O pacote `signalsmith-stretch@1.3.2` (versão exata) traz o WASM embutido no JS e carrega o worklet de um `Blob`: o Vite gera 1 chunk JS (`dist/assets/SignalsmithStretch-*.js`), sem `.wasm` solto e sem CDN; o service worker o pré-cacheia (`**/*.js`), então funciona offline. O instalador/zip do app já leva `frontend/dist` inteiro. Tipos locais em `src/signalsmith-stretch.d.ts`.

**Memória.** Só os buffers internos do WASM (janela de 120 ms por stem), nada proporcional à duração da música (a expectativa é de poucos MB por stem; **não medido**). Os nós vão embora com o `AudioContext` fechado no `dispose`.

## Consequências

- Mais CPU que o nativo: 4 instâncias WASM no AudioWorklet. **Não medido em celular real** (não há aparelho no CI).
- **Safari/iOS:** assume-se que `preservesPitch = false` num `<audio>` ligado a `MediaElementSource` toca em varispeed, como no Chromium. Se não tocar, o tom sairia errado em iOS: teste explícito no iPhone antes de publicar. Se falhar, a saída é manter `failed` no iOS.
- O caminho em ≠ 100% tem 120 ms de atraso de saída que o nativo não tinha; o clique compensa, o playhead não.
- **Verificado só em Chromium** (harness com o motor real num Vite build + gravação da saída), não no app inteiro com backend nem em celular. Afinar de ouvido: `STRETCH_ONSET_DELAY_S`, `CLICK_OFFSET_S` e `COUNT_IN_AUDIO_LEAD_S`.
- Licença: o pacote `signalsmith-stretch` é MIT (o npm não traz o arquivo LICENSE; o `package.json` declara `MIT`, autor Geraint Luff).
