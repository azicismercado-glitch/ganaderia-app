# Diagnóstico de Ganadería Sostenible — CFI

Aplicación web para diagnosticar establecimientos de ganadería bovina de carne
desde el enfoque de la ganadería sostenible, con un módulo opcional de
ganadería regenerativa. Alcance nacional, empezando por Córdoba y Salta.

Es la hermana de la app de Diagnóstico Técnico de Riego del CFI: mismo
circuito de firmas, mismos roles, misma forma de trabajar.

---

## La idea central: el formulario se define UNA sola vez

En la app de riego, agregar un campo obligaba a tocarlo a mano en cinco
lugares (pantalla, formulario sin conexión, PDF, impresión y validación). Fue
la principal fuente de errores.

Acá el formulario vive en **`form/definicion.js`** y de ahí se genera todo:

```
form/definicion.js  ──┬──>  la pantalla de la app      (public/app.js)
   (solapas, campos,  ├──>  el formulario sin conexión (server/offline.js)
    tipos, opciones,  ├──>  el PDF                      (server/pdfDiagnostico.js)
    condiciones,      ├──>  las rutas de adjuntos       (server/routes/documentos.js)
    obligatorios)     ├──>  la validación para firmar   (form/motor.js)
                      └──>  el grado de avance por solapa
```

**Agregar o cambiar un campo es tocar un solo archivo.**

| Archivo | Qué contiene |
|---|---|
| `form/definicion.js` | Las solapas y los campos. Lo que se toca para cambiar el formulario. |
| `server/routes/panel.js` | Panel de CFI y de solo lectura (pantalla de inicio de esos roles) y su Excel. |
| `form/parametros.js` | Tablas y umbrales técnicos (EV, carga por ecorregión, calidad de agua, nomenclador, MBGI, semáforo por provincia). Todo lo que define el área técnica. |
| `form/motor.js` | Lee la definición: datos vacíos, visibilidad, validación, avance. |
| `form/render.js` | Dibuja los campos y despacha los eventos. Lo comparten la app y el formulario sin conexión. |

El navegador recibe esos cuatro archivos en `/form-bundle.js`, así que la
pantalla y el servidor validan con el **mismo código**.

---

## Cómo levantarlo

### Para probar en tu máquina (base descartable, sin instalar PostgreSQL)

```bash
npm install
```

```bash
npm run test:local
```

Levanta un PostgreSQL temporal, aplica el esquema, crea usuarios de prueba y
arranca la app en `http://localhost:3000`. Al cortar con Ctrl+C se borra todo.

### Para un entorno real

```bash
cp .env.example .env
```

Completá `DATABASE_URL`, `JWT_SECRET` (una cadena larga y propia) y, si vas a
usar correo y adjuntos, los datos de SMTP y `CLOUDINARY_URL`. Después:

```bash
npm run migrate
```

```bash
npm run seed
```

`seed` genera una contraseña al azar por usuario y la muestra **una sola vez**
por consola. Cada usuario tiene que cambiarla en el primer ingreso.

Para probar sin andar copiando claves al azar:

```bash
npm run claves-prueba
```

Deja a todos los usuarios con la contraseña `prueba1234` y sin pedir cambio.
**Es solo para probar**: se niega a correr con `NODE_ENV=production`, y antes
de publicar hay que volver a correr `npm run seed`.

```bash
npm start
```

---

## Circuito de firmas

```
Borrador → Firma del técnico → Firma de provincia → Validación de CFI
```

- Para firmar hay que volver a escribir la contraseña (reautenticación).
- Cada firma guarda usuario, fecha y hora del servidor, ubicación declarada,
  imagen de la firma y una **huella SHA-256** del contenido firmado.
- Provincia y CFI pueden devolver con motivo obligatorio.
- Un diagnóstico firmado queda bloqueado para edición.
- Las **visitas de seguimiento** van en una tabla aparte
  (`seguimiento_visitas`), nunca dentro de `diagnosticos.data`, para no
  alterar el contenido firmado.

## Seguridad

Pendientes que quedaron abiertos en la app de riego y están resueltos acá:

