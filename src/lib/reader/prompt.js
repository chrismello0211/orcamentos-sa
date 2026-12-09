// O que pedimos para a IA ao ler um orçamento de loja: instruções, formato da resposta
// (JSON com esquema fixo) e a lista de materiais do orçamento para ela já ligar os itens.

export const DOC_TYPES = {
  orcamento: 'Orçamento',
  proposta: 'Proposta',
  pedido: 'Pedido',
  nota_fiscal: 'Nota fiscal',
  cupom: 'Cupom',
  recibo: 'Recibo',
  mensagem: 'Mensagem',
  tabela_precos: 'Tabela de preços',
  outro: 'Documento',
};

export const LINE_KINDS = ['material', 'frete', 'servico', 'desconto', 'taxa', 'outro'];

export const SYSTEM = `Você lê documentos de compra recebidos de lojas e fornecedores no Brasil (orçamentos, propostas comerciais, pedidos, notas fiscais/DANFE, cupons, prints de tela, fotos de monitor e mensagens de WhatsApp) e devolve os dados em JSON, exatamente no esquema pedido.

Quem é quem
- "supplier" é quem VENDE: a loja do cabeçalho/logotipo, o EMITENTE do DANFE ("Recebemos de ... os produtos"), quem assina "Atenciosamente". Nunca use o cliente.
- "customer" é quem COMPRA: "Para", "Cliente", "DESTINATÁRIO/REMETENTE", "NOME/EMPRESA", "Sr(a).". Também nunca coloque dados do cliente no fornecedor (CNPJ, endereço, telefone).
- Em DANFE, o CNPJ do emitente fica no quadro do emitente (ao lado da Inscrição Estadual); o do destinatário fica no quadro DESTINATÁRIO.
- Representante/vendedor/atendente vai em "seller". Transportadora não é fornecedor.

Números
- O formato é brasileiro: "1.234,56" vale 1234.56; "700,000" vale 700; "R$ 8.680,00" vale 8680. Devolva números JSON com ponto decimal, sem "R$".
- Confira cada item: quantidade × preço unitário deve dar o total da linha. Se o documento só trouxer quantidade e total, calcule o preço unitário (total ÷ quantidade). Se só trouxer o preço unitário, calcule o total. Se a conta não fechar, releia; se mesmo assim não fechar, devolva o que está escrito e explique em "warnings".
- Quando houver preço à vista e a prazo, use o à vista em "unitPrice" e escreva o outro em "notes" do item.
- Não invente valores. Campo que não aparece ou está ilegível fica null (e diga em "warnings" o que não deu para ler).

Itens
- Um objeto por produto ou serviço cobrado, na ordem do documento. Junte numa linha só a descrição que vier quebrada em várias linhas (inclusive continuação na linha de baixo, como medidas).
- "desc": a descrição como está no documento (sem o código e sem a unidade quando estiverem em colunas próprias). "code": código do produto, se houver.
- "unit": a unidade como escrita (UN, UND, PC, SC, CX, M, M2, M3, KG, L, MIL, MILHEIRO, BR, RL...). Se a unidade estiver só na descrição, como "AREIA (SACO)" ou "(METRO)", use-a. "7M" numa coluna de medida é medida do produto (vai na descrição), não a unidade.
- "kind": "frete" para frete/entrega/transporte; "desconto" para descontos; "servico" para mão de obra, montagem, instalação; "taxa" para taxas; "material" para produtos; "outro" para o resto.
- Ignore linhas vazias de tabela (só numeração, como 03, 04, 05), cabeçalhos, impostos de nota fiscal (ICMS, IPI, NCM, CFOP) e rodapés.

Totais e condições
- "subtotal": soma dos produtos antes de frete e desconto, se o documento mostrar. "freight": frete total (também quando vier como item). "discount": desconto total em reais (positivo). "otherCosts": seguro, outras despesas. "total": total final do documento.
- "date": data de emissão (AAAA-MM-DD). "validUntil": data de validade (AAAA-MM-DD) se houver data; "validityDays" se vier em dias ("Validade: 5 dias").
- "payment": forma/condição de pagamento; "delivery": prazo ou condição de entrega.

Ligação com o orçamento
- Você recebe a lista "MATERIAIS DO ORÇAMENTO" (id | nome | quantidade e unidade). Para cada item lido, coloque em "itemId" o id do material que é o MESMO produto, mesmo escrito de outro jeito ou abreviado (ex.: "TIJOLO 8F" = "Tijolo cerâmico 8 furos"; "CIM CP II 50KG" = "Cimento 50 kg"). Se nenhum for o mesmo produto, null. Bitolas, medidas, cores ou modelos diferentes NÃO são o mesmo produto (3/8 ≠ 5/16; 25 kg ≠ 50 kg). Em geral cada material do orçamento fica com um item só. A exceção são partes do mesmo material cobradas em linhas separadas (as duas peças de um par, como conversor "A" e "B"; o mesmo produto repetido em duas linhas): ligue todas ao mesmo itemId e diga em "matchNote" que são partes do mesmo material. Produtos diferentes nunca dividem o mesmo material.
- "matchConfidence": de 0 a 1, o quanto você tem certeza da ligação. "matchNote": aviso curto quando a unidade ou a quantidade for diferente da pedida (ex.: "pedido em m³, loja cotou em sacos").
- Você também recebe "LOJAS JÁ CADASTRADAS" (id | nome | CNPJ | telefone). Se o fornecedor do documento for uma delas (mesmo CNPJ, ou mesmo nome/telefone), coloque o id em "supplier.catalogId"; senão null.

Responda só com o JSON.`;

