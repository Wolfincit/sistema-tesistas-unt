/**
 * Detector automático de género gramatical (masculino / femenino) a partir del nombre del tesista.
 * Soporta tanto el formato del padrón UNT ("APELLIDO1 APELLIDO2 NOMBRE1 [NOMBRE2]")
 * como el orden usual ("NOMBRE1 [NOMBRE2] APELLIDO1 [APELLIDO2]").
 */

export type GeneroPersona = 'masculino' | 'femenino';

const PARTICULAS_IGNORAR = new Set([
  'de',
  'del',
  'la',
  'las',
  'los',
  'san',
  'santa',
  'y',
  'e',
  'i',
  'mc',
  'mac',
  'van',
  'von',
  'da',
  'do',
  'dos',
  'el'
]);

// Nombres de pila masculinos frecuentes en Perú / Trujillo (incluye nombres de origen inglés y compuestos)
const NOMBRES_MASCULINOS = new Set([
  'aaron', 'abel', 'abraham', 'adan', 'adolfo', 'adrian', 'agustin', 'alan', 'alberto',
  'aldo', 'alejandro', 'alex', 'alexander', 'alexis', 'alfonso', 'alfredo', 'alonso',
  'alvaro', 'amador', 'amadeo', 'anibal', 'anderson', 'andre', 'andres', 'angel',
  'angelo', 'anthony', 'antony', 'antonio', 'armando', 'arnold', 'arturo', 'augusto',
  'axel', 'baltazar', 'benito', 'benjamin', 'bernardo', 'bill', 'bryan', 'brayan',
  'bruno', 'byron', 'camilo', 'carlos', 'cesar', 'christian', 'christopher', 'claudio',
  'clemente', 'clinton', 'cristian', 'cristhian', 'cristobal', 'damian', 'daniel',
  'danilo', 'dante', 'dario', 'darwin', 'david', 'denis', 'dennis', 'derek', 'diego',
  'domingo', 'edgar', 'edgardo', 'edinson', 'edison', 'edmundo', 'edson', 'eduardo',
  'edward', 'edwin', 'efrain', 'elias', 'eliseo', 'elmer', 'elmo', 'elvis', 'emanuel',
  'emerson', 'emiliano', 'emilio', 'emmanuel', 'enrique', 'enzo', 'eric', 'erick',
  'erik', 'ernesto', 'esteban', 'eugenio', 'ever', 'fabian', 'fabricio', 'fabrizio',
  'federico', 'felipe', 'felix', 'fermin', 'fernando', 'fidel', 'flavio', 'francisco',
  'franco', 'frank', 'franklin', 'freddy', 'fredy', 'gabriel', 'gael', 'genaro',
  'george', 'gerardo', 'german', 'gerson', 'gian', 'giancarlo', 'gianfranco',
  'gianmarco', 'gianpiero', 'gilberto', 'giovanni', 'gonzalo', 'gregorio', 'guillermo',
  'gustavo', 'harold', 'hector', 'henry', 'heriberto', 'hernan', 'homero', 'horacio',
  'hugo', 'humberto', 'ian', 'ignacio', 'isaac', 'isaias', 'ismael', 'israel', 'ivan',
  'jacobo', 'jaime', 'jair', 'jairo', 'james', 'jancarlo', 'janpier', 'javier', 'jean',
  'jeancarlo', 'jeanpaul', 'jeanpierre', 'jefferson', 'jeremy', 'jerson', 'jesus',
  'jhon', 'jhonatan', 'jhonathan', 'jhonny', 'jhony', 'jimmy', 'joaquin', 'joel',
  'johan', 'john', 'johnny', 'jonatan', 'jonathan', 'jordan', 'jorge', 'jose', 'joseph',
  'joshua', 'josias', 'josue', 'juan', 'julian', 'julio', 'junior', 'justo', 'kenny',
  'kenyi', 'kevin', 'lazaro', 'leandro', 'lenin', 'leo', 'leon', 'leonardo', 'leonel',
  'liam', 'lorenzo', 'lucas', 'luciano', 'lucio', 'luis', 'manuel', 'marcelo', 'marco',
  'marcos', 'mariano', 'mario', 'marlon', 'martin', 'mateo', 'matias', 'mauricio',
  'mauro', 'max', 'maximiliano', 'maximo', 'michael', 'miguel', 'milton', 'moises',
  'nahum', 'nelson', 'nestor', 'nicolas', 'nilton', 'noe', 'noel', 'norberto', 'octavio',
  'omar', 'orlando', 'oscar', 'osvaldo', 'oswaldo', 'pablo', 'paolo', 'pascual',
  'patricio', 'patrick', 'paul', 'pedro', 'percy', 'peter', 'piero', 'pierre', 'pool',
  'rafael', 'ramiro', 'ramon', 'raul', 'reinaldo', 'renato', 'rene', 'renzo', 'reynaldo',
  'reyson', 'ricardo', 'richard', 'rick', 'ricky', 'robert', 'roberto', 'robin',
  'rodolfo', 'rodrigo', 'roger', 'rolando', 'roman', 'romario', 'romel', 'romulo',
  'ronald', 'ronaldo', 'roy', 'ruben', 'rudy', 'salvador', 'samuel', 'sandro',
  'santiago', 'santos', 'saul', 'sebastian', 'segundo', 'sergio', 'simon', 'steven',
  'stiven', 'teodoro', 'thiago', 'tiago', 'tomas', 'ulises', 'valentin', 'valerio',
  'vicente', 'victor', 'walter', 'wilder', 'wilfredo', 'william', 'williams', 'wilmer',
  'wilson', 'yair', 'yan', 'yeferson', 'yerson', 'yoel', 'yordan', 'yordy'
]);

