/**
 * The SharePoint lists RönneKoll uses, keyed by an internal id.
 * Rows are normalised to objects keyed by the column *display name*
 * (e.g. "Serienummer", "Återlämnad"), so code never depends on SharePoint
 * internal names like field_2 or _x00c5_terl_x00e4_mnad.
 */

export const LISTS = {
  enheter: 'Enheter',
  elever: 'Elever',
  personal: 'Personal',
  tilldelningar: 'Tilldelningar',
  aterlamningar: 'Återlämningar',
  utlaningar: 'Utlåningar',
  felanmalningar: 'Felanmälningar',
  inventeringar: 'Inventeringar',
  inventeringsrader: 'InventeringsRader',
  aktivitetslogg: 'Aktivitetslogg',
  losenord: 'Losenordsbegaran',
  skolarenden: 'List av felanmälan vaktmästare',
  brandslackare: 'Brandslackare',
  brandkontroller: 'Brandkontroller',
  reparationer: 'Reparationer',
  personaltilldelningar: 'PersonalTilldelningar',
} as const;

export type ListKey = keyof typeof LISTS;

/** Other names a list may have, tried first. */
export const LIST_ALIASES: Partial<Record<ListKey, string[]>> = { enheter: ['Enheter_1'] };

export interface Row {
  _id: string;
  _created: string;
  _modified: string;
  // Column values keyed by display name
  [column: string]: unknown;
}

export type Data = Record<ListKey, Row[]>;

/** A Row with the `id` DataTable needs. */
export type TRow = Row & { id: string };
export const withId = (rows: Row[]): TRow[] => rows.map((r) => ({ ...r, id: r._id }));

export const EMPTY_DATA: Data = {
  enheter: [],
  elever: [],
  personal: [],
  tilldelningar: [],
  aterlamningar: [],
  utlaningar: [],
  felanmalningar: [],
  inventeringar: [],
  inventeringsrader: [],
  aktivitetslogg: [],
  losenord: [],
  skolarenden: [],
  brandslackare: [],
  brandkontroller: [],
  reparationer: [],
  personaltilldelningar: [],
};

/* ---------- Device status ---------- */

/**
 * THE list of device statuses — dropdowns, filters, stat cards and colours all read from here.
 * Matches the Status choices in SharePoint (Tillgänglig, Tilldelad, Trasig, Under reparation, Låst, Saknad,
 * Stulen, Skrotad). "Utlånad – tillfälligt" is shown for devices on a temporary loan (legacy value "Utlånad").
 */
export const DEVICE_STATUSES = [
  'Tillgänglig',
  'Tilldelad',
  'Utlånad – tillfälligt',
  'Trasig',
  'Under reparation',
  'Låst',
  'Saknad',
  'Stulen',
  'Skrotad',
] as const;
export type DeviceStatus = (typeof DEVICE_STATUSES)[number];

/** Statuses you can pick by hand in dropdowns (Utlånad follows the loans list). */
export const PICKABLE_STATUSES: DeviceStatus[] = ['Tillgänglig', 'Tilldelad', 'Trasig', 'Under reparation', 'Låst', 'Saknad', 'Stulen', 'Skrotad'];

/** Agandetyp values that mean "not assigned to anyone" — Tillgänglig + one of these = ledig. */
export const UNASSIGNED_AGANDE = ['Ej tilldelad', 'Klassuppsättning'];

/** Values stored in SharePoint that differ from the UI label (kept for compatibility with the teacher app). */
const STORED_TO_UI: Record<string, DeviceStatus> = {
  Scrapped: 'Skrotad',
  Kasserad: 'Skrotad',
  Saknas: 'Saknad',
  Utlånad: 'Utlånad – tillfälligt',
  'Utlånad - tillfälligt': 'Utlånad – tillfälligt',
};
const UI_TO_STORED: Partial<Record<DeviceStatus, string>> = {
  'Utlånad – tillfälligt': 'Utlånad',
};

/**
 * Stored value → status. Never guesses "Tillgänglig" for a value it doesn't know: an unknown or empty status stays
 * as it is, so it is not counted as available.
 */
export function deviceStatus(raw: unknown): DeviceStatus {
  const s = String(raw ?? '').trim();
  if ((DEVICE_STATUSES as readonly string[]).includes(s)) return s as DeviceStatus;
  return STORED_TO_UI[s] ?? (s as DeviceStatus);
}

export function storedDeviceStatus(s: DeviceStatus): string {
  return UI_TO_STORED[s] ?? s;
}

/** Statuses that disconnect a device from its student. */
export const DISCONNECTING: DeviceStatus[] = ['Trasig', 'Under reparation', 'Skrotad', 'Saknad', 'Stulen'];

/* ---------- Helpers ---------- */

export const str = (v: unknown) => (v == null ? '' : String(v));

/** Yes/No stored as Choice ("Ja"/"Nej") or boolean. */
export const yes = (v: unknown) => v === true || str(v).toLowerCase() === 'ja' || str(v).toLowerCase() === 'yes';

/* ---------- Brandsläckare ---------- */

