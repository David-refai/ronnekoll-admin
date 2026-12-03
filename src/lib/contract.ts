'use client';

import * as graph from './graph';
import { log } from './actions';
import { str, type Row } from './lists';
import type { useStore } from './store';

type Store = ReturnType<typeof useStore>;

/** Läsår for a date: Aug–Dec 2026 and Jan–Jul 2027 → "2026-2027" (the folder under Delade dokument/Kontrakt). */
export function schoolYear(d = new Date()): string {
  const y = d.getFullYear();
  const start = d.getMonth() >= 7 ? y : y - 1;
  return `${start}-${start + 1}`;
}

export const CONTRACT_FOLDER = 'Kontrakt';

export interface ContractInfo {
  elevNamn: string;
  personnr: string;
  klass: string;
  modell: string;
  serial: string;
  assetId: string;
  guardian: string;
  guardianEmail: string;
  /** Signed now on screen: the signature image and who signed. Empty = blank contract to be signed at home. */
  signature?: { dataUrl: string; signer: string; date: Date };
  date: Date;
}

const safe = (s: string) => s.replace(/[\\/:*?"<>|#%{}~&]/g, '').replace(/\s+/g, ' ').trim();
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Same naming as the Power App flow (SparaPDF): Noor_Haddad_2026-12-03.pdf — unsigned gets "_osignerat". */
export function contractFileName(c: { elevNamn: string; date?: Date }, signed: boolean, when = new Date()) {
  return `${safe(c.elevNamn).replace(/ /g, '_')}_${iso(when)}${signed ? '' : '_osignerat'}.pdf`;
}

/** Folder like the flow builds it: Kontrakt/<läsår>/<klass>/ */
export const contractFolder = (klass: string, when = new Date()) => `${CONTRACT_FOLDER}/${schoolYear(when)}/${safe(klass) || 'Utan klass'}`;

let template: ArrayBuffer | null = null;
async function loadTemplate() {
  if (!template) {
    const { BASE_PATH } = await import('@/components/Pwa');
    const res = await fetch(`${BASE_PATH}/avtal-blankett.pdf`);
    if (!res.ok) throw new Error('Kunde inte läsa avtalsmallen (avtal-blankett.pdf).');
    template = await res.arrayBuffer();
  }
  return template.slice(0);
}

/**
 * Fills in the school's own form "Avtal om lån av digital enhet" (public/avtal-blankett.pdf).
 * Positions are in PDF points, measured from the form; values go in the right-hand column.
 * Unsigned: signature, Namnförtydligande and date are left empty for the guardian.
 */
export async function buildContractPdf(c: ContractInfo): Promise<Blob> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const doc = await PDFDocument.load(await loadTemplate());
  const page = doc.getPages()[0];
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const X = 222;
  const put = (text: string, x: number, y: number, size = 10.5, f = font) => {
    if (!text) return;
    let t = text;
    while (t.length > 3 && f.widthOfTextAtSize(t, size) > 330) t = t.slice(0, -1);
    page.drawText(t, { x, y, size, font: f, color: rgb(0, 0, 0) });
  };
  put(schoolYear(c.date), 72, 732, 10.5, bold);
  put(c.elevNamn, X, 665.7);
  put(c.personnr, X, 634.9);
  put(c.klass, X, 604.2);
  put(c.modell, X, 535.9);
  put(`${c.serial}${c.assetId ? `   (${c.assetId})` : ''}`, X, 505.2);
  put(c.guardian, X, 436.9);
  put(c.guardianEmail, X, 406.2);
  if (c.signature) {
    try {
      const png = await doc.embedPng(c.signature.dataUrl);
      const w = 200, h = Math.min(56, (png.height / png.width) * w);
      page.drawImage(png, { x: X, y: 203, width: w, height: h });
    } catch { /* ignore a bad image */ }
    put(c.signature.signer, X, 177.4);
    const d = c.signature.date;
    put(`${d.getDate()}/${d.getMonth() + 1} ${d.getFullYear()}`, 266, 146.7);
    page.drawText(`Signerat digitalt i RönneKoll ${d.toLocaleString('sv-SE')}`, { x: 40, y: 44, size: 7, font, color: rgb(0.45, 0.45, 0.45) });
  }
  const bytes = await doc.save();
  return new Blob([bytes as BlobPart], { type: 'application/pdf' });
}

/** Image (photo/scan of the signed paper) → one-page PDF, so the library only holds PDFs. */
export async function imageToPdf(file: File): Promise<Blob> {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  const bytes = new Uint8Array(await file.arrayBuffer());
  const img = /png/i.test(file.type) ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  const page = doc.addPage([595, 842]);
  const r = Math.min(555 / img.width, 802 / img.height);
  page.drawImage(img, { x: (595 - img.width * r) / 2, y: (842 - img.height * r) / 2, width: img.width * r, height: img.height * r });
  return new Blob([(await doc.save()) as BlobPart], { type: 'application/pdf' });
}

export const toBase64 = (b: Blob) => new Promise<string>((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).split(',')[1] ?? '');
  r.onerror = rej;
  r.readAsDataURL(b);
});

