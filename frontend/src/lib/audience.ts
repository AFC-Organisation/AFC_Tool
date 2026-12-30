/**
 * Doelgroep en kanaal op het inschrijfformulier, en de normalisatie van die
 * antwoorden. Dezelfde regels gelden bij het bewaren en in de data-analyse, zodat
 * ook oudere en geïmporteerde inschrijvingen juist samen geteld worden.
 */
export type AudienceOption = {
  value: string;
  label?: string;
  /** Tussentitel in de keuzelijst. */
  group?: string;
};

export const OTHER = 'Andere';
export const NOT_A_STUDENT = 'Geen student';

type Institution = {
  name: string;
  /** Korte naam voor in grafieken. */
  short: string;
  /** Andere schrijfwijzen die mensen intypen. */
  aliases?: string[];
  /** Hoe de instelling haar afdelingen noemt; afwezig als ze er geen heeft. */
  unitLabel?: string;
  units?: string[];
};

/**
 * Instellingen met een campus in Gent. Namen en afdelingen zoals op de websites van
 * de instellingen zelf (nagekeken in december 2026).
 */
export const INSTITUTIONS: Institution[] = [
  {
    name: 'Universiteit Gent',
    short: 'UGent',
    aliases: ['UGent', 'Ghent University'],
    unitLabel: 'Faculteit',
    units: [
      'Bio-ingenieurswetenschappen',
      'Diergeneeskunde',
      'Economie en Bedrijfskunde',
      'Farmaceutische Wetenschappen',
      'Geneeskunde en Gezondheidswetenschappen',
      'Ingenieurswetenschappen en Architectuur',
      'Letteren en Wijsbegeerte',
      'Politieke en Sociale Wetenschappen',
      'Psychologie en Pedagogische Wetenschappen',
      'Recht en Criminologie',
      'Wetenschappen',
    ],
  },
  {
    name: 'Hogeschool Gent',
    short: 'HOGENT',
    aliases: ['HOGENT'],
    unitLabel: 'Departement',
    units: [
      'Bedrijf en Organisatie',
      'Biowetenschappen en Industriële Technologie',
      'Gezondheidszorg',
      'GO5',
      'IT en Digitale Innovatie',
      'Lerarenopleiding',
      'Omgeving',
      'Sociaal-Agogisch Werk',
      'School of Arts KASK & Conservatorium',
    ],
  },
  {
    name: 'Arteveldehogeschool',
    short: 'Artevelde',
    aliases: ['Artevelde', 'Artevelde University of Applied Sciences'],
    unitLabel: 'Expertisenetwerk',
    units: [
      'Business en Management',
      'Communicatie, Media en Design',
      'Gezondheid en Zorg',
      'Mens en Samenleving',
      'Onderwijs',
    ],
  },
  {
    name: 'Odisee',
    short: 'Odisee',
    aliases: ['Odisee Hogeschool', 'Hogeschool Odisee'],
    unitLabel: 'Interessegebied',
    units: [
      'Business en Management',
      'Digital',
      'Gezondheid en Zorg',
      'Landbouw, Voeding en Milieu',
      'Lerarenopleidingen',
      'Mens en Samenleving',
      'Technologie en Wetenschap',
    ],
  },
  {
    name: 'KU Leuven (Gent)',
    short: 'KU Leuven (Gent)',
    aliases: ['KUL', 'Katholieke Universiteit Leuven', 'KU Leuven Campus Gent'],
    unitLabel: 'Faculteit',
    units: ['Architectuur', 'Industriële Ingenieurswetenschappen'],
  },
  { name: 'LUCA School of Arts', short: 'LUCA', aliases: ['LUCA'] },
  { name: 'Vlerick Business School', short: 'Vlerick', aliases: ['Vlerick'] },
];

export const INSTITUTION_OPTIONS: AudienceOption[] = [
  ...INSTITUTIONS.map(({ name }) => ({ value: name })),
  { value: OTHER, label: 'Andere instelling' },
  { value: NOT_A_STUDENT, label: 'Ik ben geen student' },
];

