const express = require('express');
const cors = require('cors');
const multer = require('multer');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const sqlite3 = require('sqlite3').verbose();

const app = express();
const PORT = 5000;

// Create uploads folder if missing
if (!fs.existsSync('uploads')) {
  fs.mkdirSync('uploads');
}

app.use('/uploads', express.static('uploads'));
app.use(cors());
app.use(express.json());

// Initialize SQLite database
const db = new sqlite3.Database('./content.db', (err) => {
  if (err) {
    console.error('❌ Database error:', err.message);
  } else {
    console.log('✅ Connected to SQLite database.');
    db.run(`CREATE TABLE IF NOT EXISTS works (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT NOT NULL,
      hash TEXT UNIQUE NOT NULL,
      filepath TEXT NOT NULL,
      filesize INTEGER NOT NULL,
      filetype TEXT NOT NULL,
      timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
  }
});

// Disk storage for uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, 'uploads/');
  },
  filename: (req, file, cb) => {
    const unique = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, 'file-' + unique + path.extname(file.originalname));
  }
});
const upload = multer({ storage });

// Upload + Save to DB
app.post('/upload', upload.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded' });
  }

  try {
    // Read the saved file and compute hash
    const fileBuffer = fs.readFileSync(req.file.path);
    const hash = crypto.createHash('sha256').update(fileBuffer).digest('hex');

    const sql = `INSERT INTO works (filename, hash, filepath, filesize, filetype)
                 VALUES (?, ?, ?, ?, ?)`;
    db.run(sql, [
      req.file.originalname,
      hash,
      req.file.path,
      req.file.size,
      req.file.mimetype
    ], function(err) {
      if (err && err.message.includes('UNIQUE constraint')) {
        return res.json({ success: false, message: 'This content is already registered!' });
      }
      if (err) {
        console.error('DB error:', err.message);
        return res.status(500).json({ error: 'Database error' });
      }

      res.json({
        success: true,
        id: this.lastID,
        filename: req.file.originalname,
        hash: hash,
        previewUrl: `/uploads/${path.basename(req.file.path)}`,
        filesize: req.file.size,
        filetype: req.file.mimetype,
        timestamp: new Date().toISOString()
      });
    });
  } catch (err) {
    console.error('File processing error:', err);
    res.status(500).json({ error: 'Failed to process file' });
  }
});

// Get all works (for gallery)
app.get('/works', (req, res) => {
  db.all('SELECT id, filename, hash, filepath, filesize, filetype, timestamp FROM works', (err, rows) => {
    if (err) {
      console.error('Fetch error:', err);
      return res.status(500).json({ error: 'Failed to fetch works' });
    }
    const works = rows.map(row => ({
      ...row,
      previewUrl: `/uploads/${path.basename(row.filepath)}`
    }));
    res.json(works);
  });
});

// Verify ownership
app.post('/verify', upload.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded' });
  }

  try {
    const fileBuffer = fs.readFileSync(req.file.path);
    const hash = crypto.createHash('sha256').update(fileBuffer).digest('hex');

    db.get('SELECT * FROM works WHERE hash = ?', [hash], (err, row) => {
      if (err) {
        console.error('Verify DB error:', err);
        return res.status(500).json({ error: 'Verification failed' });
      }
      if (row) {
        res.json({
          verified: true,
          message: '✅ Ownership verified!',
          work: {
            filename: row.filename,
            hash: row.hash,
            timestamp: row.timestamp
          }
        });
      } else {
        res.json({
          verified: false,
          message: '❌ No ownership record found.'
        });
      }
    });
  } catch (err) {
    console.error('Verify error:', err);
    res.status(500).json({ error: 'Verification failed' });
  }
});

app.listen(PORT, () => {
  console.log(`🚀 CreatorVault running on http://localhost:${PORT}`);
});
