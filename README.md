# Orçamentos SA

App web para cotar materiais em equipe. Cada **orçamento** tem um nome (ex.: "Orçamento Priscila, reforma da cozinha"), a lista de materiais com o valor aprovado de cada item, os preços de cada loja e a conta de **onde vale a pena comprar**, com frete, frete grátis, pedido mínimo e desconto à vista. A **lista geral** junta todos os materiais que já passaram por algum orçamento, com o último preço de cada loja, e o **catálogo de fornecedores** vale para todos. Tudo sincroniza em tempo real entre quem está com o link aberto.

- **Site:** https://chrismello0211.github.io/orcamentos-sa/
- **Banco de dados:** Firebase, projeto `orcamentos-sa` (Firestore em São Paulo, login anônimo)

## Página inicial e vários quadros

O endereço do site (`https://chrismello0211.github.io/orcamentos-sa/`) é público: qualquer pessoa pode criar o próprio quadro, sem cadastro, com senha opcional já na criação. Essa página **nunca abre nem mostra o quadro de ninguém**. Ela lista apenas os quadros já abertos *naquele aparelho* ("Neste aparelho", guardado só no navegador), com a opção de tirar um quadro da lista. No app instalado na tela inicial, o endereço abre direto o último quadro usado.

Dentro de um quadro, menu ⋯ → *Tirar este quadro deste aparelho* (útil num aparelho emprestado): sai da lista e, se o quadro tiver senha, ela volta a ser pedida ali. Nada é apagado.

## Como funciona o acesso

Cada quadro tem um endereço próprio, `.../orcamentos-sa/#/<id-secreto>`, e cada orçamento dentro dele também (`#/<id-secreto>/o/<orçamento>`), para mandar o link que já abre direto nele. Quem tem o link vê e edita, sem cadastro. O id é longo e aleatório, e as regras do Firestore (`firestore.rules`) não deixam listar quadros, então sem o link não há como chegar aos dados. Na primeira visita, cada pessoa informa o nome, que fica guardado no aparelho e aparece em "quem cotou o quê".

**Senha do quadro (opcional).** No menu ⋯ → *Criar senha do quadro*. Com senha, o link sozinho não abre: cada aparelho digita a senha uma vez (não diferencia maiúsculas). A conferência é feita pelas regras do Firestore, não só na tela: o app grava em `members/{uid}` uma chave derivada da senha e a regra compara o hash dela com `private/lock`, documento que ninguém consegue ler. Trocar a senha faz todo mundo digitar a nova; tirar a senha volta ao acesso só pelo link. Nenhuma dessas ações mexe nos dados.

Esqueceram a senha? No Firebase Console → Firestore → `boards/<id>`, mude o campo `lockV` para `0`: o quadro volta a abrir só com o link e dá para criar uma senha nova pelo app.

## O que tem no app