/** Saves the PDF in Delade dokument/Kontrakt/<läsår>/ and links it on the Tilldelningar row. Returns the file's web address. */
export async function saveContract(store: Store, row: Row, pdf: Blob, name: string, when = new Date()): Promise<string | null> {
  const folder = contractFolder(str(row.Klass), when);
  if (store.mode === 'demo') return `https://example.sharepoint.com/Delade dokument/${folder}/${name}`;
  const siteId = store.connection?.siteId;
  if (!siteId) throw new Error('Inte ansluten till SharePoint.');
  const f = await graph.uploadToLibrary(siteId, `${folder}/${name}`, pdf);
  try { await store.update('tilldelningar', row._id, { KontraktURL: f.webUrl }); } catch { /* column may be missing — the file is saved anyway */ }
  return f.webUrl;
}

/** Signed paper came back: store it as the signed contract and mark the assignment Signerad. */
export async function attachSigned(store: Store, row: Row, file: File, signer: string, ctx: { elevNamn: string }) {
  const pdf = file.type === 'application/pdf' ? file : await imageToPdf(file);
  const url = await saveContract(store, row, pdf, contractFileName(ctx, true));
  await store.update('tilldelningar', row._id, { SignaturStatus: 'Signerad', SignaturDatum: new Date().toISOString(), SignaturAv: signer || str(row['Vårdnadshavare']) });
  // Like the Power App flow: the guardian gets a copy of the signed contract.
  const to = str(row.VardnadshavareEpost).split(/[,;\s]+/).filter((x) => x.includes('@'));
  if (to.length) { try { await mailContract(store, to, pdf, contractFileName(ctx, true), ctx.elevNamn, url, true); } catch { /* copy is best-effort */ } }
  await log(store, { typ: 'Kontrakt', enhetId: str(row.EnhetID), elevId: str(row.ElevID), detaljer: `Signerat avtal uppladdat${signer ? ` (${signer})` : ''}` });
  return url;
}

/** E-mails the contract to the guardian(s). Falls back to the mail program (without attachment) when Mail.Send is missing. */
export async function mailContract(store: Store, to: string[], pdf: Blob, name: string, elevNamn: string, link?: string | null, signed = false) {
  const subject = signed ? `Signerat låneavtal – ${elevNamn}` : `Låneavtal för elevdator – ${elevNamn}`;
  const body = signed
    ? `Hej!\n\nBifogat finns en kopia av det signerade låneavtalet för ${elevNamn}s dator. Spara det för er egen del.\n\nMed vänlig hälsning\n${store.userName}\nRönnenskolan`
    : `Hej!\n\n${elevNamn} har fått en dator från skolan. Bifogat finns låneavtalet.\n\nSkriv under avtalet och lämna det till skolan, eller fota/skanna det och svara på det här mejlet.\n\nMed vänlig hälsning\n${store.userName}\nRönnenskolan`;
  if (store.mode === 'demo') return 'demo' as const;
  try {
    await graph.sendMailWithFiles(to, subject, body, [{ name, contentType: 'application/pdf', base64: await toBase64(pdf) }]);
    return 'sent' as const;
  } catch {
    // No Mail.Send: download the PDF and open the mail program so it can be attached by hand.
    const a = document.createElement('a');
    a.href = URL.createObjectURL(pdf);
    a.download = name;
    a.click();
    window.location.href = `mailto:${to.join(',')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body + (link ? `\n\nAvtalet: ${link}` : '\n\n(Bifoga PDF-filen som laddades ner.)'))}`;
    return 'mailto' as const;
  }
}
