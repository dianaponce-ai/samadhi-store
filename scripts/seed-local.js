// Arma el catálogo inicial en un archivo SQLite local (lo usa server/lib/seed.js para copiarlo de una vez a Turso).
// Uso interno: DB_FILE=/tmp/x.db node scripts/seed-local.js   (sin variables de Turso)
const { seedDatabase } = await import('../server/lib/seed.js');
await import('../server/app.js');
await seedDatabase();
process.exit(0);
