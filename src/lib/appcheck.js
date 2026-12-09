// App Check: prova para o Firebase que o pedido vem do nosso site (reCAPTCHA Enterprise,
// invisível para quem usa). Só é ligado quando alguém lê um orçamento ou abre um arquivo.
import { firebaseConfig, appCheckSiteKey } from '../firebase-config.js';

let ready = null;

const debugToken = () => (typeof self !== 'undefined' ? self.FIREBASE_APPCHECK_DEBUG_TOKEN : undefined);

export const appCheckEnabled = () => !!appCheckSiteKey || !!debugToken();

/** Inicia o App Check uma vez. Devolve o app do Firebase (ou null se estiver desligado). */
export function ensureAppCheck() {
  if (!ready) {
    ready = Promise.all([import('firebase/app'), import('firebase/app-check')]).then(([fb, ac]) => {
      const app = fb.getApps().length ? fb.getApp() : fb.initializeApp(firebaseConfig);
      if (!appCheckEnabled()) return { app, on: false };
      try {
        ac.initializeAppCheck(app, { provider: new ac.ReCaptchaEnterpriseProvider(appCheckSiteKey || 'debug'), isTokenAutoRefreshEnabled: false });
      } catch (err) {
        console.warn('[app check]', err?.message); // já iniciado nesta página
      }
      return { app, on: true };
    });
  }
  return ready;
}