/** Zelfde namen als in de studiejaargrafiek. Opties van één groep staan bij elkaar. */
export const STUDY_YEAR_OPTIONS: AudienceOption[] = [
  { value: 'Bachelor 1', group: 'Bachelor' },
  { value: 'Bachelor 2', group: 'Bachelor' },
  { value: 'Bachelor 3', group: 'Bachelor' },
  { value: 'Master 1', group: 'Master' },
  { value: 'Master 2', group: 'Master' },
  { value: 'Doctoraat', group: 'Doctoraat' },
  { value: 'Schakelprogramma', label: 'Schakel- of voorbereidingsprogramma', group: 'Overige' },
  { value: 'Graduaat', group: 'Overige' },
  { value: 'Postgraduaat', group: 'Overige' },
  { value: OTHER, group: 'Overige' },
];

export const CHANNEL_OPTIONS: AudienceOption[] = [
  { value: 'Instagram' },
  { value: 'LinkedIn' },
  { value: 'Facebook' },
  { value: 'WhatsApp' },
  { value: 'Vrienden of medestudenten' },
  { value: 'E-mail of nieuwsbrief' },
  { value: 'Affiche of flyer' },
  { value: 'Via een les of prof' },
  { value: 'Website van AFC' },
  { value: OTHER },
];

/** Suggesties bij Opleiding, en de schrijfwijze waaronder ze bewaard worden. */
const PROGRAMS: { name: string; aliases?: string[] }[] = [
  { name: 'Bestuurskunde en publiek management' },
  { name: 'Economische wetenschappen', aliases: ['EW'] },
  { name: 'Handelsingenieur', aliases: ['HIR', 'Handelsingenieurs'] },
  { name: 'Handelswetenschappen', aliases: ['HW'] },
  { name: 'Toegepaste economische wetenschappen', aliases: ['TEW'] },
];

export function programSuggestions(institution: string): string[] {
  return institution === 'Universiteit Gent' ? PROGRAMS.map((p) => p.name) : [];
}

export function findInstitution(name: string | null | undefined): Institution | undefined {
  const key = answerKey(name ?? '');
  if (!key) return undefined;
  return INSTITUTIONS.find((i) => [i.name, ...(i.aliases ?? [])].some((n) => answerKey(n) === key));
}

// ─── Normalisatie ─────────────────────────────────────────────────────────────

/** Vergelijkingssleutel: hoofdletters, accenten, spaties en leestekens tellen niet mee. */
export function answerKey(value: string): string {
  return value
    .normalize('NFD')
    .toLowerCase()
    .replace(/&/g, 'en')
    .replace(/[^\p{L}\p{N}]/gu, '');
}

/** Overtollige spaties en leestekens weg, eerste letter een hoofdletter. */
function tidy(value: string): string {
  const text = value
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.,;:-]+|[\s.,;:-]+$/g, '');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function normalizeInstitution(value: string): string {
  return findInstitution(value)?.name ?? tidy(value);
}

export function normalizeFaculty(value: string, institution?: string | null): string {
  const text = tidy(value.replace(/^\s*(faculteit|departement)\s+(van\s+)?(de\s+|het\s+)?/i, ''));
  const known = findInstitution(institution)?.units ?? INSTITUTIONS.flatMap((i) => i.units ?? []);
  return known.find((unit) => answerKey(unit) === answerKey(text)) ?? text;
}

export function normalizeProgram(value: string): string {
  const withoutDegree = value.replace(
    /^\s*(educatieve\s+)?(academische\s+|professionele\s+)?(bachelor|master|bsc|msc|ba|ma)\s+(of\s+science\s+)?((in|of)\s+)?((de|het|the)\s+)?/i,
    '',
  );
  let text = tidy(withoutDegree) || tidy(value);
  // Volledig in hoofdletters getypt; korte afkortingen blijven staan.
  if (text.length > 5 && text === text.toUpperCase()) text = tidy(text.toLowerCase());
  const key = answerKey(text);
  const known = PROGRAMS.find((p) => [p.name, ...(p.aliases ?? [])].some((n) => answerKey(n) === key));
  return known?.name ?? text;
}