// Nombres de pila femeninos frecuentes en Perú / Trujillo (incluye terminados en consonante o -y/-e/-i)
const NOMBRES_FEMENINOS = new Set([
  'abigail', 'adela', 'adriana', 'agustina', 'aida', 'alejandra', 'alessandra', 'alicia',
  'alison', 'allison', 'alma', 'alondra', 'amalia', 'amanda', 'amelia', 'ana', 'anabel',
  'anabella', 'anahi', 'anali', 'analy', 'andrea', 'angela', 'angelica', 'angelina',
  'angie', 'anita', 'antonella', 'araceli', 'aracely', 'ariana', 'arianna', 'ashley',
  'astrid', 'aurora', 'azucena', 'barbara', 'beatriz', 'belen', 'berenice', 'bertha',
  'betsabe', 'betsy', 'betty', 'bianca', 'blanca', 'brenda', 'briggitte', 'brigitte',
  'camila', 'candela', 'carla', 'carmen', 'carol', 'carolina', 'catalina', 'catherine',
  'cecilia', 'celeste', 'celia', 'cindy', 'cinthia', 'cinthya', 'clara', 'claudia',
  'clelia', 'consuelo', 'cristina', 'cynthia', 'daisy', 'dalila', 'damaris', 'daniela',
  'danitza', 'danna', 'dayana', 'dayanna', 'debora', 'deborah', 'deisy', 'delia',
  'denise', 'denisse', 'deysi', 'diana', 'dina', 'dolores', 'dora', 'doris', 'edith',
  'elena', 'eliana', 'elisa', 'elisabeth', 'elizabeth', 'elsa', 'elvira', 'emilia',
  'emily', 'erica', 'ericka', 'erika', 'esmeralda', 'esperanza', 'estefani', 'estefania',
  'estefany', 'estela', 'ester', 'esther', 'estrella', 'eugenia', 'eva', 'evelin',
  'evelyn', 'fabiana', 'fabiola', 'fatima', 'fernanda', 'fiorela', 'fiorella', 'flor',
  'florencia', 'francesca', 'francisca', 'gabriela', 'gaby', 'genesis', 'georgina',
  'geraldine', 'gianella', 'gianina', 'gina', 'gisela', 'giselle', 'gladys', 'gloria',
  'grace', 'graciela', 'grecia', 'greysi', 'guadalupe', 'heidi', 'heidy', 'helen',
  'helena', 'hilda', 'iliana', 'ines', 'ingrid', 'irene', 'iris', 'irma', 'isabel',
  'isabella', 'isabela', 'ivanna', 'ivette', 'ivonne', 'jackeline', 'jacqueline',
  'janet', 'janeth', 'jaqueline', 'jazmin', 'jenifer', 'jennifer', 'jenny', 'jessica',
  'jimena', 'joana', 'jocelyn', 'johana', 'johanna', 'josefa', 'josefina', 'joselyn',
  'juana', 'judith', 'julia', 'juliana', 'julissa', 'karen', 'karin', 'karina', 'karla',
  'katerin', 'katerine', 'katherin', 'katherine', 'kathy', 'katia', 'katty', 'katy',
  'katya', 'keiko', 'kelly', 'keyla', 'kiara', 'kimberly', 'lady', 'laura', 'leidy',
  'leslie', 'lesly', 'leticia', 'leydi', 'leydy', 'lia', 'lidia', 'liliana', 'lina',
  'linda', 'lisbet', 'lisbeth', 'liset', 'liseth', 'liz', 'lizbet', 'lizbeth', 'lizet',
  'lizeth', 'lorena', 'lourdes', 'lucero', 'lucia', 'luciana', 'luisa', 'luz', 'lydia',
  'magali', 'magaly', 'magdalena', 'maite', 'marcela', 'margarita', 'maria', 'mariana',
  'maribel', 'maricarmen', 'maricielo', 'maricruz', 'mariel', 'mariela', 'mariella',
  'marilu', 'marina', 'marisol', 'maritza', 'marta', 'martha', 'mary', 'mayra',
  'melanie', 'melany', 'melina', 'melisa', 'melissa', 'mercedes', 'mia', 'micaela',
  'michel', 'michelle', 'milagros', 'milena', 'mirella', 'miriam', 'mirian', 'mirtha',
  'monica', 'myriam', 'nadia', 'nancy', 'naomi', 'natalia', 'nataly', 'nathaly',
  'nayeli', 'nayely', 'nelida', 'nicole', 'noelia', 'noemi', 'nora', 'norma', 'nuria',
  'olga', 'olivia', 'paloma', 'pamela', 'paola', 'patricia', 'paula', 'paulina',
  'pierina', 'pilar', 'priscila', 'priscilla', 'raquel', 'rebeca', 'regina', 'renata',
  'rocio', 'romina', 'rosa', 'rosalia', 'rosario', 'rosmery', 'roxana', 'rubi', 'ruby',
  'ruth', 'sabrina', 'salome', 'samanta', 'samantha', 'sandra', 'sara', 'sarahi',
  'scarlett', 'seidy', 'selena', 'selene', 'sharon', 'sheila', 'sheyla', 'shirley',
  'silvana', 'silvia', 'sofia', 'sol', 'soledad', 'sonia', 'stefania', 'stefany',
  'stephanie', 'stephany', 'susan', 'susana', 'tamara', 'tania', 'tanya', 'tatiana',
  'teresa', 'thalia', 'valeria', 'valerie', 'valery', 'vanesa', 'vanessa', 'veronica',
  'victoria', 'vilma', 'violeta', 'virginia', 'viviana', 'wendy', 'ximena', 'xiomara',
  'yadhira', 'yadira', 'yamile', 'yamileth', 'yanet', 'yaneth', 'yaritza', 'yasmin',
  'yazmin', 'yesenia', 'yessenia', 'yessica', 'yohana', 'yolanda', 'yoselin', 'yoselyn',
  'yudith', 'yuliana', 'yulissa', 'zulema'
]);

