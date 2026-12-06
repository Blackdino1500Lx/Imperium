// Cuestionario olfativo: ocho pasos, un perfil recomendado y el catálogo ordenado según ese perfil.
import { escapeHtml } from './utils.js';
import { BUDGETS } from './filtros.js';
import { applyProfile } from './catalogo.js';

let config = {};
let quizIndex = 0;
let quizAnswers = {};

const FAMILY_LABELS = { citricos: 'Cítricos', florales: 'Florales', dulces: 'Dulces', amaderados: 'Amaderados', frescos: 'Frescos / acuáticos', herbales: 'Herbales', especiados: 'Especiados', frutales: 'Frutales' };

const ANY_BUDGET = 'cualquiera';

// scored: el paso suma puntos a las familias. Los pasos multiple aceptan varias respuestas (max = límite).
const QUIZ_STEPS = [
  { key: 'gender', title: '¿Buscas perfumes de hombre, mujer o unisex?', help: 'Puedes marcar una o varias opciones.', multiple: true, error: 'Marca al menos una opción para continuar.', options: [
    { value: 'Hombre', label: 'Hombre' },
    { value: 'Mujer', label: 'Mujer' },
    { value: 'Unisex', label: 'Unisex' }
  ] },
  { key: 'budget', title: '¿Qué rango de precio buscas?', help: 'Puedes marcar una o varias opciones.', multiple: true, error: 'Marca al menos una opción para continuar.', options: [
    ...Object.entries(BUDGETS).map(([value, b]) => ({ value, label: b.label })),
    { value: ANY_BUDGET, label: 'Cualquiera de las anteriores' }
  ] },
  { key: 'families', title: '¿Qué familias te gustan?', help: 'Elige de una a tres. Puedes combinar aromas distintos.', multiple: true, max: 3, error: 'Elige de una a tres familias para continuar.', options: Object.entries(FAMILY_LABELS).map(([value, label]) => ({ value, label, weights: {} })) },
  { key: 'sensation', title: '¿Qué sensación buscas?', scored: true, options: [
    { value: 'ligera', label: 'Ligera y limpia', weights: { frescos: 2, citricos: 1 } },
    { value: 'calida', label: 'Cálida y envolvente', weights: { dulces: 2, amaderados: 1 } },
    { value: 'suave', label: 'Suave y delicada', weights: { florales: 2, herbales: 1 } },
    { value: 'intensa', label: 'Intensa y profunda', weights: { especiados: 2, amaderados: 1 } },
    { value: 'vibrante', label: 'Vibrante y luminosa', weights: { frutales: 2, citricos: 1 } }
  ] },
  { key: 'personality', title: '¿Con qué personalidad te identificas?', scored: true, options: [
    { value: 'serena', label: 'Serena', weights: { herbales: 2, frescos: 1 } },
    { value: 'romantica', label: 'Romántica', weights: { florales: 2, dulces: 1 } },
    { value: 'segura', label: 'Segura', weights: { amaderados: 2, especiados: 1 } },
    { value: 'espontanea', label: 'Espontánea', weights: { frutales: 2, citricos: 1 } },
    { value: 'reservada', label: 'Reservada', weights: { amaderados: 1, herbales: 1 } }
  ] },
  { key: 'style', title: '¿Cuál es tu estilo?', scored: true, options: [
    { value: 'minimalista', label: 'Minimalista', weights: { frescos: 2, herbales: 1 } },
    { value: 'clasico', label: 'Clásico', weights: { amaderados: 2, florales: 1 } },
    { value: 'natural', label: 'Natural', weights: { herbales: 2, citricos: 1 } },
    { value: 'contemporaneo', label: 'Contemporáneo', weights: { frutales: 2, frescos: 1 } },
    { value: 'llamativo', label: 'Con presencia', weights: { especiados: 2, dulces: 1 } }
  ] },
  { key: 'occasion', title: '¿Cuándo lo usarías más?', scored: true, options: [
    { value: 'diario', label: 'Todos los días', weights: { frescos: 2, citricos: 1 } },
    { value: 'trabajo', label: 'Trabajo o estudio', weights: { herbales: 1, frescos: 1 } },
    { value: 'noche', label: 'Salidas de noche', weights: { especiados: 2, dulces: 1 } },
    { value: 'especial', label: 'Una ocasión especial', weights: { amaderados: 1, florales: 1 } },
    { value: 'airelibre', label: 'Al aire libre', weights: { citricos: 2, herbales: 1 } },
    { value: 'versatil', label: 'Distintas ocasiones', weights: { frescos: 1, amaderados: 1 } }
  ] },
  { key: 'intensity', title: '¿Cuánta presencia quieres?', options: [
    { value: 'discreta', label: 'Discreta, cerca de la piel', weights: {} },
    { value: 'equilibrada', label: 'Equilibrada', weights: {} },
    { value: 'marcada', label: 'Marcada', weights: {} }
  ] }
];

function quizLabel(key, value) {
  return QUIZ_STEPS.find(s => s.key === key)?.options.find(o => o.value === value)?.label || '';
}

