// Configuração pública do app web no Firebase (projeto "orcamentos-sa").
// Esses valores não são segredos: quem protege os dados são as regras do Firestore
// (firestore.rules) e o link secreto de cada quadro.
export const firebaseConfig = {
  apiKey: 'AIzaSyAiNuDQOCIuqz5sJbuc_6kazqXQnCyfCi8',
  authDomain: 'orcamentos-sa.firebaseapp.com',
  projectId: 'orcamentos-sa',
  storageBucket: 'orcamentos-sa.firebasestorage.app',
  messagingSenderId: '701000016204',
  appId: '1:701000016204:web:7133a60a031b34f20f2fe9',
};

// Chave do site no reCAPTCHA Enterprise (pública, como as de cima). Com ela, o App Check
// prova para o Firebase que os pedidos vêm deste site — é o que protege a leitura com IA
// e os arquivos guardados. Vazia: leitura automática desligada (dá para digitar à mão).
export const appCheckSiteKey = '6Lf7y0IuAAAAADPYwjpGoE9W0lDNPTeP8eZH25rf';

// Quem atende a leitura com IA no Firebase AI Logic:
// 'developer' = Gemini Developer API (projetos novos pagam antes, com créditos no Google AI Studio);
// 'agent' = Agent Platform Gemini API (antigo Vertex AI), cobrada junto com o plano Blaze.
// Em uso: 'agent', com limite de gastos de R$ 20/mês no console (Utilização e faturamento).
export const aiProvider = 'agent';
