// Single source of truth: the Python LLM prompt is generated from the same catalogue the API validates against.
//   npm run catalogue      (also run automatically by `docker build` of ai-service via the committed JSON)
const fs = require('node:fs');
const path = require('node:path');
const { DESCRIPTIONS } = require('../src/actions/schemas');
const out = path.join(__dirname, '../../ai-service/app/catalogue.json');
fs.writeFileSync(out, JSON.stringify(DESCRIPTIONS, null, 2));
console.log('wrote', out, Object.keys(DESCRIPTIONS).length, 'actions');