function recommendProfile(answers) {
  const chosen = [...new Set(answers.families || [])].filter(f => Object.prototype.hasOwnProperty.call(FAMILY_LABELS, f));
  if (!chosen.length) throw new Error('Elige al menos una familia olfativa.');
  const scores = Object.fromEntries(Object.keys(FAMILY_LABELS).map(f => [f, 0]));
  chosen.forEach(f => scores[f] += 12);
  for (const step of QUIZ_STEPS.filter(s => s.scored || s.key === 'intensity')) {
    const option = step.options.find(o => o.value === answers[step.key]);
    if (!option) throw new Error('Completa todas las respuestas.');
    for (const [family, weight] of Object.entries(option.weights || {})) scores[family] += weight;
  }
  const order = Object.keys(scores).sort((a, b) => scores[b] - scores[a] || chosen.indexOf(a) - chosen.indexOf(b));
  const primary = order[0], secondary = order[1];
  const descriptions = {
    citricos: 'Un perfil luminoso, con una apertura cítrica.',
    florales: 'Un perfil floral, con un carácter suave y expresivo.',
    dulces: 'Un perfil dulce, de carácter cálido y envolvente.',
    amaderados: 'Un perfil amaderado, con profundidad y una base definida.',
    frescos: 'Un perfil fresco o acuático, de sensación limpia y ligera.',
    herbales: 'Un perfil herbal, con matices verdes y naturales.',
    especiados: 'Un perfil especiado, de carácter cálido y con presencia.',
    frutales: 'Un perfil frutal, con un carácter vivo y jugoso.'
  };
  const genders = answers.gender || [];
  const budgets = (answers.budget || []).filter(b => b !== ANY_BUDGET);
  return {
    primary, secondary, scores,
    // Las 3 opciones de género o "cualquiera" de precio equivalen a no filtrar
    genders: genders.length === 3 ? [] : genders,
    budgets: (answers.budget || []).includes(ANY_BUDGET) || budgets.length === Object.keys(BUDGETS).length ? [] : budgets,
    genderText: genders.join(', '),
    budgetText: (answers.budget || []).includes(ANY_BUDGET) ? 'Cualquier precio' : budgets.map(b => BUDGETS[b].label).join(', '),
    title: FAMILY_LABELS[primary] + ' con matices ' + FAMILY_LABELS[secondary].toLowerCase(),
    description: descriptions[primary],
    chosen: chosen.map(f => FAMILY_LABELS[f]).join(', '),
    intensity: quizLabel('intensity', answers.intensity),
    occasion: quizLabel('occasion', answers.occasion)
  };
}

function renderQuiz(direction = 1, focus = false) {
  const step = QUIZ_STEPS[quizIndex];
  const value = quizAnswers[step.key] || (step.multiple ? [] : '');
  
  const container = document.getElementById('quiz-step');
  container.innerHTML = '<fieldset class="quiz-fieldset"><legend id="quiz-question" tabindex="-1">' + step.title + '</legend><p id="quiz-help" class="quiz-help">' + (step.help || 'Elige la opción que mejor te represente.') + '</p><div class="quiz-options">' +
    step.options.map(o => '<label class="quiz-option"><input type="' + (step.multiple ? 'checkbox' : 'radio') + '" name="quiz-' + step.key + '" value="' + o.value + '" aria-describedby="quiz-help"' + ((step.multiple ? value.includes(o.value) : value === o.value) ? ' checked' : '') + '><span>' + o.label + '</span></label>').join('') +
    '</div></fieldset>';
    
  container.classList.remove('anim-slide-right', 'anim-slide-left');
  void container.offsetWidth;
  container.classList.add(direction === 1 ? 'anim-slide-right' : 'anim-slide-left');

  document.getElementById('profile-quiz').hidden = false;
  document.getElementById('quiz-result').hidden = true;
  document.getElementById('quiz-error').hidden = true;
  document.getElementById('quiz-progress').textContent = 'Paso ' + (quizIndex + 1) + ' de ' + QUIZ_STEPS.length;
  document.getElementById('quiz-back').hidden = quizIndex === 0;
  document.getElementById('quiz-next').textContent = quizIndex === QUIZ_STEPS.length - 1 ? 'Ver mi perfil' : 'Continuar';
  
  if (focus) document.getElementById('quiz-question').focus({ preventScroll: true });
}

function captureQuizAnswer() {
  const step = QUIZ_STEPS[quizIndex];
  const selected = [...document.getElementById('quiz-step').querySelectorAll('input:checked')].map(input => input.value);
  if (!selected.length || (step.max && selected.length > step.max)) {
    document.getElementById('quiz-error').textContent = step.error || 'Elige una opción para continuar.';
    document.getElementById('quiz-error').hidden = false;
    return false;
  }
  quizAnswers[step.key] = step.multiple ? selected : selected[0];
  return true;
}

