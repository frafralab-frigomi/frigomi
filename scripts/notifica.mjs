// FrigoMì • notifica push delle 19:00 (eseguita da GitHub Actions: vedi .github/workflows/notifica.yml)
// Legge dal database i prodotti scaduti o in scadenza entro 48 ore (gli stessi della campanella) e li manda
// a tutti i telefoni che hanno attivato le notifiche. Se non c'è nulla da segnalare, non invia niente.
import webpush from 'web-push';

const {
  PROJECT_ID = 'frigomi',
  ROOM = 'MILANO-VINC-PEPPE',
  VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY,
  VAPID_SUBJECT = 'mailto:frigomi@users.noreply.github.com',
  FORCE = 'false',                                   // "true" = invia subito (prova manuale), ignora l'orario
  FIRESTORE_BASE = 'https://firestore.googleapis.com',
} = process.env;

if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) { console.error('❌ Manca VAPID_PRIVATE_KEY: aggiungila in GitHub → Settings → Secrets and variables → Actions.'); process.exit(1); }

/* ---- ora di Milano ---- */
const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
  .formatToParts(new Date()).map(x => [x.type, x.value]));
const oggi = `${p.year}-${p.month}-${p.day}`, ora = +p.hour;
console.log(`Ora a Milano: ${oggi} ${p.hour}:xx — stanza ${ROOM}`);
if (FORCE !== 'true' && ora !== 19) { console.log('Non sono le 19 a Milano: nessun invio (normale: il programma parte due volte per gestire ora legale/solare).'); process.exit(0); }

/* ---- Firestore (REST, senza login: le regole del database sono aperte) ---- */
const root = `${FIRESTORE_BASE}/v1/projects/${PROJECT_ID}/databases/(default)/documents`;
const val = v => !v ? null : 'stringValue' in v ? v.stringValue : 'integerValue' in v ? +v.integerValue : 'doubleValue' in v ? v.doubleValue : 'booleanValue' in v ? v.booleanValue : null;
async function lista(path) {
  const out = []; let tok = '';
  do {
    const r = await fetch(`${root}/${path}?pageSize=300${tok ? '&pageToken=' + encodeURIComponent(tok) : ''}`);
    if (!r.ok) throw new Error(`Firestore ${r.status} su ${path}: ${(await r.text()).slice(0, 300)}`);
    const j = await r.json(); tok = j.nextPageToken || '';
    for (const d of j.documents || []) out.push({ id: d.name.split('/').pop(), ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, val(v)])) });
  } while (tok);
  return out;
}
const giorni = iso => Math.round((Date.UTC(...iso.split('-').map((n, i) => i == 1 ? n - 1 : +n)) - Date.UTC(...oggi.split('-').map((n, i) => i == 1 ? n - 1 : +n))) / 864e5);

const prodotti = (await lista(`rooms/${ROOM}/items`)).filter(i => i.expiry && giorni(i.expiry) <= 2).sort((a, b) => a.expiry.localeCompare(b.expiry));
console.log(`Prodotti scaduti o in scadenza entro 48 ore: ${prodotti.length}`);
if (!prodotti.length) { console.log('Niente da segnalare: nessuna notifica.'); process.exit(0); }

/* ---- testo della notifica ---- */
const nome = i => (i.generic || i.name || 'Prodotto') + (i.qty > 1 ? ` ×${i.qty}` : '');
const gruppi = [
  ['⚠️ Scaduti', prodotti.filter(i => giorni(i.expiry) < 0)],
  ['🚨 Oggi', prodotti.filter(i => giorni(i.expiry) == 0)],
  ['⏳ Entro 48 ore', prodotti.filter(i => giorni(i.expiry) > 0)],
].filter(g => g[1].length);
let body = gruppi.map(([t, l]) => `${t}: ${l.map(nome).join(', ')}`).join(' · ');
if (body.length > 170) body = body.slice(0, 167).replace(/[,·:]?\s*[^,·:\s]*$/, '') + '…';
const n = prodotti.length;
const payload = JSON.stringify({ title: `🍽️ FrigoMì • ${n} ${n == 1 ? 'prodotto' : 'prodotti'} da usare`, body, tag: 'frigomi-' + oggi, url: './' });

/* ---- invio ---- */
webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
const telefoni = (await lista(`rooms/${ROOM}/push`)).filter(s => s.endpoint && s.p256dh && s.auth);
console.log(`Telefoni con le notifiche attive: ${telefoni.length}`);
if (!telefoni.length) { console.log('Nessun telefono registrato: apri FrigoMì dalla Home e premi "Attiva" per ricevere le notifiche.'); process.exit(0); }
let inviate = 0, errori = 0;
for (const s of telefoni) {
  try {
    await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 6 * 3600, urgency: 'high' });
    inviate++; console.log(`✅ inviata a ${s.user || '?'} (${s.ua || ''})`);
  } catch (e) {
    if (e.statusCode === 404 || e.statusCode === 410) { // telefono non più valido: lo tolgo dall'elenco
      await fetch(`${root}/rooms/${ROOM}/push/${s.id}`, { method: 'DELETE' }); console.log(`🧹 rimosso telefono non più valido (${s.user || '?'})`);
    } else { errori++; console.log(`❌ errore ${e.statusCode || ''} per ${s.user || '?'}: ${String(e.body || e.message).slice(0, 200)}`); }
  }
}
console.log(`Fatto: ${inviate} inviate, ${errori} errori.`);
if (errori && !inviate) process.exit(1);
