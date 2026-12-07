import type { DrugInteractionWarning, Medication } from '../types/pillbox';

interface DrugPairRule {
  id: string;
  groupA: string[];
  groupB: string[];
  severity: 'high' | 'moderate';
  title: string;
  description: string;
  recommendation: string;
}

interface FoodInteractionRule {
  id: string;
  drugs: string[];
  title: string;
  description: string;
  recommendation: string;
}

function normalizeDrugName(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function matchesAnyKeyword(medName: string, keywords: string[]): boolean {
  const norm = normalizeDrugName(medName);
  return keywords.some((kw) => norm.includes(kw));
}

const DRUG_PAIR_RULES: DrugPairRule[] = [
  {
    id: 'int-anticoag-nsaid',
    groupA: ['warfarina', 'acenocumarol', 'apixaban', 'rivaroxaban', 'dabigatran', 'clopidogrel', 'aspirina', 'acido acetilsalicilico'],
    groupB: ['ibuprofeno', 'naproxeno', 'diclofenaco', 'ketorolaco', 'meloxicam', 'celecoxib', 'piroxicam'],
    severity: 'high',
    title: 'Riesgo elevado de sangrado gastrointestinal',
    description: 'Combinar anticoagulantes o antiagregantes con antiinflamatorios (AINEs) aumenta el riesgo de hemorragia.',
    recommendation: 'Consultar con el médico antes de usar ambos juntos; evaluar alternativas analgésicas.',
  },
  {
    id: 'int-arb-nsaid',
    groupA: ['losartan', 'valsartan', 'telmisartan', 'enalapril', 'lisinopril', 'captopril', 'ramipril'],
    groupB: ['ibuprofeno', 'naproxeno', 'diclofenaco', 'ketorolaco', 'meloxicam', 'celecoxib'],
    severity: 'high',
    title: 'Posible reducción del efecto antihipertensivo y carga renal',
    description: 'Los antiinflamatorios (AINEs) pueden disminuir el control de la presión arterial y afectar la función renal en adultos mayores.',
    recommendation: 'Evitar automedicación con AINEs y revisar presión arterial con el médico tratante.',
  },
  {
    id: 'int-arb-potassium',
    groupA: ['losartan', 'valsartan', 'enalapril', 'lisinopril', 'espironolactona'],
    groupB: ['potasio', 'cloruro de potasio', 'espironolactona'],
    severity: 'moderate',
    title: 'Riesgo de potasio elevado (hiperpotasemia)',
    description: 'Estos medicamentos pueden elevar los niveles de potasio en sangre si se toman simultáneamente.',
    recommendation: 'Mantener controles periódicos de laboratorio según indicación médica.',
  },
  {
    id: 'int-omeprazol-clopidogrel',
    groupA: ['omeprazol', 'esomeprazol'],
    groupB: ['clopidogrel'],
    severity: 'high',
    title: 'Disminución de la eficacia de Clopidogrel',
    description: 'Omeprazol y Esomeprazol pueden reducir la activación de Clopidogrel y disminuir su protección cardiovascular.',
    recommendation: 'Consultar al médico por un protector gástrico compatible (como Pantoprazol).',
  },
  {
    id: 'int-levothyroxine-minerals',
    groupA: ['levotiroxina'],
    groupB: ['calcio', 'carbonato de calcio', 'hierro', 'sulfato ferroso', 'omeprazol', 'antiacido', 'sucralfato'],
    severity: 'moderate',
    title: 'Menor absorción de Levotiroxina',
    description: 'El calcio, hierro y algunos antiácidos reducen la absorción intestinal de la levotiroxina si se toman juntos.',
    recommendation: 'Separar la levotiroxina (en ayunas) al menos 4 horas del calcio o hierro.',
  },
  {
    id: 'int-benzo-opioid',
    groupA: ['clonazepam', 'alprazolam', 'diazepam', 'lorazepam', 'zolpidem'],
    groupB: ['tramadol', 'morfina', 'codeina', 'oxicodona', 'fentanilo'],
    severity: 'high',
    title: 'Riesgo de sedación excesiva y caídas',
    description: 'Combinar sedantes/benzodiacepinas con opioides aumenta el riesgo de somnolencia profunda, caídas y depresión respiratoria.',
    recommendation: 'Requiere supervisión médica estricta y revisión de dosis.',
  },
  {
    id: 'int-digoxin-diuretic',
    groupA: ['digoxina'],
    groupB: ['furosemida', 'hidroclorotiazida', 'clortalidona'],
    severity: 'moderate',
    title: 'Sensibilidad aumentada a Digoxina',
    description: 'Los diuréticos pueden bajar el potasio o magnesio y aumentar el riesgo de toxicidad por digoxina.',
    recommendation: 'Vigilar síntomas (náuseas, pulso irregular) y controles periódicos con el médico.',
  },
  {
    id: 'int-metformin-sulfonylurea',
    groupA: ['metformina'],
    groupB: ['glibenclamida', 'glimepirida', 'gliclazida', 'insulina'],
    severity: 'moderate',
    title: 'Vigilar episodios de hipoglucemia',
    description: 'La combinación de antidiabéticos requiere regularidad en comidas para evitar bajadas de azúcar.',
    recommendation: 'Tomar junto con alimentos y revisar signos de mareo o sudoración fría.',
  },
];

const FOOD_INTERACTION_RULES: FoodInteractionRule[] = [
  {
    id: 'food-statin-grapefruit',
    drugs: ['atorvastatina', 'simvastatina', 'lovastatina'],
    title: 'Precaución con toronja / pomelo',
    description: 'El jugo de toronja (pomelo) eleva los niveles de estatinas en sangre y aumenta el riesgo de dolor muscular.',
    recommendation: 'Evitar jugo o fruta de toronja durante el tratamiento.',
  },
  {
    id: 'food-levothyroxine-fasting',
    drugs: ['levotiroxina'],
    title: 'Tomar en ayunas sin café ni lácteos',
    description: 'El café, la fibra y los lácteos disminuyen significativamente la absorción de la levotiroxina.',
    recommendation: 'Tomar con agua 30–60 minutos antes del desayuno.',
  },
  {
    id: 'food-metformin-meals',
    drugs: ['metformina'],
    title: 'Tomar con comidas y evitar alcohol',
    description: 'Tomar Metformina con alimentos reduce molestias estomacales; el alcohol aumenta riesgo de acidosis láctica.',
    recommendation: 'Acompañar siempre con el desayuno o la cena.',
  },
  {
    id: 'food-warfarin-vitamin-k',
    drugs: ['warfarina', 'acenocumarol'],
    title: 'Mantener estable el consumo de hojas verdes (Vitamina K)',
    description: 'Cambios bruscos en espinaca, brócoli o acelga alteran el efecto anticoagulante (INR).',
    recommendation: 'Mantener una dieta constante y evitar cambios súbitos sin aviso médico.',
  },
];

/**
 * Checks active medications for known drug-drug and drug-food interactions.
 * Informational clinical decision aid — always paired with a medical disclaimer in UI.
 */
export function detectMedicationInteractions(
  medications: Pick<Medication, 'id' | 'name' | 'active'>[]
): DrugInteractionWarning[] {
  const activeMeds = medications.filter((m) => m.active && m.name.trim().length > 0);
  const warnings: DrugInteractionWarning[] = [];
  const seenIds = new Set<string>();

  // 1. Drug-drug pairs
  for (let i = 0; i < activeMeds.length; i++) {
    for (let j = i + 1; j < activeMeds.length; j++) {
      const a = activeMeds[i];
      const b = activeMeds[j];
      for (const rule of DRUG_PAIR_RULES) {
        const directMatch =
          matchesAnyKeyword(a.name, rule.groupA) && matchesAnyKeyword(b.name, rule.groupB);
        const reverseMatch =
          matchesAnyKeyword(a.name, rule.groupB) && matchesAnyKeyword(b.name, rule.groupA);
        if (directMatch || reverseMatch) {
          const uniqueId = `${rule.id}::${[a.id, b.id].sort().join('-')}`;
          if (!seenIds.has(uniqueId)) {
            seenIds.add(uniqueId);
            warnings.push({
              id: uniqueId,
              severity: rule.severity,
              medications: [a.name, b.name],
              title: rule.title,
              description: rule.description,
              recommendation: rule.recommendation,
            });
          }
        }
      }
    }
  }

  // 2. Drug-food cautions
  for (const med of activeMeds) {
    for (const rule of FOOD_INTERACTION_RULES) {
      if (matchesAnyKeyword(med.name, rule.drugs)) {
        const uniqueId = `${rule.id}::${med.id}`;
        if (!seenIds.has(uniqueId)) {
          seenIds.add(uniqueId);
          warnings.push({
            id: uniqueId,
            severity: 'food',
            medications: [med.name],
            title: `${med.name}: ${rule.title}`,
            description: rule.description,
            recommendation: rule.recommendation,
          });
        }
      }
    }
  }

  const order: Record<DrugInteractionWarning['severity'], number> = {
    high: 0,
    moderate: 1,
    food: 2,
  };
  return warnings.sort((a, b) => order[a.severity] - order[b.severity]);
}
