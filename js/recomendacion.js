// Recomendación del quiz: qué tan afín es cada perfume al perfil elegido.
// Usa las familias que usage.js detecta en las notas de cada perfume.
import { analyzeProduct } from './usage.js';

// Familias del quiz → familias de usage.js (con su peso)
const QUIZ_TO_NOTES = {
  citricos:   { citrico: 1 },
  florales:   { floral: 1 },
  dulces:     { dulce: 1, ambarado: 0.5 },
  amaderados: { amaderado: 1, cuero: 0.6, tabaco: 0.6, chipre: 0.6 },
  frescos:    { acuatico: 1, fresco: 1, verde: 0.5, citrico: 0.3 },
  herbales:   { aromatico: 1, verde: 1, fougere: 1 },
  especiados: { especiado: 1, oriental: 0.7 },
  frutales:   { frutal: 1 }
};

// La presencia elegida suma un poco a los perfumes de ese carácter
const INTENSITY_FAMILIES = {
  marcada:  ['oriental', 'especiado', 'ambarado', 'cuero', 'tabaco', 'dulce'],
  discreta: ['citrico', 'fresco', 'acuatico', 'almizcle', 'verde']
};
const INTENSITY_BONUS = 0.1;

// Reparto de las familias de un perfume (suman 1); vacío si no se reconocen notas
function familyShares(product, notes) {
  const source = notes && (notes.top || notes.heart || notes.base) ? notes : { heart: product.notesSummary };
  const scores = analyzeProduct(source).scores || {};
  const total = Object.values(scores).reduce((sum, n) => sum + n, 0);
  if (!total) return null;
  return Object.fromEntries(Object.entries(scores).map(([fam, n]) => [fam, n / total]));
}

// Afinidad de 0 a 1 por perfume. quizScores: puntaje de cada familia del quiz.
export function computeAffinity(products, notesById, quizScores, intensity) {
  const positive = Object.entries(quizScores).filter(([, n]) => n > 0);
  const quizTotal = positive.reduce((sum, [, n]) => sum + n, 0) || 1;
  const affinity = new Map();

  for (const p of products) {
    const shares = familyShares(p, notesById.get(p.id));
    if (!shares) { affinity.set(p.id, 0); continue; }

    let score = 0;
    for (const [quizFamily, weight] of positive) {
      const map = QUIZ_TO_NOTES[quizFamily] || {};
      const match = Object.entries(map).reduce((sum, [fam, w]) => sum + w * (shares[fam] || 0), 0);
      score += (weight / quizTotal) * Math.min(1, match);
    }
    const bonusFamilies = INTENSITY_FAMILIES[intensity] || [];
    score += INTENSITY_BONUS * bonusFamilies.reduce((sum, fam) => sum + (shares[fam] || 0), 0);

    affinity.set(p.id, Math.min(1, score));
  }
  return affinity;
}
