# 0039 — Engine de prática: rudimento como dado, portas de entrada e análise no PC

- **Status:** aceita (2026-12-18)
- Issue [#289](https://github.com/Arthur-Luciani/stemma/issues/289), parte do épico [#288](https://github.com/Arthur-Luciani/stemma/issues/288) (Prática de rudimentos). Navegação: [ADR 0038](0038-abas-musicas-partituras-pratica.md).
- **Revista pela [0040](0040-contratos-da-pratica.md)** (2026-12-22): o som, o relógio, a calibração, as portas de entrada e o mapa de notas mudam de lugar ou saem. O que muda está no último adendo.
- Muda uma regra da [0017](0017-player-global.md) ("nunca há mais de um `AudioContext` aberto"; ver "Relógio e player"). Reaproveita o agendamento do clique da [0034](0034-clique-e-batidas.md).
- Fontes: [desenho da engine](https://claude.ai/artifact/YJ64gT8SJUhmMd6nhjajj7) (formato, contrato das portas, análise, o que cada tela lê) e [protótipo da Prática](https://claude.ai/artifact/R1PwW9gst5penk7xRNyYvL) (base aprovada em 18/12).

## Contexto

A aba Prática serve para estudar os 40 rudimentos da PAS com método: escolher um, tocar no clique, ver o que melhorar e acompanhar o **BPM limpo** ao longo do tempo. As batidas chegam por dois caminhos bem diferentes:
- **MIDI** da bateria eletrônica (Roland TD-07KV por Bluetooth, já testado no Chrome do celular dentro do Stemma): instante, força (velocity), peça e zona.
- **Microfone** do celular, para o pad sem MIDI: só o instante com segurança e um volume que serve de estimativa de força. O teste achou 16 de 16 batidas sem extras, com o clique do próprio celular chegando a ~550 ms.

Nenhuma das duas sabe qual mão bateu. O app precisa de uma engine que funcione com qualquer uma, sem fingir que mede o que não mede e sem rebaixar o MIDI ao que o microfone consegue.

## Decisão

### Rudimento é dado
Um rudimento é um ciclo de notas numa grade, sem nada sobre peça: qualquer pad conta, e tocar na caixa, no tom ou nos dois é escolha de quem toca. A mesma estrutura alimenta as letras grandes da tela de praticar, o som do rudimento, a análise e, no futuro, a partitura.

| Campo | O que é |
|---|---|
| `n`, `nome`, `familia` | Número na lista dos 40 da PAS, nome em inglês e família (Rulos, Diddles, Flams, Drags), que escolhe o emblema |
| `grade` | Subdivisões por tempo: 4 = semicolcheia, 8 = fusa, 3 = tercina de colcheia, 6 = tercina de semicolcheia, 9 = tercina de semicolcheia dentro de um grupo de três colcheias |
| `tempos` | Tamanho do ciclo em tempos |
| `notas[].pos` | Posição na grade (0 a `grade × tempos − 1`) |
| `notas[].mao` | `R` ou `L` |
| `notas[].acento` | Opcional: a nota é acentuada |
| `notas[].enfeite` | Opcional: notas de enfeite antes da principal, com `mao` e `n` (1 = flam, 2 = drag) |
| `notas[].rufo` | Opcional, para o rufo fechado: conta a continuidade, não o número de batidas |

- **Pausa não tem campo:** é a posição da grade sem nota (a tela desenha a casa tracejada).
- **Enfeite não tem posição:** vem logo antes da principal, e essa distância é o que se mede.
- Os 40 ficam **uma vez**, em `backend/app/domain/rudiments.py` (constante de domínio, CLAUDE.md), com um teste por rudimento (#290). O front recebe pela API.
- **Ritmo, mãos e acentos pela folha oficial da PAS** (International Drum Rudiments, 1984), decidido em 18/12 (#290). O ciclo é o que a folha escreve na linha do rudimento, e cada batida ocupa uma casa, inclusive as dos rulos; uma nota longa deixa as casas seguintes vazias.
  - **Rulos em fusas**, como na folha: o Five Stroke Roll cabe num tempo (quatro fusas e o acento na colcheia de cima) e a outra metade troca a mão.
  - **Grupos de três em tercina:** o que a folha agrupa em três colcheias ou seis semicolcheias, sem compasso (Double Paradiddle, Paradiddle-diddle, Flam Accent, Flam Paradiddle-diddle, Flam Drag, Double Drag Tap, Drag Paradiddle #1, Double Ratamacue), fica com o clique no começo de cada grupo, como num 6/8.
  - **Acentos só onde a folha tem:** Flam, Single Stroke Four e Single Stroke Seven ficam sem acento. O Multiple Bounce Roll, que a folha escreve como uma mínima em buzz, é rufo alternado em semicolcheias por dois tempos.
- Ritmos e viradas, quando vierem, usam o mesmo formato com um campo `peca` opcional na nota; os rudimentos não usam.

Exemplo, Single Paradiddle (nº 16):
```json
{"n": 16, "nome": "Single Paradiddle", "familia": "Diddles", "grade": 4, "tempos": 2,
 "notas": [{"pos":0,"mao":"R","acento":true},{"pos":1,"mao":"L"},{"pos":2,"mao":"R"},{"pos":3,"mao":"R"},
           {"pos":4,"mao":"L","acento":true},{"pos":5,"mao":"R"},{"pos":6,"mao":"L"},{"pos":7,"mao":"L"}]}
```

### A tentativa
Uma tentativa é um rudimento, um BPM, uma entrada e uma duração, do primeiro tempo depois da contagem até o fim do último compasso. O celular cuida do tempo e da captura; a análise só começa quando a tentativa acaba (**resultado só no fim**).
1. **Antes:** escolhe-se o BPM. A entrada (MIDI ou microfone) e a duração vêm dos Ajustes; a duração pode valer só para esta tentativa.
2. **Contagem:** um compasso de clique, sempre ligada. A tela fica acesa (wake lock) do começo ao fim.
3. **Tocando:** a tela é estática. A engine calcula pelo relógio do áudio o compasso, o tempo e a nota da vez, que só acendem; nada disso depende das batidas.
4. **Som do rudimento:** o app toca a sequência junto com o clique, gerada do mesmo dado. O acento tem som próprio; o enfeite sai até 30 ms antes da principal (ou 22% do espaço da grade, o que for menor).
5. **Fim:** no último compasso, ou antes, em "Parar e ver". A interrompida leva os compassos tocados e o total previsto; com menos de 8 notas, não há resultado.

- **Duração** em compassos ou minutos, sempre fechando no compasso. **Padrão: 4 compassos.** Em minutos, `compassos = ⌈minutos × BPM ÷ 4⌉` (4/4). O ciclo do rudimento se repete até o fim do último compasso, mesmo que não feche junto com ele.
- **O que vai para o PC ao fim:** o rudimento, o BPM, a entrada, a duração pedida e a tocada, o instante do primeiro tempo, a latência da calibração e as batidas brutas. O PC devolve o resultado pronto para a tela.

### Relógio e player
- **Um relógio só, o do `AudioContext`.** O clique e o som do rudimento ficam numa agenda única, agendada no relógio do contexto com antecedência, como o clique da 0034 (nada a 60 fps no React; `requestAnimationFrame` para com a tela apagada, então o motor usa timers e o wake lock).
- O motor da tentativa fica em `frontend/src/practice/`, **fora do React**, como o `AudioEngine`.
- **A Prática tem o próprio `AudioContext`, aberto só durante a tentativa** (da contagem ao fim) e fechado em seguida. Ao começar uma tentativa, **a música do player global pausa**: o clique e o som do rudimento precisam ser ouvidos sozinhos, e o microfone ouviria a música. A regra da 0017 passa a ser "**nunca dois `AudioContext` tocando ao mesmo tempo**": o do player pode continuar aberto, pausado, com a barrinha. Se a barrinha some na tela de tocar (como no protótipo de navegação), a #293 decide com a tela.

### Batida e portas de entrada
Uma batida tem o instante obrigatório e o resto opcional; **campo que a porta não mede fica ausente, nunca zero**. Toda porta converte o instante para o relógio do `AudioContext` e desconta a latência medida na calibração.

```ts
type Batida = {
  t: number;                 // ms, no relógio do AudioContext
  forca?: number;            // 0–1: velocity/127 no MIDI, volume relativo no microfone
  peca?: string;             // 'caixa', 'tom1'… (só MIDI)
  zona?: 'pele' | 'aro';     // só MIDI
  origem: 'midi' | 'microfone';
};

interface PortaDeEntrada {
  id: 'midi' | 'microfone';
  mede: { tempo: 'medido'; acento: 'medido' | 'estimado'; ondeBateu: boolean; mao: false };
  calibrar(agenda: AgendaDeSom): Promise<Latencia>;
  iniciar(relogio: AudioContext, agenda: AgendaDeSom): Promise<void>;
  parar(): void;
  aoBater(cb: (b: Batida) => void): void;
}
```

- **Cada porta declara o que mede** (`mede`), e o comparativo dos Ajustes lê essa declaração em vez de ter o texto fixo. Uma porta nova aparece no comparativo sozinha.

| | MIDI (TD-07KV por Bluetooth) | Microfone (pad) |
|---|---|---|
| Tempo | Medido | Medido |
| Acento | Medido pela força (velocity) | Estimado pelo volume (≈) |
| Onde bateu | Medido pelo pad (caixa, aro, tons) | Não medido |
| Mão | Não medido | Não medido |

- **A análise avalia só o que veio** e mostra "não medido" no resto. O MIDI nunca é rebaixado ao nível do microfone.
- **A porta recebe a agenda** de tudo o que o app toca, porque o microfone ouve o clique e o som do rudimento e precisa descartá-los. Esse filtro fica dentro da porta do microfone.
- O pedal do chimbal (CC 4 da TD-07) não é batida e fica de fora nesta versão.
- As portas ficam em `frontend/src/practice/ports/` (MIDI na #294, microfone na #298).

### Análise no PC
A análise roda no **backend, ao fim da tentativa**, em funções puras (`backend/app/domain/practice/`) chamadas por `services/practice.py`, testáveis com batidas sintéticas.
- **Grade esperada** para a repetição `r` do ciclo, com `t0` o primeiro tempo depois da contagem: `t_esp = t0 + (r · tempos + pos / grade) · 60000 / BPM`.
- **Alinhamento:** cada nota esperada fica com no máximo uma batida, na ordem, dentro de meio espaço da grade para cada lado; a atribuição é resolvida por programação dinâmica. Nota sem batida é falta e conta como fora do tempo; batida sem nota é extra.
- **Enfeite:** a engine procura outra batida de 5 a 60 ms antes da principal. O tempo que conta é sempre o da principal; o enfeite entra como distância e fica fora da porcentagem no tempo.
- **Quatro níveis**, do mais fino ao veredito:

| Nível | O que sai | Quem usa |
|---|---|---|
| Nota | Compasso, posição no ciclo, mão pela sequência, desvio em ms (ou falta), força, acento pedido e se saiu forte, onde bateu, distância do enfeite | Aba Notas, ao tocar na casa de um compasso |
| Posição no ciclo | Desvio médio, quantas escaparam e força média de cada nota da sequência ("a 4ª, o L") | Aba Mãos; aba Notas do histórico |
| Compasso | % no tempo, se o tempo passou, se a força passou | Casas numeradas; aba Dinâmica |
| Tentativa | % no tempo, tendência (mediana), firmeza (±ms), aceleração (fim contra começo, em quartos), R contra L, acentos certos, fortes fora do lugar, contraste forte/fraco, enfeite médio, limpa ou não | Veredito, aba Tempo, histórico, Seu treino |

- **Mãos pela sequência:** as análises por mão usam a mão que o rudimento pede. A mão real fica "não medido", e a aba Mãos parte do princípio de que a sequência foi seguida.
- **Fatos, não frases:** a análise devolve fatos com código e números (os selos das abas e o motivo de não ficar limpa). As frases em português são montadas no front (`strings.ts`).

### Critérios (decisões do épico #288, confirmadas em 18/12)
- **Tentativa limpa** (provisório; a parte da força mudou no adendo da #359): pelo menos **90% das notas principais a até 25 ms** do clique, **todos os acentos fortes** e **nenhuma nota forte fora do lugar**. Enfeites ficam fora da porcentagem. Sem força medida, só o tempo decide, e a tela avisa.
- **Forte ou fraca** (no MIDI, mudou no adendo da #359) por **limiar fixo de 0,66** na escala de 0 a 1 (84 de 127) para começar, ajustado depois com dados reais. Pelo microfone a força é estimada, e o acento aparece com ≈.
- **BPM limpo** = o maior BPM entre as tentativas limpas do rudimento.
- **Degrau de +4 BPM fixo** ("Subir 4", "Praticar a limpo + 4"); "Devagar" a 85% do BPM limpo.
- **Ganho no mês** (Seu treino): para cada rudimento, o BPM limpo de hoje menos o maior BPM limpo de antes dos últimos 30 dias (ou a primeira limpa dentro deles); a tela soma os ganhos positivos.
- **Tempo tocando** = soma da duração tocada das tentativas, não o tempo com o app aberto.
- Essas definições ficam **uma vez no backend**, iguais em todas as telas.

### Guardar e recalcular
- Tabela **`practice_attempts`** no SQLite (migration Alembic): rudimento, BPM, entrada, duração pedida e tocada, data (com timezone), latência, **batidas brutas em JSON**, resultado e **versão da análise**.
- Se o critério de limpa mudar, as batidas guardadas permitem recalcular o histórico inteiro, e o BPM limpo acompanha. O comando de recálculo pode vir depois; o dado já fica pronto para ele.
- **Agregados calculados na hora**, a partir das tentativas: o volume é de uma pessoa só e cabe em consulta direta. Nada de tabela de agregados.

### API
Rotas finas, em inglês, como as atuais, com os tipos do front gerados pelo `gen:api`:
- `GET /api/practice/rudiments`: os 40, com BPM limpo, primeira limpa e última tentativa de cada um.
- `POST /api/practice/attempts`: recebe a tentativa e devolve o resultado.
- `GET /api/practice/attempts?rudiment=N`: o histórico de um rudimento, ou de todos, por dia.
- `GET /api/practice/attempts/{id}`: uma tentativa com o resultado completo.
- `GET /api/practice/summary`: os números do Seu treino.

Descartado:

- **Análise no celular (TypeScript):** o resultado sairia sem ida ao PC, mas a lógica ficaria no front, longe do banco que guarda e recalcula o histórico, e um futuro MCP do professor teria que reimplementá-la. Com a análise no PC há uma implementação só. Como o resultado só aparece no fim, a ida ao PC não atrasa nada que se veja tocando.
- **Análise ao vivo, durante a tentativa:** desvia o olho do instrumento e obriga a calcular a 60 fps. O protótipo trocou isso pelo resultado no fim e pela tela de tocar estática.
- **Um denominador comum entre MIDI e microfone:** a análise mediria só o tempo para as duas. Rebaixaria o MIDI, que mede força e peça.
- **Inferir a mão real pelas peças** (uma mão na caixa, a outra no tom), como na versão anterior: só funciona quando as batidas vêm de duas peças e encaixam no sticking em pelo menos 90% das notas. O app nunca pede peças certas, então o caso é raro. Fica para depois.
- **Rudimento com peça na nota:** prenderia o exercício a uma bateria. A peça fica opcional, para ritmos e viradas.
- **Guardar só o resultado:** impediria recalcular quando o critério mudar, e o critério ainda é provisório.
- **Tabelas de agregados** (BPM limpo por rudimento, ganho por mês): mais um lugar para ficar fora de sincronia com as tentativas, sem ganho de velocidade com o volume de uma pessoa.

## Consequências
- **A Prática precisa do PC ligado**, como o resto do Stemma: a análise, as tentativas e o histórico estão nele.
- A engine é dividida em issues que dependem dela: #290 (os 40 como dado), #293 (tocar), #294 (MIDI), #295 (análise e tentativas), #296 (resultado), #297 (histórico e Seu treino), #298 (microfone).
- Perguntas técnicas que ficam para o desenvolvimento, sem travar o começo: se a TD-07 manda as duas notas de um flam chapado (#294); se o microfone separa um enfeite a 15–30 ms e se a força estimada separa forte de fraco (#298); se o filtro do microfone dá conta do som do rudimento junto com o clique (#298); quanto o atraso do Bluetooth MIDI varia (#294).
- Ficam fora desta versão: o MCP para o Claude atuar como professor (leria as mesmas métricas pela API), sessões guiadas, nuvem e o conteúdo da aba Partituras.

## Adendo (2026-12-19, #292): a lista e a tela de praticar

- **Rotas:** a lista é `/pratica` (busca e filtro na URL, `?q=` e `?f=`) e praticar um rudimento é `/pratica/:n`, com o andamento na URL (`?bpm=84`, trocado com `replace`; o Continuar abre direto no BPM dele) e os Ajustes como gaveta em `?ajustes=1` (o back fecha).
- **Preferências neste aparelho** (`localStorage`, chave `stemma.practice`): a entrada, o clique e a duração padrão. A bateria MIDI e o microfone são do celular, então a escolha fica com o aparelho, como o tema. A duração "só nesta" vive na tela e volta ao padrão ao trocar de rudimento.
- **A duração aparece em dois lugares**, que mexem no mesmo valor: no visor da tela de praticar (o protótipo aprovado) e nos Ajustes (a #292). Os atalhos em compassos são 4, 8 e 16, para o padrão de 4 estar entre eles; em minutos, 1, 2 e 5.
- **A declaração `mede`** fica, até as portas existirem, numa constante única em `frontend/src/practice/ports/mede.ts`, com o tipo desta ADR; o comparativo dos Ajustes e a linha da entrada leem dela.
- **A sequência cabe na tela:** a folha mostra até 3 linhas e, numa tela mais baixa (ou com a barrinha de música), as que couberem sem rolar.
- **Até a #295 e a #297**, nenhum rudimento tem tentativa: as linhas dizem "nunca tocado", o Continuar não aparece e o Seu treino mostra os números zerados.

## Adendo (2026-12-19, #293): tocar a tentativa

- **A folha sobe**, como no [protótipo](https://claude.ai/artifact/R1PwW9gst5penk7xRNyYvL): a linha da vez fica no alto e, quando termina, as linhas e a retícula sobem uma (`--dur-row`). O resto do Tocando é parado: o compasso, o tempo e a nota da vez só acendem. Isso corrige "a tela é estática" do passo 3 de "A tentativa". Regra do Arthur (19/12): quando a issue e o protótipo divergirem, vale o protótipo.
- **O motor** é o `AttemptEngine` (`frontend/src/practice/`), com a agenda em funções puras em `schedule.ts`. Os sons são agendados 200 ms à frente por timers, e a tela é avisada a cada casa da grade; a folha acende a nota da vez direto no DOM, e o React só renderiza quando muda a linha, o tempo ou o compasso.
- **A contagem só soa com o Clique ligado** (protótipo); desligado, a faixa conta 1 2 3 4 em silêncio. Desligar o Clique no meio corta os cliques já agendados. O som do rudimento fica sempre ligado.
- **A agenda única** (`AgendaDeSom`) guarda só o que foi agendado de fato, em ms no relógio do contexto: um clique cortado sai dela.
- **As 8 notas** do mínimo são as notas principais da grade que passaram até o fim (as batidas só chegam com as portas, #294 e #298). "Compassos tocados" são os começados: parar no meio do 2º conta 2.
- **A `Tentativa`** leva o rudimento, o BPM, a entrada, os compassos pedidos (a duração em minutos já fechada no compasso) e os tocados, os ms tocados, o instante do primeiro tempo e as batidas; a latência entra com as portas. Até a tela de resultado (#296), o fim mostra uma linha com os compassos tocados.
- **A barrinha** da música continua na tela de tocar, com a música pausada ao começar; a altura da página já desconta a barrinha.

## Adendo (2026-12-19, #294): a porta MIDI

- **Dois caminhos até a bateria.** A porta (`frontend/src/practice/ports/midi.ts`) pede o Web MIDI ao abrir a tela de praticar com a entrada MIDI e ouve as entradas que aparecerem. Como o Chrome do Android só entrega a bateria Bluetooth ao Web MIDI depois que algum app abre a conexão, a porta também **conecta direto pelo Bluetooth da página** (Web Bluetooth no serviço BLE MIDI, como na página de teste da #276), pelo botão "Conectar pelo Bluetooth" nos Ajustes. Com a conexão direta ativa, as notas do MIDI do sistema são ignoradas, para nada entrar em dobro.
- **Relógio.** O instante da nota (relógio de `performance.now()`) vira o do `AudioContext` da tentativa pelos pares de `getOutputTimestamp()`, guardados a cada 200 ms (sem ele, pela latência de saída que o contexto declara). Assim a batida fica no relógio do som que se ouvia quando ela chegou; o resto do atraso (Bluetooth, módulo) é o que a calibração mede. No pacote BLE, cada nota volta no tempo pelo relógio de 13 bits do próprio pacote, então as duas notas de um flam num mesmo pacote não chegam juntas.
- **Mapa de notas da TD-07** (padrão de fábrica) em `ports/td07.ts`: caixa e tons com zona (`pele`, `aro`; o cross stick conta como aro da caixa), bumbo e pratos sem zona. A nota 44 (pedal do chimbal fechando) fica de fora junto com o CC 4: o pé apoiado não pode virar batida extra. Nota fora do mapa vira batida sem peça.
- **Calibração nos Ajustes**, na seção "Bateria" (o protótipo não desenha a calibração; ficou ao lado da entrada, que é o que os Ajustes têm): 4 cliques de contagem e 12 medidos a 80 BPM num `AudioContext` próprio, aberto só enquanto mede, com a música do player pausada. Cada clique casa com a batida mais perto dentro de meio intervalo; com pelo menos 8 de 12, a latência é a **mediana** dos atrasos e a variação, o desvio padrão (acima de 25 ms a tela sugere medir de novo). Fica **neste aparelho** (`stemma.practice`, com a data), como a entrada, e a porta desconta da batida. A `Tentativa` leva a latência descontada.
- **Estado da conexão na tela de praticar:** com a bateria conectada, a linha da entrada diz "MIDI · {nome}", como no protótipo; sem ela, a segunda linha diz o porquê (este navegador não tem MIDI, MIDI bloqueado, nenhuma bateria conectada). Tocar continua liberado sem bateria (o clique serve para estudar), e a linha da entrada avisa que nada é medido. Nos Ajustes, o estado por extenso e o passo da TD-07 (Bluetooth, BT MIDI, ON; não parear no Android).
- **Contrato:** `aoBater` devolve a função que para de ouvir; `calibrar(agenda)` mede com as batidas desde o `iniciar`, comparadas com os cliques da agenda, e rejeita com `ErroCalibracao` (quantas casaram) quando são poucas. O `AttemptEngine` liga a porta da entrada no começo da tentativa e para no fim. A declaração `mede` do MIDI passou para a porta (`MEDE_MIDI`); a do microfone continua em `mede.ts` até a #298.


## Adendo (2026-12-19, #295): a análise e as tentativas guardadas

- **Onde fica:** `backend/app/domain/practice/` (`grid.py` a grade esperada, `align.py` o alinhamento, `analysis.py` os quatro níveis e os fatos, `constants.py` os critérios e os limiares dos selos), chamado por `services/practice.py`. As rotas e o envelope da tentativa são em inglês, como o resto da API; o resultado sai em português, como o dado dos rudimentos.
- **Alinhamento:** a programação dinâmica guarda a última batida usada e escolhe, nesta ordem, o máximo de notas com batida, o máximo de enfeites achados e o menor desvio somado. Assim a principal de um flam nunca fica com a batida do enfeite, mesmo quando o enfeite está mais perto do clique. O enfeite são as batidas logo antes da principal, até 60 ms; abaixo de 5 ms as duas caíram juntas (**chapado**: enfeite achado, com a distância e a marca); acima de 60 ms a batida vira extra e o enfeite fica sem achar. A contagem e o que chega depois do fim não contam.
- **Rufo fechado:** os rebotes dentro da janela da nota não são batidas a mais.
- **Falta** conta como fora do tempo e, num acento, como acento que não saiu forte.
- **Porcentagem arredondada** antes de comparar com os 90%, como no protótipo (89,6% fica limpa).
- **Tendência:** saem a média (o "Em média" do protótipo) e a mediana (o que esta ADR dizia); os selos e o motivo usam a média, como o protótipo.
- **Selos e motivo** com os limiares do protótipo: Tempo é "no clique" até 5 ms de média e "firme" até ±10 ms, e o fim mudou com 8 ms ou mais entre o primeiro e o último quarto; a nota que mais escapa (entre as que bateram 2 vezes ou mais) passa de 8 ms; o motivo diz, nessa ordem, aceleração de 8 ms, tendência de 8 ms, a nota de 9 ms ou a variação, e depois os acentos fracos ou, sem eles, as fortes fora do lugar. O protótipo não simula faltas: quando as faltas são a maior parte do que ficou fora do tempo, o porquê é a falta (`missed`).
- **Rudimento sem acento tocado forte** tem fortes fora do lugar e não fica limpo, como no protótipo (forte a partir de 0,66 em qualquer nota sem acento).
- **A posição da nota** sai como a ordem da nota principal no ciclo (`indice`) e a casa na grade (`pos`). O protótipo conta o enfeite no ordinal ("a 7ª" num ciclo com enfeites); a tela de resultado (#296) monta o ordinal com o dado do rudimento.
- **Guardar:** a tabela tem o veredito repetido em `clean`, para o BPM limpo sair de uma consulta direta; o resto do resultado fica no JSON, com `analysis_version` 1. O `POST` devolve também o BPM limpo de antes e se a tentativa o superou ("BPM limpo novo"). A comparação com a tentativa anterior no mesmo BPM, que o protótipo calcula mas não mostra, fica para quando uma tela pedir.
- **Recusadas, sem guardar nada:** menos de 8 notas (`practice_attempt_too_short`) e nenhuma batida (`practice_attempt_no_hits`, a bateria não estava conectada). O front nem manda uma tentativa sem batida.
- **No front,** a tentativa vai ao PC no fim e, até a tela de resultado (#296), a linha do fim diz se foi guardada. A lista e a tela de praticar leem o treino de cada rudimento da `GET /api/practice/rudiments`, que é invalidada a cada tentativa guardada.

## Adendo (2026-12-19, #296): a tela de resultado

- **Rota:** o resultado é `/pratica/:n/tentativas/:id` (`GET /api/practice/attempts/{id}`), com a aba aberta na URL (`?aba=tempo|maos|dinamica|notas`, trocada com `replace`). Guardada a tentativa, a tela de praticar empilha o resultado com o que o `POST` devolveu (sem ir ao PC de novo); o back volta para ela. "Tocar de novo" e "Subir para N"/"Descer para N" (±4, o degrau) **voltam no histórico** e deixam o andamento pedido para a tela de praticar trocar o `?bpm=` (`pendingBpm.ts`), para a tela de praticar não ficar duas vezes. Aberta pelo histórico (`state.from = 'historico'`, #297), o pé é "Praticar a N BPM" (limpo + 4, ou o andamento da tentativa sem limpa). Curta demais, sem batida ou com erro ao guardar, não há resultado: a linha embaixo do cartão continua dizendo o porquê.
- **Rótulos vêm do PC.** Para a tela não repetir limiares, a análise ganhou códigos para cada rótulo das abas (mesma versão da análise, campos com padrão): `tempo.lado` (no clique até 5 ms), `tempo.firmeza` (firme até ±10, ainda solto até ±15, espalhado), `tempo.fim` (8 ms), `maos.lados` (iguais com menos de 6 ms), `maos.niveis` por nota (solta acima de 8, escapa acima de 15), `dinamica.fracas` (desvio padrão das fracas até 8 e 14 de 127), e por posição `forca_dp` e `fortes`. A tentativa leva o critério com que foi julgada (`criterio_pct`, `criterio_ms`, `limiar_forte`), que a tela mostra ("precisa 90%", a faixa de ±25 ms, a linha do forte).
- **Frases no front** (`strings.practice.result`, montadas em `features/practice/result.ts`). O ordinal conta os enfeites com o dado do rudimento ("a 5ª" no Flam Tap é o primeiro L). Microfone põe "≈" no acento; sem força, acentos e Dinâmica dizem "não medido" e só o tempo decide. Rudimento sem acento tocado forte mostra o critério "fortes, N a mais".
- **A folha das análises** é a da tela de praticar em casas de até 34 px, numa página de até 2 linhas. O protótipo desenha um compasso de semicolcheias; nas grades cheias (sextina, fusa, 9 por tempo) um compasso não cabe em 2 linhas legíveis, então a página tem 2 tempos e botões "t. 1–2", "t. 3–4" trocam a página (em Mãos e Dinâmica, num ciclo maior que a página; em Notas, dentro do compasso). Em Mãos a folha não reserva a faixa de força vazia de cima (o protótipo reservava para a transição entre abas, que ficou num fade).
- **Sem rolar:** a aba aperta em degraus até caber na altura que sobra (`data-density`): a folha encolhe, as legendas saem, a folha fica com uma linha por página e, por último, os números de apoio da Dinâmica saem. Em 360×740 o cartão e o pé também ficam mais justos. O e2e mede as quatro abas sem rolagem em 390×844, 360×740 e 412×915 para o Paradiddle, o Seventeen Stroke Roll, o Flam e o Double Ratamacue, limpa e não limpa.
- **Fica para a #297:** o link "Histórico" do topo, que o protótipo põe no resultado.

## Adendo (2026-12-19, #297): o histórico e o Seu treino

- **Rotas:** o histórico de um rudimento é `/pratica/:n/historico` (a aba em `?aba=`, como no resultado) e o Seu treino é `/pratica/treino`. "Histórico" fica no topo da tela de praticar e do resultado (protótipo). Do resultado aberto pela tentativa que acabou, o histórico **toma o lugar** do resultado (`replace`), e o ‹ dele volta para a tela de praticar, como no protótipo. O resultado aberto pelo histórico ou pelo Seu treino tem o pé "Praticar a N BPM" e o ‹ volta para lá ("Voltar ao seu treino"). Os rudimentos do Seu treino abrem o histórico.
- **API:** `GET /api/practice/attempts?rudiment=N` devolve as tentativas da mais nova à mais antiga, com o que as linhas e os gráficos usam (BPM, entrada, % no tempo, firmeza, média de cada mão, acentos, limpa, **BPM limpo novo**), e o histórico do rudimento: tentativas, limpas, tempo tocando, primeira tentativa, BPM limpo, primeira limpa e as **tendências**. Sem `rudiment`, as de todos, sem histórico (as últimas tentativas do Seu treino). `GET /api/practice/summary?tz_offset=-180` devolve os números do Seu treino. Os números de cada tentativa saem do JSON do resultado pelo próprio SQLite (`json_extract`), sem carregar as notas de todas.
- **O dia é o do aparelho:** o celular manda a diferença do fuso dele para o UTC (`tz_offset`, em minutos), e o PC conta o mapa, a semana e o mês nesse dia. Usar o nome do fuso pediria o pacote `tzdata` no Windows; a diferença de hoje basta para uma pessoa só (o horário de verão, onde houver, pode trocar o dia de uma tentativa perto da meia-noite).
- **Definições, todas em `app/domain/practice/history.py`:** BPM limpo novo = limpa e acima do maior BPM limpo até ali (a primeira limpa conta); o mapa são as 7 semanas de segunda a domingo terminando na semana de hoje; o mês são os últimos 30 dias, do dia de hoje menos 30 até hoje; ganho no mês e tempo tocando como em "Critérios". As **tendências** com os limiares do protótipo: Tempo compara a firmeza média das 3 primeiras com a das 3 últimas (mudança de até 1 ms é "igual"; com menos de 4 tentativas, diz só se as últimas estão firmes, até ±10 ms); Mãos, a diferença média entre as mãos (iguais com menos de 6 ms; "se igualando" quando caiu mais de 1 ms; senão, "esquerda N ms fora"); Dinâmica, nas 3 últimas com força medida, em quantas faltou acento ou saiu forte a mais (sem força, "não medido"); Notas, a média do desvio de cada nota nas últimas 5, com o nível da aba Mãos, quantas vezes passou de 9 ms e a nota que mais escapa (a partir de 8 ms). As frases ficam no front, como no resultado.
- **Se afastam do protótipo:** a frase da aba Notas diz "a 4ª nota, o R" sem o "(R, o segundo R do RR)" do protótipo, como o motivo do resultado (#296). Na Dinâmica, sem força medida nas últimas, o selo é "não medido" (o protótipo não tem esse caso).
- **O painel da lista** lê o mesmo resumo: o mapa, o ganho no mês e o tempo tocando vêm do PC (antes zerados), e o dia de hoje é o que o PC devolve. O Continuar continua vindo da última tentativa de cada rudimento (`GET /api/practice/rudiments`), a mesma tabela.


## Adendo (2026-12-19, #298): a porta do microfone

- **Onde fica:** a porta em `frontend/src/practice/ports/mic.ts`, o detector em `micDetector.ts` e os filtros em `micDsp.ts`, todos com o mesmo contrato da MIDI (`MEDE_MICROFONE`: tempo medido, acento estimado, onde bateu e mão não medidos). O microfone grava num `AudioWorklet` do contexto da tentativa, no mesmo relógio do clique, sem eco, ganho automático nem redução de ruído do celular.
- **Permissão só com a entrada no microfone:** o microfone é pedido ao abrir a tela de praticar com a entrada no microfone (ou ao trocar para ela nos Ajustes) e desligado ao sair da tela ou voltar para o MIDI.
- **Detecção** (da página de teste da #281; a v4 ficou fora do repo e a lógica veio da versão do histórico): faixa das batidas de 40 a 700 Hz (passa-baixa Butterworth de 8ª ordem), energia em dB por milissegundo numa janela de 2 ms, piso de ruído pela mediana do trecho antes do primeiro som do app (mais 5 dB), batida no pico 12 dB acima do piso, maior a 4 ms para cada lado e 6 dB acima do vale, com o início achado voltando do pico até 25% dele. O teste usava o clique a 4 kHz e cortava em 2 kHz; o clique do app é de 1100 e 1650 Hz e o som do rudimento fica em torno de 1800 e 2600 Hz, por isso o corte mais baixo.
- **Enfeite:** duas batidas só viram uma abaixo de 6 ms (o teste usava 40 ms, que engoliria a principal do flam). Depois de uma batida, outra só vale se passar do "rabo" dela (o nível caindo 0,5 dB por ms, mais 3 dB, por 60 ms). No áudio sintético, o detector separa o enfeite a 15, 20 e 30 ms e os dois do drag, então o enfeite fica **medido**; a conferir no pad.
- **Atraso:** medido em cada tentativa nos cliques da contagem, por consenso (cada par clique e ataque ouvido propõe um atraso e fica o que casa com mais cliques; funciona com a contagem mais rápida que o atraso, ~550 ms no celular). Com o Clique desligado, vale o da calibração. O atraso do próprio filtro é descontado.
- **Filtro do que o app toca:** a calibração mede, quadro a quadro de 10 ms antes a 80 ms depois de o som chegar ao microfone, quanto cada som do app (os dois cliques, toque, acento e enfeite) aparece na faixa das batidas, relativo ao clique ouvido. Na tentativa, o perfil acompanha o volume pelo clique ouvido na contagem; a energia prevista dos sons da agenda (somados, mais 2 dB) sai da energia ouvida antes de procurar as batidas, e o que sobra precisa passar do próprio som: uma batida em cima do clique ou do som do rudimento só vale se for mais forte que ele.
- **Calibração nos Ajustes**, na seção "Microfone" (o protótipo não desenha a calibração; ficou como a da bateria): a 80 BPM, 8 tempos em silêncio com o clique e, no contratempo, acento, toque e enfeite em rodízio (o atraso e o perfil), depois 8 cliques para bater junto como uma nota normal (o volume do toque; precisa ouvir 5 de 8). Fica **neste aparelho** (`stemma.practice`, chave `mic`, e o atraso também em `latency.microfone`). **Sem calibrar, a porta não mede**, porque ouviria o próprio som do rudimento como batida: a linha da entrada diz "calibre o microfone nos Ajustes" e, tocando, "sem o microfone calibrado, nada é medido".
- **Força estimada:** o pico da batida em dB relativo ao toque da calibração, `0,47 + 0,04 × (dB − toque)`: o toque vale 0,47 (60 de 127) e 5 dB acima dele já passa do forte (0,66). O resultado mostra ≈, como na #296.
- **O fim espera o microfone:** como o som chega ao microfone com atraso, a porta ganhou `drenar(fimMs)`, que espera as últimas batidas (até 2,5 s). Enquanto isso o motor fica na fase `finishing`: a tela continua no Tocando, a linha da entrada diz "ouvindo as últimas batidas…" e o Parar e ver fica desligado; só então a `Tentativa` é montada e vai ao PC. Tocar de novo nesse meio tempo descarta a espera. O MIDI não drena e segue como antes.
- **A calibração aceita o plano da porta** (`planoDeCalibracao`): a MIDI usa o padrão da #294 (contagem e 12 cliques) e o microfone, o seu.

## Adendo (2026-12-19, teste no celular): a tela no tempo do som e o rudimento no preparo

- **A tela acende pelo som que sai, não pelo agendado.** O `currentTime` do contexto é quando o som é entregue ao sistema; no celular ele sai do alto-falante 100 ms ou mais depois, e a folha acendia uma nota antes do som. Quem tocava pela folha tocava adiantado, e a análise (que compara com o som) dava tempo baixo. Agora o motor da tentativa e a calibração andam por `instanteOuvido` (`ports/clock.ts`): o par de `getOutputTimestamp` (o mesmo relógio em que a porta MIDI põe as batidas) ou, sem ele, `currentTime − outputLatency − baseLatency`, limitado a 1 s e sem voltar para trás. O agendamento dos sons e a conversão das batidas não mudam. Foi escolhido o atraso que o navegador informa, sem ajuste manual nos Ajustes (que no protótipo só têm a entrada); se no aparelho ainda sobrar diferença, o ajuste manual entra depois.
- **O fim da tentativa e o da calibração** também esperam o último som sair.
- **O compasso da contagem toca o rudimento** (pedido do Arthur, para entrar no ritmo): o ciclo corre para trás a partir do primeiro tempo e emenda no primeiro compasso (`countInNotes`), com o Clique ligado ou não. Esses sons entram na agenda marcados como `preparo`; não contam nota e as batidas do preparo ficam fora da análise (a janela dela já começava no primeiro tempo).
- **O microfone e o preparo:** a contagem continua sendo os cliques antes do primeiro som do rudimento que não é do preparo; o piso de ruído deixa de fora os trechos dos sons do preparo (e de quem toca junto com eles). No consenso do atraso, o enfeite do preparo antes do clique casava tão bem quanto o clique, uns ms antes: no empate de cliques casados ficam só os atrasos de volume perto do mais alto (até 6 dB abaixo), e deles o menor.
- **Calibrar de novo** depois desta mudança: a contagem da calibração também acendia antes do som, e quem batia pelo número na tela media uma latência menor que a real.

## Adendo (2026-12-19, teste com a TD-07): o som saindo pelo Bluetooth

- **O que foi medido** (página de diagnóstico servida pelo PC do Arthur, com a TD-07 por Bluetooth MIDI e o fone ligado na bateria): o carimbo das batidas pela chegada do pacote Bluetooth está bom (~8 ms; o relógio de 13 bits da própria bateria não melhora, então a porta MIDI continua igual). O erro vinha do **som do celular indo por Bluetooth** até a bateria: 115 a 197 ms de atraso, uns 27 ms diferente de uma tentativa para outra e andando dentro da mesma tentativa (de ~70 a ~200 ms). O navegador declara 400 ms de saída no Bluetooth (296 no alto-falante) e não vê ~80 ms do atraso. No alto-falante, a Prática já dava 81% em ±25 ms (mediana −8 ms) e nada muda.
- **Saída do som detectada sozinha, com correção nos Ajustes da bateria** ("Alto-falante" ou "Bluetooth", neste aparelho, `stemma.practice.audioOutput`, padrão alto-falante): o Chrome do Android não diz por onde o som sai, e a única pista é o atraso de saída que o contexto declara (`outputLatency`). A calibração da bateria fica guardada por saída, com esse número (`midiOutputs`). No último tempo da contagem, a tentativa fica com a saída de agora enquanto o número estiver a menos de 30 ms do da calibração dela; perto do da outra, troca; com as duas calibradas e longe das duas, fica a mais perto; longe da de agora e sem a outra calibrada, é a outra (`practice/output.ts`). Ao trocar, a porta passa a descontar a latência da calibração daquela saída, e ao fim a saída detectada vira a de agora (a linha da entrada mostra "som no alto-falante" ou "som pelo Bluetooth"). A escolha manual nos Ajustes troca a saída e a calibração usada; se a detecção errar sempre (um fone com fio, por exemplo), escolher e calibrar de novo nessa saída resolve. Vale para a entrada MIDI; a tentativa leva `audio_output` ao PC e a tabela `practice_attempts` guarda (migration `0021`; as de antes ficam `speaker`).
- **Com o Bluetooth, o PC mede em volta do atraso calculado pelas batidas** (`domain/practice/audio_delay.py`): cada nota esperada fica com a batida mais perto em meia casa (numa nota com enfeite, a batida seguida de outra a até 60 ms é o enfeite), e o atraso de cada batida é a mediana desses desvios num trecho de 2 compassos em volta dela (com menos de 4 no trecho, a da tentativa inteira), em duas passadas. As batidas centradas passam pelo alinhamento e pelos quatro níveis como sempre, com o mesmo critério (±25 ms, 90%). Com menos de 8 notas casadas, a tentativa fica como veio. O deslocamento além de meia casa ainda engana o casamento (rulos rápidos), e a calibração continua descontando a maior parte do atraso.
- **O que se perde com o Bluetooth:** o "adiantado ou atrasado no geral" (o lado, o selo `ahead`/`behind` e o motivo `ahead`/`behind` ficam de fora) e a corrida lenta, mais longa que 2 compassos. A aba Tempo troca o "Em média" por "Som pelo Bluetooth", com o atraso calculado (latência da calibração mais a mediana do trecho, `result.som`) e quanto ele andou; "Ficou no clique?" responde "regular" no lugar de "sim". Firmeza, mãos e notas continuam valendo (são relativos).
- **A folha acende com o atraso:** com o Bluetooth, o motor da tentativa tira do instante ouvido a latência da calibração e, a partir do 2º compasso, a mediana dos desvios das batidas nos últimos 2 compassos (precisa de 4), limitado a 0–600 ms. A vista nunca volta: quando o atraso cresce, ela espera.
- **Aviso de troca de saída:** a calibração guarda o atraso de saída que o navegador declarava (`latency.midi.saidaMs`) e cada tentativa, o maior que ele declarou (`lastOutputMs`). Com 30 ms ou mais de diferença, a linha da entrada diz "a saída do som mudou: calibre de novo" e os Ajustes repetem perto do Calibrar. Calibrar de novo limpa o aviso.
- **Números** (sequências sintéticas do `tests/test_practice_audio_delay.py`, paradiddle a 80 BPM em 8 compassos, mão variando ±10 ms, deriva 70 → 200 → 110 ms e deslocamento de até ±27 ms entre tentativas): 44,6% em ±25 ms pela calibração só e 97,8% com o atraso calculado (sem deriva nenhuma, a mesma mão dá 99,2%). Nas 25 tentativas guardadas do Arthur, só a mediana da tentativa inteira já levava de 35% para 66%.

## Adendo (2026-12-20, teste com a TD-07): encaixe pelos acentos

- **O problema:** num Single Paradiddle a 60 BPM (semicolcheias a 250 ms), o resultado deu "16 de 16 acentos saíram fracos", com os acentos sempre na nota seguinte e a 1ª nota sem batida. Quando as batidas chegam mais de meia casa (125 ms) depois do que a calibração previa, cada uma casa com a nota vizinha: com o som pelo Bluetooth, a mediana móvel trava nesse encaixe e o tempo sai bom, mas a força fica toda na nota errada. Acontece quando o atraso do som anda mais que meia casa desde a calibração, ou quando a calibração foi feita com o som em outra saída (escolhido "Alto-falante" e o som indo para a TD-07, por exemplo).
- **Encaixe pelos acentos** (`_encaixe` em `analysis.py`): com a força medida e um rudimento com acentos, se o contraste de força (média das notas acentuadas menos a das outras) sai ao contrário em 0,1 ou mais, a análise testa as batidas puxadas até 2 casas para cada lado e fica com o encaixe em que os toques fortes caem nas acentuadas, se o contraste subir 0,1 ou mais sem perder mais de 10% das notas casadas. Vale nas duas saídas; `result.som.casas` diz quantas casas (positivo = chegaram depois). Com o Bluetooth, o atraso mostrado inclui as casas. No alto-falante, a aba Tempo troca o valor do "Em média" por "1 nota depois · calibre de novo", porque um acento sempre na nota seguinte também cabe aqui. Sem acentos (Single Stroke Roll) ou sem força, não há como desempatar e o encaixe fica o de sempre.
- **A folha também:** com o Bluetooth, o atraso calculado no celular para a folha passa pelo mesmo desempate nas batidas dos últimos 2 compassos.

## Adendo (2026-12-22, #321): nomes em inglês

O código da Prática misturava português e inglês, enquanto o resto do app já era todo em inglês. A #321 passou para inglês todos os nomes do código (back, API, front e testes), **sem mudar comportamento**. A regra ficou no `CLAUDE.md`: código em inglês; textos da tela, comentários e documentação em português.

O texto acima, com os exemplos, e os adendos anteriores continuam com os nomes da época. Este glossário faz a ponte:

| No texto (português) | No código (inglês) |
|---|---|
| rudimento: `nome`, `familia`, `grade`, `tempos` | `Rudiment`: `name`, `family` (`Rolls`, `Diddles`, `Flams`, `Drags`), `grid`, `beats` |
| nota: `pos`, `mao`, `acento`, `enfeite`, `rufo` | `note`: `pos`, `hand`, `accent`, `grace`, `buzz` |
| casa (da grade), tempo, compasso, ciclo | `slot`, `beat`, `bar`, `cycle` |
| batida: `forca`, `peca`, `zona`, `origem` | `Hit`: `force`, `piece`, `zone` (`head`, `rim`), `source` |
| tentativa, resultado, veredito limpa, motivo | `attempt`, `result`, `clean`, `reason` |
| porta de entrada, o que ela mede (medido, estimado), onde bateu | `InputPort`, `measures` (`measured`, `estimated`), `where_hit` |
| entrada `microfone` | `microphone` |
| sons que já saíram (na bateria, `sent`; no alto-falante, `played`), preparo | `PlayedSounds`, `countIn` |
| nota esperada, alinhamento, encaixe | `ExpectedNote`, `align_hits`, `fit` |
| desvio, no tempo, falta | `deviation`, `in_time`, `missed` |
| firmeza, aceleração | `firmness`, `drift` |
| forte, fraca, fortes fora do lugar | `strong`, `soft`, `strong_misplaced` |
| atraso (do som), latência (da calibração), saída do som | `delay`, `latency`, `output` |
| abas Tempo, Mãos, Dinâmica, Notas | `timing`, `hands`, `dynamics`, `notes` |

- **O histórico guardado:** a migration `0022` troca as chaves e os códigos do JSON das tentativas (batidas e resultado) e o nome da entrada, sem recalcular nada: os números e a `analysis_version` ficam iguais. O mapa de nomes fica congelado dentro dela, e o downgrade faz o caminho de volta (o rollback de versão usa isso).
- **O aparelho:** as calibrações e os Ajustes da Prática no `localStorage` (`stemma.practice`) são lidos no formato antigo e regravados no novo (`features/practice/settingsLegacy.ts`). Não precisa calibrar de novo. Uma versão anterior do app não lê o formato novo: depois de um rollback, a calibração precisa ser refeita.
- **O app aberto durante a atualização:** o front antigo não entende as respostas novas da Prática. As telas dela dão erro até tocar em "Recarregar" no aviso de versão nova, que fica fora das telas e continua à vista; uma tentativa enviada pelo front antigo é recusada (422) e não é guardada.
- **Seguem em português:** as URLs (`/pratica/:n/historico`, `?aba=tempo`, `?f=Rulos`), os textos da tela, os comentários, os títulos dos testes e a documentação.

## Adendo (2026-12-22, #325): o que a ADR 0040 substitui

A [0040](0040-contratos-da-pratica.md) divide a "engine" em módulos com um papel cada, com a bateria tocando o clique e o rudimento por nota MIDI. O código muda nas issues #326 a #334 (épico [#335](https://github.com/Arthur-Luciani/stemma/issues/335)); até cada uma entrar, vale o que está escrito acima.

| Nesta ADR | Na 0040 |
|---|---|
| O som pelo Bluetooth e a saída detectada sozinha (adendo do teste com a TD-07, 19/12) | Saem. São duas saídas: a bateria por MIDI, ou o alto-falante com o pad e o microfone |
| O tempo medido em volta do atraso calculado pelas batidas (`audio_delay.py`) | Sai. O horário é corrigido antes da análise, no `ClockSync` |
| A folha com o atraso do Bluetooth e a mediana ao vivo | Sai. A folha acende pela agenda do som; no alto-falante, pelo que já saiu do aparelho, como no adendo do som que sai |
| O encaixe pelos acentos (adendo de 20/12) | Sai, na análise e na folha |
| O mapa de notas da TD-07 em `ports/td07.ts` (#294) | Vai para o perfil da bateria no PC (`DrumProfile`) |
| O celular monta a agenda da tentativa (#293) | O PC monta (`SequenceBuilder`) e o celular toca |
| "Um relógio só, o do `AudioContext`" | Só com o alto-falante. Com a bateria, `performance.now()` no envio e na chegada |
| A porta converte o instante e desconta a latência; o celular manda a batida pronta | O celular manda o bruto, guardado intacto, e o PC corrige |
| A calibração calculada no celular, batendo junto com o clique, uma por saída (#294 e adendo da TD-07) | Calculada no PC, batendo junto com o clique na bateria e entre os cliques no microfone, só ao trocar de celular ou de bateria |

Continuam valendo: o rudimento como dado, a tentativa (contagem, preparo, duração, resultado só no fim), o que cada entrada mede, o alinhamento e os quatro níveis da análise, os critérios, a detecção das batidas pelo microfone no celular, as telas, o histórico e o glossário.

## Adendo (2026-12-28, #359): o acento comparado com a própria tentativa

No teste da [#346](https://github.com/Arthur-Luciani/stemma/issues/346), acentos claros saíram como fracos: o corte fixo de 0,66 era um chute, e acertou 5 de 14 tentativas. Nenhum outro corte fixo resolve, porque a força de quem toca muda com a pessoa, o kit e o andamento.

### A regra
- **No MIDI, forte é a nota de pelo menos 1,7 vez a mediana das notas sem acento da própria tentativa** (`STRONG_RATIO`). Contam as notas principais que o rudimento não acentua e que foram tocadas, sem os enfeites. A mediana aguenta algumas delas saírem fortes. A conta fica em `_strong_threshold` (`analysis.py`).
- **Rudimento sem acento:** a referência são todas as notas. Tocar tudo forte por igual deixa de ser erro; erro é uma nota se destacar das outras.
- **Tudo na mesma força:** nenhum acento sai forte, e a tentativa não fica limpa.
- **Notas comuns já fortes** (mediana acima de 0,59, ou 75 de 127): o corte passa de 1 e nenhum acento cabe acima dele. É de propósito: a bateria não mede mais que 127, e o que falta ali é tocar as outras mais baixo. A linha do forte aparece no alto da faixa.
- **Menos de 4 notas sem acento tocadas** (`MIN_PLAIN_HITS`): não há com o que comparar, e a força fica "não medida". As 4 são o que a menor tentativa com resultado (8 notas) pede nos rudimentos que pedem menos, conferido nos 40. Com tantas faltas o tempo já não passa, então isso não deixa nenhuma tentativa limpa de graça.
- **No microfone nada muda:** a força é estimada, e o corte continua 5 dB acima do toque da calibração (0,66, `STRONG_FIXED`). A regra nova não foi medida nele.

### A folga da limpa (decisão do Arthur, 28/12)
- Bastam **90% dos acentos** fortes: 15 de 16 passa, 14 de 16 não.
- **Até 10% das notas sem acento** podem sair fortes: 4 de 48 passa, 5 de 48 não.
- Vale nas duas entradas. A conta é sem arredondar, porque a tela mostra essas duas em notas; a do tempo, que aparece em porcentagem, continua arredondada.
- O protótipo ainda diz "todos os acentos fortes e nenhuma nota forte fora do lugar", marcado como provisório. Vale a decisão, que é de depois dele.
- **Só o veredito e a linha dos acentos no critério têm folga.** O selo da Dinâmica, as casas da aba Notas e o histórico continuam apontando cada acento fraco, como já acontece no tempo: a tentativa limpa também mostra onde escapou.

### De onde vem o 1,7
**1. As tentativas do Arthur (28/12).** 14 completas e normais na TD-07, 174 acentos: 10 com acento e 4 sem. "Certa" é a tentativa com todos os acentos fortes e nenhuma outra forte, supondo que ele tocou o que o rudimento pede.

| Regra | Acentos perdidos | Comuns tidas como fortes | Tentativas certas |
|---|---|---|---|
| Fixo em 0,66 | | | 5 de 14 |
| 1,5 × a mediana | 0 | 4 | 11 de 14 |
| 1,6 × | 0 | 2 | 12 de 14 |
| **1,7 ×** | 1 | 1 | **13 de 14** |
| 1,8 × | 2 | 1 | 12 de 14 |

O fator foi escolhido nesses mesmos dados: uma pessoa, um dia, a caixa de um kit e dois rudimentos. As tentativas ficam no PC dele, fora do repositório.

**2. Conferência em dados que não entraram na escolha.** O [Groove MIDI Dataset](https://magenta.tensorflow.org/datasets/groove) (Gillick e outros, ICML 2019; CC BY 4.0) tem 10 bateristas numa Roland TD-11, com a força de cada nota. Ele **não marca os acentos**, então o gabarito foi montado: em cada trecho de 4 compassos, a posição do compasso em que a caixa costuma sair forte **nos outros compassos da mesma apresentação** conta como acento, e aquela em que costuma sair fraca, como nota comum. O salto é quanto uma posição forte precisa passar das comuns para haver gabarito. O erro é a média entre os acentos perdidos e as comuns tidas como fortes, com cada apresentação pesando igual.

| Fator | Salto 1,3 (119 apresentações) | Salto 1,5 (104) | Salto 2 (74) |
|---|---|---|---|
| Fixo em 0,66 | 17,6% | 14,9% | 13,2% |
| 1,4 | 14,0% | 12,0% | 11,6% |
| 1,5 | 14,1% | 11,6% | 11,0% |
| 1,6 | 14,1% | 11,3% | 10,6% |
| **1,7** | **14,3%** | **11,3%** | **10,4%** |
| 1,8 | 14,8% | 11,6% | 10,4% |
| 2,0 | 16,2% | 12,7% | 10,9% |
| 2,5 | 24,4% | 21,2% | 16,5% |

- **O que sustenta:** comparar com a própria tentativa erra menos que o corte fixo nos três casos, e 1,7 está no trecho em que o erro quase não muda, a até 0,3 ponto do melhor.
- **O que não sustenta:** o Groove **não separa 1,6 de 1,7 nem de 1,8**. Sorteando as apresentações de novo, o melhor fator cai entre 1,6 e 1,8 com o salto de 1,5 e entre 1,6 e 2,0 com o salto de 2. Com o salto de 1,3, em que entram contrastes menores que o próprio 1,7, o melhor desce para 1,4 a 1,6.
- **Sem contraste:** em 97 trechos em que todas as posições têm força parecida, longe do teto, 6 tiveram mais de 10% de notas acima de 1,7 vez a mediana.
- **Limites:** são ritmos, não rudimentos, e o contraste entre a batida e a nota fantasma é maior que o de um paradiddle (mediana de 2,7 vezes). O gabarito supõe que o baterista repete o padrão, e ele improvisa: boa parte do erro de 10% vem daí, e por isso o número só serve para comparar fatores. Quatro bateristas dão a maior parte dos trechos.

Para refazer: `python scripts/acento_bench.py groove-v1.0.0-midionly.zip`.

**Fica em aberto:** conferir com mais rudimentos e em outros dias, com as tentativas que o Arthur gravar para a #360. Mudar o fator é mudar uma constante e recalcular do bruto.

### O que mudou no código e nos dados
- **`analysis_version` 3.** As tentativas guardadas ficam como estão até alguém recalcular.
- `strong_threshold` é o corte daquela tentativa (a linha tracejada das abas Dinâmica e Notas), nulo quando a força não foi julgada. `force_ok`, novo, diz se a força passou na folga; nas tentativas de antes ele falta, e a tela usa a regra delas.
- **Conferir uma regra nova nas tentativas já tocadas:** `uv run python -m app.cli practice-recheck --db <stemma.db>` refaz a conta de todas com o código de agora e mostra antes e depois. Trabalha numa cópia temporária e não muda o banco.
