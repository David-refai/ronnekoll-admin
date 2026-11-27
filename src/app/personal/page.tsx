'use client';

import * as React from 'react';
import { Avatar, Badge, Button, DataTable, Dialog, PageHeader, Switch, TextField, type Column } from '@/ds';
import { PageState, useReady } from '@/components/PageState';
import { deleteRow, log } from '@/lib/actions';
import { ConfirmDelete } from '@/components/ConfirmDelete';
import { activeStaff, unique } from '@/lib/derive';
import { ListColumnsCheck } from '@/components/ListColumnsCheck';
import { pick, readRecords } from '@/lib/table';
import { str, withId, yes, type TRow } from '@/lib/lists';
import { useStore } from '@/lib/store';

const ROLE_FALLBACK = ['Admin', 'Ansvarig', 'Lärare'];

export default function Personal() {
  const store = useStore();
  const ready = useReady();
  const [edit, setEdit] = React.useState<TRow | 'new' | null>(null);
  const [showInactive, setShowInactive] = React.useState(false);
  const rows = withId(store.data.personal).sort((a, b) => str(a.Title).localeCompare(str(b.Title), 'sv'));
  const [importing, setImporting] = React.useState(false);
  const staffCount = React.useMemo(() => {
    const m = new Map<string, number>();
    for (const t of activeStaff(store.data).values()) { const k = str(t.PersonalEpost).toLowerCase(); m.set(k, (m.get(k) ?? 0) + 1); }
    return m;
  }, [store.data]);
  const visible = rows.filter((r) => showInactive || r.Aktiv == null || r.Aktiv === '' || yes(r.Aktiv));

  const columns: Column<TRow>[] = [
    { key: 'Title', label: 'Namn', render: (r) => <span className="row" style={{ gap: 10 }}><Avatar name={str(r.Title) || '?'} /><span style={{ display: 'flex', flexDirection: 'column', lineHeight: '18px' }}><b>{str(r.Title)}</b><span className="rk-muted rk-small">{str(r.Epost)}</span></span></span> },
    { key: 'Roll', label: 'Roll', render: (r) => <Badge tone={str(r.Roll) === 'Admin' ? 'primary' : str(r.Roll) === 'Ansvarig' ? 'violet' : 'gray'}>{str(r.Roll) || '—'}</Badge> },
    { key: 'Mobilnummer', label: 'Mobil', render: (r) => (str(r.Mobilnummer) ? <span className="mono">{str(r.Mobilnummer)}</span> : <span className="rk-muted">—</span>) },
    { key: 'enheter', label: 'Enheter', sortable: false, render: (r) => { const n = staffCount.get(str(r.Epost).toLowerCase()) ?? 0; return n ? <Badge tone="blue">{n}</Badge> : <span className="rk-muted">—</span>; } },
    { key: 'MinKlass', label: 'Klasser', render: (r) => (str(r.MinKlass) === 'ALLA' ? 'Alla klasser' : str(r.MinKlass) || '—') },
    { key: 'Aktiv', label: 'Aktiv', render: (r) => (r.Aktiv == null || r.Aktiv === '' || yes(r.Aktiv) ? <Badge tone="green">Ja</Badge> : <Badge tone="gray">Nej</Badge>) },
  ];

  return (
    <>
      <PageHeader title="Personal & behörigheter" description="Lärare och personal som använder lärarappen: roll och vilka klasser de ansvarar för."
        actions={<>
          <Button variant="outlined" icon="upload_file" disabled={store.readOnly} onClick={() => setImporting(true)}>Uppdatera från fil</Button>
          <Button icon="person_add" disabled={store.readOnly} onClick={() => setEdit('new')}>Lägg till</Button>
        </>} />
      {!ready ? <PageState /> : (
        <div className="stack" style={{ gap: 20 }}>
          <ListColumnsCheck list="personal" />
          <Switch checked={showInactive} onChange={setShowInactive} label="Visa inaktiva" />
          <DataTable<TRow> columns={columns} rows={visible} onRowClick={(r) => setEdit(r)} />
        </div>
      )}
      {importing && <StaffImport onClose={() => setImporting(false)} />}
      {edit && <StaffDialog row={edit === 'new' ? null : edit} classes={unique(store.data.elever.map((e) => str(e.Klass)))} onClose={() => setEdit(null)} />}
    </>
  );
}

