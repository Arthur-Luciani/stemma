# 0040 — Contratos e módulos da Prática: a bateria toca por MIDI, o PC monta, corrige e avalia

- **Status:** aceita (2026-12-22)
- Issue [#325](https://github.com/Arthur-Luciani/stemma/issues/325), parte do épico [#335](https://github.com/Arthur-Luciani/stemma/issues/335). O código entrou nas issues #326 a #334, na branch do épico; a calibração da bateria mudou na #349, depois do primeiro teste (#346), e os sons da bateria mudaram na #350, na #351 e na #362.
- Substitui partes da [0039](0039-engine-de-pratica.md): o som, o relógio, a calibração, as portas de entrada e o mapa de notas (a lista está no adendo de 22/12 de lá). O rudimento como dado, os quatro níveis da análise, os critérios e as telas continuam os da 0039.
- Fontes: [Contratos da Prática](https://claude.ai/artifact/LcoaxdC2DLB5QCvjpDm1iz) (a especificação, com os exemplos de JSON e o destino de cada função de hoje) e o [protótipo da Prática](https://claude.ai/artifact/R1PwW9gst5penk7xRNyYvL) (fonte da verdade visual).
- Provas, com o resultado no comentário de cada uma: [#322](https://github.com/Arthur-Luciani/stemma/issues/322) (a TD-07 toca por nota MIDI) e [#324](https://github.com/Arthur-Luciani/stemma/issues/324) (o celular troca o kit).

## Contexto

A 0039 chama de "engine" tudo, do som ao resultado, e deixa no celular o som, o relógio, a calibração e o mapa de notas da TD-07. Com a bateria, o som do celular vai por áudio Bluetooth até ela e chega com um atraso que muda durante a tentativa. As correções (detectar a saída, medir em volta do atraso, encaixar pelos acentos, atrasar a folha) ficaram espalhadas entre celular e PC e não resolveram até a v1.36.3. E como o celular manda as batidas já convertidas, não dá para refazer a conta de uma tentativa nem saber em que etapa ela errou.

As duas provas mostraram outro caminho: a própria bateria toca o clique e o rudimento, por **nota MIDI** mandada pelo celular.

| Medida | Resultado |
|---|---|
| Notas perdidas (#322) | 0, com até 800 notas em 2 min |
| Variação do som que sai, p95 (#322) | 6 a 11 ms, sem deriva real |
| Distância entre a batida e a guia, p95 do erro (#322) | 8,8 a 12,2 ms, fora uma constante de −40 a −44 ms, estável entre repetições |
| Trocar de kit e voltar, por Program Change (#324) | 10 de 10 trocas válidas; o percurso inteiro, 5 de 5 |

## Decisão

### Quem faz o quê
**O PC monta a sequência, corrige o horário e avalia. O celular toca, grava o bruto e só fala MIDI padrão.** Cada módulo tem um papel, e a palavra "engine" deixa de nomear o conjunto.

| Módulo | Onde | O que faz | O que não faz |
|---|---|---|---|
| `SequenceBuilder` | PC | Monta os sons e as notas esperadas, em ms desde o 1º tempo | Tocar, medir, avaliar |
| `DrumProfile` | PC | Tudo que é de uma bateria: peça de cada nota, bytes dos sons, preparo do kit | Tempo, relógio, avaliação |
| `ClockSync` | PC | Põe as batidas em ms desde o 1º tempo e calcula a calibração | Saber o rudimento, julgar acerto |
| `PerformanceEvaluator` | PC | Confere tempo, mãos e acentos das batidas corrigidas | Saber de saída, relógio, calibração ou bateria |
| `MidiConnection` | celular | Conecta pelo Bluetooth, manda e recebe bytes MIDI com a hora da chegada | Saber que bateria é ou o que a nota significa |
| `SoundScheduler` | celular | Toca a sequência na hora, por uma das duas saídas, e registra o que saiu | Montar a grade, corrigir atraso, ouvir batidas |
| `HitRecorder` | celular | Guarda as batidas como chegaram | Converter horário, mapear peça, descontar calibração |

O `SoundScheduler` tem duas saídas: `DrumMidiOutput` (bytes pelo `MidiConnection`, com a hora de acordar dada por um Web Worker) e `SpeakerOutput` (sons no `AudioContext`). A folha acende pela agenda dele, sem desvio ao vivo; no alto-falante, pelo que já dá para ouvir (abaixo, "O som da tentativa").

### A sequência é montada no PC
- O celular pede o plano (`POST /api/practice/plans`) e recebe `sounds` (o que tocar, com a contagem e o preparo) e `notes` (o que se espera), em ms desde o 1º tempo. É uma grade só: a mesma conta gera o plano e a avaliação.
- A sequência vai **inteira, por HTTP, antes de tocar**. Durante a tentativa nada depende da rede.
- **Sem o PC no ar a tentativa não começa**, e não há plano reserva no celular.
- O código fica em `backend/app/domain/practice/sequence.py` (#327). A conta é a de `grid_notes` (`grid.py`), de onde saem também as `expected_notes` da análise. O plano toca o mesmo que o `planAttempt` do celular tocava: a contagem de 4 cliques, com o rudimento já no compasso de preparo, e o ciclo repetido até o fim do último compasso.
- **Duração em compassos.** O modo em minutos já é convertido pelo celular (`barsFor`) antes de pedir.
- **O clique está sempre no plano**, ligado ou não. Com ele desligado, o celular pula os sons `click` na hora de tocar, e pode voltar a tocá-los no meio da tentativa sem pedir outro plano. A posição de cada som na lista não muda, então o que foi tocado se cita por ela (`sent[].i`, `played[].i`), e um clique pulado não aparece no bruto.
- **O plano fica guardado como foi** (`practice_plans`): o pedido, os sons e as notas. Se o rudimento, as forças ou os timbres do perfil mudarem depois, continua dando para saber o que a pessoa ouviu. Um plano sem tentativa (cancelada na contagem, por exemplo) também fica; nada os apaga por ora. São cerca de 11 KB para 4 compassos de paradiddle e 950 KB para 5 minutos de fusas a 160 BPM.
- O `profile` vai só com `drum_midi`. Um perfil que o PC não conhece dá erro (`drum_profile_unknown`), porque a bateria sem perfil não toca som.

O que o contrato tem de diferente da especificação (seção 3):

| Na especificação | No código | Por quê |
|---|---|---|
| `kind`: `click` ou `rudiment` | também `grace`, nas duas saídas | o enfeite tem som próprio, e o filtro do microfone conta com ele |
| `strong` no clique e `accent` no rudimento | `strong` nos dois | é o mesmo `strong` de `DrumProfile.sound`; nas `notes` continua `accent` |
| sem marca da contagem | `count_in` em cada som | o enfeite da primeira nota também tem `t_ms` negativo, e é da tentativa; o detector do microfone separa os dois |
| `false` omitido nos exemplos | sempre presente | os tipos gerados do OpenAPI ficam certos; só `midi` some, no alto-falante |

### Só dois caminhos de som
| Saída (`output`) | Clique e rudimento | Batidas |
|---|---|---|
| `drum_midi` | A bateria toca, por nota MIDI | MIDI da bateria |
| `speaker` | O alto-falante do celular | Microfone, com o pad |

- Sai o áudio do celular por Bluetooth, e com ele a detecção da saída. Sai também o MIDI com o som pelo alto-falante.
- Com a bateria, envio e chegada ficam no mesmo relógio (`performance.now()`), então o tempo não passa pelo `AudioContext`. No alto-falante, o relógio continua sendo o do contexto.
- As notas saem na hora, sem carimbo no futuro: adiantar o envio não ajudou, e a TD-07 parece ignorar o carimbo (#322).

### MIDI padrão no celular, a bateria num perfil no PC
O que é de uma bateria fica atrás de uma interface (strategy). Outra marca é uma implementação nova, sem mexer no resto. A **TD-07 é o primeiro perfil**, e não há camada "Roland" no meio até uma segunda bateria pedir.

```python
class DrumProfile(Protocol):
    id: str        # "td07"
    name: str      # "Roland TD-07"

    def matches(self, device_name: str) -> bool: ...
    def piece(self, midi: bytes) -> Piece | None: ...            # None = não é batida
    def sound(self, kind: SoundKind, strong: bool = False) -> bytes: ...
    def setup(self, originals: Mapping[str, int]) -> DrumSetup: ...  # um passo por vez
```

- O código fica em `backend/app/domain/practice/drums/` (#326): a interface em `profile.py`, uma bateria por arquivo e o registro em `registry.py`, que acha o perfil pelo nome do aparelho ou pelo `id`.
- `SoundKind` tem três valores: `click`, `rudiment` e `grace`. O **enfeite** é um tipo à parte, sem acento, porque hoje ele já tem um som próprio, mais fraco que o toque. `strong` é o tempo 1 do clique ou o acento do rudimento.
- `Piece` leva a peça, a zona e a força (0 a 1). Uma nota fora do mapa continua sendo batida, com a peça `None`, como na 0039.
- O core só fala em clique, rudimento, enfeite e peça. Canal, números de nota, endereços e timbres ficam dentro do perfil.
- **Preparo** (`POST /api/practice/drums/setup`): o PC manda as mensagens prontas e o celular as repassa e devolve as respostas, sem entendê-las, até o PC dizer que acabou. Sem perfil para o aparelho, acaba no primeiro passo e a pessoa ajusta o kit na mão.
- **Um kit só da Prática**, que o app ajusta sozinho. A troca é por **Program Change**, que é MIDI padrão; por SysEx também funcionou e fica como plano B (#324).

### O preparo da bateria e a volta
- O código entrou na #331: a conversa da TD-07 fica no perfil (`drums/td07.py`), `DrumSetupService` (`services/practice_drums.py`) a guarda em `practice_drum_setups` e a rota só repassa.
- **Decisões do Arthur (22/12):** o kit da Prática é o **50**, e, quando a prática acaba, **o app volta sozinho ao kit em que ele estava**.
- **Os sons, aprovados por ele de ouvido na TD-07 (28/12, #362):** ele pediu a sonoridade do clique do app, o mesmo som só com outra frequência no tempo 1. O 808 Claves é um tom puro como o bipe do app, só mais agudo, e por isso o Pitch para baixo.

  | Som | Peça (nota) | Timbre | Ajuste | Força |
  |---|---|---|---|---|
  | Clique | CRASH 2 bow (57) | 137, 808 Claves | Pitch −69 | 60 |
  | Tempo 1 | sino da condução (53) | 137, 808 Claves | Pitch −25 | 127 |
  | Rudimento | CRASH 2 edge (52) | 134, 808 Maracas | Decay 50 (o padrão é 100) | 127 no acento, 60 no toque, 40 no enfeite |

  - São constantes em `td07.py`. As forças são as da #350.
  - **O que veio antes:** o 808 Claves sem ajuste ficou agudo demais; o 808 Rim (39, #350) no clique e o 909 Rim (41, #351) no tempo 1 se distinguiam, mas não pareciam um metrônomo.
  - **O tempo 1 usa o sino da condução (#351)**, porque só a força não o destacou. O CY-8 da TD-07KV não tem sino, pelo manual, e as outras peças com timbre próprio ou são tocadas ou já estão em uso. Quem trocar a condução por uma de três zonas ouve o clique no sino enquanto está no kit 50, e a batida ali continua valendo.
  - A calibração também usa o som do tempo 1, porque os cliques dela são todos fortes.
- **O ajuste vem sempre depois do timbre.** Trocar o timbre faz o módulo voltar o Pitch e o Decay da peça ao padrão do som novo (visto no teste da #346). Cada ajuste tem a sua leitura: o timbre pode já estar certo e o ajuste não, como numa queda no meio do preparo.
- **O formato do Pitch e do Decay:** 2 bytes, com meio byte em cada um e com sinal, em complemento de dois. Pitch de −100 a 100 (−69 é `0B 0B`), Decay de 1 a 100.
- **Trocar um som no código chega à bateria já preparada:** o preparo seguinte lê o som antigo, escreve só o que mudou (e o ajuste que a troca do timbre apagou) e mantém guardado o de antes de o app mexer.
- **A ordem:** lê o kit em uso; em cada peça da guia no kit 50 (as duas do CRASH 2 e o sino da condução), acerta o timbre e depois o ajuste, cada um lido, escrito se for outro e conferido lendo de novo; só então muda para o kit 50 e confere. Uma falha nos sons deixa a pessoa no kit dela. Se a troca não se confirma, a volta é mandada antes de desistir.
- **Uma mensagem por passo**, esperando cada resposta, com as pausas da #324: 1,2 s depois de um timbre e 0,8 s depois do kit. O Pitch e o Decay usam a espera do timbre, porque a deles não foi medida. Com os sons já certos são dez chamadas (eram sete), sem espera nova; na primeira vez, vinte e oito (eram treze), com 3,6 s a mais só de espera.
- **O que não confere se repete:** até 3 leituras sem resposta (ou com a soma errada) e 2 escritas. Depois disso o PC recusa, com o motivo em português: `drum_setup_no_reply` ou `drum_setup_rejected`.
- **A volta já vem pronta em `restore`**, desde o passo que muda o kit. O celular guarda o do último passo e o manda ao sair da Prática, sem depender da rede nem de resposta. Voltar à Prática pede um preparo novo.
- **O PC guarda como a bateria estava antes de responder com a mensagem que a muda.** Se o Bluetooth cai, ela fica no kit 50; no preparo seguinte, o PC a encontra lá e devolve o kit que já conhecia. O preço: quem escolher o kit 50 no módulo e abrir a Prática volta ao último kit anterior a ele.
- **A volta só muda o kit.** Os sons ficam no 50, que é o kit da Prática: assim o preparo seguinte só confere, e sair é uma mensagem só. Os sons de antes de o app mexer pela primeira vez ficam guardados (`originals`), mas nada no app os devolve ainda.
- **De cada peça se guardam os três valores: timbre, Pitch e Decay** (#362), porque a troca do timbre apaga os dois ajustes, mesmo o que o app não usa. Eles são lidos antes da primeira escrita e entram juntos no guardado, para uma queda no meio não deixar a peça pela metade.
  - **A bateria preparada antes da #362 perdeu o Pitch e o Decay dela**, e o PC não inventa: guarda só os timbres, como já estava, e o preparo segue normal.
  - O Decay do clique e do tempo 1 e o Pitch do rudimento são só lidos. O endereço deles segue a conta dos outros e não foi conferido na bateria; se não responderem, ficam sem guardar e o preparo continua.
- **O app só escreve por SysEx em sete endereços**, todos conferidos na bateria por escrita e leitura: o kit em uso (#324) e, no kit 50, os timbres do CRASH 2 (#322) e do sino da condução, o Pitch do clique e do tempo 1 e o Decay do rudimento (#346). Outro número de kit pede outros endereços, conferidos antes por leitura na bateria.
- **Quem chama a rota é o celular, desde a #332** (abaixo, "A conexão e o preparo no celular").

O que o preparo tem de diferente da especificação (seções 3 e 4):

| Na especificação | No código | Por quê |
|---|---|---|
| muda de kit primeiro, depois ajusta os sons | acerta os sons e muda por último | a #324 mostrou que dá, e uma falha nos sons não tira a pessoa do kit dela |
| kit e leitura do timbre no mesmo passo | uma mensagem por passo | esperar cada resposta foi o que manteve a #324 estável |
| sem a espera | `wait_ms`, e `timeout_ms` para a resposta que não vem | a bateria precisa de um tempo depois de cada escrita, e uma leitura pode se perder |
| sem a volta | `restore` em cada passo | a decisão de voltar sozinho |
| `setup(step, replies)` | `setup(originals)`, um gerador: cada `yield` é um passo e recebe as respostas dele | o passo depende de tudo o que já foi lido, não só da última resposta; o PC refaz a conversa das respostas guardadas |
| sem dizer o que acontece quando falha | erro, com o motivo | o celular mostra a mensagem, com o Preparar de novo (#334) |

### A conexão e o preparo no celular
- O código entrou na #332, em `frontend/src/practice/`: `MidiConnection` (a conexão), `ports/bleMidi.ts` (ler e montar os pacotes), `HitRecorder` (as batidas cruas) e `DrumSetup` (o preparo). Nada ali sabe que a bateria é uma TD-07: `ports/td07.ts` saiu.
- **Só o Bluetooth da página.** A porta de antes também recebia a bateria pelo MIDI do sistema (Web MIDI); isso saiu. A bateria agora também recebe, e pelo Web MIDI o preparo pediria outra permissão do navegador, a de SysEx. A calibração é uma por bateria, e cada caminho tem o seu atraso. E as batidas não teriam o carimbo do pacote. O caminho que o Arthur usa e que as provas mediram é o Bluetooth. **O preço:** uma bateria ligada por cabo USB, ou pareada por outro app, não aparece mais sozinha na Prática.
- **Uma escrita por vez, em fila:** o Bluetooth não aceita duas juntas, e um SysEx dividido não pode ter outra mensagem no meio. `send` devolve quando a escrita começou e acabou, que é o que o `sent` do bruto guarda (#333).
- **Pacotes de até 21 bytes.** O navegador não diz quanto cabe. As mensagens do preparo têm 18 bytes e, com o cabeçalho e os carimbos, dão os 21 que as provas mandaram de uma vez; o que passar disso é dividido. Dividir na ida só foi testado com a bateria simulada.
- **O `HitRecorder` grava só as notas tocadas** (note on com força), em qualquer canal. Que peça é, e se conta (o pedal do chimbal não conta), quem diz é o perfil. Gravar também as notas soltas dobraria o bruto e passaria do limite numa tentativa longa.
- **O preparo segue as telas da Prática:** roda ao conectar e ao entrar com a bateria já conectada, e a volta sai ao ir para outra parte do app ou fechá-lo. Trocar de tela dentro da Prática não mexe no kit. Ao fechar o app o navegador não garante a escrita; se ela não sair, vale o que o PC guardou.
- **Entrar de novo logo depois de sair espera 800 ms**, a pausa das trocas de kit da #324: antes disso a bateria ainda pode dizer que está no kit 50, e o preparo acharia que não há o que trocar.
- **O estado do preparo aparece nas telas desde a #334** (`drumSetup.state`, com o motivo que o PC deu quando falha; abaixo, "O preparo e a calibração nas telas").

O que a conexão tem de diferente da especificação (seções 3 a 5):

| Na especificação | No código | Por quê |
|---|---|---|
| `perf_ms` é a hora da chegada | nas notas de um mesmo pacote, a hora volta o quanto o carimbo de cada uma diz | as duas de um flam podem vir juntas, e sem isso viram uma batida só; a chegada é a hora da última, e o `packet_ms` deixa refazer a conta |

### O som da tentativa
- O código entrou na #333, em `frontend/src/practice/`. O `AttemptRunner` conduz a tentativa: pede o plano, conta, toca, para e entrega o bruto. O `SoundScheduler` toca cada som em `t0 + t_ms`, por uma das duas saídas. `attemptPaths.ts` junta cada saída com a entrada dela: a bateria com o `HitRecorder`, o alto-falante com o microfone.
- **Quem toca é quem mede.** Com a entrada MIDI, o som sai pela bateria; com o microfone, pelo alto-falante. A pergunta "por onde o som sai" sumiu dos Ajustes, e o que estava guardado sobre isso no aparelho é ignorado e sai na gravação seguinte.
- **Tocar só começa com tudo pronto.** O plano tem 8 s para chegar; enquanto isso a tela já é a da contagem, com o Cancelar. Com a entrada MIDI, a bateria precisa estar conectada, preparada e ter um perfil; senão a tela diz o motivo. Esperar o preparo também cobre o clique mais alto logo depois da troca de kit (#324).
- **O Web Worker é só o despertador.** Ele acorda a página na hora do próximo som, porque os temporizadores dela atrasam quando o celular economiza. A hora é sempre a do `performance.now()` da página: o do Worker começa de outro zero. Sem Worker, valem os temporizadores da página.
- **Na bateria, o que cai junto vai numa escrita só** (o clique e a nota), porque o Bluetooth aceita uma por vez. Cada escrita guarda a hora planejada, a do começo e a do fim; a que falha fica sem a do fim.
- **O atrasado não toca.** Um som que passou mais de 50 ms da hora na bateria, ou 30 ms no alto-falante, é pulado: fora do lugar ele atrapalharia mais que a falta dele. Ele não aparece no bruto.
- **A página parada por mais de 1 s encerra a tentativa** no ponto em que ela parou. A #324 viu os temporizadores pararem uns 32 s em segundo plano e tudo sair junto depois.
- **A bateria que desconecta encerra a tentativa.** O que foi tocado até ali vai para o PC; se ainda era a contagem, ela é cancelada.
- **A gravação passa um pouco do fim:** 150 ms na bateria, porque a batida chega uns 40 ms depois de dada. No microfone, até o som que ainda está no ar chegar.
- **O Clique desligado é pulado na hora**, e pode voltar no meio da tentativa. No microfone, só o rudimento da contagem é marcado como contagem para o detector; os cliques dela ele continua ouvindo.
- **O formato de antes saiu da API**, e com ele a peça e a força calculadas no celular. A força pelo volume do microfone agora só existe no PC (`mic_force.py`). As tentativas antigas continuam lidas como estão. Um app que ficou aberto na versão anterior tem a tentativa recusada até recarregar, como na troca de nomes da 0039.

O que o som tem de diferente da especificação (seções 3 e 5):

| Na especificação | No código | Por quê |
|---|---|---|
| a folha acende só pela agenda, sem descontar a saída | na bateria, sim; no alto-falante, pelo instante que já saiu do aparelho | no celular o som sai 100 ms ou mais depois de agendado, e sem isso a folha adianta quase uma nota (PR #310) |
| as leituras do relógio no `HitRecorder` | no `SpeakerOutput` | é o relógio da saída, e com a bateria não há o que ler; a #333 também as pede ali |
| o Web Worker agenda as escritas | o Worker só acorda, e a página escreve | o Web Bluetooth não existe no Worker, e o relógio dele tem outro zero |
| `AttemptEngine` | `AttemptRunner` | "engine" deixou de nomear o conjunto, e ele só conduz |
| o tipo `SoundSchedule` | `PlayedSounds` | o nome era quase igual ao do `SoundScheduler`, e o que sobrou dele é a lista do que já saiu |
| sem dizer o que fazer com atraso, página parada ou queda | pula, encerra e guarda, como acima | são os casos que as provas viram ou que o Bluetooth permite |

### O bruto é guardado intacto
- Toda tentativa guarda no PC o que saiu e o que chegou, como o celular registrou: horas de cada escrita e batidas em bytes crus (bateria), ou sons agendados, pares de relógio e batidas ouvidas (alto-falante).
- **O resultado sempre pode ser recalculado do bruto.** A resposta traz também o que o `ClockSync` fez, para dar para ver cada etapa.
- As tentativas de antes ficam como estão, sem bruto.
- O código entrou na #328: `practice_attempt_raws` guarda o corpo da requisição como veio e o plano tocado; `clock_sync.py` (`domain/practice/`) acerta o horário; `practice_raw.py` (`services/`) junta o horário, a peça do perfil e a força. As batidas corrigidas ficam em `practice_attempts.hits`, já em ms desde o 1º tempo, e a conta do ClockSync em `practice_attempts.clock_sync`.
- `PracticeService.recalculate` refaz tudo do bruto e do plano guardado, e guarda o resultado novo. Nenhuma rota nem comando a chama ainda. O rudimento e os critérios são os do código de agora; o plano dá o andamento e a duração.
- **A rota é a mesma** (`POST /api/practice/attempts`): o bruto se reconhece pelo campo `output`, que o formato de antes não tem. O formato de antes saiu na #333, quando o celular deixou de mandá-lo; o `output` agora só diz qual dos dois brutos é.
- **Sem resultado, nada é guardado**, como antes: menos de 8 notas ou nenhuma batida. Também são recusados um plano que o PC não tem (`practice_plan_unknown`) e uma tentativa que não corresponde ao plano dela (`practice_plan_mismatch`).

O que o bruto tem de diferente da especificação (seção 3):

| Na especificação | No código | Por quê |
|---|---|---|
| sem dizer quanto se tocou | `played_ms`, nos dois formatos | quem para antes do fim tem menos notas a avaliar; os compassos tocados o PC calcula |
| `clock[]` sem o relógio do contexto na hora da leitura | `ctx_s` (o `currentTime`) em cada leitura | sem ele não dá para saber quanto o som demora para sair |
| sem a régua da força do microfone | `tap_db`, o volume de um toque na calibração do microfone | a força sai do volume comparado com ele; sem ele, a força fica sem medida |
| `mic_delay_ms` em cada batida | opcional | sem clique na contagem não há o que medir, e aí vale a constante da calibração |
| `done_ms` em cada som | opcional | uma escrita pelo Bluetooth pode falhar |
| `hits[].ctx_s` sem dizer se já tem o atraso tirado | é o instante gravado, com o atraso | é o bruto; quem tira é o `ClockSync` |

### O que o ClockSync faz em cada saída
| Saída | Batida em ms desde o 1º tempo |
|---|---|
| `drum_midi` | `perf_ms − t0_perf_ms + constant_ms` |
| `speaker`, com o atraso medido na tentativa | `ctx_s − t0.ctx_s − mic_delay_ms` |
| `speaker`, sem ele | `ctx_s − t0.ctx_s + constant_ms` |

- **O microfone nunca soma os dois:** o `mic_delay_ms` já é a ida mais a volta.
- **Sem `calibration_id`, nada é somado.** Um id que o PC não conhece é recusado (`practice_calibration_unknown`), e também a calibração de outra saída ou de outra bateria (`practice_calibration_mismatch`).
- **A conversão de relógio só informa.** O microfone grava no mesmo relógio em que o som é agendado, então nenhuma batida precisa ser convertida. Os pares de relógio dão o atraso da saída (`output_delay_ms`), a mesma conta do `heardTime`, que aparece na resposta e não muda as batidas.
- **O som que saiu tarde também só informa** (`sound_late_ms` e `sound_late_max_ms`, a mediana e o máximo): mostra se o celular engasgou na tentativa.

### A avaliação toma o horário como certo
- O código fica em `backend/app/domain/practice/analysis.py` (#329): `PerformanceEvaluator(rudimento, BPM, compassos, ms tocados)` monta as notas esperadas, e `evaluate(batidas, força)` devolve o resultado. As batidas chegam em ms desde o 1º tempo, já corrigidas.
- **Saíram** o tempo medido em volta do atraso do som (`audio_delay.py`), o encaixe pelos acentos e o bloco `sound` do resultado. Os quatro níveis, o alinhamento e os critérios são os mesmos: numa tentativa em que nada disso agia, o resultado é igual ao de antes. O acento mudou depois, na #359: ele é comparado com as outras notas da tentativa (adendo de 28/12 da [0039](0039-engine-de-pratica.md)).
- **Um atraso que tenha sobrado aparece como a pessoa tocando atrasada**, e com mais de meia casa cada batida casa com a nota vizinha. A calibração (#330) é que evita isso.
- **`analysis_version` 2** (3 desde a #359). As tentativas da versão 1 ficam como estão, sem recalcular: sem o bruto, uma feita com o som pelo Bluetooth só pioraria. O histórico e o Seu treino leem as duas juntas, porque os campos que eles usam não mudaram. A firmeza das feitas pelo Bluetooth foi medida em volta do atraso, então comparar com elas é aproximado.
- **O bloco `sound` das antigas continua no banco**, mas não vai na resposta. A tela mostra nelas o "Em média" normal: nas do Bluetooth ele fica perto de zero porque as batidas foram centradas, e não porque o lado foi medido.
- **`audio_output` fica na tabela, sem migration, e sai da resposta.** Desde a #333 o celular não manda mais o campo, e as tentativas novas ficam com o padrão (`speaker`), que não diz nada: a saída delas está em `clock_sync.output`. Nas antigas, é o que diz quais foram medidas em volta do atraso.

O que a avaliação tem de diferente da especificação (seção 4):

| Na especificação | No código | Por quê |
|---|---|---|
| recebe rudimento, andamento e batidas | também os compassos e os ms tocados | quem para antes do fim tem menos notas a avaliar |
| sem dizer de onde vem a força | `force`: `measured` ou `estimated` | a tela diz "velocidade MIDI" ou "≈ pelo volume"; assim o módulo não precisa saber qual foi a entrada |

### A calibração é uma constante de ida e volta
- Com a bateria, um número basta: a ida do clique somada à volta da batida (`constant_ms`, −40 a −44 ms na #322). A batida corrigida é `perf_ms − t0_perf_ms + constant_ms`.
- É medida numa **rodada curta** de 12 batidas: **junto com o clique** na bateria (#349), **entre** os cliques no microfone. O celular manda o bruto e o `ClockSync` faz a conta (`POST /api/practice/calibrations`).
- É pedida só ao **trocar de celular ou de bateria**. O celular guarda o `calibration_id` de cada bateria, e a tentativa diz qual usou.
- O código entrou na #330: a rodada sai do `SequenceBuilder` (`calibration`), a conta é `measure_on_clicks` ou `measure_between_clicks`, em `clock_sync.py`, e a tabela é `practice_calibrations`, com o bruto da rodada como veio.
- **Na bateria, junto com o clique (#349).** Até a #334 a batida era no meio dos cliques, como no microfone. No teste com a TD-07 (#346) três rodadas deram −37,0, +63,6 e +6,5 ms, variando de 42,8 a 84,9 ms: o contratempo num clique lento é difícil de acertar. O clique sai por MIDI e não volta como batida, então não há risco de confundir os dois.
  - É um clique por tempo a **80 BPM**, o andamento da calibração da #294. O intervalo curto (750 ms, contra 1714) é de propósito: quanto maior a espera, mais a mão varia. São 16 cliques, uns 11 s: os **4 primeiros são só para ouvir** (`count_in`), porque ninguém acerta junto com um clique que não espera.
  - A gravação passa meio intervalo do último clique, para a última batida poder atrasar.
- **No microfone, a rodada é a D da #322:** um clique a cada 2 tempos a 70 BPM, 13 cliques e 12 batidas no meio deles, uns 20 s. Ali o clique vaza para o microfone, e em cima dele a batida se perderia. O último clique fecha a última batida.
- **A conta:** o atraso de uma batida é a distância dela até o instante pedido (o clique, ou o meio dos dois em volta), pelo planejado (o mesmo de que a tentativa conta). A constante é a mediana, com o sinal trocado, e a variação é o desvio padrão. Precisa de 8 das 12 batidas; de um repique, vale só uma.
- **Quem bate no lugar errado é recusado**, em vez de ganhar um atraso enorme: a faixa aceita tem meio intervalo de largura, e quem bate meio intervalo fora do lugar, com o mesmo atraso, sempre cai fora dela. Junto com o clique, ela vai de 150 ms antes a 225 ms depois (adiantar em cima do clique é comum, e pode passar do atraso da bateria); no espaço, de 214 ms antes do meio a 643 ms depois. Um atraso de um intervalo inteiro não daria para distinguir de nenhum, mas o MIDI pelo Bluetooth fica longe disso.
- **A rodada que varia mais de 25 ms é recusada** (#349, `CALIB_MAX_SPREAD_MS`), nas duas entradas, com `practice_calibration_irregular`. Quem decide é o PC, junto com a conta. Como toda recusa, nada é guardado, nem o bruto: os números só ficam no log, e a calibração que já valia continua valendo. O limite pode mudar depois do novo teste com a bateria.
- **Uma calibração nunca muda nem é apagada.** Calibrar de novo cria outra, e recalcular uma tentativa antiga usa a constante que ela citou.
- **No microfone, o atraso já medido centra a faixa** (#334): a mediana dos `mic_delay_ms` sai das batidas antes da conta e volta na constante. No celular do Arthur esse atraso passa de meio segundo (uns 550 ms), e sem isso sobrariam menos de 100 ms para quem bate atrasado. O resultado é o mesmo; muda só quem é recusado.

O que a calibração tem de diferente da especificação (seção 3):

| Na especificação | No código | Por quê |
|---|---|---|
| a rodada não tem de onde vir | `GET /api/practice/calibrations/plan` (`?profile=td07`, ou sem nada no alto-falante) devolve os cliques prontos, onde se bate (`tap_on`: `click` ou `gap`) e o instante de cada batida | o celular não sabe a nota do clique, e um plano de tentativa pede um rudimento |
| `enough` na resposta | erro, com o motivo em português: `practice_calibration_few_taps`, `practice_calibration_off_beat` ou `practice_calibration_irregular` | batidas de menos ou irregulares são recusadas e nada é guardado, então `enough` seria sempre verdadeiro |
| só o exemplo da bateria | no alto-falante, `played` e `hits` como na tentativa | é o mesmo bruto; `clock` e `tap_db` não entram na conta |

### O preparo e a calibração nas telas
- O código entrou na #334. No celular, `CalibrationRunner` conduz a rodada (pede ao PC, toca, grava, manda) e `calibrationPaths.ts` junta cada saída com a entrada dela, como na tentativa. A agenda é a mesma: o `SoundScheduler` recebe uma lista de sons e não sabe se é tentativa ou calibração.
- **O preparo aparece onde a pessoa está.** Na linha da entrada, em poucas palavras ("preparando o kit da Prática…"); nos Ajustes, por extenso, com o motivo do PC e **Preparar de novo** quando falha, sem precisar desconectar.
- **Sem calibrar, a bateria não toca.** As batidas sairiam uns 40 ms atrasadas, e o resultado diria que a pessoa toca atrasada. A tela manda aos Ajustes. No microfone continua como era: a tentativa toca e nada é medido.
- **Uma calibração por bateria, guardada no celular** (`drums`, em `stemma.practice`), pelo nome do aparelho e com o perfil. Outra bateria, ou outro celular, pede a rodada; o mesmo par não pede mais. Se o PC não conhece a calibração citada (outro PC, um backup antigo), a tentativa é recusada com o motivo e o celular a esquece, para a tela pedir outra.
- **As calibrações antigas não servem.** Foram feitas no celular, por outra conta, e o PC não as conhece. Elas são ignoradas e somem na próxima gravação: **cada entrada calibra de novo uma vez**, o microfone também. As da bateria feitas entre os cliques, no teste da #346, também não (#349): o celular marca as novas (`tapOn`) e ignora as outras. No PC elas continuam, para recalcular a tentativa que as citou.
- **A rodada na tela:** na bateria, os números de 1 a 4 acendem um por clique, com "Só ouça estes quatro cliques" e depois "Bata junto com cada clique" (#349); no microfone, o clique acende o 1 e a batida, o 2. Cada um dos 12 quadrados enche quando a batida chega. O quadrado diz só que chegou uma batida perto da hora; quem decide se ela serve é o PC. São 2,5 s até o primeiro clique, para pegar as baquetas.
- **No microfone, uma parte em silêncio vem antes** (6 s, com o clique e os sons do rudimento): é dela que saem o atraso e o perfil do som do app, sem o qual a guia contaria como batida. Só a rodada vai para o PC. O volume de um toque, a régua da força, agora sai das batidas da própria rodada: o "bata junto com o clique" de antes acabou.
- **Sair da tela, trocar de app ou perder a bateria no meio cancela**, e nada é guardado.
- **Os Ajustes têm só o que é da entrada**, como no protótipo: a duração, que também estava lá, fica no visor da tela de praticar, com o "Guardar como padrão".
- **Saíram** a `Calibration`, a `MidiPort`, a interface `InputPort` e a conversão das calibrações que a v1.36 gravou (a entrada escolhida, o clique e a duração continuam valendo).

O que isso tem de diferente da especificação (seções 3 e 5):

| Na especificação | No código | Por quê |
|---|---|---|
| `calibration_id` opcional na tentativa | na bateria, sem ele a tentativa não começa no app; na API continua opcional | sem a constante, o resultado culparia a pessoa pelo atraso do Bluetooth |
| a calibração calculada só com `played` e `hits` | o `mic_delay_ms` das batidas centra a faixa aceita | o atraso do microfone num celular quase esgota a faixa sozinho |
| sem dizer o que fazer quando o preparo falha | Preparar de novo | desconectar e conectar pede a lista de aparelhos do navegador outra vez |

### O que a #324 acrescenta
- **Espera depois da troca de kit:** com 50 ms o timbre já é o do kit novo, mas até 200 ms o clique saiu cerca de 3 dB mais alto que com 500 ms, sem causa investigada.
- **Preparar antes de trocar:** dá para escrever e conferir os timbres no kit da Prática com outro kit ativo, e só então mudar.
- **Os valores originais ficam guardados fora da bateria.** Depois de uma queda do Bluetooth ela continua no kit da Prática com os timbres trocados, e só o que foi guardado desfaz isso.
- **A resposta de SysEx pode chegar em dois pacotes BLE:** o `MidiConnection` remonta o fluxo. Uma leitura ficou sem resposta, então o preparo repete a leitura.
- **A TD-07 não devolve as notas que o celular manda:** não há eco a descartar. As notas da guia (57 e 52, do CRASH 2, e 53, do sino da condução) continuam valendo como peça no mapa.
- **Ela manda Program Change quando a pessoa troca de kit no módulo.** Isso não é batida: `piece` devolve `None`.
- **A página precisa ficar em primeiro plano:** em segundo plano os temporizadores pararam por uns 32 s e os comandos saíram juntos.

Descartado:

- **Continuar corrigindo o áudio por Bluetooth:** o atraso muda dentro da tentativa, e cada correção criou outro caso errado.
- **Mandar pelo `/ws` ou um evento por nota:** o `/ws` só vai do PC para todos, sem pergunta e resposta. Um evento por nota poria a variação da rede dentro do ritmo.
- **Plano reserva no celular:** seriam duas grades de novo, e sem o PC nem se chega à Prática.
- **O mapa da bateria no celular:** cada marca nova mexeria no core dos dois lados.
- **Uma camada "Roland" entre a interface e a TD-07:** com um aparelho só, seria adivinhar o que as outras têm em comum.
- **Guardar só as batidas corrigidas:** é o que se faz hoje, e impede separar erro de relógio, de encaixe e de quem toca.

## Em aberto

São decisões do Arthur, perguntadas na issue que depende de cada uma:

- **O limite do tempo** (#329): um erro de até 12 ms é aceitável e os 25 ms podem afrouxar, mas falta o número. Até lá, 25 ms.
- **O som numa bateria sem perfil** (perguntado na #326). Até a resposta, ela não toca som: `profile_for_device` devolve `None`.

## Consequências

- A `AttemptEngine` (da 0039), a `MidiPort` e a calibração feita no celular se dividiram nos módulos acima. O destino de cada função está na seção 5 da especificação.
- Entram quatro rotas (`plans`, `calibrations`, `calibrations/plan`, `drums/setup`), as tabelas dos planos, do bruto, das calibrações e dos preparos, e a `analysis_version` 2, sem a correção de atraso (#329).
- **Pontos técnicos que a especificação não fecha**, achados ao comparar com o código:
  - **Enfeite:** resolvido, com o tipo `grace` no perfil (#326) e no plano (#327), nas duas saídas.
  - **Clique desligado:** resolvido, no plano (#327) e no celular (#333).
  - **Parar antes do fim:** resolvido, com o `played_ms` no bruto (#328) e a gravação que passa do fim (#333).
  - **Preparo:** resolvido (#331 e #332), com a espera, a volta e os valores de antes em `SetupStep`. No celular, só contam como resposta as mensagens SysEx: uma batida que chega no meio não conta para `await_replies`.
  - **Microfone:** resolvido no `ClockSync` (#328), que não soma o atraso medido com a constante. O perfil do som do app e o volume do toque continuam guardados no celular, que precisa deles para achar as batidas, e o volume do toque vai em cada tentativa (`tap_db`). A rota da #330 só devolve a constante, então a calibração do microfone mede os dois no celular (#334): o perfil na parte em silêncio, antes da rodada, e o volume nas batidas dela.
  - **A constante sem áudio** (#330): na #322 ela saiu da comparação com a gravação da bateria. Na rodada do app não há gravação, então ela inclui o quanto a pessoa costuma adiantar ou atrasar, como na calibração de antes. No microfone isso faz diferença: o atraso medido nos cliques da tentativa não tem esse costume, então ligar ou desligar o clique pode mudar um pouco o "Em média". O `mic_delay_ms` da rodada fica guardado, para comparar os dois números.
  - **Web MIDI:** resolvido (#332): saiu, e a bateria conecta só pelo Bluetooth da página.
  - **A ponte do celular:** resolvido. A tentativa deixou o `MidiPort` na #333, e ele saiu com a calibração antiga (#334).
- **Não medido:** o preparo escrevendo o Pitch e o Decay na bateria de verdade (os sons foram aprovados na cópia do teste, #362), e quanto ela precisa esperar depois de cada um; tocar em cima da guia (a #322 mediu a batida entre os cliques; a calibração junto com o clique, da #349, ainda não foi testada na bateria) e a troca de kit com a recepção de Program Change desligada na bateria (o preparo tenta por SysEx quando a leitura diz que não mudou, mas isso só passou em respostas simuladas). Também não: calibrar com a bateria e com o microfone de verdade (as rodadas dos testes são simuladas). O teste no celular é no fim do épico.
