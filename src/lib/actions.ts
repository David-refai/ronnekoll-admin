'use client';

import type { DeviceView, StudentView } from './derive';
import { stamp, todayIso } from './format';
import { storedDeviceStatus, type DeviceStatus, isInvColumn } from './lists';
import type { useStore } from './store';

type Store = ReturnType<typeof useStore>;

/** Display name of the Enheter column for "Senast inventerad", or null when the list has none. */
export function invColumn(store: Store): string | null {
  if (store.mode === 'demo') return 'Senastinventerad';
  const meta = store.connection?.lists.enheter;
  if (!meta) return null;
  return Object.keys(meta.toInternal).find(isInvColumn) ?? null;
}

/** The stored Status value, or null when the list's Status choices don't have it (e.g. legacy "Utlånad"). */
export function allowedStatus(store: Store, s: DeviceStatus): string | null {
  const stored = storedDeviceStatus(s);
  const choices = store.choices('enheter', 'Status', []);
  return !choices.length || choices.includes(stored) ? stored : null;
}

/** A Plats value the list accepts: exact choice, else a similar one (e.g. "Hos eleven", or the class itself). */
export function platsValue(store: Store, wanted: string, klass = ''): string {
  const choices = store.choices('enheter', 'Plats', []);
  if (!choices.length) return wanted;
  const lc = (x: string) => x.toLowerCase().trim();
  return choices.find((c) => lc(c) === lc(wanted))
    ?? (klass ? choices.find((c) => lc(c) === lc(klass)) : undefined)
    ?? (/elev/i.test(wanted) ? choices.find((c) => /elev|hemma|utlån/i.test(c)) : undefined)
    ?? (/förråd/i.test(wanted) ? choices.find((c) => /förråd|lager/i.test(c)) : undefined)
    ?? wanted;
}

/** Every time a device is physically handled (scanned, assigned, returned…) it counts as inventoried. */
export function seen(store: Store): Record<string, string> {
  const col = invColumn(store);
  return col ? { [col]: new Date().toISOString() } : {};
}

export async function log(
  store: Store,
  e: { typ: string; enhetId?: string; elevId?: string; detaljer: string },
) {
  try {
    await store.create('aktivitetslogg', {
      Title: e.typ,
      Typ: e.typ,
      EnhetID: e.enhetId ?? '',
      ElevID: e.elevId ?? '',
      Användare: store.userName,
      Tidpunkt: new Date().toISOString(),
      Detaljer: e.detaljer,
    });
  } catch {
    // Logging must never block the real operation.
  }
}

export type Decision = 'byt' | 'aterlamna';

export async function changeDeviceStatus(
  store: Store,
  device: DeviceView,
  next: DeviceStatus,
  opts: { decision?: Decision; replacement?: DeviceView } = {},
) {
  const prev = device.status;
  const h = device.holder;

  if (h && opts.decision === 'byt' && opts.replacement && h.kind === 'tilldelning') {
    const r = opts.replacement;
    await store.update('tilldelningar', h.row._id, { EnhetID: r.serial });
    await store.update('enheter', r.id, { Status: storedDeviceStatus('Tilldelad'), TillhorKlass: h.klass, Plats: platsValue(store, 'Hos elev', h.klass) });
    await store.update('enheter', device.id, { Status: storedDeviceStatus(next), TillhorKlass: '' });
    await log(store, { typ: 'Statusändring', enhetId: device.serial, elevId: h.elevId, detaljer: `Status: ${prev} → ${next}. Ersatt av ${r.serial}.` });
    await log(store, { typ: 'Byte', enhetId: r.serial, elevId: h.elevId, detaljer: `${h.namn} fick ${r.serial} i stället för ${device.serial}` });
    return;
  }

  if (h && opts.decision === 'aterlamna') {
    if (h.kind === 'tilldelning') {
      await store.update('tilldelningar', h.row._id, { Återlämnad: 'Ja' });
      await store.create('aterlamningar', {
        Title: stamp('RET'),
        EnhetID: device.serial,
        Modell: device.modell,
        ElevNamn: h.namn,
        ElevID: h.elevId,
        Klass: h.klass,
        Återlämningsdatum: todayIso(),
        MottagenAv: store.userName,
        Skadebeskrivning: `Återlämnad vid statusändring till ${next}`,
      });
    } else if (h.kind === 'personal') {
      await store.update('personaltilldelningar', h.row._id, { Återlämnad: 'Ja', Återlämningsdatum: todayIso() });
    } else {
      await store.update('utlaningar', h.row._id, { Status: 'Återlämnad', Återlämningsdatum: todayIso() });
    }
    await store.update('enheter', device.id, { Status: storedDeviceStatus(next), TillhorKlass: '' });
    await log(store, { typ: 'Återlämning', enhetId: device.serial, elevId: h.elevId, detaljer: `Återlämnad av ${h.namn}. Status: ${prev} → ${next}.` });
    return;
  }

  await store.update('enheter', device.id, { Status: storedDeviceStatus(next) });
  await log(store, { typ: 'Statusändring', enhetId: device.serial, detaljer: `Status: ${prev} → ${next}` });
}