function StaffDialog({ row, classes, onClose }: { row: TRow | null; classes: string[]; onClose(): void }) {
  const store = useStore();
  const roles = store.choices('personal', 'Roll', ROLE_FALLBACK);
  const [name, setName] = React.useState(str(row?.Title));
  const [mail, setMail] = React.useState(str(row?.Epost));
  const [mobil, setMobil] = React.useState(str(row?.Mobilnummer));
  const [roll, setRoll] = React.useState(str(row?.Roll) || 'Lärare');
  const initial = str(row?.MinKlass);
  const [alla, setAlla] = React.useState(initial === 'ALLA');
  const [kl, setKl] = React.useState<string[]>(initial && initial !== 'ALLA' ? initial.split(/[,;\s]+/).filter(Boolean) : []);
  const [aktiv, setAktiv] = React.useState(row ? row.Aktiv == null || row.Aktiv === '' || yes(row.Aktiv) : true);
  const [busy, setBusy] = React.useState(false);
  const [del, setDel] = React.useState(false);

  if (del && row) {
    return (
      <ConfirmDelete title={`Ta bort ${str(row.Title)}?`} onClose={() => setDel(false)}
        onConfirm={async () => { await deleteRow(store, 'personal', row._id, `${str(row.Title)} (${str(row.Epost)})`); store.toast({ icon: 'delete', message: `${str(row.Title)} borttagen` }); onClose(); }}>
        <span>{str(row.Title)} förlorar åtkomsten till lärarappen. Vill du bara pausa åtkomsten — stäng av <b>Aktiv</b> i stället.</span>
      </ConfirmDelete>
    );
  }

  const save = async () => {
    setBusy(true);
    const values = { Title: name.trim(), Epost: mail.trim().toLowerCase(), Roll: roll, MinKlass: alla ? 'ALLA' : kl.join(', '), Aktiv: aktiv ? 'Ja' : 'Nej', Mobilnummer: mobil.trim() };
    try {
      if (row) await store.update('personal', row._id, values);
      else await store.create('personal', values);
      await log(store, { typ: 'Behörighet', detaljer: `${values.Title}: ${values.Roll}, klasser ${values.MinKlass || '—'}${aktiv ? '' : ', inaktiv'}` });
      store.toast({ icon: 'check_circle', message: `${values.Title} sparad` });
      onClose();
    } catch (e) {
      store.toast({ icon: 'error', message: e instanceof Error ? e.message : String(e) });
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={onClose} icon="badge" title={row ? str(row.Title) : 'Lägg till personal'}
      actions={<>{row && <Button variant="danger-text" icon="delete" disabled={store.readOnly} onClick={() => setDel(true)}>Ta bort</Button>}<Button variant="text" onClick={onClose}>Avbryt</Button><Button disabled={!name.trim() || !mail.includes('@') || busy || store.readOnly} onClick={save}>Spara</Button></>}>
      <div className="form-grid">
        <TextField label="Namn" value={name} onChange={(e) => setName(e.target.value)} />
        <TextField label="E-post" value={mail} onChange={(e) => setMail(e.target.value)} placeholder="fornamn.efternamn@malmo.se" />
        <TextField label="Mobilnummer" value={mobil} onChange={(e) => setMobil(e.target.value)} placeholder="070-123 45 67" />
      </div>
      <div>
        <label className="field-label" htmlFor="st-roll">Roll i lärarappen</label>
        <select id="st-roll" className="select" value={roll} onChange={(e) => setRoll(e.target.value)}>{roles.map((r) => <option key={r}>{r}</option>)}</select>
      </div>
      <Switch checked={alla} onChange={setAlla} label="Ansvarar för alla klasser" />
      {!alla && (
        <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
          {classes.map((k) => (
            <button key={k} type="button" className={`rk-chip rk-chip--filter${kl.includes(k) ? ' is-on' : ''}`} onClick={() => setKl(kl.includes(k) ? kl.filter((x) => x !== k) : [...kl, k])}>{k}</button>
          ))}
        </div>
      )}
      <Switch checked={aktiv} onChange={setAktiv} label="Aktiv" />
    </Dialog>
  );
}

/**
 * Updates existing staff from a file, matched on Epost. Writes only the columns present in the file
 * (Mobilnummer, and MinKlass/Roll if they are there) and only when the value differs. Never creates or deletes anyone.
 */
function StaffImport({ onClose }: { onClose(): void }) {
  const store = useStore();
  const [recs, setRecs] = React.useState<Record<string, string>[]>([]);
  const [name, setName] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [fields, setFields] = React.useState<Record<string, boolean>>({ Mobilnummer: true, MinKlass: false, Roll: false });
  const [busy, setBusy] = React.useState(false);
  const [done, setDone] = React.useState<string | null>(null);
  const byMail = new Map(store.data.personal.map((p) => [str(p.Epost).toLowerCase(), p]));

  const plan = recs.map((r) => {
    const mail = pick(r, 'Epost', 'E-post', 'Email').toLowerCase();
    const p = byMail.get(mail);
    const changes: Record<string, string> = {};
    if (p) for (const f of Object.keys(fields)) {
      if (!fields[f] || !Object.keys(r).some((k) => k.toLowerCase() === f.toLowerCase())) continue;
      const v = pick(r, f);
      if (v !== str(p[f])) changes[f] = v;
    }
    return { mail, name: pick(r, 'Title', 'Namn') || mail, p, changes };
  });
  const toWrite = plan.filter((x) => x.p && Object.keys(x.changes).length);
  const unknown = plan.filter((x) => x.mail && !x.p);

  const run = async () => {
    setBusy(true);
    let ok = 0;
    const errs: string[] = [];
    for (const x of toWrite) {
      try { await store.update('personal', x.p!._id, x.changes); ok++; } catch (e) { errs.push(`${x.name}: ${e instanceof Error ? e.message : String(e)}`); }
    }
    await log(store, { typ: 'Ändring', detaljer: `Personal uppdaterad från ${name}: ${ok} personer (${Object.keys(fields).filter((f) => fields[f]).join(', ')})` });
    setDone(`${ok} uppdaterade${errs.length ? ` · ${errs.length} fel: ${errs[0]}` : ''}`);
    setBusy(false);
  };

  return (
    <Dialog open onClose={onClose} icon="upload_file" title="Uppdatera personal från fil"
      actions={done ? <Button onClick={onClose}>Klar</Button> : <><Button variant="text" onClick={onClose}>Avbryt</Button><Button disabled={!toWrite.length || busy || store.readOnly} onClick={run}>{busy ? 'Uppdaterar…' : `Uppdatera ${toWrite.length}`}</Button></>}>
      {done ? <span>{done}</span> : (
        <>
          <span className="small muted">Matchar på <b>Epost</b>. Bara valda kolumner skrivs, och bara där värdet skiljer sig. Ingen läggs till eller tas bort.</span>
          <input type="file" accept=".csv,.txt,.xlsx" onChange={async (e) => {
            const f = e.target.files?.[0]; if (!f) return;
            setName(f.name); setError(null);
            try { setRecs(await readRecords(f)); } catch (err) { setRecs([]); setError(err instanceof Error ? err.message : String(err)); }
          }} />
          {error && <span className="small" style={{ color: 'var(--status-red)' }}>{error}</span>}
          <div className="row" style={{ gap: 16, flexWrap: 'wrap' }}>
            {Object.keys(fields).map((f) => (
              <label key={f} className="row small" style={{ gap: 6 }}>
                <input type="checkbox" checked={fields[f]} onChange={(e) => setFields({ ...fields, [f]: e.target.checked })} /> {f}
              </label>
            ))}
          </div>
          {recs.length > 0 && (
            <div className="stack small" style={{ gap: 4 }}>
              <span><b>{toWrite.length}</b> ändras · {plan.filter((x) => x.p && !Object.keys(x.changes).length).length} oförändrade · {unknown.length} finns inte i Personal</span>
              {toWrite.slice(0, 8).map((x) => <span key={x.mail} className="muted">{x.name}: {Object.entries(x.changes).map(([k, v]) => `${k} → ${v || '(tomt)'}`).join(', ')}</span>)}
              {unknown.length > 0 && <span className="muted">Saknas i Personal: {unknown.map((x) => x.name).join(', ')}</span>}
            </div>
          )}
        </>
      )}
    </Dialog>
  );
}
