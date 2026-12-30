import { renameSync, writeFileSync } from 'node:fs';
import { fetchHistory, readPrevious } from './history.mjs';

const path = 'release-history.json';
const history = await fetchHistory({ previous: readPrevious(path), allowRemoval: process.argv.includes('--allow-removal') });
// The old snapshot stays in place unless the whole new one was fetched and validated.
writeFileSync(`${path}.tmp`, JSON.stringify(history, null, 2) + '\n');
renameSync(`${path}.tmp`, path);
console.log(`Captured ${history.releases.length} releases through ${history.releases[0].version}.`);