/** Vaste keuze, of 'Andere: …' zodat eigen antwoorden in grafieken onder Andere vallen. */
function normalizeChoice(value: string, options: AudienceOption[]): string {
  const text = tidy(value.replace(/^\s*andere\s*:/i, ''));
  const known = options.find((o) => answerKey(o.value) === answerKey(text));
  return known?.value ?? `${OTHER}: ${text}`;
}

// ─── Labels voor de data-analyse ──────────────────────────────────────────────

function choiceLabel(value: string | null | undefined, options: AudienceOption[]): string {
  if (!value?.trim()) return '';
  if (/^\s*andere\s*:/i.test(value)) return OTHER;
  const text = tidy(value);
  return options.find((o) => answerKey(o.value) === answerKey(text))?.value ?? text;
}

export const channelLabel = (value?: string | null) => choiceLabel(value, CHANNEL_OPTIONS);
export const studyYearLabel = (value?: string | null) => choiceLabel(value, STUDY_YEAR_OPTIONS);
export const institutionLabel = (value?: string | null) => (value ? normalizeInstitution(value) : '');
export const programLabel = (value?: string | null) => (value ? normalizeProgram(value) : '');

/** Buiten UGent met de instelling erbij: namen als 'Gezondheid en Zorg' bestaan meermaals. */
export function facultyLabel(faculty?: string | null, institution?: string | null): string {
  if (!faculty?.trim()) return '';
  const name = normalizeFaculty(faculty, institution);
  if (!institution?.trim()) return name;
  const known = findInstitution(institution);
  if (known?.short === 'UGent') return name;
  return `${known?.short ?? tidy(institution)} · ${name}`;
}

// ─── Antwoorden van het formulier ─────────────────────────────────────────────

export type AudienceInput = {
  institution: string;
  institutionOther: string;
  faculty: string;
  facultyOther: string;
  studyProgram: string;
  studyYear: string;
  studyYearOther: string;
  channel: string;
  channelOther: string;
};

export type AudienceAnswers = {
  instelling: string;
  /** null wanneer de instelling geen faculteiten heeft. */
  faculteit: string | null;
  opleiding: string;
  studiejaar: string;
  kanaal: string;
};

export const MAX_ANSWER_LENGTH = 100;

/** Controleert en normaliseert de antwoorden; gooit een leesbare fout bij een ontbrekend veld. */
export function parseAudience(input: AudienceInput): AudienceAnswers {
  function choice(value: string, other: string, options: AudienceOption[], missing: string) {
    if (!options.some((o) => o.value === value)) throw new Error(missing);
    if (value !== OTHER) return value;
    if (!answerKey(other)) throw new Error('Vul in wat je bedoelt met ‘Andere’.');
    return other;
  }

  const institution = normalizeInstitution(
    choice(
      input.institution,
      input.institutionOther,
      INSTITUTION_OPTIONS,
      'Kies je onderwijsinstelling.',
    ),
  );
  const isStudent = institution !== NOT_A_STUDENT;

  let faculty: string | null = null;
  const units = INSTITUTIONS.find((i) => i.name === input.institution)?.units;
  if (units) {
    faculty = choice(
      input.faculty,
      input.facultyOther,
      [...units.map((value) => ({ value })), { value: OTHER }],
      'Kies je faculteit of departement.',
    );
  } else if (input.institution === OTHER && answerKey(input.faculty)) {
    faculty = input.faculty;
  }

  if (!answerKey(input.studyProgram)) throw new Error('Vul je opleiding in.');

  return {
    instelling: institution,
    faculteit: faculty ? normalizeFaculty(faculty, institution) : null,
    opleiding: normalizeProgram(input.studyProgram),
    studiejaar: isStudent
      ? normalizeChoice(
          choice(input.studyYear, input.studyYearOther, STUDY_YEAR_OPTIONS, 'Kies je studiejaar.'),
          STUDY_YEAR_OPTIONS,
        )
      : NOT_A_STUDENT,
    kanaal: normalizeChoice(
      choice(
        input.channel,
        input.channelOther,
        CHANNEL_OPTIONS,
        'Kies hoe je ons event gevonden hebt.',
      ),
      CHANNEL_OPTIONS,
    ),
  };
}