- **Orçamentos:** cada orçamento é **do SA ou do REC** (o app pergunta ao criar; dá para trocar no cabeçalho, com confirmação). No SA vale o valor aprovado por material com tolerância; no REC não há valor por material, e a compra toda acima do limite (padrão R$ 700, ajustável em Onde comprar) precisa de aprovação. A lista de orçamentos tem busca e situação (em andamento, concluído, arquivado), cada um com um resumo: quantos materiais, quantos já têm 2 cotações, quantos têm loja escolhida, total do plano, total aprovado e o que precisa de autorização. Cada orçamento tem um **responsável** (quem compra); no topo da lista dá para ver só os de uma pessoa, e o aparelho lembra a escolha. Dá para renomear, duplicar (só os materiais) e excluir com desfazer.
- **Dentro de um orçamento:**
  - **Materiais e cotações:** o menor preço aparece marcado com marca-texto. A lista pode ser colada do Excel (com cabeçalho), Word ou WhatsApp, ou importada de um arquivo .xlsx/.csv, já com quantidade, unidade e valor aprovado. No modo **Mapa**, a tela vira uma planilha com uma coluna por loja. A coluna **Loja escolhida** mostra onde cada material vai ser comprado: quem decide marca no painel do material ou aplica a sugestão de Onde comprar.
  - **Valor aprovado (SA):** total do item ou por unidade. Cada preço aparece como dentro do aprovado, dentro da tolerância (padrão +10%, ajustável) ou "precisa de autorização". O plano lista o que precisa ser autorizado e copia o pedido pronto.
  - **Limite da compra (REC):** a conta soma as lojas escolhidas (com frete) e o menor preço do que ainda está sem loja; passando do limite, a sugestão, o plano, o resumo e a lista de orçamentos avisam, e o plano copia o pedido de aprovação.
  - **Ler orçamento da loja:** o botão no topo do orçamento (ou soltar o arquivo na tela, ou colar um print com Ctrl+V) lê o PDF, a foto, o print, o Word/Excel ou o texto que veio por mensagem. A leitura (Gemini pelo Firebase AI Logic) separa a loja (nome, CNPJ, telefone, vendedor), cada item com quantidade, unidade, preço e total, frete, desconto, total, validade e pagamento. Depois o app confere as contas (quantidade × preço = total, soma = subtotal; corrige leitura errada quando o total da linha confirma), liga cada item ao material do orçamento (pela leitura e pela semelhança do nome: "TIJOLO 8F" = "Tijolo cerâmico 8 furos"), reconhece a loja do cadastro pelo CNPJ, telefone, e-mail ou nome e mostra tudo ao lado do original para conferir. Itens sem material correspondente pedem decisão (material novo ou não salvar); unidades diferentes (saco × m³) mostram as duas formas de comparar. Ao salvar, os preços viram cotações daquela loja, o frete do documento passa a valer no Onde comprar deste orçamento, e o documento fica registrado (menu ⋯ → Documentos lidos) com o arquivo original guardado. Apagar um documento lido tira os preços que vieram dele (com desfazer). Sem a leitura automática ligada, a mesma tela serve para digitar os preços à mão.
  - **Total de uma loja:** clicar numa cotação da lista soma o orçamento inteiro só naquela loja (quantos materiais ela cotou, frete e diferença para o menor preço de cada um). X, Esc ou novo clique voltam ao normal; para editar, clique no nome do material.
  - **Orçamento só com valor total:** quando a loja manda só o preço do pedido todo, ele fica registrado à parte (loja, valor, frete incluso ou não, observação), na aba de materiais e em Onde comprar, sem entrar em soma nenhuma.
  - **Lista em PDF para as lojas:** em Compartilhar (ou no menu ⋯ do orçamento), um pedido de orçamento em PDF com materiais e quantidades, sem preços e sem o link do quadro; todos ou só os que faltam cotar. No celular, "Enviar o PDF" abre o compartilhar do aparelho.
  - **Onde comprar:** testa as combinações de lojas e mostra a mais barata com tudo incluído, além de quanto custa comprar em 1, 2, 3… lojas. Evita preços acima do limite aprovado quando há opção dentro dele. Um botão aplica a sugestão no **plano de compra**, que pode ser ajustado item por item, exportado para Excel ou impresso.
