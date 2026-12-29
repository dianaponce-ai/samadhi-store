# Samadhi Style · tienda online

Tienda propia para **samadhistyle.com.ar**: vidriera con la identidad de Samadhi, panel de administración, cobros con **Mercado Pago** y envíos por **Correo Argentino**. Viene cargada con el catálogo de Tiendanube al 21/12/2026 (140 prendas publicadas, 199 en total) y las fotos de cada producto.

## Qué incluye

**Vidriera** (`/`)
- Banners a pantalla completa que se recorren en vertical (flechas, números, teclado y gesto en el celular), con parallax en la foto al cambiar y al hacer scroll. Se editan desde el panel.
- Categorías con foto, filtros por colección (SS'27 / AW'26), búsqueda, orden y "Sale".
- Ficha con galería, colores y talles según el stock real de cada variante.
- Bolsa y checkout: datos, cálculo del envío por Correo Argentino con el código postal, retiro en el local, cupones y pago con Mercado Pago.
- Página de pedido (`/pedido.html`) con el estado y el seguimiento del envío.

**Panel** (`/admin`)
- Resumen: ventas del día, 7 y 30 días, gráfico diario, más vendidos, variantes por agotarse y pedidos para despachar.
- Pedidos: estados, búsqueda, planilla descargable, rótulo para imprimir, número de seguimiento, devoluciones por Mercado Pago y nota interna.
- Productos: alta y edición con variantes, precio, promoción, stock, SKU, fotos (link o subida), categorías y medidas del paquete. Acciones en bloque (publicar, ocultar, destacar, aplicar % de descuento).
- Stock y precios en planilla, categorías, clientes, cupones, banners, importación desde Tiendanube, configuración y usuarios del panel.

**Ingreso y roles**
- Un solo botón **Ingresar** en la tienda: el equipo entra al panel y las clientas a **Mi cuenta** (sus pedidos con estado y seguimiento, y sus datos). Las clientas también pueden crear su cuenta, y si están ingresadas el checkout se completa solo.
- **Administrador:** todo el panel.
- **Gerente de tienda:** pedidos (estados, envíos, notas), productos, stock, categorías, clientes, cupones y banners. No ve configuración, importación ni usuarios, y no puede devolver dinero ni eliminar productos.
- Los usuarios del equipo y su rol se manejan en *Usuarios*.

- La clave de otra persona del equipo se cambia en *Usuarios → Cambiar clave*; la de una clienta, desde su ficha en *Clientes* (mandarle un link o, sólo administración, ponerle una nueva). Al cambiar una clave se cierran las sesiones abiertas.

**Cuentas de las clientas** (`server/lib/accounts.js`)
- Toda clienta que compró (también las importadas de Tiendanube) ya tiene su cuenta. Está "sin activar" hasta que elige su clave con el link que pide desde *Ingresar → Ya compré, activar mi cuenta*, o que se le manda desde su ficha.
- Las compras anteriores se ven sólo después de comprobar que el email es suyo. Registrarse con el email de una clienta existente no da acceso: manda el link a esa casilla.
- En *Mi cuenta*: compras (sólo lectura), foto para el probador, datos, cumpleaños (día y mes) y cambio de clave. La foto está en la tabla `customer_photos`, no pasa por `/uploads` y no se ve en el panel.

**Automático**
- El stock se descuenta cuando Mercado Pago aprueba el pago (una sola vez, aunque el aviso llegue repetido) y se repone si se cancela o se devuelve.
- Los pedidos que no se pagan en 72 horas se cancelan solos.
- 20 emails automáticos: bienvenida, contraseña, pedido recibido, datos de transferencia, pago acreditado o rechazado, preparación, envío con seguimiento, listo para retirar, entregado, cancelado, devolución y avisos al equipo (ver **Emails**).
- “Tenés un carrito esperándote”: 1 hora después de dejar la bolsa y un último aviso a las 48 horas, con el enlace que arma la bolsa tal como estaba.
- Stock sincronizado con Lince / Dragonfish (ver **Conectar Lince**).
- Probador virtual propio: la clienta sube una foto (o usa la cámara) y ve la prenda puesta, sin que la foto salga de su celular (ver **Probador virtual**).
- Seguir mi pedido (número + email), reseñas de Google, preguntas frecuentes en la home, términos y condiciones, política de cambios y Botón de arrepentimiento.
- Estadísticas con filtro de fecha: ventas, ticket promedio, clientas nuevas, lo más vendido, categorías, medios de pago, envíos, provincias y cupones.

