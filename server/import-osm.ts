import { readFile, writeFile } from 'node:fs/promises';
import { normalizeOsm } from './osm';

const [input, output] = process.argv.slice(2);
if (!input || !output) throw new Error('Usage: npx tsx server/import-osm.ts INPUT.json OUTPUT.json');
const data = normalizeOsm(JSON.parse(await readFile(input, 'utf8')));
if (!data.features.length) throw new Error('No usable map features in the source file');
await writeFile(output, JSON.stringify(data) + '\n');
console.log(`${data.features.length} features written to ${output} (OSM ${data.updatedAt})`);
