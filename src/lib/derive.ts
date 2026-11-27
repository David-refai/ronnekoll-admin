import { DEVICE_STATUSES, UNASSIGNED_AGANDE, deviceStatus, str, yes, type Data, type DeviceStatus, type Row } from './lists';
import { invValue } from './lists';
import { cleanScan } from './scan';

export interface Holder {
  /** tilldelning = student, utlaning = temporary loan, personal = staff (PersonalTilldelningar) */
  kind: 'tilldelning' | 'utlaning' | 'personal';
  namn: string;
  klass: string;
  elevId: string;
  since: string;
  row: Row;
}

export interface DeviceView {
  id: string;
  row: Row;
  assetId: string;
  serial: string;
  modell: string;
  produkt: string;
  kategori: string;
  status: DeviceStatus;
  plats: string;
  klass: string;
  agande: string;
  inkop: string;
  senastInv: string;
  anteckningar: string;
  holder?: Holder;
}

const time = (r: Row, ...keys: string[]) => {
  for (const k of keys) {
    const v = str(r[k]);
    if (v) return new Date(v).getTime() || 0;
  }
  return new Date(r._created).getTime() || 0;
};

/** Normalises a serial/AssetID; strips scanner prefixes like "S/N:". */
/** Normalised serial. Also accepts a whole HP Data Matrix ("CND6110J8J,5R1F9ES#UUW,HP Fortis…") and keeps the serial. */
export const serialKey = (s: unknown) => cleanScan(str(s)).split(',')[0].trim().replace(/^S\/?N#?[:\s]*/i, '').trim().toUpperCase();

export function indexStudents(data: Data) {
  const map = new Map<string, Row>();
  for (const s of data.elever) {
    if (s.ElevID) map.set(str(s.ElevID).toLowerCase(), s);
    if (s.Epost) map.set(str(s.Epost).toLowerCase(), s);
  }
  return map;
}

/** Latest active (not returned) assignment per device serial. */
export function activeAssignments(data: Data) {
  const map = new Map<string, Row>();
  const sorted = [...data.tilldelningar].sort((a, b) => time(a, 'Tilldelningsdatum') - time(b, 'Tilldelningsdatum'));
  for (const t of sorted) {
    const k = serialKey(t.EnhetID);
    if (!k) continue;
    if (yes(t['Återlämnad'])) map.delete(k);
    else map.set(k, t);
  }
  return map;
}

/** Staff devices: latest row per EnhetID with Återlämnad = Nej (append-only, same rule as Tilldelningar). */
export function activeStaff(data: Data) {
  const map = new Map<string, Row>();
  const sorted = [...data.personaltilldelningar].sort((a, b) => time(a, 'Tilldelningsdatum') - time(b, 'Tilldelningsdatum'));
  for (const t of sorted) {
    const k = serialKey(t.EnhetID);
    if (!k) continue;
    if (yes(t['Återlämnad'])) map.delete(k);
    else map.set(k, t);
  }
  return map;
}

export function activeLoans(data: Data) {
  const map = new Map<string, Row>();
  for (const l of data.utlaningar) if (str(l.Status) === 'Aktiv') map.set(serialKey(l.EnhetID), l);
  return map;
}

export function studentName(row: Row, students: Map<string, Row>) {
  const s = students.get(str(row.ElevID).toLowerCase());
  return {
    namn: str(row.ElevNamn) || str(s?.Title) || str(row.ElevID),
    klass: str(s?.Klass) || str(row.Klass),
    elevId: str(s?.ElevID) || str(row.ElevID),
  };
}

export function buildDevices(data: Data): DeviceView[] {
  const students = indexStudents(data);
  const assigned = activeAssignments(data);
  const loans = activeLoans(data);
  const staff = activeStaff(data);
  return data.enheter.map((e) => {
    const serial = str(e.Serienummer);
    const a = assigned.get(serialKey(serial));
    const l = loans.get(serialKey(serial));
    let holder: Holder | undefined;
    if (l) holder = { kind: 'utlaning', ...studentName(l, students), since: str(l['Utlåningsdatum']), row: l };
    else if (a) holder = { kind: 'tilldelning', ...studentName(a, students), since: str(a.Tilldelningsdatum), row: a };
    else {
      const p = staff.get(serialKey(serial));
      if (p) holder = { kind: 'personal', namn: str(p.PersonalNamn) || str(p.PersonalEpost), klass: 'Personal', elevId: str(p.PersonalEpost), since: str(p.Tilldelningsdatum), row: p };
    }
    return {
      id: e._id,
      row: e,
      assetId: str(e.AssetID ?? e.Title),
      serial,
      modell: str(e.Modell),
      produkt: str(e.ProduktID),
      kategori: str(e.Kategori),
      status: deviceStatus(e.Status),
      plats: str(e.Plats),
      klass: str(e.TillhorKlass) || holder?.klass || '',
      agande: str(e.Agandetyp),
      inkop: str(e['Inköpsdatum']).slice(0, 10),
      senastInv: invValue(e).slice(0, 10),
      anteckningar: str(e.Anteckningar),
      holder,
    };
  });
}

/** Statuses that close a case. Matches the lists' own wording too (e.g. "Löst"), case-insensitively. */
const CLOSED = ['klar', 'klart', 'löst', 'åtgärdad', 'åtgärdat', 'avslutad', 'avslutat', 'stängd', 'stängt', 'avvisad', 'avvisat', 'färdig', 'utförd', 'done', 'closed', 'resolved'];
export const isOpenCase = (s: unknown) => !CLOSED.includes(str(s).trim().toLowerCase());

export function overview(data: Data, devices: DeviceView[]) {
  const count = (s: DeviceStatus) => devices.filter((d) => d.status === s).length;
  const today = new Date().toISOString().slice(0, 10);
  const activeLoansRows = data.utlaningar.filter((l) => str(l.Status) === 'Aktiv');
  const overdue = activeLoansRows.filter((l) => str(l['Utlåningsdatum']).slice(0, 10) < today);
  const openFaults = data.felanmalningar.filter((f) => isOpenCase(f.Status));
  const oldFaults = openFaults.filter((f) => Date.now() - new Date(f._created).getTime() > 7 * 86400000);
  const openIssues = data.skolarenden.filter((f) => isOpenCase(f.Status));
  const pwWaiting = data.losenord.filter((p) => str(p.Status) !== 'Klart');

  const withDevice = new Set<string>();
  for (const d of devices) if (d.holder?.kind === 'tilldelning' && d.holder.elevId) withDevice.add(d.holder.elevId.toLowerCase());
  const studentsWithout = data.elever.filter((s) => !withDevice.has(str(s.ElevID).toLowerCase()));

  const mismatch = devices.filter(
    (d) => (d.status === 'Tilldelad' && d.holder?.kind !== 'tilldelning' && d.holder?.kind !== 'personal') || (d.status === 'Tillgänglig' && d.holder),
  );

  return {
    total: devices.length,
    tilldelade: count('Tilldelad'),
    tillgangliga: count('Tillgänglig'),
    // Tillgänglig and not set aside for anyone (Agandetyp Ej tilldelad / Klassuppsättning)
    lediga: devices.filter((d) => d.status === 'Tillgänglig' && UNASSIGNED_AGANDE.includes(d.agande)).length,
    utlanade: count('Utlånad – tillfälligt'),
    trasiga: count('Trasig'),
    reparation: count('Under reparation'),
    skrotade: count('Skrotad'),
    saknade: count('Saknad'),
    stulna: count('Stulen'),
    lasta: count('Låst'),
    /** Values outside the list above (e.g. empty) — shown so nothing silently disappears from the totals. */
    okanda: devices.filter((d) => !(DEVICE_STATUSES as readonly string[]).includes(d.status)).length,
    openFaults,
    oldFaults,
    openIssues,
    pwWaiting,
    activeLoans: activeLoansRows,
    overdue,
    studentsWithout,
    mismatch,
  };
}

export function unique(values: string[]) {
  return Array.from(new Set(values.filter(Boolean))).sort((a, b) => a.localeCompare(b, 'sv'));
}

export interface StudentView {
  id: string;
  row: Row;
  namn: string;
  elevId: string;
  epost: string;
  klass: string;
  personnr: string;
  tagg: string;
  skap: string;
  device?: DeviceView;
  loans: Row[];
}

export function buildStudents(data: Data, devices: DeviceView[]): StudentView[] {
  const byStudent = new Map<string, DeviceView>();
  for (const d of devices) {
    if (d.holder?.kind !== 'tilldelning') continue;
    const r = d.holder.row;
    for (const k of [d.holder.elevId, str(r.ElevID)]) if (k) byStudent.set(k.toLowerCase(), d);
  }
  const loans = data.utlaningar.filter((l) => str(l.Status) === 'Aktiv');
  return data.elever.map((s) => {
    const keys = [str(s.ElevID), str(s.Epost)].filter(Boolean).map((k) => k.toLowerCase());
    const device = keys.map((k) => byStudent.get(k)).find(Boolean);
    return {
      id: s._id,
      row: s,
      namn: str(s.Title) || `${str(s.Fornamn)} ${str(s.Efternamn)}`.trim(),
      elevId: str(s.ElevID),
      epost: str(s.Epost),
      klass: str(s.Klass),
      personnr: str(s.Personnr),
      tagg: str(s.Tagg),
      skap: str(s['Skåpnummer']),
      device,
      loans: loans.filter((l) => keys.includes(str(l.ElevID).toLowerCase())),
    };
  });
}

export function maskPersonnr(p: string) {
  if (!p) return '—';
  const digits = p.replace(/\D/g, '');
  const head = digits.length >= 10 ? digits.slice(digits.length - 10, digits.length - 4) : digits.slice(0, 6);
  return `${head}-••••`;
}

export function searchStudents(list: StudentView[], q: string) {
  const n = q.trim().toLowerCase();
  if (!n) return list;
  return list.filter((s) => [s.namn, s.elevId, s.epost, s.klass].join(' ').toLowerCase().includes(n));
}

/* ---------- Status change rules ---------- */

export type StatusRule =
  | { kind: 'ok' }
  | { kind: 'warn'; message: string }
  | { kind: 'decision' }
  | { kind: 'block'; message: string; link?: { label: string; href: string } };

/**
 * Is it OK to set this status by hand? Tilldelad / Utlånad follow the assignment and loan lists,
 * so they can't just be typed in — and a lent or assigned device can't silently become something else.
 */
export function statusRule(d: DeviceView, next: DeviceStatus): StatusRule {
  if (next === d.status) return { kind: 'ok' };
  const h = d.holder;
  const enc = encodeURIComponent(d.serial);
  if (!h) {
    if (next === 'Tilldelad')
      return { kind: 'block', message: 'Tilldelad sätts när du tilldelar enheten till en elev — då skrivs också tilldelningen och avtalet.', link: { label: 'Tilldela enheten', href: `/tilldelning?enhet=${enc}` } };
    if (next === 'Utlånad – tillfälligt')
      return { kind: 'block', message: 'Utlånad sätts när du lånar ut enheten till en elev — då registreras lånet med datum.', link: { label: 'Låna ut enheten', href: `/utlaning?enhet=${enc}` } };
    return { kind: 'ok' };
  }
  const lent = h.kind === 'utlaning';
  const who = `${h.namn} (${h.klass})`;
  if (next === 'Låst') return { kind: 'warn', message: `${lent ? 'Lånet' : 'Tilldelningen'} till ${who} ligger kvar medan enheten är låst.` };
  if (lent && next === 'Tilldelad')
    return { kind: 'block', message: `Enheten är tillfälligt utlånad till ${who}. Återlämna lånet först och tilldela den sedan under Tilldelning.`, link: { label: 'Gå till Tillfällig utlåning', href: '/utlaning' } };
  if (!lent && next === 'Utlånad – tillfälligt')
    return { kind: 'block', message: `Enheten är tilldelad ${who}. Återlämna den först om den ska lånas ut till någon annan.`, link: { label: 'Gå till Återlämning', href: `/aterlamning?enhet=${enc}` } };
  // Tillgänglig, Trasig, Under reparation, Skrotad, Saknad, Stulen: the loan/assignment must end (or the device be swapped).
  return { kind: 'decision' };
}
