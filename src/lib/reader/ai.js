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

// para testar outros modelos, níveis de raciocínio e regiões sem publicar o app de novo
const pref = (k) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};

async function setup() {
  if (ai) return ai;
  const { app, on } = await ensureAppCheck();
  if (!on) throw new ReadError('off', 'A leitura automática ainda não foi ativada.');
  const backend = aiProvider === 'agent' ? new AgentPlatformBackend(pref('orc:ai-location') || 'global') : new GoogleAIBackend();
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

const statusOf = (err) => err?.customErrorData?.status;

function explain(err) {
  if (err instanceof ReadError) return err;
  if (err?.name === 'AbortError') return new ReadError('aborted', 'Leitura cancelada.', err);
  const code = err?.code || '';
  const status = statusOf(err);
  // sem o endereço da API (que tem "generateContent" e confundia as regras abaixo)
  const msg = String(err?.message || '').replace(/https?:\/\/\S+/g, ' ');
  // limite de gastos do console: o serviço fica pausado até o fim do mês (vem antes do 'off',
  // porque a mensagem pode dizer que o serviço está desativado)
  if (/spend(ing)?[ _-]?(cap|limit)|budget|gastos m[aá]ximos|limite de gastos/i.test(msg)) return new ReadError('credits', 'A leitura automática atingiu o limite de gastos deste mês.', err);
  // Gemini Developer API pré-paga: acabou o crédito (ou nunca foi comprado)
  if (/prepay|prepayment|credits are depleted|billing account|ai\.studio/i.test(msg)) return new ReadError('credits', 'A leitura automática está sem créditos no momento.', err);
  if (code === 'api-not-enabled' || /API_NOT_ENABLED|has not been used|is disabled/i.test(msg)) return new ReadError('off', 'A leitura automática ainda não foi ativada no Firebase.', err);
  if (status === 401 || status === 403 || /app.?check|unauthenticated|permission/i.test(msg)) return new ReadError('blocked', 'O Firebase recusou a leitura (verificação do site). Recarregue a página e tente de novo.', err);
  if (status === 429 || /RESOURCE_EXHAUSTED|\bquota\b|rate.?limit|too many requests/i.test(msg)) return new ReadError('busy', 'O serviço de leitura está ocupado agora. Espere um minuto e tente de novo.', err);
  if (status === 503 || /UNAVAILABLE|overloaded/i.test(msg)) return new ReadError('server', 'O serviço de leitura está sobrecarregado agora. Tente de novo em instantes.', err);
  if (status === 400 && /size|too large|payload/i.test(msg)) return new ReadError('big', 'O arquivo é grande demais para ler. Mande menos páginas ou uma foto menor.', err);
  if (code === 'fetch-error' && !navigator.onLine) return new ReadError('offline', 'Sem internet. A leitura precisa de conexão.', err);
  if (code === 'fetch-error' || (status >= 500 && status < 600)) return new ReadError('server', 'O serviço de leitura não respondeu. Tente de novo em instantes.', err);
  if (code === 'parse-failed' || err instanceof SyntaxError) return new ReadError('parse', 'A leitura voltou incompleta. Tente de novo.', err);
  if (/SAFETY|blocked|RECITATION/i.test(msg)) return new ReadError('refused', 'Não deu para ler este documento. Tente outra foto ou o PDF original.', err);
  return new ReadError('error', 'Não deu para ler o documento agora. Tente de novo.', err);
}

// o modelo deixou de existir (ou não existe neste provedor): passa para o próximo da lista
const modelMissing = (err) => {
  if (statusOf(err) === 404) return true;
  const msg = String(err?.message || '').replace(/https?:\/\/\S+/g, ' ');
  return /model\b.{0,80}\b(not found|no longer available|deprecated|retired)|(unknown|unsupported) model/i.test(msg);
};

// falhas passageiras do serviço: vale tentar de novo (e depois com o outro modelo)
const transient = (err) => {
  const s = statusOf(err);
  if (s === 429 || s === 500 || s === 503 || s === 504) return true;
  const msg = String(err?.message || '').replace(/https?:\/\/\S+/g, ' ');
  return /RESOURCE_EXHAUSTED|UNAVAILABLE|overloaded|DEADLINE_EXCEEDED|try again later/i.test(msg) || (err?.code === 'fetch-error' && navigator.onLine !== false);
};

const pause = (ms, signal) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        reject(new ReadError('aborted', 'Leitura cancelada.'));
      },
      { once: true },
    );
  });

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
  const forced = pref('orc:ai-model');
  const models = forced ? [forced] : MODELS;
  const thinkingLevel = pref('orc:ai-think') || 'LOW';
  let last = null;
  const tries = [];
  for (const name of models) {
    // ocupado (429/503): mais uma vez no mesmo modelo, depois o próximo da lista
    for (let attempt = 0; attempt < 2; attempt++) {
      onStage?.(tries.length ? 'retrying' : 'sending', name);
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
      const t0 = performance.now();
      try {
        const res = await model.generateContent({ contents: [{ role: 'user', parts: content }] }, { signal, timeout: 120000 });
        const text = res.response.text();
        const json = JSON.parse(text);
        return { json, model: name, ms: Math.round(performance.now() - t0), usage: res.response.usageMetadata || null, tries };
      } catch (err) {
        last = err;
        if (signal?.aborted) throw new ReadError('aborted', 'Leitura cancelada.', err);
        const s = statusOf(err);
        tries.push({ model: name, status: s || err?.code || 'erro', ms: Math.round(performance.now() - t0) });
        // só o código e o começo da mensagem (sem nada do documento), para entender falhas
        console.warn('[leitura]', name, s || err?.code || '', String(err?.message || '').slice(0, 240));
        // modelo que não existe mais, ou resposta cortada/ilegível: tenta o próximo da lista
        if (modelMissing(err) || err instanceof SyntaxError) break;
        if (!transient(err)) throw explain(err);
        // resposta rápida de "ocupado": espera um pouco e repete; demorou e caiu: vai para o outro modelo
        if (attempt === 0 && (s === 429 || s === 503) && performance.now() - t0 < 20000) {
          await pause(2000 + Math.random() * 2000, signal);
          continue;
        }
        break;
      }
    }
  }
  throw explain(last);
}