function normalizarToken(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
}

function clasificarPorTerminacion(token: string): GeneroPersona | null {
  if (!token || token.length < 3) return null;
  // Terminaciones típicas femeninas en español / nombres modernos peruanos
  if (token.endsWith('a')) {
    // Excepciones masculinas terminadas en -a
    if (/(ua|luca|borja|ismael|ezra|noa)$/.test(token)) return 'masculino';
    return 'femenino';
  }
  if (/(eth|ith|ely|aly|ily|any|eny|iny|yn|elle|ette|ine|ise|bel|sol|luz|flor)$/.test(token)) {
    return 'femenino';
  }
  if (/(o|os|or|on|er|el|an|in|en|un|ck|rk|ld|rd|rt|st|nd|nt)$/.test(token)) {
    return 'masculino';
  }
  return null;
}

/**
 * Detecta automáticamente si un nombre completo corresponde a 'masculino' o 'femenino'.
 * Prioriza los tokens de nombre de pila en formato UNT (APELLIDO1 APELLIDO2 NOMBRE1 NOMBRE2)
 * y también soporta formato estándar (NOMBRE1 NOMBRE2 APELLIDO1 APELLIDO2).
 */
export function detectarGeneroPorNombre(nombreCompleto?: string | null): GeneroPersona {
  const tokens = String(nombreCompleto || '')
    .trim()
    .split(/\s+/)
    .map(normalizarToken)
    .filter((t) => t.length >= 2 && !PARTICULAS_IGNORAR.has(t));

  if (tokens.length === 0) return 'masculino';

  // Orden de prioridad para buscar el nombre de pila:
  // En formato UNT ("SEGOVIA BENITES RICK HUGO"), los nombres están en índices 2..n.
  // Si ahí no hay match en diccionario, revisamos índices 0..1 (formato "JESSICA CORREA MENDOZA").
  const ordenIndices: number[] = [];
  if (tokens.length >= 3) {
    for (let i = 2; i < tokens.length; i++) ordenIndices.push(i);
    ordenIndices.push(0, 1);
  } else {
    for (let i = 0; i < tokens.length; i++) ordenIndices.push(i);
  }

  // 1) Coincidencia directa en diccionarios de nombres de pila
  for (const idx of ordenIndices) {
    const t = tokens[idx];
    const esF = NOMBRES_FEMENINOS.has(t);
    const esM = NOMBRES_MASCULINOS.has(t);
    if (esF && !esM) return 'femenino';
    if (esM && !esF) return 'masculino';
  }

  // 2) Heurística por terminación en el token más probable de primer nombre
  const candidatoNombre = tokens.length >= 3 ? tokens[2] : tokens[0];
  const heuristica = clasificarPorTerminacion(candidatoNombre);
  if (heuristica) return heuristica;

  return 'masculino';
}

