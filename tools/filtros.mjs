// Baixa os filtros de anúncios de hoje e guarda em src/filtros.bin, que vai dentro do pacote. Roda sozinho antes de "npm run appimage".
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
const { FiltersEngine } = createRequire(import.meta.url)('@ghostery/adblocker');
const file = path.resolve(import.meta.dirname, '../src/filtros.bin');
const engine = await FiltersEngine.fromPrebuiltAdsAndTracking(fetch);
const data = engine.serialize(); FiltersEngine.deserialize(data); // confere antes de guardar
fs.writeFileSync(file, data); console.log(`filtros: ${(data.length / 1e6).toFixed(1)} MB`);
