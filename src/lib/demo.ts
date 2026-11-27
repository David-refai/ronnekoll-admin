/** Deterministic sample data using the real SharePoint column names. Used in Demoläge. */

import type { Data, Row } from './lists';

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIRST = ['Alva', 'Elias', 'Noor', 'Leo', 'Maja', 'Hamza', 'Wilma', 'Omar', 'Ebba', 'Liam', 'Sara', 'Adam', 'Alice', 'Yusuf', 'Ella', 'Hugo', 'Leila', 'Isak', 'Freja', 'Ali', 'Livia', 'Nils', 'Amira', 'Theo', 'Selma', 'Khalid', 'Jana', 'Viktor', 'Nora', 'Rayan'];
const LAST = ['Nilsson', 'Berg', 'Haddad', 'Andersson', 'Lund', 'Ali', 'Ek', 'Hassan', 'Svensson', 'Karlsson', 'Johansson', 'Mohammed', 'Lindqvist', 'Persson', 'Yilmaz', 'Olsson', 'Fosstveit', 'Asenov', 'Al Hussein', 'Sjöberg'];
const CLASSES = ['7A', '7B', '7C', '8A', '8B', '8C', '9A', '9B', '9C'];
const MODELS: [string, string, string, number][] = [
  ['HP Fortis Flip G1m 11', 'Chromebook', '2025-08-10', 96],
  ['HP Fortis x360 11 inch G5', 'Chromebook', '2024-08-12', 72],
  ['HP Chromebook 11 G9', 'Chromebook', '2021-08-16', 46],
  ['Lenovo ThinkPad L13', 'PC', '2022-06-01', 22],
  ['iPad 9', 'iPad', '2022-08-20', 12],
];
const TEACHERS = [
  ['Charlotta Woll', 'charlotta.woll@malmo.se', 'Admin', 'ALLA'],
  ['Jacob Mhand Sheik-Khalil', 'mhand.sheik-khalil@malmo.se', 'Lärare', '8B'],
  ['Hanna Hedin', 'hanna.hedin@malmo.se', 'Ansvarig', '7A'],
  ['Sara Ek', 'sara.ek@malmo.se', 'Lärare', '7C'],
  ['Johan Lind', 'johan.lind@malmo.se', 'Lärare', '9B'],
  ['Maria Persson', 'maria.persson@malmo.se', 'Lärare', '8A'],
];

const iso = (d: Date) => d.toISOString();
const day = (base: Date, n: number) => new Date(base.getTime() + n * 86400000);
const pad = (n: number, w = 3) => String(n).padStart(w, '0');