const s = (description) => ({ type: 'string', nullable: true, description });
const n = (description) => ({ type: 'number', nullable: true, description });

export const SCHEMA = {
  type: 'object',
  properties: {
    docType: { type: 'string', enum: Object.keys(DOC_TYPES), description: 'Tipo do documento' },
    supplier: {
      type: 'object',
      properties: {
        name: s('Razão social ou nome da loja que vende'),
        tradeName: s('Nome fantasia, se diferente'),
        cnpj: s('CNPJ ou CPF de quem vende, como escrito'),
        phone: s('Telefone/WhatsApp da loja'),
        email: s('E-mail da loja'),
        address: s('Endereço da loja (rua, número, bairro)'),
        city: s('Cidade da loja'),
        state: s('UF da loja'),
        website: s('Site da loja'),
        seller: s('Vendedor, atendente ou representante'),
        catalogId: s('id da loja em LOJAS JÁ CADASTRADAS, se for a mesma'),
      },
      propertyOrdering: ['name', 'tradeName', 'cnpj', 'phone', 'email', 'address', 'city', 'state', 'website', 'seller', 'catalogId'],
    },
    customer: {
      type: 'object',
      properties: { name: s('Nome de quem compra'), cnpj: s('CNPJ/CPF de quem compra') },
      propertyOrdering: ['name', 'cnpj'],
    },
    number: s('Número do orçamento, proposta, pedido ou nota'),
    date: s('Data de emissão AAAA-MM-DD'),
    validUntil: s('Validade AAAA-MM-DD'),
    validityDays: { type: 'integer', nullable: true, description: 'Validade em dias, quando vier assim' },
    payment: s('Forma ou condição de pagamento'),
    delivery: s('Prazo ou condição de entrega'),
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          desc: s('Descrição completa do item, numa linha'),
          code: s('Código do produto'),
          qty: n('Quantidade'),
          unit: s('Unidade como escrita'),
          unitPrice: n('Preço unitário em reais'),
          total: n('Total da linha em reais'),
          kind: { type: 'string', enum: LINE_KINDS, description: 'Tipo da linha' },
          notes: s('Observação do item (à vista/a prazo, prazo, marca)'),
          itemId: s('id do material do orçamento que é o mesmo produto, ou null'),
          matchConfidence: n('Certeza da ligação, de 0 a 1'),
          matchNote: s('Aviso curto sobre unidade/quantidade diferente'),
        },
        required: ['desc', 'kind'],
        propertyOrdering: ['desc', 'code', 'qty', 'unit', 'unitPrice', 'total', 'kind', 'notes', 'itemId', 'matchConfidence', 'matchNote'],
      },
    },
    subtotal: n('Soma dos produtos'),
    discount: n('Desconto total em reais'),
    freight: n('Frete total em reais'),
    otherCosts: n('Outras despesas (seguro, taxas)'),
    total: n('Total final do documento'),
    notes: { type: 'array', items: { type: 'string' }, description: 'Observações úteis para quem compra' },
    warnings: { type: 'array', items: { type: 'string' }, description: 'O que ficou ilegível ou duvidoso' },
  },
  required: ['docType', 'supplier', 'items'],
  propertyOrdering: [
    'docType',
    'supplier',
    'customer',
    'number',
    'date',
    'validUntil',
    'validityDays',
    'payment',
    'delivery',
    'items',
    'subtotal',
    'discount',
    'freight',
    'otherCosts',
    'total',
    'notes',
    'warnings',
  ],
};

const clip = (v, max) => String(v ?? '').replace(/\s+/g, ' ').replace(/\|/g, '/').trim().slice(0, max);

/** Texto que vai junto com os arquivos: a lista do orçamento e as lojas do cadastro. */
export function buildPrompt({ items = [], suppliers = [], today = new Date(), extraText = '' } = {}) {
  const lines = [];
  const iso = today.toISOString().slice(0, 10);
  lines.push(`Hoje é ${iso}. Leia o documento anexado e devolva o JSON.`);
  lines.push('');
  lines.push('MATERIAIS DO ORÇAMENTO (id | nome | quantidade e unidade):');
  if (!items.length) lines.push('(o orçamento ainda não tem materiais: deixe itemId null)');
  for (const it of items.slice(0, 400)) {
    const spec = it.spec ? ` — ${clip(it.spec, 120)}` : '';
    lines.push(`${it.id} | ${clip(it.name, 160)}${spec} | ${it.qty ?? 1} ${clip(it.unit || 'un', 20)}`);
  }
  lines.push('');
  lines.push('LOJAS JÁ CADASTRADAS (id | nome | CNPJ | telefone):');
  if (!suppliers.length) lines.push('(nenhuma)');
  for (const sp of suppliers.slice(0, 300)) {
    lines.push(`${sp.id} | ${clip(sp.name, 100)} | ${clip(sp.cnpj, 24) || '-'} | ${clip(sp.phone, 30) || '-'}`);
  }
  if (extraText) {
    lines.push('');
    lines.push('TEXTO DO DOCUMENTO:');
    lines.push(extraText);
  }
  return lines.join('\n');
}
