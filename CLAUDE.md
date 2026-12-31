# Cómo se trabaja en este proyecto

App full-stack para ligas y equipos de fútbol americano en México: publica
calendarios y resultados, y les lleva la operación diaria (roster, tabla de
posiciones, cobranza) que hoy viven en WhatsApp + Excel.

Este archivo son **las reglas de trabajo**. El detalle de cada dominio está en
el README; lo histórico, en `docs/CHANGELOG.md`.

---

## El mapa mínimo

```
backend/    Node 22 + Express, ESM. Postgres en Neon.
  src/config/db.js      La conexión, el candado contra producción y cómo arranca el esquema
  src/config/schema/    El esquema COMPLETO (60 tablas), en archivos numerados: su orden
                        es el orden en que se corre
  src/routes/           Aquí vive todo el SQL — 24 archivos, y manage/, partido por tema
  src/middleware/       auth (JWT) · ownership (30 guardas, por permiso) · rateLimit
  src/utils/            Funciones PURAS — lo único que se puede probar sin Postgres
    orgRoles.js         Qué puede cada rol, por tipo de organización. Fuente única
    catalogoDeAvisos.js Todo lo que la app avisa. Antes de crear un aviso, buscar aquí
                        si ya existe; uno nuevo se agrega aquí o su prueba no pasa
  scripts/              Diagnóstico y limpieza de un solo uso
frontend/   React 18 + Vite. Rutas en español, API en inglés.
  src/api/client.js     Única puerta al backend. Ningún componente hace fetch por su cuenta.
  src/styles.css        Solo el ORDEN en que se cargan los archivos de src/styles/
frontend/api/           2 funciones serverless de Vercel (sitemap, social-preview)
frontend/public/sw.js   Service worker: push + que la app abra SIN SEÑAL.
                        Nunca cachea /api/ — los datos van a IndexedDB
```

Dónde buscar antes de preguntar: **README** tiene una sección por dominio
(El home · La página de un partido · El calendario · La página de una liga · Cobranza · Cuotas del club · Tabla de posiciones ·
Predicciones y quinielas · Premios por acertar · Roster · Roster público y pase de lista ·
Estadísticas por jugada · Capturar sin señal · Equipos independientes · Playbook
del equipo · Organizaciones: publicar y verificar · Transmisiones · Tiendas y bot
de WhatsApp · Compras en la vitrina · Panel Admin · El panel de una liga · Mi panel ·
El panel de una tienda · Seguridad), cada una con el porqué de sus decisiones. **`docs/ESTADO.md`** dice
qué producto está a qué nivel, y **`docs/PENDIENTES.md`** es la lista única de lo
que falta, con prioridad.

## Correrlo y probarlo

```powershell
cd backend  && npm install && npm run dev    # :4000
cd frontend && npm install && npm run dev    # :5173
npm test                                      # en cualquiera de los dos: node --test, <1s
```

Las pruebas unitarias de los dos lados corren en el CI en cada push (el número
al día está en `docs/ESTADO.md`, no aquí, para que no se desfase).
Las **once** suites de punta a punta —las dos de cobranza, la de invitaciones
y roles, la de estadísticas por jugada, la del pase de lista, la de un equipo
en varias ligas, la de predicciones, la de premios, la de recuperar la
contraseña, la de compras y la de un partido y sus equipos— **no**: necesitan
Postgres vivo.
Instrucciones en `backend/tests/README.md`.

---

## Reglas que no se negocian

**1. Nunca probar contra producción.** Desde el 2026-09-19 el `.env` local
apunta a la rama `desarrollo-local` de Neon, y `npm run dev` se niega a arrancar
si `DATABASE_URL` es la de producción (candado en `config/db.js`). Pero el
candado solo cubre `npm run dev`: `npm start` en local y los scripts no lo
tienen. Para cualquier prueba que escriba, usa una rama de Neon (Branches → New
branch, copia instantánea), nunca la de producción.

**2. Nunca levantar un segundo backend en el 4000.** El que falla por
`EADDRINUSE` alcanza a correr `initSchema()` antes de morir, y eso tumba las
consultas del que sí está sirviendo: una tanda de 500 en todos los endpoints sin
causa aparente.

**3. Un script que escribe, simula por defecto.** Sin `--apply`/`--confirm` no
toca una fila. Los de solo lectura usan `pg` directo, sin migraciones, para ser
seguros contra producción. Cualquier script nuevo sigue esta convención.

**4. Se resuelve al leer, no se migra.** La conferencia de un partido sale de
sus equipos; su fase, de `phase_id` o de `week_label`; el campeón, de la tabla o
del partido decisivo. Nadie reescribe filas y un dato mal capturado se corrige
solo. La excepción se guarda aparte (`*_override`), en **columna nueva** — nunca
reusando la vieja, que es el respaldo.

