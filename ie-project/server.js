const express = require('express');
const path = require('path');
const multer = require('multer');
const xlsx = require('xlsx');

const db = require('./database');
const scheduler = require('./scheduler');
const aiAssistant = require('./ai-assistant');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

// Middleware
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Multer Upload Configuration
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, callback) => {
    const extension = path.extname(file.originalname || '').toLowerCase();
    const allowedExtensions = new Set(['.xlsx', '.xls', '.csv']);

    if (!allowedExtensions.has(extension)) {
      return callback(new Error('Only .xlsx, .xls, and .csv files are supported.'));
    }

    return callback(null, true);
  }
});

function normalizeHeader(header) {
  return String(header || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

function isBlankCell(value) {
  return value === null || value === undefined || String(value).trim() === '';
}

function isBlankRow(row) {
  return !row || row.every(isBlankCell);
}

function excelDateToIso(value) {
  if (typeof value === 'number' && value > 20000 && value < 80000) {
    const parsed = xlsx.SSF.parse_date_code(value);
    if (parsed) {
      return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
    }
  }

  return value;
}

function splitWorksheetTables(rows) {
  const tables = [];
  let current = [];

  rows.forEach((row) => {
    if (isBlankRow(row)) {
      if (current.length > 0) {
        tables.push(current);
        current = [];
      }
      return;
    }

    current.push(row);
  });

  if (current.length > 0) {
    tables.push(current);
  }

  return tables;
}

function mapTableRows(table) {
  if (!Array.isArray(table) || table.length < 2) return [];

  const headers = table[0].map((header) => String(header || '').trim());
  const normalizedHeaders = headers.map(normalizeHeader);

  return table.slice(1).map((row) => {
    const mapped = {};

    headers.forEach((header, index) => {
      if (!header) return;
      const normalizedHeader = normalizedHeaders[index];
      let value = row[index];

      if (/date|deadline|due/.test(normalizedHeader)) {
        value = excelDateToIso(value);
      }

      mapped[header] = value;

      if (/^category$|downtimecategory|downtimereason|reasoncode/.test(normalizedHeader)) {
        mapped.reason = value;
        mapped.category = value;
      }

      if (/minuteslost|downtimeminutes|lostminutes|durationminutes|durationmins/.test(normalizedHeader)) {
        mapped.duration_minutes = value;
      }

      if (/processingtimehrs|processingtimehours|processtimehrs|processtimehours|durationhrs|durationhours/.test(normalizedHeader)) {
        mapped.operation_duration = (Number(value) || 0) * 60;
      }

      if (/processingtimemins|processingtimeminutes|processtimemins|processtimeminutes|runtime/.test(normalizedHeader)) {
        mapped.operation_duration = value;
      }
    });

    return mapped;
  }).filter((row) => Object.values(row).some((value) => !isBlankCell(value)));
}

function extractWorkbookRows(workbook) {
  return workbook.SheetNames.flatMap((sheetName) => {
    const rows = xlsx.utils.sheet_to_json(workbook.Sheets[sheetName], {
      header: 1,
      defval: '',
      blankrows: true
    });

    return splitWorksheetTables(rows).flatMap(mapTableRows);
  });
}

// API ROUTES

function buildDashboardPayload() {
  const summary = db.getOeeSummary();
  const rawDb = db.read();

  return {
    summary,
    oee: summary,
    productionTrend: db.getProductionTrend(),
    oeeByMachine: db.getOeeByMachine(),
    downtimeSummary: db.getDowntimeSummary(),
    qualitySummary: db.getQualitySummary(),
    machines: rawDb.machines || [],
    jobs: rawDb.jobs || [],
    operations: rawDb.operations || [],
    recentAlerts: rawDb.alerts || [],
    productionRecords: rawDb.production_records || [],
    downtimeRecords: rawDb.downtime_records || [],
    qualityRecords: rawDb.quality_records || [],
    data: {
      summary,
      oee: summary,
      productionTrend: db.getProductionTrend(),
      oeeByMachine: db.getOeeByMachine(),
      downtimeSummary: db.getDowntimeSummary(),
      qualitySummary: db.getQualitySummary(),
      machines: rawDb.machines || [],
      jobs: rawDb.jobs || [],
      operations: rawDb.operations || [],
      recentAlerts: rawDb.alerts || [],
      productionRecords: rawDb.production_records || [],
      downtimeRecords: rawDb.downtime_records || [],
      qualityRecords: rawDb.quality_records || []
    }
  };
}

// 1. OEE & Dashboard Summary Endpoint
app.get('/api/dashboard/summary', (req, res) => {
  res.json(buildDashboardPayload());
});

app.get('/api/dashboard', (req, res) => {
  res.json(buildDashboardPayload());
});

app.get('/api/downtime/raw', (req, res) => {
  const rawDb = db.read();
  res.json(rawDb.downtime_records || []);
});

app.get('/api/production/summary', (req, res) => {
  const rawDb = db.read();
  res.json({
    summary: db.getOeeSummary(),
    trend: db.getProductionTrend(),
    byMachine: db.getOeeByMachine(),
    records: rawDb.production_records || [],
    jobs: rawDb.jobs || [],
    operations: rawDb.operations || [],
    machines: rawDb.machines || [],
    downtimeSummary: db.getDowntimeSummary()
  });
});

app.get('/api/quality/summary', (req, res) => {
  const rawDb = db.read();
  res.json({
    summary: db.getQualitySummary(),
    oee: db.getOeeSummary(),
    records: rawDb.quality_records || []
  });
});

app.get('/api/data/raw', (req, res) => {
  res.json({
    counts: db.getDataCounts(),
    data: db.read()
  });
});

app.post('/api/data/reset', (req, res) => {
  const data = db.reset();

  res.json({
    message: 'Saved data cleared.',
    counts: db.getDataCounts(),
    data,
    analysis: db.getAnalysisSummary()
  });
});

app.get('/api/analysis/summary', (req, res) => {
  res.json(db.getAnalysisSummary());
});

// 2. Schedule Generation Endpoint
app.post('/api/scheduler/generate', (req, res) => {
  const { algorithm } = req.body; // 'priority', 'spt', 'edd'
  const rawDb = db.read();
  
  const updatedOperations = scheduler.generateSchedule(rawDb.jobs || [], rawDb.operations || [], algorithm);
  db.saveSchedule(updatedOperations);

  res.json({
    message: "Schedule generated successfully.",
    algorithm,
    operations: updatedOperations
  });
});

// 3. AI Query Endpoint
app.post('/api/ai/query', (req, res) => {
  const { query } = req.body;
  if (!query) {
    return res.status(400).json({ error: "Query string is required." });
  }

  const answer = aiAssistant.processQuery(query);
  res.json({ query, answer });
});

// 4. Excel File Import Endpoint
app.post('/api/import', upload.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: "No spreadsheet file uploaded." });
  }

  try {
    const workbook = xlsx.read(req.file.buffer, { type: 'buffer' });
    const parsedData = extractWorkbookRows(workbook);

    db.reset();
    const imported = db.importRecords(parsedData);
    const counts = db.getDataCounts();

    res.json({
      message: "Data parsed, imported, and analyzed successfully.",
      mode: "replace",
      rowCount: parsedData.length,
      counts,
      imported,
      analysis: db.getAnalysisSummary(),
      sample: parsedData.slice(0, 3)
    });
  } catch (err) {
    console.error('Import error:', err);
    res.status(500).json({ error: "Failed to parse Excel file." });
  }
});

app.use((err, req, res, next) => {
  if (err) {
    return res.status(400).json({ error: err.message || 'Request failed.' });
  }

  return next();
});

// Start Server
function startServer(port = PORT, host = HOST) {
  const server = app.listen(port, host, () => {
    const displayHost = host === '0.0.0.0' ? 'localhost' : host;
    console.log(`[ManuFlow AI] Server running at http://${displayHost}:${port}`);
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.warn(`[ManuFlow AI] Port ${port} is busy; trying ${port + 1} instead.`);
      startServer(port + 1, host);
    } else {
      console.error(err);
      process.exit(1);
    }
  });

  return server;
}

if (require.main === module) {
  startServer();
}

module.exports = {
  app,
  buildDashboardPayload,
  extractWorkbookRows,
  startServer
};