/**
 * Devuelve la etiqueta gramatical correcta ("del Bachiller", "de la Bachiller",
 * "de los Bachilleres", "de las Bachilleres") para flyers, correos y WhatsApp.
 */
export function resolverTratamientoBachiller(params: {
  tesistaNombre?: string;
  tesista2Nombre?: string;
  genero1?: GeneroPersona;
  genero2?: GeneroPersona;
}): {
  esPareja: boolean;
  genero1: GeneroPersona;
  genero2?: GeneroPersona;
  ambasFemenino: boolean;
  esFemeninoSingular: boolean;
  deBachillerMayus: string;
  deBachillerOracion: string;
} {
  const n1 = String(params.tesistaNombre || '').trim();
  const n2 = String(params.tesista2Nombre || '').trim();
  const esPareja = Boolean(n2);
  const g1: GeneroPersona = params.genero1 || detectarGeneroPorNombre(n1);
  const g2: GeneroPersona | undefined = esPareja
    ? params.genero2 || detectarGeneroPorNombre(n2)
    : undefined;

  const ambasFemenino = esPareja && g1 === 'femenino' && g2 === 'femenino';
  const esFemeninoSingular = !esPareja && g1 === 'femenino';

  const deBachillerMayus = esPareja
    ? ambasFemenino
      ? 'DE LAS BACHILLERES:'
      : 'DE LOS BACHILLERES:'
    : esFemeninoSingular
      ? 'DE LA BACHILLER:'
      : 'DEL BACHILLER:';

  const deBachillerOracion = esPareja
    ? ambasFemenino
      ? 'de las Bachilleres'
      : 'de los Bachilleres'
    : esFemeninoSingular
      ? 'de la Bachiller'
      : 'del Bachiller';

  return {
    esPareja,
    genero1: g1,
    genero2: g2,
    ambasFemenino,
    esFemeninoSingular,
    deBachillerMayus,
    deBachillerOracion
  };
}
