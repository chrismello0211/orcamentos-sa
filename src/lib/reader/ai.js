// Leitura com IA (Gemini pelo Firebase AI Logic). Fica num pedaço separado do app:
// só é baixado quando alguém vai ler um orçamento.
// A chave do Gemini não fica no app: o Firebase faz a ponte, e o App Check (reCAPTCHA)
// garante que só o nosso site consegue usar.
import { getAI, getGenerativeModel, GoogleAIBackend, AgentPlatformBackend } from 'firebase/ai';
import { aiProvider } from '../../firebase-config.js';
import { ensureAppCheck, appCheckEnabled } from '../appcheck.js';
import { SYSTEM, SCHEMA } from './prompt.js';
import { blobToBase64 } from './files.js';

// O primeiro é o preferido; os outros entram se ele deixar de existir.
const MODELS = ['gemini-4-hydrogen', 'gemini-3.8-flash'];

let ai = null;

async function setup() {
  if (ai) return ai;
  const { app, on } = await ensureAppCheck();
  if (!on) throw new ReadError('off', 'A leitura automática ainda não foi ativada.');
  const backend = aiProvider === 'agent' ? new AgentPlatformBackend('global') : new GoogleAIBackend();
  ai = getAI(app, { backend, useLimitedUseAppCheckTokens: true });
  return ai;
}

export class ReadError extends Error {
  constructor(code, message, cause) {
    super(message);
    this.name = 'ReadError';
    this.code = code;
    this.cause = cause;
  }
}

function explain(err) {
  if (err instanceof ReadError) return err;
  if (err?.name === 'AbortError') return new ReadError('aborted', 'Leitura cancelada.', err);
  const code = err?.code || '';
  const status = err?.customErrorData?.status;
  const msg = String(err?.message || '');
  // limite de gastos do console: o serviço fica pausado até o fim do mês (vem antes do 'off',
  // porque a mensagem pode dizer que o serviço está desativado)
  if (/spend(ing)?[ _-]?(cap|limit)|budget|gastos m[aá]ximos|limite de gastos/i.test(msg)) return new ReadError('credits', 'A leitura automática atingiu o limite de gastos deste mês.', err);
  // Gemini Developer API pré-paga: acabou o crédito (ou nunca foi comprado)
  if (/prepay|prepayment|credits are depleted|billing account|ai\.studio/i.test(msg)) return new ReadError('credits', 'A leitura automática está sem créditos no momento.', err);
  if (code === 'api-not-enabled' || /API_NOT_ENABLED|has not been used|is disabled/i.test(msg)) return new ReadError('off', 'A leitura automática ainda não foi ativada no Firebase.', err);
  if (status === 401 || status === 403 || /app.?check|unauthenticated|permission/i.test(msg)) return new ReadError('blocked', 'O Firebase recusou a leitura (verificação do site). Recarregue a página e tente de novo.', err);
  if (status === 429 || /quota|rate|exhausted/i.test(msg)) return new ReadError('busy', 'Muitas leituras seguidas. Espere um minuto e tente de novo.', err);
  if (status === 400 && /size|too large|payload/i.test(msg)) return new ReadError('big', 'O arquivo é grande demais para ler. Mande menos páginas ou uma foto menor.', err);
  if (code === 'fetch-error' && !navigator.onLine) return new ReadError('offline', 'Sem internet. A leitura precisa de conexão.', err);
  if (code === 'fetch-error' || (status >= 500 && status < 600)) return new ReadError('server', 'O serviço de leitura não respondeu. Tente de novo em instantes.', err);
  if (code === 'parse-failed' || err instanceof SyntaxError) return new ReadError('parse', 'A leitura voltou incompleta. Tente de novo.', err);
  if (/SAFETY|blocked|RECITATION/i.test(msg)) return new ReadError('refused', 'Não deu para ler este documento. Tente outra foto ou o PDF original.', err);
  return new ReadError('error', 'Não deu para ler o documento agora. Tente de novo.', err);
}

const modelMissing = (err) => {
  const status = err?.customErrorData?.status;
  return status === 404 || /not found|is not supported|unknown model|no longer available|deprecated/i.test(String(err?.message || ''));
};

/**
 * Lê os arquivos e devolve o JSON (ainda cru) da IA.
 * @param parts arquivos preparados (files.js)
 * @param prompt texto com a lista do orçamento e as lojas
 */
export async function readWithAI(parts, prompt, { signal, onStage } = {}) {
  if (!appCheckEnabled()) throw new ReadError('off', 'A leitura automática ainda não foi ativada.');
  let instance;
  try {
    instance = await setup();
  } catch (err) {
    throw explain(err);
  }
  const content = [];
  for (const p of parts) {
    if (p.kind === 'text') content.push({ text: `ARQUIVO "${p.name}" (${p.from === 'paste' ? 'texto colado' : 'convertido em texto'}):\n${p.text}` });
    else content.push({ inlineData: { mimeType: p.mime, data: await blobToBase64(p.blob) } });
  }
  content.push({ text: prompt });
  // para testar outros modelos/níveis de raciocínio sem publicar o app de novo
  const pref = (k) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  };
  const forced = pref('orc:ai-model');
  const models = forced ? [forced] : MODELS;
  const thinkingLevel = pref('orc:ai-think') || 'LOW';
  let last = null;
  for (const name of models) {
    onStage?.('sending', name);
    const model = getGenerativeModel(instance, {
      model: name,
      systemInstruction: SYSTEM,
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: SCHEMA,
        maxOutputTokens: 24000,
        thinkingConfig: { thinkingLevel },
      },
    });
    try {
      const t0 = performance.now();
      const res = await model.generateContent({ contents: [{ role: 'user', parts: content }] }, { signal, timeout: 150000 });
      const text = res.response.text();
      const json = JSON.parse(text);
      return { json, model: name, ms: Math.round(performance.now() - t0), usage: res.response.usageMetadata || null };
    } catch (err) {
      last = err;
      if (signal?.aborted) throw new ReadError('aborted', 'Leitura cancelada.', err);
      if (modelMissing(err)) continue;
      throw explain(err);
    }
  }
  throw explain(last);
}