## Probarla en tu compu

Necesitás [Node.js](https://nodejs.org) 22.13 o más nuevo.

```bash
npm install
cp .env.example .env        # completá ADMIN_EMAIL y ADMIN_PASSWORD
npm start
```

Abrí http://localhost:3000 para la tienda y http://localhost:3000/admin para el panel.

Sin credenciales, todo funciona en **modo prueba**: el envío se calcula con la lista de precios de Correo Argentino y el pago se reemplaza por una pantalla de "pago simulado". Así podés recorrer una compra entera y despacharla desde el panel sin cobrar nada.

Para recorrer la tienda con cada rol, creá los usuarios de prueba:

```bash
npm run demo-users
```

| Rol | Email | Contraseña |
|---|---|---|
| Administrador | admin@samadhistyle.com.ar | SamadhiAdmin2026 |
| Gerente de tienda | gerente@samadhistyle.com.ar | SamadhiGerente2026 |
| Cliente | cliente@samadhistyle.com.ar | SamadhiCliente2026 |

**Antes de publicar la tienda, borralos** con `npm run demo-users -- --borrar` y creá los usuarios reales desde *Usuarios* en el panel.

`npm test` corre una compra de punta a punta contra una base temporal.

## Conectar Mercado Pago

1. Entrá a [Tus integraciones](https://www.mercadopago.com.ar/developers/panel/app), creá una aplicación de **Checkout Pro** y copiá el **Access Token de producción**.
2. En la misma aplicación, en **Webhooks**, pegá la dirección que te muestra el panel en *Configuración → Pagos* (es `https://tu-dominio/api/webhooks/mercadopago`), elegí el evento **Pagos** y copiá la **clave secreta**.
3. Pegá las dos en *Configuración → Pagos* y guardá: tiene que decir "conectado" y el nombre de tu cuenta. Se guardan cifradas en la base (con `SESSION_SECRET` o la dirección de la base; si cambian las dos, hay que cargarlas de nuevo). También se pueden poner en `MP_ACCESS_TOKEN` y `MP_WEBHOOK_SECRET`; las del panel tienen prioridad.

## Envíos con Correo Argentino

La tienda calcula el envío con el código postal de la clienta y el peso de las prendas (el mayor entre el real y el volumétrico, cm³ / 6000). Hay dos formas:

- **Sin claves:** usa la lista de precios de Paq.ar Clásico que está en `server/lib/correo-tarifas.js`. Cuando Correo Argentino aumente, poné el porcentaje en *Configuración → Envíos → Ajuste de la lista*.
- **Con las claves de MiCorreo:** consulta el precio en vivo, ofrece también el envío a sucursal y deja cargar el envío en MiCorreo desde el pedido. Las claves de la API las da Correo Argentino a pedido y se cargan en *Configuración → Envíos*; se comprueban antes de guardar y quedan cifradas. Si MiCorreo no responde, la tienda usa la lista de precios.

Para despachar, en el pedido: **Imprimir rótulo** (10 × 15 cm, con destinataria y remitente), o **Cargar en MiCorreo**, pagar el envío ahí y bajar el rótulo con código de barras. La API de MiCorreo no entrega ese rótulo ni el número de seguimiento. Después pegá el **número de seguimiento** en el pedido y tocá **Marcar despachado**: la clienta lo recibe por email.

## Demo en Vercel (dominio temporal)

El repositorio trae `vercel.json`: Vercel corre `npm run build:demo`, que importa el catálogo y arma la **versión demo** (la misma de la vista previa) en `dist/demo`. Tienda, panel (usuario administrador) y probador en modo prueba funcionan sin datos de prueba: arranca sin pedidos, clientas, carritos ni cupones, y lo que se cargue queda solo en el navegador de cada visitante; no cobra ni guarda pedidos reales. Las fotos se cargan desde el CDN de Tiendanube.

1. En [vercel.com](https://vercel.com) → **Add New → Project** → importá este repositorio de GitHub.
2. Dejá todo como viene (Vercel lee `vercel.json`) y tocá **Deploy**. Queda en `https://<proyecto>.vercel.app`.
3. Cada push a `main` vuelve a publicar la demo.

Para la tienda real (cobros, pedidos, stock) hace falta un servidor con disco o una base en la nube: ver **Publicarla en samadhistyle.com.ar**.

## Tienda real en Vercel (con base Neon)

Vercel corre `npm run build:vercel` (vidriera y panel como archivos estáticos en `dist/site`) y la API en `api/index.js`. Los datos van a una base **Neon** (Postgres en la nube, plan gratis). El código escribe SQL de SQLite y `server/lib/pg-translate.js` lo pasa a Postgres:

1. En Vercel → proyecto → **Storage** → **Create Database** → **Neon**, región US East, conectada al proyecto en todos los entornos. Vercel agrega `DATABASE_URL`. Si no hay Postgres, la tienda usa Turso (`TURSO_DATABASE_URL` y `TURSO_AUTH_TOKEN`), que quedó como respaldo.
2. En **Settings → Environment Variables** agregá `ADMIN_EMAIL` y `ADMIN_PASSWORD` (primer usuario del panel) y las credenciales de Mercado Pago, emails y Gemini que uses.
3. En el primer arranque la tienda carga sola el catálogo de `data/import` si la base está vacía.
4. Las fotos que se suben desde el panel se guardan en la base. Las tareas automáticas corren con las visitas (cada 10 minutos como mucho) y con un cron diario.
5. **Panel → Importar → Clientas y ventas de Tiendanube**: pegás los datos leídos del administrador de Tiendanube (nunca los subas a este repositorio, que es público).

Sin base, en Vercel la base queda en `/tmp` y se pierde en cada arranque (sirve sólo para vistas previas).

## Publicarla en samadhistyle.com.ar

Es una app de Node con la base de datos en un archivo (`data/samadhi.db`). Sirve cualquier servicio que corra Node y tenga **disco persistente**: Railway, Render, Fly.io o un servidor propio.

1. Subí esta carpeta (sin `node_modules` ni `.env`).
2. Comando de inicio: `npm start`. Configurá las variables del `.env` en el panel del servicio, con `PUBLIC_URL=https://www.samadhistyle.com.ar` y `NODE_ENV=production`.
3. Montá un disco en la carpeta `data/` (o apuntá `DATA_DIR` a ese disco) para que los pedidos y las fotos subidas no se pierdan en cada actualización.
4. Apuntá el dominio al servicio desde tu proveedor de DNS. Hasta que hagas el cambio, tu tienda de Tiendanube sigue funcionando.
5. Antes de dar de baja Tiendanube, corré `npm run download-images` para copiar las fotos a tu servidor.

**Copias de seguridad:** guardá periódicamente `data/samadhi.db` y la carpeta `data/uploads`.

### Hostinger (con MySQL)

Cada cambio en `main` se publica solo: `.github/workflows/publicar.yml` corre las pruebas y sube la tienda con la API de Hostinger. Necesita el secreto `HOSTINGER_API_TOKEN` en GitHub (hPanel → API). Si las pruebas fallan, no se publica. Al publicar, la tienda se reinicia.

Con `DB_HOST`, `DB_NAME`, `DB_USER` y `DB_PASSWORD` la tienda guarda todo en MySQL o MariaDB, incluidas las fotos subidas. El código sigue en SQL de SQLite y `server/lib/my-translate.js` lo pasa a MySQL.

1. En hPanel, crear una base MySQL y anotar nombre, usuario y contraseña.
2. Agregar un sitio nuevo como aplicación web desde este repositorio: preset **Other**, Node 22.x o 24.x, sin comando de build ni carpeta de salida, archivo de entrada `inicio.cjs`. Primero en el dominio temporal.
3. Variables: `DB_HOST=127.0.0.1` (`localhost` falla en Hostinger), `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `NODE_ENV=production`, `PUBLIC_URL`, `SESSION_SECRET` (una clave larga nueva, que después no se cambia: con ella se cifran las claves de cobro), `ADMIN_EMAIL`, `ADMIN_PASSWORD` y `RESEND_API_KEY`. En el dominio temporal, `RESEND_API_KEY` va siempre con `EMAILS_SOLO_A=tu@email`: así sólo salen emails a esa dirección y no corren los recordatorios ni las promociones. Al cambiar el dominio, borrar `EMAILS_SOLO_A`.
4. Sólo para la mudanza, `MIGRAR_DESDE` con **exactamente** el valor de `DATABASE_URL` de Vercel (no la *unpooled*): con esa dirección están cifradas las claves de Mercado Pago y MiCorreo. En el primer arranque se copia toda la base, se compara fila por fila y se pasan esas claves. Si algo no coincide, la tienda no arranca y MySQL queda como estaba. Neon sólo se lee.
5. El día del cambio de dominio, para traer lo último: `MIGRAR_VEZ=2` y reiniciar (o `npm run migrar -- --reemplazar`). Si MySQL ya tiene pedidos propios, se niega.
6. Al terminar, borrar `MIGRAR_DESDE` y `MIGRAR_VEZ`. Si el dominio usa los DNS de Vercel, copiar antes todos los registros, incluidos los de email (`resend._domainkey`, `send`, `rsend`, `_dmarc`).

Pruebas contra MySQL: `TEST_MYSQL='{"host":"127.0.0.1","port":3306,"user":"…","password":"…"}' npm run test:mysql`.

## Emails

Se configuran en el panel → **Emails**: activar o desactivar cada uno, verlos, mandarte una prueba y ajustar los tiempos. Para que salgan de verdad, completá `SMTP_URL` en `.env` (sin eso quedan generados en el historial).

Recordatorios (revisados cada 10 minutos):

| Email | Cuándo |
|---|---|
| Tenés un carrito esperándote | 1 h después de dejar la bolsa sin comprar |
| Último aviso del carrito | 48 h después de dejar la bolsa |
| Pago pendiente (Mercado Pago) | 24 h después de crear el pedido |
| Reserva por transferencia por vencer | 12 h antes de que venza |
| Comprobante subido por la clienta | al instante, al equipo. Con comprobante, la reserva no se cancela sola |
| Pedido listo sin retirar | 3 días después |

Los dos emails de carrito traen el botón **Volver a mi bolsa** y el enlace visible: abre la tienda con las mismas prendas en la bolsa. La bolsa se guarda cuando la clienta inició sesión o escribió su email en el checkout. Si compra, si vacía la bolsa o si se da de baja con el link del pie, no le llegan más.

**Precios:** cada prenda muestra primero el precio con transferencia y debajo el de tarjeta con las cuotas. Que las cuotas sean sin interés se comprueba en Configuración → Pagos.

**Franja y descuento con fechas** (Panel → Promociones): una franja arriba de la tienda y, si se quiere, un % en todas las prendas. Empieza y termina sola en hora argentina, sin modificar los precios guardados (`server/lib/sale.js`).

**Embudo de compras** (Panel → Estadísticas → Embudo de compras, sólo administración; `server/lib/funnel.js` y `public/assets/visita.js`): cuántas personas llegaron a cada paso (entraron, miraron una prenda, sumaron a la bolsa, iniciaron la compra, eligieron la entrega, tocaron pagar, pasaron a pagar, pagaron), dónde se quedaron y por qué no pudieron (datos, stock, envío, cupón, pago rechazado, volvió de Mercado Pago sin pagar…), por canal y por campaña (`utm_campaign`). También lista los pedidos sin pagar, para escribirles. Cada persona cuenta una vez por día y navegador, con un código al azar; las filas (tabla `visitas`) se borran a los 400 días. En Meta y Google salen dos eventos nuevos: `QuisoPagar` / `quiso_pagar` y `NoPudoPagar` / `no_pudo_pagar` (con el `motivo`).

## Conectar Lince (Dragonfish, de Zoo Logic)

El local manda: la tienda toma stock (y si querés, precios) de Dragonfish y lo cruza por **Artículo + Color + Talle** con el campo *Artículo* de cada producto (ya viene cargado desde Tiendanube, ej. `S27VE66`). Las ventas web pagadas se descuentan hasta que se marcan como cargadas en Lince, para no vender dos veces la misma prenda.

1. Pedile a Zoo Logic que active el **Servicio REST API** de Dragonfish y te pase el **IdCliente** y el **token**. Confirmá con ellos el nombre del servicio de stock (por defecto `ConsultaStockYPrecios`) y si existe uno para cargar pedidos.
2. Elegí cómo se conecta:
   - **Agente en el local (lo más común):** la API de Dragonfish suele quedar sólo en la PC del local. Inventá una clave larga, ponela en `LINCE_SYNC_SECRET` del `.env` y seguí `lince/LEEME.txt` para instalar el programita en esa PC.
   - **Directo:** si Dragonfish es accesible desde internet, completá `DRAGONFISH_URL`, `DRAGONFISH_ID_CLIENTE` y `DRAGONFISH_TOKEN`. La tienda lo lee sola cada 30 minutos.
3. En el panel → **Lince** ves cada lectura, lo que no se pudo cruzar y los pedidos web para cargar.

Sin claves queda en modo prueba: “Sincronizar ahora” simula una lectura con el stock actual.

## Probador virtual

### Google Gemini (el que viene elegido)
La clienta sube su foto, elige la prenda y Gemini genera una foto nueva de ella con la prenda puesta (pliegues, luz y cuerpo reales), en unos 10–20 segundos. Cuesta entre USD 0,03 y 0,07 por imagen según el modelo; no hay uso gratis para imágenes.

1. Entrá a [Google AI Studio](https://aistudio.google.com) con la cuenta de la tienda → **Get API key** → **Create API key**, y activá la facturación del proyecto (sin facturación no genera imágenes).
2. **Tienda real:** poné la clave en `GEMINI_API_KEY` del `.env` y reiniciá.
3. **Demo de Vercel:** en el proyecto de Vercel → **Settings → Environment Variables** → agregá `GEMINI_API_KEY` y volvé a publicar (Deployments → ⋯ → Redeploy). La demo usa la función `api/probador.js`.
4. Sin clave, o si Gemini no responde, la tienda usa sola el motor propio (el de abajo) y lo avisa.

La foto de la clienta viaja a Google sólo para generar la imagen; la tienda la guarda sólo si ella elige dejarla en su cuenta. Con facturación activa, Google no usa ese contenido para mejorar sus productos. El modelo se puede cambiar con `GEMINI_IMAGE_MODEL` (por defecto `gemini-2.5-flash-image`).


En cada prenda aparece **Probátelo** y en el menú, **Probador**. Hay dos motores; se elige en Panel → Probador → Ajustes.

### Motor Samadhi (propio, el que viene activado)
Funciona entero en el navegador de la clienta: **la foto nunca sale de su celular**, no hay costo por prueba ni servicios externos.

1. **Prendas preparadas.** Cada prenda se recorta de la foto del producto (la modelo con la prenda puesta): se detecta el cuerpo, se queda con la zona de la prenda según su tipo (arriba, abajo o entera) y saca cabeza, manos, pelo y piel. Se guarda el recorte con transparencia y los puntos del cuerpo de la modelo (hombros, codos, cadera, rodillas, tobillos).
2. **La clienta sube su foto** de cuerpo entero (o usa la cámara como espejo en vivo). Se detectan sus puntos del cuerpo.
3. **La prenda se calza** deformándola con una malla (thin-plate spline) que lleva los puntos de la modelo a los de la clienta, con sombra y con la cara y las manos por delante.
4. Puede **ajustar** tamaño, largo y posición, **armar un look** (por ejemplo, blusa + jean: una prenda entera reemplaza a las de arriba y abajo), comparar con su foto original y pasar directo a la bolsa con el talle.

Usa MediaPipe Pose (Google, Apache-2.0), servido desde la tienda en `public/vendor/mediapipe-pose`. El catálogo viene con 159 prendas recortadas en `public/probador` (85 revisadas y visibles). En **Panel → Probador → Prendas** ves cada recorte, lo ocultás o mostrás, corregís el tipo, lo rehacés eligiendo otra foto o preparás de una vez las prendas nuevas (el recorte se hace en el navegador de quien administra y se guarda en la tienda). Accesorios, calzado y fotos sin modelo no se pueden probar.

Es una simulación 2D: muestra bien combinaciones, colores y largos; el calce fino depende del talle. Funciona mejor con fotos de frente, buena luz, fondo liso y ropa ajustada.

### Motor FASHN (opcional, IA generativa)
Imagen fotorrealista en unos 8 segundos, 1 crédito por prueba. Creá una cuenta en [FASHN](https://fashn.ai), cargá créditos y poné la clave en `FASHN_API_KEY`. La foto viaja al servicio sólo para generar la imagen; FASHN la borra al terminar y no la usa para entrenar. Hay límite diario y por persona para controlar el gasto.

## Seguir mi pedido, reseñas y textos legales

- **Seguir mi pedido** (pie de página, preguntas frecuentes y Mi cuenta): con número de pedido y email muestra el estado paso a paso y el número para seguirlo en Correo Argentino.
- **Reseñas de Google**: completá `GOOGLE_PLACES_API_KEY` y `GOOGLE_PLACE_ID` (el ID de la ficha de Google del local). Se muestran en la home con la nota promedio y el botón para dejar una reseña. Sin esos datos la sección no aparece.
- **Panel → Contenido**: editás las preguntas frecuentes, los términos y condiciones y la política de cambios. Completá los datos entre corchetes (razón social, CUIT, domicilio) y que los revise quien asesora a la tienda.
- **Botón de arrepentimiento** (Res. 424/2020): en el pie de todas las páginas. La clienta recibe al instante su código de trámite por email y el pedido aparece en **Panel → Arrepentimientos**.

## Actualizar el catálogo desde Tiendanube

Mientras sigas cargando productos en Tiendanube, exportá el CSV (*Productos → Exportar*) y subilo en el panel en **Importar**. Se actualizan precios, promociones y stock por variante y se agregan los productos nuevos.

Para reemplazar el catálogo entero, poné el CSV en `data/import/tiendanube-productos.csv` y corré `npm run import`: el archivo manda y **se borran los productos que no estén en él** (con `npm run import -- --conservar` no se borra nada). Los pedidos viejos no se pierden porque guardan nombre y talle.

**Desde el administrador de Tiendanube (con fotos).** `data/import/tiendanube-api.json` es el catálogo leído del administrador (productos, variantes, precios, stock, categorías y fotos). `node scripts/tiendanube-desde-api.js` arma con él el CSV, `fotos-tiendanube.txt` y `fotos-colores.txt`; después corré `npm run import` (o hacé push y Vercel lo importa solo).

**Fotos por color.** `data/import/fotos-colores.txt` dice qué foto corresponde a cada color (la que Tiendanube asigna a cada variante). Al elegir un color, la tienda y el probador muestran primero esa foto y ocultan las de los otros colores. En el panel, cada foto de un producto con varios colores tiene un selector para atarla a un color.

## Estructura

```
server/            API, base de datos e integraciones
  integrations/    mercadopago.js · correo.js (Correo Argentino) · dragonfish.js (Lince) · fashn.js (probador FASHN)
  routes/          store.js (tienda) · admin.js (panel) · webhooks.js
public/            vidriera (index.html, pedido.html)
admin/             panel de administración
lince/             agente para la PC del local (Windows)
scripts/           importar, crear usuario, copiar fotos
data/import/       CSV de Tiendanube, fotos por producto y fotos por color
test/              prueba de punta a punta
```
