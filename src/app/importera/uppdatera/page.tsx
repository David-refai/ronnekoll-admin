'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Badge, Banner, Button, DataTable, PageHeader, SegmentedButton, StatusBadge, type Column } from '@/ds';
import { PageState, useReady } from '@/components/PageState';
import { log } from '@/lib/actions';
import { buildDevices, serialKey } from '@/lib/derive';
import { deviceStatus, storedDeviceStatus, str } from '@/lib/lists';
import { useStore } from '@/lib/store';
import { pick, readRecords } from '@/lib/table';

/*
 * Uppdatera BEFINTLIGA enheter från en fil (t.ex. Enheter_till_Tilldelad.csv).
 * Matchar på AssetID (eller Serienummer) och skriver bara de valda fälten. Skapar aldrig nya poster.
 * "Status (ny)" används före "Status" om båda finns.
 */
const FIELDS = [
  { key: 'Status', names: ['Status (ny)', 'Ny status', 'Status'] },
  { key: 'Agandetyp', names: ['Agandetyp (ny)', 'Agandetyp', 'Ägandetyp'] },
  { key: 'Plats', names: ['Plats (ny)', 'Plats'] },
  { key: 'TillhorKlass', names: ['TillhorKlass', 'Klass'] },
  { key: 'Kategori', names: ['Kategori'] },
  { key: 'Modell', names: ['Modell'] },
] as const;
type Key = (typeof FIELDS)[number]['key'];

interface Row { id: string; label: string; serial: string; deviceId?: string; changes: Partial<Record<Key, [string, string]>>; problem?: string }

