// Vercel: al publicar, prepara la base (Neon o Turso) (tablas, catálogo inicial si está vacía, portada y probador).
// Sin Turso no hace nada (la vista previa arma su base en /tmp al arrancar).
// Sin importar la base todavía: si Turso no responde, el error se atrapa abajo.
const dbKind = Object.entries(process.env).some(([k, v]) => v && /(^|_)(TURSO_DATABASE_URL|LIBSQL_URL|DATABASE_URL|POSTGRES_URL)$/.test(k)) ? 'turso' : 'archivo';

if (dbKind !== 'turso') {
  console.log('Sin base remota: no hay nada que preparar.');
} else {
  const t0 = Date.now();
  try {
    await import('../server/lib/db.js');
    const { seedDatabase } = await import('../server/lib/seed.js');
    // Las tablas de cada módulo se crean al importarlo.
    await import('../server/app.js');
    await seedDatabase({ log: (what) => console.log(`· ${what} listo (${((Date.now() - t0) / 1000).toFixed(1)} s)`) });
    console.log(`Base lista en ${((Date.now() - t0) / 1000).toFixed(1)} s.`);
  } catch (e) {
    // Si la base no responde (por ejemplo, Turso bloqueó el plan) se publica igual: la tienda ya tiene sus datos.
    console.warn('⚠ No se pudo preparar la base al publicar:', e.message);
  }
}
process.exit(0);
