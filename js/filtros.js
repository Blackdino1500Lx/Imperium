// Filtros del catálogo: búsqueda sin tildes, criterios y orden.
import { normalize, fullName, getPresentations, effectivePrice } from './utils.js';

export const filters = { query: '', brand: '', category: '', availability: '', collection: '', sort: 'name-asc', priceMin: null, priceMax: null, profile: null };

// Rangos de presupuesto del quiz (precio que paga el cliente, con promoción incluida)
export const BUDGETS = {
  bajo:  { label: 'Menos de ₡25 000', min: 0, max: 24999 },
  medio: { label: 'De ₡25 000 a ₡40 000', min: 25000, max: 40000 },
  alto:  { label: 'Más de ₡40 000', min: 40001, max: Infinity }
};
export const collator = new Intl.Collator('es', { sensitivity: 'base', numeric: true });

const ALIASES = {
  'Yves Saint Laurent': ' YSL YVESSAINTLAURENT YVESSAINT',
  'Giorgio Armani': ' Armani',
  'Rabanne': ' Paco Rabanne',
  'Dolce & Gabbana': ' Dolce Gabana Dolce Gabbana DG',
  'Rasasi': ' Rasassi',
  'Bvlgari': ' Bvlgary',
  'Armaf': ' Armar',
  'Montblanc': ' Mont Blanc'
};

export function searchText(p) {
  // Solo busca en las notas si ya fueron cargadas en memoria (evita undefined)
  const notes = p.top ? [p.top, p.heart, p.base].filter(Boolean).join(' ') : '';
  const text = fullName(p) + ' ' + notes + ' ' + (p.notesSummary || '');
  return normalize(text + (ALIASES[p.brand] || ''));
}

export function selectProducts(items, state) {
  const words = normalize(state.query).split(' ').filter(Boolean);
  const selected = items.filter(p =>
    ((state.priceMin == null && state.priceMax == null) || matchesPrice(p, state.priceMin, state.priceMax))
    && words.every(w => searchText(p).includes(w))
    && (!state.brand || p.brand === state.brand)
    && (!state.category || (state.category === 'sin' ? !p.category : p.category === state.category))
    && (!state.availability || p.availability === state.availability)
    && (!state.collection || (p.collections && p.collections.includes(state.collection)))
    && matchesProfile(p, state.profile)
  );
  return selected.sort((a, b) => {
    if (state.sort === 'match' && state.profile) {
      const diff = (state.profile.affinity.get(b.id) || 0) - (state.profile.affinity.get(a.id) || 0);
      return diff || collator.compare(fullName(a), fullName(b));
    }
    if (state.sort.startsWith('price')) {
      // Se ordena por el precio más bajo que paga el cliente (con promoción incluida)
      if (!(a.minPrice > 0)) return b.minPrice > 0 ? 1 : collator.compare(fullName(a), fullName(b));
      if (!(b.minPrice > 0)) return -1;
      return (state.sort === 'price-asc' ? a.minPrice - b.minPrice : b.minPrice - a.minPrice) || collator.compare(fullName(a), fullName(b));
    }
    return (state.sort === 'name-desc' ? -1 : 1) * collator.compare(fullName(a), fullName(b)) || a.id.localeCompare(b.id);
  });
}

// Género y presupuesto elegidos en el quiz (vacío = sin restricción)
function matchesProfile(p, profile) {
  if (!profile) return true;
  if (profile.genders.length && !profile.genders.includes(p.category)) return false;
  if (profile.budgets.length && !profile.budgets.some(key => matchesPrice(p, BUDGETS[key].min, BUDGETS[key].max === Infinity ? null : BUDGETS[key].max))) return false;
  return true;
}

// ¿Alguna presentación del producto cae dentro del rango de precio (ya con promoción)?
function matchesPrice(p, min, max) {
  return getPresentations(p).some(pres => {
    const price = effectivePrice(pres);
    return price > 0 && (min == null || price >= min) && (max == null || price <= max);
  });
}

export function priceBounds(items) {
  let min = Infinity, max = -Infinity;
  for (const p of items) {
    for (const pres of getPresentations(p)) {
      const price = effectivePrice(pres);
      if (Number.isFinite(price) && price > 0) { min = Math.min(min, price); max = Math.max(max, price); }
    }
  }
  return min === Infinity ? { min: 0, max: 0, available: false } : { min, max, available: true };
}