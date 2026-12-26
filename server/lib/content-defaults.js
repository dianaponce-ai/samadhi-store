// Textos editables de la tienda: preguntas frecuentes, términos y condiciones, política de cambios y política de privacidad.
// Sin dependencias: lo usa el servidor y también la vista previa.
// Los textos legales son un punto de partida: conviene que los revise quien asesora a la tienda.
// Formato simple: "## Título", "### Subtítulo", "- ítem de lista", **negrita** y párrafos separados por una línea en blanco.

export const DEFAULT_FAQ = [
  { q: '¿Cuánto tarda en llegar mi pedido?', a: 'Despachamos en 24 a 48 horas hábiles desde que se acredita el pago. Correo Argentino informa entre 2 y 5 días hábiles para la entrega. Cuando sale, te mandamos el número de seguimiento por email.' },
  { q: '¿Cómo sigo mi pedido?', a: 'En el pie de la página tocá **Seguir mi pedido** y escribí tu número de pedido (por ejemplo S-1042) y tu email. Ves en qué estado está y, si ya salió, el número para seguirlo en la página de Correo Argentino.' },
  { q: '¿Puedo retirar en el local?', a: 'Sí. Elegí **Retiro en el local** al finalizar la compra y es sin cargo. Te avisamos por email cuando esté listo para pasar a buscarlo.' },
  { q: '¿Qué medios de pago aceptan?', a: 'Pagás con Mercado Pago: tarjetas de crédito y débito, dinero en cuenta y efectivo en puntos de pago. Hay **3 cuotas sin interés** con tarjetas de crédito. También podés pagar por **transferencia bancaria con 10% OFF**.' },
  { q: '¿Cómo funciona el pago por transferencia?', a: 'Al confirmar la compra te mostramos los datos de la cuenta y te los mandamos por email. Reservamos las prendas por 48 horas. Cuando recibimos la transferencia te avisamos y preparamos el pedido. Para agilizarlo, subí el comprobante desde la página de tu pedido o mandalo por WhatsApp.' },
  { q: '¿Cómo sé cuál es mi talle?', a: 'Cada prenda indica los talles disponibles. Si tenés dudas, escribinos por WhatsApp al (0221) 5046554 con tus medidas o con un talle que te quede bien de otra marca y te ayudamos a elegir.' },
  { q: '¿Puedo cambiar una prenda?', a: 'Sí, tenés **30 días** desde que la recibís. La prenda tiene que estar sin uso y con sus etiquetas. Podés cambiarla por otro talle, color o prenda, o por un crédito para usar en la tienda. Más detalles en la Política de cambios y devoluciones.' },
  { q: '¿Y si me arrepiento de la compra?', a: 'Tenés **10 días corridos** desde que recibís el pedido para arrepentirte, sin dar explicaciones. Usá el **Botón de arrepentimiento** al pie de la página; te devolvemos el total, incluido el envío.' },
];

export const DEFAULT_TERMS = `## Términos y condiciones

Estos términos regulan las compras en la tienda online de **Samadhi Style** (en adelante, "la tienda"). Al comprar, aceptás estas condiciones. Si tenés alguna duda, escribinos antes de comprar.

### Quiénes somos
Samadhi Style · La Plata, Provincia de Buenos Aires. WhatsApp (0221) 5046554 · samadhiboutique2026@gmail.com.

### Productos, precios y stock
- Los precios están expresados en pesos argentinos e incluyen IVA.
- Las fotos son ilustrativas; los colores pueden variar levemente según la pantalla.
- Las prendas se venden hasta agotar stock. Si por un error de stock no pudiéramos entregar una prenda ya pagada, te avisamos y te devolvemos el importe completo de esa prenda.
- Las promociones y los cupones tienen las condiciones y la vigencia que se indican en cada caso y no son acumulables, salvo que se aclare lo contrario.

### Medios de pago
- **Mercado Pago:** tarjetas de crédito y débito, dinero en cuenta y otros medios que ofrezca Mercado Pago. Las cuotas sin interés valen para las tarjetas y bancos que indique Mercado Pago al pagar.
- **Transferencia bancaria:** tiene 10% de descuento sobre las prendas. Las prendas se reservan durante 48 horas; si en ese plazo no se acredita la transferencia, el pedido se cancela y el stock se libera.
- El pedido se confirma cuando el pago queda acreditado.

### Envíos y retiro
- Enviamos a todo el país por Correo Argentino. El costo se calcula según el código postal y se muestra antes de pagar.
- Los plazos de entrega son estimados y los informa Correo Argentino. Te mandamos el número de seguimiento por email.
- Revisá que los datos de entrega sean correctos. Si el envío vuelve por un dato erróneo o por ausencia reiterada, el nuevo envío corre por cuenta de quien compra.
- Retiro en el local sin cargo, una vez que te avisamos que el pedido está listo.

### Cambios, devoluciones y derecho de arrepentimiento
Se rigen por nuestra **Política de cambios y devoluciones**, que forma parte de estos términos. Tenés derecho a revocar la compra dentro de los 10 días corridos desde que recibís el producto (artículo 34 de la Ley 24.240 y artículo 1110 del Código Civil y Comercial), usando el Botón de arrepentimiento.

### Cuenta y datos personales
Cómo usamos y cuidamos tus datos está explicado en nuestra **Política de privacidad**, que está al pie de la página y forma parte de estos términos.

### Propiedad intelectual
Las fotos, textos, marca y diseño del sitio son de Samadhi Style. No se pueden usar sin autorización.

### Defensa del consumidor
Ante cualquier reclamo podés escribirnos y te respondemos a la brevedad. También podés acudir a la autoridad de Defensa del Consumidor desde el enlace "Defensa de las y los consumidores" que está al pie del sitio.

### Ley aplicable
Estos términos se rigen por las leyes de la República Argentina.`;

