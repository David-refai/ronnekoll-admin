'use client';

import * as React from 'react';
import { Banner, Button, Dialog, StatusBadge, TextField } from '@/ds';
import { Portal } from '@/components/Portal';
import { attachSigned, buildContractPdf, contractFileName, contractFolder, printPdf, type ContractInfo } from '@/lib/contract';
import { buildDevices, buildStudents, serialKey } from '@/lib/derive';
import { shortDate } from '@/lib/format';
import { str, yes, type Row } from '@/lib/lists';
import { useStore } from '@/lib/store';

/** Signature canvas → black-on-transparent PNG (the pad draws in the theme colour, which is white in dark mode). */
export function signatureFromCanvas(cv: HTMLCanvasElement): string {
  const c = document.createElement('canvas');
  c.width = cv.width;
  c.height = cv.height;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(cv, 0, 0);
  const img = ctx.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < img.data.length; i += 4) {
    if (img.data[i + 3] > 0) { img.data[i] = 0; img.data[i + 1] = 0; img.data[i + 2] = 0; }
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL('image/png');
}

/** Guardian e-mail from the row, or from the student's Elever row (any column like "VårdnadshavareEpost"). */
export function guardianEmailOf(row: Row | undefined, student?: Row): string {
  for (const r of [row, student]) {
    if (!r) continue;
    const k = Object.keys(r).find((x) => /v(å|a)rdnad.*(e-?post|mail)|^vh.?e-?post/i.test(x));
    // (Tilldelningar's column is VardnadshavareEpost — same as the Power App)
    if (k && str(r[k])) return str(r[k]);
  }
  return '';
}

/** Everything the form needs for one Tilldelningar row. */
export function useContractInfo(row: Row | undefined): (ContractInfo & { studentRow?: Row }) | null {
  const store = useStore();
  return React.useMemo(() => {
    if (!row) return null;
    const devices = buildDevices(store.data);
    const d = devices.find((x) => serialKey(x.serial) === serialKey(row.EnhetID));
    const s = buildStudents(store.data, devices).find((x) => x.elevId === str(row.ElevID));
    return {
      elevNamn: str(row.ElevNamn) || s?.namn || '', personnr: s?.personnr ?? '', klass: str(row.Klass) || s?.klass || '',
      modell: d?.modell ?? '', serial: d?.serial ?? str(row.EnhetID), assetId: d?.assetId ?? '',
      guardian: str(row['Vårdnadshavare']), guardianEmail: guardianEmailOf(row, s?.row),
      date: row.Tilldelningsdatum ? new Date(str(row.Tilldelningsdatum)) : new Date(), studentRow: s?.row,
    };
  }, [row, store.data]);
}

/**
 * For an assignment whose contract isn't signed yet:
 *  - print the (blank, pre-filled) contract again,
 *  - upload the signed paper (PDF or photo) when it comes back — saved as "…_signerat.pdf" and the row becomes Signerad,
 */
export function ContractActions({ row, compact = false }: { row: Row; compact?: boolean }) {
  const store = useStore();
  const info = useContractInfo(row);
  const [busy, setBusy] = React.useState(false);
  const file = React.useRef<HTMLInputElement>(null);
  const signed = str(row.SignaturStatus) === 'Signerad';
  const url = str(row.KontraktURL);

  const download = async () => {
    if (!info) return;
    printPdf(await buildContractPdf(info), contractFileName(info, false));
  };

  const upload = async (f: File) => {
    if (!info) return;
    setBusy(true);
    try {
      await attachSigned(store, row, f, info.guardian, info);
      store.toast({ icon: 'task_alt', message: `Signerat avtal sparat i ${contractFolder(info.klass)} · ${info.elevNamn} är klar` });
    } catch (e) {
      store.toast({ icon: 'error', message: `Kunde inte spara avtalet: ${e instanceof Error ? e.message : String(e)}` });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
      {url && <a className="rk-btn rk-btn--text rk-btn--sm" href={url} target="_blank" rel="noreferrer"><span className="rk-icon" aria-hidden>picture_as_pdf</span><span>Öppna avtal</span></a>}
      {!signed && (
        <>
          <Button size="sm" variant="tonal" icon="print" onClick={download}>Skriv ut</Button>
          <Button size="sm" variant="outlined" icon="upload_file" disabled={store.readOnly || busy} onClick={() => file.current?.click()}>{busy ? 'Sparar…' : compact ? 'Signerat' : 'Ladda upp signerat'}</Button>
          <input ref={file} type="file" accept="application/pdf,image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(f); }} />
        </>
      )}
    </div>
  );
}

/** All assignments waiting for a signed contract, with the same actions. */
export function PendingContracts({ onClose }: { onClose(): void }) {
  const store = useStore();
  const devices = React.useMemo(() => buildDevices(store.data), [store.data]);
  const pending = devices
    .filter((d) => d.holder?.kind === 'tilldelning' && yes(d.holder.row.ContractRequired) && str(d.holder.row.SignaturStatus) !== 'Signerad')
    .sort((a, b) => (a.holder!.klass + a.holder!.namn).localeCompare(b.holder!.klass + b.holder!.namn, 'sv'));
  return (
    <Portal>
      <Dialog open onClose={onClose} icon="draw" title={`Avtal som väntar signatur (${pending.length})`} actions={<Button onClick={onClose}>Stäng</Button>}>
        {!pending.length ? <Banner tone="success" title="Alla avtal är signerade">Inget väntar.</Banner> : (
          <div className="stack" style={{ gap: 6, maxHeight: '60vh', overflow: 'auto' }}>
            {pending.map((d) => (
              <div key={d.id} className="row" style={{ gap: 10, padding: '10px 12px', borderRadius: 12, background: 'var(--surface-container-low)', flexWrap: 'wrap' }}>
                <span style={{ flex: 1, minWidth: 180 }}>
                  <b>{d.holder!.namn}</b> <span className="muted">· {d.holder!.klass}</span><br />
                  <span className="small muted mono">{d.assetId || d.serial}</span> <span className="small muted">· sedan {shortDate(d.holder!.since)}</span>
                </span>
                <StatusBadge status="Väntar signatur" />
                <ContractActions row={d.holder!.row} compact />
              </div>
            ))}
          </div>
        )}
      </Dialog>
    </Portal>
  );
}