**5. Los libros de dinero son append-only.** `team_ledger_entries` y
`club_ledger_entries`: un movimiento no se edita ni se borra. Cancelar es
`status='void'` en el original **más** una fila `adjustment` con
`reverses_entry_id`. El saldo **nunca se guarda**, se suma.

- No tocar `BALANCE_SUM_SQL`, los estados de un pago (`pending` / `rejected` /
  `withdrawn` / `void`) ni `reverses_entry_id` sin correr las dos suites e2e
  de cobranza antes y después. Ahí ya se pagó el precio de dos bugs de saldo.
- `rejected` y `withdrawn` tienen estado propio a propósito: compartir `void`
  inflaba el saldo por el monto completo.

**6. Un valor que viaja en la API se cambia en los tres lados o en ninguno:**
esquema, backend y frontend. Un `CHECK` "mejorado" sin tocar el código que
escribe ese valor ya tiró todos los pagos reportados desde el link del papá.

**7. Un roster se publica recortado; el padrón del club no se publica.** Son dos
poblaciones distintas —ver README, "Roles y fronteras de información"— y cada una
tiene su regla:

- **Roster de torneo, en público**: nombre, número y posición, nada más. Que
  una categoría publique su roster —y si además publica la foto— lo decide la
  **liga al crearla**, y las dos cosas nacen apagadas; encima de ese techo, el
  **equipo** puede apagar su propia foto pero nunca encenderla. `curp` y
  `birth_date` no salen nunca. Por eso `GET /players/:id/card` nombra sus
  columnas una por una en vez de `SELECT *`, y responde 404 —no 403— a quien
  nunca estuvo en un roster de torneo, y en público también a quien juega en
  un roster privado o de una liga sin publicar; esa la sigue viendo, con su
  sesión, quien ve ese roster en su panel.
- **Roster completo**, con CURP y fecha de nacimiento: la liga, y el equipo que
  lo tiene o lo tuvo en su roster. Un roster es el registro histórico de ese
  equipo y no caduca.
- **Padrón del club** (`club_members`): no sale en público **ni se le muestra a
  la liga**, en ningún estado del equipo. Ahí viven CURP, fecha de nacimiento,
  foto, contacto del tutor y el `share_token` de familias que en buena parte son
  de menores.

La tarjeta de un jugador es el registro de **la temporada que está jugando**, no
un perfil que lo persigue: no publica su historial de equipos. Que alguien
cambie de equipo se nota porque deja de aparecer en un roster y aparece en otro,
que es como se entera todo el mundo en la práctica.

**No hay traspasos ni perfil por jugador, y no se van a construir** (decidido el
2026-12-29). Un roster es un documento con el que la liga identifica a sus
jugadores: quien cambia de equipo es un renglón nuevo en el de su equipo nuevo.
Ninguna ruta toma a un jugador por su id sin comprobar antes que está, o estuvo,
en un roster que quien pregunta puede ver.

**8. El esquema se agrega, no se edita.** `db.js` corre los 300 pasos de
`config/schema/`, idempotentes, en cada arranque, en un solo viaje y protegidos con
`pg_advisory_xact_lock()`; el que falla se deshace solo. Una migración ya aplicada no
se toca ni se cambia de lugar: se agrega otra al final del último archivo con su
`ALTER`. `run()` solo junta los pasos: ninguno puede leer de la base para decidir el
siguiente.

**9. A quien solo viene a pagar o a ver, no se le pide cuenta.** El estado de
cuenta del papá (`/cuenta/:token`) vive fuera de `ProtectedRoute` y el token *es*
la credencial. Exigir sesión ahí es exactamente la fricción que mata el cobro.

**10. Registramos la actividad; la regla es de la liga.** La plataforma guarda
lo que pasó —quién asistió, quién anotó, quién pagó— y entrega el conteo. No
decide quién puede jugar playoffs, no bloquea una alineación ni pinta a nadie
en rojo. El criterio cambia de liga en liga y de temporada en temporada: una
plataforma que lo ejerce se equivoca en cuanto la liga lo cambia, y encima se
vuelve responsable de una decisión que no le toca. Es la regla 4 vista desde el
otro lado — con el dato crudo guardado, cualquier criterio se puede aplicar
después; guardado ya interpretado, no hay vuelta.

**11. Un proceso que abre el agente, lo avisa y lo cierra.** Backend, `vite`,
`vite preview`, el backend de pruebas del 4100, el navegador de Playwright: lo
que el agente deja corriendo en segundo plano no se ve desde ninguna terminal
del usuario. Ya costó dos veces — un `vite` fantasma contestando `200` cuatro
horas en el 5174 (2026-09-20), y un backend en el 4000 que hizo morir con
`EADDRINUSE` al que el usuario arrancó en su propia terminal (2026-09-26), que
es la regla 2 sin que nadie lo decidiera.