export interface DeviceInput {
  AssetID: string;
  Serienummer: string;
  ProduktID: string;
  Kategori: string;
  Modell: string;
  Plats: string;
  Inköpsdatum: string;
  Agandetyp: string;
  Anteckningar: string;
  TillhorKlass?: string;
  /** Stored value as in the list's Status choices; defaults to Tillgänglig. */
  Status?: string;
}

export async function createDevice(store: Store, v: DeviceInput) {
  await store.create('enheter', { TillhorKlass: '', ...v, Title: v.AssetID, Status: v.Status || 'Tillgänglig', ...seen(store) });
  await log(store, { typ: 'Ny enhet', enhetId: v.Serienummer, detaljer: `${v.Modell} lades till (${v.AssetID || 'utan AssetID'})` });
}

export async function editDevice(store: Store, device: DeviceView, v: Partial<DeviceInput>) {
  await store.update('enheter', device.id, { ...v, ...(v.AssetID != null ? { Title: v.AssetID } : {}) });
  await log(store, { typ: 'Ändring', enhetId: device.serial, detaljer: `Uppgifter ändrade: ${Object.keys(v).join(', ')}` });
}

/* ---------- Students & loans ---------- */


export async function moveStudents(store: Store, students: StudentView[], klass: string) {
  for (const s of students) {
    if (s.klass === klass) continue;
    await editStudent(store, s, { Klass: klass });
  }
}

/** Saves a student; a new class or name also follows the student's device (Enheter.TillhorKlass) and active assignment. */
export async function editStudent(store: Store, s: StudentView, v: Record<string, string>) {
  const changed = Object.fromEntries(Object.entries(v).filter(([k, x]) => (x ?? '') !== String(s.row[k] ?? '')));
  if (!Object.keys(changed).length) return;
  await store.update('elever', s.id, changed);
  const klass = changed.Klass, namn = changed.Title;
  const d = s.device;
  if (d && (klass !== undefined || namn !== undefined)) {
    if (klass !== undefined) await store.update('enheter', d.id, { TillhorKlass: klass });
    if (d.holder?.kind === 'tilldelning') {
      await store.update('tilldelningar', d.holder.row._id, { ...(klass !== undefined ? { Klass: klass } : {}), ...(namn !== undefined ? { ElevNamn: namn } : {}) });
    }
  }
  const what = Object.keys(changed).map((k) => `${k}: ${String(s.row[k] ?? '') || '—'} → ${changed[k] || '—'}`).join(', ');
  await log(store, { typ: 'Ändring', elevId: s.elevId, enhetId: d?.serial, detaljer: `${s.namn} ändrad (${what})` });
}

export async function lendDevice(store: Store, s: StudentView, d: DeviceView) {
  await store.create('utlaningar', {
    Title: s.namn, ElevNamn: s.namn, EnhetID: d.serial, ElevID: s.elevId, PersonalID: store.userName,
    Utlåningsdatum: new Date().toISOString(), Status: 'Aktiv', Klass: s.klass,
  });
  // A temporary loan is in the Utlåningar list; the device keeps its status if the list has no "Utlånad" choice.
  const lent = allowedStatus(store, 'Utlånad – tillfälligt');
  await store.update('enheter', d.id, { ...(lent ? { Status: lent } : {}), ...seen(store) });
  await log(store, { typ: 'Utlåning', enhetId: d.serial, elevId: s.elevId, detaljer: `Tillfälligt utlånad till ${s.namn} (${s.klass})` });
}

