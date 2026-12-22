// ECCC prints station names in capitals and drops apostrophes ("ST JOHN S A"). This makes them readable
// without changing which station they mean.

// Abbreviations that stay in capitals: agencies, station types, provinces and Roman numerals.
const KEEP_UPPER = new Set([
  'A', 'AAFC', 'AUT', 'BC', 'BCFS', 'BCHP', 'BCHPA', 'CCG', 'CDA', 'CDF', 'CFB', 'CS', 'GSN', 'HQ', 'IHD', 'IV', 'LOR', 'MAFRI',
  'MOE', 'MRC', 'MTRCA', 'N', 'NL', 'ON', 'PC', 'PCC', 'PFRA', 'RBG', 'RCS', 'RF', 'S', 'SAR', 'SK', 'SPC', 'STP', 'TP', 'TS',
  'U', 'UBC', 'WPCC', 'WPCP', 'WWTP', 'XII', 'M',
]);

// Small words that are lower case inside a name.
const SMALL = new Set(['DE', 'DU', 'DES', 'LA', 'AU', 'AUX', 'D', 'OF']);

// Names the rules below cannot get right on their own.
const EXACT = {
  'BRATT S LAKE CLIMATE': "Bratt's Lake Climate",
  'CALGARY INT L CS': "Calgary Int'l CS",
  'HALIFAX STANFIELD INT L A': "Halifax Stanfield Int'l A",
  'OTTAWA MACDONALD-CARTIER INT L A': "Ottawa Macdonald-Cartier Int'l A",
  'L ACADIE': "L'Acadie",
  'L ASSOMPTION': "L'Assomption",
  'LAC LA BICHE CLIMATE': 'Lac La Biche Climate',
  'MARY S HARBOUR A': "Mary's Harbour A",
  'MONCTON GREATER MONCTON ROMEO LEBLANC INTL A': 'Moncton Greater Moncton Romeo LeBlanc Intl A',
  'OOTSA LAKESKINS LAKE CLIMATE': 'Ootsa Lake Skins Lake Climate',
  'PETERBOROUGH TRENTU FARM': 'Peterborough TrentU Farm',
  'ST ISIDORE D AUCKLAND': "St Isidore d'Auckland",
  'ST JOHN S A': "St John's A",
  'ST JOHNS WEST CLIMATE': "St John's West Climate",
  'VAL-D OR': "Val-d'Or",
};

const capital = (word) => {
  const lower = word.toLowerCase();
  if (/^mc[a-z]{3}/.test(lower)) return `Mc${lower.charAt(2).toUpperCase()}${lower.slice(3)}`;
  return lower.charAt(0).toUpperCase() + lower.slice(1);
};

/** "RIVIERE-DU-LOUP" -> "Riviere-du-Loup", "KELOWNA A" -> "Kelowna A" */
export function stationName(printed) {
  const exact = EXACT[printed];
  if (exact) return exact;
  return printed
    .replace(/(\S)\(/g, '$1 (')
    .split(/([\s\-(),.]+)/)
    .map((part, i) => {
      if (i % 2 === 1 || part === '') return part;
      if (i > 0 && SMALL.has(part)) return part.toLowerCase();
      if (KEEP_UPPER.has(part)) return part;
      return capital(part);
    })
    .join('');
}