- **Lista geral:** todos os materiais, com o último aprovado, o menor preço recente e em quais orçamentos apareceram. Marque itens para criar um orçamento novo ou incluí-los num existente.
- **Fornecedores:** logotipo (enviado, colado ou o ícone do site), **cidade** (aparece ao lado do nome nas cotações e no plano; sem preencher, vale a do endereço), **entrega no SA** (marcado aparece nas cotações dos orçamentos do SA), **dimensão** e **setor** (com filtro; os setores conhecidos de cada dimensão viram sugestão, e cadastros antigos com um campo só são separados na leitura), telefone/WhatsApp, e-mail, endereço com mapa, prazo de entrega, antecedência mínima para pedir, forma de pagamento, se atende grandes quantidades, frete (ou "a negociar"), pedido mínimo, desconto à vista e os últimos preços de cada loja. "Novo fornecedor" já abre o cadastro inteiro; ele é salvo quando ganha nome.
- **Excel:** de um orçamento (mapa de cotação, plano, cotações e catálogo com logotipos) ou geral (orçamentos, lista geral com o preço de cada loja e catálogo).
- Mostra quem está com o quadro aberto e em qual orçamento, funciona offline (envia ao reconectar) e permite desfazer exclusões.
- **Instalar como app (PWA):** no celular, tablet ou computador (menu ⋯ → Instalar o app no aparelho; no iPhone/iPad, Compartilhar → Adicionar à Tela de Início). O ícone abre direto no quadro onde foi instalado: num quadro, o manifesto é gerado com o endereço dele. Um service worker deixa o app abrir sem internet (páginas sempre buscadas na rede primeiro, para nunca prender numa versão velha; arquivos com hash ficam guardados). Quem abre o endereço do site sem o link do quadro vê "Abrir quadro", para colar o link recebido.
- **Celular e tablet:** no celular a lista vira cartões; em tablets em pé (até ~1100 px) a tabela de materiais e a lista geral também viram cartões largos, sem colunas escondidas.
- **Sempre na versão nova:** cada publicação gera um `version.json`. Uma aba aberta há dias confere de tempos em tempos e, havendo versão nova, recarrega sozinha quando ninguém está mexendo e tudo já foi salvo no servidor (ou na hora, pelo aviso "Atualizar agora"). Quando o formato dos dados muda, o app grava `appMin` no quadro e abas mais antigas se atualizam antes de gravar qualquer coisa. O deploy mantém os arquivos das últimas publicações, para uma aba antiga não quebrar ao pedir um pedaço do app.

## Desenvolvimento

```bash
npm install
npm test          # testes da lógica (preços, lista colada, combinações de lojas)
npm run build     # gera dist/
```

A leitura de orçamentos usa o Firebase AI Logic com App Check (reCAPTCHA Enterprise): a chave pública do site fica em `appCheckSiteKey` (`src/firebase-config.js`). Vazia, a leitura automática fica desligada e a tela abre no modo de digitar. `aiProvider` escolhe por onde o Gemini é cobrado: `'developer'` (Gemini Developer API, com créditos pré-pagos no AI Studio) ou `'agent'` (Agent Platform, na fatura do plano Blaze); o mesmo provedor precisa estar ativado nas configurações do AI Logic no console. Em uso: `'agent'`, com limite de gastos de R$ 20/mês em Utilização e faturamento (chegando lá, o serviço pausa até o fim do mês e o app oferece preencher à mão). O monitoramento de IA do AI Logic ficou desligado de propósito: ele guarda o conteúdo dos documentos nos registros do Google Cloud. Quando o serviço responde "ocupado" (429/503), a leitura espera uns segundos e repete; depois tenta o segundo modelo da lista. Para testar a leitura de verdade fora do site publicado, registre um token de depuração do App Check no console e rode `APPCHECK_DEBUG=<token> python3 scripts/ai-eval.py` (documentos de exemplo em `/tmp/samples`, fora do repositório porque têm dados pessoais). No site publicado, `scripts/test-docs.js` gera documentos fictícios nos formatos que as lojas mandam (foto torta de tela, orçamento feito no Word, proposta do Bling, DANFE): cole no console com um orçamento aberto e chame `__orcTestDocs.drop('foto')` e depois `await __orcTestDocs.result()`. Em `localStorage`, `orc:ai-model`, `orc:ai-think` (`LOW`, `MEDIUM` ou `HIGH`) e `orc:ai-location` (região da Agent Platform; padrão `global`) trocam o modelo, o nível de raciocínio e a região para comparar.

Para testar sem Firebase, sirva `dist/` e abra com `?local` na URL (ex.: `http://localhost:8765/?local`). Nesse modo os dados ficam no navegador, as abas sincronizam entre si e as regras da senha são imitadas. Os testes de ponta a ponta em `scripts/` (Playwright) usam esse modo: `e2e-budgets.py` (orçamentos, lista geral, fornecedores, exportações e migração), `e2e-security.py` (senha, responsável, versão nova), `e2e-pwa.py` (instalação, sem internet, abrir pelo link), `e2e-start.py` (página inicial, quadros do aparelho, criar com senha), `e2e-import.py` (ler orçamento da loja com respostas fixas no lugar da IA: foto, PDF, texto, soltar arquivo, digitar à mão, documentos lidos), `e2e-sites.py` (SA ou REC, limite da compra do REC, cidade da loja, entrega no SA, dimensão e setor), `e2e-rfq.py` (lista em PDF para as lojas e orçamento só com valor total), `shots-devices.py` (capturas em celulares e tablets), `e2e.py`, `e2e-approvals.py`, `sync-test.py` e `first-visit.py`.

