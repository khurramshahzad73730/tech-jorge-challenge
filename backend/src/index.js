const express = require('express');
const path = require('path');
const morgan = require('morgan');
const cors = require('cors');
const itemsRouter = require('./routes/items');
const statsRouter = require('./routes/stats');
const { notFound, errorHandler } = require('./middleware/errorHandler');
require('dotenv').config();

const app = express();
const port = process.env.PORT || 3001;

app.use(cors({ origin: process.env.CORS_ORIGIN || 'http://localhost:3000' }));
app.use(express.json());
app.use(morgan('dev'));

// Routes
app.use('/api/items', itemsRouter);
app.use('/api/stats', statsRouter);

// 404 handler (must come after routes)
app.use('*', notFound);

// Global error handler (must come last)
app.use(errorHandler);

// Only start the server when this file is run directly (not required in tests)
if (require.main === module) {
  app.listen(port, () =>
    console.log(`Backend running on http://localhost:${port}`)
  );
}

module.exports = app;