export const DEFAULT_RETURNS = `## Política de cambios y devoluciones

Queremos que cada prenda te quede como la imaginaste. Si no es así, tenés estas opciones.

### Cambios
- Tenés **30 días corridos** desde que recibís el pedido para cambiar una prenda.
- La prenda tiene que estar **sin uso, sin lavar y con todas sus etiquetas**.
- Podés cambiarla por otro talle o color, por otra prenda (pagando o recibiendo la diferencia) o por un crédito para usar en la tienda.
- Las prendas en Sale también tienen cambio.
- **Cómo hacerlo:** escribinos por WhatsApp al (0221) 5046554 con tu número de pedido. Podés traer la prenda al local sin cargo o mandarla por Correo Argentino; en ese caso, el envío de ida y vuelta del cambio corre por tu cuenta.

### Derecho de arrepentimiento
- Tenés **10 días corridos** desde que recibís el pedido para arrepentirte de la compra, sin dar explicaciones y sin costo (artículo 34 de la Ley 24.240 y artículo 1110 del Código Civil y Comercial).
- Pedilo con el **Botón de arrepentimiento** que está al pie de la página. Dentro de las 24 horas te mandamos por email un código de identificación del trámite.
- La prenda tiene que volver en las mismas condiciones en que la recibiste. Te indicamos cómo mandarla; el envío de devolución es sin cargo para vos.
- Te devolvemos **el total pagado, incluido el envío**, por el mismo medio de pago, apenas recibimos la prenda. Los plazos de acreditación dependen de Mercado Pago o de tu banco.

### Prendas con falla
Si una prenda llegó con una falla o no es la que pediste, avisanos dentro de los 30 días. Te la cambiamos o te devolvemos el dinero, y nos hacemos cargo del envío.

### Reintegros
- Pagos con Mercado Pago: el reintegro se hace en el mismo medio. En tarjetas de crédito puede verse en el resumen siguiente.
- Pagos por transferencia: te transferimos a una cuenta a nombre de quien hizo la compra.`;

