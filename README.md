# Orçamentos SA

App web para cotar materiais em equipe: a lista de materiais, os preços de cada loja e a conta de **onde vale a pena comprar**, com frete, frete grátis, pedido mínimo e desconto à vista. Tudo sincroniza em tempo real entre quem está com o link aberto.

- **Site:** https://chrismello0211.github.io/orcamentos-sa/
- **Banco de dados:** Firebase, projeto `orcamentos-sa` (Firestore em São Paulo, login anônimo)

## Como funciona o acesso

Cada quadro tem um endereço próprio, `.../orcamentos-sa/#/<id-secreto>`. Quem tem o link vê e edita, sem cadastro. O id é longo e aleatório, e as regras do Firestore (`firestore.rules`) não deixam listar quadros, então sem o link não há como chegar aos dados. Na primeira visita, cada pessoa informa o nome, que fica guardado no aparelho e aparece em "quem cotou o quê".

## O que tem no app

- **Materiais:** lista com as cotações de cada item. O menor preço aparece marcado com marca-texto. Dá para colar uma lista inteira do Excel, Word ou WhatsApp. No modo **Mapa**, a tela vira uma planilha com uma coluna por loja.
- **Fornecedores:** contato (WhatsApp, site) e condições de cada loja: frete, frete grátis a partir de, pedido mínimo, desconto à vista, prazo e pagamento.
- **Onde comprar:** testa as combinações de lojas e mostra a mais barata com tudo incluído, além de quanto custa comprar em 1, 2, 3… lojas. Um botão aplica a sugestão no **plano de compra**, que pode ser ajustado item por item, exportado para Excel ou impresso.
- Mostra quem está com o quadro aberto, funciona offline (envia ao reconectar) e permite desfazer exclusões.

## Desenvolvimento

```bash
npm install
npm test          # testes da lógica (preços, lista colada, combinações de lojas)
npm run build     # gera dist/
```

Para testar sem Firebase, sirva `dist/` e abra com `?local` na URL (ex.: `http://localhost:8080/?local`). Nesse modo os dados ficam no navegador e as abas sincronizam entre si.

### Publicar uma nova versão

```bash
npm run deploy    # build + envia dist/ para o branch gh-pages
```

O GitHub Pages serve o branch `gh-pages`. Se precisar conferir: Settings → Pages → Source: *Deploy from a branch*, branch `gh-pages`, pasta `/ (root)`.

### Regras do Firestore

As regras ficam em `firestore.rules`. Para alterar, cole o conteúdo em Firebase Console → Firestore → Regras → Publicar (ou use `firebase deploy --only firestore:rules`).

### Estrutura

```
src/
  app.jsx                 telas, cabeçalho, compartilhar, nome
  views/                  Materiais, painel do material, Fornecedores, Onde comprar
  lib/analysis.js         melhor preço, situação dos itens e otimização de lojas
  lib/paste.js            leitura de listas coladas
  lib/export.js           geração do Excel (carregado só quando usado)
  data/session.js         leitura em tempo real e ações de escrita
  data/backend-*.js       Firebase (produção) e banco local (?local, para testes)
  styles.css              visual
```