export async function returnLoan(store: Store, loan: { _id: string; [k: string]: unknown }, device?: DeviceView) {
  await store.update('utlaningar', loan._id, { Status: 'Återlämnad', Återlämningsdatum: new Date().toISOString() });
  if (device) await store.update('enheter', device.id, { Status: storedDeviceStatus('Tillgänglig'), ...seen(store) });
  await log(store, { typ: 'Återlämning', enhetId: String(loan.EnhetID ?? ''), elevId: String(loan.ElevID ?? ''), detaljer: `Lån återlämnat av ${String(loan.ElevNamn ?? '')}` });
}

export interface ReturnChecklist {
  LaddareMed: boolean | null;
  VaskaMed: boolean | null;
  SkarmSkadad: boolean | null;
  AndraSkador: boolean | null;
  Tagg: boolean | null;
  Skadebeskrivning: string;
}

const jn = (v: boolean | null) => (v == null ? '' : v ? 'Ja' : 'Nej');

/** Returns an assigned device: closes the assignment, writes Återlämningar, sets new status; creates a felanmälan when damaged. */
export async function returnAssignment(store: Store, d: DeviceView, c: ReturnChecklist, next: DeviceStatus) {
  const h = d.holder;
  if (h?.kind === 'tilldelning') await store.update('tilldelningar', h.row._id, { Återlämnad: 'Ja' });
  if (h?.kind === 'utlaning') await store.update('utlaningar', h.row._id, { Status: 'Återlämnad', Återlämningsdatum: new Date().toISOString() });
  if (h?.kind === 'personal') await store.update('personaltilldelningar', h.row._id, { Återlämnad: 'Ja', Återlämningsdatum: new Date().toISOString() });
  await store.create('aterlamningar', {
    Title: stamp('RET'), EnhetID: d.serial, Modell: d.modell, ElevNamn: h?.namn ?? '', ElevID: h?.elevId ?? '', Klass: h?.klass ?? '',
    Återlämningsdatum: new Date().toISOString(), LaddareMed: jn(c.LaddareMed), VaskaMed: jn(c.VaskaMed), SkarmSkadad: jn(c.SkarmSkadad),
    AndraSkador: jn(c.AndraSkador), Tagg: jn(c.Tagg), Skadebeskrivning: c.Skadebeskrivning, MottagenAv: store.userName,
  });
  await store.update('enheter', d.id, { Status: storedDeviceStatus(next), TillhorKlass: '', Plats: platsValue(store, next === 'Tillgänglig' ? 'IT-förråd' : 'IT-rummet'), ...seen(store) });
  if (c.SkarmSkadad || c.AndraSkador) {
    await createFault(store, {
      EnhetID: d.serial, TypAvFel: c.SkarmSkadad ? 'Skärm' : 'Fel', Prioritet: 'Normal',
      Beskrivning: c.Skadebeskrivning || (c.SkarmSkadad ? 'Skärmen skadad vid återlämning' : 'Skada vid återlämning'),
    });
  }
  await log(store, { typ: 'Återlämning', enhetId: d.serial, elevId: h?.elevId, detaljer: `Återlämnad${h ? ' av ' + h.namn : ''}. Status: ${d.status} → ${next}.` });
}

export async function assignDevice(store: Store, s: StudentView, d: DeviceView, opts: { contractRequired: boolean; signed: boolean; signer: string; guardian: string; guardianEmail?: string }) {
  const row = await store.create('tilldelningar', {
    Title: stamp('TIL'), EnhetID: d.serial, ElevNamn: s.namn, ElevID: s.elevId, Klass: s.klass, PersonalID: store.userName,
    Tilldelningsdatum: new Date().toISOString(), Återlämnad: 'Nej', ContractRequired: opts.contractRequired ? 'Ja' : 'Nej',
    SignaturStatus: opts.contractRequired ? (opts.signed ? 'Signerad' : 'Väntar signatur') : '',
    SignaturAv: opts.signed ? opts.signer : '', SignaturDatum: opts.signed ? new Date().toISOString() : null, Vårdnadshavare: opts.guardian,
    ...(opts.guardianEmail ? { VardnadshavareEpost: opts.guardianEmail } : {}),
  });
  await store.update('enheter', d.id, { Status: storedDeviceStatus('Tilldelad'), TillhorKlass: s.klass, Plats: platsValue(store, 'Hos elev', s.klass), ...seen(store) });
  await log(store, { typ: 'Tilldelning', enhetId: d.serial, elevId: s.elevId, detaljer: `Tilldelad till ${s.namn}${opts.contractRequired && !opts.signed ? ' (avtal väntar signatur)' : ''}` });
  return row;
}