- **Si el usuario pide abrir la app en local, se le dan los comandos** para
  su terminal. El agente no la levanta en paralelo.
- **Antes de levantar algo, se dice** qué, en qué puerto y para qué — y se
  revisa que no haya uno viejo: `Get-CimInstance Win32_Process` y la cadena
  de padres, porque `netstat` no ve al que está a media reiniciada.
- **Se cierra en cuanto termina lo que lo justificó** (la suite, la
  verificación con `curl`), en el mismo turno. Ninguna respuesta termina con
  un proceso vivo sin mencionarlo.
- **La excepción es una pantalla que el usuario está viendo.** Sus servidores
  se quedan, y la respuesta dice que siguen abiertos y en qué puerto. Se
  cierran junto con la pantalla: al cerrar el navegador de Playwright, o
  cuando el usuario diga que terminó. Si la conversación pasa a otra cosa y
  siguen abiertos, se pregunta antes de seguir.
- **Cerrar es comprobar que se cerró.** `TaskStop` no alcanza en Windows:
  mata el `bash` de arriba y deja `node` escuchando con el padre muerto. Lo
  que limpia todo es `taskkill /PID <bash de "npm run dev"> /T /F`, y después
  `netstat` para confirmar que el puerto quedó libre.

**12. No se hace commit y push a `main` si las notas no coinciden con lo que se
sube.** Un push a `main` despliega, así que las notas se escriben como van a ser
ciertas **después** del push y van en el mismo commit que el cambio. Hasta el
2026-12-23 decían "Sin desplegar", el push las volvía falsas y hacía falta un
segundo commit solo para corregirlas.

- **Antes del commit se revisa** que `docs/CHANGELOG.md`, `docs/ESTADO.md` (nivel,
  fecha y número de pruebas), `docs/PENDIENTES.md` y el README digan lo que hace
  el código, y que ninguna diga "sin desplegar" de algo que ya está en `main` o
  se va con ese push. Si algo no coincide, se corrige primero.
- **Se escribe "En producción desde el <fecha>"**, con la fecha del push y sin el
  hash, que todavía no existe: `git log` lo dice. Lo que no se probó se sigue
  diciendo.
- **Después del push se comprueba** el CI y el despliegue, y el resultado se
  cuenta en la respuesta. No hay commit de notas para decir que salió bien; solo
  lo hay si algo falló y las notas quedaron falsas.

---

## Convenciones de código

- **Español** en comentarios, mensajes de error y textos de UI. **Inglés** en
  identificadores, columnas y rutas de la API.
- **ESM en todo** (`"type": "module"`), Node >= 22.5.
- **SQL**: `db.prepare('... WHERE id = ?')` con `?` — se traducen a `$n` solos
  (igual en `tx.prepare`). `.get()` una fila · `.all()` varias · `.run()` escribe.
  - **Ningún otro signo de interrogación dentro de esa cadena**, ni siquiera en
    un comentario `--`: la traducción cambia **cada** `?` por `$n` sin mirar
    dónde está, así que una pregunta en español entre signos se vuelve un
    parámetro fantasma y el endpoint responde 500 en cuanto alguien lo abre.
    No lo atrapan las unitarias ni el chequeo de sintaxis; lo atrapa
    `tests/unit/sqlPlaceholders.test.mjs`, que sí corre en el CI.
- **Todo handler async va envuelto en `asyncHandler`**, o el error se pierde.
- **Los permisos viven en `utils/orgRoles.js`** —qué puede cada rol, por tipo
  de organización— y las guardas de `middleware/ownership.js` los piden por
  nombre: `guardaDeLiga('cobranza_liga')`, `guardaDeEquipo('estructura', 'ver')`.
  Nunca una lista de roles escrita a mano dentro de una ruta. Para membresía,
  `isOrgMember()`.
- **Una transacción real no se reparte en varias llamadas**: `db.prepare` toma
  una conexión del pool por consulta y del otro lado hay un pooler en modo
  transacción. Si algo tiene que ser atómico, va en **una sola sentencia** con
  CTEs (ver `POST /invites/:token/claim`) o, si no cabe en una, en
  `db.transaction(async (tx) => …)` con **todas** sus consultas por
  `tx.prepare` y nada que no sea la base adentro (reglas en
  `config/consultas.js`; primer uso, `PUT /manage/teams/:id`).
