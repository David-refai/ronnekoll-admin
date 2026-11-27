'use client';

import * as React from 'react';
import { Avatar, Badge, Banner, Button, Chip, DataTable, Dialog, EmptyState, KpiCard, PageHeader, ScanFeedback, SideSheet, StatusBadge, TextField, type Column } from '@/ds';
import { FilterMenu } from '@/components/FilterMenu';
import { ListColumnsCheck } from '@/components/ListColumnsCheck';
import { PageState, useReady } from '@/components/PageState';
import { Portal } from '@/components/Portal';
import { ProvisionLists } from '@/components/ProvisionLists';
import { ScanInput } from '@/components/Scan';
import { handToStaff, log, returnFromStaff, seen, signStaff, staffDeviceType } from '@/lib/actions';
import { buildDevices, serialKey, unique, type DeviceView } from '@/lib/derive';
import { exportXlsx } from '@/lib/export';
import { relDate, shortDate } from '@/lib/format';
import { STAFF_DEVICE_TYPES, str, withId, yes, type TRow } from '@/lib/lists';
import { useStore } from '@/lib/store';
import { pick, readRecords } from '@/lib/table';

const signed = (r: TRow) => str(r.SignaturStatus) === 'Signerad';

export default function Personalenheter() {
  const store = useStore();
  const ready = useReady();
  const devices = React.useMemo(() => buildDevices(store.data), [store.data]);
  const bySerial = React.useMemo(() => new Map(devices.map((d) => [serialKey(d.serial), d])), [devices]);
  const all = withId(store.data.personaltilldelningar).sort((a, b) => str(a.PersonalNamn).localeCompare(str(b.PersonalNamn), 'sv') || str(a.Enhetstyp).localeCompare(str(b.Enhetstyp)));
  const active = all.filter((r) => !yes(r['Återlämnad']));
  const [typ, setTyp] = React.useState<string | null>(null);
  const [waiting, setWaiting] = React.useState(false);
  const [history, setHistory] = React.useState(false);
  const [q, setQ] = React.useState('');
  const [openId, setOpenId] = React.useState<string | null>(null);
  const [giving, setGiving] = React.useState(false);
  const [importing, setImporting] = React.useState(false);

  const missing = store.mode === 'live' && store.connection && !store.connection.lists.personaltilldelningar;
  const base = history ? all : active;
  const n = q.trim().toLowerCase();
  const rows = base.filter((r) => (!typ || str(r.Enhetstyp) === typ) && (!waiting || !signed(r)) &&
    (!n || [r.PersonalNamn, r.PersonalEpost, r.AssetID, r.EnhetID, r.Modell, r.Mobilnummer].map(str).join(' ').toLowerCase().includes(n)));
  const open = openId ? all.find((r) => r._id === openId) : undefined;
  const people = unique(active.map((r) => str(r.PersonalEpost).toLowerCase())).length;

  const cols: Column<TRow>[] = [
    {
      key: 'PersonalNamn', label: 'Personal',
      render: (r) => (
        <span className="row" style={{ gap: 10 }}><Avatar name={str(r.PersonalNamn) || '?'} />
          <span style={{ display: 'flex', flexDirection: 'column', lineHeight: '18px' }}><b>{str(r.PersonalNamn)}</b><span className="rk-muted rk-small">{str(r.PersonalEpost)}</span></span>
        </span>
      ),
    },
    {
      key: 'AssetID', label: 'Enhet',
      render: (r) => (
        <span style={{ display: 'flex', flexDirection: 'column', lineHeight: '18px' }}>
          <span className="mono" style={{ fontWeight: 600 }}>{str(r.AssetID) || '—'} · {str(r.EnhetID)}</span>
          <span className="rk-muted rk-small">{str(r.Modell) || bySerial.get(serialKey(r.EnhetID))?.modell || '—'}</span>
        </span>
      ),
    },
    { key: 'Enhetstyp', label: 'Typ', render: (r) => <Badge tone={str(r.Enhetstyp) === 'Mobil' ? 'violet' : 'gray'}>{str(r.Enhetstyp) || '—'}</Badge> },
    { key: 'Mobilnummer', label: 'Mobilnummer', render: (r) => (str(r.Mobilnummer) ? <span className="mono">{str(r.Mobilnummer)}</span> : <span className="rk-muted">—</span>) },
    { key: 'Tilldelningsdatum', label: 'Sedan', render: (r) => (r.Tilldelningsdatum ? shortDate(r.Tilldelningsdatum) : <span className="rk-muted">—</span>) },
    {
      key: 'SignaturStatus', label: 'Kontrakt',
      render: (r) => (yes(r['Återlämnad']) ? <Badge tone="gray" icon="assignment_return">Återlämnad {shortDate(r['Återlämningsdatum'])}</Badge>
        : <StatusBadge status={signed(r) ? 'Signerad' : 'Väntar signatur'} />),
    },
  ];

  return (
    <>
      <PageHeader title="Personalens enheter"
        description="Mobiler, datorer och iPads som personalen har. Personalen signerar själv — inget läsår, raden gäller tills enheten lämnas tillbaka."
        actions={<>
          <Button variant="outlined" icon="download" disabled={!rows.length} onClick={() => exportXlsx('PersonalTilldelningar', [
            { label: 'Personal', value: (r: TRow) => str(r.PersonalNamn) }, { label: 'E-post', value: (r) => str(r.PersonalEpost) },
            { label: 'AssetID', value: (r) => str(r.AssetID) }, { label: 'Serienummer', value: (r) => str(r.EnhetID) }, { label: 'Typ', value: (r) => str(r.Enhetstyp) },
            { label: 'Modell', value: (r) => str(r.Modell) }, { label: 'Mobilnummer', value: (r) => str(r.Mobilnummer) },
            { label: 'Tilldelad', value: (r) => str(r.Tilldelningsdatum).slice(0, 10) }, { label: 'Signatur', value: (r) => str(r.SignaturStatus) },
            { label: 'Återlämnad', value: (r) => str(r['Återlämnad']) },
          ], rows)}>Exportera</Button>
          <Button variant="outlined" icon="upload_file" disabled={store.readOnly || !!missing} onClick={() => setImporting(true)}>Importera fil</Button>
          <Button icon="badge" disabled={store.readOnly || !!missing} onClick={() => setGiving(true)}>Lämna ut enhet</Button>
        </>}
      />
      {!ready ? <PageState /> : (
        <div className="stack" style={{ gap: 20 }}>
          <ProvisionLists keys={['personaltilldelningar']} />
          <ListColumnsCheck list="personaltilldelningar" />
          <div className="grid-4">
            <KpiCard label="Utlämnade enheter" value={active.length} icon="badge" tone="blue" delta={`${people} personer`} onClick={() => { setTyp(null); setWaiting(false); setHistory(false); }} />
            <KpiCard label="Mobiler" value={active.filter((r) => str(r.Enhetstyp) === 'Mobil').length} icon="smartphone" tone="violet" onClick={() => setTyp('Mobil')} />
            <KpiCard label="Datorer" value={active.filter((r) => str(r.Enhetstyp) === 'PC').length} icon="laptop" tone="gray" onClick={() => setTyp('PC')} />
            <KpiCard label="Väntar signatur" value={active.filter((r) => !signed(r)).length} icon="draw" tone="amber" onClick={() => setWaiting(true)} />
          </div>
          <div className="rk-filterbar">
            <div className="rk-filterbar__chips">
              <input className="select" style={{ height: 36, width: 220 }} placeholder="Sök namn, enhet, nummer…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Sök" />
              <FilterMenu label="Typ" value={typ} onChange={setTyp} options={STAFF_DEVICE_TYPES.map((v) => ({ value: v, count: active.filter((r) => str(r.Enhetstyp) === v).length }))} />
              <Chip label="Väntar signatur" selected={waiting} count={active.filter((r) => !signed(r)).length} onClick={() => setWaiting(!waiting)} />
              <Chip label="Visa återlämnade" selected={history} onClick={() => setHistory(!history)} />
            </div>
          </div>
          {rows.length ? (
            <DataTable<TRow> columns={cols} rows={rows} density="compact" onRowClick={(r) => setOpenId(r._id)}
              footer={<><span>Aktiv = senaste raden per enhet med Återlämnad = Nej</span><span>{rows.length} rader</span></>} />
          ) : (
            <div className="rk-card" style={{ padding: 0 }}>
              <EmptyState icon="badge" title={all.length ? 'Inget matchar filtret' : 'Inga personalenheter ännu'}
                description={all.length ? 'Ta bort ett filter.' : 'Importera PersonalTilldelningar.csv eller lämna ut en enhet.'}
                action={!all.length && !missing ? <Button variant="tonal" icon="upload_file" onClick={() => setImporting(true)}>Importera fil</Button> : undefined} />
            </div>
          )}
        </div>
      )}
      {open && <StaffSheet row={open} device={bySerial.get(serialKey(open.EnhetID))} onClose={() => setOpenId(null)} />}
      {giving && <HandOut devices={devices} onClose={() => setGiving(false)} />}
      {importing && <ImportStaff devices={devices} onClose={() => setImporting(false)} />}
    </>
  );
}