/* ---------- Cases ---------- */

export async function createFault(store: Store, v: { EnhetID: string; TypAvFel: string; Prioritet: string; Beskrivning: string }) {
  const today = new Date().toISOString().slice(0, 10);
  await store.create('felanmalningar', { ...v, AssetID: `${v.EnhetID}-${today}`, Title: `${v.EnhetID}-${today}`, Status: 'Ny', AnmäldAv: store.userName });
  await log(store, { typ: 'Felanmälan', enhetId: v.EnhetID, detaljer: `${v.TypAvFel}: ${v.Beskrivning}` });
}

/* ---------- Delete ---------- */

export async function deleteStudent(store: Store, s: StudentView) {
  await store.remove('elever', s.id);
  await log(store, { typ: 'Borttagning', elevId: s.elevId, detaljer: `Elev borttagen: ${s.namn} (${s.klass})` });
}

export async function deleteRow(store: Store, key: 'personal' | 'enheter', id: string, label: string, enhetId?: string) {
  await store.remove(key, id);
  await log(store, { typ: 'Borttagning', enhetId, detaljer: `${key === 'personal' ? 'Personal' : 'Enhet'} borttagen: ${label}` });
}

/* ---------- Staff devices (PersonalTilldelningar) ---------- */

/** Mobil / PC / iPad / Övrigt from the device's product or model. */
export function staffDeviceType(d: { produkt: string; modell: string }): string {
  const t = `${d.produkt} ${d.modell}`.toLowerCase();
  if (/ipad/.test(t)) return 'iPad';
  if (/mobil|iphone|samsung galaxy|xcover|telefon|phone/.test(t)) return 'Mobil';
  if (/pc|elitebook|thinkpad|laptop|dator|chromebook|probook/.test(t)) return 'PC';
  return 'Övrigt';
}

/** Hands a device to a staff member. No signature, guardian, ElevID or Klass; not tied to läsår. */
export async function handToStaff(
  store: Store,
  d: DeviceView,
  p: { namn: string; epost: string; mobil: string },
  opts: { typ: string; note: string },
) {
  const now = new Date();
  await store.create('personaltilldelningar', {
    Title: stamp('PTIL', now), EnhetID: d.serial, AssetID: d.assetId, Enhetstyp: opts.typ, Modell: d.modell,
    PersonalNamn: p.namn, PersonalEpost: p.epost, Mobilnummer: p.mobil, Tilldelningsdatum: now.toISOString(), Återlämnad: 'Nej',
    Anteckningar: opts.note,
  });
  await store.update('enheter', d.id, { Status: storedDeviceStatus('Tilldelad'), ...seen(store) });
  await log(store, { typ: 'Tilldelning', enhetId: d.serial, detaljer: `Personal: ${d.assetId || d.serial} till ${p.namn}` });
}

/** Staff returns a device: the row ends (Återlämnad = Ja) and the device becomes Tillgänglig (or the chosen status). */
export async function returnFromStaff(store: Store, row: { _id: string; [k: string]: unknown }, d: DeviceView | undefined, next: DeviceStatus = 'Tillgänglig') {
  await store.update('personaltilldelningar', row._id, { Återlämnad: 'Ja', Återlämningsdatum: new Date().toISOString() });
  if (d) await store.update('enheter', d.id, { Status: storedDeviceStatus(next), ...seen(store) });
  await log(store, { typ: 'Återlämning', enhetId: String(row.EnhetID ?? ''), detaljer: `Personal: ${String(row.PersonalNamn ?? '')} lämnade tillbaka ${String(row.AssetID || row.EnhetID || '')}` });
}

/** Marks the staff contract as signed. */
export async function signStaff(store: Store, row: { _id: string; [k: string]: unknown }, kontraktUrl?: string) {
  await store.update('personaltilldelningar', row._id, { SignaturStatus: 'Signerad', SignaturDatum: new Date().toISOString(), ...(kontraktUrl ? { KontraktURL: kontraktUrl } : {}) });
  await log(store, { typ: 'Kontrakt', enhetId: String(row.EnhetID ?? ''), detaljer: `Personal: ${String(row.PersonalNamn ?? '')} signerade kontraktet` });
}