export default function UppdateraEnheter() {
  const store = useStore();
  const ready = useReady();
  const router = useRouter();
  const devices = React.useMemo(() => buildDevices(store.data), [store.data]);
  const [recs, setRecs] = React.useState<Record<string, string>[]>([]);
  const [fileName, setFileName] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [matchOn, setMatchOn] = React.useState<'AssetID' | 'Serienummer'>('AssetID');
  const [use, setUse] = React.useState<Record<Key, boolean>>({ Status: true, Agandetyp: false, Plats: false, TillhorKlass: false, Kategori: false, Modell: false });
  const [running, setRunning] = React.useState(false);
  const [progress, setProgress] = React.useState({ done: 0, total: 0, errors: [] as string[] });
  const [finished, setFinished] = React.useState(false);

  const present = React.useMemo(() => {
    const hdr = recs[0] ? Object.keys(recs[0]) : [];
    const n = (x: string) => x.normalize('NFD').replace(/[̀-ͯ\s_]/g, '').toLowerCase();
    return Object.fromEntries(FIELDS.map((f) => [f.key, f.names.some((nm) => hdr.some((h) => n(h) === n(nm)))])) as Record<Key, boolean>;
  }, [recs]);
  const statusChoices = store.choices('enheter', 'Status', []);

  const rows: Row[] = React.useMemo(() => {
    const byAsset = new Map(devices.filter((d) => d.assetId).map((d) => [serialKey(d.assetId), d]));
    const bySerial = new Map(devices.map((d) => [serialKey(d.serial), d]));
    return recs.map((r, i) => {
      const asset = pick(r, 'AssetID');
      const serial = pick(r, 'Serienummer', 'EnhetID');
      const d = matchOn === 'AssetID' ? byAsset.get(serialKey(asset)) ?? (asset ? undefined : bySerial.get(serialKey(serial))) : bySerial.get(serialKey(serial));
      const label = asset || serial || `rad ${i + 2}`;
      if (!d) return { id: String(i), label, serial, changes: {}, problem: 'Finns inte i Enheter — skapas inte' };
      if (asset && serial && serialKey(d.serial) !== serialKey(serial)) return { id: String(i), label, serial, deviceId: d.id, changes: {}, problem: `Serienumret stämmer inte (${d.serial})` };
      const changes: Row['changes'] = {};
      for (const f of FIELDS) {
        if (!use[f.key] || !present[f.key]) continue;
        let next = pick(r, ...f.names);
        if (!next) continue;
        let cur = str(d.row[f.key]);
        if (f.key === 'Status') { next = storedDeviceStatus(deviceStatus(next)); cur = storedDeviceStatus(d.status); }
        if (next !== cur) changes[f.key] = [cur, next];
      }
      const badStatus = changes.Status && statusChoices.length && !statusChoices.includes(changes.Status[1]);
      return { id: String(i), label, serial: d.serial, deviceId: d.id, changes, problem: badStatus ? `"${changes.Status![1]}" finns inte bland Status-valen` : undefined };
    });
  }, [recs, devices, matchOn, use, present, statusChoices]);

  const toWrite = rows.filter((r) => !r.problem && Object.keys(r.changes).length);
  const problems = rows.filter((r) => r.problem);

  const run = async () => {
    setRunning(true);
    const errors: string[] = [];
    let ok = 0;
    setProgress({ done: 0, total: toWrite.length, errors });
    for (let i = 0; i < toWrite.length; i++) {
      const r = toWrite[i];
      try {
        await store.update('enheter', r.deviceId!, Object.fromEntries(Object.entries(r.changes).map(([k, v]) => [k, v![1]])));
        ok++;
      } catch (e) {
        errors.push(`${r.label}: ${e instanceof Error ? e.message : String(e)}`);
        if (/401|403|token/i.test(String(e))) break;
      }
      setProgress({ done: i + 1, total: toWrite.length, errors: [...errors] });
    }
    await log(store, { typ: 'Ändring', detaljer: `${ok} enheter uppdaterade från ${fileName} (${(Object.keys(use) as Key[]).filter((k) => use[k] && present[k]).join(', ')})` });
    setRunning(false);
    setFinished(true);
  };

  const cols: Column<Row>[] = [
    { key: 'label', label: 'AssetID', mono: true },
    { key: 'serial', label: 'Serienummer', mono: true },
    {
      key: 'changes', label: 'Ändring', sortable: false,
      render: (r) => r.problem ? <Badge tone="amber" icon="warning">{r.problem}</Badge> : Object.keys(r.changes).length ? (
        <span className="stack" style={{ gap: 2 }}>{Object.entries(r.changes).map(([k, v]) => (
          <span key={k} className="row small" style={{ gap: 6 }}>{k}: {k === 'Status' ? <><StatusBadge status={deviceStatus(v![0])} /> → <StatusBadge status={deviceStatus(v![1])} /></> : <>{v![0] || '—'} → <b>{v![1]}</b></>}</span>
        ))}</span>
      ) : <span className="muted small">Oförändrad</span>,
    },
  ];

  return (
    <>
      <PageHeader overline={<a href="#" onClick={(e) => { e.preventDefault(); router.push('/importera'); }} style={{ color: 'var(--primary)', textDecoration: 'none' }}>Importera</a>}
        title="Uppdatera befintliga enheter" description="Läs in en fil och ändra Status (eller andra fält) på enheter som redan finns. Matchar på AssetID — skapar aldrig nya poster." />
      {!ready ? <PageState /> : (
        <div className="stack" style={{ gap: 20 }}>
          <section className="rk-card stack" style={{ gap: 14 }}>
            <input type="file" accept=".csv,.txt,.xlsx" disabled={running} onChange={async (e) => {
              const f = e.target.files?.[0]; if (!f) return;
              setFileName(f.name); setError(null); setFinished(false);
              try { setRecs(await readRecords(f)); } catch (err) { setRecs([]); setError(err instanceof Error ? err.message : String(err)); }
            }} />
            {error && <Banner tone="error" title="Kunde inte läsa filen">{error}</Banner>}
            <div className="row" style={{ gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
              <span className="small" style={{ fontWeight: 600 }}>Matcha på</span>
              <SegmentedButton label="Matcha på" value={matchOn} onChange={(v) => setMatchOn(v as typeof matchOn)} options={[{ value: 'AssetID', label: 'AssetID' }, { value: 'Serienummer', label: 'Serienummer' }]} />
            </div>
            <div className="row" style={{ gap: 16, flexWrap: 'wrap' }}>
              <span className="small" style={{ fontWeight: 600 }}>Fält att uppdatera</span>
              {FIELDS.map((f) => (
                <label key={f.key} className="row small" style={{ gap: 6, opacity: present[f.key] || !recs.length ? 1 : 0.45 }}>
                  <input type="checkbox" checked={use[f.key]} disabled={!!recs.length && !present[f.key]} onChange={(e) => setUse({ ...use, [f.key]: e.target.checked })} /> {f.key}
                </label>
              ))}
            </div>
          </section>
          {recs.length > 0 && (
            <>
              <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                <Badge tone="blue">{toWrite.length} ändras</Badge>
                <Badge tone="gray">{rows.length - toWrite.length - problems.length} oförändrade</Badge>
                {problems.length > 0 && <Badge tone="amber">{problems.length} hoppas över</Badge>}
                <span style={{ flex: 1 }} />
                {finished ? (
                  <Banner tone={progress.errors.length ? 'warning' : 'success'} title={`${progress.done - progress.errors.length} enheter uppdaterade`}>{progress.errors[0] ?? 'Klart.'}</Banner>
                ) : (
                  <Button icon="save" disabled={!toWrite.length || running || store.readOnly} onClick={run}>{running ? `Uppdaterar ${progress.done}/${progress.total}…` : `Uppdatera ${toWrite.length} enheter`}</Button>
                )}
              </div>
              <DataTable<Row> columns={cols} rows={[...problems, ...toWrite, ...rows.filter((r) => !r.problem && !Object.keys(r.changes).length)]} density="compact" />
            </>
          )}
        </div>
      )}
    </>
  );
}