async function renderProfileResult() {
  const profile = recommendProfile(quizAnswers);
  const nextButton = document.getElementById('quiz-next');
  nextButton.disabled = true; nextButton.textContent = 'Buscando perfumes...';
  let matches;
  try {
    matches = await applyProfile({
      quizScores: profile.scores,
      intensity: quizAnswers.intensity,
      genders: profile.genders,
      budgets: profile.budgets,
      summary: [profile.title, profile.genderText, profile.budgetText].filter(Boolean).join(' · ')
    });
  } catch (err) {
    console.error(err);
    matches = null;
  } finally {
    nextButton.disabled = false;
  }
  const message = 'Hola, Imperium. Mi perfil recomendado es ' + profile.title + '. Busco perfumes de: ' + profile.genderText + '. Presupuesto: ' + profile.budgetText + '. Familias: ' + profile.chosen + '. Sensación: ' + quizLabel('sensation', quizAnswers.sensation) + '. Personalidad: ' + quizLabel('personality', quizAnswers.personality) + '. Estilo: ' + quizLabel('style', quizAnswers.style) + '. Ocasión: ' + profile.occasion + '. Presencia: ' + profile.intensity + '. ¿Qué perfumes me recomiendan?';
  
  document.getElementById('profile-quiz').hidden = true;
  const resultContainer = document.getElementById('quiz-result');
  resultContainer.hidden = false;
  
  resultContainer.innerHTML =
    '<h3 id="quiz-result-title" tabindex="-1">' + escapeHtml(profile.title) + '</h3>' +
    '<p>' + escapeHtml(profile.description) + ' La familia principal sigue tus preferencias; los matices consideran la sensación, personalidad, estilo y ocasión que elegiste.</p>' +
    '<dl class="product-facts">' + [['Para', profile.genderText], ['Presupuesto', profile.budgetText], ['Tus familias', profile.chosen], ['Presencia', profile.intensity], ['Ocasión', profile.occasion]].map(([label, value]) => '<div class="fact-row"><dt>' + label + '</dt><dd>' + escapeHtml(value) + '</dd></div>').join('') + '</dl>' +
    matchesHtml(matches) +
    '<p>Este perfil orienta tu elección. Confirmamos contigo las notas, el tamaño y la disponibilidad de cada perfume.</p>' +
    '<div class="quiz-result-actions"><a class="button" href="#catalogo">' + (matches && matches.count ? 'Ver mis recomendaciones' : 'Ver catálogo') + '</a><a class="button ink" href="https://wa.me/' + String(config.whatsapp).replace(/\D/g, '') + '?text=' + encodeURIComponent(message) + '" target="_blank" rel="noopener noreferrer">Consultar mi perfil</a><button id="quiz-restart" class="text-button" type="button">Volver a responder</button></div>';
    
  resultContainer.classList.remove('anim-fade-in');
  void resultContainer.offsetWidth;
  resultContainer.classList.add('anim-fade-in');
    
  document.getElementById('quiz-result-title').focus({ preventScroll: true });
}

// Resumen de lo que el catálogo encontró para el perfil
function matchesHtml(matches) {
  if (!matches) return '';
  if (!matches.count) return '<p class="quiz-matches">No encontramos perfumes con ese género y presupuesto. Prueba con otras opciones o escríbenos y te ayudamos a buscar.</p>';
  return '<p class="quiz-matches">Encontramos <strong>' + matches.count + (matches.count === 1 ? ' perfume' : ' perfumes') + '</strong> para ti. El catálogo ya está ordenado según tu perfil' +
    (matches.top.length ? '; los más afines son ' + matches.top.map(p => '<strong>' + escapeHtml((p.brand + ' ' + p.name).trim()) + '</strong>').join(', ') : '') + '.</p>';
}

export function initQuiz(settings) {
  config = settings;
  
  // "Cualquiera de las anteriores" excluye los rangos de precio, y viceversa
  document.getElementById('quiz-step').addEventListener('change', event => {
    const input = event.target;
    if (input.name !== 'quiz-budget' || !input.checked) return;
    document.querySelectorAll('input[name="quiz-budget"]').forEach(other => {
      if (other !== input && (input.value === ANY_BUDGET || other.value === ANY_BUDGET)) other.checked = false;
    });
  });

  document.getElementById('profile-quiz').addEventListener('submit', event => {
    event.preventDefault();
    if (!captureQuizAnswer()) return;
    if (quizIndex < QUIZ_STEPS.length - 1) { 
      quizIndex++; 
      renderQuiz(1, true);
    } else {
      renderProfileResult();
    }
  });
  
  document.getElementById('quiz-back').addEventListener('click', () => {
    const step = QUIZ_STEPS[quizIndex];
    const selected = [...document.getElementById('quiz-step').querySelectorAll('input:checked')].map(i => i.value);
    quizAnswers[step.key] = step.multiple ? selected : (selected[0] || '');
    quizIndex = Math.max(0, quizIndex - 1);
    renderQuiz(-1, true);
  });
  
  document.getElementById('quiz-result').addEventListener('click', event => {
    if (event.target.closest('#quiz-restart')) { 
      quizAnswers = {}; 
      quizIndex = 0; 
      renderQuiz(1, true); 
    }
  });
  
  renderQuiz(1);
}