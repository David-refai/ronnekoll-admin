'use client';

import * as React from 'react';
import { useSearchParams } from 'next/navigation';
import { Avatar, Badge, Banner, Button, Chip, DataTable, Dialog, EmptyState, Icon, KpiCard, PageHeader, ScanFeedback, SegmentedButton, SideSheet, StatusBadge, TextField, type Column } from '@/ds';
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

const ICON: Record<string, string> = { Mobil: 'smartphone', PC: 'laptop', iPad: 'tablet', Övrigt: 'devices_other' };

interface Person {
  key: string;
  namn: string;
  epost: string;
  mobil: string;
  roll: string;
  klasser: string;
  rows: TRow[];
}

function PersonalenheterInner() {
  const store = useStore();
  const ready = useReady();
  const params = useSearchParams();
  const devices = React.useMemo(() => buildDevices(store.data), [store.data]);
  const bySerial = React.useMemo(() => new Map(devices.map((d) => [serialKey(d.serial), d])), [devices]);
  const all = withId(store.data.personaltilldelningar);
  const active = all.filter((r) => !yes(r['Återlämnad']));
  const [typ, setTyp] = React.useState<string | null>(null);
  const [waiting, setWaiting] = React.useState(false);
  const [history, setHistory] = React.useState(false);
  const [view, setView] = React.useState<'kort' | 'lista'>('kort');
  const [q, setQ] = React.useState('');
  const [openId, setOpenId] = React.useState<string | null>(null);
  const [giving, setGiving] = React.useState<string | null>(null); // e-mail of the person, '' = choose
  const [importing, setImporting] = React.useState(false);
  const focus = (params.get('open') ?? '').toLowerCase();

  const missing = store.mode === 'live' && store.connection && !store.connection.lists.personaltilldelningar;
  const n = q.trim().toLowerCase();
  const rowMatch = (r: TRow) => (!typ || str(r.Enhetstyp) === typ) && (!waiting || !signed(r));

  // One entry per staff member (matched on e-mail), with all their devices.
  const people: Person[] = React.useMemo(() => {
    const staff = new Map(store.data.personal.map((p) => [str(p.Epost).toLowerCase(), p]));
    const map = new Map<string, Person>();
    for (const r of history ? all : active) {
      const key = str(r.PersonalEpost).toLowerCase() || str(r.PersonalNamn);
      const p = staff.get(key);
      if (!map.has(key)) {
        map.set(key, {
          key, namn: str(p?.Title) || str(r.PersonalNamn), epost: key, roll: str(p?.Roll),
          klasser: str(p?.MinKlass) === 'ALLA' ? 'Alla klasser' : str(p?.MinKlass),
          mobil: str(p?.Mobilnummer) || '', rows: [],
        });
      }
      const person = map.get(key)!;
      person.rows.push(r);
      if (!person.mobil && str(r.Mobilnummer)) person.mobil = str(r.Mobilnummer);
    }
    const order = (r: TRow) => ['Mobil', 'PC', 'iPad', 'Övrigt'].indexOf(str(r.Enhetstyp));
    for (const p of map.values()) p.rows.sort((a, b) => Number(yes(a['Återlämnad'])) - Number(yes(b['Återlämnad'])) || order(a) - order(b));
    return [...map.values()].sort((a, b) => a.namn.localeCompare(b.namn, 'sv'));
  }, [store.data.personal, all, active, history]);

  const shown = people
    .map((p) => ({ ...p, rows: p.rows.filter(rowMatch) }))
    .filter((p) => p.rows.length)
    .filter((p) => !n || [p.namn, p.epost, p.mobil, p.klasser, ...p.rows.flatMap((r) => [r.AssetID, r.EnhetID, r.Modell, r.Mobilnummer].map(str))].join(' ').toLowerCase().includes(n));
  const open = openId ? all.find((r) => r._id === openId) : undefined;
  const allRows = shown.flatMap((p) => p.rows);

  React.useEffect(() => {
    if (!focus || !ready) return;
    const t = setTimeout(() => document.getElementById(`p-${focus}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 150);
    return () => clearTimeout(t);
  }, [focus, ready]);

  const deviceLine = (r: TRow) => {
    const d = bySerial.get(serialKey(r.EnhetID));
    const back = yes(r['Återlämnad']);
    return (
      <button key={r._id} type="button" className="row picker-row" style={{ gap: 12, textAlign: 'left', opacity: back ? 0.55 : 1 }} onClick={() => setOpenId(r._id)}>
        <span className="rk-kpi__icon rk-tone--gray" style={{ width: 36, height: 36, borderRadius: 10, flexShrink: 0 }}><Icon name={ICON[str(r.Enhetstyp)] ?? 'devices_other'} size={20} /></span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'block', fontWeight: 600, lineHeight: '20px' }}>{str(r.Modell) || d?.modell || str(r.Enhetstyp)}</span>
          <span className="small muted mono" style={{ display: 'block' }}>{str(r.AssetID) || '—'} · {str(r.EnhetID)}</span>
          <span style={{ display: 'inline-block', marginTop: 4 }}>
            {back ? <Badge tone="gray">Återlämnad</Badge> : <StatusBadge status={signed(r) ? 'Signerad' : 'Väntar signatur'} />}
          </span>
        </span>
        <Icon name="chevron_right" size={20} />
      </button>
    );
  };

  const listCols: Column<Person & { id: string }>[] = [
    {
      key: 'namn', label: 'Personal',
      render: (p) => (
        <span className="row" style={{ gap: 10 }}><Avatar name={p.namn || '?'} />
          <span style={{ display: 'flex', flexDirection: 'column', lineHeight: '18px' }}><b>{p.namn}</b><span className="rk-muted rk-small">{p.epost}</span></span>
        </span>
      ),
    },
    { key: 'mobil', label: 'Mobilnummer', render: (p) => (p.mobil ? <span className="mono">{p.mobil}</span> : <span className="rk-muted">—</span>) },
    ...(['Mobil', 'PC', 'Övrigt'] as const).map((t) => ({
      key: t, label: t === 'PC' ? 'Dator' : t === 'Övrigt' ? 'iPad / övrigt' : 'Mobil', sortable: false,
      render: (p: Person) => {
        const rs = p.rows.filter((r) => (t === 'Övrigt' ? !['Mobil', 'PC'].includes(str(r.Enhetstyp)) : str(r.Enhetstyp) === t));
        return rs.length ? (
          <span className="stack" style={{ gap: 2 }}>{rs.map((r) => (
            <a key={r._id} href="#" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpenId(r._id); }} style={{ color: 'inherit', textDecoration: 'none', lineHeight: '18px' }}>
              <span className="mono" style={{ fontWeight: 600 }}>{str(r.AssetID) || str(r.EnhetID)}</span><br /><span className="rk-muted rk-small">{str(r.Modell)}</span>
            </a>
          ))}</span>
        ) : <span className="rk-muted">—</span>;
      },
    })),
    {
      key: 'kontrakt', label: 'Kontrakt', sortable: false,
      render: (p) => { const w = p.rows.filter((r) => !yes(r['Återlämnad']) && !signed(r)).length; return w ? <StatusBadge status="Väntar signatur" label={`${w} väntar`} /> : <StatusBadge status="Signerad" />; },
    },
  ];

  return (
    <>
      <PageHeader title="Personalens enheter"
        description="En rad per person med alla enheter. Personalen signerar själv — inget läsår, enheten är personens tills den lämnas tillbaka."
        actions={<>
          <Button variant="outlined" icon="download" disabled={!allRows.length} onClick={() => exportXlsx('PersonalTilldelningar', [
            { label: 'Personal', value: (r: TRow) => str(r.PersonalNamn) }, { label: 'E-post', value: (r) => str(r.PersonalEpost) },
            { label: 'AssetID', value: (r) => str(r.AssetID) }, { label: 'Serienummer', value: (r) => str(r.EnhetID) }, { label: 'Typ', value: (r) => str(r.Enhetstyp) },
            { label: 'Modell', value: (r) => str(r.Modell) }, { label: 'Mobilnummer', value: (r) => str(r.Mobilnummer) },
            { label: 'Tilldelad', value: (r) => str(r.Tilldelningsdatum).slice(0, 10) }, { label: 'Signatur', value: (r) => str(r.SignaturStatus) },
            { label: 'Återlämnad', value: (r) => str(r['Återlämnad']) },
          ], allRows)}>Exportera</Button>
          <Button variant="outlined" icon="upload_file" disabled={store.readOnly || !!missing} onClick={() => setImporting(true)}>Importera fil</Button>
          <Button icon="badge" disabled={store.readOnly || !!missing} onClick={() => setGiving('')}>Lämna ut enhet</Button>
        </>}
      />
      {!ready ? <PageState /> : (
        <div className="stack" style={{ gap: 20 }}>
          <ProvisionLists keys={['personaltilldelningar']} />
          <ListColumnsCheck list="personaltilldelningar" />
          <div className="grid-4">
            <KpiCard label="Personal med enheter" value={people.filter((p) => p.rows.some((r) => !yes(r['Återlämnad']))).length} icon="groups" tone="blue" delta={`${active.length} enheter`} onClick={() => { setTyp(null); setWaiting(false); setHistory(false); }} />
            <KpiCard label="Mobiler" value={active.filter((r) => str(r.Enhetstyp) === 'Mobil').length} icon="smartphone" tone="violet" onClick={() => setTyp(typ === 'Mobil' ? null : 'Mobil')} />
            <KpiCard label="Datorer" value={active.filter((r) => str(r.Enhetstyp) === 'PC').length} icon="laptop" tone="gray" onClick={() => setTyp(typ === 'PC' ? null : 'PC')} />
            <KpiCard label="Väntar signatur" value={active.filter((r) => !signed(r)).length} icon="draw" tone="amber" onClick={() => setWaiting(!waiting)} />
          </div>
          <div className="rk-filterbar">
            <div className="rk-filterbar__chips">
              <input className="select" style={{ height: 36, width: 240 }} placeholder="Sök namn, enhet, nummer…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Sök" />
              <FilterMenu label="Typ" value={typ} onChange={setTyp} options={STAFF_DEVICE_TYPES.map((v) => ({ value: v, count: active.filter((r) => str(r.Enhetstyp) === v).length }))} />
              <Chip label="Väntar signatur" selected={waiting} count={active.filter((r) => !signed(r)).length} onClick={() => setWaiting(!waiting)} />
              <Chip label="Visa återlämnade" selected={history} onClick={() => setHistory(!history)} />
            </div>
            <div className="rk-filterbar__trailing">
              <SegmentedButton label="Vy" value={view} onChange={(v) => setView(v as 'kort' | 'lista')}
                options={[{ value: 'kort', label: 'Kort', icon: 'grid_view' }, { value: 'lista', label: 'Lista', icon: 'table_rows' }]} />
            </div>
          </div>

          {!shown.length ? (
            <div className="rk-card" style={{ padding: 0 }}>
              <EmptyState icon="badge" title={all.length ? 'Inget matchar filtret' : 'Inga personalenheter ännu'}
                description={all.length ? 'Ta bort ett filter.' : 'Importera PersonalTilldelningar.csv eller lämna ut en enhet.'}
                action={!all.length && !missing ? <Button variant="tonal" icon="upload_file" onClick={() => setImporting(true)}>Importera fil</Button> : undefined} />
            </div>
          ) : view === 'kort' ? (
            <div className="staff-grid">
              {shown.map((p) => (
                <section key={p.key} id={`p-${p.key}`} className="rk-card stack" style={{ gap: 12, padding: 18, outline: focus === p.key ? '3px solid var(--primary)' : undefined }}>
                  <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
                    <Avatar name={p.namn || '?'} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 16 }}>{p.namn}</div>
                      <div className="small muted" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.epost}</div>
                    </div>
                    {p.roll && <Badge tone={p.roll === 'Admin' ? 'primary' : p.roll === 'Ansvarig' ? 'violet' : 'gray'}>{p.roll}</Badge>}
                  </div>
                  <div className="row small" style={{ gap: 16, flexWrap: 'wrap' }}>
                    <span className="row" style={{ gap: 6 }}><Icon name="call" size={16} />{p.mobil ? <span className="mono">{p.mobil}</span> : <span className="muted">Inget nummer</span>}</span>
                    {p.klasser && <span className="row" style={{ gap: 6 }}><Icon name="groups" size={16} />{p.klasser}</span>}
                  </div>
                  <div className="stack" style={{ gap: 2, borderTop: '1px solid var(--line)', paddingTop: 8 }}>{p.rows.map(deviceLine)}</div>
                  <div className="row" style={{ justifyContent: 'flex-end' }}>
                    <Button variant="text" size="sm" icon="add" disabled={store.readOnly || !!missing} onClick={() => setGiving(p.epost)}>Lämna ut mer</Button>
                  </div>
                </section>
              ))}
            </div>
          ) : (
            <DataTable<Person & { id: string }> columns={listCols} rows={shown.map((p) => ({ ...p, id: p.key }))} density="compact"
              onRowClick={(p) => p.rows[0] && setOpenId(p.rows[0]._id)}
              footer={<><span>En rad per person · klicka på en enhet för att öppna den</span><span>{shown.length} personer · {allRows.length} enheter</span></>} />
          )}
        </div>
      )}
      {open && <StaffSheet row={open} device={bySerial.get(serialKey(open.EnhetID))} onClose={() => setOpenId(null)} />}
      {giving !== null && <HandOut devices={devices} initialMail={giving} onClose={() => setGiving(null)} />}
      {importing && <ImportStaff devices={devices} onClose={() => setImporting(false)} />}
    </>
  );
}

export default function Personalenheter() {
  return (
    <React.Suspense fallback={null}>
      <PersonalenheterInner />
    </React.Suspense>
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

function HandOut({ devices, initialMail = '', onClose }: { devices: DeviceView[]; initialMail?: string; onClose(): void }) {
  const store = useStore();
  const staff = store.data.personal.filter((p) => p.Aktiv == null || p.Aktiv === '' || yes(p.Aktiv)).sort((a, b) => str(a.Title).localeCompare(str(b.Title), 'sv'));
  const [mail, setMail] = React.useState(initialMail);
  const [scan, setScan] = React.useState('');
  const [device, setDevice] = React.useState<DeviceView | null>(null);
  const [fb, setFb] = React.useState<string | null>(null);
  const [typ, setTyp] = React.useState('Övrigt');
  const person = staff.find((p) => str(p.Epost).toLowerCase() === mail);
  const [mobil, setMobil] = React.useState(() => str(store.data.personal.find((x) => str(x.Epost).toLowerCase() === initialMail)?.Mobilnummer));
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
