require('dotenv').config();
const express = require('express');
const rateLimit = require('express-rate-limit');
const { parsePhoneNumberFromString } = require('libphonenumber-js');
const Database = require('better-sqlite3');

const app = express();

app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(express.json({ limit: '8kb' }));
app.use(rateLimit({ windowMs: 60 * 1000, limit: 45, standardHeaders: 'draft-7', legacyHeaders: false }));

const db = new Database(process.env.DB_PATH || './agcaller-community.sqlite');
db.pragma('journal_mode = WAL');
db.exec(`
  CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    phone_e164 TEXT NOT NULL,
    label TEXT,
    kind TEXT NOT NULL CHECK(kind IN ('business','spam')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_reports_phone ON reports(phone_e164);
`);
const insert = db.prepare('INSERT INTO reports(phone_e164,label,kind) VALUES(?,?,?)');

app.get('/health', (_req,res) => res.json({ok:true, service:'AG Caller Community Intelligence + ParseAPI CNAM', version:3}));

function normalize(raw) {
  const parsed = parsePhoneNumberFromString(String(raw || '').trim());
  return parsed && parsed.isPossible() ? parsed.number : null;
}
app.get('/lookup', async (req,res) => {
  const phone = normalize(req.query.phone);
  if (!phone) return res.status(400).json({name:null, error:'Provide a possible international number in E.164 format.'});
  const rows = db.prepare(`SELECT label,kind,COUNT(*) AS votes FROM reports
      WHERE phone_e164=? AND label IS NOT NULL AND label<>'' GROUP BY label,kind ORDER BY votes DESC`).all(phone);
  const business = rows.find(r => r.kind === 'business' && r.votes >= 3);
  const spam = db.prepare(`SELECT COUNT(*) AS votes FROM reports WHERE phone_e164=? AND kind='spam'`).get(phone).votes;

  // Try external CNAM source first when a server-side key is configured. Keep the API key
  // on the backend (never in the Android APK). Provider response may legitimately have no name.
  let providerName = null;
  let providerSource = null;
  const parseApiKey = process.env.PARSEAPI_KEY;
  if (!business && parseApiKey) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 6500);
      const providerUrl = `https://api.parseapi.com/caller/${encodeURIComponent(phone)}`;
      try {
        const providerResponse = await fetch(providerUrl, {
          headers: { 'X-API-Key': parseApiKey, 'Accept': 'application/json' },
          signal: controller.signal
        });
        if (providerResponse.ok) {
          const providerJson = await providerResponse.json();
          const candidate = typeof providerJson.caller === 'string' ? providerJson.caller.trim() : '';
          if (candidate && candidate.toLowerCase() !== 'unknown' && candidate.toLowerCase() !== 'null') {
            providerName = candidate;
            providerSource = 'ParseAPI CNAM';
          }
        } else {
          console.warn(`ParseAPI caller lookup returned HTTP ${providerResponse.status}`);
        }
      } finally {
        clearTimeout(timeout);
      }
    } catch (_err) {
      // Fail open: provider outage or timeout should not break call history/call screening.
    }
  }

  const chosenName = business ? business.label : providerName;
  // Community name wins over provider data because it is locally reported and thresholded.
  res.json({
    name: chosenName || null,
    match: Boolean(chosenName),
    spam: spam >= 3,
    spamReports: spam,
    countryCode: parsePhoneNumberFromString(phone)?.country || null,
    source: business ? 'AG Caller Community' : providerSource
  });
});
app.post('/report', (req,res) => {
  const phone = normalize(req.body.phone);
  const kind = String(req.body.kind || '');
  let label = typeof req.body.label === 'string' ? req.body.label.trim() : '';
  if (!phone) return res.status(400).json({ok:false,error:'Invalid international phone number.'});
  if (!['business','spam'].includes(kind)) return res.status(400).json({ok:false,error:'kind must be business or spam.'});
  if (kind === 'business') {
    if (label.length < 2 || label.length > 80) return res.status(400).json({ok:false,error:'Business label must be 2–80 characters.'});
    if (/https?:|www\.|[\r\n]/i.test(label)) return res.status(400).json({ok:false,error:'Label format not allowed.'});
  } else label = null;
  insert.run(phone,label,kind);
  const count = db.prepare('SELECT COUNT(*) AS votes FROM reports WHERE phone_e164=? AND kind=?').get(phone,kind).votes;
  res.status(201).json({ok:true, votes:count, message:'Report received. Caller names require at least 3 matching reports before lookup displays them.'});
});
const port = Number(process.env.PORT || 8080);
app.listen(port,'0.0.0.0',()=>console.log(`AG Caller Community API listening on ${port}`));