export function makeDemo(now = new Date()): Data {
  const r = rng(20260927);
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const row = (id: number, created: Date, fields: Record<string, unknown>): Row => ({
    _id: String(id),
    _created: iso(created),
    _modified: iso(created),
    ...fields,
  });
  const serial = (prefix: string) => prefix + Array.from({ length: 6 }, () => '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(r() * 34)]).join('');

  /* Students */
  const elever: Row[] = [];
  let eid = 100;
  CLASSES.forEach((k) => {
    const n = 23 + Math.floor(r() * 5);
    for (let i = 0; i < n; i++) {
      eid++;
      const fn = pick(FIRST), ln = pick(LAST);
      const year = 2010 + (k[0] === '9' ? 1 : k[0] === '8' ? 2 : 3);
      elever.push(row(eid, day(now, -400), {
        Title: `${fn} ${ln}`,
        ElevID: 'ELEV' + pad(eid, 5),
        Fornamn: fn,
        Efternamn: ln,
        Klass: k,
        Personnr: `${String(year).slice(2)}${pad(1 + Math.floor(r() * 12), 2)}${pad(1 + Math.floor(r() * 28), 2)}-${pad(Math.floor(r() * 10000), 4)}`,
        Epost: `utb${(fn.slice(0, 4) + ln.slice(0, 4)).toLowerCase().replace(/[^a-z]/g, '')}${eid % 100}@skola.malmo.se`,
        Tagg: r() > 0.7 ? 'Ja' : '',
        Skåpnummer: String(100 + Math.floor(r() * 300)),
      }));
    }
  });

  /* Devices */
  const enheter: Row[] = [];
  let did = 0, asset = 100;
  MODELS.forEach(([modell, produkt, bought, count]) => {
    for (let i = 0; i < count; i++) {
      did++; asset++;
      const kategori = produkt === 'Chromebook' ? (r() > 0.1 ? 'Elev' : 'Lånepool') : 'Personal';
      enheter.push(row(did, new Date(bought), {
        Title: r() > 0.02 ? 'RÖGR' + asset : '',
        Serienummer: serial(produkt === 'iPad' ? 'DMP' : produkt === 'PC' ? 'PF' : '5CD'),
        ProduktID: produkt,
        Kategori: kategori,
        Modell: modell,
        Status: 'Tillgänglig',
        Plats: kategori === 'Personal' ? 'Personalrum' : 'IT-förråd',
        Inköpsdatum: bought,
        Anteckningar: '',
        TillhorKlass: '',
        Agandetyp: kategori === 'Elev' ? 'Tilldelad elev' : kategori === 'Lånepool' ? 'Låna dator' : 'Personal',
        Senastinventerad: iso(day(now, -Math.floor(r() * 160))).slice(0, 10),
      }));
    }
  });
  // AssetID is the renamed Title column in Enheter
  enheter.forEach((e) => { e.AssetID = e.Title; delete e.Title; });

  /* Assignments: most students get a Chromebook from the Elev pool */
  const tilldelningar: Row[] = [];
  const pool = enheter.filter((e) => e.Kategori === 'Elev');
  let tid = 0;
  elever.forEach((s, i) => {
    if (r() < 0.03 || i >= pool.length) return; // some students without device
    const d = pool[i];
    const when = day(now, -30 - Math.floor(r() * 20));
    tid++;
    const signed = r() > 0.15;
    const teacher = pick(TEACHERS);
    tilldelningar.push(row(tid, when, {
      Title: 'TIL-' + iso(when).replace(/\D/g, '').slice(0, 14),
      EnhetID: d.Serienummer,
      ElevNamn: s.Title,
      ElevID: s.ElevID,
      Klass: s.Klass,
      PersonalID: teacher[1],
      Tilldelningsdatum: iso(when).slice(0, 10),
      Återlämnad: 'Nej',
      PåminnelseSkickad: '',
      SignaturAv: signed ? 'Vårdnadshavare' : '',
      KontraktURL: '',
      SignaturDatum: signed ? iso(day(when, 3)).slice(0, 10) : '',
      Vårdnadshavare: '',
      ContractRequired: r() > 0.3 ? 'Ja' : 'Nej',
      SignaturStatus: signed ? 'Signerad' : 'Väntar signatur',
    }));
    d.Status = 'Tilldelad';
    d.TillhorKlass = s.Klass;
    d.Plats = 'Hos elev';
  });

  /* Some broken / repair / scrapped */
  const assignedDevices = enheter.filter((e) => e.Status === 'Tilldelad');
  for (let i = 0; i < 9; i++) { const d = assignedDevices[Math.floor(r() * assignedDevices.length)]; d.Status = 'Trasig'; d.Plats = 'IT-rummet'; }
  for (let i = 0; i < 6; i++) { const d = pick(enheter.filter((e) => e.Status === 'Tillgänglig')); d.Status = 'Under reparation'; d.Plats = 'Hos leverantör'; }
  for (let i = 0; i < 4; i++) { const d = pick(enheter.filter((e) => e.Status === 'Tillgänglig' && e.ProduktID === 'iPad')); if (d) { d.Status = 'Scrapped'; d.Plats = 'Återvinning'; } }
  const missing = pick(enheter.filter((e) => e.Status === 'Tillgänglig'));
  missing.Status = 'Saknas'; missing.Plats = 'Okänd';

  /* Temporary loans */
  const utlaningar: Row[] = [];
  const loanPool = enheter.filter((e) => e.Kategori === 'Lånepool' && e.Status === 'Tillgänglig');
  for (let i = 0; i < 14; i++) {
    const s = pick(elever), d = loanPool[i % loanPool.length];
    const when = day(now, -Math.floor(r() * 25) - (i < 3 ? 0 : 1));
    const active = i < 3;
    utlaningar.push(row(i + 1, when, {
      Title: s.Title, ElevNamn: s.Title, EnhetID: d.Serienummer, ElevID: s.ElevID, PersonalID: 'david',
      Utlåningsdatum: iso(when).slice(0, 10), Återlämningsdatum: active ? '' : iso(when).slice(0, 10),
      Status: active ? 'Aktiv' : 'Återlämnad', Klass: s.Klass,
    }));
    if (active) d.Status = 'Utlånad';
  }

  /* Faults */
  const typer = ['Skärm', 'Tangentbord', 'Batteri', 'Laddare', 'Mjukvara', 'Fel'];
  const prios = ['Låg', 'Normal', 'Normal', 'Hög', 'Akut'];
  const fstatus = ['Klar', 'Klar', 'Klar', 'Klar', 'Klar', 'Pågående'];
  const felanmalningar: Row[] = [];
  for (let i = 0; i < 42; i++) {
    const d = pick(enheter);
    const when = day(now, -Math.floor(r() * 63));
    const st = i < 9 ? pick(['Ny', 'Pågående', 'Skickad på reparation']) : pick(fstatus);
    felanmalningar.push(row(i + 1, when, {
      AssetID: `${d.Serienummer}-${iso(when).slice(0, 10)}`,
      EnhetID: d.Serienummer,
      Beskrivning: pick(['går inte att ladda', 'spricka i skärmen', 'tangenter saknas', 'startar inte', 'laddaren trasig', 'blå skärm vid start']),
      Prioritet: pick(prios), Status: st, AnmäldAv: pick(TEACHERS)[0],
      Åtgärd: st === 'Klar' ? 'Bytt del' : '', TypAvFel: pick(typer), BildURL: '',
    }));
  }

  /* Activity log */
  const aktivitetslogg: Row[] = [];
  tilldelningar.slice(-25).forEach((t, i) => {
    aktivitetslogg.push(row(i + 1, new Date(t._created), {
      Title: 'Tilldelning', Typ: 'Tilldelning', EnhetID: t.EnhetID, Användare: 'David',
      Tidpunkt: t._created, Detaljer: `Tilldelad till ${t.ElevNamn}`, ElevID: t.ElevID,
    }));
  });

  /* School issues (vaktmästare) */
  const skolarenden: Row[] = [];
  const platser = ['Klassrum', 'Korridor', 'Matsal', 'Idrottshall', 'Annat'];
  for (let i = 0; i < 18; i++) {
    const t = pick(TEACHERS);
    const when = day(now, -Math.floor(r() * 40));
    const done = i > 4 && r() > 0.3;
    skolarenden.push(row(i + 1, when, {
      Title: '', Starttid: iso(when), Slutförandetid: done ? iso(day(when, 2)) : '', 'E-post': t[1], Namn: t[0],
      Beskrivning: pick(['Bläcket är slut så skrivaren 7161 funkar inte.', 'Lampan blinkar i taket.', 'Dörren går inte att låsa.', 'Projektorn visar ingen bild.', 'Kranen läcker.']),
      Plats: pick(platser), Status: done ? 'Klar' : pick(['Ny', 'Pågående']), Annat: pick(['Kopieringsrum andra vån', 'Sal 204', '', 'Plan 1']), TypAvFel: pick(['Övrigt', 'El', 'Lås', 'IT i klassrum', 'VVS']),
    }));
  }

  /* Password requests */
  const losenord: Row[] = [];
  for (let i = 0; i < 12; i++) {
    const s = pick(elever), t = pick(TEACHERS);
    const st = i < 2 ? 'Ny' : i < 3 ? 'Behandlas' : 'Klart';
    losenord.push(row(i + 1, day(now, -i * 3), {
      Title: s.Title, Klass: s.Klass, Status: st, Datum: iso(day(now, -i * 3)).slice(0, 10),
      ÖnskatLosenord: st === 'Klart' ? '' : pick(['Boss1234', 'rtxamd', 'Sommar2026']), Typ: pick(['Eget förslag', 'Slumpat']),
      BegardAv: t[0], ElevEpost: s.Epost,
    }));
  }

  const personal: Row[] = TEACHERS.map((t, i) => row(i + 1, day(now, -300), { Title: t[0], Epost: t[1], Roll: t[2], Aktiv: 'Ja', MinKlass: t[3] }));

  const inventeringar: Row[] = [row(1, day(now, -15), { Title: 'Inventering 8B', Startdatum: iso(day(now, -15)).slice(0, 10), Status: 'Avslutad', UtfördAv: 'David' })];

  /* Fire extinguishers */
  const ext: [string, string, string, number, string][] = [
    ['A-huset plan 0', 'Huvudentré', 'Pulver 6 kg', 165, 'OK'], ['A-huset plan 1', 'Korridor vid A-104', 'Pulver 6 kg', 18, 'OK'],
    ['Matsal', 'Kök, vid utgång', 'Kolsyra 5 kg', -4, 'OK'], ['B-huset plan 2', 'B-214, bakom dörren', 'Pulver 6 kg', 245, 'Fel anmält'],
    ['Idrottshall', 'Redskapsförråd', 'Pulver 6 kg', 28, 'OK'], ['C-huset', 'Slöjdsal trä', 'Skum 6 l', 100, 'Byte beställt'],
    ['A-huset plan 0', 'IT-rummet', 'Kolsyra 2 kg', 320, 'OK'], ['A-huset plan 1', 'Personalrum', 'Pulver 6 kg', 212, 'OK'],
    ['B-huset plan 1', 'Trapphus', 'Pulver 6 kg', 192, 'OK'], ['B-huset plan 2', 'Korridor B-2', 'Pulver 6 kg', 150, 'OK'],
    ['C-huset', 'Slöjdsal metall', 'Kolsyra 5 kg', 300, 'OK'], ['C-huset', 'Hemkunskap', 'Brandfilt', 400, 'OK'],
    ['Idrottshall', 'Entré', 'Pulver 6 kg', 260, 'OK'], ['Matsal', 'Matsal, norra väggen', 'Pulver 6 kg', 180, 'OK'],
    ['A-huset plan 2', 'Bibliotek', 'Pulver 6 kg', 140, 'OK'], ['A-huset plan 2', 'Korridor vid A-210', 'Pulver 6 kg', 230, 'OK'],
    ['B-huset plan 0', 'Elevhälsan', 'Pulver 2 kg', 90, 'OK'], ['B-huset plan 0', 'Musiksal', 'Kolsyra 2 kg', 350, 'OK'],
  ];
  const brandslackare: Row[] = ext.map(([plats, detalj, typ, days, status], i) => row(i + 1, day(now, -300), {
    Title: `BS-${String(i + 1).padStart(2, '0')}`, Plats: plats, PlatsDetalj: detalj, Typ: typ,
    GiltigTill: iso(day(now, days)).slice(0, 10), SenasteService: iso(day(now, days - 365)).slice(0, 10), Serviceforetag: '', Status: status, Anteckningar: '',
  }));
  const brandkontroller: Row[] = [];
  let bk = 0;
  brandslackare.forEach((b, i) => {
    // last month for all, this month for the first six
    const last = new Date(now.getFullYear(), now.getMonth() - 1, 2);
    brandkontroller.push(row(++bk, last, { Title: `${b.Title}-${iso(last).slice(0, 7)}`, BrandslackareNr: b.Title, Datum: iso(last).slice(0, 10), Resultat: 'OK', UtfordAv: 'David' }));
    if (i < 6) {
      const d = new Date(now.getFullYear(), now.getMonth(), 1, 8, 10 + i);
      brandkontroller.push(row(++bk, d, { Title: `${b.Title}-${iso(d).slice(0, 7)}`, BrandslackareNr: b.Title, Datum: iso(d), Resultat: b.Status === 'Fel anmält' ? 'Fel' : 'OK', Felorsak: b.Status === 'Fel anmält' ? 'Plomb eller sprint bruten' : '', UtfordAv: 'David' }));
    }
  });

  /* Repairs: four devices out with the supplier, two back */
  const reparationer: Row[] = [];
  const sentFaults = felanmalningar.filter((f) => f.Status === 'Skickad på reparation').slice(0, 4);
  const lev = ['HP garanti', 'HP garanti', 'Atea', 'HP garanti'];
  const ago = [12, 7, 35, 7];
  sentFaults.forEach((f, i) => {
    const sent = day(now, -ago[i]);
    reparationer.push(row(i + 1, sent, {
      Title: `${f.EnhetID} · ${iso(sent).slice(0, 10)}`, EnhetID: f.EnhetID, FelanmalanID: f._id, Kollinummer: `0037073025401235${pad(2210 + i * 17, 4)}`,
      Leverantor: lev[i], Arendenummer: i === 3 ? '' : `5104 ${pad(880 + i * 11)} ${pad(371 + i * 7)}`, Skickad: iso(sent).slice(0, 10), Mottagen: '', Status: 'Skickad på reparation', Atgard: '',
    }));
    const d = enheter.find((e) => e.Serienummer === f.EnhetID);
    if (d) d.Status = 'Under reparation';
  });
  felanmalningar.filter((f) => f.Status === 'Skickad på reparation').slice(4).forEach((f) => { f.Status = 'Pågående'; });
  const back = felanmalningar.filter((f) => f.Status === 'Klar').slice(0, 2);
  back.forEach((f, i) => {
    const sent = day(now, -(30 + i * 9));
    reparationer.push(row(10 + i, sent, {
      Title: `${f.EnhetID} · ${iso(sent).slice(0, 10)}`, EnhetID: f.EnhetID, FelanmalanID: f._id, Kollinummer: `003707302540123${pad(41120 + i, 5)}`,
      Leverantor: 'HP garanti', Arendenummer: `5104 7${pad(i * 31)} 120`, Skickad: iso(sent).slice(0, 10), Mottagen: iso(day(sent, 8 + i * 3)).slice(0, 10),
      Status: i ? 'Mottagen – ej reparerad' : 'Mottagen – reparerad', Atgard: i ? 'Vätskeskada täcks inte av garantin' : 'Bytt skärm. Testad OK.',
    }));
  });

  /* Staff devices (PersonalTilldelningar) */
  const personaltilldelningar: Row[] = [];
  enheter.filter((e) => e.Kategori === 'Personal' && !['Kasserad', 'Scrapped', 'Saknas'].includes(String(e.Status))).slice(0, 8).forEach((e, i) => {
    const t = TEACHERS[i % TEACHERS.length];
    const when = day(now, -40 - i * 9);
    personaltilldelningar.push(row(500 + i, when, {
      Title: `PTIL-${e.AssetID}`, EnhetID: e.Serienummer, AssetID: e.AssetID, Enhetstyp: /ipad/i.test(String(e.Modell)) ? 'iPad' : 'PC', Modell: e.Modell,
      PersonalNamn: t[0], PersonalEpost: t[1], Mobilnummer: i % 3 ? `070-835 0${i} ${50 + i}` : '', Tilldelningsdatum: iso(when).slice(0, 10),
      Återlämnad: 'Nej', SignaturStatus: i % 4 ? 'Signerad' : 'Väntar', SignaturDatum: i % 4 ? iso(when).slice(0, 10) : '', KontraktURL: '', Anteckningar: '',
    }));
    e.Status = 'Tilldelad';
  });

  return {
    brandslackare, brandkontroller, reparationer, personaltilldelningar,
    enheter, elever, personal, tilldelningar, aterlamningar: [], utlaningar, felanmalningar,
    inventeringar, inventeringsrader: [], aktivitetslogg, losenord, skolarenden,
  };
}