export const DEFAULT_PRIVACY = `## Política de privacidad

Acá te contamos qué datos tuyos usa la tienda online de **Samadhi Style**, para qué, con quién los compartimos y cómo podés pedir que los corrijamos o los borremos.

### Quién es responsable de tus datos
Samadhi Style · La Plata, Provincia de Buenos Aires. WhatsApp (0221) 5046554 · samadhiboutique2026@gmail.com.

### Qué datos guardamos
- **Si comprás:** nombre, email, teléfono, DNI, dirección de entrega, las prendas que elegiste y el estado del pago y del envío.
- **Si pagás por transferencia y subís el comprobante:** el archivo, con los datos bancarios que muestre. Lo ve sólo el equipo de la tienda, para confirmar tu pago.
- **Si creás una cuenta:** nombre, email y contraseña, que se guarda cifrada y nadie puede leer. Desde "Mi cuenta" podés sumar tu teléfono, tu DNI, el día y mes de tu cumpleaños y una foto tuya, si querés.
- **Si compraste y todavía no elegiste una contraseña:** tu cuenta ya existe con los datos de tus compras. Para entrar te mandamos un link a tu email, así comprobamos que sos vos.
- **Si dejás prendas en la bolsa:** cuando ingresaste a tu cuenta o escribiste tu email para comprar, guardamos esas prendas junto con tu nombre y tu email, aunque no termines la compra.
- **Si usás el probador virtual:** qué prendas te probaste, cuándo y si después las sumaste a la bolsa. Tu foto la guardamos sólo si elegís dejarla en tu cuenta.
- **Si pedís un arrepentimiento:** tu nombre, tu email, el pedido y el motivo, si lo escribiste.
- **Si compraste en nuestra tienda online anterior:** conservamos los datos de esas compras.

Los datos que te pedimos al comprar los necesitamos para cobrar, entregar y facturar: sin ellos no podemos procesar el pedido. Crear una cuenta y usar el probador es optativo. No vemos ni guardamos los datos de tu tarjeta: los cargás directamente en Mercado Pago.

### Para qué los usamos
- Preparar, cobrar, entregar y facturar tus pedidos, y hacer cambios y devoluciones.
- Mandarte avisos sobre tu compra y responder tus consultas.
- Recordarte por email las prendas que dejaste en la bolsa o que te probaste. Cada uno de esos emails tiene un enlace para darte de baja.
- Mandarte novedades y promociones por email, si lo aceptaste. Podés darte de baja desde cualquiera de esos emails.
- Saludarte o darte un beneficio en tu cumpleaños, si nos lo contaste y aceptaste recibir promociones.
- Saber qué prendas interesan más y evitar abusos en el uso de la tienda.

### El probador virtual y tu foto
- Para mostrarte cómo te queda una prenda, enviamos la foto que subís y las fotos de la prenda a **Google (Gemini)**, un servicio de inteligencia artificial que genera la imagen. Google las procesa en sus servidores, que pueden estar fuera de la Argentina, según sus propias condiciones.
- La tienda **no guarda la imagen generada**. Tu foto la guarda sólo si vos lo elegís, para que no tengas que subirla cada vez.
- La foto que dejás en tu cuenta la ves sólo vos, con tu sesión iniciada: no se publica ni aparece en el panel de la tienda. Podés cambiarla o borrarla cuando quieras desde "Mi cuenta" o desde el probador, y al borrarla se elimina de nuestra base.
- Usarlo es optativo. Es para mayores de 18 años, y la foto tiene que ser tuya o tenés que contar con el permiso de la persona que aparece.

### Con quién los compartimos
No vendemos tus datos. Los compartimos sólo con los servicios que hacen falta para que la tienda funcione:
- **Mercado Pago**, para cobrar tu compra.
- **Correo Argentino**, para entregar tu pedido.
- **Google**, para generar las imágenes del probador virtual. También nos provee las tipografías del sitio, y para eso recibe la dirección IP de tu dispositivo.
- **Los proveedores de alojamiento, base de datos y envío de emails** de la tienda.

También podemos entregarlos si nos lo exige una autoridad con facultades para hacerlo.

Algunos de estos proveedores guardan los datos en otros países, entre ellos Estados Unidos. Al usar la tienda, aceptás que tus datos se procesen ahí para los fines que te contamos en esta política.

### Cookies y datos en tu navegador
Usamos una cookie para mantener tu sesión iniciada, que dura hasta 30 días. Además, tu navegador guarda tu bolsa, tus favoritos, tu cupón, el acceso a tu último pedido y, si lo pediste antes de tener cuenta, tu foto del probador. Hoy no usamos cookies de publicidad ni de medición. También guarda por un día un código al azar para contar hasta qué paso de la compra llega cada visita y, por 30 días, desde qué anuncio llegaste. Ese código no incluye tus datos; si hacés un pedido, queda anotado en él para saber si el pago se completó. Podés borrar todo esto desde la configuración de tu navegador.

### Cuánto tiempo los guardamos
Guardamos los datos de tu cuenta mientras la tengas, y los de tus compras durante el tiempo que exigen las normas fiscales, contables y de defensa del consumidor. Cuando ya no hacen falta, los borramos.

### Tus derechos
- Podés pedirnos ver, corregir, actualizar o borrar tus datos, sin costo. Escribinos por WhatsApp al (0221) 5046554 o a samadhiboutique2026@gmail.com. Para cuidarte, te vamos a pedir que acredites tu identidad.
- Respondemos los pedidos de acceso dentro de los 10 días corridos, y los de corrección o borrado dentro de los 5 días hábiles.
- Si la ley nos obliga a conservar algún dato, por ejemplo el de una factura, te lo vamos a avisar.
- El titular de los datos personales tiene la facultad de ejercer el derecho de acceso a los mismos en forma gratuita a intervalos no inferiores a seis meses, salvo que se acredite un interés legítimo al efecto, conforme lo establecido en el artículo 14, inciso 3 de la Ley N° 25.326.
- La AGENCIA DE ACCESO A LA INFORMACIÓN PÚBLICA, en su carácter de Órgano de Control de la Ley N° 25.326, tiene la atribución de atender las denuncias y reclamos que interpongan quienes resulten afectados en sus derechos por incumplimiento de las normas vigentes en materia de protección de datos personales.

### Cambios en esta política
Si cambiamos la forma en que usamos tus datos, actualizamos este texto. La versión vigente es siempre la que está publicada en esta página.`;

export const CONTENT_DEFAULTS = { faq: DEFAULT_FAQ, terms: DEFAULT_TERMS, returns: DEFAULT_RETURNS, privacy: DEFAULT_PRIVACY, reviewsEnabled: true, reviewsMinRating: 0 };