- **No hay ESLint ni Prettier.** Sigue el estilo del archivo que estés tocando.
- **Dependencia nueva solo si de verdad hace falta.** El proyecto usa el runner
  de Node en vez de Jest y dibuja sus gráficas en SVG a mano; `xlsx` se instala
  desde el CDN de SheetJS, no desde npm, porque la de npm tiene una
  vulnerabilidad sin parche ahí.

## Antes de dar algo por hecho

Lo que encontró los peores bugs de este proyecto no fue leer el código: fue
correrlo contra datos reales. Una prueba unitaria no podía atrapar que el estado
de un partido terminado es `'finished'` y no `'final'`, porque el dato de prueba
lo inventaba el mismo código que se estaba probando.

- Cambio de cobranza → las dos suites e2e de cobranza contra una rama de Neon,
  antes y después, **más `billing-multiliga.e2e.mjs`** si toca qué liga le cobra
  a quién. Cambio de cómo un equipo entra o sale de una liga, o de qué puede la
  liga que lo creó → `billing-multiliga.e2e.mjs` y `enlace-de-equipos.e2e.mjs`.
  Cambio de permisos, invitaciones, entrega de un equipo, o de qué se
  ve de una organización (publicar, verificar, transmitir) →
  `invites-roles.e2e.mjs`, la tercera. Cambio de puntos, ranking o avisos de
  predicciones → `predicciones.e2e.mjs`, y comparar en solo lectura el ranking
  de ONEFA antes y después: es el concurso en curso. Cambio de premios por
  acertar → `premios.e2e.mjs` (prende el interruptor con su propia cuenta de
  admin y lo deja como estaba) y
  `predicciones.e2e.mjs`, porque el premio viaja en el aviso del resultado y
  cierra con el candado del voto. Cambio de compras en la vitrina →
  `compras.e2e.mjs`, que levanta su propio Mercado Pago de mentira en el 4200
  (el backend del 4100 arranca con las variables `MP_*` de su cabecera); si
  toca los productos, también `premios.e2e.mjs`, y si toca permisos de una
  tienda, `invites-roles.e2e.mjs`. Cambio de login, sesión o
  `middleware/auth.js` → `recuperar-contrasena.e2e.mjs` (backend con
  `EMAIL_TRANSPORT=log`) y las demás: `authRequired` está en todas las rutas
  con sesión. Cambio de cómo un partido se enlaza con sus equipos —crear,
  editar, los Excel, publicar, o dar de alta, invitar o inscribir un equipo—
  o de a qué categoría, rama o sede puede ir (`utils/lugarDelPartido.js`)
  → `enlace-de-equipos.e2e.mjs`, más `predicciones.e2e.mjs` si toca publicar.
  Cambio del pase de lista, de su acumulado o de quién aparece en la lista de
  un partido (`utils/attendance.js`, las altas y bajas del roster) →
  `pase-de-lista.e2e.mjs`, más `plays.e2e.mjs` si toca `rosterDelPartidoSql`,
  que también arma el panel de captura de jugadas.
- Cambio de UI → abrirlo en el navegador. Si no se verificó, se dice que no se verificó.
- Cambio de esquema o de consulta → correrlo contra los datos reales dentro de
  una transacción con `ROLLBACK` y `lock_timeout`, y comprobar que las filas que
  no debían moverse no se movieron.
- Cierra un pendiente → en el mismo commit se borra su renglón de
  `docs/PENDIENTES.md` y, si un producto cambió de nivel, se mueve en
  `docs/ESTADO.md`. Un pendiente cerrado que sigue listado hace dudar de todos
  los demás.

## Documentación

El README documenta **por qué**, no solo qué. Cuando una decisión no sea obvia
—o cuando algo se haya dejado a medias a propósito— se escribe ahí, en la
sección de su dominio. Lo que se termina pasa a `docs/CHANGELOG.md` con fecha;
lo que queda abierto, a `docs/PENDIENTES.md`, con un ID que no se reusa y una
prioridad:

- **P0**: puede perder datos, ya afecta a usuarios, o es un hueco que nadie
  sabía que existía. **No se empieza un plan nuevo con un P0 abierto.**
- **P1**: hoy no daña, pero frena el siguiente paso del negocio.
- **P2**: deuda y pulido.

Al terminar un plan, antes de empezar el siguiente, se revisa esa lista y
`docs/ESTADO.md` contra lo que de verdad hay: el código, GitHub y producción.
La del 2026-09-23 encontró pendientes cerrados que seguían listados (el borrado
de equipos, en tres lugares; la pantalla del visor; cinco hallazgos del panel
del club) y tres huecos graves que no estaban en ninguna lista: el respaldo, la
cadencia real del cron y la recuperación de contraseña.

Los mensajes de commit son una frase en español que dice qué cambió y, cuando
importa, por qué: *"La conferencia se dice una vez por equipo, no una vez por
partido"*.
