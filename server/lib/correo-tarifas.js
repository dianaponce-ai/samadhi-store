// Tarifas de Correo Argentino (Paq.ar Clásico, lista de MiCorreo) y zona de cada código postal.
// Se usan para cotizar mientras no estén cargadas las claves de MiCorreo, o si MiCorreo no responde.
// El precio depende de la provincia de destino y del peso: el mayor entre el real y el volumétrico (cm³ / 6000).

export const TARIFAS_DESDE = '2026-12-01';
// [hasta kg, domicilio zona 1, 2 y 3, sucursal zona 1, 2 y 3] en pesos.
const TARIFAS = [
  [0.5, 10062, 10955, 11020, 6869, 7545, 7798],
  [1, 10841, 11808, 11894, 7143, 7860, 8210],
  [2, 11161, 12195, 12896, 8404, 9156, 9872],
  [3, 11785, 13293, 14182, 9294, 10543, 11950],
  [5, 17929, 20090, 22161, 14893, 17943, 21054],
  [10, 23980, 28565, 34346, 22782, 27137, 32629],
  [15, 37156, 45026, 54217, 35298, 42775, 51781],
  [25, 52239, 65359, 80679, 49940, 63059, 78384],
];

const ZONA = {};
for (const l of 'CBXELS') ZONA[l] = 1;
for (const l of 'KHWPFMNQRJDGT') ZONA[l] = 2;
for (const l of 'YAUZV') ZONA[l] = 3;

// Primer código postal de cada tramo, con la letra de su provincia (la misma que usa Correo Argentino).
const TRAMOS = '1000C 1601B 2000S 2100E 2101S 2189X 2200S 2341G 2342S 2349X 2352S 2354G 2400X 2401S 2411X 2438S 2525X 2527S 2550X 2600S 2619X 2622S 2624X 2630S 2645X 2700B 2722S 2740B 2805E 2806B 2820E 2900B 2918S 2930B 3000S 3062G 3066S 3100E 3194W 3200E 3220W 3228E 3230W 3240E 3300N 3302W 3304N 3340W 3350N 3358W 3360N 3400W 3500H 3526P 3530H 3550S 3600P 3641W 3700H 3712G 3714H 3736G 4000T 4126A 4128T 4139K 4141T 4184G 4186T 4189G 4190A 4195T 4197G 4198A 4200G 4231K 4233G 4234K 4237G 4242T 4300G 4400A 4431Y 4432A 4500Y 4530A 4542Y 4550A 4600Y 4613G 4616Y 4633A 4634Y 4651A 4653Y 4700K 5000X 5250G 5260K 5270X 5274F 5280X 5300F 5315K 5325F 5331K 5350F 5400J 5470F 5500M 5637D 5645M 5700D 5717F 5719D 5800X 5831D 5833X 5835D 5837X 5881D 5885X 6000B 6009S 6013B 6036S 6042B 6100S 6101B 6103S 6105B 6106S 6120X 6200L 6216D 6220L 6223B 6225X 6228L 6230B 6269D 6270X 6277D 6300L 6335B 6345L 6346B 6352L 6389D 6400B 8133L 8134B 8138L 8142B 8200L 8300Q 8301R 8305Q 8307R 8309Q 8324R 8340Q 8360R 8370Q 8400R 8401Q 8402R 8403Q 8409R 8431U 8500R 8504B 8505R 8506B 8514R 9000U 9011Z 9020U 9040Z 9100U 9300Z 9409V'
  .split(' ').map((t) => [Number(t.slice(0, 4)), t[4]]);

/** Letra de la provincia de un código postal de 4 números, o '' si no existe. */
export function provinciaDe(cp) {
  const n = Number(cp);
  if (!/^\d{4}$/.test(String(cp)) || n < TRAMOS[0][0] || n > 9431) return '';
  let letra = '';
  for (const [desde, l] of TRAMOS) { if (desde > n) break; letra = l; }
  return letra;
}

const KG_MIN = 0.05; // en el catálogo que vino de Tiendanube hay prendas cargadas con 5 gramos
/** Arma la bolsa: las prendas apiladas. Lo que falta o es imposible se reemplaza por una prenda común. */
export function paquete(items) {
  let gramos = 0, alto = 0, ancho = 0, largo = 0, valor = 0;
  for (const it of items) {
    const kg = Number(it.weight_kg) >= KG_MIN ? Number(it.weight_kg) : 0.5;
    const cm = (v, comun) => (Number(v) >= 1 ? Number(v) : comun);
    gramos += kg * 1000 * it.qty;
    alto += cm(it.height_cm, 5) * it.qty;
    ancho = Math.max(ancho, cm(it.width_cm, 30));
    largo = Math.max(largo, cm(it.depth_cm, 30));
    valor += it.unit_price * it.qty;
  }
  return { gramos: Math.max(1, Math.round(gramos)), alto: Math.max(1, Math.ceil(alto)), ancho: Math.max(1, Math.ceil(ancho)), largo: Math.max(1, Math.ceil(largo)), valor: Math.round(valor) };
}
export const kilosFacturables = (p) => Math.max(p.gramos / 1000, (p.alto * p.ancho * p.largo) / 6000);

/** Precio de lista. kind: "domicilio" | "sucursal". ajuste: % para seguir los aumentos sin tocar el código. */
export function tarifa({ cp, kind, paquete: p, ajuste = 0 }) {
  const zona = ZONA[provinciaDe(cp)];
  if (!zona) throw new Error('No encontramos ese código postal. Revisalo o escribinos por WhatsApp.');
  const fila = TARIFAS.find(([hasta]) => kilosFacturables(p) <= hasta);
  if (!fila) throw new Error('El paquete supera el peso que cotizamos en la web. Escribinos por WhatsApp y lo coordinamos.');
  return Math.ceil(fila[zona + (kind === 'sucursal' ? 3 : 0)] * (1 + (Number(ajuste) || 0) / 100));
}
