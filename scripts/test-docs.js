// Documentos de teste FICTÍCIOS para conferir a leitura de verdade no site publicado, sem
// precisar enviar arquivos: cola-se este código no console da página do quadro e chama
// __orcTestDocs.drop('foto') (ou 'word', 'bling', 'danfe'). Os formatos imitam os que o
// pessoal recebe (foto torta de tela de DAV, orçamento feito no Word, proposta do Bling e
// DANFE); lojas, clientes, CNPJs, CPFs e telefones são inventados.
(() => {
  /* ---------- PDF mínimo (texto + linhas), fontes padrão ---------- */
  const esc = (s) =>
    String(s)
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)')
      .replace(/[\u0080-ÿ]/g, (c) => `\\${c.charCodeAt(0).toString(8).padStart(3, '0')}`);
  function pdf(pages) {
    // pages: [{ ops: [ ['t', x, y, size, text, bold?], ['r', x, y, w, h, fill?], ['l', x1, y1, x2, y2] ] }]
    const objs = [];
    const add = (s) => objs.push(s) && objs.length;
    const fontR = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    const fontB = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const pagesId = objs.length + 1;
    objs.push(null);
    const kids = [];
    for (const pg of pages) {
      let c = '';
      for (const op of pg.ops) {
        if (op[0] === 't') c += `BT /${op[5] ? 'F2' : 'F1'} ${op[3]} Tf ${op[1]} ${op[2]} Td (${esc(op[4])}) Tj ET\n`;
        else if (op[0] === 'r') c += op[5] ? `${op[5]} rg ${op[1]} ${op[2]} ${op[3]} ${op[4]} re f 0 g\n` : `0.5 w ${op[1]} ${op[2]} ${op[3]} ${op[4]} re S\n`;
        else if (op[0] === 'l') c += `0.5 w ${op[1]} ${op[2]} m ${op[3]} ${op[4]} l S\n`;
      }
      const contId = add(`<< /Length ${c.length} >>\nstream\n${c}endstream`);
      kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontR} 0 R /F2 ${fontB} 0 R >> >> /Contents ${contId} 0 R >>`));
    }
    objs[pagesId - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
    const catalog = add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
    let out = '%PDF-1.4\n%âãÏÓ\n';
    const offs = [];
    objs.forEach((o, i) => {
      offs.push(out.length);
      out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
    out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF`;
    const bytes = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
    return bytes;
  }
  const T = (x, y, s, text, b) => ['t', x, y, s, text, b];
  const R = (x, y, w, h, fill) => ['r', x, y, w, h, fill];
  const L = (x1, y1, x2, y2) => ['l', x1, y1, x2, y2];

  /* ---------- 1. orçamento feito no Word (com frete como item e linhas vazias) ---------- */
  function wordDoc() {
    const ops = [R(0, 742, 595, 100, '0.12 0.25 0.45'), T(40, 790, 22, 'MADEIREIRA RIO VERDE', true), T(40, 770, 9, 'MADEIRA DE QUALIDADE PARA SUA OBRA'), T(420, 800, 12, 'ORÇAMENTO', true), T(420, 782, 10, 'Nº 1001/2026'), T(420, 764, 10, 'DATA: 08/12/2026')];
    ops.push(R(40, 690, 330, 22), T(48, 697, 11, 'NOME/EMPRESA: CONDOMÍNIO EXEMPLO', true));
    const cols = [40, 90, 330, 400, 460, 555];
    const heads = ['ITEM', 'DESCRIÇÃO', 'MEDIDA', 'QUANT.', 'VALOR TOTAL'];
    let y = 640;
    ops.push(R(40, y, 515, 20, '0.85 0.88 0.95'));
    heads.forEach((h, i) => ops.push(T(cols[i] + 6, y + 6, 9, h, true)));
    const rows = [['01', 'EUCALIPTO TRATADO 14/16', '7M', '20', 'R$ 8.640,00'], ['02', 'FRETE', '', '', 'R$ 380,00'], ['03', '', '', '', ''], ['04', '', '', '', ''], ['05', '', '', '', '']];
    for (const r of rows) {
      y -= 18;
      ops.push(R(40, y, 515, 18));
      cols.slice(1, -1).forEach((cx) => ops.push(L(cx, y, cx, y + 18)));
      r.forEach((v, i) => v && ops.push(T(cols[i] + 6, y + 5, 9, v)));
    }
    for (let k = 0; k < 8; k++) {
      y -= 18;
      ops.push(R(40, y, 515, 18));
    }
    ops.push(R(330, y - 40, 120, 24, '0.12 0.25 0.45'), T(340, y - 32, 12, 'TOTAL GERAL', true), R(450, y - 40, 105, 24), T(458, y - 32, 11, 'R$ 9.020,00'));
    ops.push(T(320, y - 80, 10, 'PRAZO DE ENTREGA: À COMBINAR'), T(320, y - 95, 10, 'FORMA DE PAGAMENTO: À COMBINAR'), T(320, y - 115, 10, 'VALIDADE DO ORÇAMENTO: 5 DIAS'), T(340, y - 135, 9, 'AGRADECEMOS A PREFERÊNCIA!'));
    ops.push(R(0, 0, 595, 70, '0.12 0.25 0.45'), T(40, 40, 9, 'AV. CENTRAL, 50 - RECIFE - PE | CEP: 50000-000'), T(40, 25, 9, '(81) 9 9000-1111  |  @madeireira.exemplo'));
    return pdf([{ ops }]);
  }

  /* ---------- 2. proposta do Bling (descrições quebradas em várias linhas, códigos) ---------- */
  function blingDoc() {
    const ops = [T(30, 815, 8, '07/12/2026, 16:50'), T(260, 815, 8, 'Bling - Proposta Comercial')];
    ['Telecom Exemplo Segurança Eletrônica LTDA', 'Rua das Acácias, Nº 10, Sala 2', '58000000 - João Pessoa, PB', 'Telefone: (83) 99000-2222', 'CNPJ: 22.333.444/0001-81'].forEach((s, i) => ops.push(T(360, 780 - i * 12, 8, s)));
    ops.push(T(250, 700, 12, 'Proposta Nº 1132', true), T(40, 680, 9, 'Para', true));
    ops.push(T(50, 664, 9, 'CONDOMÍNIO EXEMPLO'), T(50, 652, 9, 'CNPJ: 77888999000181,'), T(50, 640, 9, 'RUA DO EXEMPLO, 100, CENTRO'), T(50, 628, 9, '55900000 - Goiana, PE'));
    ops.push(T(380, 652, 9, 'Número da Proposta'), T(480, 652, 9, '1132'), T(380, 628, 9, 'Data'), T(480, 628, 9, '07/12/2026'));
    ops.push(T(40, 600, 9, 'Vendedor(a): Joana Lima'), T(40, 580, 9, 'Itens da proposta comercial', true));
    const X = { desc: 45, code: 280, un: 360, qty: 400, pu: 450, pt: 515 };
    ops.push(T(X.desc, 560, 8, 'Descrição do produto/serviço', true), T(X.code, 560, 8, 'Código', true), T(X.un, 560, 8, 'Un', true), T(X.qty, 560, 8, 'Qtd.', true), T(X.pu, 560, 8, 'Preço un.', true), T(X.pt, 560, 8, 'Preço total', true));
    const items = [
      [['NVD 1016 AM -GRAVADOR DIGITAL DE VÍDEO', 'EM REDE - 16 CANAIS - 12MP -', 'RECONHECIMENTO FACIAL, DETECÇÃO', 'AVANÇADA DE PESSOAS'], '1000101', '1,00', '1.850,00', '1.850,00'],
      [['CAMERA IP DE VIDEO BULLET VIP 3830 IA'], '1000102', '2,00', '1.990,00', '3.980,00'],
      [['Conversores de Midia Giga WDM Monomodo 20', 'Km - KGSD 1120 A'], '1000103', '1,00', '560,00', '560,00'],
      [['Conversores de Midia Giga WDM Monomodo 20', 'Km - KGSD 1120 B'], '1000104', '1,00', '560,00', '560,00'],
      [['PATCH CORD IMPACT GIGA UTP CAT6 4P', 'AZUL 1,5M'], '1000105', '5,00', '24,50', '122,50'],
      [['VBOX 1100 E - CAIXA DE PASSAGEM P/', 'CÂMERAS DE CFTV, CASE PLÁSTICO,', 'COMPATÍVEL COM MODELOS DOME E', 'BULLET, INSTALAÇÃO INTE'], '1000106', '2,00', '23,00', '46,00'],
    ];
    let y = 540;
    for (const [desc, code, qty, pu, pt] of items) {
      const mid = y - ((desc.length - 1) * 11) / 2;
      desc.forEach((d, i) => ops.push(T(X.desc, y - i * 11, 8, d)));
      ops.push(T(X.code, mid, 8, code), T(X.un, mid, 8, 'UND'), T(X.qty, mid, 8, qty), T(X.pu, mid, 8, pu), T(X.pt, mid, 8, pt));
      y -= desc.length * 11 + 6;
    }
    y -= 30;
    const tl = ['Nº de Itens', 'Soma das Qtdes', 'Total outros itens', 'Total dos itens', 'Frete', 'Total da proposta'];
    const tv = ['6,00', '12', '0,00', '7.118,50', '0,00', '7.118,50'];
    tl.forEach((t, i) => ops.push(T(60 + i * 88, y, 8, t), T(70 + i * 88, y - 14, 8, tv[i])));
    ops.push(T(45, y - 45, 9, 'Atenciosamente,'), T(45, y - 57, 9, 'Departamento de vendas'), T(30, 20, 7, 'https://www.bling.com.br/relatorios/orcamento.impressao.php'), T(540, 20, 7, '1/1'));
    return pdf([{ ops }]);
  }

  /* ---------- 3. DANFE (nota fiscal): emitente x destinatário, frete no quadro de impostos ---------- */
  function danfeDoc() {
    const ops = [R(20, 740, 555, 85)];
    ops.push(T(30, 800, 13, 'MÓVEIS MODELO', true), T(30, 786, 8, 'Móveis Planejados LTDA - EPP'), T(30, 770, 8, 'R. das Palmeiras, 200'), T(30, 760, 8, 'Jd. Exemplo'), T(30, 750, 8, 'CEP: 13000-000 - Campinas/SP'), T(30, 742, 9, '19 3000-2222', true));
    ops.push(T(230, 805, 12, 'DANFE', true), T(220, 792, 7, 'Documento Auxiliar da'), T(220, 783, 7, 'Nota Fiscal Eletrônica'), T(220, 770, 7, '0 - Entrada   1 - Saída     1'), T(225, 755, 9, 'Nº. 000.001.234', true), T(235, 745, 8, 'Série: 1'));
    ops.push(T(350, 790, 6, 'CHAVE DE ACESSO'), T(350, 780, 7, '3526 1244 5556 6600 0181 5500 1000 0012 3415 7126 1131'), T(350, 760, 6, 'Consulta de autenticidade no portal nacional da NF-e'));
    ops.push(R(20, 715, 555, 22), T(24, 730, 6, 'NATUREZA DA OPERAÇÃO'), T(24, 719, 8, 'VENDA'), T(300, 730, 6, 'PROTOCOLO DE AUTORIZAÇÃO DE USO'), T(300, 719, 8, '135260000012345 - 01/12/2026 16:46:48-03:00'));
    ops.push(R(20, 693, 555, 22), T(24, 708, 6, 'INSCRIÇÃO ESTADUAL'), T(24, 697, 8, '123456789110'), T(400, 708, 6, 'CNPJ'), T(400, 697, 8, '44.555.666/0001-81'));
    ops.push(T(20, 682, 7, 'DESTINATÁRIO / REMETENTE', true), R(20, 640, 555, 40));
    ops.push(T(24, 672, 6, 'NOME / RAZÃO SOCIAL'), T(24, 662, 8, 'ASSOCIAÇÃO EXEMPLO DE MORADORES', true), T(380, 672, 6, 'CNPJ / CPF'), T(380, 662, 8, '77.888.999/0001-81'), T(490, 672, 6, 'DATA EMISSÃO'), T(490, 662, 8, '01/12/2026'));
    ops.push(T(24, 652, 6, 'ENDEREÇO'), T(24, 643, 8, 'RUA DOS EXEMPLOS, 10'), T(300, 652, 6, 'BAIRRO'), T(300, 643, 8, 'CENTRO'), T(380, 652, 6, 'MUNICÍPIO'), T(380, 643, 8, 'JOÃO PESSOA - PB'), T(490, 652, 6, 'FONE'), T(490, 643, 8, '83.3000.9999'));
    ops.push(T(20, 628, 7, 'CÁLCULO DO IMPOSTO', true), R(20, 586, 555, 40));
    const imp1 = [['BASE DE CÁLCULO DO ICMS', '0,00'], ['VALOR DO ICMS', '0,00'], ['BASE DO CÁLCULO DO ICMS ST', '0,00'], ['VALOR DO ICMS ST', '0,00'], ['VALOR TOTAL DOS PRODUTOS', '2.650,00']];
    const imp2 = [['VALOR DO FRETE', '410,00'], ['VALOR DO SEGURO', '0,00'], ['DESCONTO', '0,00'], ['OUTRAS DESPESAS', '0,00'], ['VALOR TOTAL DA NOTA', '3.060,00']];
    imp1.forEach(([l, v], i) => ops.push(T(24 + i * 111, 618, 5.5, l), T(70 + i * 111, 608, 8, v)));
    imp2.forEach(([l, v], i) => ops.push(T(24 + i * 111, 598, 5.5, l), T(70 + i * 111, 589, 8, v)));
    ops.push(T(20, 574, 7, 'TRANSPORTADOR/VOLUMES TRANSPORTADOS', true), R(20, 550, 555, 22), T(24, 564, 6, 'RAZÃO SOCIAL'), T(24, 554, 8, 'TRANSPORTES EXEMPLO LTDA'), T(300, 564, 6, 'FRETE POR CONTA'), T(300, 554, 8, '0 - EMITENTE'), T(420, 564, 6, 'CNPJ/CPF'), T(420, 554, 8, '55.666.777/0001-81'));
    ops.push(T(20, 538, 7, 'DADOS DOS PRODUTOS / SERVIÇOS', true), R(20, 400, 555, 136));
    const hx = [24, 90, 270, 315, 340, 362, 385, 420, 470, 520];
    ['COD. PRODUTO', 'DESCRIÇÃO DO PRODUTO / SERVIÇOS', 'NCM/SH', 'CSO', 'CFOP', 'UN', 'QTDE', 'VALOR UNIT.', 'VALOR TOTAL', 'BC ICMS'].forEach((h, i) => ops.push(T(hx[i], 526, 5.5, h, true)));
    const pr = [
      ['QDA001.0001', ['QUADRO DE AVISOS TRIPLO CARVALHO', '1500X1100X100X15MM'], '94039100', '0102', '6101', 'UN', '1,00', '2.120,00', '2.120,00', '0,00'],
      ['ARM001.0001', ['ARMARIO DEPOSITO 450X1800X400X15MM'], '94039100', '0102', '6101', 'UN', '1,00', '530,00', '530,00', '0,00'],
    ];
    let y = 512;
    for (const r of pr) {
      ops.push(T(hx[0], y, 6.5, r[0]));
      r[1].forEach((d, i) => ops.push(T(hx[1], y - i * 9, 6.5, d)));
      for (let k = 2; k < r.length; k++) ops.push(T(hx[k], y, 6.5, r[k]));
      y -= r[1].length * 9 + 6;
    }
    ops.push(T(20, 388, 7, 'DADOS ADICIONAIS', true), R(20, 300, 555, 86), T(24, 376, 6, 'INFORMAÇÕES COMPLEMENTARES'));
    ['ENTREGA RUA DAS FLORES N 10 APTO 01 BAIRRO CENTRO', 'CEP 58000-000 JOAO PESSOA/PB', 'CONTATO (83) 99999-0001 ANA (83) 99999-0002 PAULO', 'COTACAO 100200', 'PEDIDO: 3001', 'DOCUMENTO EMITIDO POR ME OU EPP OPTANTE PELO SIMPLES NACIONAL'].forEach((s, i) => ops.push(T(24, 366 - i * 9, 6.5, s)));
    ops.push(R(20, 250, 555, 40), T(24, 280, 7, 'Recebemos de MÓVEIS MODELO LTDA - EPP os produtos constantes na nota fiscal indicada ao lado.'), T(24, 258, 7, 'ASSOCIAÇÃO EXEMPLO DE MORADORES', true), T(500, 270, 8, 'NF-e'), T(480, 258, 8, 'Nº. 000.001.234'));
    return pdf([{ ops }]);
  }

  /* ---------- 4. foto torta de um DAV na tela do computador ---------- */
  async function photoDoc() {
    const W = 1100;
    const H = 760;
    const src = document.createElement('canvas');
    src.width = W;
    src.height = H;
    const g = src.getContext('2d');
    g.fillStyle = '#f4f1de';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#1b1b1b';
    const mono = (s, x, y, size = 15, b = false) => {
      g.font = `${b ? 'bold ' : ''}${size}px "Courier New", monospace`;
      g.fillText(s, x, y);
    };
    g.strokeStyle = '#333';
    g.lineWidth = 1.2;
    g.strokeRect(40, 30, 1020, 700);
    mono('DOCUMENTO AUXILIAR DE VENDA - ORÇAMENTO', 330, 58, 17, true);
    mono('NÃO É DOCUMENTO FISCAL - NÃO É VÁLIDO COMO RECIBO E COMO GARANTIA DE MERCADORIA', 120, 82, 13);
    g.fillStyle = '#c8c3a0';
    g.fillRect(260, 95, 800, 18);
    g.fillStyle = '#1b1b1b';
    mono('IDENTIFICAÇÃO DO ESTABELECIMENTO EMITENTE', 300, 109, 13, true);
    ['MATERIAIS BOA OBRA COMERCIO DE MATERIAL', 'R DAS FLORES, 100-CENTRO  JOAO PESSOA/PB', 'CNPJ: 11222333000181  IE: 160000019', 'EMAIL: vendas.boaobra@gmail.com TEL: 8330001234'].forEach((s, i) => mono(s, 270, 132 + i * 19, 14));
    mono('Nº Documento:     0000012345', 720, 132, 14);
    mono('Data de Emissão:  24/10/2026', 720, 151, 14);
    g.fillRect(40, 214, 1020, 1);
    mono('Nome: 1 - CONSUMIDOR       CNPJ/CPF: 12345678909', 60, 236, 14);
    mono('Vendedor: MARIA', 60, 256, 14);
    mono('Nº do Documento: 0000012345', 60, 276, 14);
    mono('Item  Código  Ref.   Mercadoria                     Quantidade    Preço      Total', 60, 318, 14, true);
    const rows = [
      ['1', '601', '601', 'TIJOLO 8F', '700,000', '1,65', '1.155,00'],
      ['3', '602', '602', 'AREIA (SACO)', '100,000', '7,50', '750,00'],
      ['4', '903', '903', 'ARMACAO 3/8 X 17 X 7 (METRO)', '3,000', '44,00', '132,00'],
      ['5', '5004', '5004', 'CIMENTO 50kg (a vista)', '5,000', '47,00', '235,00'],
    ];
    rows.forEach((r, i) => {
      const y = 345 + i * 22;
      mono(r[0], 66, y, 14);
      mono(r[1], 108, y, 14);
      mono(r[2], 172, y, 14);
      mono(r[3], 236, y, 14);
      mono(r[4].padStart(10), 560, y, 14);
      mono(r[5].padStart(8), 700, y, 14);
      mono(r[6].padStart(10), 810, y, 14);
    });
    mono('Subtotal:  2.272,00        Desconto:   0,00          Total:  2.272,00', 220, 455, 14);
    mono('Condição de Pagamento:', 60, 490, 14);
    mono('É vedada a autenticação deste documento', 330, 640, 14);
    mono('24/10/2026 11:24', 450, 662, 14);
    // "foto" de tela: perspectiva leve, rotação, borda escura do monitor, granulado e moiré
    const out = document.createElement('canvas');
    out.width = 1600;
    out.height = 1200;
    const o = out.getContext('2d');
    const grad = o.createLinearGradient(0, 0, 1600, 1200);
    grad.addColorStop(0, '#2a2a2a');
    grad.addColorStop(1, '#0d0d0d');
    o.fillStyle = grad;
    o.fillRect(0, 0, 1600, 1200);
    o.save();
    o.translate(800, 600);
    o.rotate(-0.045);
    const strips = 80;
    for (let i = 0; i < strips; i++) {
      const sy = (i / strips) * H;
      const sh = H / strips + 1;
      const t = i / strips;
      const scale = 1.18 - t * 0.16; // mais largo embaixo (câmera inclinada)
      const dw = W * scale;
      o.drawImage(src, 0, sy, W, sh, -dw / 2, -H * 0.62 + t * H * 1.18, dw, (sh * 1.18 * 1.0));
    }
    o.restore();
    const img = o.getImageData(0, 0, 1600, 1200);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const p = i / 4;
      const x = p % 1600;
      const y = (p / 1600) | 0;
      const n = (Math.random() - 0.5) * 22 + Math.sin(x * 0.9 + y * 0.35) * 6;
      d[i] = Math.max(0, Math.min(255, d[i] + n));
      d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
      d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n - 6));
    }
    o.putImageData(img, 0, 0);
    return new Promise((res) => out.toBlob((b) => res(b), 'image/jpeg', 0.82));
  }

  async function file(kind) {
    if (kind === 'foto') return new File([await photoDoc()], 'orcamento-foto.jpg', { type: 'image/jpeg' });
    if (kind === 'word') return new File([wordDoc()], 'orcamento-madeireira.pdf', { type: 'application/pdf' });
    if (kind === 'bling') return new File([blingDoc()], 'proposta-telecom.pdf', { type: 'application/pdf' });
    if (kind === 'danfe') return new File([danfeDoc()], 'nota-fiscal.pdf', { type: 'application/pdf' });
    throw new Error('tipo: foto, word, bling ou danfe');
  }

  /** Solta o documento na tela do orçamento aberto (como arrastar o arquivo). */
  async function drop(kind) {
    const f = await file(kind);
    const dt = new DataTransfer();
    dt.items.add(f);
    const fire = (type) => document.body.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
    fire('dragenter');
    fire('dragover');
    fire('drop');
    return `${f.name} (${Math.round(f.size / 1024)} KB)`;
  }

  /** Espera a leitura terminar e devolve o que apareceu na tela + a resposta crua. */
  async function result(timeoutMs = 180000) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      if (document.querySelector('.imp-review') || document.querySelector('.imp-error')) break;
      await new Promise((r) => setTimeout(r, 500));
    }
    const err = document.querySelector('.imp-error');
    if (err) return { erro: err.innerText };
    const lines = [...document.querySelectorAll('.iline')].map((e) => {
      const sel = e.querySelector('.iline__select');
      const desc = e.querySelector('.iline__desc');
      return `${desc?.value ?? desc?.textContent} |${[...e.querySelectorAll('.iline__nums input')].map((i) => i.value).join(' ')} = ${e.querySelector('.iline__total')?.textContent} -> ${sel?.selectedOptions?.[0]?.textContent || ''} ${e.querySelector('.iline__save')?.textContent || ''} ${e.querySelector('.iline__checks')?.textContent || ''}`;
    });
    return {
      resumo: document.querySelector('.imp-readsum')?.innerText,
      loja: document.querySelector('.imp-sup__select')?.selectedOptions?.[0]?.textContent,
      dadosLoja: document.querySelector('.imp-sup__found, .imp-sup__known')?.innerText,
      linhas: lines,
      totais: document.querySelector('.imp-totals__list')?.innerText,
      meta: window.__orcLastRaw?.meta,
      cru: window.__orcLastRaw?.raw,
    };
  }

  window.__orcKeepRaw = true;
  window.__orcTestDocs = { file, drop, result };
  return 'ok';
})();