/** Lists RönneKoll can create itself (Inställningar → Skapa listor). Columns use ASCII internal names. */
export const PROVISION: Partial<Record<ListKey, { description: string; columns: { name: string; type: 'text' | 'note' | 'date' | 'choice' | 'number'; choices?: string[] }[] }>> = {
  brandslackare: {
    description: 'Brandsläckare på skolan (RönneKoll). Title = nummer, t.ex. BS-03.',
    columns: [
      { name: 'Plats', type: 'text' },
      { name: 'PlatsDetalj', type: 'text' },
      { name: 'Typ', type: 'choice', choices: ['Pulver 6 kg', 'Pulver 2 kg', 'Kolsyra 5 kg', 'Kolsyra 2 kg', 'Skum 6 l', 'Skum 9 l', 'Vatten 9 l', 'Brandfilt'] },
      { name: 'GiltigTill', type: 'date' },
      { name: 'SenasteService', type: 'date' },
      { name: 'Serviceforetag', type: 'text' },
      { name: 'Status', type: 'choice', choices: ['OK', 'Fel anmält', 'Byte beställt'] },
      { name: 'Anteckningar', type: 'note' },
    ],
  },
  brandkontroller: {
    description: 'Månadskontroller och händelser för brandsläckare (RönneKoll).',
    columns: [
      { name: 'BrandslackareNr', type: 'text' },
      { name: 'Datum', type: 'date' },
      { name: 'Resultat', type: 'choice', choices: ['OK', 'Fel', 'Service', 'Utbytt', 'Byte beställt'] },
      { name: 'Felorsak', type: 'text' },
      { name: 'Beskrivning', type: 'note' },
      { name: 'UtfordAv', type: 'text' },
    ],
  },
  personaltilldelningar: {
    description: 'Personalens enheter (mobil, PC …) med kontrakt. Skilt från elevernas Tilldelningar. En rad per utlämning; aktiv = senaste raden per EnhetID med Återlämnad = Nej.',
    columns: [
      { name: 'EnhetID', type: 'text' },
      { name: 'AssetID', type: 'text' },
      { name: 'Enhetstyp', type: 'choice', choices: ['Mobil', 'PC', 'iPad', 'Övrigt'] },
      { name: 'Modell', type: 'text' },
      { name: 'PersonalNamn', type: 'text' },
      { name: 'PersonalEpost', type: 'text' },
      { name: 'Mobilnummer', type: 'text' },
      { name: 'Tilldelningsdatum', type: 'date' },
      { name: 'Återlämnad', type: 'choice', choices: ['Ja', 'Nej'] },
      { name: 'Återlämningsdatum', type: 'date' },
      { name: 'SignaturStatus', type: 'choice', choices: ['Väntar', 'Signerad'] },
      { name: 'SignaturDatum', type: 'date' },
      { name: 'KontraktURL', type: 'text' },
      { name: 'Anteckningar', type: 'note' },
    ],
  },
  reparationer: {
    description: 'Enheter som skickats på reparation eller garanti (RönneKoll). En rad per enhet och utskick.',
    columns: [
      { name: 'EnhetID', type: 'text' },
      { name: 'FelanmalanID', type: 'text' },
      { name: 'Kollinummer', type: 'text' },
      { name: 'Leverantor', type: 'choice', choices: ['HP garanti', 'Atea', 'Annan'] },
      { name: 'Arendenummer', type: 'text' },
      { name: 'Skickad', type: 'date' },
      { name: 'Mottagen', type: 'date' },
      { name: 'Status', type: 'choice', choices: ['Skickad på reparation', 'Mottagen – reparerad', 'Mottagen – ej reparerad'] },
      { name: 'Atgard', type: 'note' },
    ],
  },
};

/** Columns RönneKoll needs in lists that already exist (checked, never created automatically). */
export const REQUIRED_COLUMNS: Partial<Record<ListKey, { name: string; type: string }[]>> = {
  personal: [{ name: 'Mobilnummer', type: 'Single line of text' }],
};

export const STAFF_DEVICE_TYPES = ['Mobil', 'PC', 'iPad', 'Övrigt'];

export const REPAIR_OUT = 'Skickad på reparation';
export const REPAIR_FIXED = 'Mottagen – reparerad';
export const REPAIR_NOT_FIXED = 'Mottagen – ej reparerad';
export const SUPPLIERS = ['HP garanti', 'Atea', 'Annan'];

export const EXT_STATUSES = ['OK', 'Går ut snart', 'Utgången', 'Fel anmält', 'Byte beställt'] as const;
export type ExtStatus = (typeof EXT_STATUSES)[number];
export const EXT_REASONS = ['Visaren ej i grönt', 'Plomb eller sprint bruten', 'Skadad', 'Saknas', 'Blockerad / svår att nå', 'Skylt saknas', 'Utgången – behöver bytas'];

/* ---------- Senast inventerad ---------- */

/** The list's column may be called "Senastinventerad", "Senast inventerad", "SenastInventerad"… */
export const isInvColumn = (name: string) => name.normalize('NFD').replace(/[\u0300-\u036f\s_]/g, '').toLowerCase().includes('senastinventerad');

export function invValue(row: Row): string {
  for (const k of Object.keys(row)) if (isInvColumn(k)) return str(row[k]);
  return '';
}