/* ---------- One row: sign, return, edit number/contract ---------- */

function StaffSheet({ row, device, onClose }: { row: TRow; device?: DeviceView; onClose(): void }) {
  const store = useStore();
  const [mobil, setMobil] = React.useState(str(row.Mobilnummer));
  const [url, setUrl] = React.useState(str(row.KontraktURL));
  const [note, setNote] = React.useState(str(row.Anteckningar));
  const [busy, setBusy] = React.useState(false);
  const [confirmReturn, setConfirmReturn] = React.useState(false);
  const returned = yes(row['Återlämnad']);
  const changed = mobil !== str(row.Mobilnummer) || url !== str(row.KontraktURL) || note !== str(row.Anteckningar);
  const go = async (f: () => Promise<void>, msg: string) => {
    setBusy(true);
    try { await f(); store.toast({ icon: 'check_circle', message: msg }); onClose(); } catch (e) { store.toast({ icon: 'error', message: e instanceof Error ? e.message : String(e) }); setBusy(false); }
  };
  return (
    <>
      <SideSheet open onClose={onClose} overline="Personalens enhet" title={str(row.PersonalNamn)}
        subtitle={<div className="row" style={{ gap: 8, marginTop: 6 }}>{returned ? <Badge tone="gray">Återlämnad</Badge> : <StatusBadge status={signed(row) ? 'Signerad' : 'Väntar signatur'} />}<span className="small muted">{str(row.PersonalEpost)}</span></div>}
        actions={<>
          {!returned && <Button variant="text" icon="assignment_return" disabled={busy || store.readOnly} onClick={() => setConfirmReturn(true)}>Återlämna</Button>}
          <span style={{ flex: 1 }} />
          {!returned && !signed(row) && <Button variant="outlined" icon="draw" disabled={busy || store.readOnly} onClick={() => go(() => signStaff(store, row, url.trim()), `${str(row.PersonalNamn)} har signerat`)}>Markera signerad</Button>}
          <Button icon="check" disabled={!changed || busy || store.readOnly} onClick={() => go(async () => {
            await store.update('personaltilldelningar', row._id, { Mobilnummer: mobil.trim(), KontraktURL: url.trim(), Anteckningar: note });
          }, 'Sparat')}>Spara</Button>
        </>}>
        <dl className="kv" style={{ margin: '0 0 16px' }}>
          <dt>Enhet</dt><dd>{str(row.AssetID) || '—'} · <span className="mono">{str(row.EnhetID)}</span></dd>
          <dt>Modell</dt><dd>{str(row.Modell) || device?.modell || '—'} {str(row.Enhetstyp) && <Badge>{str(row.Enhetstyp)}</Badge>}</dd>
          <dt>Status i Enheter</dt><dd>{device ? <StatusBadge status={device.status} /> : <span className="muted">Finns inte i Enheter</span>}</dd>
          <dt>Tilldelad</dt><dd>{row.Tilldelningsdatum ? relDate(row.Tilldelningsdatum, false) : '—'}</dd>
          <dt>Signerad</dt><dd>{signed(row) ? shortDate(row.SignaturDatum) || 'Ja' : 'Nej'}</dd>
          {returned && <><dt>Återlämnad</dt><dd>{shortDate(row['Återlämningsdatum'])}</dd></>}
        </dl>
        <div className="stack" style={{ gap: 14 }}>
          <TextField label="Mobilnummer" value={mobil} onChange={(e) => setMobil(e.target.value)} placeholder="070-123 45 67" />
          <TextField label="Kontrakt (länk till PDF)" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="…/Delade dokument/Kontrakt/Personal/…pdf"
            trailing={url.trim() ? <a className="rk-btn rk-btn--text rk-btn--sm" href={url.trim()} target="_blank" rel="noreferrer"><span>Öppna</span></a> : undefined} />
          <TextField label="Anteckningar" multiline rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </SideSheet>
      {confirmReturn && (
        <Portal>
          <Dialog open onClose={() => setConfirmReturn(false)} icon="assignment_return" title={`Återlämna ${str(row.AssetID) || str(row.EnhetID)}?`}
            actions={<><Button variant="text" onClick={() => setConfirmReturn(false)}>Avbryt</Button>
              <Button icon="assignment_return" disabled={busy} onClick={() => go(() => returnFromStaff(store, row, device), `${str(row.AssetID) || str(row.EnhetID)} återlämnad`)}>Återlämna</Button></>}>
            <span>{str(row.PersonalNamn)} lämnar tillbaka enheten. Raden får Återlämnad = Ja och enheten blir <b>Tillgänglig</b>. Historiken finns kvar.</span>
          </Dialog>
        </Portal>
      )}
    </>
  );
}

