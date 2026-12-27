const express = require('express');
const sqlite3 = require('sqlite3').verbose();

const app = express();
app.use(express.json());

const ADMIN_SECRET = process.env.ADMIN_SECRET || 'CHANGE_ME_SECRET';

const db = new sqlite3.Database('./licenses.db');
db.run(`
CREATE TABLE IF NOT EXISTS licenses (
  key TEXT PRIMARY KEY,
  duration INTEGER NOT NULL,
  expire INTEGER DEFAULT 0,
  device TEXT DEFAULT '',
  created INTEGER NOT NULL
)
`);

function authAdmin(req, res, next) {
  const secret = req.headers['x-admin-secret'];
  if (secret !== ADMIN_SECRET) {
    return res.status(403).json({ error: 'forbidden' });
  }
  next();
}

app.get('/', (req, res) => {
  res.json({ status: 'ok', service: 'Vensey License Server' });
});

app.post('/admin/generate', authAdmin, (req, res) => {
  const { name, duration } = req.body;
  if (!name || !duration) {
    return res.status(400).json({ error: 'name and duration required' });
  }

  const randomPart = Math.floor(100000 + Math.random() * 900000);
  const key = name.toUpperCase() + '-' + randomPart;

  db.run(
    'INSERT INTO licenses (key, duration, expire, device, created) VALUES (?, ?, 0, "", ?)',
    [key, duration, Date.now()],
    (err) => {
      if (err) return res.status(500).json({ error: err.message });
      res.json({ key, duration, expire: 0, device: '' });
    }
  );
});

app.post('/admin/list', authAdmin, (req, res) => {
  db.all('SELECT * FROM licenses ORDER BY created DESC', [], (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

app.post('/check', (req, res) => {
  const { key, device } = req.body;
  if (!key || !device) {
    return res.status(400).json({ valid: false, reason: 'bad_request' });
  }

  db.get('SELECT * FROM licenses WHERE key = ?', [key], (err, row) => {
    if (err) return res.status(500).json({ valid: false, reason: 'db_error' });
    if (!row) return res.json({ valid: false, reason: 'not_found' });

    if (row.expire > 0 && Date.now() >= row.expire) {
      return res.json({ valid: false, reason: 'expired', expire: row.expire });
    }

    if (!row.device) {
      db.run('UPDATE licenses SET device = ? WHERE key = ?', [device, key]);
      return res.json({ valid: true, expire: row.expire, device_bound: false });
    }

    if (row.device !== device) {
      return res.json({ valid: false, reason: 'device_mismatch' });
    }

    res.json({ valid: true, expire: row.expire, device_bound: true });
  });
});

app.post('/activate', (req, res) => {
  const { key, device } = req.body;
  if (!key || !device) {
    return res.status(400).json({ error: 'key and device required' });
  }

  db.get('SELECT * FROM licenses WHERE key = ?', [key], (err, row) => {
    if (err) return res.status(500).json({ error: err.message });
    if (!row) return res.status(404).json({ error: 'not_found' });

    if (row.expire > 0) {
      return res.json({ expire: row.expire });
    }

    const newExpire = Date.now() + row.duration;
    db.run(
      'UPDATE licenses SET expire = ?, device = ? WHERE key = ?',
      [newExpire, device, key],
      (err2) => {
        if (err2) return res.status(500).json({ error: err2.message });
        res.json({ expire: newExpire });
      }
    );
  });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log('Vensey License Server listening on port ' + PORT);
});