| Pendiente | Cómo quedó |
|---|---|
| Contraseñas iniciales fijas (`1234`) | Contraseña al azar por usuario y cambio obligatorio en el primer ingreso |
| Huella de firma con función propia | SHA-256 (`crypto`) |
| Sin límite de intentos de login | 10 intentos cada 15 minutos; 30 firmas cada 10 |
| Sin cabeceras de seguridad | `helmet` con política de contenido propia |
| CORS abierto | Solo el propio dominio y lo que se declare en `ORIGENES_PERMITIDOS` |
| `xlsx` con vulnerabilidades conocidas | `exceljs` (y `nodemailer` actualizado) — `npm audit`: 0 vulnerabilidades |
| `onclick` dentro del HTML | Manejadores delegados: `script-src 'self'` y `script-src-attr 'none'` |

No se ejecuta **nada** de JavaScript escrito dentro del HTML: ni etiquetas
`<script>` sueltas ni atributos `onclick`. Cada control declara su acción con
`data-ac` y un único despachador por tipo de evento la resuelve
(`form/render.js`). Sumado al escapado de `escH()`, son dos defensas
independientes contra XSS.

El formulario sin conexión es la única excepción: como tiene que funcionar en
el celular sin servidor, lleva su JavaScript adentro. Esa ruta, y solo esa,
sirve `script-src 'unsafe-inline'`; los atributos `onclick` siguen prohibidos
también ahí.

## Formulario sin conexión

`GET /offline/diagnostico-offline.html` devuelve un **archivo único** que el
técnico se baja al celular y usa en el campo sin señal. Se arma en el momento
desde la misma definición, así que **nunca queda desincronizado** con la app.

El circuito completo:

1. Desde la pantalla de inicio, el técnico baja el formulario sin conexión.
2. Lo usa en el campo. Guarda en el teléfono, saca fotos con GPS y avisa si
   se intenta cerrar la página con datos sin exportar.
3. **Exportar archivo** genera un `.json`. Con **Abrir archivo** se retoma
   una carga a medio hacer.
4. De vuelta con señal, **Importar sin conexión** en la pantalla de inicio
   sube ese `.json`. Las fotos y los adjuntos viajan en base64 adentro del
   archivo y el servidor los sube a Cloudinary.
5. El diagnóstico queda como borrador, listo para completar y firmar.

## Solapas

| # | Solapa | Estado |
|---|---|---|
| 1 | Establecimiento | Lista |
| 2 | Rodeo y sistema productivo | Lista |
| 3 | Forrajes y manejo del pastoreo | Lista |
| 4 | Agua para el ganado | Lista |
| 5 | Suelo y vegetación (+ módulo regenerativo EOV) | Lista |
| 6 | Monte nativo y biodiversidad (si hay monte) | Lista |
| 7 | Bienestar animal y sanidad | Lista |
| 8 | Ambiente, residuos y energía | Lista |
| 9 | Personas y gestión | Lista |
| 10 | Propuesta de mejora (nomenclador y presupuesto) | Lista |
| 11 | Impacto (indicadores) | Lista |
| 12 | Seguimiento (plan y registro de visitas) | Lista |
| 13 | Fotos, Resumen, Firmas e Historial | Lista |

El formulario está completo: **13 solapas, 183 campos y 21 reglas cruzadas**,
todo definido en `form/definicion.js`.

## Publicación

`render.yaml` deja listo el despliegue en Render como Blueprint. La base es la
de **Neon** (la misma cuenta donde está la de riego, con una base aparte para
ganadería): se carga su cadena de conexión en `DATABASE_URL`. El SSL se
resuelve solo según la dirección de la base (`server/db.js`), así que la misma
configuración sirve para Neon, para Render y para un PostgreSQL local.

Después del primer despliegue hay que correr una sola vez, desde la consola:

```bash
npm run migrate
```

```bash
npm run seed
```

El destino final es el Azure App Service del CFI, igual que la app de riego;
eso lo hace Sistemas y Tecnología.

## Lo que todavía falta

- Una foto por sitio de observación (panorámica y cercana a 45°, como pide el
  protocolo EOV). Por ahora las fotos van todas juntas en la solapa Fotos.
- Planilla Excel de carga.
- Panel del CFI y rutas de administración.

Los valores marcados `[A CONFIRMAR]` en `form/parametros.js` son provisorios y
los tiene que validar el área técnica.
