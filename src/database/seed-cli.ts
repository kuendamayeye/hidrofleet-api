import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { buildSeedDatabase } from './seed';

const target = resolve(process.cwd(), process.env.DATA_FILE ?? './data/hydrofleet.json');
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, JSON.stringify(buildSeedDatabase(), null, 2), 'utf8');
console.log(`HYDROFLEET demo database seeded at ${target}`);
console.log('Demo login: demo@hydrofleet.ao / Hydrofleet2026!');
