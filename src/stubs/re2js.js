// O Firestore só usa re2js nas consultas "pipeline" com expressões regulares,
// que este app não usa. Trocar pelo stub economiza ~150 KB no download.
export const RE2JS = {
  compile() {
    throw new Error('Expressões regulares em pipelines não estão disponíveis neste app.');
  },
};