/* ---------- Hand out ---------- */

function HandOut({ devices, onClose }: { devices: DeviceView[]; onClose(): void }) {
  const store = useStore();
  const staff = store.data.personal.filter((p) => p.Aktiv == null || p.Aktiv === '' || yes(p.Aktiv)).sort((a, b) => str(a.Title).localeCompare(str(b.Title), 'sv'));
  const [mail, setMail] = React.useState('');
  const [scan, setScan] = React.useState('');
  const [device, setDevice] = React.useState<DeviceView | null>(null);
  const [fb, setFb] = React.useState<string | null>(null);
  const [typ, setTyp] = React.useState('Övrigt');
  const person = staff.find((p) => str(p.Epost).toLowerCase() === mail);
  const [mobil, setMobil] = React.useState('');
  const [signedNow, setSignedNow] = React.useState(true);
  const [url, setUrl] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  const onScan = (raw: string) => {
    setScan('');
    const k = serialKey(raw);
    const d = devices.find((x) => serialKey(x.serial) === k || serialKey(x.assetId) === k);
    if (!d) { setDevice(null); return setFb(`${raw.trim()} finns inte i Enheter`); }
    if (d.holder) { setDevice(null); return setFb(`${d.assetId || d.serial} har redan ${d.holder.namn} (${d.holder.klass}) — återlämna den först`); }
    if (['Skrotad', 'Stulen', 'Saknad'].includes(d.status)) { setDevice(null); return setFb(`${d.assetId || d.serial} har status ${d.status}`); }
    setFb(null);
    setDevice(d);
    setTyp(staffDeviceType(d));
  };

  const run = async () => {
    if (!device || !person) return;
    setBusy(true);
    try {
      await handToStaff(store, device, { namn: str(person.Title), epost: str(person.Epost).toLowerCase(), mobil: mobil.trim() }, { typ, signed: signedNow, note: '', kontraktUrl: url.trim() });
      store.toast({ icon: 'badge', message: `${device.assetId || device.serial} utlämnad till ${str(person.Title)}` });
      onClose();
    } catch (e) {
      store.toast({ icon: 'error', message: e instanceof Error ? e.message : String(e) });
      setBusy(false);
    }
  };

  return (
    <Portal>
      <Dialog open onClose={onClose} icon="badge" title="Lämna ut enhet till personal"
        actions={<><Button variant="text" onClick={onClose}>Avbryt</Button><Button icon="badge" disabled={!device || !person || busy || store.readOnly} onClick={run}>Lämna ut</Button></>}>
        <div>
          <label className="field-label" htmlFor="ho-staff">Personal</label>
          <select id="ho-staff" className="select" value={mail} onChange={(e) => {
            setMail(e.target.value);
            const p = staff.find((x) => str(x.Epost).toLowerCase() === e.target.value);
            setMobil(str(p?.Mobilnummer));
          }}>
            <option value="">— Välj person —</option>
            {staff.map((p) => <option key={p._id} value={str(p.Epost).toLowerCase()}>{str(p.Title)} · {str(p.Epost)}</option>)}
          </select>
        </div>
        <ScanInput shortcut={false} placeholder="Skanna enheten (serienummer eller AssetID)" value={scan} onChange={(e) => setScan(e.target.value)} onScan={onScan} />
        {fb && <ScanFeedback state="error" title={fb} />}
        {device && (
          <div className="row" style={{ gap: 12, padding: '10px 12px', borderRadius: 12, background: 'var(--surface-container-low)' }}>
            <span style={{ flex: 1 }}><b className="mono">{device.assetId || device.serial}</b> · {device.modell}</span>
            <StatusBadge status={device.status} />
          </div>
        )}
        <div className="form-grid">
          <div>
            <label className="field-label" htmlFor="ho-typ">Enhetstyp</label>
            <select id="ho-typ" className="select" value={typ} onChange={(e) => setTyp(e.target.value)}>{STAFF_DEVICE_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
          </div>
          <TextField label="Mobilnummer" value={mobil} onChange={(e) => setMobil(e.target.value)} placeholder={typ === 'Mobil' ? '070-123 45 67' : 'Tomt för datorer'} />
        </div>
        <TextField label="Kontrakt (länk till PDF, valfritt)" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="…/Delade dokument/Kontrakt/Personal/…" />
        <label className="row small" style={{ gap: 8 }}>
          <input type="checkbox" checked={signedNow} onChange={(e) => setSignedNow(e.target.checked)} />
          {person ? `${str(person.Title)} har signerat kontraktet nu` : 'Personen har signerat kontraktet nu'}
        </label>
        <span className="small muted">Enheten får status <b>Tilldelad</b>. Inget läsår — den är personens tills den lämnas tillbaka.</span>
      </Dialog>
    </Portal>
  );
}

/* ---------- Import PersonalTilldelningar.csv ---------- */

const COLS = ['Title', 'EnhetID', 'AssetID', 'Enhetstyp', 'Modell', 'PersonalNamn', 'PersonalEpost', 'Mobilnummer', 'Tilldelningsdatum', 'Återlämnad', 'Återlämningsdatum', 'SignaturStatus', 'SignaturDatum', 'KontraktURL', 'Anteckningar'];

function ImportStaff({ devices, onClose }: { devices: DeviceView[]; onClose(): void }) {
  const store = useStore();
  const [recs, setRecs] = React.useState<Record<string, string>[]>([]);
  const [name, setName] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [setStatus, setSetStatus] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [progress, setProgress] = React.useState({ done: 0, total: 0 });
  const [result, setResult] = React.useState<string | null>(null);

  const bySerial = new Map(devices.map((d) => [serialKey(d.serial), d]));
  const byAsset = new Map(devices.filter((d) => d.assetId).map((d) => [serialKey(d.assetId), d]));
  const existingTitles = new Set(store.data.personaltilldelningar.map((r) => str(r.Title)));
  const activeSerials = new Set(store.data.personaltilldelningar.filter((r) => !yes(r['Återlämnad'])).map((r) => serialKey(r.EnhetID)));

  const plan = recs.map((r) => {
    const serial = serialKey(pick(r, 'EnhetID', 'Serienummer'));
    const d = bySerial.get(serial) ?? byAsset.get(serialKey(pick(r, 'AssetID')));
    const title = pick(r, 'Title') || `PTIL-${pick(r, 'AssetID') || serial}`;
    const mail = pick(r, 'PersonalEpost').toLowerCase();
    const reason = !serial ? 'EnhetID saknas' : !mail ? 'PersonalEpost saknas' : existingTitles.has(title) ? 'Finns redan (samma Title)' : activeSerials.has(serial) ? 'Enheten har redan en aktiv rad' : '';
    return { r, serial, d, title, mail, reason };
  });
  const ok = plan.filter((p) => !p.reason);
  const noDevice = ok.filter((p) => !p.d);

  const run = async () => {
    setBusy(true);
    let n = 0, st = 0;
    const errs: string[] = [];
    setProgress({ done: 0, total: ok.length });
    for (let i = 0; i < ok.length; i++) {
      const p = ok[i];
      const values: Record<string, unknown> = Object.fromEntries(COLS.map((c) => [c, pick(p.r, c)]));
      values.Title = p.title;
      values.EnhetID = p.d?.serial ?? p.serial;
      values.PersonalEpost = p.mail;
      values['Återlämnad'] = values['Återlämnad'] || 'Nej';
      values.SignaturStatus = values.SignaturStatus || 'Väntar';
      for (const k of ['Tilldelningsdatum', 'Återlämningsdatum', 'SignaturDatum']) if (!values[k]) values[k] = null;
      try {
        await store.create('personaltilldelningar', values);
        n++;
        // Same 49 devices as Enheter_till_Tilldelad.csv: matched on the existing item, never created.
        if (setStatus && p.d && !yes(values['Återlämnad']) && p.d.status !== 'Tilldelad') {
          await store.update('enheter', p.d.id, { Status: 'Tilldelad', ...seen(store) });
          st++;
        }
      } catch (e) {
        errs.push(`${p.title}: ${e instanceof Error ? e.message : String(e)}`);
        if (/401|403|token/i.test(String(e))) break;
      }
      setProgress({ done: i + 1, total: ok.length });
    }
    await log(store, { typ: 'Import', detaljer: `PersonalTilldelningar: ${n} rader från ${name}${st ? `, ${st} enheter satta till Tilldelad` : ''}${errs.length ? `, ${errs.length} fel` : ''}` });
    setResult(`${n} rader importerade${st ? ` · ${st} enheter fick status Tilldelad` : ''}${errs.length ? ` · ${errs.length} fel: ${errs[0]}` : ''}`);
    setBusy(false);
  };

  return (
    <Portal>
      <Dialog open onClose={onClose} icon="upload_file" title="Importera personalens enheter"
        actions={result ? <Button onClick={onClose}>Klar</Button> : <><Button variant="text" onClick={onClose}>Avbryt</Button>
          <Button icon="upload" disabled={!ok.length || busy || store.readOnly} onClick={run}>{busy ? `Importerar ${progress.done}/${progress.total}…` : `Importera ${ok.length}`}</Button></>}>
        {result ? <Banner tone="success" title="Klart">{result}</Banner> : (
          <>
            <span className="small muted">Filen ska ha samma kolumner som listan (Title, EnhetID, AssetID, Enhetstyp, Modell, PersonalNamn, PersonalEpost, Mobilnummer …). Rader som redan finns hoppas över, så filen kan köras igen.</span>
            <input type="file" accept=".csv,.txt,.xlsx" onChange={async (e) => {
              const f = e.target.files?.[0]; if (!f) return;
              setName(f.name); setError(null);
              try { setRecs(await readRecords(f)); } catch (err) { setRecs([]); setError(err instanceof Error ? err.message : String(err)); }
            }} />
            {error && <span className="small" style={{ color: 'var(--status-red)' }}>{error}</span>}
            {recs.length > 0 && (
              <div className="stack small" style={{ gap: 4 }}>
                <span><b>{ok.length}</b> nya rader · {unique(ok.map((p) => p.mail)).length} personer · {plan.length - ok.length} hoppas över</span>
                {plan.filter((p) => p.reason).slice(0, 5).map((p) => <span key={p.title} className="muted">{p.title}: {p.reason}</span>)}
                {noDevice.length > 0 && <span style={{ color: 'var(--status-amber)' }}>{noDevice.length} finns inte i Enheter: {noDevice.slice(0, 6).map((p) => p.title.replace(/^PTIL-/, '')).join(', ')}{noDevice.length > 6 ? ' …' : ''}</span>}
              </div>
            )}
            <label className="row small" style={{ gap: 8 }}>
              <input type="checkbox" checked={setStatus} onChange={(e) => setSetStatus(e.target.checked)} />
              Sätt Status <b>Tilldelad</b> på enheterna i Enheter (befintliga poster — inga nya skapas)
            </label>
          </>
        )}
      </Dialog>
    </Portal>
  );
}