### Publicar uma nova versão

```bash
npm run deploy    # build + envia dist/ para o branch gh-pages
```

O GitHub Pages serve o branch `gh-pages`. Se precisar conferir: Settings → Pages → Source: *Deploy from a branch*, branch `gh-pages`, pasta `/ (root)`.

O link de cada quadro (`#/<id>`) é o que dá acesso aos dados: não coloque links de quadros neste repositório, que é público.

### Regras do Firestore e do Storage

As regras ficam em `firestore.rules` e `storage.rules`. Para alterar, cole o conteúdo em Firebase Console → Firestore → Regras (ou Storage → Regras) → Publicar, ou use `firebase deploy --only firestore:rules,storage`. Publique as regras **antes** de uma versão do app que use caminhos novos no banco.

Os arquivos originais dos orçamentos lidos ficam no Cloud Storage em `boards/{quadro}/docs/{documento}/{arquivo}`: só abre quem sabe o caminho inteiro (o id do quadro e o id do documento, que só aparece dentro do quadro), ninguém lista pastas e o App Check garante que o pedido vem do site.

### Dados

```
boards/{quadro}                         título, tolerância (SA), limite da compra (REC), custo por loja a mais, lockV, appMin
  budgets/{orçamento}                   nome, responsável, situação, resumo para a lista, freights.{loja} (frete deste orçamento)
    items/{id}                          materiais do orçamento
    quotes/{item}_{loja}                cotações (docId, docQty, docUnit, docDesc: de qual documento lido veio)
    docs/{id}                           documentos lidos: loja, número, datas, totais, linhas e arquivos
  materials/{id}                        lista geral (último preço de cada loja em prices.{loja})
  suppliers/{id}                        catálogo de fornecedores
  presence/{aparelho}                   quem está com o quadro aberto
  members/{uid}                         aparelhos que confirmaram a senha
  private/lock                          hash da senha (ninguém lê)
```

Quadros criados antes dos orçamentos guardavam `items` e `quotes` direto no quadro; ao abrir, o app move tudo para um orçamento chamado "Orçamento inicial".

### Estrutura

```
src/
  app.jsx                 rotas, cabeçalho, compartilhar, nome
  routes.js               endereços (#/quadro, #/quadro/o/orçamento…)
  views/budgets.jsx       lista de orçamentos, cabeçalho do orçamento, novo/duplicar
  views/general.jsx       lista geral de materiais e o painel de cada material
  views/materials.jsx     materiais e cotações de um orçamento, colar lista
  views/where.jsx         onde comprar e plano de compra
  views/import-doc.jsx    ler orçamento da loja: escolher arquivo, conferir ao lado do original, documentos lidos
  lib/reader/             leitura: preparo dos arquivos, pedido à IA, contas conferidas e ligação com os materiais
  lib/appcheck.js         App Check (reCAPTCHA Enterprise), ligado só quando a leitura ou os arquivos são usados
  views/suppliers.jsx     catálogo de fornecedores
  views/lock.jsx          tela da senha e criar/trocar/tirar a senha
  lib/update.js           versão nova: confere, avisa e recarrega quando é seguro
  lib/pwa.js              instalar como app: service worker, manifesto do quadro, pedido de instalação
  views/install.jsx       passo a passo de instalação para cada aparelho
  sw/sw.template.js       service worker (o build preenche a versão e a lista de arquivos)
  lib/analysis.js         melhor preço, situação, resumo e otimização de lojas
  lib/paste.js            leitura de listas coladas (com cabeçalho)
  lib/import.js           leitura de arquivos .xlsx/.csv
  lib/export.js           geração do Excel (carregado só quando usado)
  data/session.js         leitura em tempo real, ações de escrita e migração
  data/backend-*.js       Firebase (produção) e banco local (?local, para testes)
  styles.css              visual
```
